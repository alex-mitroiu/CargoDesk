/**
 * The DCSA booking request's missing fields that CargoDesk already holds (2026-11-25, the gap review's F1, F2, F5 under the
 * booking audit epic TKT-K7ICYT), end to end against the built-in DCSA carrier, checked on the body logged as sent:
 *   F1 TKT-IFX1EB  documentParties.other: N1 the notify party, N2 the Also Notify Party, NAC the Central contract's named
 *                  account, each with its customer profile's address, contact and codes
 *   F2 TKT-0X3TXO  the carrier's pre- and on-carriage mode (its haulage legs' Movement by), the date it takes the goods at an
 *                  inland place of receipt, the routing reference of a sailing from its Commercial Schedules
 *   F5 TKT-ZHV65I  each equipment line's volume, extended HS codes (and the deprecated HSCodes beside them), Schedule B as a
 *                  national commodity code, whether an export licence is needed
 * and the request's format version, which keeps CargoDesk's own message changes out of "changed since sent" (L3).
 *
 * Usage:
 *   node tests/booking-request-fields.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001, not in production (the built-in DCSA carrier plays MAEU)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import http from "node:http";
import { createRequire } from "node:module";
import { ensureOffices } from "./helpers/offices.mjs";

const require = createRequire(import.meta.url);
const { validateOutbound, errorsText } = require("../lib/dcsa/validate.js");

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
  let token, contractId = null;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const etd = day(14), eta = day(27);
    const customer = async body => {
      const c = (await request("POST", "/api/customers", body, token)).body;
      if (!c?.id) throw new Error(`scratch customer not created: ${JSON.stringify(c)}`);
      return c;
    };
    // A Zaragoza maker of olive oil and canned vegetables, its Chicago importer (also the named account on the contract), the
    // importer's customs broker as notify party and its bank as the second notify party.
    const shipper = await customer({ companyName: `Conservas del Ebro ${rand} SA`, address1: "Calle Autovia de Logrono km 7", postalCode: "50011",
      city: "Zaragoza", countryIso2: "ES", phone: "+34 976 33 20 10", email: "export@conservasebro.example" });
    const consignee = await customer({ companyName: `Lakeshore Fine Foods ${rand} Inc`, address1: "2200 S Halsted St", postalCode: "60608",
      city: "Chicago", countryIso2: "US", phone: "+1 312 555 0144", email: "imports@lakeshorefoods.example" });
    const broker = await customer({ companyName: `Midwest Customs Brokerage ${rand} LLC`, address1: "10 W Jackson Blvd", postalCode: "60604",
      city: "Chicago", countryIso2: "US", phone: "+1 312 555 0190", email: "entries@midwestcb.example" });
    const bank = await customer({ companyName: `Prairie Commerce Bank ${rand}`, address1: "135 S LaSalle St", postalCode: "60603",
      city: "Chicago", countryIso2: "US", phone: "+1 312 555 0101" });

    // The forwarder's Central contract with MAEU, Barcelona → New York, on which Lakeshore is a named account.
    const contract = (await request("POST", "/api/contracts", { contractNumber: `MAEU-SC-FLD-${rand}`, carrierCode: "MAEU", status: "Active",
      validFrom: day(-1), validTo: day(90), legs: [{ pol: "ESBCN", pod: "USNYC" }], namedAccountId: consignee.id, namedAccount: consignee.companyName,
      rates: [{ serviceCode: "OF", amount: 2150, currency: "USD", unit: "per_container" }] }, token)).body;
    if (!contract?.id) throw new Error(`scratch contract not created: ${JSON.stringify(contract).slice(0, 300)}`);
    contractId = contract.id;

    const vessel = { carrierCode: "MAEU", vessel: "MAERSK KENSINGTON", vesselImo: "9333022", voyage: `${rand.slice(0, 3)}F` };
    const shipment = async (route, extra = {}) => {
      const s = await request("POST", "/api/shipments", { pol: "ESBCN", pod: "USNYC", carrierCode: "MAEU", status: "Active", etd, eta, incoterm: "FOB",
        freightTerms: "Collect", commodityCode: "9999", contractType: "Central", contractId: contract.id, contractRef: contract.contractNumber,
        shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: consignee.id, principalName: consignee.companyName, emoOfficeId, imoOfficeId, ...extra }, token);
      if (!s.body?.id) throw new Error(`scratch shipment not created: ${JSON.stringify(s.body)}`);
      const legs = await request("PUT", `/api/shipments/${s.body.id}/legs`, { legs: route({ legType: "SEA", movementType: "SEA", pol: "ESBCN", pod: "USNYC", etd, eta, ...vessel }) }, token);
      if (legs.status !== 200) throw new Error(`route refused: ${legs.status} ${JSON.stringify(legs.body).slice(0, 300)}`);
      return s.body.id;
    };
    let n = 0;
    const ctr = async (shipmentId, body) => (await request("POST", "/api/containers", { shipmentId, containerNumber: `MSKU${String(Date.now()).slice(-6)}${n++ % 10}`,
      size: "40", type: "HC", grossWeightKg: 21000, numberOfPackages: 1600, packageCode: "CT", ...body }, token)).body;
    const send = id => request("POST", `/api/shipments/${id}/edi-messages/booking-request`, {}, token);
    const lastOut = async id => list((await request("GET", `/api/shipments/${id}/edi-messages`, null, token)).body)
      .find(m => m.direction === "out" && /^booking_(request|update|amendment)$/.test(m.messageType));

    // ─── A: on the named-account contract, carrier's haulage both ends, notify parties, packages with Schedule B and a licence ──
    console.log("\nF1/F2/F5: the carrier gets the other parties, how and when it hauls, the volumes and the export codes");
    const A = await shipment(sea => [
      { legType: "Pick-up", movementType: "Carrier's Haulage", movementBy: "Truck", pol: "ESZAZ", polName: "Zaragoza Terminal Maritima (TMZ)", polLocType: "Terminal",
        pod: "ESBCN", podLocType: "Terminal", etd: day(11), eta: day(12) },
      sea,
      { legType: "Delivery", movementType: "Carrier's Haulage", movementBy: "Rail", pol: "USNYC", polLocType: "Terminal", pod: "USCHI", podName: "Chicago (Joliet CY)",
        podLocType: "Container Yard", etd: eta, eta: day(31) }],
      { notifyId: broker.id, notifyName: broker.companyName });
    const also = await request("POST", `/api/shipments/${A}/parties`, { role: "Also Notify Party", customerId: bank.id, customerName: bank.companyName }, token);
    const box1 = await ctr(A, { hsCode: "150910", cargoDescription: "Extra virgin olive oil in tins", volumeCbm: 58.2 });
    await ctr(A, { hsCode: "200570", cargoDescription: "Canned olives", volumeCbm: 57.4 });
    const pack = await request("POST", `/api/shipments/${A}/containers/${box1.id}/packages`, { description: "Olive oil, 5 l tins", quantity: 800,
      hsCode: "150910", scheduleBNumber: "1509100000", licenseType: "License Required", licenseValue: "D512887" }, token);
    // A sailing picked from the carrier's Commercial Schedules carries its routing reference.
    const sailing = await request("POST", `/api/shipments/${A}/schedules`, { carrier: "MAEU", vesselName: vessel.vessel, vesselImo: vessel.vesselImo,
      voyageNumber: vessel.voyage, service: "AE1", pol: "ESBCN", pod: "USNYC", etd, eta, transitDays: 13, routingReference: `MAEU-RT-${rand}-ESBCN-USNYC` }, token);
    const saved = list((await request("GET", `/api/shipments/${A}/schedules`, null, token)).body).find(s => s.routingReference);
    assert("(set-up: the Also Notify Party, a package with Schedule B and a licence, a sailing with its routing reference)",
      also.status === 201 && pack.status === 201 && sailing.status === 201 && saved?.routingReference === `MAEU-RT-${rand}-ESBCN-USNYC`,
      JSON.stringify({ also: also.status, pack: pack.status, sailing: sailing.status, rr: saved?.routingReference }));

    const sentA = await send(A);
    assert("the booking request is sent (201)", sentA.status === 201, JSON.stringify(sentA.body).slice(0, 400));
    const msgA = await lastOut(A);
    const a = parse(msgA?.rawPayload);
    assert("…valid DCSA Booking 2.0, with no field the spec doesn't define", specProblems(a) === "", specProblems(a));
    const other = fn => (a?.documentParties?.other || []).find(o => o.partyFunction === fn)?.party;
    assert("F1: N1 is the notify party, the customs broker, with its Chicago address and contact",
      other("N1")?.partyName === broker.companyName && other("N1").address?.city === "Chicago" && other("N1").partyContactDetails?.[0]?.phone === "+1 312 555 0190",
      JSON.stringify(other("N1")));
    assert("F1: N2 is the Also Notify Party, the bank", other("N2")?.partyName === bank.companyName, JSON.stringify(a?.documentParties?.other));
    assert("F1: NAC is the contract's named account (Lakeshore), and the contract number goes as serviceContractReference",
      other("NAC")?.partyName === consignee.companyName && a?.serviceContractReference === contract.contractNumber, JSON.stringify({ nac: other("NAC"), sc: a?.serviceContractReference }));
    // Question 15 (approved B): with no "Signed by" on the contract, the owner is the booking agent's legal entity, the same name
    // as the booking agent; none when the export office has no legal entity (tests/booking-request-equipment.test.js: "Signed by").
    const agentName = a?.documentParties?.bookingAgent?.partyName || "";
    const office = list((await request("GET", "/api/offices", null, token)).body).find(o => o.id === emoOfficeId);
    const hasEntity = !!office?.branchId;
    assert("F1: with no \"Signed by\", the service contract owner is the booking agent's legal entity (none without one)",
      hasEntity ? a?.documentParties?.serviceContractOwner?.partyName === agentName : !a?.documentParties?.serviceContractOwner,
      JSON.stringify({ hasEntity, owner: a?.documentParties?.serviceContractOwner, agentName }));
    assert("F2: pre-carriage by truck, on-carriage by rail (the carrier's haulage legs)",
      a?.requestedPreCarriageModeOfTransport === "TRUCK" && a?.requestedOnCarriageModeOfTransport === "RAIL",
      JSON.stringify({ pre: a?.requestedPreCarriageModeOfTransport, on: a?.requestedOnCarriageModeOfTransport }));
    assert("F2: the goods are handed over at the inland terminal (ESZAZ, the place of receipt) on the Pick-up leg's date",
      a?.expectedDepartureFromPlaceOfReceiptDate === day(11) && a?.shipmentLocations?.some(l => l.locationTypeCode === "PRE" && l.location?.UNLocationCode === "ESZAZ"),
      JSON.stringify({ dep: a?.expectedDepartureFromPlaceOfReceiptDate }));
    assert("F2: the sailing's routing reference goes", a?.routingReference === `MAEU-RT-${rand}-ESBCN-USNYC`, a?.routingReference);
    const goods = (a?.requestedEquipments || [])[0]?.commodities?.[0] || {};
    assert("F5: the line's volume, 115.6 m³ (58.2 + 57.4)", goods.cargoGrossVolume?.value === 115.6 && goods.cargoGrossVolume.unit === "MTQ", JSON.stringify(goods.cargoGrossVolume));
    assert("F5: extended HS codes, with the deprecated HSCodes beside them", JSON.stringify([...(goods.extendedHSCodes || [])].sort()) === JSON.stringify(["150910", "200570"])
      && JSON.stringify([...(goods.HSCodes || [])].sort()) === JSON.stringify(["150910", "200570"]), JSON.stringify({ ext: goods.extendedHSCodes, hs: goods.HSCodes }));
    assert("F5: Schedule B 1509100000 as a US national commodity code", goods.extendedNationalCommodityCodes?.[0]?.type === "SCHEDULE_B"
      && goods.extendedNationalCommodityCodes[0].countryCode === "US" && goods.extendedNationalCommodityCodes[0].values?.[0] === "1509100000",
      JSON.stringify(goods.extendedNationalCommodityCodes));
    assert("F5: an export licence is required, D512887", goods.exportLicense?.isRequired === true && goods.exportLicense.reference === "D512887", JSON.stringify(goods.exportLicense));
    assert("the request records its format (3 since F1–F4's screens), for the changed-since-sent check", parse(msgA?.parsedPayload)?.requestFormat === 3, msgA?.parsedPayload?.slice?.(0, 120));
    const driftA = (await request("GET", `/api/shipments/${A}/carrier-booking/drift`, null, token)).body;
    assert("…and right after sending, nothing has changed since", driftA?.checked === true && (driftA.areas || []).length === 0,
      JSON.stringify(driftA).slice(0, 300));

    // ─── B: merchant's haulage, no notify party, no contract: nothing extra is made up ─────────────────────────────────────────
    // A carrier's quote typed in (SPOT): a Central shipment needs its contract from the registry on every path since
    // validation phase 2a (TKT-VP6HMB), so "no linked contract" is a SPOT booking now.
    console.log("\nNothing is made up: merchant's haulage, no notify party, a carrier's quote typed in");
    const B = await shipment(sea => [
      { legType: "Pick-up", movementType: "Merchant's Haulage", movementBy: "Truck", pol: "ESZAZ", polLocType: "Door", pod: "ESBCN", podLocType: "Terminal",
        etd: day(11), eta: day(12) }, sea], { contractType: "SPOT", contractId: "", contractRef: "MAEU-Q-2026-ES-0412" });
    await ctr(B, { hsCode: "200570", cargoDescription: "Canned olives" });
    const sentB = await send(B);
    const b = parse((await lastOut(B))?.rawPayload);
    assert("sent (201), valid", sentB.status === 201 && specProblems(b) === "", `${sentB.status} ${specProblems(b)}`);
    assert("no other parties, no carriage modes, no departure from a place of receipt, no routing reference, no volume, no licence",
      !b?.documentParties?.other && !b?.requestedPreCarriageModeOfTransport && !b?.requestedOnCarriageModeOfTransport && !b?.expectedDepartureFromPlaceOfReceiptDate
        && !b?.routingReference && !b?.requestedEquipments?.[0]?.commodities?.[0]?.cargoGrossVolume && !b?.requestedEquipments?.[0]?.commodities?.[0]?.exportLicense,
      JSON.stringify({ other: b?.documentParties?.other, pre: b?.requestedPreCarriageModeOfTransport, dep: b?.expectedDepartureFromPlaceOfReceiptDate }));
  } catch (e) {
    console.error("  ✗ unexpected error:", e.message);
    failed++;
  } finally {
    // The contract is a lookup row (contract matching, Where to book): it's retired as Expired, since shipments use it and a used
    // contract can't be deleted; the shipments and customers stay as verification data.
    if (contractId) {
      const c = (await request("GET", `/api/contracts/${contractId}`, null, token).catch(() => null))?.body;
      const exp = c?.id ? await request("PUT", `/api/contracts/${contractId}`, { contractNumber: c.contractNumber, carrierCode: c.carrierCode, status: "Expired",
        validFrom: c.validFrom, validTo: c.validTo }, token).catch(() => null) : null;
      if (!exp || exp.status >= 300) console.log(`  (the scratch contract ${contractId} couldn't be retired: ${exp?.status})`);
    }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
