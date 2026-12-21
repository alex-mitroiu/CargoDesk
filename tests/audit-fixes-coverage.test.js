/**
 * Audit fixes the QA pass of 2026-12-20 found with no test proving them (qa-1220 report: "partial"), checked here at the level of
 * the code that holds them, with stand-ins for what they read:
 *   F2 TKT-R6GRMW (carrier offices audit TKT-IFZANU): the move from Carrier Agents names an office after the shipments' Line Agent
 *      party when its customer can't be read (the Customer Service down at startup, a deleted customer), not "Agent <id>".
 *   F7 TKT-FZCDNN (same audit), the server half: screenShipmentById screens each carrier office a shipment holds under its role's
 *      label, the label GET …/carrier-offices gives the row, so the Compliance panel puts a hit on the right row
 *      (src/pages/shipments/ComplianceCarrierOffices.test.jsx is the screen half).
 *   R3 TKT-39M0YA (first-start reference data audit TKT-QXISZ8): a History line that can't be written after a successful
 *      first-start SMDG import no longer reads as a failed download and arms no retry.
 * F3, F4 (screen), F5 are checked in tests/carrier-offices.test.js and src/pages/shipments/schedules/SchedulesParts.test.jsx.
 *
 * Usage:
 *   node tests/audit-fixes-coverage.test.js
 *
 * Prerequisites: none (no server, no database: the stand-ins answer).
 */

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const createCarrierOffices = require("../lib/carrier-offices.js");
const facilitiesLib = require("../lib/facilities.js");

let passed = 0, failed = 0;
function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}
// A stand-in database: the first rule whose pattern the SQL matches answers; anything else returns no rows. Calls are kept.
const fakeDb = rules => {
  const calls = [];
  const query = async (sql, params = []) => {
    calls.push({ sql, params });
    for (const [re, answer] of rules) if (re.test(sql)) return typeof answer === "function" ? answer(sql, params) : answer;
    return [];
  };
  return { query, calls, transaction: async fn => fn({ query }) };
};
const noop = async () => {};

(async () => {
  try {
    console.log("\nF2: the move from Carrier Agents with the agent's customer unreadable");
    const db2 = fakeDb([
      [/to_regclass/, [{ t: "carrier_agents" }]],
      [/FROM carrier_agents ORDER BY/, [{ id: "CAG-OLD1", carrier_code: "maeu", agent_customer_id: "CUS-GONE", note: "", capabilities: "[]", created_at: "2026-10-01" }]],
      [/FROM carrier_agent_locations/, [{ location_type: "unlocode", unlocode: "NLRTM", country_iso2: null }]],
      [/SELECT customer_id, customer_name FROM shipment_parties/, [{ customer_id: "CUS-GONE", customer_name: "Rotterdam Line Agency BV" }]],
    ]);
    const offices2 = createCarrierOffices({ ...db2, uid: () => Math.random().toString(36).slice(2, 8).toUpperCase(), logEvent: noop, logEntityEvent: noop,
      getSettings: async () => ({ mdm_source: "local" }), portCountryMap: new Map(), linkedPortCodes: async () => [],
      getCustomerRow: async () => { throw new Error("connect ECONNREFUSED 127.0.0.1:3008"); }, callMdmService: null });
    const moved = await offices2.migrateFromCarrierAgents();
    const insert = db2.calls.find(c => /INSERT INTO carrier_offices/.test(c.sql));
    assert("the agent becomes an office although its customer can't be read", moved.offices === 1 && !!insert, JSON.stringify(moved));
    assert("…named after the shipments' Line Agent party, not \"Agent CUS-GONE\"", insert?.params?.[2] === "Rotterdam Line Agency BV", JSON.stringify(insert?.params?.slice(0, 4)));
    assert("…for the carrier, at the agent's port, its customer kept for the record",
      insert?.params?.[1] === "MAEU" && insert.params[3] === "NLRTM" && insert.params[15] === "CUS-GONE", JSON.stringify(insert?.params));
    assert("…and its coverage (booking out of NLRTM, import into it)", moved.coverage === 2, JSON.stringify(moved));
    const db2b = fakeDb([
      [/to_regclass/, [{ t: "carrier_agents" }]],
      [/FROM carrier_agents ORDER BY/, [{ id: "CAG-OLD2", carrier_code: "MSCU", agent_customer_id: "CUS-NEVER", note: "", capabilities: "[]" }]],
    ]);
    await createCarrierOffices({ ...db2b, uid: () => "X", logEvent: noop, logEntityEvent: noop, getSettings: async () => ({}), portCountryMap: new Map(),
      linkedPortCodes: async () => [], getCustomerRow: async () => null, callMdmService: null }).migrateFromCarrierAgents();
    assert("with no party to name it either, the placeholder stays (nothing better to go on)",
      db2b.calls.find(c => /INSERT INTO carrier_offices/.test(c.sql))?.params?.[2] === "Agent CUS-NEVER");

    console.log("\nF7: the names screened for a shipment's carrier offices");
    const db7 = fakeDb([[/FROM shipment_carrier_offices WHERE shipment_id/, [
      { role: "booking", office_id: "COF-MAD", office_name: "Gulf Star Shipping Agency SL" },
      { role: "import", office_id: "COF-USA", office_name: "Hapag-Lloyd USA" },
      { role: "billing_origin", office_id: null, office_name: "" }, // left empty on purpose: nothing to screen
    ]]]);
    const offices7 = createCarrierOffices({ ...db7, uid: () => "X", logEvent: noop, logEntityEvent: noop, getSettings: async () => ({}), portCountryMap: new Map(),
      linkedPortCodes: async () => [], getCustomerRow: async () => null, callMdmService: null });
    const names = await offices7.screeningNames("SHP-ANY");
    const ROLES = createCarrierOffices.SHIPMENT_ROLES;
    assert("each office held is screened by its name, under its role's label", JSON.stringify(names) === JSON.stringify([
      [ROLES.booking.label, "Gulf Star Shipping Agency SL", null], [ROLES.import.label, "Hapag-Lloyd USA", null]]), JSON.stringify(names));
    assert("…the labels the panel's rows carry (GET …/carrier-offices: \"Carrier booking office\", \"Carrier import office\")",
      ROLES.booking.label === "Carrier booking office" && ROLES.import.label === "Carrier import office");
    assert("…and a role left empty isn't screened", !names.some(n => n[0] === ROLES.billing_origin.label));

    console.log("\nR3: the first-start SMDG import when its History line can't be written");
    const CSV = ["UNLOCODE,Alternative UNLOCODE,Terminal Code,Terminal Facility Name,Terminal Company Name,Latitude (DMS),Longitude (DMS),Latitude,Longitude,Last change,Valid from,Valid to,Terminal Website,Terminal Address,Remarks",
      `NLRTM,,QAT,AUDIT TERMINAL ALPHA,AUDIT OPERATOR,,,51.954167,4.003333,2026-11-01,2014-08-26,,,"Testweg 1, Rotterdam",`].join("\r\n");
    const realFetch = globalThis.fetch, realWarn = console.warn, realLog = console.log, realEnv = process.env.REFERENCE_DOWNLOADS;
    const warnings = [];
    globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => CSV });
    delete process.env.REFERENCE_DOWNLOADS;
    const db3 = fakeDb([]);
    const facilities = facilitiesLib({ ...db3, uid: () => "X", getSettings: async () => ({}),
      logEntityEvent: async () => { throw new Error("disk full"); } });
    let result;
    try {
      console.warn = (...a) => warnings.push(a.join(" "));
      console.log = () => {};
      result = await facilities.firstStartImport();
    } finally {
      globalThis.fetch = realFetch; console.warn = realWarn; console.log = realLog;
      if (realEnv === undefined) delete process.env.REFERENCE_DOWNLOADS; else process.env.REFERENCE_DOWNLOADS = realEnv;
    }
    assert("the import succeeds: one terminal added", result?.added === 1 && !result.failed, JSON.stringify(result));
    assert("…no retry armed (the answer has no retryInHours)", result && !("retryInHours" in result), JSON.stringify(result));
    assert("…the warning names the History line, not the download", warnings.some(w => /History line not written: disk full/.test(w))
      && !warnings.some(w => /not downloaded/.test(w)), JSON.stringify(warnings));
    assert("…and the import was recorded as done (facilities_smdg_imported_at)", db3.calls.some(c => /INSERT INTO app_settings/.test(c.sql) && c.params[0] === "facilities_smdg_imported_at"));
  } catch (e) {
    console.error(`  ✗ unexpected error — ${e.stack || e.message}`); failed++;
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
