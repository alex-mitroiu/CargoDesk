/**
 * Re-check on open (validation phase 4, epic TKT-H2C02L; lib/validation/check.js, GET /api/shipments/:id/check).
 *
 * Usage:
 *   node tests/validation-check.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *
 * Today's rules over a SAVED shipment: its own (lib/validation/shipment.js), its route's (lib/route-rules.js) and its current
 * sailing's dates (lib/validation/schedule.js), each problem with the field and the page that fixes it. The broken shipment
 * comes from the QA import (a faithful copy, exempt from the rules on purpose), as an older shipment would be.
 */

import { ensureOffices } from "./helpers/offices.mjs";

const BASE = "http://localhost:3001";
let passed = 0, failed = 0;

async function request(method, path, body, token) {
  const res = await fetch(`${BASE}${path}`, {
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
const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
const inDays = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const has = (check, field, rule, page) => (check?.problems || []).some(p => p.field === field && (!rule || p.rule === rule) && (!page || p.page === page));

(async () => {
  let token;
  const shipments = [];
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const customer = async (companyName, address1, postalCode, city, countryIso2) =>
      (await request("POST", "/api/customers", { companyName, address1, postalCode, city, countryIso2 }, token)).body;
    const shipper = await customer(`Zuidas Lighting ${rand} BV`, "Gustav Mahlerlaan 300", "1082 ME", "Amsterdam", "NL");
    const consignee = await customer(`Harbor Point Retail ${rand} Inc`, "500 Harbor Blvd", "07086", "Weehawken", "US");

    // A complete FCL export, Rotterdam to New York on MAERSK KENSINGTON, with its sailing saved.
    const created = await request("POST", "/api/shipments", { pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "SPOT",
      contractRef: `SPOT-CHK-${rand}`, etd: inDays(20), eta: inDays(34), cargoReadyDate: inDays(15), incoterm: "FOB", commodityCode: "9999",
      shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
      principalId: consignee.id, principalName: consignee.companyName, emoOfficeId, imoOfficeId }, token);
    if (created.status !== 201) throw new Error(`scratch shipment not created: ${JSON.stringify(created.body).slice(0, 300)}`);
    const A = created.body.id;
    shipments.push(A);
    const leg = await request("POST", `/api/shipments/${A}/legs`, { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC", etd: inDays(20), eta: inDays(34),
      carrierCode: "MAEU", vessel: "MAERSK KENSINGTON", voyage: `${rand.slice(0, 3)}W` }, token);
    const sailing = await request("POST", `/api/shipments/${A}/schedules`, { carrier: "MAEU", vesselName: "MAERSK KENSINGTON", voyageNumber: `${rand.slice(0, 3)}W`,
      pol: "NLRTM", pod: "USNYC", etd: inDays(20), eta: inDays(34), transitDays: 14 }, token);
    if (leg.status !== 201 || sailing.status >= 300) throw new Error(`leg/sailing not saved: ${JSON.stringify([leg.body, sailing.body]).slice(0, 300)}`);

    console.log("A complete shipment passes every check");
    const okCheck = await request("GET", `/api/shipments/${A}/check`, null, token);
    assert("GET …/check: 200, no problems, not locked", okCheck.status === 200 && okCheck.body?.problems?.length === 0 && okCheck.body.locked === false,
      JSON.stringify(okCheck.body).slice(0, 300));

    console.log("\nAn older shipment that no longer passes (a QA import copy, broken on purpose)");
    const file = (await request("POST", `/api/shipments/${A}/qa-export`, { whatWentWrong: "Validation test: re-check on open.", steps: "1. Open it" }, token)).body;
    file.shipment.incoterm = "";
    file.shipment.shipper_id = ""; file.shipment.shipper_name = "";
    const legs = file.sections.shipment_legs.sort((x, y) => x.leg_order - y.leg_order);
    legs.push({ ...legs[0], id: `${legs[0].id}X`, leg_order: 1, pol: "SGSIN", pod: "USLAX", etd: inDays(36), eta: inDays(50) }); // a gap: USNYC ≠ SGSIN
    const sched = file.sections.shipment_schedules[0];
    sched.eta = inDays(10); // the saved sailing arrives before it leaves (day 20)
    const imported = await request("POST", "/api/shipment-import", { file }, token);
    const C = imported.body?.shipmentId;
    if (C) shipments.push(C);
    assert("the copy is imported as it is (exempt on purpose)", imported.status === 201 && !!C, JSON.stringify(imported.body).slice(0, 300));
    if (C) {
      const c1 = (await request("GET", `/api/shipments/${C}/check`, null, token)).body;
      assert("the Incoterm is missing, fixed on Conditions", has(c1, "incoterm", "required", "Conditions"), JSON.stringify(c1).slice(0, 600));
      assert("the shipper is missing, fixed on Parties & Offices", has(c1, "shipperId", "required", "Parties & Offices"));
      assert("the route has a gap (the legs don't meet), fixed on Contracts & Schedules, with the leg",
        (c1.problems || []).some(p => p.field === "route" && p.rule === "route-handover" && p.page === "Contracts & Schedules" && Number.isInteger(p.legIndex)));
      assert("the saved sailing arrives before it leaves, named by its vessel",
        (c1.problems || []).some(p => p.field === "sailing" && p.rule === "sailing-eta-before-etd" && /MAERSK KENSINGTON/.test(p.message)));
      assert("nothing else (the consignee, principal, offices, ports, carrier are there)", c1.problems.length === 4, JSON.stringify(c1.problems.map(p => p.field)));

      console.log("\nA fix shows at once on the next check");
      const shp = (await request("GET", `/api/shipments/${C}`, null, token)).body;
      const fixInc = await request("PUT", `/api/shipments/${C}`, { ...shp, incoterm: "FOB" }, token);
      assert("setting the Incoterm goes through (a fix always does)", fixInc.status === 200, JSON.stringify(fixInc.body).slice(0, 300));
      const c2 = (await request("GET", `/api/shipments/${C}/check`, null, token)).body;
      assert("…and the next check no longer lists it; the rest stay", !has(c2, "incoterm") && has(c2, "shipperId") && c2.problems.length === 3,
        JSON.stringify(c2.problems.map(p => p.field)));

      console.log("\nA locked shipment has nothing to fix");
      const cancel = await request("PUT", `/api/shipments/${C}`, { ...shp, incoterm: "FOB", status: "Cancelled" }, token);
      assert("cancelling it is never refused", cancel.status === 200, JSON.stringify(cancel.body).slice(0, 300));
      const c3 = (await request("GET", `/api/shipments/${C}/check`, null, token)).body;
      assert("a Cancelled shipment: locked, no problems", c3.locked === true && c3.problems.length === 0, JSON.stringify(c3).slice(0, 200));
    }

    console.log("\nOnly a user who can see the shipment can check it");
    const missing = await request("GET", `/api/shipments/SHP-NOPE${rand}/check`, null, token);
    assert("an unknown shipment: 404", missing.status === 404, JSON.stringify(missing.body).slice(0, 200));
    const anon = await request("GET", `/api/shipments/${A}/check`, null, null);
    assert("no token: 401", anon.status === 401, String(anon.status));
  } catch (e) {
    console.error("  ✗ setup failed:", e.message);
    failed++;
  } finally {
    for (const id of shipments) await request("DELETE", `/api/shipments/${id}`, null, token).catch(() => {});
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
