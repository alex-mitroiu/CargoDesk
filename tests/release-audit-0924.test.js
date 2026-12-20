/**
 * The pre-release audit of 0.91.24 (2026-12-20): Dashboard → Steering's views (phase 3 of TKT-DSWSBQ, §8.73) and the dependants
 * (validation phase 5, TKT-YQA22N, §8.74). One check per finding, logged in ARCHITECTURE.md §11:
 *   A1  the carrier count is one row per contract: several configurations added up, the unsteered TEU once, and the Central
 *       bookings on none of its configurations counted too (lib/steering-dashboard.js carrierView)
 *   A2  the background re-check stops for a shutdown: queued jobs dropped, the sweep stops between shipments (lib/validation/issues.js)
 *   A3  a problem first kept by someone opening the shipment takes the dependency's cause, so it reaches the bell
 *   A4  the bell reads the causes it shows from an indexed column (only office/charge/carrier/sweep causes are listed)
 *   A5  the contract entry has no rule it doesn't have; validation_issues stays out of the committed sample data; the views' pure parts
 *
 * Usage:
 *   node tests/release-audit-0924.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import { createRequire } from "node:module";
import fs from "node:fs";
import { ensureOffices } from "./helpers/offices.mjs";

const require = createRequire(import.meta.url);
const dash = require("../lib/steering-dashboard.js");
const createIssues = require("../lib/validation/issues.js");
const { DEPENDENCIES } = require("../lib/validation/dependencies.js");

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
  try {
    console.log("\nA1: the carrier count, one row per contract");
    const cfg = (id, over = {}) => ({ id, inRange: true, contractId: "C1", contractNumber: "MAEU-1", carrierCode: "MAEU", spaceBasis: "period",
      effectiveDate: "2027-01-01", endDate: "2027-03-31", rangeWeeks: [], space: 10, overbookTEU: 0, confirmedTEU: 4, pendingTEU: 0, ...over });
    const ship = (id, over = {}) => ({ id, status: "Booked", contractType: "Central", contractId: "C1", contractRef: "MAEU-1", carrierCode: "MAEU",
      steeringMode: "", allocationId: "", teu: 2, etd: "2027-02-10", bookingStatus: "Pending", releasedHold: false, ...over });
    const v = dash.carrierView({ shipments: [], configs: [cfg("ALC-A"), cfg("ALC-B", { space: 6, confirmedTEU: 2, overbookTEU: 2 })],
      onContracts: [ship("U1", { steeringMode: "unsteered", teu: 4 }), ship("O1", { teu: 2 }), ship("IN", { allocationId: "ALC-A", teu: 4 }),
        ship("LATE", { steeringMode: "unsteered", teu: 6, etd: "2027-05-01" }), ship("REJ", { steeringMode: "unsteered", teu: 8, bookingStatus: "Rejected" })] });
    const rows = v.byContract.filter(r => r.contractId === "C1");
    assert("two configurations on one contract: one row", rows.length === 1, JSON.stringify(rows));
    const r = rows[0] || {};
    assert("…their space, overbooking and steered figures added up", r.space === 16 && r.overbookTEU === 2 && r.steered === 6 && r.configIds?.join() === "ALC-A,ALC-B", JSON.stringify(r));
    assert("…the unsteered TEU once (4), not once per configuration; one sailing after the dates and a rejected one left out", r.unsteered === 4, JSON.stringify(r));
    assert("…a Central booking on none of its configurations counted as outside the space (2); one on a configuration not twice",
      r.outside === 2 && r.counts === 12, JSON.stringify(r));
    assert("…12 of 16: room, 4 TEU left", r.state === "room" && r.left === 4 && r.usedPct === 75, JSON.stringify(r));

    console.log("\nA2: the background re-check stops for a shutdown");
    let checks = 0;
    const issues = createIssues({ query: async () => [], shipmentProblems: async () => { checks++; await sleep(30); return null; } });
    issues.recheckLater(["S1", "S2", "S3"], { kind: "office" });
    issues.stop();
    await issues.drain(2000);
    await issues.idle();
    assert("queued jobs dropped once it stops (at most the one already running)", checks <= 1, String(checks));
    const swept = await issues.sweepNow({});
    assert("a re-check asked for after the stop does nothing", swept === undefined, JSON.stringify(swept));
    let ranAll = 0;
    const live = createIssues({ query: async sql => (/SELECT id FROM shipments/.test(sql) ? [{ id: "A" }, { id: "B" }] : []), shipmentProblems: async () => { ranAll++; return null; } });
    const sw = await live.sweepNow({});
    assert("without a stop the queued re-check runs and answers", sw && sw.checked === 2 && ranAll === 2, JSON.stringify(sw));
    const server = fs.readFileSync(new URL("../server.js", import.meta.url), "utf8");
    assert("the shutdown stops and drains it before closing the database",
      /validationIssues\.stop\(\);\s*await ctx\.validationIssues\.drain\(\d+\)[\s\S]{0,200}closeDb\(\)/.test(server));

    console.log("\nA5: the dependency map, the sample data, the views' pure parts");
    assert("the contract entry lists no rule (none reads a contract's state yet)", Array.isArray(DEPENDENCIES.contract.rules) && DEPENDENCIES.contract.rules.length === 0);
    const exportScript = fs.readFileSync(new URL("../scripts/export-sample-data.js", import.meta.url), "utf8");
    assert("validation_issues stays out of the committed sample data", /SKIP_TRANSIENT = new Set\(\[[^\]]*"validation_issues"/.test(exportScript));
    assert("kindOf: Central / unsteered / SPOT / own / none", dash.kindOf({ contractType: "Central" }) === "steered" && dash.kindOf({ contractType: "Central", steeringMode: "unsteered" }) === "unsteered"
      && dash.kindOf({ contractType: "SPOT" }) === "spot" && dash.kindOf({ contractType: "Customer Own" }) === "own" && dash.kindOf({ contractType: "Pending" }) === null);
    assert("trendMondaysOf: six Mondays ending with the first week of the dates", JSON.stringify(dash.trendMondaysOf("2026-11-04")) ===
      JSON.stringify(["2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02"]));
    assert("thresholdsOf: the defaults, a stored value, nonsense ignored",
      JSON.stringify(dash.thresholdsOf({})) === JSON.stringify({ lowUsePct: 70, cancelPct: 10 })
      && dash.thresholdsOf({ dashboard_low_use_pct: "55" }).lowUsePct === 55 && dash.thresholdsOf({ dashboard_cancel_pct: "abc" }).cancelPct === 10);
    const u = dash.unsteeredView({ shipments: [ship("X", { steeringMode: "unsteered", steeringReason: "Price", buyUsd: 100, pickBuyUsd: 150 })], configs: [cfg("ALC-A")] });
    assert("unsteeredView: by contract, beside its configuration, the buy against the pick", u.rows[0]?.vsUsd === -50 && u.rows[0]?.configs[0]?.id === "ALC-A", JSON.stringify(u.rows[0]));

    console.log("\nA3 and A4: opening the shipment right after an office is deactivated");
    const token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { imoOfficeId } = await ensureOffices(token);
    let office = null;
    for (let i = 0; i < 5 && !office; i++) {
      const o = await request("POST", "/api/offices", { unlocode: `QX${letters()}`, department: "SE", name: `Audit 0924 ${stamp}` }, token);
      if (o.status === 201) office = o.body;
    }
    const customer = (await request("POST", "/api/customers", { companyName: `Audit 0924 Shipper ${stamp} BV`, city: "Rotterdam", countryIso2: "NL" }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Audit 0924 Consignee ${stamp} Inc`, city: "Jersey City", countryIso2: "US" }, token)).body;
    const s = (await request("POST", "/api/shipments", { pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "Customer Own", contractRef: `OWN-${stamp}`,
      etd: inDays(30), eta: inDays(41), cargoReadyDate: inDays(25), incoterm: "FOB", commodityCode: "9999",
      shipperId: customer.id, shipperName: customer.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
      principalId: customer.id, principalName: customer.companyName, emoOfficeId: office?.id, imoOfficeId }, token)).body;
    assert("a shipment on an office of its own", !!s?.id, JSON.stringify(s));
    await request("PUT", `/api/offices/${office.id}`, { isActive: false }, token);
    const check = await request("GET", `/api/shipments/${s.id}/check`, null, token); // opened at once, before or after the re-check
    assert("opening it shows the problem", check.body?.problems?.some(p => p.rule === "office-inactive"), JSON.stringify(check.body?.problems));
    let kept = null;
    for (let t = 0; t < 15000 && !kept; t += 200) {
      const iss = (await request("GET", `/api/shipments/${s.id}/validation-issues`, null, token)).body?.issues || [];
      kept = iss.find(i => i.rule === "office-inactive" && i.cause?.kind === "office") || null;
      if (!kept) await sleep(200);
    }
    assert("A3: kept with the office's cause, whichever came first", !!kept, JSON.stringify((await request("GET", `/api/shipments/${s.id}/validation-issues`, null, token)).body));
    const bell = (await request("GET", "/api/validation-issues/mine?limit=50", null, token)).body;
    assert("A4: the bell lists it (cause office)", bell?.shipments?.some(x => x.shipmentId === s.id && x.cause?.kind === "office"), JSON.stringify(bell?.shipments?.map(x => [x.shipmentId, x.cause?.kind])));
    assert("A4: the bell lists only the causes it shows", (bell?.shipments || []).every(x => ["office", "charge_code", "carrier_times", "contract", "customer", "sweep"].includes(x.cause?.kind)),
      JSON.stringify(bell?.shipments?.map(x => x.cause?.kind)));
  } catch (e) {
    console.error(`  ✗ unexpected error — ${e.stack || e.message}`); failed++;
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
