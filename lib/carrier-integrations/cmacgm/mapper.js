"use strict";
// DCSA Booking 2.0.4 + the CMA CGM extension → CMA CGM's Booking Request 1.12.0 (the CarrierBooking API Hub, 2026-11-27, epic
// TKT-88BNTD story H3; the research document's sections 3–5, https://claude.ai/artifact/HAv1rXfpxuTUpDXwSeEzhq). Pure.
//
//   lookupsNeeded(dcsa)                    → { scac, unlocodes: [...] }   what the connector looks up first (lookups.js)
//   buildCmaBooking(dcsa, input, refs)     → { body, query, extension, warnings, problems }
//
// input = { booking: <stored booking part>, lines: [{ index (1-based, in requestedEquipments), containers: [{ id, number,
//           value: <stored container part> }] }], behalfOfDefault: the customer's CMA partner code,
//           emptyPickupOperatorDefault: the Pickup service's trucker, the empty's operator when none is stated (2026-12-01) }
// refs  = { shippingCompany: "0001", locations: { "FRFOS": { internalCode, name } | { problem } } }
//
// The rules (the research document, decided 2026-11-27):
//   - everything DCSA has a field for comes from the DCSA body; the extension holds only what DCSA can't say;
//   - a DCSA value CMA can't take is dropped and named in a warning, never a refusal on CargoDesk's side;
//   - nothing is invented: a value CMA requires that neither side holds is a problem (the send is refused, with what to add);
//   - CMA's own documented rules are checked before sending (HZ1–HZ4, the reefer's ranges, EPU_ERR, SOC_ERR).

const NAME = "cmacgm.bookingrequest.v1";
const PARTNER_LIST = /cma\s*cgm\s*partner\s*code/i;
const regionName = (() => { try { return new Intl.DisplayNames(["en"], { type: "region" }); } catch { return null; } })();
const countryName = iso => { const c = String(iso || "").toUpperCase(); try { return (regionName && /^[A-Z]{2}$/.test(c) && regionName.of(c)) || c; } catch { return c; } };
const clip = (s, n) => String(s ?? "").trim().slice(0, n);
const has = v => v !== undefined && v !== null && v !== "";
const round = (n, d = 3) => Math.round(Number(n) * 10 ** d) / 10 ** d;
const toKg = w => (!w || !has(w.value) ? null : w.unit === "LBR" ? round(Number(w.value) * 0.45359237) : Number(w.value));
const toM3 = v => (!v || !has(v.value) ? null : v.unit === "FTQ" ? round(Number(v.value) * 0.0283168466) : Number(v.value));

// DCSA's requested modes → CMA's words. exportTransport/importTransport and the empty pick-up take only Road, Rail or Barge.
const MODE3 = { TRUCK: "Road", RAIL: "Rail", BARGE: "Barge" };

const isReefer = iso => /^[0-9L][0-9A-Z]R/.test(String(iso || ""));
const partnerCodeOf = party => (party?.identifyingCodes || []).find(c => c.codeListProvider === "ZZZ" && PARTNER_LIST.test(c.codeListName || ""))?.partyCode || "";

function lookupsNeeded(dcsa = {}) {
  const codes = new Set();
  const add = l => { const c = String(l?.UNLocationCode || "").toUpperCase(); if (/^[A-Z]{2}[A-Z2-9]{3}$/.test(c)) codes.add(c); };
  for (const s of dcsa.shipmentLocations || []) add(s.location);
  add(dcsa.invoicePayableAt);
  for (const e of dcsa.requestedEquipments || []) add(e.originEmptyContainerPickup?.depotReleaseLocation);
  return { scac: clip(dcsa.carrierCode, 4).toUpperCase(), unlocodes: [...codes] };
}

function buildCmaBooking(dcsa = {}, input = {}, refs = {}) {
  const warnings = [], problems = [];
  const warn = s => { if (!warnings.includes(s)) warnings.push(s); };
  const problem = s => { if (!problems.includes(s)) problems.push(s); };
  const locs = refs.locations || {};

  // A DCSA location → CMA's Location/Place: the name, CMA's own code (looked up), the UN/LOCODE as a codification.
  const place = (l, what, { needCode = true } = {}) => {
    if (!l) return null;
    const code = String(l.UNLocationCode || "").toUpperCase();
    const out = {};
    if (l.locationName) out.name = clip(l.locationName, 100);
    if (code) {
      const found = locs[code];
      if (found?.internalCode) { out.internalCode = found.internalCode; if (!out.name && found.name) out.name = found.name; }
      else if (needCode) problem(found?.problem || `${what}: CMA CGM's location code for ${code} wasn't looked up`);
      out.locationCodifications = [{ codificationType: "UN/Locode", codification: code }];
    } else if (l.geoCoordinate) {
      out.locationCodifications = [{ codificationType: "Coordinate", codification: `${l.geoCoordinate.latitude},${l.geoCoordinate.longitude}` }];
    }
    if (l.facility) warn(`${what}: the terminal (${l.facility.facilityCode}) isn't sent: CMA CGM's facility codes aren't DCSA's`);
    return Object.keys(out).length ? out : null;
  };
  const addressOf = (a, lines, fullName) => {
    const out = {};
    if (fullName) out.fullName = clip(fullName, 100);
    const parts = Array.isArray(lines) && lines.length ? lines : a ? [[a.street, a.streetNumber].filter(Boolean).join(" ")] : [];
    parts.slice(0, 3).forEach((x, i) => { if (clip(x, 250)) out[`address${i + 1}`] = clip(x, 250); });
    if (a) {
      if (a.postCode) out.zipCode = clip(a.postCode, 10);
      if (a.stateRegion) out.stateOrProvince = clip(a.stateRegion, 65);
      if (a.city) out.city = clip(a.city, 35);
      if (a.countryCode) out.country = countryName(a.countryCode);
    }
    return Object.keys(out).filter(k => k !== "fullName").length ? out : null;
  };
  const contactOf = c => (c ? Object.fromEntries(Object.entries({ name: clip(c.name, 100), emailAddress: clip(c.email, 100), telephone: clip(c.phone, 30) }).filter(([, v]) => v)) : null);

  const loc = code => (dcsa.shipmentLocations || []).find(s => s.locationTypeCode === code)?.location || null;
  const pol = loc("POL"), pod = loc("POD"), pre = loc("PRE"), pde = loc("PDE");
  const parties = dcsa.documentParties || {};

  // ── The carrier and the contract ──
  const body = {};
  const cr = (dcsa.references || []).find(r => r.type === "CR")?.value;
  if (cr) body.electronicCustomerReference = clip(cr, 35);
  if (refs.shippingCompany) body.shippingCompany = refs.shippingCompany;
  else problem(`CMA CGM's shipping company code for ${dcsa.carrierCode || "the carrier"} wasn't looked up`);
  const agreement = dcsa.serviceContractReference || dcsa.contractQuotationReference;
  if (agreement) body.agreementReference = clip(agreement, 35);
  else problem("CMA CGM needs the contract or quotation (agreementReference)");

  // ── Ports and haulage ──
  const pl = place(pol, "Port of loading"), pd = place(pod, "Port of discharge");
  if (pl) body.portOfLoading = pl; else problem("CMA CGM needs the port of loading");
  if (pd) body.portOfDischarge = pd; else problem("CMA CGM needs the port of discharge");

  const preMode = MODE3[dcsa.requestedPreCarriageModeOfTransport];
  const onMode = MODE3[dcsa.requestedOnCarriageModeOfTransport];
  const shipper = parties.shipper, consignee = parties.consignee;
  const positionings = (dcsa.requestedEquipments || []).flatMap(e => e.containerPositionings || []).map(p => p.dateTime).filter(Boolean).sort();
  if (dcsa.receiptTypeAtOrigin === "SD") {
    const p = place(pre, "Place of receipt", { needCode: false }) || {};
    const addr = addressOf(pre?.address, pre?.addressLines, pre?.locationName || shipper?.partyName);
    // DCSA has no contact on a place: the person at the door rides on the shipper party.
    const contact = contactOf(shipper?.partyContactDetails?.[0]);
    body.exportTransport = { haulageMode: "Carrier", movementType: "Door",
      placeOfReceipt: { ...p, ...(positionings[0] ? { collectionDate: positionings[0] } : {}), ...(addr ? { address: addr } : {}), ...(contact && Object.keys(contact).length ? { contact } : {}) },
      ...(preMode ? { meanOfTransport: preMode } : {}) };
    if (!preMode) problem(dcsa.requestedPreCarriageModeOfTransport
      ? `CMA CGM takes one way to reach the door (truck, rail or barge), not ${dcsa.requestedPreCarriageModeOfTransport.toLowerCase().replace("_", " and ")}`
      : "CMA CGM needs how its haulage reaches the door: truck, rail or barge (pre-carriage mode)");
  } else if (pre) {
    body.exportTransport = { haulageMode: "Carrier", movementType: "Ramp", placeOfReceipt: place(pre, "Place of receipt") || {}, ...(preMode ? { meanOfTransport: preMode } : {}) };
  } else {
    body.exportTransport = { haulageMode: "Merchant", movementType: "Port", ...(preMode ? { meanOfTransport: preMode } : {}) };
  }
  if (dcsa.requestedPreCarriageModeOfTransport && !preMode && dcsa.receiptTypeAtOrigin !== "SD")
    warn(`Pre-carriage by ${dcsa.requestedPreCarriageModeOfTransport.toLowerCase().replace("_", " and ")} isn't sent: CMA CGM takes truck, rail or barge`);
  if (dcsa.deliveryTypeAtDestination === "SD") {
    const p = place(pde, "Place of delivery", { needCode: false }) || {};
    const addr = addressOf(pde?.address, pde?.addressLines, pde?.locationName || consignee?.partyName);
    body.importTransport = { haulageMode: "Carrier", movementType: "Door", placeOfDelivery: { ...p, ...(addr ? { address: addr } : {}) }, ...(onMode ? { meanOfTransport: onMode } : {}) };
  } else if (pde) {
    body.importTransport = { haulageMode: "Carrier", movementType: "Ramp", placeOfDelivery: place(pde, "Place of delivery") || {}, ...(onMode ? { meanOfTransport: onMode } : {}) };
  } else {
    body.importTransport = { haulageMode: "Merchant", movementType: "Port", ...(onMode ? { meanOfTransport: onMode } : {}) };
  }
  if (dcsa.requestedOnCarriageModeOfTransport && !onMode)
    warn(`On-carriage by ${dcsa.requestedOnCarriageModeOfTransport.toLowerCase().replace("_", " and ")} isn't sent: CMA CGM takes truck, rail or barge`);
  if (dcsa.expectedDepartureFromPlaceOfReceiptDate) warn("The departure date from the place of receipt isn't sent: CMA CGM has no field for it");
  body.shippingtype = "Laden";

  // ── Freight ──
  const pay = place(dcsa.invoicePayableAt, "Freight payable at");
  if (pay) body.freightPayableAt = pay;
  const mode = { PRE: "Prepaid", COL: "Collect" }[dcsa.freightPaymentTermCode];
  if (mode) body.freightPaymentMode = mode; else problem("CMA CGM needs the freight as prepaid or collect");
  if (dcsa.originChargesPaymentTermCode || dcsa.destinationChargesPaymentTermCode)
    warn("Origin and destination charges terms aren't sent: CMA CGM takes the freight's terms only");

  // ── Parties ──
  const behalfOf = clip(input.booking?.behalfOf || input.behalfOfDefault || "", 20);
  // CargoDesk books for its customers, a third party at CMA (the user's question 4, 2026-11-27): CMA requires behalfOf then.
  if (!behalfOf) problem(`CMA CGM needs the CMA partner code of the customer you book for${input.bookingForName ? ` (${input.bookingForName})` : ""}: add it to the customer's identifiers, or type it in the booking's CMA CGM details`);
  const cmaParties = [];
  const partyOf = (p, role) => {
    if (!p?.partyName) return null;
    const code = partnerCodeOf(p);
    const vat = (p.taxLegalReferences || []).find(t => t.type === "VAT");
    const others = (p.taxLegalReferences || []).filter(t => t.type !== "VAT");
    if (others.length) warn(`${p.partyName}: ${others.map(t => t.type).join(", ")} isn't sent: CMA CGM's local legal identifiers use its own codes`);
    // Identifying codes other than the CMA partner code (LEI, DUNS, an eBL platform's id…): CMA knows a party by its own code.
    const otherCodes = (p.identifyingCodes || []).filter(c => !(c.codeListProvider === "ZZZ" && PARTNER_LIST.test(c.codeListName || "")));
    if (otherCodes.length) warn(`${p.partyName}: ${[...new Set(otherCodes.map(c => c.codeListName || c.codeListProvider))].join(", ")} isn't sent: CMA CGM knows a party by its partner code`);
    const addr = addressOf(p.address, p.addressLines);
    const contact = contactOf(p.partyContactDetails?.[0]);
    if (p.purchaseOrderReferences?.length) warn(`${p.partyName}'s purchase orders aren't sent: CMA CGM has no field for them`);
    return {
      ...(code ? { code } : {}),
      ...(behalfOf && code === behalfOf ? { bookingParty: true } : {}),
      role, name: clip(p.partyName, 100),
      ...(addr ? { address: addr } : {}),
      ...(vat ? { vatNumber: clip(vat.value, 35) } : {}),
      ...(contact && Object.keys(contact).length ? { contact } : {}),
    };
  };
  const agent = parties.bookingAgent;
  if (agent?.partyName) {
    const code = (agent.identifyingCodes || []).find(c => c.codeListProvider === "ZZZ")?.partyCode || "";
    const contact = contactOf(agent.partyContactDetails?.[0]);
    // Booking for a customer: we are its third-party booking agent; otherwise we are the booking party, as forwarder.
    cmaParties.push({ ...(code ? { code: clip(code, 20) } : {}), ...(!behalfOf ? { bookingParty: true } : {}), role: behalfOf ? "3BA" : "FOR",
      name: clip(agent.partyName, 100), ...(contact && Object.keys(contact).length ? { contact } : {}) });
  }
  for (const [p, role] of [[shipper, "SHP"], [consignee, "CEE"]]) { const x = partyOf(p, role); if (x) cmaParties.push(x); }
  for (const o of parties.other || []) {
    const role = { N1: "NOT", N2: "NO2" }[o.partyFunction];
    if (role) { const x = partyOf(o.party, role); if (x) cmaParties.push(x); }
    else warn(`${o.party?.partyName || "A party"} (${o.partyFunction}) isn't sent: CMA CGM has no such party role`);
  }
  if (parties.serviceContractOwner) warn("The service contract owner isn't sent: CMA CGM has no field for it");
  if (parties.issueTo) warn("Who receives the B/L isn't sent: CMA CGM's booking has no field for it");
  if (parties.carrierBookingOffice) warn("The carrier's booking office isn't sent: CMA CGM routes the booking itself");
  if (cmaParties.length) body.parties = cmaParties;

  // ── The sailing ──
  if (dcsa.carrierExportVoyageNumber || dcsa.carrierServiceCode || dcsa.vessel?.vesselIMONumber) {
    body.journeyLegs = [{
      legSequence: 1,
      ...(body.portOfLoading ? { pointFrom: { location: body.portOfLoading } } : {}),
      transportation: {
        meanOfTransport: "Vessel",
        ...(dcsa.vessel?.vesselIMONumber ? { vehicule: { vehiculeType: "Vessel", reference: dcsa.vessel.vesselIMONumber, referenceType: "IMO" } } : {}),
        ...((dcsa.carrierExportVoyageNumber || dcsa.carrierServiceCode) ? { voyage: {
          ...(dcsa.carrierExportVoyageNumber ? { voyageReference: clip(dcsa.carrierExportVoyageNumber, 50) } : {}),
          ...(dcsa.carrierServiceCode ? { service: { code: clip(dcsa.carrierServiceCode, 11) } } : {}) } } : {}),
      },
    }];
  }
  if (dcsa.vessel?.name && !dcsa.vessel.vesselIMONumber) warn(`The vessel ${dcsa.vessel.name} isn't sent: CMA CGM takes a vessel by its IMO number`);
  if (dcsa.routingReference) warn("The routing reference isn't sent: CMA CGM's booking has no field for it");
  const arrStart = dcsa.expectedArrivalAtPlaceOfDeliveryStartDate, arrEnd = dcsa.expectedArrivalAtPlaceOfDeliveryEndDate;
  if (dcsa.expectedDepartureDate || arrEnd) {
    body.journeyDate = { ...(dcsa.expectedDepartureDate ? { departureDate: dcsa.expectedDepartureDate } : {}), ...(arrEnd ? { arrivalDate: arrEnd } : {}) };
    if (arrStart && arrEnd && arrStart !== arrEnd) warn(`The arrival window goes as its last day (${arrEnd}): CMA CGM takes one arrival date`);
  }

  // ── Equipment ──
  const lines = new Map((input.lines || []).map(l => [l.index, l]));
  const extLines = [];
  const carrierHaulage = body.exportTransport.haulageMode === "Carrier";
  body.cargos = (dcsa.requestedEquipments || []).map((e, i) => {
    const n = i + 1, what = `Equipment line ${n} (${e.units} × ${e.ISOEquipmentCode})`;
    // The line's containers must agree on their CMA values: CMA takes one value per cargo line.
    const own = lines.get(n)?.containers || [];
    const stated = own.filter(c => c.value && Object.keys(c.value).length);
    const key = v => JSON.stringify(v || {});
    if (stated.length && (stated.length !== own.length || new Set(stated.map(c => key(c.value))).size > 1)) {
      const names = own.map(c => c.number || c.id).join(", ");
      problem(`${what}: ${names} must have the same CMA CGM details (they go to CMA CGM as one cargo line)`);
    }
    const x = stated[0]?.value || {};
    const commodities = e.commodities || [];
    const hs = commodities.flatMap(c => c.extendedHSCodes || c.HSCodes || []);
    const cargo = { equipmentIsoCode: e.ISOEquipmentCode, equipmentQuantity: e.units };
    if (e.isShipperOwned !== undefined) cargo.shipperOwnedContainer = !!e.isShipperOwned;
    if (e.equipmentReferences?.length) {
      cargo.equipmentReferences = e.equipmentReferences;
      if (e.equipmentReferences.length > e.units) problem(`${what}: more container numbers than containers (CMA CGM's SOC_ERR)`);
    }
    if (e.tareWeight) warn(`${what}: the shipper-owned container's tare weight isn't sent: CMA CGM has no field for it`);
    if (hs[0]) cargo.commodityCode = hs[0]; else problem(`${what}: CMA CGM needs an HS code`);
    if (new Set(hs).size > 1) warn(`${what}: CMA CGM takes one HS code per line; sent ${hs[0]}, not ${[...new Set(hs)].slice(1).join(", ")}`);
    if (commodities[0]?.commodityType) cargo.commodityDescription = clip(commodities[0].commodityType, 550);
    const weight = toKg(e.cargoGrossWeight) ?? (commodities.length ? round(commodities.reduce((s, c) => s + (toKg(c.cargoGrossWeight) || 0), 0)) : null);
    if (weight > 0) { cargo.weight = weight; cargo.weightUOM = "KGM"; } else problem(`${what}: CMA CGM needs the cargo weight`);
    const volume = commodities.reduce((s, c) => s + (toM3(c.cargoGrossVolume) || 0), 0);
    if (volume > 0) { cargo.volume = round(volume); cargo.volumeUOM = "MTQ"; }
    if (commodities.some(c => c.extendedNationalCommodityCodes || c.exportLicense)) warn(`${what}: national commodity codes and export licences aren't sent: CMA CGM has no field for them`);

    // Dangerous goods, per commodity's outer packaging.
    const items = [];
    for (const c of commodities) {
      const dgs = c.outerPackaging?.dangerousGoods || [];
      if (!dgs.length) continue;
      const pkgs = c.outerPackaging.numberOfPackages;
      const goods = dgs.map(d => {
        const tag = `${what}, UN ${d.UNNumber || d.NANumber || "?"}`;
        if (!d.UNNumber) problem(`${tag}: CMA CGM takes a UN number only`);
        const ext = (x.dangerousGoods || []).find(g => g.unNumber === d.UNNumber) || {};
        const gross = toKg(d.grossWeight), net = toKg(d.netWeight);
        if (!(gross > 0)) problem(`${tag}: CMA CGM needs the gross weight (HZ3_ERR)`);
        if (!(net > 0)) problem(`${tag}: CMA CGM needs the net weight (HZ3_ERR)`);
        if (gross > 0 && net > gross) problem(`${tag}: the net weight is more than the gross (CMA CGM's HZ4_ERR)`);
        if (!has(pkgs)) problem(`${tag}: CMA CGM needs the number of outer packages`);
        const flash = d.limits && has(d.limits.flashPoint) ? (d.limits.temperatureUnit === "FAH" ? round((Number(d.limits.flashPoint) - 32) * 5 / 9, 1) : Number(d.limits.flashPoint)) : null;
        const inner = d.innerPackagings || [];
        if (inner.length > 1) warn(`${tag}: CMA CGM takes one inner packaging; sent the first of ${inner.length}`);
        if (inner.some(p => p.material)) warn(`${tag}: the inner packaging's material isn't sent: CMA CGM has no field for it`);
        if ((d.segregationGroups || []).length > 1) warn(`${tag}: CMA CGM takes one segregation group; sent ${d.segregationGroups[0]}`);
        const trueFacts = [["isExceptedQuantity", "excepted quantity"], ["isSalvagePackings", "salvage packaging"], ["isEmptyUncleanedResidue", "empty uncleaned residue"],
          ["isWaste", "waste"], ["isHot", "hot"], ["isCompetentAuthorityApprovalRequired", "approval required"], ["isReportableQuantity", "reportable quantity"]]
          .filter(([k]) => d[k] === true).map(([, w]) => w);
        if (trueFacts.length) warn(`${tag}: ${trueFacts.join(", ")} isn't sent: CMA CGM's booking has no field for it; say it in a dangerous goods comment`);
        if (d.subsidiaryRisks?.length || d.competentAuthorityApproval) warn(`${tag}: subsidiary risks and the competent authority approval aren't sent: CMA CGM has no field for them`);
        return {
          unNumber: d.UNNumber || "",
          properShippingName: clip(d.properShippingName, 250),
          ...(d.technicalName ? { technicalName: clip(d.technicalName, 250) } : {}),
          ...(has(d.packingGroup) ? { packingGroup: d.packingGroup } : {}),
          ...(ext.variation ? { variation: ext.variation } : {}),
          imoClass: clip(d.imoClass, 4),
          ...(d.EMSNumber ? { emsNumber: clip(d.EMSNumber, 7) } : {}),
          ...(flash !== null ? { flashPoint: { value: flash, unit: "C" } } : {}),
          ...(d.isMarinePollutant !== undefined ? { marinePollutant: !!d.isMarinePollutant } : {}),
          grossWeight: { value: gross || 0, unit: "KGM" },
          netWeight: { value: net || 0, unit: "KGM" },
          outerPackaging: { numberOfPackages: Number(pkgs) || 0, description: clip(c.outerPackaging.description, 100) },
          ...(inner[0] ? { innerPackaging: { quantity: inner[0].quantity, description: clip(inner[0].description, 100) } } : {}),
          ...(d.isLimitedQuantity !== undefined ? { limitedQuantity: !!d.isLimitedQuantity } : {}),
          emergencyContactDetails: { contact: clip(d.emergencyContactDetails?.contact, 255), phone: clip(d.emergencyContactDetails?.phone, 30) },
          ...(d.segregationGroups?.[0] ? { segregationGroup: d.segregationGroups[0] } : {}),
          ...(ext.comment ? { comment: ext.comment } : {}),
        };
      });
      items.push({ ...(has(pkgs) ? { numberOfPackages: Number(pkgs) } : {}),
        ...(toKg(c.cargoGrossWeight) ? { weight: toKg(c.cargoGrossWeight), weightUOM: "KGM" } : {}),
        ...(toM3(c.cargoGrossVolume) ? { volume: toM3(c.cargoGrossVolume), volumeUOM: "MTQ" } : {}),
        dangerousGoods: goods });
    }
    // HZ1/HZ2: the flag follows the goods, so the two always agree.
    cargo.hazardous = items.length > 0;
    if (items.length) {
      cargo.cargoItems = items;
      if (x.imdgAmendment) cargo.imdgAmendment = x.imdgAmendment;
      else problem(`${what}: CMA CGM needs the IMDG amendment the declaration follows (HZ3_ERR)`);
    } else if (x.imdgAmendment || x.dangerousGoods?.length) warn(`${what}: the IMDG amendment and dangerous goods notes aren't sent: the line has no dangerous goods`);
    if (x.outOfGaugeDetails) cargo.outOfGaugeDetails = x.outOfGaugeDetails;

    // Reefer.
    if (e.isNonOperatingReefer !== undefined) cargo.nonOperatingReefer = !!e.isNonOperatingReefer;
    const r = e.activeReeferSettings;
    if (r) {
      const uom = r.temperatureUnit === "FAH" ? "F" : "C";
      const t = Number(r.temperatureSetpoint);
      const req = { carriageTemperature: t, temperatureUom: uom };
      if (uom === "C" ? (t < -40 || t > 30) : (t < -40 || t > 86)) problem(`${what}: CMA CGM carries reefers between −40 and 30 °C (−40 and 86 °F)`);
      if (r.isVentilationOpen === true) {
        if (has(x.reefer?.ventilatedOpenPercentage)) req.ventilatedOpenPercentage = x.reefer.ventilatedOpenPercentage;
        else problem(`${what}: the vents are open: CMA CGM needs how far, as a percentage`);
      } else if (r.isVentilationOpen === false) req.ventilatedOpenPercentage = 0;
      if (has(r.humiditySetpoint)) {
        req.dehumidityPercentage = Math.round(Number(r.humiditySetpoint));
        if (req.dehumidityPercentage < 55) problem(`${what}: CMA CGM sets humidity at 55 % or more`);
      }
      if (has(r.co2Setpoint)) req.carbonDioxidePercentage = Math.round(Number(r.co2Setpoint));
      if (has(r.o2Setpoint)) req.oxygenPercentage = Math.round(Number(r.o2Setpoint));
      for (const [k, w] of [["carbonDioxidePercentage", "CO₂"], ["oxygenPercentage", "O₂"]])
        if (req[k] > 20) problem(`${what}: CMA CGM allows ${w} up to 20 %`);
      if ((req.ventilatedOpenPercentage || 0) > 0 && (has(req.carbonDioxidePercentage) || has(req.oxygenPercentage)))
        problem(`${what}: no CO₂ or O₂ with open vents (CMA CGM: no controlled atmosphere on ventilated equipment)`);
      if (r.isControlledAtmosphereRequired && !has(req.carbonDioxidePercentage) && !has(req.oxygenPercentage))
        warn(`${what}: controlled atmosphere goes to CMA CGM only as its CO₂ and O₂ settings`);
      if (x.reefer?.comment) req.comment = x.reefer.comment;
      if (r.isGeneratorSetRequired !== undefined) req.gensetRequired = !!r.isGeneratorSetRequired;
      const dropped = [has(r.airExchangeSetpoint) && "air exchange", r.isDrainholesOpen && "drain holes", r.isBulbMode && "bulb mode",
        r.isColdTreatmentRequired && "cold treatment", r.isPreCoolingRequired && "pre-cooling"].filter(Boolean);
      if (dropped.length) warn(`${what}: ${dropped.join(", ")} isn't sent: CMA CGM's reefer settings have no field for it`);
      cargo.reeferRequirement = req;
    } else if (x.reefer && Object.keys(x.reefer).length && isReefer(e.ISOEquipmentCode)) {
      warn(`${what}: the reefer's CMA CGM details aren't sent: the line has no set temperature`);
    }

    // The empty pick-up: only with merchant haulage at origin (CMA's EPU_ERR).
    const ep = e.originEmptyContainerPickup;
    if (ep || x.emptyPickup) {
      if (carrierHaulage) warn(`${what}: the empty pick-up isn't sent: CMA CGM takes it only when the merchant hauls (EPU_ERR)`);
      else {
        const depot = place(ep?.depotReleaseLocation, `${what}: the empty pick-up depot`, { needCode: false });
        cargo.emptyPickupRequirements = {
          ...(depot ? { customerPickupLocation: depot } : {}),
          ...(ep?.dateTime ? { requiredDate: String(ep.dateTime).slice(0, 10) } : {}),
          ...(x.emptyPickup?.meanOfTransport ? { meanOfTransport: x.emptyPickup.meanOfTransport } : {}),
          // Stated for the line, else the Pickup service's trucker (the user, 2026-12-01: "filled in and still editable").
          ...(x.emptyPickup?.inlandOperatorName || input.emptyPickupOperatorDefault
            ? { inlandOperatorName: clip(x.emptyPickup?.inlandOperatorName || input.emptyPickupOperatorDefault, 100) } : {}),
        };
      }
    }
    if (e.containerPositionings?.length > 1) warn(`${what}: one collection time goes to CMA CGM (the earliest)`);

    const extLine = Object.fromEntries(Object.entries({ line: n, imdgAmendment: x.imdgAmendment, outOfGaugeDetails: x.outOfGaugeDetails,
      reefer: x.reefer, emptyPickup: x.emptyPickup, dangerousGoods: x.dangerousGoods }).filter(([, v]) => v !== undefined));
    if (Object.keys(extLine).length > 1) extLines.push(extLine);
    return cargo;
  });
  if (!body.cargos.length) problem("CMA CGM needs at least one container");
  if (dcsa.isEquipmentSubstitutionAllowed) warn("\"Another equipment type is fine\" isn't sent: CMA CGM has no field for it");

  // ── The transport document and the rest DCSA has and CMA doesn't ──
  const docFields = [["transportDocumentTypeCode", "the B/L or sea waybill choice"], ["requestedNumberOfTransportDocuments", "the number of B/Ls"],
    ["placeOfBLIssue", "the place of B/L issue"], ["isPartialLoadAllowed", "partial loading"], ["customsReferences", "customs references"],
    ["declaredValue", "the declared value"], ["incoTerms", "the Incoterm"], ["exportDeclarationReference", "the export declaration"]].filter(([k]) => has(dcsa[k]));
  if (docFields.length) warn(`${docFields.map(([, w]) => w).join(", ").replace(/^./, c => c.toUpperCase())} ${docFields.length > 1 ? "aren't" : "isn't"} sent: CMA CGM's booking has no field for ${docFields.length > 1 ? "them" : "it"}`);

  const extension = { [NAME]: { ...(behalfOf ? { behalfOf } : {}), shippingtype: "Laden", ...(extLines.length ? { equipment: extLines } : {}) } };
  return { body, query: behalfOf ? { behalfOf } : {}, extension, warnings, problems };
}

module.exports = { NAME, lookupsNeeded, buildCmaBooking, partnerCodeOf, countryName, MODE3 };
