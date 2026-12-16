/**
 * Reason codes in Master Data (TKT-JD3KC8, phase 2 of epic TKT-DSWSBQ, ARCHITECTURE.md §8.72; lib/reason-codes.js).
 *
 * Usage:
 *   node tests/reason-codes.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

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
const stamp = String(Date.now()).slice(-6);

(async () => {
  try {
    const token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;

    console.log("\nSeeded once: the mockup's six reasons and today's four space-skip reasons");
    const all = (await request("GET", "/api/reason-codes", null, token)).body;
    const codes = all.map(r => r.code);
    assert("the steering's reasons and Other", ["CUSTOMER_CARRIER", "TRANSIT_TIME", "PRICE", "STEERED_REJECTED", "NO_EQUIPMENT", "OTHER"].every(c => codes.includes(c)), codes.join());
    assert("the four skip reasons, their old values in capitals", ["EXHAUSTED", "CARRIER_DIRECT", "CUSTOMER_REQUEST", "OPERATIONAL_EXCEPTION"].every(c => codes.includes(c)));
    assert("Other needs a note", all.find(r => r.code === "OTHER")?.needsNote === true);
    const against = (await request("GET", "/api/reason-codes?function=steer_against", null, token)).body.map(r => r.code);
    assert("?function= gives that function's codes only", against.includes("TRANSIT_TIME") && !against.includes("EXHAUSTED"), against.join());
    const fns = (await request("GET", "/api/reason-codes/functions", null, token)).body;
    assert("the three functions, named", Object.keys(fns).join() === "steer_against,steer_without,space_skip", JSON.stringify(fns));

    console.log("\nAdmins and trade managers edit the list");
    const code = `PORT_STRIKE_${stamp}`;
    const bad = await request("POST", "/api/reason-codes", { code: "x", label: "Too short", functions: ["steer_without"] }, token);
    assert("a code that isn't capitals is refused", bad.status === 400, JSON.stringify(bad.body));
    const noFn = await request("POST", "/api/reason-codes", { code, label: "Port strike at the steered carrier's terminal", functions: [] }, token);
    assert("no function is refused", noFn.status === 400 && /at least one/.test(noFn.body?.error || ""));
    const unknownFn = await request("POST", "/api/reason-codes", { code, label: "Port strike", functions: ["steer_sideways"] }, token);
    assert("an unknown function is refused", unknownFn.status === 400 && /steer_sideways/.test(unknownFn.body?.error || ""));
    const made = await request("POST", "/api/reason-codes", { code, label: "Port strike at the steered carrier's terminal", functions: ["steer_without"] }, token);
    assert("created (201)", made.status === 201 && made.body?.code === code && made.body.uses === 0, JSON.stringify(made.body));
    const dup = await request("POST", "/api/reason-codes", { code, label: "Again", functions: ["steer_without"] }, token);
    assert("the same code again: 409", dup.status === 409);
    const upd = await request("PUT", `/api/reason-codes/${code}`, { functions: ["steer_without", "steer_against"] }, token);
    assert("its functions changed", upd.status === 200 && upd.body.functions.length === 2, JSON.stringify(upd.body));
    const ret = await request("PUT", `/api/reason-codes/${code}`, { retired: true }, token);
    assert("retired: off the pickers' list, still on the page's", ret.status === 200 && !!ret.body.retiredAt
      && !(await request("GET", "/api/reason-codes?function=steer_without", null, token)).body.some(r => r.code === code)
      && (await request("GET", "/api/reason-codes?all=1", null, token)).body.some(r => r.code === code));
    const back = await request("PUT", `/api/reason-codes/${code}`, { retired: false }, token);
    assert("brought back", back.status === 200 && !back.body.retiredAt);
    const removed = await request("DELETE", `/api/reason-codes/${code}`, null, token);
    assert("an unused code is removed", removed.status === 200 && (await request("GET", "/api/reason-codes?all=1", null, token)).body.every(r => r.code !== code));
    const gone = await request("DELETE", `/api/reason-codes/${code}`, null, token);
    assert("removing it twice: 404", gone.status === 404);
  } catch (e) {
    console.error("\nFatal:", e.message);
    failed++;
  } finally {
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
