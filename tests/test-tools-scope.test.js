/**
 * Test Tools lists show only the rows of shipments the user can see (audit R6, TKT-58E1KT, 2026-12-06,
 * lib/test-tools-scope.js). An admin (and an operator) sees every shipment, so they see every row; an office-scoped
 * OCC/BK user sees the demo carrier's bookings and events of their own office's shipments only.
 *
 * Usage:
 *   node tests/test-tools-scope.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001, not in production (the built-in DCSA carrier plays CMDU)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - NLRTM, USNYC in port_locations (the reference data)
 */

import { ensureOffices, retireOffice } from "./helpers/offices.mjs";
import { waitForCarrierReference, addContainer, carrierActs } from "./helpers/dcsa-sim.mjs";

const BASE = "http://localhost:3001";
let passed = 0, failed = 0;

async function request(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    ...(body !== undefined && body !== null && { body: JSON.stringify(body) }),
  });
  let parsed = null;
  try { parsed = await res.json(); } catch { /* empty */ }
  return { status: res.status, body: parsed };
}
function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}
const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
const list = b => (Array.isArray(b) ? b : (b?.results ?? []));
const inDays = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

(async () => {
  const cleanup = { shipments: [], customers: [], users: [], offices: [] };
  let token;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const other = await request("POST", "/api/offices", { unlocode: `ZZT${rand.slice(0, 2)}`, countryCode: "ZZ", department: "SE", name: `Test Tools Scope ${rand}` }, token);
    if (other.status !== 201) throw new Error(`office not created: ${other.status} ${JSON.stringify(other.body)}`);
    cleanup.offices.push(other.body.id);
    const shipper = (await request("POST", "/api/customers", { companyName: `Scope Shipper ${rand} BV` }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Scope Consignee ${rand} Inc` }, token)).body;
    cleanup.customers.push(shipper.id, consignee.id);

    // A booking with the demo carrier, on a shipment of the usual export and import offices.
    const s = (await request("POST", "/api/shipments", {
      pol: "NLRTM", pod: "USNYC", carrierCode: "CMDU", status: "Active", contractType: "SPOT", contractRef: `SPOT-SCOPE-${rand}`,
      etd: inDays(9), eta: inDays(19), cargoReadyDate: inDays(5), incoterm: "FOB", commodityCode: "9999",
      shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
      principalId: shipper.id, principalName: shipper.companyName, emoOfficeId, imoOfficeId,
    }, token)).body;
    cleanup.shipments.push(s.id);
    await addContainer(request, token, s.id);
    await request("POST", `/api/shipments/${s.id}/legs`, { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC",
      etd: inDays(9), eta: inDays(19), carrierCode: "CMDU", vessel: "CMA CGM SCOPE", vesselImo: "9999995", voyage: "0SC1W" }, token);
    await request("POST", `/api/shipments/${s.id}/edi-messages/booking-request`, {}, token);
    const booking = await waitForCarrierReference(request, token, s.id);
    assert("the demo carrier has the booking", !!booking?.carrierBookingRequestReference, JSON.stringify(booking).slice(0, 200));

    const makeUser = async (key, officeId) => {
      const email = `scope-${key}-${rand.toLowerCase()}@example.com`;
      await request("POST", "/api/users", { email, name: `Scope ${key} ${rand}`, roles: ["occ_bk"], password: "ScopeFixture!2026Zq" }, token);
      cleanup.users.push(email);
      const id = list((await request("GET", "/api/users", null, token)).body).find(u => u.email === email)?.id;
      await request("POST", `/api/users/${id}/offices`, { officeId }, token);
      return (await request("POST", "/api/auth/login", { email, password: "ScopeFixture!2026Zq" })).body.token;
    };
    const elsewhere = await makeUser("elsewhere", other.body.id);
    const home = await makeUser("home", emoOfficeId);
    const has = async (path, t) => list((await request("GET", path, null, t)).body);

    console.log("Demo carrier bookings");
    const forAdmin = await has("/api/test-tools/dcsa-sim/bookings", token);
    assert("an admin sees the booking", forAdmin.some(b => b.shipmentId === s.id));
    const forElsewhere = await request("GET", "/api/test-tools/dcsa-sim/bookings", null, elsewhere);
    assert("OCC/BK of another office: the list answers, without this shipment's booking",
      forElsewhere.status === 200 && !list(forElsewhere.body).some(b => b.shipmentId === s.id), `${forElsewhere.status}`);
    assert("OCC/BK of the shipment's export office sees it", (await has("/api/test-tools/dcsa-sim/bookings", home)).some(b => b.shipmentId === s.id));

    console.log("\nDemo carrier events");
    await carrierActs(request, token, s.id, "confirm");
    const confirmed = (await request("GET", `/api/shipments/${s.id}/carrier-booking`, null, token)).body;
    const reported = await request("POST", "/api/test-tools/dcsa-sim/events", { shipmentId: s.id, kind: "gateIn" }, token);
    assert("the carrier confirms, then reports a gate-in", confirmed?.bookingRef && reported.status === 200, `${reported.status} ${JSON.stringify(reported.body).slice(0, 200)}`);
    const ref = confirmed?.bookingRef;
    const mine = e => JSON.stringify(e).includes(ref) || JSON.stringify(e).includes(s.id);
    assert("an admin sees its events", (await has("/api/test-tools/dcsa-sim/events", token)).some(mine));
    assert("OCC/BK of another office doesn't", !(await has("/api/test-tools/dcsa-sim/events", elsewhere)).some(mine));
    assert("OCC/BK of the shipment's office does", (await has("/api/test-tools/dcsa-sim/events", home)).some(mine));
  } catch (e) {
    console.error("Unexpected error:", e);
    failed++;
  } finally {
    for (const id of cleanup.shipments) await request("DELETE", `/api/shipments/${id}`, null, token).catch(() => {});
    for (const id of cleanup.customers) await request("DELETE", `/api/customers/${id}`, null, token).catch(() => {});
    const users = list((await request("GET", "/api/users", null, token).catch(() => ({ body: [] }))).body);
    for (const email of cleanup.users) { const u = users.find(x => x.email === email); if (u) await request("DELETE", `/api/users/${u.id}`, null, token).catch(() => {}); }
    for (const id of cleanup.offices) await retireOffice(token, id).catch(() => {});
  }
  console.log(`\n${"─".repeat(50)}\nResults: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
