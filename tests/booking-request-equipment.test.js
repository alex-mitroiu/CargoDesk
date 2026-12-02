/**
 * F1–F4's screens (2026-11-25, mockup 4623b3c4 version 3, questions 11–16, approved "for as long as the integration and changes
 * respect the DCSA standardization 100%"), end to end against the built-in DCSA carrier, every body checked against the
 * vendored specs (Booking 2.0.4, eBL 3.0.3, VGM 1.0):
 *   F3  a shipper-owned container (its own line, its number and tare weight; refused without the tare), a reefer shipped as
 *       a dry box (isNonOperatingReefer, no settings, no temperature warning), equipment substitution, the empty pick-up from
 *       the Pickup plan's depot stop
 *   F4  an operating reefer's settings (refused without a set point; genset and pre-cooling booking-only)
 *   F1  the service contract owner from the contract's "Signed by", purchase orders, issueTo (name only in the booking; the
 *       eBL platform and our id only in the Shipping Instructions, with isElectronic and one original)
 *   F2  the arrival window
 *
 * Usage:
 *   node tests/booking-request-equipment.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001, not in production (the built-in DCSA carrier plays MAEU)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import http from "node:http";
import { createRequire } from "node:module";
import { ensureOffices } from "./helpers/offices.mjs";

const require = createRequire(import.meta.url);
const { validateOutbound, validateOutboundSchema, errorsText } = require("../lib/dcsa/validate.js");
const { buildShippingInstructions } = require("../lib/carrier-integrations/dcsa-ebl-v3.js");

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
const parse = v => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } };
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const list = b => (Array.isArray(b) ? b : b?.results || []);
const specProblems = b => { if (!b) return "no body"; const v = validateOutbound("bkg", "post", "/v2/bookings", b); return v.ok ? "" : errorsText(v.errors, 6); };

(async () => {
  let token, contractId = null, depotId = null, savedSailing = null;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const etd = day(16), eta = day(28);
    const customer = async body => {
      const c = (await request("POST", "/api/customers", body, token)).body;
      if (!c?.id) throw new Error(`scratch customer not created: ${JSON.stringify(c)}`);
      return c;
    };
    // A Rotterdam fresh-produce exporter (avocados in reefers, flower bulbs in its own container) and its New York importer.
    const shipper = await customer({ companyName: `Van Dijk Fresh ${rand} BV`, address1: "Marconistraat 16", postalCode: "3029 AK", city: "Rotterdam",
      countryIso2: "NL", phone: "+31 10 244 7700", email: "export@vandijkfresh.example" });
    const consignee = await customer({ companyName: `Hudson Produce ${rand} Inc`, address1: "600 Food Center Dr", postalCode: "10474", city: "Bronx",
      countryIso2: "US", phone: "+1 718 555 0123", email: "receiving@hudsonproduce.example" });

    // Our legal entity that signed the contract: the first one there is (a scratch one only when there's none).
    let entity = list((await request("GET", "/api/branches", null, token)).body)[0];
    if (!entity) entity = (await request("POST", "/api/branches", { code: `TE${rand}`, name: `CargoDesk Test Entity ${rand} BV`, countryCode: "NL" }, token)).body;
    if (!entity?.id) throw new Error("no legal entity to sign the contract");

    // ─── F1: "Signed by" on the contract ────────────────────────────────────────────────────────────────────────────────
    console.log("\nF1: who signed the contract with the carrier");
    const created = await request("POST", "/api/contracts", { contractNumber: `MAEU-SC-EQ-${rand}`, carrierCode: "MAEU", status: "Active",
      validFrom: day(-1), validTo: day(90), legs: [{ pol: "NLRTM", pod: "USNYC" }], rates: [{ serviceCode: "OF", amount: 2350, currency: "USD", unit: "per_container" }],
      signedByBranchId: "BRN-NOPE" }, token);
    assert("a \"Signed by\" that isn't one of our legal entities is refused (400)", created.status === 400 && /legal entities/.test(created.body?.error || ""), JSON.stringify(created.body));
    const contract = (await request("POST", "/api/contracts", { contractNumber: `MAEU-SC-EQ-${rand}`, carrierCode: "MAEU", status: "Active",
      validFrom: day(-1), validTo: day(90), legs: [{ pol: "NLRTM", pod: "USNYC" }], rates: [{ serviceCode: "OF", amount: 2350, currency: "USD", unit: "per_container" }],
      signedByBranchId: entity.id }, token)).body;
    contractId = contract?.id || null;
    assert("…one of them is kept, with its name", contract?.signedByBranchId === entity.id && contract.signedByName === entity.name, JSON.stringify(contract).slice(0, 300));

    const vessel = { carrierCode: "MAEU", vessel: "MAERSK KENSINGTON", vesselImo: "9333022", voyage: `${rand.slice(0, 3)}E` };
    const newShipment = async (extra = {}) => {
      const s = await request("POST", "/api/shipments", { pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", etd, eta, incoterm: "FOB",
        freightTerms: "Collect", commodityCode: "9999", contractType: "Central", contractId: contract.id, contractRef: contract.contractNumber,
        shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: consignee.id, principalName: consignee.companyName, emoOfficeId, imoOfficeId, ...extra }, token);
      if (!s.body?.id) throw new Error(`scratch shipment not created: ${JSON.stringify(s.body)}`);
      const legs = await request("PUT", `/api/shipments/${s.body.id}/legs`, { legs: [
        { legType: "Pick-up", movementType: "Merchant's Haulage", movementBy: "Truck", pol: "NLRTM", polLocType: "Door", pod: "NLRTM", podLocType: "Terminal", etd: day(14), eta: day(15) },
        { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC", etd, eta, ...vessel }] }, token);
      if (legs.status !== 200) throw new Error(`route refused: ${legs.status} ${JSON.stringify(legs.body).slice(0, 300)}`);
      return s.body.id;
    };
    let n = 0;
    const ctr = async (shipmentId, body) => request("POST", "/api/containers", { shipmentId, containerNumber: `MNBU${String(Date.now()).slice(-6)}${n++ % 10}`,
      grossWeightKg: 18000, volumeCbm: 60, numberOfPackages: 1100, packageCode: "CT", hsCode: "080440", cargoDescription: "Fresh avocados", ...body }, token);
    const send = id => request("POST", `/api/shipments/${id}/edi-messages/booking-request`, {}, token);
    const lastOut = async id => list((await request("GET", `/api/shipments/${id}/edi-messages`, null, token)).body)
      .find(m => m.direction === "out" && /^booking_(request|update|amendment)$/.test(m.messageType));

    // ─── F3/F4: the containers ──────────────────────────────────────────────────────────────────────────────────────────
    console.log("\nF3/F4: shipper-owned, non-operating and operating reefers");
    const S = await newShipment();
    const soc = (await ctr(S, { containerNumber: `SOCU${String(Date.now()).slice(-7)}`, size: "20", type: "GP", isShipperOwned: true,
      cargoDescription: "Flower bulbs in crates", hsCode: "060110", grossWeightKg: 9000, volumeCbm: 28 })).body;
    assert("a shipper-owned container saves without its tare (the booking asks for it)", soc?.isShipperOwned === true && soc.tareWeightKg === null, JSON.stringify(soc).slice(0, 200));
    const reefer = (await ctr(S, { size: "40", type: "RH", setTemperatureC: 5, reeferSettings: { humidityPct: 85, airExchange: 25, generatorSet: true, preCooling: true } })).body;
    assert("an operating reefer keeps its settings", reefer?.reeferSettings?.humidityPct === 85 && reefer.reeferSettings.generatorSet === true, JSON.stringify(reefer?.reeferSettings));
    const dry = (await ctr(S, { size: "40", type: "RH", isNonOperatingReefer: true, cargoDescription: "Canned avocado pulp", hsCode: "200893" })).body;
    assert("a reefer shipped as a dry box", dry?.isNonOperatingReefer === true && dry.setTemperatureC === null, JSON.stringify(dry).slice(0, 200));
    const notReefer = await ctr(S, { size: "40", type: "HC", isNonOperatingReefer: true });
    assert("non-operating on a dry container is refused (400): only a reefer", notReefer.status === 400 && /only a reefer/.test(notReefer.body?.error || ""), JSON.stringify(notReefer.body));

    const refusedSoc = await send(S);
    assert("the booking is refused while the shipper-owned container has no tare weight", refusedSoc.status === 400 && /shipper-owned: add its tare weight/.test(refusedSoc.body?.error || ""),
      JSON.stringify(refusedSoc.body).slice(0, 300));
    const socFull = (await request("GET", `/api/containers?shipmentId=${S}`, null, token)).body;
    const socRow = list(socFull).find(c => c.id === soc.id);
    await request("PUT", `/api/shipments/${S}/containers/${soc.id}`, { ...socRow, seals: undefined, tareWeightKg: 2230 }, token);
    // An operating reefer with settings but no set point can't go either (ActiveReeferSettings requires it).
    const noSetPoint = (await ctr(S, { size: "40", type: "RH", reeferSettings: { humidityPct: 90 } })).body;
    const refusedSet = await send(S);
    assert("…and while a reefer has settings but no set temperature", refusedSet.status === 400 && /reefer settings but no set temperature/.test(refusedSet.body?.error || ""),
      JSON.stringify(refusedSet.body).slice(0, 300));
    await request("DELETE", `/api/shipments/${S}/containers/${noSetPoint.id}`, null, token);

    // The booking request options: substitution, the arrival window, purchase orders, a bill of lading on an eBL platform.
    const opt = await request("PUT", `/api/shipments/${S}/booking-request-options`, { transportDocumentType: "BOL", equipmentSubstitution: true,
      arrivalFrom: day(27), arrivalTo: day(30), purchaseOrders: { shipper: "VDF-PO-7781, VDF-PO-7782", consignee: ["HP-4410"] },
      eblPlatform: "WAVE", eblPlatformId: `CARGODESK-${rand}` }, token);
    assert("the options save, and the card is told what goes to the parties and the Shipping Instructions",
      opt.status === 200 && opt.body?.dcsa?.isEquipmentSubstitutionAllowed === true && opt.body.parties?.shipper?.purchaseOrderReferences?.length === 2
        && (opt.body.ourEntity ? opt.body.shippingInstructions?.issueTo?.sendToPlatform === "WAVE" : true), JSON.stringify(opt.body).slice(0, 400));
    const essd = await request("PUT", `/api/shipments/${S}/booking-request-options`, { eblPlatform: "ESSD", eblPlatformId: "X" }, token);
    const noId = await request("PUT", `/api/shipments/${S}/booking-request-options`, { eblPlatform: "BOLE" }, token);
    assert("a deprecated platform (ESSD) and a platform without our id on it are refused (400)", essd.status === 400 && noId.status === 400, JSON.stringify([essd.body, noId.body]));

    const sentS = await send(S);
    const b = parse((await lastOut(S))?.rawPayload);
    assert("now sent (201), valid DCSA Booking 2.0.4", sentS.status === 201 && specProblems(b) === "", `${sentS.status} ${specProblems(b)} ${JSON.stringify(sentS.body).slice(0, 300)}`);
    const line = pred => (b?.requestedEquipments || []).find(pred);
    const socLine = line(e => e.isShipperOwned);
    assert("the shipper-owned container is a line of its own: its number, tare 2,230 kg", socLine?.units === 1 && socLine.ISOEquipmentCode === "22G1"
      && socLine.equipmentReferences?.[0] === soc.containerNumber && socLine.tareWeight?.value === 2230 && socLine.tareWeight.unit === "KGM", JSON.stringify(socLine));
    const opLine = line(e => e.activeReeferSettings);
    assert("the operating reefer: isNonOperatingReefer false, 5 °C, 85 % humidity, 25 m³/h, genset and pre-cooling",
      opLine?.isNonOperatingReefer === false && opLine.activeReeferSettings.temperatureSetpoint === 5 && opLine.activeReeferSettings.humiditySetpoint === 85
        && opLine.activeReeferSettings.airExchangeSetpoint === 25 && opLine.activeReeferSettings.airExchangeUnit === "MQH"
        && opLine.activeReeferSettings.isGeneratorSetRequired === true && opLine.activeReeferSettings.isPreCoolingRequired === true, JSON.stringify(opLine));
    const norLine = line(e => e.isNonOperatingReefer === true);
    assert("the dry-box reefer: isNonOperatingReefer true and no settings", !!norLine && !norLine.activeReeferSettings && norLine.ISOEquipmentCode === "45R1", JSON.stringify(norLine));
    assert("…and no missing-temperature warning for it", !(sentS.body?.bookingWarnings || []).some(w => /with no set temperature/.test(w)), JSON.stringify(sentS.body?.bookingWarnings));
    assert("F3: another equipment type is fine; F2: must arrive between the two days",
      b?.isEquipmentSubstitutionAllowed === true && b.expectedArrivalAtPlaceOfDeliveryStartDate === day(27) && b.expectedArrivalAtPlaceOfDeliveryEndDate === day(30),
      JSON.stringify({ s: b?.isEquipmentSubstitutionAllowed, a: b?.expectedArrivalAtPlaceOfDeliveryStartDate }));
    const dp = b?.documentParties || {};
    assert("F1: the service contract owner is the legal entity that signed the contract", dp.serviceContractOwner?.partyName === entity.name.slice(0, 70),
      JSON.stringify(dp.serviceContractOwner));
    assert("F1: the shipper's and the consignee's purchase orders", JSON.stringify(dp.shipper?.purchaseOrderReferences) === JSON.stringify(["VDF-PO-7781", "VDF-PO-7782"])
      && JSON.stringify(dp.consignee?.purchaseOrderReferences) === JSON.stringify(["HP-4410"]), JSON.stringify([dp.shipper?.purchaseOrderReferences, dp.consignee?.purchaseOrderReferences]));
    assert("F1: issueTo names us only, never the eBL platform (the booking can't say the B/L is electronic)",
      (!dp.issueTo || (dp.issueTo.partyName && !dp.issueTo.sendToPlatform)), JSON.stringify(dp.issueTo));

    // ─── The Shipping Instructions' electronic B/L (unit: the builder, against eBL 3.0.3) ────────────────────────────────
    console.log("\nF1: the Shipping Instructions carry the eBL platform");
    const siShipment = { id: "SHP-TESTSI", carrier_code: "MAEU", pol: "NLRTM", pod: "USNYC", freight_terms: "Collect", booking_ref: "MAEU123456789", master_bl_release_type: "Original" };
    const siParties = { shipper: { partyName: shipper.companyName, address: { street: "Marconistraat 16", city: "Rotterdam", countryCode: "NL" } },
      consignee: { partyName: consignee.companyName, identifyingCodes: [{ codeListProvider: "WAVE", partyCode: "HUDSON-1" }] } };
    const siCtr = [{ container_number: "MNBU3051234", hs_code: "080440", cargo_description: "Fresh avocados", gross_weight_kg: 18000, volume_cbm: 60, seal_number: "ML-1234567",
      size: "40", type: "RH", iso_equipment_code: "45R1" }, { container_number: soc.containerNumber, hs_code: "060110", cargo_description: "Flower bulbs", gross_weight_kg: 9000,
      seal_number: "SH-77", size: "20", type: "GP", iso_equipment_code: "22G1", is_shipper_owned: true, tare_weight_kg: 2230 }];
    const si = buildShippingInstructions({ shipment: siShipment, containers: siCtr, parties: siParties, contact: { name: "Bookings", email: "b@example.com" },
      documentType: "BOL", ebl: { platform: "WAVE", partyCode: `CARGODESK-${rand}` }, issueToName: entity.name });
    const siCheck = validateOutbound("ebl", "post", "/v3/shipping-instructions", si);
    assert("valid DCSA eBL 3.0.3 Shipping Instructions", siCheck.ok, errorsText(siCheck.errors || [], 6));
    assert("isElectronic, one original, issued to us on WAVE with our id", si.isElectronic === true && si.numberOfOriginalsWithoutCharges === 1
      && si.documentParties.issueTo?.sendToPlatform === "WAVE" && si.documentParties.issueTo.identifyingCodes?.[0]?.partyCode === `CARGODESK-${rand}`, JSON.stringify(si.documentParties.issueTo));
    const socEq = si.utilizedTransportEquipments.find(u => u.isShipperOwned);
    assert("the shipper-owned container is named by its equipment, with its ISO code and tare", socEq?.equipment?.ISOEquipmentCode === "22G1" && socEq.equipment.tareWeight?.value === 2230,
      JSON.stringify(socEq));
    const swb = buildShippingInstructions({ shipment: siShipment, containers: siCtr, parties: siParties, documentType: "SWB", ebl: { platform: "WAVE", partyCode: "X" }, issueToName: entity.name });
    assert("a sea waybill stays paper: no isElectronic, no issueTo platform", swb.isElectronic === false && !swb.documentParties.issueTo);

    // ─── F2: the arrival window never goes with a routing reference ──────────────────────────────────────────────────────
    console.log("\nF2: the arrival window and a routing reference");
    const R = await newShipment();
    await ctr(R, { size: "40", type: "HC" });
    const rSailing = (await request("POST", `/api/shipments/${R}/schedules`, { carrier: "MAEU", vesselName: vessel.vessel, vesselImo: vessel.vesselImo, voyageNumber: vessel.voyage,
      service: "AE7", pol: "NLRTM", pod: "USNYC", etd, eta, transitDays: 12, routingReference: `MAEU-RT-${rand}` }, token)).body;
    savedSailing = rSailing?.id ? { shipmentId: R, id: rSailing.id } : null;
    await request("PUT", `/api/shipments/${R}/booking-request-options`, { arrivalFrom: day(27), arrivalTo: day(30) }, token);
    const sentR = await send(R);
    const r = parse((await lastOut(R))?.rawPayload);
    assert("the routing reference goes and the arrival window doesn't (DCSA: MUST not be provided with it), with a warning",
      sentR.status === 201 && r?.routingReference === `MAEU-RT-${rand}` && !r.expectedArrivalAtPlaceOfDeliveryStartDate
        && (sentR.body?.bookingWarnings || []).some(w => /arrival window/.test(w)), JSON.stringify({ s: sentR.status, w: sentR.body?.bookingWarnings }));

    // ─── F3: the empty pick-up from the Pickup plan ─────────────────────────────────────────────────────────────────────
    console.log("\nF3: the requested empty pick-up comes from the trucker's plan");
    const P = await newShipment();
    const pc = (await ctr(P, { size: "40", type: "HC", cargoDescription: "Potatoes in bags", hsCode: "070190" })).body;
    const depot = (await request("POST", "/api/facilities", { kind: "DEPOT", name: `Maasvlakte Empty Depot ${rand}`, unlocode: "NLRTM", code: `MV${rand}`.slice(0, 6), codeList: "BIC",
      address: "Europaweg 875, 3199 LD Rotterdam" }, token)).body;
    depotId = depot?.id || null;
    const svc = (await request("POST", `/api/shipments/${P}/services`, { side: "Export", serviceType: "Pickup" }, token)).body;
    const usual = (await request("POST", `/api/shipments/${P}/services/${svc.id}/haulage-stops/usual`, {}, token)).body;
    const emptyStop = (usual?.stops || []).find(x => x.purpose === "EMPTY_PICKUP");
    await request("PUT", `/api/shipments/${P}/services/${svc.id}/haulage-stops/${emptyStop?.id}`, { place: { kind: "facility", facilityId: depot.id } }, token);
    await request("PUT", `/api/shipments/${P}/services/${svc.id}/haulage-times/${pc.id}/${emptyStop?.id}`, { plannedIn: `${day(13)}T07:30` }, token);
    const sentP = await send(P);
    const p = parse((await lastOut(P))?.rawPayload);
    const empty = p?.requestedEquipments?.[0]?.originEmptyContainerPickup;
    assert("sent (201) with the depot as a BIC facility at NLRTM and the planned time in Rotterdam's zone", sentP.status === 201 && specProblems(p) === ""
      && empty?.depotReleaseLocation?.facility?.facilityCode === depot.code && empty.depotReleaseLocation.facility.facilityCodeListProvider === "BIC"
      && empty.depotReleaseLocation.UNLocationCode === "NLRTM" && new RegExp(`^${day(13)}T07:30:00\\+0[12]:00$`).test(empty.dateTime || ""),
      `${sentP.status} ${specProblems(p)} ${JSON.stringify(empty)}`);

    // ─── VGM: a shipper-owned container says so, with its tare ──────────────────────────────────────────────────────────
    console.log("\nVGM 1.0: a shipper-owned container");
    const socNow = list((await request("GET", `/api/containers?shipmentId=${S}`, null, token)).body).find(c => c.id === soc.id);
    const vgm = await request("PUT", `/api/shipments/${S}/containers/${soc.id}`, { ...socNow, seals: undefined, vgmStatus: "Submitted", vgmMethod: "Method 2", vgmWeightKg: 11230 }, token);
    const decl = list((await request("GET", `/api/test-tools/dcsa-sim/vgm-declarations?equipmentReference=${soc.containerNumber}`, null, token)).body)[0]?.declaration;
    assert("the VGM goes (the container saves), isShipperOwned with its tare, valid VGM 1.0", vgm.status === 200 && decl?.equipmentDetails?.isShipperOwned === true
      && decl.equipmentDetails.tareWeight?.value === 2230 && validateOutboundSchema("vgm", "VGMDeclaration", decl).ok,
      `${vgm.status} ${JSON.stringify(decl?.equipmentDetails)}`);
  } catch (e) {
    console.error("  ✗ unexpected error:", e.message);
    failed++;
  } finally {
    // Lookup rows go: the contract is retired (shipments use it), the depot removed if nothing holds it.
    if (contractId) {
      const c = (await request("GET", `/api/contracts/${contractId}`, null, token).catch(() => null))?.body;
      if (c?.id) await request("PUT", `/api/contracts/${contractId}`, { contractNumber: c.contractNumber, carrierCode: c.carrierCode, status: "Expired", validFrom: c.validFrom, validTo: c.validTo }, token).catch(() => null);
    }
    if (depotId) await request("DELETE", `/api/facilities/${depotId}`, null, token).catch(() => null);
    // The sailing saved for the routing reference goes too (found 2026-11-27): a real NLRTM → USNYC sailing in the next weeks
    // is a catalog match, and the schedule search then returns it instead of the demo schedules that later files search for
    // (main-vessel-carrier-changes.test.js expects the demo carrier's transshipments on that lane).
    if (savedSailing) await request("DELETE", `/api/shipments/${savedSailing.shipmentId}/schedules/${savedSailing.id}`, null, token).catch(() => null);
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
