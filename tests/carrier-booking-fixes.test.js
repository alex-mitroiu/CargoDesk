/**
 * The carrier booking gap review's high-priority bugs (2026-11-24, booking audit epic TKT-K7ICYT), end to end against the
 * built-in DCSA carrier, checked on the bodies logged as sent (valid Booking 2.0, no field the spec doesn't define):
 *   B1 TKT-E3DBCA  a 40' high-cube reefer (40RH, 45R1) sends its set temperature; a reefer with none is a warning
 *   B4 TKT-84FLHM  two set points on one ISO code go as two equipment lines
 *   B2 TKT-IP745Z  the port of loading and discharge are the sea legs', not a pick-up town before a Pick-up leg
 *   B3 TKT-L1QKHY  dangerous goods: the nine DCSA yes/no facts are stated per container (refused until they are), with
 *                  packing group, flash point, EmS; validation; History; softer IMDG gaps are warnings
 *   L1 TKT-TKU0KA  the carrier rolls a confirmed booking: recorded once (a poll repeats nothing), confirmed with changes,
 *                  a task for the export side, closed by accepting the carrier's version; a second roll counts again
 *   L2 TKT-EWWKTC  "update required" / "amendment required": the carrier's reason kept on the booking (the demo carrier's
 *                  desk names the gap when no message is typed), a task, closed when the update goes; the no-answer clock
 *                  runs again from the update
 *   P2 TKT-4DKZ7T  "Pick up at" on a carrier's door pick-up leg (the user's option A, 2026-11-25): a door in another
 *                  country than the address sent is refused; the named customer's address goes as the place of receipt
 *   L4 TKT-3619VD  the carrier confirms fewer containers than asked: Confirmed, said, and space counts what was confirmed
 *
 * Usage:
 *   node tests/carrier-booking-fixes.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001, not in production (the built-in DCSA carrier plays MAEU)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import http from "node:http";
import { createRequire } from "node:module";
import { ensureOffices } from "./helpers/offices.mjs";
import { carrierActs, waitForCarrierReference } from "./helpers/dcsa-sim.mjs";
import { readyHouseBlShipment } from "./helpers/house-bl.mjs";
import { ensureContract } from "./helpers/contracts.mjs";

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
const sleep = ms => new Promise(r => setTimeout(r, ms));
const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
const parse = v => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } };
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const list = b => (Array.isArray(b) ? b : b?.results || []);
const specProblems = b => { if (!b) return "no body"; const v = validateOutbound("bkg", "post", "/v2/bookings", b); return v.ok ? "" : errorsText(v.errors, 6); };
const ALL_NO = { limitedQuantity: false, exceptedQuantity: false, salvagePackings: false, emptyUncleanedResidue: false, waste: false, hot: false,
  competentAuthorityApprovalRequired: false, reportableQuantity: false };

(async () => {
  let token;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const etd = day(12), eta = day(25);

    const customer = async body => {
      const c = (await request("POST", "/api/customers", body, token)).body;
      if (!c?.id) throw new Error(`scratch customer not created: ${JSON.stringify(c)}`);
      return c;
    };
    // A seafood exporter in Vigo with a DG desk (it also ships refrigerant gas cylinders), and its New Jersey importer.
    const shipper = await customer({ companyName: `Pescados Rias Baixas ${rand} SA`, address1: "Avenida de Beiramar 42", postalCode: "36202", city: "Vigo",
      countryIso2: "ES", phone: "+34 986 22 41 00", email: "export@pescadosrb.example",
      dgEmergencyContact: { contact: "Rias Baixas DG Desk", phone: "+34 986 22 41 99", provider: "CHEMTREC", referenceNumber: "CCN-881204" } });
    const consignee = await customer({ companyName: `Atlantic Seafood Imports ${rand} LLC`, address1: "500 Port Jersey Blvd", postalCode: "07305",
      city: "Jersey City", countryIso2: "US", phone: "+1 201 555 0177" });

    // A complete booking-ready shipment ESBCN → USNYC (Central contract, FOB) with the route given; containers added by the caller.
    const vessel = { carrierCode: "MAEU", vessel: "MAERSK KENSINGTON", vesselImo: "9333022", voyage: `${rand.slice(0, 3)}W` };
    const newShipment = async (route, commodityCode = "9999") => {
      const s = await request("POST", "/api/shipments", { contractId: (await ensureContract(token, { carrierCode: "MAEU", contractNumber: "MAEU-SC-2026-ES-0412", pol: "ESBCN", pod: "USNYC" })).id, pol: "ESBCN", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "Central",
        contractRef: "MAEU-SC-2026-ES-0412", etd, eta, incoterm: "FOB", freightTerms: "Collect", commodityCode,
        shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: consignee.id, principalName: consignee.companyName, emoOfficeId, imoOfficeId }, token);
      if (!s.body?.id) throw new Error(`scratch shipment not created: ${JSON.stringify(s.body)}`);
      const sea = { legType: "SEA", movementType: "SEA", pol: "ESBCN", pod: "USNYC", etd, eta, ...vessel };
      const legs = await request("PUT", `/api/shipments/${s.body.id}/legs`, { legs: route(sea) }, token);
      if (legs.status !== 200) throw new Error(`route refused: ${legs.status} ${JSON.stringify(legs.body).slice(0, 300)}`);
      return s.body.id;
    };
    let n = 0;
    const ctr = (shipmentId, body) => request("POST", "/api/containers", { shipmentId, containerNumber: `MNBU${String(Date.now()).slice(-6)}${n++ % 10}`,
      hsCode: "030471", cargoDescription: "Frozen hake fillets", grossWeightKg: 24500, numberOfPackages: 1400, packageCode: "CT", ...body }, token);
    const send = id => request("POST", `/api/shipments/${id}/edi-messages/booking-request`, {}, token);
    const messages = async id => list((await request("GET", `/api/shipments/${id}/edi-messages`, null, token)).body);
    const lastSent = async id => parse((await messages(id)).find(m => m.direction === "out" && /^booking_(request|update|amendment)$/.test(m.messageType))?.rawPayload);
    const booking = async id => (await request("GET", `/api/shipments/${id}/carrier-booking`, null, token)).body;
    const tickets = async id => list((await request("GET", `/api/tickets?shipmentId=${id}`, null, token)).body);
    const waitFor = async (fn, ms = 6000) => { const until = Date.now() + ms; let v; while (Date.now() < until) { v = await fn(); if (v) return v; await sleep(200); } return v; };

    // ─── B1 + B4: reefers by their ISO code, one line per set point ─────────────────────────────────────────────────
    console.log("\nB1/B4: 40' high-cube reefers send their set temperature, one equipment line per set point");
    const A = await newShipment(sea => [sea], "9999");
    await ctr(A, { size: "40", type: "RH", setTemperatureC: -18 });
    await ctr(A, { size: "40", type: "RH", setTemperatureC: -18 });
    await ctr(A, { size: "40", type: "RH", setTemperatureC: -25, cargoDescription: "Frozen tuna loins", hsCode: "030487" });
    await ctr(A, { size: "40", type: "HC", cargoDescription: "Canned sardines", hsCode: "160413", grossWeightKg: 21000 });
    const sentA = await send(A);
    assert("the booking request is sent (201)", sentA.status === 201, JSON.stringify(sentA.body).slice(0, 300));
    const a = await lastSent(A);
    assert("…valid DCSA Booking 2.0, with no field the spec doesn't define", specProblems(a) === "", specProblems(a));
    const lines = (a?.requestedEquipments || []).map(e => `${e.units}×${e.ISOEquipmentCode}@${e.activeReeferSettings?.temperatureSetpoint ?? "-"}`).sort().join(", ");
    assert("two 45R1 lines (2 at −18 °C, 1 at −25 °C) and a dry 45G1 line with no temperature", lines === "1×45G1@-, 1×45R1@-25, 2×45R1@-18", lines);
    assert("…each set point in Celsius", (a?.requestedEquipments || []).filter(e => e.activeReeferSettings).every(e => e.activeReeferSettings.temperatureUnit === "CEL"));
    // Send audit (2026-11-24): each line says what its own containers carry, not every container's goods and codes.
    const lineOf = (iso, t) => (a?.requestedEquipments || []).find(e => e.ISOEquipmentCode === iso && (e.activeReeferSettings?.temperatureSetpoint ?? null) === t);
    const dry = lineOf("45G1", null), hake = lineOf("45R1", -18), tuna = lineOf("45R1", -25);
    assert("each line names its own goods (FAK): canned sardines 160413 on the dry box, frozen hake 030471 and frozen tuna 030487 on the reefers",
      dry?.commodities?.[0]?.commodityType === "Canned sardines" && JSON.stringify(dry.commodities[0].HSCodes) === '["160413"]'
        && hake?.commodities?.[0]?.commodityType === "Frozen hake fillets" && JSON.stringify(hake.commodities[0].HSCodes) === '["030471"]'
        && tuna?.commodities?.[0]?.commodityType === "Frozen tuna loins" && JSON.stringify(tuna.commodities[0].HSCodes) === '["030487"]',
      JSON.stringify((a?.requestedEquipments || []).map(e => [e.ISOEquipmentCode, e.commodities])));
    const sumA = parse((await messages(A)).find(m => m.messageType === "booking_request")?.parsedPayload);
    assert("CargoDesk's own summary lists the reefers by ISO code and set point", JSON.stringify((sumA?.reeferCargo || []).map(r => `${r.count}×${r.type}@${r.setTemperatureC}`).sort())
      === JSON.stringify(["1×45R1@-25", "2×45R1@-18"]), JSON.stringify(sumA?.reeferCargo));

    const A2 = await newShipment(sea => [sea]);
    await ctr(A2, { size: "40", type: "RH" });
    const sentA2 = await send(A2);
    assert("a reefer with no set temperature still goes (201), with a warning naming the container",
      sentA2.status === 201 && (sentA2.body?.bookingWarnings || []).some(w => /reefer \(45R1\) with no set temperature/.test(w)), JSON.stringify(sentA2.body?.bookingWarnings));
    const a2 = await lastSent(A2);
    assert("…no temperature is made up for it", a2?.requestedEquipments?.[0]?.ISOEquipmentCode === "45R1" && !a2.requestedEquipments[0].activeReeferSettings,
      JSON.stringify(a2?.requestedEquipments));

    // ─── B2: the sea legs' ports ──────────────────────────────────────────────────────────────────────────────────────
    console.log("\nB2: a Pick-up leg before the sea leg: the carrier is booked ESBCN → USNYC");
    const B = await newShipment(sea => [
      { legType: "Pick-up", movementType: "Merchant's Haulage", movementBy: "Truck", pol: "ESHOS", polName: "L'Hospitalet de Llobregat", polLocType: "Door",
        pod: "ESBCN", podLocType: "Terminal", etd: day(9), eta: day(9) },
      sea,
      { legType: "Delivery", movementType: "Merchant's Haulage", movementBy: "Truck", pol: "USNYC", polLocType: "Terminal", pod: "USEWR", podName: "Newark", podLocType: "Door",
        etd: eta, eta: day(27) }]);
    await ctr(B, { size: "40", type: "RH", setTemperatureC: -18 });
    const shipB = (await request("GET", `/api/shipments/${B}`, null, token)).body;
    assert("(the shipment's own POL/POD are the route's ends: ESHOS → USEWR)", shipB?.pol === "ESHOS" && shipB?.pod === "USEWR", `${shipB?.pol} → ${shipB?.pod}`);
    const sentB = await send(B);
    assert("the booking request is sent (201)", sentB.status === 201, JSON.stringify(sentB.body).slice(0, 300));
    const b = await lastSent(B);
    const locB = code => b?.shipmentLocations?.find(l => l.locationTypeCode === code)?.location?.UNLocationCode;
    assert("the DCSA body's port of loading is ESBCN and port of discharge USNYC (the sea leg's)", locB("POL") === "ESBCN" && locB("POD") === "USNYC",
      JSON.stringify(b?.shipmentLocations));
    const sumB = parse((await messages(B)).find(m => m.messageType === "booking_request")?.parsedPayload);
    assert("…and so does CargoDesk's own summary (Requested vs Carrier reads it)", sumB?.pol === "ESBCN" && sumB?.pod === "USNYC", `${sumB?.pol} → ${sumB?.pod}`);
    const optsB = (await request("GET", `/api/shipments/${B}/booking-request-options`, null, token)).body;
    assert("the Transport document card's \"port of loading\" shortcut is ESBCN too", optsB?.portOfLoading === "ESBCN", optsB?.portOfLoading);

    // ─── B3: dangerous goods facts ──────────────────────────────────────────────────────────────────────────────────────
    console.log("\nB3: dangerous goods state DCSA's nine yes/no facts, and the rest of the IMDG facts");
    const C = await newShipment(sea => [sea], "9999");
    const gas = (await ctr(C, { size: "20", type: "DV", isDg: true, dgClass: "2.2", dgUnNumber: "3163", dgProperShippingName: "LIQUEFIED GAS, N.O.S.",
      cargoDescription: "Refrigerant gas R-404A in cylinders", hsCode: "290339", grossWeightKg: 8200, numberOfPackages: 120, packageCode: "CY" })).body;
    assert("a DG container is created with no facts stated (all unknown)", gas?.id && gas.dgDetails?.marinePollutant === null && gas.dgDetails?.packingGroup === null,
      JSON.stringify(gas?.dgDetails));
    const refusedC = await send(C);
    assert("the booking is refused (400) while the nine facts aren't stated, naming the container and every fact",
      refusedC.status === 400 && refusedC.body?.error?.includes(gas.containerNumber)
        && /a yes or no for marine pollutant, limited quantity, excepted quantity, salvage packaging, empty, uncleaned \(residue\), waste, hot \(carried at an elevated temperature\), competent authority approval required, reportable quantity/.test(refusedC.body.error),
      JSON.stringify(refusedC.body).slice(0, 400));
    let current = gas;
    const put = async body => {
      const r = await request("PUT", `/api/shipments/${C}/containers/${gas.id}`, { ...current, seals: undefined, ...body }, token);
      if (r.status === 200) current = r.body;
      return r;
    };
    const badPg = await put({ dgDetails: { packingGroup: "IV" } });
    assert("a packing group other than I, II or III is refused (400)", badPg.status === 400 && /packing group is I, II or III/.test(badPg.body?.error || ""), JSON.stringify(badPg.body));
    const badFact = await put({ dgDetails: { waste: "perhaps" } });
    assert("a fact that isn't yes or no is refused (400)", badFact.status === 400 && /yes or no for waste/.test(badFact.body?.error || ""), JSON.stringify(badFact.body));
    const saved = await put({ dgDetails: { marinePollutant: "no", ...ALL_NO, emsNumber: "f-c, s-v", technicalName: "" } });
    assert("the facts save (yes/no from a form, EmS tidied to F-C S-V)", saved.status === 200 && saved.body?.dgDetails?.marinePollutant === false
      && saved.body.dgDetails.reportableQuantity === false && saved.body.dgDetails.emsNumber === "F-C S-V", JSON.stringify(saved.body?.dgDetails));
    const keep = await put({ cargoDescription: "Refrigerant gas R-404A in steel cylinders", dgDetails: undefined });
    assert("a container save without dgDetails keeps them (the Cargo form saves whole rows)", keep.status === 200 && keep.body?.dgDetails?.emsNumber === "F-C S-V"
      && keep.body.dgDetails.marinePollutant === false, JSON.stringify(keep.body?.dgDetails));
    const histC = list((await request("GET", `/api/shipments/${C}/events?limit=100`, null, token)).body);
    assert("History records the change in words", histC.some(e => (e.field || e.fieldName) === "dg_details" && /EmS F-C S-V/.test(e.newValue || e.new_value || "")),
      JSON.stringify(histC.filter(e => /dg_details/.test(JSON.stringify(e))).slice(0, 2)));
    const sentC = await send(C);
    assert("now the booking is sent (201), with a warning: an N.O.S. entry with no technical name",
      sentC.status === 201 && (sentC.body?.bookingWarnings || []).some(w => w.includes(gas.containerNumber) && /technical name \(an N\.O\.S\. entry\)/.test(w)),
      JSON.stringify(sentC.body).slice(0, 400));
    const c = await lastSent(C);
    assert("…valid DCSA Booking 2.0", specProblems(c) === "", specProblems(c));
    const decl = (c?.requestedEquipments || []).flatMap(e => e.commodities || []).flatMap(x => x.outerPackaging?.dangerousGoods || [])[0];
    assert("the declaration carries the stated facts (no marine pollutant, EmS F-C S-V), every one of the nine as stated",
      decl?.UNNumber === "3163" && decl.imoClass === "2.2" && decl.isMarinePollutant === false && decl.EMSNumber === "F-C S-V"
        && ["isLimitedQuantity", "isExceptedQuantity", "isSalvagePackings", "isEmptyUncleanedResidue", "isWaste", "isHot", "isCompetentAuthorityApprovalRequired", "isReportableQuantity"].every(k => decl[k] === false)
        && !("packingGroup" in decl) && !decl.limits, JSON.stringify(decl));
    const notDg = await put({ isDg: false, dgClass: "", dgUnNumber: "", dgProperShippingName: "" });
    assert("a container that is no longer dangerous goods states no facts", notDg.status === 200 && notDg.body?.dgDetails?.emsNumber === "" && notDg.body.dgDetails.marinePollutant === null,
      JSON.stringify(notDg.body?.dgDetails));

    // ─── L1: the carrier rolls a confirmed booking ─────────────────────────────────────────────────────────────────────
    console.log("\nL1: the carrier rolls the confirmed booking to the next sailing");
    const conf = await carrierActs(request, token, A, "confirm");
    assert("the carrier confirms A as requested", conf.status === 200 && (await booking(A))?.status === "Confirmed", JSON.stringify(conf.body).slice(0, 200));
    const comparison = async id => (await request("GET", `/api/shipments/${id}/carrier-booking/comparison`, null, token)).body;
    const before = await waitFor(async () => { const x = await comparison(A); return x?.available ? x : null; });
    assert("(confirmed as asked: no changes)", before?.available && before.withChanges === false, JSON.stringify(before).slice(0, 200));
    const roll = await carrierActs(request, token, A, "rollOver");
    assert("the demo carrier rolls it, still CONFIRMED", roll.status === 200 && roll.body?.simulator?.bookingStatus === "CONFIRMED", JSON.stringify(roll.body).slice(0, 300));
    const rolled = await waitFor(async () => { const x = await comparison(A); return x?.withChanges ? x : null; });
    const kinds = r => (rolled?.rows || []).find(x => x.label === r)?.kind;
    assert("the booking is Confirmed with changes: the vessel and the departure", rolled?.status === "Confirmed" && kinds("Vessel") === "changed" && kinds("ETD") === "changed",
      JSON.stringify((rolled?.rows || []).filter(r => r.kind === "changed")));
    const listed = list((await request("GET", `/api/shipments?search=${A}`, null, token)).body).find(x => x.id === A);
    assert("the Shipments list's Booking column says Confirmed with changes", listed?.bookingState?.label === "Confirmed with changes", JSON.stringify(listed?.bookingState));
    const msgsA = await messages(A);
    const changedMsg = msgsA.find(m => m.status === "changed_by_carrier");
    const changedParsed = parse(changedMsg?.parsedPayload);
    assert("one carrier message records it, with what changed and the carrier's reason",
      msgsA.filter(m => m.status === "changed_by_carrier").length === 1 && (changedParsed?.changes || []).some(x => x.field === "vessel")
        && /Rolled to the next sailing: no space left on MAERSK KENSINGTON/.test((changedParsed?.feedbacks || [])[0]?.message || ""), JSON.stringify(changedParsed).slice(0, 400));
    assert("Requested vs Carrier shows the new vessel", (rolled?.rows || []).some(r => r.label === "Vessel" && r.kind === "changed" && r.b === "DEMO SUBSTITUTE"),
      JSON.stringify((rolled?.rows || []).filter(r => r.label === "Vessel")));
    const histA = list((await request("GET", `/api/shipments/${A}/events?limit=100`, null, token)).body);
    assert("History says the carrier changed the booking", histA.some(e => (e.eventType || e.event_type) === "CARRIER_BOOKING_CHANGED"), "");
    const taskA = await waitFor(async () => (await tickets(A)).find(t => t.sourceType === "carrier_booking_changed" && t.status === "Ready"));
    assert("a High task for the export side: what changed, and what to do", taskA?.priority === "High" && /changed confirmed booking/.test(taskA.title)
      && /Vessel \/ voyage MAERSK KENSINGTON/.test(taskA.description) && /accept/.test(taskA.description), JSON.stringify(taskA).slice(0, 400));
    const poll = await request("POST", `/api/shipments/${A}/carrier-booking/check-status`, {}, token);
    assert("Check status now asks the carrier again: nothing new, nothing recorded twice", poll.status === 200 && poll.body?.changed === false
      && (await messages(A)).filter(m => m.status === "changed_by_carrier").length === 1, JSON.stringify(poll.body).slice(0, 200));
    const acc = await request("POST", `/api/shipments/${A}/carrier-booking/accept-changes`, {}, token);
    assert("accepting the carrier's version puts it on the shipment", acc.status === 200 && (await request("GET", `/api/shipments/${A}`, null, token)).body?.vessel === "DEMO SUBSTITUTE",
      JSON.stringify(acc.body).slice(0, 200));
    const closed = (await tickets(A)).find(t => t.id === taskA?.id);
    assert("…and closes the task, saying who accepted", closed?.status === "Done" && /Closed automatically: .*accepted MAEU's version/.test(closed.description || ""), JSON.stringify(closed).slice(0, 300));
    await carrierActs(request, token, A, "rollOver");
    const again = await waitFor(async () => { const x = await comparison(A); return x?.withChanges && x.rows.some(r => r.label === "Vessel" && r.b === "DEMO RELIEF") ? x : null; });
    assert("a second roll counts again (another vessel, a week later) and raises a new task", !!again && !again.accepted
      && (await waitFor(async () => (await tickets(A)).filter(t => t.sourceType === "carrier_booking_changed").length === 2)), JSON.stringify(again?.accepted));

    // ─── L2: "update required", then "amendment required" ───────────────────────────────────────────────────────────────
    console.log("\nL2: the carrier asks for an update, then for an amendment");
    const ask = await carrierActs(request, token, A2, "requestUpdate");
    assert("the demo carrier asks A2 for an update with no message typed", ask.status === 200 && ask.body?.simulator?.bookingStatus === "PENDING_UPDATE", JSON.stringify(ask.body).slice(0, 200));
    const asked = await waitFor(async () => { const x = await booking(A2); return x?.carrierState?.bookingStatus === "PENDING_UPDATE" ? x : null; });
    const fb = asked?.carrierState?.feedbacks?.[0];
    assert("its desk says what's missing (the reefer's set point), kept on the booking for the Review banner",
      fb?.severity === "WARN" && /Please send an update: 1 × 45R1: no temperature set point/.test(fb.message || ""), JSON.stringify(asked?.carrierState));
    assert("the booking stays Pending; the carrier's decision is recorded (the no-answer clock stops)", asked?.status === "Pending" && !!asked.decidedAt, JSON.stringify({ s: asked?.status, d: asked?.decidedAt }));
    const taskU = await waitFor(async () => (await tickets(A2)).find(t => t.sourceType === "carrier_booking_update_required" && t.status === "Ready"));
    assert("a High task quotes what the carrier asked and where to send the update",
      taskU?.priority === "High" && /asks for an update/.test(taskU.title) && taskU.description.includes("no temperature set point") && /Send update to carrier/.test(taskU.description),
      JSON.stringify(taskU).slice(0, 400));
    const rh = list((await request("GET", `/api/containers?shipmentId=${A2}`, null, token)).body)[0];
    await request("PUT", `/api/shipments/${A2}/containers/${rh.id}`, { ...rh, seals: undefined, setTemperatureC: -20 }, token);
    const before2 = Date.now();
    const upd = await request("POST", `/api/shipments/${A2}/carrier-booking/send-update`, { note: "Set point added: −20 °C" }, token);
    assert("Send update goes (200), now with the set point", upd.status === 200 && (await lastSent(A2))?.requestedEquipments?.[0]?.activeReeferSettings?.temperatureSetpoint === -20,
      JSON.stringify(upd.body).slice(0, 200));
    const afterUpd = await booking(A2);
    assert("…the no-answer clock runs again from the update", !afterUpd.decidedAt && Date.parse(afterUpd.requestedAt) >= before2 - 2000,
      JSON.stringify({ decidedAt: afterUpd.decidedAt, requestedAt: afterUpd.requestedAt }));
    const doneU = (await tickets(A2)).find(t => t.id === taskU?.id);
    assert("…and the task is closed: the update was sent", doneU?.status === "Done" && /an update was sent to MAEU/.test(doneU.description || ""), JSON.stringify(doneU).slice(0, 300));
    await waitForCarrierReference(request, token, A2);
    const conf2 = await carrierActs(request, token, A2, "confirm");
    assert("the carrier confirms the updated request", conf2.status === 200 && (await waitFor(async () => (await booking(A2))?.status === "Confirmed")),
      JSON.stringify(conf2.body).slice(0, 200));

    const amend = await carrierActs(request, token, A2, "requestAmendment", "Please confirm the cargo weight per container");
    assert("the carrier asks for an amendment of the confirmed booking", amend.status === 200 && amend.body?.simulator?.bookingStatus === "PENDING_AMENDMENT", JSON.stringify(amend.body).slice(0, 200));
    const amended = await waitFor(async () => { const x = await booking(A2); return x?.carrierState?.bookingStatus === "PENDING_AMENDMENT" ? x : null; });
    assert("the booking stays Confirmed, with the carrier's typed reason kept", amended?.status === "Confirmed"
      && amended.carrierState?.feedbacks?.[0]?.message === "Please confirm the cargo weight per container", JSON.stringify(amended?.carrierState));
    const taskM = await waitFor(async () => (await tickets(A2)).find(t => t.sourceType === "carrier_booking_update_required" && t.status === "Ready"));
    assert("a task: the carrier asks to amend the booking", /asks to amend booking/.test(taskM?.title || "") && taskM.description.includes("Please confirm the cargo weight per container"),
      JSON.stringify(taskM).slice(0, 300));
    const amendSent = await request("POST", `/api/shipments/${A2}/carrier-booking/send-update`, {}, token);
    assert("Send update goes as an amendment (200) and closes the task", amendSent.status === 200
      && (await messages(A2)).some(m => m.messageType === "booking_amendment") && (await tickets(A2)).find(t => t.id === taskM?.id)?.status === "Done", JSON.stringify(amendSent.body).slice(0, 200));

    // ─── The send audit (2026-11-24): what the other messages carry ───────────────────────────────────────────────────────
    console.log("\nSend audit: the booking's B/L type agrees with the Master B/L release type");
    const D = await newShipment(sea => [sea]);
    await ctr(D, { size: "40", type: "RH", setTemperatureC: -18 });
    await request("PUT", `/api/shipments/${D}`, { masterBlReleaseType: "Original" }, token);
    await request("PUT", `/api/shipments/${D}/booking-request-options`, { transportDocumentType: "SWB" }, token);
    const conflict = await send(D);
    assert("a booking asking for a sea waybill while the Master B/L release type is Original is refused (400), naming both places",
      conflict.status === 400 && /asks for a sea waybill .*release type is Original \(Conditions\): make them agree/.test(conflict.body?.error || ""), JSON.stringify(conflict.body).slice(0, 300));
    await request("PUT", `/api/shipments/${D}/booking-request-options`, { transportDocumentType: "BOL" }, token);
    const agreed = await send(D);
    assert("…once they agree it goes, as a bill of lading", agreed.status === 201 && (await lastSent(D))?.transportDocumentTypeCode === "BOL", JSON.stringify(agreed.body).slice(0, 200));

    // ─── L5 + A10: withdraw an amendment, by the carrier's booking number ─────────────────────────────────────────────
    console.log("\nL5: withdraw an amendment the carrier hasn't answered (A10: addressed by the carrier's booking number)");
    const a2Before = await waitFor(async () => { const x = await booking(A2); return x?.carrierState?.amendedBookingStatus === "AMENDMENT_RECEIVED" ? x : null; });
    const withdraw = await request("POST", `/api/shipments/${A2}/carrier-booking/withdraw-amendment`, { reason: "Weight confirmed by phone" }, token);
    assert("Withdraw amendment goes (200): the demo carrier, which now answers 404 to a request reference here, took it",
      withdraw.status === 200 && withdraw.body?.sent?.messageType === "booking_amendment_cancellation", JSON.stringify(withdraw.body).slice(0, 300));
    const cancelledAmend = await waitFor(async () => { const x = await booking(A2); return x?.carrierState?.amendedBookingStatus === "AMENDMENT_CANCELLED" ? x : null; });
    assert("the carrier answers AMENDMENT_CANCELLED; the booking stays Confirmed as it was", cancelledAmend?.status === "Confirmed" && cancelledAmend.bookingRef === a2Before.bookingRef,
      JSON.stringify(cancelledAmend?.carrierState));
    const a2Msgs = await messages(A2);
    assert("the withdrawn amendment is marked withdrawn, the withdrawal itself sent as DCSA's AMENDMENT_CANCELLED",
      a2Msgs.some(m => m.messageType === "booking_amendment" && m.status === "withdrawn")
        && parse(a2Msgs.find(m => m.messageType === "booking_amendment_cancellation")?.rawPayload)?.amendedBookingStatus === "AMENDMENT_CANCELLED", "");
    const again2 = await request("POST", `/api/shipments/${A2}/carrier-booking/withdraw-amendment`, {}, token);
    assert("with nothing waiting at the carrier, a second withdrawal is refused (409)", again2.status === 409, JSON.stringify(again2.body));

    // ─── L3: changed since sent ──────────────────────────────────────────────────────────────────────────────────────────
    console.log("\nL3: the shipment changed after the request was sent");
    const same = (await request("GET", `/api/shipments/${A2}/carrier-booking/drift`, null, token)).body;
    assert("right after sending, nothing has changed", same?.checked === true && (same.areas || []).length === 0, JSON.stringify(same).slice(0, 300));
    const rh2 = list((await request("GET", `/api/containers?shipmentId=${A2}`, null, token)).body)[0];
    await request("PUT", `/api/shipments/${A2}/containers/${rh2.id}`, { ...rh2, seals: undefined, setTemperatureC: -22 }, token);
    const drift = (await request("GET", `/api/shipments/${A2}/carrier-booking/drift`, null, token)).body;
    const eq = (drift?.areas || []).find(x => x.area === "Equipment and cargo");
    assert("a new set point: Equipment and cargo changed, sent at −20 °C, now −22 °C", !!eq && /-20 °C/.test(eq.sent) && /-22 °C/.test(eq.now) && drift.areas.length === 1,
      JSON.stringify(drift).slice(0, 400));
    const listedA2 = list((await request("GET", `/api/shipments?search=${A2}`, null, token)).body).find(x => x.id === A2);
    assert("the Shipments list knows it (bookingChangedSinceSent)", JSON.stringify(listedA2?.bookingChangedSinceSent) === JSON.stringify(["Equipment and cargo"]),
      JSON.stringify(listedA2?.bookingChangedSinceSent));

    // ─── A10: a confirmed booking's cancellation request, by the carrier's booking number ───────────────────────────────
    const cxl = await request("PATCH", `/api/shipments/${A2}/carrier-booking/cancel`, { reason: "Consignee postponed the order" }, token);
    assert("A10: the cancellation request of a confirmed booking goes (the demo carrier takes it only under the booking number)",
      cxl.status === 200 && cxl.body?.lastResponseStatus === "cancellation_requested", JSON.stringify(cxl.body).slice(0, 300));

    // ─── A declined amendment ───────────────────────────────────────────────────────────────────────────────────────────
    console.log("\nA declined amendment is no longer what the carrier holds");
    const amendA = await request("POST", `/api/shipments/${A}/carrier-booking/send-update`, {}, token);
    await waitFor(async () => (await booking(A))?.carrierState?.amendedBookingStatus === "AMENDMENT_RECEIVED");
    const dec = await carrierActs(request, token, A, "declineAmendment", "No reefer plugs left on that sailing");
    const declined = await waitFor(async () => (await messages(A)).find(m => m.messageType === "booking_amendment" && m.status === "declined"));
    assert("the amendment is sent, the carrier declines it, and its message is marked declined", amendA.status === 200 && dec.status === 200 && !!declined,
      JSON.stringify({ a: amendA.status, d: dec.status }));

    // ─── P1, P2: the carrier's pick-up place ─────────────────────────────────────────────────────────────────────────────
    console.log("\nP1: the carrier's haulage from an inland terminal, and to an inland container yard, goes in the booking");
    const P = await newShipment(sea => [
      { legType: "Pick-up", movementType: "Carrier's Haulage", movementBy: "Truck", pol: "ESZAZ", polName: "Zaragoza Terminal Maritima (TMZ)", polLocType: "Terminal",
        pod: "ESBCN", podLocType: "Terminal", etd: day(9), eta: day(10) },
      sea,
      { legType: "Delivery", movementType: "Carrier's Haulage", movementBy: "Truck", pol: "USNYC", polLocType: "Terminal", pod: "USCHI", podName: "Chicago (Joliet CY)",
        podLocType: "Container Yard", etd: eta, eta: day(29) }]);
    await ctr(P, { size: "40", type: "RH", setTemperatureC: -18 });
    const sentP = await send(P);
    assert("the booking request is sent (201)", sentP.status === 201, JSON.stringify(sentP.body).slice(0, 300));
    const p = await lastSent(P);
    const locP = code => p?.shipmentLocations?.find(l => l.locationTypeCode === code)?.location;
    assert("…valid DCSA Booking 2.0", specProblems(p) === "", specProblems(p));
    assert("the place of receipt is the inland terminal (ESZAZ, its name), the port of loading ESBCN; receipt stays CY",
      locP("PRE")?.UNLocationCode === "ESZAZ" && locP("PRE")?.locationName === "Zaragoza Terminal Maritima (TMZ)" && locP("POL")?.UNLocationCode === "ESBCN"
        && p.receiptTypeAtOrigin === "CY", JSON.stringify(p?.shipmentLocations));
    assert("the place of delivery is the inland container yard (USCHI), after the port of discharge USNYC; delivery stays CY",
      locP("PDE")?.UNLocationCode === "USCHI" && locP("POD")?.UNLocationCode === "USNYC" && p.deliveryTypeAtDestination === "CY", JSON.stringify(p?.shipmentLocations));

    // P2 option A (the user, 2026-11-25): "Pick up at" on the leg names whose door it is; a door in another country than
    // the address sent is refused, another town only said.
    console.log("\nP2: a door pick-up in another country than the shipper's address is refused; \"Pick up at\" names the real door");
    const Q = await newShipment(sea => [
      { legType: "Pick-up", movementType: "Carrier's Haulage", movementBy: "Truck", pol: "PTLEI", polName: "Leixoes", polLocType: "Door", pod: "ESBCN",
        podLocType: "Terminal", etd: day(8), eta: day(10) }, sea]);
    await ctr(Q, { size: "40", type: "RH", setTemperatureC: -18 });
    const refusedQ = await send(Q);
    assert("refused (400): the pick-up is at PTLEI but the shipper's address is in ES; the answer points to \"Pick up at\"",
      refusedQ.status === 400 && /pick-up is at PTLEI.*address is in ES.*Pick up at/.test(refusedQ.body?.error || ""), JSON.stringify(refusedQ.body).slice(0, 400));
    // The cold store at Leixões the fish is collected from, saved as a customer (address in Matosinhos, the port's town).
    const coldStore = await customer({ companyName: `Frigorificos de Leixoes ${rand} Lda`, address1: "Avenida Antunes Guimaraes 1120", postalCode: "4450-617",
      city: "Matosinhos", countryIso2: "PT", phone: "+351 229 99 41 20", email: "expedicao@frigoleixoes.example" });
    const legsQ = list((await request("GET", `/api/shipments/${Q}/legs`, null, token)).body);
    const pkQ = legsQ.find(l => l.legType === "Pick-up");
    const atQ = await request("PUT", `/api/shipments/${Q}/legs`, { legs: legsQ.map(l => l.id === pkQ.id ? { ...l, polCustomerId: coldStore.id, polCustomerName: coldStore.companyName } : l) }, token);
    const savedPk = list(atQ.body).find(l => l.id === pkQ.id);
    assert("\"Pick up at\" is kept on the Pick-up leg (Carrier's Haulage from a Door)", atQ.status === 200 && savedPk?.polCustomerId === coldStore.id
      && savedPk.polCustomerName === coldStore.companyName, JSON.stringify(savedPk).slice(0, 300));
    const sentQ = await send(Q);
    const q = await lastSent(Q);
    const preQ = q?.shipmentLocations?.find(l => l.locationTypeCode === "PRE")?.location;
    assert("now sent (201), valid DCSA Booking 2.0", sentQ.status === 201 && specProblems(q) === "", `${sentQ.status} ${specProblems(q)} ${JSON.stringify(sentQ.body).slice(0, 300)}`);
    assert("the place of receipt is the cold store: its name, its Matosinhos address (PT) and PTLEI; receipt Store Door",
      preQ?.locationName === coldStore.companyName && preQ?.address?.city === "Matosinhos" && preQ.address.countryCode === "PT" && preQ.UNLocationCode === "PTLEI"
        && q.receiptTypeAtOrigin === "SD", JSON.stringify(preQ));
    assert("…and the containers are positioned there", (q?.requestedEquipments || []).every(e => e.containerPositionings?.[0]?.location?.locationName === coldStore.companyName),
      JSON.stringify(q?.requestedEquipments?.[0]?.containerPositionings));
    assert("the shipper party keeps the shipper's own address (Vigo, ES) and contact, not the cold store's",
      q?.documentParties?.shipper?.address?.city === "Vigo" && !JSON.stringify(q?.documentParties?.shipper || {}).includes("Matosinhos")
        && !JSON.stringify(q?.documentParties?.shipper || {}).includes("frigoleixoes"), JSON.stringify(q?.documentParties?.shipper).slice(0, 300));
    const doorsQ = (await request("GET", `/api/shipments/${Q}/booking-doors`, null, token)).body;
    assert("the printed request's door view names the cold store as someone else's door", doorsQ?.origin?.atParty === false && doorsQ.origin.customerName === coldStore.companyName,
      JSON.stringify(doorsQ?.origin).slice(0, 300));
    // Leaving the door clears it: "Pick up at" is only for a carrier's door pick-up.
    const toTerminal = await request("PUT", `/api/shipments/${Q}/legs/${pkQ.id}`, { ...savedPk, polLocType: "Terminal" }, token);
    assert("a Pick-up leg moved to a Terminal drops \"Pick up at\"", toTerminal.status === 200 && toTerminal.body?.polCustomerId === "",
      JSON.stringify(toTerminal.body).slice(0, 300));

    // ─── L4: the carrier confirms fewer containers than asked ─────────────────────────────────────────────────────────────
    console.log("\nL4: the carrier confirms one container fewer: Confirmed, said, and space counts what was confirmed");
    const L = await newShipment(sea => [sea], "9999");
    await ctr(L, { size: "40", type: "HC", cargoDescription: "Canned sardines", hsCode: "160413", grossWeightKg: 21000 });
    await ctr(L, { size: "40", type: "HC", cargoDescription: "Canned mussels", hsCode: "160553", grossWeightKg: 20500 });
    const sentL = await send(L);
    const partAct = await carrierActs(request, token, L, "confirmPartially");
    const bkL = await waitFor(async () => { const b = await booking(L); return b?.status === "Confirmed" ? b : null; });
    assert("sent, and the carrier confirms in part (the booking is Confirmed)", sentL.status === 201 && partAct.status === 200 && bkL?.status === "Confirmed",
      JSON.stringify({ sent: sentL.status, act: partAct.status, actBody: partAct.body?.error, status: bkL?.status }));
    assert("…the booking says what's missing: 45G1, 2 asked, 1 confirmed (2 TEU of 4)",
      bkL?.partial?.lines?.length === 1 && bkL.partial.lines[0].code === "45G1" && bkL.partial.lines[0].asked === 2 && bkL.partial.lines[0].confirmed === 1
        && bkL.partial.confirmedTeu === 2, JSON.stringify(bkL?.partial));
    const shipL = (await request("GET", `/api/shipments/${L}`, null, token)).body;
    assert("…and the shipment carries the confirmed TEU (2) beside its containers' (4), which is what space counts",
      shipL?.bookingConfirmedTeu === 2 && shipL.teu === 4, JSON.stringify({ confirmedTeu: shipL?.bookingConfirmedTeu, teu: shipL?.teu }));
    // Q's request (one reefer) is still RECEIVED at the carrier: nothing to leave out.
    const refQ = (await booking(Q))?.carrierBookingRequestReference;
    const atSim = list((await request("GET", `/api/test-tools/dcsa-sim/bookings`, null, token)).body).find(b => b.carrierBookingRequestReference === refQ);
    assert("the demo carrier offers \"Confirm in part\" only for a request of two containers or more (not for Q's one reefer)",
      !!atSim && atSim.actions?.includes("confirm") && !atSim.actions.includes("confirmPartially"), JSON.stringify({ refQ, actions: atSim?.actions }));

    console.log("\nSend audit: the VGM names the first sea-going vessel and the sea ports, and the NVOCC as responsible party");
    const nvocc = await customer({ companyName: `Transatlantica Lines ${rand} SL`, address1: "Calle Muelle de Ribera 7", postalCode: "08039", city: "Barcelona",
      countryIso2: "ES", phone: "+34 932 98 10 00", email: "ops@transatlantica.example", isNvocc: true, fmcNumber: `0${String(Date.now()).slice(-5)}N` });
    const E = await newShipment(() => [
      { legType: "Pick-up", movementType: "Merchant's Haulage", movementBy: "Truck", pol: "ESHOS", polName: "L'Hospitalet de Llobregat", polLocType: "Door",
        pod: "ESBCN", podLocType: "Terminal", etd: day(9), eta: day(9) },
      { legType: "SEA", movementType: "SEA", pol: "ESBCN", pod: "ESALG", etd, eta: day(14), carrierCode: "MAEU", vessel: "SEAGO ISTANBUL", vesselImo: "9313943", voyage: "512S" },
      { legType: "SEA", movementType: "SEA", pol: "ESALG", pod: "USNYC", etd: day(15), eta: day(27), ...vessel }]);
    const party = await request("POST", `/api/shipments/${E}/parties`, { role: "NVOCC", customerId: nvocc.id, customerName: nvocc.companyName }, token);
    const shipE = (await request("GET", `/api/shipments/${E}`, null, token)).body;
    assert("(the shipment: ESHOS → USNYC on its main vessel MAERSK KENSINGTON; its sea ports ESBCN → USNYC, given beside them)",
      party.status === 201 && shipE?.pol === "ESHOS" && shipE.vessel === "MAERSK KENSINGTON" && shipE.seaPol === "ESBCN" && shipE.seaPod === "USNYC",
      JSON.stringify({ party: party.status, pol: shipE?.pol, vessel: shipE?.vessel, seaPol: shipE?.seaPol, seaPod: shipE?.seaPod }));
    const box = (await ctr(E, { size: "40", type: "HC", cargoDescription: "Canned sardines", hsCode: "160413", grossWeightKg: 21000 })).body;
    const vgmPut = await request("PUT", `/api/shipments/${E}/containers/${box.id}`, { ...box, seals: undefined, vgmStatus: "Submitted", vgmMethod: "Method 2", vgmWeightKg: 24900 }, token);
    assert("the VGM is sent (the container saves)", vgmPut.status === 200, JSON.stringify(vgmPut.body).slice(0, 300));
    const atCarrier = list((await request("GET", `/api/test-tools/dcsa-sim/vgm-declarations?equipmentReference=${box.containerNumber}`, null, token)).body)[0]?.declaration;
    const vv = atCarrier?.vesselVoyageDetails || {};
    assert("the carrier's VGM: the first sea-going vessel SEAGO ISTANBUL 512S, loaded at ESBCN and discharged at USNYC",
      vv.vesselName === "SEAGO ISTANBUL" && vv.exportVoyageNumberOrReference?.carrierVoyageNumber === "512S"
        && vv.portOfLoading?.UNLocationCode === "ESBCN" && vv.portOfDischarge?.UNLocationCode === "USNYC", JSON.stringify(vv));
    assert("…responsible: the NVOCC, the shipper on the carrier's B/L", atCarrier?.responsibleParty?.partyName === nvocc.companyName, JSON.stringify(atCarrier?.responsibleParty));
    const vgmDecl = list((await request("GET", `/api/shipments/${E}/vgm-declarations`, null, token)).body)[0];
    assert("VG01 prints the vessel and port it was declared for", vgmDecl?.vessel === "SEAGO ISTANBUL" && vgmDecl.voyage === "512S" && vgmDecl.portOfLoading === "ESBCN",
      JSON.stringify(vgmDecl).slice(0, 300));

    console.log("\nSend audit: Shipping Instructions with a dangerous goods container go, for the document the booking asked for");
    const h = await readyHouseBlShipment(request, token, { tag: "SA" });
    const hid = h.shipment.id;
    const ctrRow = list((await request("GET", `/api/containers?shipmentId=${hid}`, null, token)).body)[0];
    // Paint related material, fully declared (UN 1263, PG III, flash point 38 °C): DCSA SI 3.0.3 has no dangerous goods on
    // the shipper's side (the carrier has them from the booking), so the instructions carry none.
    await request("PUT", `/api/shipments/${hid}/containers/${ctrRow.id}`, { ...ctrRow, seals: undefined, isDg: true, dgClass: "3", dgUnNumber: "1263",
      dgProperShippingName: "PAINT RELATED MATERIAL", cargoDescription: "Wood stain, solvent based", hsCode: "320890",
      dgDetails: { packingGroup: "III", flashPointC: 38, emsNumber: "F-E S-E", marinePollutant: false, ...ALL_NO } }, token);
    await request("PUT", `/api/shipments/${hid}/shipping-instructions`, { siCutoff: `${day(2)}T12:00`, specialInstructions: "Shipper's load, stow and count" }, token);
    await request("PUT", `/api/shipments/${hid}/booking-request-options`, { transportDocumentType: "SWB" }, token);
    const siSent = await request("POST", `/api/shipments/${hid}/shipping-instructions/submit`, {}, token);
    const siBody = parse((await messages(hid)).find(m => m.messageType === "shipping_instructions_submission")?.rawPayload);
    assert("they go (201): a complete DG container no longer stops them (they added dangerous goods where SI 3.0 defines none)",
      siSent.status === 201 && !!siBody && !JSON.stringify(siBody).includes("dangerousGoods"), JSON.stringify({ status: siSent.status, error: siSent.body?.error }).slice(0, 400));
    assert("…for the sea waybill the booking asked for (the Master B/L release type isn't set): not a bill of lading by default",
      siBody?.transportDocumentTypeCode === "SWB", siBody?.transportDocumentTypeCode);
  } catch (e) {
    console.error("  ✗ the run stopped:", e.message);
    failed++;
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
