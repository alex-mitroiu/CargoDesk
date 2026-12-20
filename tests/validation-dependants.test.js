/**
 * Dependants, validation phase 5 (TKT-YQA22N, epic TKT-H2C02L, ARCHITECTURE.md §8.74; lib/validation/issues.js,
 * lib/validation/dependencies.js, routes/validation-issues.js): a shipment's problems kept with their cause and raised or cleared
 * in the background when something it relies on changes; the bell's "Needs a fix"; a fix clears them; the hourly re-check.
 *
 * Usage:
 *   node tests/validation-dependants.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *
 * Its own two export offices (a made-up UN/LOCODE, so the shared fixture offices are never deactivated) and its own charge code.
 */

import { ensureOffices } from "./helpers/offices.mjs";

const BASE = "http://localhost:3001";
let passed = 0, failed = 0;
async function request(method, path, body, token) {
  const res = await fetch(BASE + path, { method, headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    ...(body !== undefined && body !== null && { body: JSON.stringify(body) }) });
  let parsed = null;
  try { parsed = await res.json(); } catch { /* empty */ }
  return { status: res.status, body: parsed };
}
function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const inDays = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const stamp = String(Date.now()).slice(-6);
const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join("");

(async () => {
  let token;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { imoOfficeId } = await ensureOffices(token);
    const office = async label => {
      for (let i = 0; i < 5; i++) {
        const r = await request("POST", "/api/offices", { unlocode: `QZ${letters()}`, department: "SE", name: `Dependants ${label} ${stamp}` }, token);
        if (r.status === 201) return r.body;
      }
      throw new Error("no office");
    };
    const officeA = await office("A"), officeB = await office("B");
    const customer = (await request("POST", "/api/customers", { companyName: `Dependants Shipper ${stamp} BV`, city: "Rotterdam", countryIso2: "NL" }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Dependants Consignee ${stamp} Inc`, city: "Jersey City", countryIso2: "US" }, token)).body;
    const code = `VD${stamp}`, codeName = `Dependants Fee ${stamp}`;
    const cc = await request("POST", "/api/charge-codes", { code, name: codeName, group: "Test" }, token);
    assert("a charge code of its own", cc.status === 201, JSON.stringify(cc.body));
    const newShipment = async () => {
      const s = (await request("POST", "/api/shipments", { pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "Customer Own",
        contractRef: `OWN-${stamp}`, etd: inDays(30), eta: inDays(41), cargoReadyDate: inDays(25), incoterm: "FOB", commodityCode: "9999",
        shipperId: customer.id, shipperName: customer.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: customer.id, principalName: customer.companyName, emoOfficeId: officeA.id, imoOfficeId }, token)).body;
      if (!s?.id) throw new Error(`shipment: ${JSON.stringify(s)}`);
      return s.id;
    };
    const S = await newShipment(), T2 = await newShipment();
    const line = await request("POST", `/api/shipments/${S}/cost-lines`, { type: "BUY", chargeCode: codeName, amount: 75, currency: "USD", exchangeRate: 1 }, token);
    assert("S has a cost line under that code", line.status === 201, JSON.stringify(line.body));

    const issues = async id => (await request("GET", `/api/shipments/${id}/validation-issues`, null, token)).body?.issues || [];
    const waitFor = async (pred, ms = 15000) => { for (let t = 0; t < ms; t += 200) { const v = await pred(); if (v) return v; await sleep(200); } return null; };
    const bell = async () => (await request("GET", "/api/validation-issues/mine?limit=50", null, token)).body;

    console.log("\nNothing to fix to start with");
    const c0 = (await request("GET", `/api/shipments/${S}/check`, null, token)).body;
    assert("the check: no problems", c0?.problems?.length === 0, JSON.stringify(c0?.problems));
    assert("nothing kept", (await issues(S)).length === 0);

    console.log("\nAn office deactivated: its shipments re-checked in the background");
    const off = await request("PUT", `/api/offices/${officeA.id}`, { isActive: false }, token);
    assert("office A deactivated (200), at once", off.status === 200 && off.body?.isActive === false, JSON.stringify(off.body));
    const raised = await waitFor(async () => (await issues(S)).find(i => i.field === "emoOfficeId" && i.rule === "office-inactive"));
    assert("S: the export office's problem raised, nobody opening it", !!raised, JSON.stringify(await issues(S)));
    assert("…its cause: office A was deactivated, by whom", raised?.cause?.kind === "office" && /was deactivated/.test(raised?.cause?.text || "") && !!raised?.cause?.by,
      JSON.stringify(raised?.cause));
    assert("…on Parties & Offices", raised?.page === "Parties & Offices");
    assert("the other shipment on A too", !!(await waitFor(async () => (await issues(T2)).length > 0)));
    const b1 = await bell();
    const inBell = b1?.shipments?.find(x => x.shipmentId === S);
    assert("the bell's Needs a fix lists S with the problem and its cause", !!inBell && inBell.count === 1 && inBell.problems[0].field === "emoOfficeId"
      && inBell.cause.kind === "office", JSON.stringify(inBell));
    const c1 = (await request("GET", `/api/shipments/${S}/check`, null, token)).body;
    assert("opening S shows it at the field (the check)", c1?.problems?.some(p => p.field === "emoOfficeId" && p.rule === "office-inactive"));

    console.log("\nA fix clears it");
    const fix = await request("PUT", `/api/shipments/${S}`, { emoOfficeId: officeB.id }, token);
    assert("S saved with an active export office (200)", fix.status === 200, JSON.stringify(fix.body?.error || ""));
    const gone = await waitFor(async () => (await issues(S)).length === 0);
    assert("its problem cleared after the save", !!gone, JSON.stringify(await issues(S)));
    const b2 = await bell();
    assert("…and S left the bell; T2 still in it", !b2?.shipments?.some(x => x.shipmentId === S) && b2?.shipments?.some(x => x.shipmentId === T2), JSON.stringify(b2?.shipments?.map(x => x.shipmentId)));

    console.log("\nA charge code retired: its lines stay valid (K1), nothing raised");
    const ret = await request("PUT", `/api/charge-codes/${code}`, { name: codeName, retired: true }, token);
    assert("retired (200)", ret.status === 200, JSON.stringify(ret.body));
    await request("POST", "/api/validation-issues/sweep", {}, token); // waits for the background re-check first
    assert("S has no charge problem", !(await issues(S)).some(i => i.rule === "charge-off-list"), JSON.stringify(await issues(S)));
    await request("PUT", `/api/charge-codes/${code}`, { name: codeName, retired: false }, token);

    console.log("\nA cancelled shipment keeps no problems");
    const cancel = await request("PUT", `/api/shipments/${T2}`, { status: "Cancelled" }, token);
    assert("T2 cancelled (200)", cancel.status === 200, JSON.stringify(cancel.body?.error || ""));
    assert("…its problem cleared", !!(await waitFor(async () => (await issues(T2)).length === 0)), JSON.stringify(await issues(T2)));

    console.log("\nThe hourly re-check, run by an admin");
    const sw1 = await request("POST", "/api/validation-issues/sweep", {}, token);
    assert("200 with what it checked", sw1.status === 200 && sw1.body?.checked >= 1 && typeof sw1.body?.baseline === "boolean", JSON.stringify(sw1.body));
    const sw2 = await request("POST", "/api/validation-issues/sweep", {}, token);
    assert("a second run is not a baseline any more", sw2.status === 200 && sw2.body?.baseline === false, JSON.stringify(sw2.body));
    assert("…S still has nothing to fix", (await issues(S)).length === 0);

    console.log("\nWho may");
    const nope = await request("POST", "/api/validation-issues/sweep", {}, "not-a-token");
    assert("the re-check needs a signed-in admin", nope.status === 401 || nope.status === 403, String(nope.status));
    const missing = await request("GET", "/api/shipments/SHP-NOPE00/validation-issues", null, token);
    assert("an unknown shipment: 404", missing.status === 404, String(missing.status));

    // Both offices end inactive, so the shared helper (tests/helpers/offices.mjs) never hands them to a later file.
    await request("PUT", `/api/offices/${officeB.id}`, { isActive: false }, token);
  } catch (e) {
    console.error(`  ✗ unexpected error — ${e.stack || e.message}`); failed++;
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
