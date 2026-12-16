/**
 * The pre-release audit before v0.91.23 (2026-12-16), one check per fix:
 *   A1 A shipment's own TEU isn't counted against it. Where to book judges a saved shipment's options with what of it each
 *      configuration already holds added back (its own configuration was "full" for itself); the space check at Send and the
 *      booking's overage check read everyone else's figures, then add the shipment (they took its whole TEU off the figures,
 *      which no longer hold it once the carrier rejected the booking: a rejected booking sent again looked as if it had room).
 *   A2 Changing a configuration's overbooking re-checks its shipments' space badges (only the TEU, weeks and basis did).
 *   A3 Copy shipment doesn't copy how the first one was booked: a copy is never "unsteered" with its reason code.
 *   A4 Booking as instructed after an escalation ends a booking made without the steering (it stayed "unsteered").
 *
 * Usage:   node tests/release-audit-0923.test.js
 * Prerequisites: Express server on :3001 with the demo carrier (DCSA simulator); the admin claudeagent@localhost /
 * TestFixture!2026Zq; NLRTM and USNYC in port_locations with their trade lanes (EU-N → NAM).
 *
 * One customer's own steering line EU-N → NAM: #1 CMDU with a space configuration of 4 TEU (+2 TEU of overbooking), #2 MSCU
 * (order only). Shipments are complete Central bookings of 2 × 40' HC (4 TEU) unless a case says otherwise.
 */

import { ensureOffices } from "./helpers/offices.mjs";
import { bookThroughCarrier } from "./helpers/dcsa-sim.mjs";

const BASE = "http://localhost:3001";
let passed = 0, failed = 0;
function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}
async function request(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    ...(body !== undefined && body !== null && { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let parsed; try { parsed = JSON.parse(text); } catch { parsed = text; }
  return { status: res.status, body: parsed };
}
const stamp = String(Date.now()).slice(-6);
const inDays = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

(async () => {
  try {
    const token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const customer = (await request("POST", "/api/customers", { companyName: `Audit Steering ${stamp} BV`, city: "Rotterdam", countryIso2: "NL" }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Audit Hudson ${stamp} Inc`, city: "Jersey City", countryIso2: "US" }, token)).body;
    const contract = async carrierCode => {
      const r = await request("POST", "/api/contracts", { contractNumber: `AUD23-${carrierCode}-${stamp}`, carrierCode, status: "Active", validFrom: inDays(-30), validTo: inDays(365),
        legs: [{ pol: "NLRTM", pod: "USNYC", transitDays: 11 }],
        rates: [{ serviceCode: "OF", amount: carrierCode === "CMDU" ? 1180 : 1210, currency: "USD", unit: "per_container", containerType: "40HC" }] }, token);
      if (r.status !== 201) throw new Error(`contract ${carrierCode}: ${JSON.stringify(r.body)}`);
      return r.body;
    };
    const cmdu = await contract("CMDU"), mscu = await contract("MSCU");
    const spaceBody = over => ({ contractId: cmdu.id, routingIds: [cmdu.routings[0].id], customerId: customer.id, customerName: customer.companyName,
      allocatedTEU: 4, overbookMode: "teu", overbookValue: 2, effectiveDate: inDays(-7), endDate: inDays(120), commodityCode: "9999", ...over });
    const space = (await request("POST", "/api/allocations", spaceBody(), token)).body;
    const line = (await request("POST", "/api/lane-steerings", { originLane: "EU-N", destLane: "NAM", customerId: customer.id, customerName: customer.companyName,
      validFrom: inDays(-7), validTo: inDays(120), note: `Release audit 0.91.23 ${stamp}`,
      options: [{ carrierCode: "CMDU", contractId: cmdu.id }, { carrierCode: "MSCU", contractId: mscu.id }] }, token)).body;
    if (!space?.id || !line?.id) throw new Error(`setup: ${JSON.stringify({ space, line }).slice(0, 300)}`);

    let seq = 0;
    const newShipment = async (types = ["HC", "HC"]) => {
      const s = (await request("POST", "/api/shipments", { pol: "NLRTM", pod: "USNYC", carrierCode: "CMDU", status: "Active", contractType: "Pending",
        etd: inDays(20), eta: inDays(31), cargoReadyDate: inDays(14), incoterm: "FOB", commodityCode: "9999",
        shipperId: customer.id, shipperName: customer.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: customer.id, principalName: customer.companyName, emoOfficeId, imoOfficeId }, token)).body;
      if (!s?.id) throw new Error(`shipment: ${JSON.stringify(s)}`);
      await request("POST", `/api/shipments/${s.id}/legs`, { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC", etd: inDays(20), eta: inDays(31),
        carrierCode: "CMDU", vessel: "CMA CGM AUDIT", vesselImo: "9999995", voyage: "0AU1W" }, token);
      for (const t of types) await request("POST", "/api/containers", { shipmentId: s.id, containerNumber: `AUDU${stamp.slice(-4)}${String(++seq).padStart(3, "0")}`,
        size: "40", type: t, hsCode: "940360", cargoDescription: "Furniture, flat-packed", grossWeightKg: 9000, volumeCbm: 60, numberOfPackages: 100, packageCode: "CT" }, token);
      return s.id;
    };
    const onCmdu = extra => ({ contractType: "Central", contractId: cmdu.id, contractRef: cmdu.contractNumber, carrierCode: "CMDU", allocationId: space.id, bookedFrom: "where-to-book", ...extra });
    const book = (id, body) => request("PUT", `/api/shipments/${id}`, body, token);
    const shipment = async id => (await request("GET", `/api/shipments/${id}`, null, token)).body;
    const where = async id => (await request("GET", `/api/where-to-book?shipmentId=${id}`, null, token)).body;

    console.log("\nA1  A shipment's own TEU isn't counted against it");
    const X = await newShipment();
    const rx = await book(X, onCmdu());
    assert("X (4 TEU) booked on #1: it fills the 4 TEU", rx.status === 200, JSON.stringify(rx.body?.error || ""));
    const wx = await where(X), ox = wx?.options?.find(o => o.rank === 1);
    assert("Where to book for X: #1 is available to X itself (its own 4 TEU are added back), and the pick",
      ox?.status === "available" && wx?.pick?.rank === 1, JSON.stringify({ status: ox?.status, pick: wx?.pick?.rank }));
    assert("…#1's configuration says it holds 4 TEU of X, pending", ox?.space?.[0]?.ownPendingTEU === 4 && ox?.space?.[0]?.ownConfirmedTEU === 0, JSON.stringify(ox?.space?.[0]));
    const rej = await bookThroughCarrier(request, token, X, "reject", "No space on 0AU1W");
    assert("the carrier rejects X's booking", rej.booking?.status === "Rejected", JSON.stringify(rej.booking?.status || rej.act?.body));
    const Y = await newShipment();
    const ry = await book(Y, onCmdu());
    assert("Y (4 TEU) takes the space X's rejection gave back: booked, no warning", ry.status === 200, JSON.stringify(ry.body));
    const chk = (await request("GET", `/api/shipments/${X}/space-check`, null, token)).body;
    assert("space check for X before it is sent again: over by 2 (Y's 4 TEU, then X's 4 on top of 4 + 2)",
      chk?.over === true && chk?.overBy === 2 && chk?.pendingTEU === 4 && chk?.shipmentTEU === 4, JSON.stringify(chk));
    const again = await book(X, onCmdu());
    assert("booking X on #1 again: the overage warning (409 OVERAGE, over by 2)", again.status === 409 && again.body?.code === "OVERAGE" && again.body?.overBy === 2,
      JSON.stringify(again.body));

    console.log("\nA2  Changing the overbooking re-checks the badges");
    const Z = await newShipment(["HC"]);
    const rz = await book(Z, onCmdu());
    assert("Z (2 TEU) booked into the overbooking: badge In overbooking", rz.status === 200 && (await shipment(Z)).spaceBadge === "overbooking",
      JSON.stringify({ st: rz.status, e: rz.body?.error, badge: (await shipment(Z)).spaceBadge }));
    const off = await request("PUT", `/api/allocations/${space.id}`, spaceBody({ overbookMode: "", overbookValue: 0 }), token);
    assert("the configuration's overbooking switched off", off.status === 200 && !off.body?.overbookMode, JSON.stringify(off.body?.error || off.body?.overbookMode));
    assert("…Z's badge follows: Space exceeded", (await shipment(Z)).spaceBadge === "exceeded", (await shipment(Z)).spaceBadge);

    console.log("\nA3  A copy isn't booked without the steering");
    const U = await newShipment();
    const ru = await book(U, onCmdu({ bookedFrom: "search", steeringReasonCode: "PRICE", allocationId: "" }));
    const u = await shipment(U);
    assert("U booked from the contract search: unsteered, reason PRICE", ru.status === 200 && u.steeringMode === "unsteered" && u.steeringReasonCode === "PRICE",
      JSON.stringify({ st: ru.status, m: u.steeringMode, c: u.steeringReasonCode, e: ru.body?.error }));
    const copy = await request("POST", `/api/shipments/${U}/copy`, { copies: 1 }, token);
    const c = copy.body?.ids?.[0] ? await shipment(copy.body.ids[0]) : null;
    assert("its copy: no steering mode, no reason code, not judged unsteered", copy.status === 201 && c && !c.steeringMode && !c.steeringReasonCode && c.steeringVerdict !== "unsteered",
      JSON.stringify({ st: copy.status, m: c?.steeringMode, code: c?.steeringReasonCode, v: c?.steeringVerdict, e: copy.body?.error }));

    console.log("\nA4  Booking as instructed ends a booking made without the steering");
    const rejU = await bookThroughCarrier(request, token, U, "reject", "No space for this account");
    assert("the carrier rejects U", rejU.booking?.status === "Rejected", JSON.stringify(rejU.booking?.status || rejU.act?.body));
    const esc = (await request("POST", `/api/shipments/${U}/escalations`, { toRole: "occ_ay", reasonCode: "no_space", note: "Release audit" }, token)).body?.escalation;
    const instruction = { carrierCode: "MSCU", contractId: mscu.id, contractNumber: mscu.contractNumber, source: "steering", rank: 2,
      sailing: { vesselName: "MSC AUDIT", voyageNumber: "AU202W", etd: inDays(27), eta: inDays(38), service: "AUDIT SERVICE", transitDays: 11 } };
    const ins = esc?.id ? await request("POST", `/api/escalations/${esc.id}/actions`, { action: "instruct", instruction, message: "MSCU has room" }, token) : null;
    const booked = esc?.id ? await request("POST", `/api/escalations/${esc.id}/book`, {}, token) : null;
    const ub = await shipment(U);
    assert("escalated, instructed (MSCU), booked as instructed", ins?.status === 200 && booked?.status === 200 && ub.carrierCode === "MSCU",
      JSON.stringify({ esc: !!esc, ins: ins?.status, insE: ins?.body?.error, book: booked?.status, bookE: booked?.body?.error, carrier: ub.carrierCode }));
    assert("…U is no longer unsteered: no mode, no reason code, verdict rebooked", !ub.steeringMode && !ub.steeringReasonCode && ub.steeringVerdict === "rebooked",
      JSON.stringify({ m: ub.steeringMode, c: ub.steeringReasonCode, v: ub.steeringVerdict }));
  } catch (e) {
    console.error("Fatal:", e.stack || e.message);
    failed++;
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
