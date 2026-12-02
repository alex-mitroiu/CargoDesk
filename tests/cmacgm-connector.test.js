/**
 * The CarrierBooking API Hub and its CMA CGM connector (2026-11-27, epic TKT-88BNTD; the user: "let's go with your
 * recommendations" on the research document https://claude.ai/artifact/HAv1rXfpxuTUpDXwSeEzhq):
 *   H1  the extension beside the DCSA body: its own schema, a field it doesn't define refused; kept twice (DCSA + CMA's copy)
 *   H2  OAuth2 client credentials: the token kept until it expires, per scope; HTTP Basic or the form body; test sign-in
 *   H3  DCSA 2.0.4 + cmacgm.bookingrequest.v1 → CMA's Booking Request 1.12.0 (the document's example, field for field); CMA's
 *       own rules before sending; the DCSA values CMA can't take named, never sent
 *   H4  CMA's shipment API → DCSA states: PRC_BKG = received, Confirmed, a roll, an amendment shown, cancelled, rejected
 *   H5  the look-ups (shipping company, location; more than one location refused)
 *   H6  the customer's CMA CGM partner code → behalfOf and the party's code
 *   H7  the whole path against the demo CMA CGM: refused, sent, received, confirmed, rolled, amended, turned down (AC5_ERR),
 *       202 with no reference, cancelled
 *
 * Usage:
 *   node tests/cmacgm-connector.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001, not in production (the demo CMA CGM is on wherever the DCSA demo carrier is)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import http from "node:http";
import { createRequire } from "node:module";
import { ensureOffices } from "./helpers/offices.mjs";

const require = createRequire(import.meta.url);
const { validateOutbound, errorsText } = require("../lib/dcsa/validate.js");
const { buildCmaBooking, lookupsNeeded } = require("../lib/carrier-integrations/cmacgm/mapper.js");
const { validateCmaBooking } = require("../lib/carrier-integrations/cmacgm/schema.js");
const { fromShipment } = require("../lib/carrier-integrations/cmacgm/status.js");
const cmaAdapter = require("../lib/carrier-integrations/cmacgm/index.js");
const extensions = require("../lib/carrier-integrations/extensions.js");
const { definition } = require("../lib/carrier-integrations/cmacgm/extension.js");
const auth = require("../lib/carrier-integrations/auth.js");
const { dcsaPartyCodes } = require("../lib/dcsa/parties.js");

let passed = 0, failed = 0;
function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}
function request(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined && body !== null ? JSON.stringify(body) : null;
    const req = http.request({ method, hostname: "localhost", port: 3001, path, headers: {
      "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }),
      ...(payload && { "Content-Length": Buffer.byteLength(payload) }) } }, res => {
      let data = "";
      res.on("data", c => (data += c));
      res.on("end", () => { try { resolve({ status: res.statusCode, body: JSON.parse(data) }); } catch { resolve({ status: res.statusCode, body: data }); } });
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}
const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
const digits = String(Date.now()).slice(-6);
const parse = v => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } };
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const list = b => (Array.isArray(b) ? b : b?.results || []);
const NAME = "cmacgm.bookingrequest.v1";
const ALL_NO = { marinePollutant: false, limitedQuantity: false, exceptedQuantity: false, salvagePackings: false, emptyUncleanedResidue: false, waste: false,
  hot: false, competentAuthorityApprovalRequired: false, reportableQuantity: false };

// ─── The research document's booking (CMA CGM's own example, as rebuilt in DCSA 2.0.4) ─────────────────────────────────────
const DOC_DCSA = {
  carrierCode: "CMDU", carrierCodeListProvider: "NMFTA", receiptTypeAtOrigin: "CY", deliveryTypeAtDestination: "CY",
  cargoMovementTypeAtOrigin: "FCL", cargoMovementTypeAtDestination: "FCL", serviceContractReference: "ABC123456", freightPaymentTermCode: "COL",
  invoicePayableAt: { UNLocationCode: "FRFOS" }, carrierServiceCode: "FAL2", carrierExportVoyageNumber: "2ETD45MA", expectedDepartureDate: "2023-03-15",
  expectedArrivalAtPlaceOfDeliveryStartDate: "2023-05-15", expectedArrivalAtPlaceOfDeliveryEndDate: "2023-05-15",
  requestedPreCarriageModeOfTransport: "RAIL", requestedOnCarriageModeOfTransport: "RAIL", isEquipmentSubstitutionAllowed: false,
  references: [{ type: "CR", value: "ABCDEF-1234R5" }],
  documentParties: {
    bookingAgent: { partyName: "SMITH export LTD", partyContactDetails: [{ name: "Paul Smith", email: "paul.smtih@example.com", phone: "33123456789" }] },
    shipper: { partyName: "SMITH export LTD",
      address: { street: "Boulevard Jacques Saadé", postCode: "13235", city: "Marseille", stateRegion: "Bouches du Rhône", countryCode: "FR" },
      addressLines: ["Boulevard Jacques Saadé", "4 quai d'Arenc", "French Line Tower"],
      partyContactDetails: [{ name: "Paul Smith", email: "paul.smtih@example.com", phone: "33123456789" }],
      identifyingCodes: [{ codeListProvider: "ZZZ", partyCode: "342391", codeListName: "CMA CGM partner code" }],
      taxLegalReferences: [{ type: "SIREN", countryCode: "FR", value: "FR12345678901" }, { type: "VAT", countryCode: "FR", value: "IM-00004-45" }] },
  },
  shipmentLocations: [{ locationTypeCode: "POL", location: { locationName: "Marseille", UNLocationCode: "FRFOS" } },
    { locationTypeCode: "POD", location: { locationName: "Marseille", UNLocationCode: "FRFOS" } }],
  requestedEquipments: [{ ISOEquipmentCode: "45G0", units: 2, originEmptyContainerPickup: { depotReleaseLocation: { locationName: "Marseille", UNLocationCode: "FRFOS" } },
    equipmentReferences: ["TCLO2012345"], isShipperOwned: false, cargoGrossWeight: { value: 1200, unit: "KGM" },
    commodities: [{ commodityType: "Alloy steel powders", HSCodes: ["72052100"], extendedHSCodes: ["72052100"], cargoGrossWeight: { value: 1200, unit: "KGM" },
      cargoGrossVolume: { value: 35, unit: "MTQ" }, outerPackaging: { numberOfPackages: 45, description: "Jerricans", dangerousGoods: [{
        UNNumber: "1950", properShippingName: "AEROSOLS", technicalName: "Details of the chemical substances contained in aerosols", imoClass: "2.1", packingGroup: 3,
        EMSNumber: "F-D S-U", isMarinePollutant: false, isLimitedQuantity: true, isExceptedQuantity: false, isSalvagePackings: false, isEmptyUncleanedResidue: false,
        isWaste: false, isHot: false, isCompetentAuthorityApprovalRequired: false, isReportableQuantity: false, segregationGroups: ["12"],
        innerPackagings: [{ quantity: 20, material: "Metal", description: "Aerosols" }], emergencyContactDetails: { contact: "Henrik Larsen", phone: "+45 70262970" },
        grossWeight: { value: 345.3, unit: "KGM" }, netWeight: { value: 305.3, unit: "KGM" }, limits: { temperatureUnit: "CEL", flashPoint: 32 } }] } }] }],
};
const DOC_LINE = { imdgAmendment: "41", outOfGaugeDetails: { height: 2.7, length: 12.06, width: 2.35 },
  emptyPickup: { meanOfTransport: "Road", inlandOperatorName: "Move Forward Transportation." },
  dangerousGoods: [{ unNumber: "1950", variation: "Flammable, containing substances of class 8, max. 1L.", comment: "this is a comment related to the Hazardous transportation" }] };
const REFS = { shippingCompany: "0001", locations: { FRFOS: { internalCode: "FRMRS", name: "Marseille" } } };
const withLine = (value, extra = {}) => ({ booking: { behalfOf: "342391" }, lines: [{ index: 1, containers: [{ id: "C1", number: "TCLO2012345", value }] }], ...extra });
const clone = o => JSON.parse(JSON.stringify(o));

function pureChecks() {
  extensions.registerExtension(definition);

  console.log("\nH3: the document's example, DCSA 2.0.4 + the extension → CMA CGM's Booking Request 1.12.0");
  assert("the DCSA side is a valid Booking 2.0.4 request", validateOutbound("bkg", "post", "/v2/bookings", DOC_DCSA).ok, errorsText(validateOutbound("bkg", "post", "/v2/bookings", DOC_DCSA).errors, 4));
  assert("the connector knows what to look up: the SCAC and the UN/LOCODEs", JSON.stringify(lookupsNeeded(DOC_DCSA)) === JSON.stringify({ scac: "CMDU", unlocodes: ["FRFOS"] }), JSON.stringify(lookupsNeeded(DOC_DCSA)));
  const r = buildCmaBooking(DOC_DCSA, withLine(DOC_LINE), REFS);
  const b = r.body, c = b.cargos?.[0] || {}, item = c.cargoItems?.[0] || {}, dg = item.dangerousGoods?.[0] || {};
  assert("no problems, and the result passes CargoDesk's schema of CMA's request", !r.problems.length && validateCmaBooking(b).ok, JSON.stringify([r.problems, validateCmaBooking(b).errors]));
  assert("CMA's own example values: shipping company 0001, agreement, our reference, Laden, collect",
    b.shippingCompany === "0001" && b.agreementReference === "ABC123456" && b.electronicCustomerReference === "ABCDEF-1234R5" && b.shippingtype === "Laden" && b.freightPaymentMode === "Collect");
  assert("ports: CMA's code FRMRS (looked up) with the UN/LOCODE FRFOS as a codification", b.portOfLoading?.internalCode === "FRMRS"
    && b.portOfLoading.locationCodifications?.[0]?.codification === "FRFOS" && b.portOfDischarge?.internalCode === "FRMRS" && b.freightPayableAt?.internalCode === "FRMRS");
  assert("merchant haulage to and from the port by rail", b.exportTransport?.haulageMode === "Merchant" && b.exportTransport.movementType === "Port" && b.exportTransport.meanOfTransport === "Rail"
    && b.importTransport?.meanOfTransport === "Rail", JSON.stringify([b.exportTransport, b.importTransport]));
  const shp = (b.parties || []).find(p => p.role === "SHP");
  assert("the shipper: CMA partner code 342391, the booking party, its three address lines, France by name, the VAT number, Paul Smith",
    shp?.code === "342391" && shp.bookingParty === true && shp.address?.address3 === "French Line Tower" && shp.address.country === "France"
      && shp.vatNumber === "IM-00004-45" && shp.contact?.name === "Paul Smith", JSON.stringify(shp));
  assert("the sailing: FAL2 voyage 2ETD45MA from Fos, departing 2023-03-15, arriving 2023-05-15",
    b.journeyLegs?.[0]?.transportation?.voyage?.voyageReference === "2ETD45MA" && b.journeyLegs[0].transportation.voyage.service?.code === "FAL2"
      && b.journeyDate?.departureDate === "2023-03-15" && b.journeyDate.arrivalDate === "2023-05-15", JSON.stringify([b.journeyLegs, b.journeyDate]));
  assert("the cargo line: 2 × 45G0, TCLO2012345, HS 72052100, 1,200 kg, 35 m³, hazardous, IMDG amendment 41, out of gauge 2.7 × 12.06 × 2.35",
    c.equipmentIsoCode === "45G0" && c.equipmentQuantity === 2 && c.equipmentReferences?.[0] === "TCLO2012345" && c.commodityCode === "72052100" && c.weight === 1200
      && c.volume === 35 && c.hazardous === true && c.imdgAmendment === "41" && c.outOfGaugeDetails?.width === 2.35, JSON.stringify(c).slice(0, 400));
  assert("the dangerous goods: UN 1950 AEROSOLS 2.1, PG 3, EmS, flash point 32 °C, net ≤ gross, 45 packages, one inner packaging, limited quantity, segregation 12",
    dg.unNumber === "1950" && dg.imoClass === "2.1" && dg.packingGroup === 3 && dg.emsNumber === "F-D S-U" && dg.flashPoint?.value === 32 && dg.flashPoint.unit === "C"
      && dg.netWeight?.value === 305.3 && dg.grossWeight?.value === 345.3 && dg.outerPackaging?.numberOfPackages === 45 && dg.innerPackaging?.quantity === 20
      && dg.limitedQuantity === true && dg.segregationGroup === "12", JSON.stringify(dg));
  assert("…and from the extension: its variation and comment, matched by UN number", /class 8, max\. 1L/.test(dg.variation || "") && /Hazardous transportation/.test(dg.comment || ""));
  assert("the empty pick-up with merchant haulage: the depot (FRMRS), by road, Move Forward Transportation.",
    c.emptyPickupRequirements?.customerPickupLocation?.internalCode === "FRMRS" && c.emptyPickupRequirements.meanOfTransport === "Road"
      && c.emptyPickupRequirements.inlandOperatorName === "Move Forward Transportation.", JSON.stringify(c.emptyPickupRequirements));
  assert("behalfOf from the extension goes as the query; the wire extension records what was used",
    r.query.behalfOf === "342391" && r.extension[NAME]?.behalfOf === "342391" && r.extension[NAME].equipment?.[0]?.imdgAmendment === "41");
  assert("what CMA can't take is named, not sent: the SIREN number and the inner packaging's material",
    r.warnings.some(w => /SIREN/.test(w)) && r.warnings.some(w => /inner packaging's material/.test(w)) && !JSON.stringify(b).includes("Metal") && !JSON.stringify(b).includes("FR12345678901"),
    JSON.stringify(r.warnings));

  console.log("\nH3: CMA CGM's own rules, checked before anything is sent");
  const reefer = clone(DOC_DCSA);
  reefer.requestedEquipments = [{ ISOEquipmentCode: "45R1", units: 1, isShipperOwned: false, isNonOperatingReefer: false, cargoGrossWeight: { value: 21000, unit: "KGM" },
    activeReeferSettings: { temperatureSetpoint: 2, temperatureUnit: "CEL", isVentilationOpen: true, humiditySetpoint: 85, isGeneratorSetRequired: true, isPreCoolingRequired: true },
    commodities: [{ commodityType: "Fresh apricots", HSCodes: ["080910"], extendedHSCodes: ["080910"], cargoGrossWeight: { value: 21000, unit: "KGM" } }] }];
  const v1 = buildCmaBooking(reefer, withLine({}), REFS);
  assert("open vents with no percentage: refused (the user's question 10, never guessed)", v1.problems.some(p => /vents are open: CMA CGM needs how far/.test(p)), JSON.stringify(v1.problems));
  const v2 = buildCmaBooking(reefer, withLine({ reefer: { ventilatedOpenPercentage: 30, comment: "Pre-cooled at the packhouse" } }), REFS);
  const rr = v2.body.cargos?.[0]?.reeferRequirement || {};
  assert("…with 30 %: sent, humidity as CMA's dehumidity (question 9), genset, the comment; pre-cooling named as not sent",
    !v2.problems.length && rr.ventilatedOpenPercentage === 30 && rr.dehumidityPercentage === 85 && rr.gensetRequired === true && rr.carriageTemperature === 2
      && rr.temperatureUom === "C" && rr.comment === "Pre-cooled at the packhouse" && v2.warnings.some(w => /pre-cooling/.test(w)), JSON.stringify([rr, v2.problems, v2.warnings]));
  const gas = clone(reefer);
  Object.assign(gas.requestedEquipments[0].activeReeferSettings, { isVentilationOpen: false, co2Setpoint: 25, o2Setpoint: 5, humiditySetpoint: 50 });
  const v3 = buildCmaBooking(gas, withLine({}), REFS);
  assert("CO₂ over 20 % and humidity under 55 %: refused", v3.problems.some(p => /CO₂ up to 20 %/.test(p)) && v3.problems.some(p => /55 %/.test(p)), JSON.stringify(v3.problems));
  const openGas = clone(reefer);
  Object.assign(openGas.requestedEquipments[0].activeReeferSettings, { co2Setpoint: 5 });
  const v4 = buildCmaBooking(openGas, withLine({ reefer: { ventilatedOpenPercentage: 20 } }), REFS);
  assert("CO₂ with open vents: refused (no controlled atmosphere on ventilated equipment)", v4.problems.some(p => /no CO₂ or O₂ with open vents/.test(p)), JSON.stringify(v4.problems));
  const cold = clone(reefer); cold.requestedEquipments[0].activeReeferSettings.temperatureSetpoint = -45;
  assert("a set point under −40 °C: refused", buildCmaBooking(cold, withLine({ reefer: { ventilatedOpenPercentage: 0 } }), REFS).problems.some(p => /−40 and 30 °C/.test(p)));
  const noNet = clone(DOC_DCSA); delete noNet.requestedEquipments[0].commodities[0].outerPackaging.dangerousGoods[0].netWeight;
  const noAmend = buildCmaBooking(noNet, withLine({}), REFS);
  assert("dangerous goods with no net weight and no IMDG amendment: refused, both named (HZ3_ERR)",
    noAmend.problems.some(p => /net weight \(HZ3_ERR\)/.test(p)) && noAmend.problems.some(p => /IMDG amendment/.test(p)), JSON.stringify(noAmend.problems));
  const heavyNet = clone(DOC_DCSA); heavyNet.requestedEquipments[0].commodities[0].outerPackaging.dangerousGoods[0].netWeight.value = 400;
  assert("a net weight over the gross: refused (HZ4_ERR)", buildCmaBooking(heavyNet, withLine(DOC_LINE), REFS).problems.some(p => /HZ4_ERR/.test(p)));
  const soc = clone(DOC_DCSA); soc.requestedEquipments[0].equipmentReferences = ["TCLO2012345", "TCLO2012346", "TCLO2012347"];
  assert("more container numbers than containers: refused (SOC_ERR)", buildCmaBooking(soc, withLine(DOC_LINE), REFS).problems.some(p => /SOC_ERR/.test(p)));
  const noPartner = buildCmaBooking(DOC_DCSA, { lines: [{ index: 1, containers: [{ id: "C1", number: "TCLO2012345", value: DOC_LINE }] }], bookingForName: "Atlantic Trading Corp" }, REFS);
  assert("no CMA partner code for the customer we book for: refused, naming the customer (CMA: mandatory for a third party; question 4)",
    noPartner.problems.some(p => /CMA partner code of the customer you book for \(Atlantic Trading Corp\)/.test(p)), JSON.stringify(noPartner.problems));
  const twoValues = buildCmaBooking(DOC_DCSA, { booking: {}, lines: [{ index: 1, containers: [{ id: "A", number: "TCLO2012345", value: DOC_LINE },
    { id: "B", number: "TCLO2012346", value: { ...DOC_LINE, imdgAmendment: "42" } }] }] }, REFS);
  assert("two containers of one line with different CMA details: refused, naming both", twoValues.problems.some(p => /TCLO2012345, TCLO2012346 must have the same/.test(p)), JSON.stringify(twoValues.problems));
  const door = clone(DOC_DCSA);
  door.receiptTypeAtOrigin = "SD"; door.requestedPreCarriageModeOfTransport = "TRUCK";
  door.shipmentLocations.unshift({ locationTypeCode: "PRE", location: { locationName: "Usine Provence", address: { street: "Chemin du Littoral 12", postCode: "13015", city: "Marseille", countryCode: "FR" } } });
  door.requestedEquipments[0].containerPositionings = [{ dateTime: "2023-03-13T08:00:00+01:00", location: door.shipmentLocations[0].location }];
  const vd = buildCmaBooking(door, withLine(DOC_LINE), REFS);
  assert("the carrier's door: Carrier/Door by road, the address and collection time; the empty pick-up then left out with a warning (EPU_ERR)",
    vd.body.exportTransport?.haulageMode === "Carrier" && vd.body.exportTransport.movementType === "Door" && vd.body.exportTransport.meanOfTransport === "Road"
      && vd.body.exportTransport.placeOfReceipt?.address?.city === "Marseille" && vd.body.exportTransport.placeOfReceipt.collectionDate === "2023-03-13T08:00:00+01:00"
      && !vd.body.cargos[0].emptyPickupRequirements && vd.warnings.some(w => /EPU_ERR/.test(w)), JSON.stringify([vd.body.exportTransport, vd.problems]));
  const noLookup = buildCmaBooking(DOC_DCSA, withLine(DOC_LINE), { shippingCompany: "", locations: { FRFOS: { problem: "CMA CGM has 2 locations for the UN/LOCODE FRFOS (FRFOS, FRMRS): which one is meant can't be told" } } });
  assert("a UN/LOCODE CMA knows twice, and no shipping company: refused with CMA's words (the user's question 8)",
    noLookup.problems.some(p => /2 locations for the UN\/LOCODE FRFOS/.test(p)) && noLookup.problems.some(p => /shipping company/.test(p)), JSON.stringify(noLookup.problems));
  const extra = clone(DOC_DCSA);
  Object.assign(extra, { transportDocumentTypeCode: "BOL", incoTerms: "FOB", routingReference: "RR-77", isEquipmentSubstitutionAllowed: true });
  extra.documentParties.serviceContractOwner = { partyName: "CargoDesk Forwarding BV" };
  extra.documentParties.shipper.identifyingCodes.push({ codeListProvider: "GLEIF", partyCode: "969500QWERTY12345678", codeListName: "LEI" });
  const ve = buildCmaBooking(extra, withLine(DOC_LINE), REFS);
  assert("DCSA values with no CMA field are named, never sent: B/L type, Incoterm, routing reference, substitution, service contract owner, an LEI",
    ve.warnings.some(w => /B\/L or sea waybill choice, the Incoterm/.test(w)) && ve.warnings.some(w => /routing reference/.test(w))
      && ve.warnings.some(w => /Another equipment type/.test(w)) && ve.warnings.some(w => /service contract owner/.test(w))
      && ve.warnings.some(w => /LEI isn't sent: CMA CGM knows a party by its partner code/.test(w)) && !JSON.stringify(ve.body).includes("969500QWERTY")
      && validateCmaBooking(ve.body).ok, JSON.stringify(ve.warnings));
  const bad = clone(r.body); bad.cargos[0].remarks = "x";
  assert("CargoDesk's schema of CMA's request refuses a field CMA doesn't define", !validateCmaBooking(bad).ok && /remarks isn't a CMA CGM Booking Request 1\.12\.0 field/.test(validateCmaBooking(bad).errors.join(" ")));

  console.log("\nH1: the extension's own schema");
  assert("a field the extension doesn't define is refused by name", !extensions.validatePart(NAME, "container", { reefer: { ventilatedOpen: 30 } }).ok
    && /not a CMA CGM booking field/.test(extensions.validatePart(NAME, "container", { reefer: { ventilatedOpen: 30 } }).problems.join(" ")));
  assert("CMA's ranges: vents 0–100 %, an IMDG amendment like 41 or 41-22, behalfOf letters and digits",
    !extensions.validatePart(NAME, "container", { reefer: { ventilatedOpenPercentage: 120 } }).ok && extensions.validatePart(NAME, "container", { imdgAmendment: "41-22" }).ok
      && !extensions.validatePart(NAME, "container", { imdgAmendment: "amendment 41" }).ok && !extensions.validatePart(NAME, "booking", { behalfOf: "34 23" }).ok);
  assert("an extension whose schema leaves an object open can't be registered", (() => {
    try { extensions.registerExtension({ name: "demo.open.v1", container: { type: "object", properties: { a: { type: "object" } }, additionalProperties: false } }); return false; }
    catch (e) { return /additionalProperties false/.test(e.message); } })());
  assert("H6: the customer's CMA CGM partner code is a DCSA identifying code (ZZZ, \"CMA CGM partner code\")",
    JSON.stringify(dcsaPartyCodes([{ idType: "CMA CGM partner code", idCode: "0000000115" }], "FR").identifyingCodes) === JSON.stringify([{ codeListProvider: "ZZZ", partyCode: "0000000115", codeListName: "CMA CGM partner code" }]));

  console.log("\nH4: CMA CGM's shipment → DCSA states");
  const ship = { shipmentStatus: "Confirmed", bookingReference: "LHV1234567", electronicCustomerReference: "SHP-1", journeyLegs: [{ legSequence: 1,
    pointFrom: { location: { name: "Fos", locationCodifications: [{ codificationType: "UN/Locode", codification: "FRFOS" }] }, departureDateLocal: "2026-12-10T00:00:00Z" },
    pointTo: { location: { name: "Shanghai", locationCodifications: [{ codificationType: "UN/Locode", codification: "CNSHA" }] }, arrivalDateLocal: "2027-01-14T00:00:00Z" },
    transportation: { meanOfTransport: "Vessel", vehicule: { vehiculeType: "Vessel", reference: "9776432", referenceType: "IMO" }, voyage: { voyageReference: "0FAAPE1MA", service: { code: "FAL2" } } } }],
    equipments: [{ equipmentIsoCode: "45R1" }, { equipmentIsoCode: "22G1" }] };
  const s1 = fromShipment(ship, { current: { bookingStatus: "RECEIVED" }, requestRef: "LHV1234567" });
  assert("Confirmed → CONFIRMED with its booking number, a transport plan (IMO, voyage, service) and the containers confirmed",
    s1.state.bookingStatus === "CONFIRMED" && s1.state.carrierBookingReference === "LHV1234567" && s1.raw.transportPlan?.[0]?.vesselIMONumber === "9776432"
      && s1.raw.transportPlan[0].carrierExportVoyageNumber === "0FAAPE1MA" && s1.raw.transportPlan[0].loadLocation.UNLocationCode === "FRFOS"
      && s1.raw.confirmedEquipments?.length === 2, JSON.stringify(s1));
  const cancelled = { ...ship, shipmentStatus: "Cancelled", cancellationReason: "No space on FAL2 week 50" };
  assert("Cancelled, not asked, before a confirmation → REJECTED with CMA's reason", fromShipment(cancelled, { current: { bookingStatus: "RECEIVED" } }).state.bookingStatus === "REJECTED"
    && /No space on FAL2/.test(fromShipment(cancelled, { current: { bookingStatus: "RECEIVED" } }).state.feedbacks[0]?.message || ""));
  assert("…after one → DECLINED; our own request on a confirmed booking → CANCELLATION_CONFIRMED; before confirmation → CANCELLED",
    fromShipment(cancelled, { current: { bookingStatus: "CONFIRMED" } }).state.bookingStatus === "DECLINED"
      && fromShipment(cancelled, { current: { bookingStatus: "CONFIRMED" }, cancelRequested: true }).state.bookingCancellationStatus === "CANCELLATION_CONFIRMED"
      && fromShipment(cancelled, { current: { bookingStatus: "RECEIVED" }, cancelRequested: true }).state.bookingStatus === "CANCELLED");
  const amendment = { requestedEquipments: [{ ISOEquipmentCode: "45R1", units: 1 }, { ISOEquipmentCode: "22G1", units: 1 }], carrierExportVoyageNumber: "0FAAPE1MA" };
  assert("an amendment the shipment shows → AMENDMENT_CONFIRMED; one it doesn't yet → AMENDMENT_RECEIVED",
    fromShipment(ship, { current: { bookingStatus: "CONFIRMED" }, amendment }).state.amendedBookingStatus === "AMENDMENT_CONFIRMED"
      && fromShipment(ship, { current: { bookingStatus: "CONFIRMED" }, amendment: { ...amendment, requestedEquipments: [{ ISOEquipmentCode: "45R1", units: 3 }] } }).state.amendedBookingStatus === "AMENDMENT_RECEIVED");
}

async function authChecks() {
  console.log("\nH2: OAuth2 client credentials, the token kept until it expires");
  let calls = 0, lastAuth = "", lastBody = "";
  const server = http.createServer((req, res) => {
    let data = ""; req.on("data", c => (data += c)); req.on("end", () => {
      calls++; lastAuth = req.headers.authorization || ""; lastBody = data;
      if (/client_secret=wrong|d3Jvbmc/.test(data + lastAuth)) { res.writeHead(401, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ error: "invalid_client", error_description: "bad client" })); }
      res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ access_token: `tok-${calls}`, token_type: "Bearer", expires_in: 3600 }));
    });
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/as/token.oauth2`;
  const cfg = auth.configOf({ id: `T-${rand}`, auth_type: "oauth2", token_url: url, client_id: "cargodesk", client_secret: "s3cret", oauth_scopes: "shipmentrequest:write:be" });
  const h1 = await auth.authHeaders(cfg), h2 = await auth.authHeaders(cfg);
  assert("one token for two calls, sent as Bearer; the client in an HTTP Basic header (RFC 6749's default)",
    h1.ok && h1.headers.Authorization === "Bearer tok-1" && h2.headers.Authorization === "Bearer tok-1" && calls === 1 && /^Basic /.test(lastAuth)
      && /grant_type=client_credentials/.test(lastBody) && /scope=shipmentrequest%3Awrite%3Abe/.test(lastBody), JSON.stringify([h1, calls, lastBody]));
  const h3 = await auth.authHeaders(cfg, { scope: "shipment:read:be" });
  assert("another scope gets its own token", h3.headers.Authorization === "Bearer tok-2" && calls === 2);
  const post = auth.configOf({ id: `P-${rand}`, auth_type: "oauth2", token_url: url, client_id: "cargodesk", client_secret: "s3cret", oauth_client_auth: "post" });
  await auth.authHeaders(post);
  assert("…or the client in the form body", /client_id=cargodesk/.test(lastBody) && /client_secret=s3cret/.test(lastBody) && !lastAuth);
  const wrong = await auth.authHeaders(auth.configOf({ id: `W-${rand}`, auth_type: "oauth2", token_url: url, client_id: "x", client_secret: "wrong", oauth_client_auth: "post" }));
  assert("a refused client: the token service's words, never the secret", !wrong.ok && /bad client/.test(wrong.error) && !wrong.error.includes("wrong"), JSON.stringify(wrong));
  const plain = await auth.authHeaders(auth.configOf({ id: "H", auth_type: "header", auth_header_name: "X-Api-Key", credential: "abc" }));
  const key = await auth.authHeaders(auth.configOf({ id: "K", api_key_header: "KeyId", api_key: "k-1" }), { apiKey: true });
  assert("a fixed header still works as before; an API key goes in its own header", plain.headers["X-Api-Key"] === "abc" && key.headers.KeyId === "k-1");
  assert("a token URL must be https (plain http only to this machine)", /https/.test(auth.tokenUrlProblem("http://auth.example.com/token") || "") && auth.tokenUrlProblem("https://auth.cma-cgm.com/as/token.oauth2") === null);
  server.close();
}

async function liveChecks() {
  let token, connected = false;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    console.log("\nH2/H7: CMA CGM connected to the demo CMA CGM");
    const conn = await request("POST", "/api/test-tools/cma-sim/connect", {}, token);
    connected = conn.status === 200 && conn.body?.connected === true;
    assert("an admin connects CMDU to the demo CMA CGM (OAuth2 + API key)", connected, JSON.stringify(conn.body));
    if (!connected) return;
    const integ = list((await request("GET", "/api/carrier-integrations", null, token)).body).find(i => i.id === conn.body.integrationId);
    assert("the connection shows its sign-in but never a secret", integ?.authType === "oauth2" && integ.hasClientSecret === true && integ.hasApiKey === true
      && !JSON.stringify(integ).includes("client_secret") && integ.adapterKey === "cmacgm-bookingrequest-v1", JSON.stringify(integ));
    const signIn = await request("POST", `/api/carrier-integrations/${conn.body.integrationId}/test-sign-in`, {}, token);
    assert("Test sign-in: the demo's token service issues a token", signIn.body?.ok === true && signIn.body.tried === true, JSON.stringify(signIn.body));

    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const etd = day(18), eta = day(53);
    const customer = async body => {
      const c = (await request("POST", "/api/customers", body, token)).body;
      if (!c?.id) throw new Error(`scratch customer not created: ${JSON.stringify(c)}`);
      return c;
    };
    // A Provence fruit and paint exporter booking with CMA CGM from Fos to Shanghai, and its Shanghai importer.
    const shipper = await customer({ companyName: `Provence Export ${rand} SAS`, address1: "12 Chemin du Littoral", postalCode: "13015", city: "Marseille",
      countryIso2: "FR", phone: "+33 4 91 55 20 10", email: "export@provence-export.example",
      dgEmergencyContact: { contact: "Provence Export DG Desk", phone: "+33 4 91 55 20 99", provider: "CHEMTREC", referenceNumber: "CCN-77120" } });
    const consignee = await customer({ companyName: `Huangpu Fresh Trading ${rand} Co Ltd`, address1: "88 Yangshupu Road", postalCode: "200082", city: "Shanghai",
      countryIso2: "CN", phone: "+86 21 6555 0188" });
    const partnerCode = `00009${digits.slice(-5)}`;
    const ident = await request("POST", `/api/customers/${shipper.id}/identifiers`, { idType: "CMA CGM partner code", idCode: partnerCode, countryIso2: "FR", isPrimary: true }, token);
    assert("H6: the shipper's CMA CGM partner code is saved as an identifier", ident.status === 201 || ident.status === 200, JSON.stringify(ident.body));
    const contract = (await request("POST", "/api/contracts", { contractNumber: `CMDU-Q-${rand}${digits.slice(-3)}`, carrierCode: "CMDU", status: "Active",
      validFrom: day(-1), validTo: day(120), legs: [{ pol: "FRFOS", pod: "CNSHA" }], rates: [{ serviceCode: "OF", amount: 1850, currency: "USD", unit: "per_container" }],
      dgAllowed: true, imdgClasses: ["3"] }, token)).body;
    if (!contract?.id) throw new Error(`contract not created: ${JSON.stringify(contract)}`);
    const vessel = { carrierCode: "CMDU", vessel: "CMA CGM ANTOINE DE SAINT EXUPERY", vesselImo: "9776432", voyage: `0FA${rand.slice(0, 2)}W1MA`, service: "FAL2" };
    const newShipment = async () => {
      const s = await request("POST", "/api/shipments", { pol: "FRFOS", pod: "CNSHA", carrierCode: "CMDU", status: "Active", etd, eta, incoterm: "FCA",
        freightTerms: "Prepaid", commodityCode: "9999", contractType: "Central", contractId: contract.id, contractRef: contract.contractNumber,
        shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: shipper.id, principalName: shipper.companyName, emoOfficeId, imoOfficeId }, token);
      if (!s.body?.id) throw new Error(`scratch shipment not created: ${JSON.stringify(s.body)}`);
      const legs = await request("PUT", `/api/shipments/${s.body.id}/legs`, { legs: [
        { legType: "SEA", movementType: "SEA", pol: "FRFOS", pod: "CNSHA", etd, eta, ...vessel }] }, token);
      if (legs.status !== 200) throw new Error(`route refused: ${legs.status} ${JSON.stringify(legs.body).slice(0, 300)}`);
      return s.body.id;
    };
    let n = 0;
    const ctr = async (shipmentId, body) => {
      const r = await request("POST", "/api/containers", { shipmentId, containerNumber: `CMAU${digits}${n++ % 10}`, ...body }, token);
      if (!r.body?.id) throw new Error(`container not created: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
      return r.body;
    };
    const send = id => request("POST", `/api/shipments/${id}/edi-messages/booking-request`, {}, token);
    const messages = async id => list((await request("GET", `/api/shipments/${id}/edi-messages`, null, token)).body);
    const booking = async id => (await request("GET", `/api/shipments/${id}/carrier-booking`, null, token)).body;
    const checkStatus = id => request("POST", `/api/shipments/${id}/carrier-booking/check-status`, {}, token);

    // ─── A reefer with open vents and a paint container ──────────────────────────────────────────────────────────────────
    console.log("\nH1/H3: the CMA details, refused until stated");
    const A = await newShipment();
    const reefer = await ctr(A, { size: "40", type: "RH", setTemperatureC: 2, reeferSettings: { humidityPct: 85, ventilationOpen: true, generatorSet: true },
      grossWeightKg: 21500, volumeCbm: 58, numberOfPackages: 1980, packageCode: "CT", hsCode: "080910", cargoDescription: "Fresh apricots" });
    const paint = await ctr(A, { size: "20", type: "GP", isDg: true, dgClass: "3", dgUnNumber: "1263", dgProperShippingName: "PAINT", grossWeightKg: 14200,
      volumeCbm: 22, numberOfPackages: 640, packageCode: "DR", hsCode: "320890", cargoDescription: "Solvent-based industrial paint in steel drums",
      dgDetails: { ...ALL_NO, packingGroup: "III", flashPointC: 23, emsNumber: "F-E S-E", netWeightKg: 12800 } });
    assert("the containers save (the paint's DG facts with its net weight, DCSA's netWeight)", reefer?.id && paint?.dgDetails?.netWeightKg === 12800, JSON.stringify(paint?.dgDetails));
    const view = (await request("GET", `/api/shipments/${A}/carrier-extensions`, null, token)).body;
    assert("Carrier Booking's CMA details: the extension, both containers, behalfOf from the shipper's partner code",
      view?.extension?.name === NAME && view.containers?.length === 2 && view.behalfOfDefault?.code === partnerCode && view.canEdit === true, JSON.stringify(view).slice(0, 400));
    const before = (await messages(A)).length;
    const refused = await send(A);
    assert("the booking is refused (400) while the vents' opening and the IMDG amendment aren't stated, both named; nothing recorded",
      refused.status === 400 && /vents are open: CMA CGM needs how far/.test(refused.body?.error || "") && /IMDG amendment/.test(refused.body.error)
        && (await messages(A)).length === before, JSON.stringify(refused.body).slice(0, 400));
    const pre1 = (await request("GET", `/api/shipments/${A}/carrier-booking/preview`, null, token)).body;
    assert("the preview before Send names the same problems, without sending", pre1?.connector?.ownApi === true && pre1.connector.carrierName === "CMA CGM"
      && pre1.problems?.some(p => /vents are open/.test(p)) && !pre1.carrierRequest && (await messages(A)).length === before, JSON.stringify(pre1).slice(0, 300));
    const unknown = await request("PUT", `/api/shipments/${A}/carrier-extensions`, { name: NAME, containers: { [reefer.id]: { reefer: { ventsOpen: 30 } } } }, token);
    assert("a field the extension doesn't define is refused (400), by name", unknown.status === 400 && /ventsOpen: not a CMA CGM booking field/.test(unknown.body?.error || ""), JSON.stringify(unknown.body));
    const saved = await request("PUT", `/api/shipments/${A}/carrier-extensions`, { name: NAME, containers: {
      [reefer.id]: { reefer: { ventilatedOpenPercentage: 30, comment: "Apricots: keep vents at 30 %" } },
      [paint.id]: { imdgAmendment: "42", dangerousGoods: [{ unNumber: "1263", variation: "Flammable liquid, viscous" }] } } }, token);
    assert("the CMA details save", saved.status === 200 && saved.body?.containers?.find(c => c.id === reefer.id)?.value?.reefer?.ventilatedOpenPercentage === 30, JSON.stringify(saved.body).slice(0, 300));

    const pre2 = (await request("GET", `/api/shipments/${A}/carrier-booking/preview`, null, token)).body;
    assert("…and once stated, no problems: the request CMA would receive, behalfOf included, and what it won't",
      pre2?.problems?.length === 0 && pre2.carrierRequest?.query?.behalfOf === partnerCode && Array.isArray(pre2.warnings), JSON.stringify(pre2?.problems));

    console.log("\nH3/H7: sent to the demo CMA CGM, kept twice");
    const sent = await send(A);
    const b1 = await booking(A);
    assert("sent (201): the booking Pending under CMA's booking reference", sent.status === 201 && b1?.status === "Pending" && /^DEM\d{7}$/.test(b1.carrierBookingRequestReference || ""),
      JSON.stringify([sent.body?.carrierError, b1?.status, b1?.carrierBookingRequestReference]));
    const out = sent.body?.sent || {};
    const dcsa = parse(out.rawPayload), cma = parse(out.carrierPayload);
    assert("raw_payload stays the canonical DCSA Booking 2.0.4 body, and it is valid", dcsa && validateOutbound("bkg", "post", "/v2/bookings", dcsa).ok, dcsa ? errorsText(validateOutbound("bkg", "post", "/v2/bookings", dcsa).errors, 4) : "none");
    const cargos = cma?.body?.cargos || [];
    const rq = cargos.find(c => c.reeferRequirement)?.reeferRequirement, pdg = cargos.find(c => c.hazardous)?.cargoItems?.[0]?.dangerousGoods?.[0];
    assert("what CMA received is kept beside it: POST with behalfOf = the shipper's partner code", out.carrierFormat === NAME && cma?.method === "POST"
      && cma.query?.behalfOf === partnerCode && cma.body?.shippingCompany === "0001" && cma.body.portOfLoading?.internalCode === "FRFOS", JSON.stringify(cma).slice(0, 300));
    assert("…the reefer at 2 °C with vents 30 %, dehumidity 85, genset; the paint with amendment 42, its net weight and variation",
      rq?.carriageTemperature === 2 && rq.ventilatedOpenPercentage === 30 && rq.dehumidityPercentage === 85 && rq.gensetRequired === true
        && cargos.find(c => c.hazardous)?.imdgAmendment === "42" && pdg?.netWeight?.value === 12800 && pdg.variation === "Flammable liquid, viscous", JSON.stringify(cargos).slice(0, 500));
    assert("the DCSA body carries the paint's net weight too (DCSA DangerousGoods.netWeight)", JSON.stringify(dcsa).includes("\"netWeight\":{\"value\":12800,\"unit\":\"KGM\"}"));
    assert("the screen hears what CMA couldn't take, and CMA's allocation check", Array.isArray(sent.body?.carrierWarnings) && (sent.body.carrierNotes || []).some(t => /Route available/.test(t)),
      JSON.stringify([sent.body?.carrierWarnings, sent.body?.carrierNotes]));

    console.log("\nH4: CMA's shipment API, polled");
    const still = await checkStatus(A);
    const b2 = await booking(A);
    assert("being processed (404 PRC_BKG): received, still Pending", still.status === 200 && b2.status === "Pending", JSON.stringify(still.body).slice(0, 200));
    const ref = b1.carrierBookingRequestReference;
    const conf = await request("POST", `/api/test-tools/cma-sim/bookings/${ref}/confirm`, {}, token);
    const b3 = await booking(A);
    assert("the demo CMA confirms; polled at once: Confirmed, booking number = CMA's reference", conf.body?.polled?.ok === true && b3.status === "Confirmed" && b3.bookingRef === ref,
      JSON.stringify([conf.body?.polled, b3.status, b3.bookingRef]));
    const inbound = (await messages(A)).find(m => m.direction === "in" && m.messageType === "booking_status" && m.carrierFormat === NAME && parse(m.carrierPayload)?.shipmentStatus === "Confirmed");
    assert("the inbound message keeps CMA's shipment beside its DCSA translation (with a transport plan)", inbound && Array.isArray(parse(inbound.rawPayload)?.transportPlan), JSON.stringify(inbound).slice(0, 300));
    const cmp = (await request("GET", `/api/shipments/${A}/carrier-booking/comparison`, null, token)).body;
    assert("Requested vs Carrier works for CMA CGM (the DCSA confirmation kept)", cmp?.available === true && cmp.bookingRef === ref, JSON.stringify(cmp).slice(0, 300));
    const roll = await request("POST", `/api/test-tools/cma-sim/bookings/${ref}/confirm`, { voyageReference: "0FAB9W1MA", departureDate: day(25), arrivalDate: day(60) }, token);
    const rolled = (await messages(A)).find(m => m.direction === "in" && m.status === "changed_by_carrier");
    assert("a roll on the confirmed booking (another voyage) is caught as the carrier's change (L1)", roll.body?.polled?.ok && rolled, JSON.stringify(roll.body?.polled));

    console.log("\nH4: an amendment, then a cancellation");
    await ctr(A, { size: "40", type: "RH", setTemperatureC: 2, reeferSettings: { humidityPct: 85, ventilationOpen: true, generatorSet: true }, grossWeightKg: 21300,
      volumeCbm: 58, numberOfPackages: 1960, packageCode: "CT", hsCode: "080910", cargoDescription: "Fresh apricots" });
    const refusedAmend = await request("POST", `/api/shipments/${A}/carrier-booking/send-update`, {}, token);
    assert("the third reefer has no CMA details yet: the amendment is refused, naming the line", refusedAmend.status === 400 && /must have the same CMA CGM details/.test(refusedAmend.body?.error || ""),
      JSON.stringify(refusedAmend.body).slice(0, 300));
    const third = (await request("GET", `/api/shipments/${A}/carrier-extensions`, null, token)).body.containers.find(c => c.isReefer && !c.value?.reefer);
    await request("PUT", `/api/shipments/${A}/carrier-extensions`, { name: NAME, containers: { [third.id]: { reefer: { ventilatedOpenPercentage: 30, comment: "Apricots: keep vents at 30 %" } } } }, token);
    const amend = await request("POST", `/api/shipments/${A}/carrier-booking/send-update`, {}, token);
    const amendMsg = amend.body?.sent;
    assert("the amendment goes as CMA's PUT /bookingRequests/{ref}, the whole booking again", amend.status === 200 && parse(amendMsg?.carrierPayload)?.method === "PUT"
      && parse(amendMsg.carrierPayload).path.endsWith(`/bookingRequests/${ref}`), JSON.stringify(amend.body).slice(0, 300));
    await checkStatus(A);
    const b4 = await booking(A);
    assert("CMA's shipment then shows three reefers: the amendment counts as confirmed", parse(b4.carrierState || "{}")?.amendedBookingStatus === "AMENDMENT_CONFIRMED"
      || /amendment_confirmed/.test(b4.lastResponseStatus || ""), JSON.stringify([b4.carrierState, b4.lastResponseStatus]));
    const withdraw = await cmaAdapter.cancelAmendment();
    assert("CMA's API can't withdraw an amendment: said so", withdraw.unsupported === true && /can't withdraw an amendment/.test(withdraw.error));
    const cancel = await request("PATCH", `/api/shipments/${A}/carrier-booking/cancel`, { reason: "Order cancelled by the buyer" }, token);
    const cancelMsg = (await messages(A)).find(m => m.messageType === "booking_cancellation_request");
    assert("cancelling the confirmed booking asks CMA (PUT …/cancellation with the reason and behalfOf)", cancel.status === 200
      && /\/cancellation$/.test(parse(cancelMsg?.carrierPayload)?.path || "") && parse(cancelMsg.carrierPayload).query?.reason === "Order cancelled by the buyer"
      && parse(cancelMsg.carrierPayload).query?.behalfOf === partnerCode, JSON.stringify([cancel.body, cancelMsg?.carrierPayload]).slice(0, 300));
    await checkStatus(A);
    assert("CMA's shipment shows it cancelled: the booking is Cancelled", (await booking(A)).status === "Cancelled", (await booking(A)).status);

    console.log("\nH3/H7: CMA turns a booking down, and a 202 with no reference");
    const B = await newShipment();
    await ctr(B, { size: "20", type: "GP", grossWeightKg: 17800, volumeCbm: 26, numberOfPackages: 900, packageCode: "BG", hsCode: "110100", cargoDescription: "Wheat flour in bags" });
    await request("POST", "/api/test-tools/cma-sim/next-answer", { answer: "AC5_ERR" }, token);
    const turned = await send(B);
    const bB = await booking(B);
    const answerMsg = (await messages(B)).find(m => m.direction === "in" && m.messageType === "booking_answer");
    assert("AC5_ERR (no space): the carrier's refusal, the booking Rejected with CMA's words, kept as CMA's answer",
      turned.status === 201 && /AC5_ERR/.test(turned.body?.carrierError || "") && bB.status === "Rejected" && parse(answerMsg?.carrierPayload)?.code === "AC5_ERR",
      JSON.stringify([turned.body?.carrierError, bB.status, answerMsg?.carrierPayload]).slice(0, 300));
    const C = await newShipment();
    await ctr(C, { size: "20", type: "GP", grossWeightKg: 17800, volumeCbm: 26, numberOfPackages: 900, packageCode: "BG", hsCode: "110100", cargoDescription: "Wheat flour in bags" });
    await request("POST", "/api/test-tools/cma-sim/next-answer", { answer: "202" }, token);
    await send(C);
    const bC = await booking(C);
    assert("202 with no reference yet: kept under our own reference (cma-ecr:<shipment>)", bC.status === "Pending" && bC.carrierBookingRequestReference === `cma-ecr:${C}`, bC.carrierBookingRequestReference);
    const sims = list((await request("GET", "/api/test-tools/cma-sim/bookings", null, token)).body);
    const simC = sims.find(s => s.electronicCustomerReference === C);
    const confC = await request("POST", `/api/test-tools/cma-sim/bookings/${simC?.bookingReference}/confirm`, {}, token);
    const bC2 = await booking(C);
    assert("once CMA confirms, the contract's bookings are searched for ours: Confirmed under CMA's reference",
      confC.body?.polled?.ok === true && bC2.status === "Confirmed" && bC2.bookingRef === simC.bookingReference, JSON.stringify([confC.body?.polled, bC2.status, bC2.bookingRef]));

    // ─── H8 (2026-12-01): what the screens read ──────────────────────────────────────────────────────────────────────────
    console.log("\nH8: the screens' reads (the user's decisions of 1 Dec)");
    const details = list((await request("GET", "/api/carrier-integrations/adapters/details", null, token)).body);
    const cmaDet = details.find(a => a.key === "cmacgm-bookingrequest-v1"), dcsaDet = details.find(a => a.key === "dcsa-bkg-v2");
    assert("Carrier Integrations: the CMA connector is CMA CGM's own API, for bookings only, with no notifications",
      cmaDet?.ownApi === true && cmaDet.carrierName === "CMA CGM" && JSON.stringify(cmaDet.capabilities) === '["booking"]' && cmaDet.notifications === false, JSON.stringify(cmaDet));
    assert("… and the DCSA connector is for any carrier and every DCSA use, with notifications",
      dcsaDet?.ownApi === false && dcsaDet.capabilities.includes("tracking") && dcsaDet.capabilities.includes("vgm") && dcsaDet.notifications === true, JSON.stringify(dcsaDet));
    const D = await newShipment();
    const trucker = `Transports Durance ${rand} SARL`;
    const svc = await request("POST", `/api/shipments/${D}/services`, { side: "Export", serviceType: "Pickup", vendorName: trucker }, token);
    if (!svc.body?.id) throw new Error(`Pickup service not created: ${JSON.stringify(svc.body)}`);
    for (let i = 0; i < 2; i++)
      await ctr(D, { size: "40", type: "HC", grossWeightKg: 18400 + i * 450, volumeCbm: 64, numberOfPackages: 420, packageCode: "CT", hsCode: "940360", cargoDescription: "Wooden furniture, flat-packed" });
    const extView = (await request("GET", `/api/shipments/${D}/carrier-extensions`, null, token)).body;
    const line1 = extView?.lines?.[0];
    assert("the extension view groups the containers as the request does: one 45G1 line of two", extView?.lines?.length === 1 && line1.count === 2 && line1.iso === "45G1"
      && line1.containerIds.length === 2 && line1.grossWeightKg === 37250, JSON.stringify(extView?.lines).slice(0, 300));
    assert("merchant haulage at origin, and the Pickup service's trucker offered as the empty's operator (decision 2)",
      extView.originCarrierHaulage === false && extView.emptyPickupOperatorDefault?.name === trucker, JSON.stringify([extView.originCarrierHaulage, extView.emptyPickupOperatorDefault]));
    assert("who it's booked for: the principal, with the partner code from the customer", extView.bookingFor?.name === shipper.companyName && extView.bookingFor.role === "principal"
      && extView.behalfOfDefault?.code === partnerCode, JSON.stringify([extView.bookingFor, extView.behalfOfDefault]));
    const lineSave = await request("PUT", `/api/shipments/${D}/carrier-extensions`, { name: NAME,
      containers: Object.fromEntries(line1.containerIds.map(id => [id, { emptyPickup: { meanOfTransport: "Road" } }])) }, token);
    assert("one edit writes every container of the line (decision 1): the line agrees", lineSave.status === 200 && lineSave.body.lines[0].disagree === false
      && lineSave.body.lines[0].value?.emptyPickup?.meanOfTransport === "Road", JSON.stringify(lineSave.body?.lines).slice(0, 300));
    const pv = (await request("GET", `/api/shipments/${D}/carrier-booking/preview`, null, token)).body;
    const epr = pv?.carrierRequest?.body?.cargos?.[0]?.emptyPickupRequirements;
    assert("the preview carries the DCSA booking beside CMA's request (Before you send)", Array.isArray(pv?.dcsaRequest?.requestedEquipments) && pv.problems?.length === 0,
      JSON.stringify([pv?.problems, Object.keys(pv?.dcsaRequest || {})]).slice(0, 300));
    assert("the empty's operator goes to CMA as the Pickup service's trucker when none is typed", epr?.meanOfTransport === "Road" && epr.inlandOperatorName === trucker, JSON.stringify(epr));
    await request("PUT", `/api/shipments/${D}/carrier-extensions`, { name: NAME,
      containers: Object.fromEntries(line1.containerIds.map(id => [id, { emptyPickup: { meanOfTransport: "Road", inlandOperatorName: "Rhône Rail Logistique" } }])) }, token);
    const pv2 = (await request("GET", `/api/shipments/${D}/carrier-booking/preview`, null, token)).body;
    assert("a typed operator wins over the trucker", pv2?.carrierRequest?.body?.cargos?.[0]?.emptyPickupRequirements?.inlandOperatorName === "Rhône Rail Logistique",
      JSON.stringify(pv2?.carrierRequest?.body?.cargos?.[0]?.emptyPickupRequirements));
    const st0 = (await request("GET", "/api/test-tools/cma-sim/status", null, token)).body;
    await request("POST", "/api/test-tools/cma-sim/next-answer", { answer: "AC2_ERR" }, token);
    const st1 = (await request("GET", "/api/test-tools/cma-sim/status", null, token)).body;
    await request("POST", "/api/test-tools/cma-sim/next-answer", { answer: null }, token);
    assert("Test Tools: the status says which answer comes next", st0?.nextAnswer === null && st1?.nextAnswer === "AC2_ERR", JSON.stringify([st0?.nextAnswer, st1?.nextAnswer]));
    const simRows = list((await request("GET", "/api/test-tools/cma-sim/bookings", null, token)).body);
    const withCargo = simRows.find(s => s.electronicCustomerReference === C);
    assert("Test Tools: each demo booking lists its equipment (for Fewer containers…)", withCargo?.cargos?.[0]?.iso === "22G1" && withCargo.cargos[0].quantity === 1,
      JSON.stringify(withCargo?.cargos));

    // ─── B5 for CMA CGM (story TKT-CDKTEN, 2026-12-01): a booking request with no answer in time ─────────────────────────────
    console.log("\nCARRIER-TIMEOUT at CMA CGM: kept under our own reference, found once CMA confirms");
    const E = await newShipment();
    await ctr(E, { size: "20", type: "GP", grossWeightKg: 17800, volumeCbm: 26, numberOfPackages: 900, packageCode: "BG", hsCode: "110100", cargoDescription: "Wheat flour in bags" });
    await request("POST", "/api/test-tools/cma-sim/next-answer", { answer: "TIMEOUT" }, token);
    const timedOut = await send(E);
    const bE = await booking(E);
    assert("no answer in time: CARRIER-TIMEOUT, the booking kept under our own reference, waiting", timedOut.body?.connectionError?.code === "CARRIER-TIMEOUT"
      && bE.carrierBookingRequestReference === `cma-ecr:${E}` && bE.lastResponseStatus === "send_unknown", JSON.stringify([timedOut.body?.connectionError?.code, bE.carrierBookingRequestReference, bE.lastResponseStatus]));
    const simE = list((await request("GET", "/api/test-tools/cma-sim/bookings", null, token)).body).find(s => s.electronicCustomerReference === E);
    const confE = await request("POST", `/api/test-tools/cma-sim/bookings/${simE?.bookingReference}/confirm`, {}, token);
    const bE2 = await booking(E);
    const openE = (await request("GET", `/api/shipments/${E}/carrier-connection?area=booking`, null, token)).body?.error;
    assert("CMA had it: once confirmed, the contract's bookings are searched, ours found, the timeout settled",
      confE.body?.polled?.ok === true && bE2.status === "Confirmed" && bE2.bookingRef === simE.bookingReference && !openE, JSON.stringify([confE.body?.polled, bE2.status, openE?.code]));
  } catch (e) {
    console.error(`  ✗ live checks stopped: ${e.message}`); failed++;
  } finally {
    // The demo connection decides how every CMDU shipment is booked: removed (a resolver row, not verification data).
    if (connected) {
      const off = await request("DELETE", "/api/test-tools/cma-sim/connect", null, token);
      assert("the demo connection is removed again", off.body?.connected === false, JSON.stringify(off.body));
    }
  }
}

(async () => {
  pureChecks();
  await authChecks();
  await liveChecks();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
