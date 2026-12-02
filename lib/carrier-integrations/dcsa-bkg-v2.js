"use strict";
// Generic DCSA adapter (Epic TKT-KG4E49): Booking 2.0, Track & Trace 3.0 and Commercial Schedules
// 1.0 here, Shipping Instructions 3.0 (dcsa-ebl-v3.js) and VGM 1.0 (dcsa-vgm-v1.js) beside it — reusable
// across any DCSA-compliant carrier (Hapag-Lloyd, CMA CGM, MSC and ONE are DCSA members), registered
// under the adapter key 'dcsa-bkg-v2' in server.js. A second carrier on the standard is a new
// carrier_integrations row, not a new adapter file.
//
// Built against the published specs, not guessed: DCSA's own conformance suite
// (github.com/dcsaorg/Conformance-Gateway) — booking/.../BKG_v2.0.0.yaml (API 2.0.3),
// tnt/.../TNT_v2.2.0-resolved.yaml, commercial-schedules/.../CS_v1.0.0.yaml (API 1.0.1), read on
// 2026-10-09; checked again against the vendored specs (lib/dcsa/specs) on 2026-10-27, when Track &
// Trace moved to 3.0 and the Booking 2.0 "Condition" rules the schema can't express were added. The v0.91.0 version of this file missed six of CreateBooking's eight required
// fields, sent CargoDesk's "40HC" where an ISO 6346 code is required, read notifications as a flat
// body although they are CloudEvents (the booking state sits under `data`), and called a guessed
// schedules path. Paths and field names below are the spec's.
//
// Every network-touching function returns { ok, ... } / { ok:false, error } and never throws past
// its own boundary — the rule lib/ais-listener.js states for code that talks to an external system.
// buildBookingRequest / normalizeBookingState / parseCallback / verifyCallback / mapPointToPoint
// are pure, so tests/carrier-integrations.test.js covers them without a network.

const crypto = require("crypto");
const { freightTermOf } = require("../payment-terms");
const { dcsaCall: call } = require("./dcsa-http");
const reeferSettings = require("../reefer-settings");

const ADAPTER_KEY = "dcsa-bkg-v2";

// CargoDesk "size+type" (e.g. "40HC") → ISO 6346 size-type code, which DCSA's ISOEquipmentCode is.
const ISO_EQUIPMENT = {
  "20GP": "22G1", "20DC": "22G1", "20DV": "22G1", "40GP": "42G1", "40DC": "42G1", "40DV": "42G1",
  "40HC": "45G1", "40HQ": "45G1", "45HC": "L5G1",
  "20RF": "22R1", "40RF": "42R1", "40RH": "45R1", "40HR": "45R1",
  "20OT": "22U1", "40OT": "42U1", "20FR": "22P1", "40FR": "42P1", "20TK": "22T1",
};
const isoEquipmentCode = type => {
  const t = String(type || "").toUpperCase();
  return ISO_EQUIPMENT[t] || (/^[0-9L][0-9A-Z][A-Z][0-9A-Z]$/.test(t) ? t : t.slice(0, 4));
};

const UNLOCODE = /^[A-Z]{2}[A-Z2-9]{3}$/;
const locationOf = place => {
  const s = String(place || "").trim();
  if (!s) return null;
  return UNLOCODE.test(s.toUpperCase()) ? { UNLocationCode: s.toUpperCase() } : { locationName: s.slice(0, 100) };
};
const clip = (s, n) => String(s || "").trim().slice(0, n);

// CreateBooking / UpdateBooking (the same required set). requestPayload is what routes/edi.js
// assembles for every booking request (pol/pod/etd/vessel/voyage/equipment/…), plus the booking
// fields only this adapter needs (movementType, freightTerms, incoterm, bookingAgentName,
// commodityDescription, hsCodes, declaredValue, the doors). Required fields are always
// sent; an optional field with no source data is left out, never invented.
//
// The carrier's haulage at a door (2026-11-20, the user's rule; lib/booking-doors.js, ARCHITECTURE.md §8.55): Store Door
// (SD) only for p.originDoor / p.destinationDoor — the route's Carrier's Haulage leg from or to a Door (or GPS point) —
// each { location, contact, partyAddress, detailsOnParty, positioningByType? }. The door is the place of receipt (PRE) or
// delivery (PDE); at origin it is also every equipment line's container positioning (when the Loading plan has a time, its
// date-time); and the shipper or the consignee party carries the customer's details: its address and the contact. Anything else is CY, with no address: the Service Type field no
// longer decides it (it used to: "Door-to-Port" sent SD with whatever free text the place of receipt held).
function buildBookingRequest(shipment, p = {}) {
  const originDoor = p.originDoor?.location ? p.originDoor : null;
  const destinationDoor = p.destinationDoor?.location ? p.destinationDoor : null;
  const receiptTypeAtOrigin = originDoor ? "SD" : "CY";
  const deliveryTypeAtDestination = destinationDoor ? "SD" : "CY";
  const movement = /LCL/i.test(p.movementType || "") ? "LCL" : "FCL";
  const reeferByType = {};
  for (const r of p.reeferCargo || []) if (reeferByType[r.type] == null) reeferByType[r.type] = r.setTemperatureC;
  const commodityType = clip(p.commodityDescription || p.commodityName, 550);
  const hsCodes = (p.hsCodes || []).map(h => String(h).replace(/\D/g, "").slice(0, 12)).filter(h => h.length >= 6);
  // HS codes as Booking 2.0.4 wants them (2026-11-25, found with F5): extendedHSCodes (6–12 digits); the deprecated HSCodes
  // (6–10 digits) too, for a carrier on an earlier 2.0 release. The spec: with both, extendedHSCodes wins.
  const hsFields = codes => (codes.length ? { HSCodes: codes.filter(h => h.length <= 10).slice(0, 100), extendedHSCodes: codes } : {});
  const hsOnly = fields => (fields.HSCodes && !fields.HSCodes.length ? { extendedHSCodes: fields.extendedHSCodes } : fields);

  // Dangerous goods on each equipment line (2026-10-29): one commodity per UN number, proper shipping name,
  // class and stated facts, its weight and packages summed, with DCSA's DangerousGoods. The nine yes/no facts
  // (marine pollutant, limited quantity, …) and the rest of the IMDG facts are the container's own
  // (lib/dangerous-goods.js, d.dcsa; 2026-11-24, TKT-L1QKHY): they used to go as false. routes/edi.js refuses
  // a booking while one of the nine isn't stated, so none is ever filled in here. The emergency contact is the
  // shipper's (its customer profile).
  const dgCommodities = eq => {
    const byKey = new Map();
    for (const d of (p.dangerousGoods || []).filter(x => (x.line && eq.line ? x.line === eq.line : x.type === eq.type))) {
      // The net weight (2026-11-27) is summed like the gross, so it isn't part of what makes two containers' goods the same.
      const { netWeight, ...facts } = d.dcsa || {};
      const k = `${d.UNNumber}|${d.properShippingName}|${d.imoClass}|${JSON.stringify(facts)}`;
      const e = byKey.get(k) || byKey.set(k, { ...d, dcsa: facts, grossWeightKg: 0, packages: 0, hs: new Set(), netKg: 0, netAll: true }).get(k);
      e.grossWeightKg += d.grossWeightKg; e.packages += d.packages;
      if (netWeight?.value > 0) e.netKg += netWeight.value; else e.netAll = false;
      if (d.hsCode.length >= 6) e.hs.add(d.hsCode.slice(0, 12));
    }
    return [...byKey.values()].map(d => ({
      commodityType: clip(d.properShippingName, 550),
      ...hsOnly(hsFields([...d.hs])),
      cargoGrossWeight: { value: d.grossWeightKg, unit: "KGM" },
      outerPackaging: {
        ...(d.packageCode ? { packageCode: d.packageCode } : {}),
        ...(d.packages > 0 ? { numberOfPackages: d.packages } : {}),
        description: clip(d.packageDescription || "Dangerous goods", 100),
        dangerousGoods: [{
          UNNumber: d.UNNumber, properShippingName: clip(d.properShippingName, 250), imoClass: clip(d.imoClass, 4),
          ...(d.dcsa || {}),
          emergencyContactDetails: { contact: clip(p.dgEmergencyContact?.contact, 255), phone: clip(p.dgEmergencyContact?.phone, 30),
            ...(p.dgEmergencyContact?.provider ? { provider: clip(p.dgEmergencyContact.provider, 255) } : {}),
            ...(p.dgEmergencyContact?.referenceNumber ? { referenceNumber: clip(p.dgEmergencyContact.referenceNumber, 255) } : {}) },
          grossWeight: { value: d.grossWeightKg, unit: "KGM" },
          // Only when every container in the entry states it: a part would be a wrong total.
          ...(d.netAll && d.netKg > 0 ? { netWeight: { value: Math.round(d.netKg * 1000) / 1000, unit: "KGM" } } : {}),
        }],
      },
    }));
  };
  // One line per ISO code and set point (routes/edi.js equipmentLineOf, B1/B4): a line with `line` carries its own set
  // point (none for a dry box, or a reefer with none stated); a payload without lines falls back to the first set point
  // per type.
  const requestedEquipments = (Array.isArray(p.equipment) ? p.equipment : []).filter(eq => (eq.count || 0) > 0).map(eq => {
    // What this line's own containers carry (routes/edi.js commodityByLine, send audit 2026-11-24); the shipment's when the
    // caller gives no lines.
    const own = eq.line && p.commodityByLine ? p.commodityByLine[eq.line] : null;
    const lineType = own ? clip(own.description || commodityType, 550) : commodityType;
    const lineHs = own ? (own.hsCodes || []).map(h => String(h).replace(/\D/g, "").slice(0, 12)).filter(h => h.length >= 6) : hsCodes;
    // F5 (2026-11-25): the line's volume, its Schedule B numbers (a national commodity code, US) and whether an export licence
    // is needed, when the containers or their packages state them.
    const lineExtra = own ? {
      ...(own.volumeCbm > 0 ? { cargoGrossVolume: { value: own.volumeCbm, unit: "MTQ" } } : {}),
      ...(own.scheduleB?.length ? { extendedNationalCommodityCodes: [{ type: "SCHEDULE_B", countryCode: "US", values: own.scheduleB.slice(0, 100) }] } : {}),
      ...(own.exportLicence ? { exportLicense: own.exportLicence } : {}),
    } : {};
    const commodities = [...(lineType ? [{ commodityType: lineType, ...hsOnly(hsFields(lineHs)), ...lineExtra }] : []), ...dgCommodities(eq)];
    const positionedAt = originDoor?.positioningByType?.[eq.type];
    const setPoint = eq.line ? (eq.setTemperatureC ?? null) : reeferByType[eq.type];
    // F3/F4 (2026-11-25), each by the letter of Booking 2.0.4:
    //  - a reefer line says whether it runs: isNonOperatingReefer ("only applicable if ISOEquipmentCode shows a Reefer type"),
    //    true for one shipped as a dry box, which then carries no activeReeferSettings ("only applicable when
    //    isNonOperatingReefer is set to false"); an operating one states false, with its set point and settings
    //    (ActiveReeferSettings requires the set point: routes/edi.js refuses settings without one);
    //  - a shipper-owned container (a line of its own) says so, with its number and its tare weight ("in case of SOC this is a
    //    required property": routes/edi.js refuses one without);
    //  - the empty pick-up the trucker plans (originEmptyContainerPickup), when the Pickup plan has one for the line.
    const iso = isoEquipmentCode(eq.type);
    const reefer = /^[0-9L][0-9A-Z]R/.test(iso);
    const nor = reefer && !!eq.nonOperatingReefer;
    const active = reefer && !nor && setPoint != null ? reeferSettings.dcsaFields(eq.reeferSettings || "", setPoint) : null;
    const soc = eq.shipperOwned || null;
    const emptyPickup = p.emptyPickupByLine?.[eq.line] || null;
    return {
      ISOEquipmentCode: iso,
      units: eq.count,
      ...(originDoor ? { containerPositionings: [{ ...(positionedAt ? { dateTime: positionedAt } : {}), location: originDoor.location }] } : {}),
      ...(emptyPickup ? { originEmptyContainerPickup: emptyPickup } : {}),
      ...(soc && clip(soc.containerNumber, 11) ? { equipmentReferences: [clip(soc.containerNumber, 11)] } : {}),
      ...(soc && Number(soc.tareWeightKg) > 0 ? { tareWeight: { value: Number(soc.tareWeightKg), unit: "KGM" } } : {}),
      isShipperOwned: !!soc,
      ...(reefer ? { isNonOperatingReefer: nor } : {}),
      ...(eq.totalWeightKg > 0 ? { cargoGrossWeight: { value: eq.totalWeightKg, unit: "KGM" } } : {}),
      ...(active ? { activeReeferSettings: active } : {}),
      ...(commodities.length ? { commodities } : {}),
    };
  });

  const shipmentLocations = [];
  const add = (code, place) => { const location = locationOf(place); if (location) shipmentLocations.push({ locationTypeCode: code, location }); };
  // The carrier's own haulage away from a door (2026-11-24, the send audit's P1): its inland terminal, container yard or CFS as
  // the place of receipt or delivery (p.originPlace / p.destinationPlace, routes/edi.js), receipt and delivery staying CY.
  if (originDoor) shipmentLocations.push({ locationTypeCode: "PRE", location: originDoor.location });
  else if (p.originPlace) shipmentLocations.push({ locationTypeCode: "PRE", location: p.originPlace });
  add("POL", p.pol);
  add("POD", p.pod);
  if (destinationDoor) shipmentLocations.push({ locationTypeCode: "PDE", location: destinationDoor.location });
  else if (p.destinationPlace) shipmentLocations.push({ locationTypeCode: "PDE", location: p.destinationPlace });

  const party = name => (clip(name, 70) ? { partyName: clip(name, 70) } : null);
  const contacts = c => (c && clip(c.name, 35) && (c.email || c.phone)
    ? [{ name: clip(c.name, 35), ...(c.email ? { email: clip(c.email, 100) } : {}), ...(c.phone ? { phone: clip(c.phone, 30) } : {}) }] : null);
  const address = a => (a && clip(a.street, 70) && clip(a.city, 35) && /^[A-Z]{2}$/.test(a.countryCode || "")
    ? { street: clip(a.street, 70), ...(clip(a.postCode, 10) ? { postCode: clip(a.postCode, 10) } : {}), city: clip(a.city, 35), countryCode: a.countryCode } : null);
  // The booking agent is CargoDesk's legal entity (left out when unknown: DCSA doesn't require one,
  // and a made-up name would be worse), with our customer number at the carrier for that entity
  // (identifyingCodes, provider ZZZ; Maersk Booking v2 checks it against its credentials). The carrier's
  // booking office is the carrier office covering the port of loading, located at its own UN/LOCODE
  // ("where the carrier booking office is located"), so the booking reaches the local office the
  // forwarder works with (the user, 2026-10-27 and 2026-11-16; lib/carrier-offices.js).
  const partyDetails = door => (door?.detailsOnParty ? {
    ...(door.partyAddress?.address ? { address: door.partyAddress.address } : {}),
    ...(door.partyAddress?.addressLines ? { addressLines: door.partyAddress.addressLines } : {}),
    ...(contacts(door.contact) ? { partyContactDetails: contacts(door.contact) } : {}),
  } : {});
  const agent = p.bookingAgent || (p.bookingAgentName ? { name: p.bookingAgentName } : null);
  const office = p.carrierBookingOffice;
  const identifyingCodes = list => (Array.isArray(list) ? list : [])
    .filter(c => c && clip(c.partyCode, 150) && clip(c.codeListProvider, 100))
    .map(c => ({ codeListProvider: clip(c.codeListProvider, 100), partyCode: clip(c.partyCode, 150), ...(clip(c.codeListName, 100) ? { codeListName: clip(c.codeListName, 100) } : {}) }));
  const agentCodes = identifyingCodes(agent?.identifyingCodes);
  // The shipper's and the consignee's own details on every booking (TKT-JV1SF2 point 1, 2026-11-23): p.shipperDetails /
  // p.consigneeDetails = { address?, addressLines?, contact?, identifyingCodes, taxLegalReferences } from the customer
  // profile (routes/edi.js dcsaBookingExtras). Only what's there goes.
  const taxRefs = list => (Array.isArray(list) ? list : [])
    .filter(t => t && clip(t.type, 50) && /^[A-Z]{2}$/.test(t.countryCode || "") && clip(t.value, 35))
    .map(t => ({ type: clip(t.type, 50), countryCode: t.countryCode, value: clip(t.value, 35) }));
  const ownDetails = d => {
    if (!d) return {};
    const codes = identifyingCodes(d.identifyingCodes), tax = taxRefs(d.taxLegalReferences);
    return {
      ...(d.address ? { address: d.address } : {}),
      ...(Array.isArray(d.addressLines) && d.addressLines.length ? { addressLines: d.addressLines } : {}),
      ...(contacts(d.contact) ? { partyContactDetails: contacts(d.contact) } : {}),
      ...(codes.length ? { identifyingCodes: codes } : {}),
      ...(tax.length ? { taxLegalReferences: tax } : {}),
    };
  };
  // Exactly one of the contract's number or a quotation reference (a Condition of Booking 2.0). A spot
  // offer gives the quotation reference; otherwise a shipment carries the number typed on it
  // (contractRef): on a SPOT shipment that is the carrier's quote, on any other (Customer Own, Pending,
  // a Central contract CargoDesk doesn't hold) the service contract. (Worked out before the parties: the service contract
  // owner goes only beside a contract number.)
  const typedIsQuote = p.contractType === "SPOT";
  const serviceContractReference = clip(p.contractNumber || (p.quotationReference || typedIsQuote ? "" : p.contractRef), 30);
  const quotationReference = !serviceContractReference ? clip(p.quotationReference || (typedIsQuote ? p.contractRef : ""), 35) : "";
  // A party's purchase order numbers (F1): each up to 35 characters.
  const pos = list => { const v = (Array.isArray(list) ? list : []).map(x => clip(x, 35)).filter(Boolean); return v.length ? { purchaseOrderReferences: v } : {}; };
  const documentParties = {
    ...(party(agent?.name) ? { bookingAgent: { ...party(agent.name), ...(contacts(agent.contact) ? { partyContactDetails: contacts(agent.contact) } : {}),
      ...(agentCodes.length ? { identifyingCodes: agentCodes } : {}) } } : {}),
    // At a carrier's door, the party whose premises it is carries the customer's details: its address and the person at the
    // door (detailsOnParty is false when the booking's shipper is an NVOCC rather than the cargo owner whose door it is);
    // they come last, so at a door the door's address and person are the ones sent.
    ...(party(p.shipperName) ? { shipper: { ...party(p.shipperName), ...ownDetails(p.shipperDetails), ...partyDetails(originDoor), ...pos(p.shipperPurchaseOrders) } } : {}),
    ...(party(p.consigneeName) ? { consignee: { ...party(p.consigneeName), ...ownDetails(p.consigneeDetails), ...partyDetails(destinationDoor), ...pos(p.consigneePurchaseOrders) } } : {}),
    // Who signed the contract with the carrier (F1, question 15 approved B): only beside the contract number it signed.
    ...(serviceContractReference && party(p.serviceContractOwner?.name) ? { serviceContractOwner: { ...party(p.serviceContractOwner.name), ...ownDetails(p.serviceContractOwner.details) } } : {}),
    // Who receives the original B/L (F1, question 13): its name only, and only when the booking asks for a bill of lading; its
    // eBL platform (sendToPlatform) goes in the Shipping Instructions, the only message that can say the B/L is electronic.
    ...(p.issueTo && party(p.issueTo.name) && p.requestOptionFields?.transportDocumentTypeCode === "BOL" ? { issueTo: party(p.issueTo.name) } : {}),
    ...(party(office?.name) && UNLOCODE.test(office.UNLocationCode || "") ? { carrierBookingOffice: {
      ...party(office.name), UNLocationCode: office.UNLocationCode,
      ...(address(office.address) ? { address: address(office.address) } : {}),
      ...(contacts(office.contact) ? { partyContactDetails: contacts(office.contact) } : {}),
    } } : {}),
    // The other parties (F1, 2026-11-25): p.otherParties = [{ partyFunction: N1 | N2 | NAC, name, details }] (routes/edi.js),
    // each with what its customer profile holds.
    ...((p.otherParties || []).filter(o => party(o.name) && /^[A-Z0-9]{2,3}$/.test(o.partyFunction || "")).length ? { other:
      p.otherParties.filter(o => party(o.name) && /^[A-Z0-9]{2,3}$/.test(o.partyFunction || ""))
        .map(o => ({ party: { ...party(o.name), ...ownDetails(o.details) }, partyFunction: o.partyFunction })) } : {}),
  };
  // A voyage number goes with the vessel or the service it belongs to (Booking 2.0: the service is
  // mandatory for a voyage without vessel details).
  const voyage = p.voyage && (p.vessel || p.service) ? clip(p.voyage, 50) : "";

  return {
    // CargoDesk's carrier codes are SCACs (MAEU, HLCU, EGLV…), NMFTA's code list.
    ...((p.carrierCode || shipment?.carrier_code) ? { carrierCode: clip(p.carrierCode || shipment.carrier_code, 4), carrierCodeListProvider: "NMFTA" } : {}),
    receiptTypeAtOrigin, deliveryTypeAtDestination,
    cargoMovementTypeAtOrigin: movement, cargoMovementTypeAtDestination: movement,
    isEquipmentSubstitutionAllowed: false,
    ...(p.vessel ? { vessel: { name: clip(p.vessel, 50), ...(p.vesselImo ? { vesselIMONumber: clip(p.vesselImo, 8) } : {}) } } : {}),
    ...(p.service ? { carrierServiceCode: clip(p.service, 11) } : {}),
    ...(voyage ? { carrierExportVoyageNumber: voyage } : {}),
    ...(p.etd ? { expectedDepartureDate: String(p.etd).slice(0, 10) } : {}),
    // F2 (2026-11-25): the carrier's routing picked from its Commercial Schedules, when there is one; when the goods are handed to
    // it at an inland place of receipt; how its own pre- and on-carriage moves.
    ...(clip(p.routingReference, 5000) ? { routingReference: clip(p.routingReference, 5000) } : {}),
    ...(/^\d{4}-\d{2}-\d{2}$/.test(p.departureFromReceipt || "") ? { expectedDepartureFromPlaceOfReceiptDate: p.departureFromReceipt } : {}),
    ...(p.preCarriageMode ? { requestedPreCarriageModeOfTransport: p.preCarriageMode } : {}),
    ...(p.onCarriageMode ? { requestedOnCarriageModeOfTransport: p.onCarriageMode } : {}),
    ...(serviceContractReference ? { serviceContractReference } : quotationReference ? { contractQuotationReference: quotationReference } : {}),
    // The payment terms set on the Carrier Booking (CPI, the office split): freight, origin and destination charges and
    // where the freight is payable; before they are set, the shipment's Freight Terms for the freight alone.
    ...(p.paymentTerms ? p.paymentTerms : freightTermOf(p.freightTerms) ? { freightPaymentTermCode: freightTermOf(p.freightTerms) } : {}),
    // Where the freight is paid: the carrier's billing office of the paying side (lib/carrier-offices.js), when the
    // payment terms didn't already carry it.
    ...(!p.paymentTerms?.invoicePayableAt && UNLOCODE.test(p.invoicePayableAt || "") ? { invoicePayableAt: { UNLocationCode: p.invoicePayableAt } } : {}),
    ...((p.incoTerms || p.incoterm) ? { incoTerms: clip(p.incoTerms || p.incoterm, 3) } : {}),
    ...(p.declaredValue != null && p.declaredValue !== "" && Number(p.declaredValue) > 0
      ? { declaredValue: Number(p.declaredValue), declaredValueCurrency: clip(p.declaredValueCurrency || "USD", 3) } : {}),
    ...(p.exportFilingItn ? { isExportDeclarationRequired: true, exportDeclarationReference: clip(p.exportFilingItn, 35) } : {}),
    // Our reference (TKT-JV1SF2 point 3, 2026-11-23): the shipment number as the Customer's Reference (CR), which carriers
    // echo back in Track & Trace.
    ...(clip(shipment?.id, 35) ? { references: [{ type: "CR", value: clip(shipment.id, 35) }] } : {}),
    // The transport document and loading (TKT-JV1SF2 point 5): only what's stated on the shipment (lib/booking-request-options.js).
    // The arrival window (F2) never goes with a routing reference: Booking 2.0.4, "If routingReference is provided - this
    // property MUST not be provided" (routes/edi.js warns).
    ...Object.fromEntries(Object.entries(p.requestOptionFields || {}).filter(([k]) => !(clip(p.routingReference, 5000) && /^expectedArrivalAtPlaceOfDelivery/.test(k)))),
    documentParties,
    shipmentLocations,
    requestedEquipments,
  };
}

// ─── Booking 2.0 "Condition" rules ───────────────────────────────────────────
// The spec writes these in descriptions, where schema validation can't see them; a carrier enforces
// them. → what the booking still needs, in plain words ([] when it may be sent).
function bookingConditionProblems(b = {}) {
  const problems = [];
  if (!b.serviceContractReference && !b.contractQuotationReference)
    problems.push("the service contract number (or the carrier's quotation reference for a spot booking)");
  if (b.serviceContractReference && b.contractQuotationReference)
    problems.push("only one of the service contract number and the quotation reference");
  const sailing = b.carrierExportVoyageNumber && (b.vessel?.name || b.carrierServiceCode || b.carrierServiceName);
  if (!b.expectedDepartureDate && !sailing && !(b.expectedArrivalAtPlaceOfDeliveryStartDate && b.expectedArrivalAtPlaceOfDeliveryEndDate))
    problems.push("the ETD, or the vessel and voyage");
  if (b.carrierExportVoyageNumber && !b.vessel?.name && !b.carrierServiceCode && !b.carrierServiceName)
    problems.push("the vessel or the service of the voyage");
  if (b.declaredValue !== undefined && !b.declaredValueCurrency) problems.push("the currency of the declared value");
  // F1–F4 (2026-11-25, "DCSA standardization 100%"): the Conditions their fields carry.
  if (b.routingReference && (b.expectedArrivalAtPlaceOfDeliveryStartDate || b.expectedArrivalAtPlaceOfDeliveryEndDate))
    problems.push("no arrival window with a routing reference");
  if (!!b.expectedArrivalAtPlaceOfDeliveryStartDate !== !!b.expectedArrivalAtPlaceOfDeliveryEndDate)
    problems.push("both days of the arrival window");
  if (b.documentParties?.issueTo?.sendToPlatform) problems.push("no eBL platform in a booking (it can't say the B/L is electronic)");
  for (const [i, e] of (b.requestedEquipments || []).entries()) {
    const reefer = /^[0-9L][0-9A-Z]R/.test(e.ISOEquipmentCode || "");
    if (e.isNonOperatingReefer !== undefined && !reefer) problems.push(`equipment line ${i + 1}: non-operating applies only to a reefer`);
    if (e.activeReeferSettings && e.isNonOperatingReefer !== false) problems.push(`equipment line ${i + 1}: reefer settings only for an operating reefer`);
    if (e.isShipperOwned && !e.tareWeight) problems.push(`equipment line ${i + 1}: the tare weight of a shipper-owned container`);
    if (e.containerPositionings?.length && b.receiptTypeAtOrigin !== "SD") problems.push(`equipment line ${i + 1}: container positioning only at a store door`);
  }
  return problems;
}
const conditionsRefusal = b => {
  const problems = bookingConditionProblems(b);
  return problems.length ? { ok: false, invalid: true, problems, error: `Not sent: a DCSA booking needs ${problems.join(", ")}` } : null;
};

const bookingPath = ref => `/v2/bookings/${encodeURIComponent(ref)}`;

// ─── Booking 2.0 ─────────────────────────────────────────────────────────────
// POST /v2/bookings → 202 + { carrierBookingRequestReference }.
async function createBooking(config, dcsaPayload) {
  const refused = conditionsRefusal(dcsaPayload);
  if (refused) return refused;
  const r = await call(config, "POST", "/v2/bookings", { body: dcsaPayload, expect: [202], spec: ["bkg", "/v2/bookings"] });
  if (!r.ok) return r;
  if (!r.raw?.carrierBookingRequestReference) return { ok: false, error: "Carrier accepted but returned no carrierBookingRequestReference", raw: r.raw };
  return { ok: true, carrierBookingRequestReference: r.raw.carrierBookingRequestReference, raw: r.raw };
}

// PUT /v2/bookings/{ref} → 202, empty body. An update while the request is open (RECEIVED,
// PENDING_UPDATE, UPDATE_RECEIVED) or an amendment to a CONFIRMED booking — same call, the carrier
// tells them apart by the booking's state. ref = carrierBookingReference once known, else the
// carrierBookingRequestReference.
async function updateBooking(config, ref, dcsaPayload) {
  const refused = conditionsRefusal(dcsaPayload);
  if (refused) return refused;
  return call(config, "PUT", bookingPath(ref), { body: dcsaPayload, expect: [202], spec: ["bkg", "/v2/bookings/{bookingReference}"] });
}

// PATCH /v2/bookings/{ref} → 202. Before confirmation the shipper simply cancels
// (bookingStatus CANCELLED); a CONFIRMED booking can only be asked to cancel
// (bookingCancellationStatus CANCELLATION_RECEIVED) — the carrier answers later with
// CANCELLATION_CONFIRMED or CANCELLATION_DECLINED.
async function cancelBooking(config, ref, { confirmed = false, reason = "" } = {}) {
  const body = confirmed
    ? { bookingCancellationStatus: "CANCELLATION_RECEIVED", ...(reason ? { reason: clip(reason, 5000) } : {}) }
    : { bookingStatus: "CANCELLED", ...(reason ? { reason: clip(reason, 5000) } : {}) };
  return call(config, "PATCH", bookingPath(ref), { body, expect: [202], spec: ["bkg", "/v2/bookings/{bookingReference}"] });
}

// PATCH /v2/bookings/{carrierBookingReference} → 202. Withdraws an amendment the carrier hasn't answered (UseCase 9,
// amendedBookingStatus AMENDMENT_CANCELLED; the gap review's L5, 2026-11-24). The spec: only with the carrier's booking
// number in the path, and only while the amendment is AMENDMENT_RECEIVED; the booking stays confirmed as it was.
async function cancelAmendment(config, carrierBookingReference, { reason = "" } = {}) {
  const body = { amendedBookingStatus: "AMENDMENT_CANCELLED", ...(reason ? { reason: clip(reason, 5000) } : {}) };
  const r = await call(config, "PATCH", bookingPath(carrierBookingReference), { body, expect: [202], spec: ["bkg", "/v2/bookings/{bookingReference}"] });
  return r.ok ? { ...r, body } : r;
}

// GET /v2/bookings/{ref} → 200 Booking. The polling path when no notification arrives.
async function getBookingStatus(config, ref) {
  const r = await call(config, "GET", bookingPath(ref), { expect: [200], spec: ["bkg", "/v2/bookings/{bookingReference}"] });
  if (!r.ok) return r;
  return { ok: true, state: normalizeBookingState(r.raw || {}), raw: r.raw };
}

// The connection's check (System Health → Carriers, story TKT-CDKTEN, 2026-12-01): sign in and ask for a booking that can't exist.
// "Not found" (404) proves the carrier's API answers and CargoDesk is signed in; nothing is created at the carrier.
async function healthCheck(config) {
  const path = bookingPath("CARGODESK-HEALTH-CHECK");
  const r = await call(config, "GET", path, { expect: [200, 404] });
  return r.ok ? { ok: true } : { ...r, request: `GET ${path}` };
}

// The three status fields DCSA tracks, from a notification's `data` or a GET Booking alike.
function normalizeBookingState(obj = {}) {
  return {
    bookingStatus: obj.bookingStatus || "",
    amendedBookingStatus: obj.amendedBookingStatus || "",
    bookingCancellationStatus: obj.bookingCancellationStatus || "",
    carrierBookingRequestReference: obj.carrierBookingRequestReference || null,
    carrierBookingReference: obj.carrierBookingReference || null,
    feedbacks: Array.isArray(obj.feedbacks) ? obj.feedbacks : [],
  };
}

// A short label for a state, used as carrier_bookings.last_response_status.
const STATUS_LABEL = {
  RECEIVED: "received", UPDATE_RECEIVED: "received", PENDING_UPDATE: "update_requested", PENDING_AMENDMENT: "update_requested",
  CONFIRMED: "confirmed", REJECTED: "rejected", DECLINED: "rejected", CANCELLED: "cancelled", COMPLETED: "completed",
};

// A notification (POST /v2/booking-notifications) is a CloudEvent: { specversion, id, source,
// type: "org.dcsa.booking.v2", time, …, data: { bookingStatus, carrierBookingRequestReference, … } }.
// A flat body (the v0.91.0 shape, still sent by the Test Tools simulator) is read the same way.
function parseCallback(body = {}) {
  const data = body && typeof body.data === "object" && body.data ? body.data : body;
  const state = normalizeBookingState(data);
  return {
    status: STATUS_LABEL[state.bookingStatus] || "update_requested",
    state,
    eventId: body.id || null,
    bookingRef: state.carrierBookingReference,
    carrierBookingRequestReference: state.carrierBookingRequestReference,
    raw: body,
  };
}

// DCSA leaves notification authentication to the integration (the spec's notification endpoint
// has no security scheme). This HMAC-SHA256 header check is a disclosed default pending a real
// carrier's scheme (TKT-HWCWCI) — the same HMAC + timingSafeEqual technique lib/shareToken.js uses.
function verifyCallback(rawBody, headers, config) {
  if (!config.webhookSecret) return false;
  const signatureHeader = headers["x-dcsa-signature"] || headers["X-DCSA-Signature"];
  if (!signatureHeader) return false;
  const expected = crypto.createHmac("sha256", config.webhookSecret).update(rawBody).digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const gotBuf = Buffer.from(String(signatureHeader).replace(/^sha256=/, ""), "utf8");
  if (expectedBuf.length !== gotBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, gotBuf);
}

// ─── Track & Trace 3.0 ───────────────────────────────────────────────────────
// GET /events?carrierBookingReference=…&eventTypes=EQUIPMENT,TRANSPORT (API-Version 3.0.0) →
// { events: [...] }, each answer checked against the spec. Pages with the Next-Page-Cursor header
// (up to 10 pages). Was T&T 2.2's /v2/events until 2026-10-27, against a vendored 3.0 spec.
async function getEvents(config, { carrierBookingReference, eventTypes = ["SHIPMENT", "TRANSPORT", "EQUIPMENT"] } = {}) {
  if (!carrierBookingReference) return { ok: false, error: "A carrierBookingReference is needed to ask for events" };
  const events = [];
  let cursor = null;
  for (let page = 0; page < 10; page++) {
    const r = await call(config, "GET", "/events", {
      query: { carrierBookingReference, eventTypes: eventTypes.join(","), limit: "100", ...(cursor ? { cursor } : {}) },
      expect: [200], spec: ["tnt", "/events"],
    });
    if (!r.ok) return r;
    events.push(...(Array.isArray(r.raw?.events) ? r.raw.events : []));
    cursor = r.headers?.get?.("Next-Page-Cursor");
    if (!cursor) break;
  }
  return { ok: true, events };
}

// ─── Commercial Schedules 1.0 ────────────────────────────────────────────────
// One PointToPoint routing → the sailing shape routes/system.js already returns (catalogSailings /
// mockSailings), so the sailing picker needs no change. The first vessel leg gives the vessel,
// service and voyage; a multi-leg routing carries its legs like a catalog sailing does.
function mapPointToPoint(route, { pol, pod, carrierCode } = {}) {
  const legs = Array.isArray(route.legs) ? [...route.legs].sort((a, b) => (a.sequenceNumber || 0) - (b.sequenceNumber || 0)) : [];
  const legOf = l => {
    const sp = (l.transport?.servicePartners || [])[0] || {};
    return {
      pol: l.departure?.location?.UNLocationCode || "", pod: l.arrival?.location?.UNLocationCode || "",
      etd: String(l.departure?.dateTime || "").slice(0, 10), eta: String(l.arrival?.dateTime || "").slice(0, 10),
      vesselName: l.transport?.vessel?.name || "", vesselImo: l.transport?.vessel?.vesselIMONumber || "",
      voyageNumber: sp.carrierExportVoyageNumber || sp.carrierImportVoyageNumber || "", service: sp.carrierServiceCode || "",
      carrier: sp.carrierCode || carrierCode || "", mode: l.transport?.modeOfTransport || "",
    };
  };
  const mapped = legs.map(legOf);
  const vesselLegs = mapped.filter(l => l.mode === "VESSEL");
  const main = vesselLegs[0] || mapped[0] || {};
  const first = mapped[0] || {}, last = mapped[mapped.length - 1] || {};
  return {
    carrier: carrierCode || main.carrier || "", vesselName: main.vesselName || "—", vesselImo: main.vesselImo || "",
    voyageNumber: main.voyageNumber || "", service: main.service || "—",
    pol: pol || first.pol, pod: pod || last.pod,
    etd: String(route.placeOfReceipt?.dateTime || "").slice(0, 10) || first.etd,
    eta: String(route.placeOfDelivery?.dateTime || "").slice(0, 10) || last.eta,
    transitDays: route.transitTime || 0,
    legs: mapped.length >= 2 ? mapped.map(({ mode, ...l }) => l) : null,
    isMock: false, source: "live",
    ...(route.routingReference ? { routingReference: route.routingReference } : {}),
  };
}

// GET /v1/point-to-point-routes?placeOfReceipt=…&placeOfDelivery=… (both required) → PointToPoint[].
async function searchSchedules(config, { pol, pod, carrierCode, weeks = 4 } = {}) {
  const start = new Date();
  const end = new Date(start.getTime() + Math.max(1, weeks) * 7 * 86400000);
  const r = await call(config, "GET", "/v1/point-to-point-routes", {
    query: { placeOfReceipt: pol || "", placeOfDelivery: pod || "", departureStartDate: start.toISOString().slice(0, 10),
      departureEndDate: end.toISOString().slice(0, 10), limit: "50" },
    expect: [200], spec: ["cs", "/v1/point-to-point-routes"],
  });
  if (!r.ok) return r;
  const routes = Array.isArray(r.raw) ? r.raw : [];
  return { ok: true, sailings: routes.map(route => mapPointToPoint(route, { pol, pod, carrierCode })) };
}

module.exports = {
  adapterKey: ADAPTER_KEY,
  buildBookingRequest, bookingConditionProblems, createBooking, updateBooking, cancelBooking, cancelAmendment, getBookingStatus,
  normalizeBookingState, parseCallback, verifyCallback, healthCheck,
  getEvents, searchSchedules, mapPointToPoint, isoEquipmentCode,
};
