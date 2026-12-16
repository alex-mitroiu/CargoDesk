/**
 * Which containers a contract rate row applies to (S10a, decided 2026-12-11: marked on each rate row; phase 2 of the space
 * configuration epic TKT-DSWSBQ, ARCHITECTURE.md §8.72): contract_rates.applies_to '' (every container) | 'reefer' | 'dg', saved
 * and read back in the monolith and through the Contract Management Service (contract_source 'remote'), and the price a typed
 * shipment's containers get from GET /api/contracts/match (?containers=40HC,20DC-DG,40RF-NOR; lib/contract-price.js
 * containersFromParam).
 *
 * Usage:
 *   node tests/contract-applies-to.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001, the Contract Management Service on :3004 (the remote half)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - NLRTM, USNYC in port_locations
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
const inDays = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const stamp = String(Date.now()).slice(-6);
const rate = (serviceCode, amount, extra = {}) => ({ serviceCode, description: serviceCode, amount, currency: "USD", unit: "per_container", containerType: "", ...extra });
const RATES = [
  rate("OF", 1200, { containerType: "40HC" }), rate("OF", 700, { containerType: "20DC" }),
  rate("RS", 300, { appliesTo: "reefer", description: "Reefer surcharge" }),
  rate("DG", 250, { appliesTo: "dg", description: "DG surcharge" }),
  rate("BAF", 100, { appliesTo: "anything-else" }),
];
const appliesOf = c => Object.fromEntries((c.rates || []).map(r => [r.serviceCode, r.appliesTo]));

(async () => {
  let token, settingsBefore = null;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;

    const check = async (where, number) => {
      const made = await request("POST", "/api/contracts", { contractNumber: number, carrierCode: "MSCU", status: "Active", validFrom: inDays(-30), validTo: inDays(365),
        legs: [{ pol: "NLRTM", pod: "USNYC", transitDays: 10 }], rates: RATES }, token);
      assert(`${where}: the contract is saved (201)`, made.status === 201, JSON.stringify(made.body).slice(0, 200));
      const got = (await request("GET", `/api/contracts/${made.body.id}`, null, token)).body;
      const a = appliesOf(got);
      assert(`${where}: reefer and DG rows read back as such, the rest every container (an unknown value too)`,
        a.RS === "reefer" && a.DG === "dg" && a.OF === "" && a.BAF === "", JSON.stringify(a));
      // Saved again with the rows it was given back: applies_to survives an edit.
      const again = await request("PUT", `/api/contracts/${made.body.id}`, { ...got, rates: got.rates.map(r => (r.serviceCode === "DG" ? { ...r, appliesTo: "reefer" } : r)) }, token);
      const a2 = appliesOf((await request("GET", `/api/contracts/${made.body.id}`, null, token)).body);
      assert(`${where}: an edit changes it (DG row → reefers only) and keeps the others`, again.status === 200 && a2.DG === "reefer" && a2.RS === "reefer" && a2.OF === "", JSON.stringify(a2));
      return made.body;
    };

    console.log("\nIn the monolith (contract_source local)");
    settingsBefore = (await request("GET", "/api/settings", null, token)).body;
    await request("PUT", "/api/settings/contract-source", { value: "local" }, token);
    const local = await check("local", `APPLY-L-${stamp}`);

    console.log("\nThe price for typed containers: -DG and -NOR (GET /api/contracts/match?containers=)");
    const match = async containers => {
      const r = (await request("GET", `/api/contracts/match?pol=NLRTM&pod=USNYC&crd=${inDays(10)}&containers=${encodeURIComponent(containers)}`, null, token)).body || [];
      return (Array.isArray(r) ? r : []).find(m => m.id === local.id)?.price || null;
    };
    // A plain 40HC: OF 1200 + the DG row (now reefers only) and the reefer row don't apply; BAF 100 → 1300.
    let p = await match("40HC");
    assert("1 × 40HC: OF and BAF, no reefer or DG rows = $1,300", p?.complete && p.totalUsd === 1300, JSON.stringify(p));
    // A reefer with no 40RF rate: priced as 40HC plus the reefer rows (RS 300 + the DG row now reefer 250) + BAF = 1850.
    p = await match("40RF");
    assert("1 × 40RF: the dry 40HC rate plus the reefer rows = $1,850 (S10b)", p?.complete && p.totalUsd === 1850, JSON.stringify(p));
    // The same box as a non-operating reefer: the dry type, no reefer rows = 1300 (S10d).
    p = await match("40RF-NOR");
    assert("1 × 40RF-NOR: priced dry, without the reefer rows = $1,300 (S10d)", p?.complete && p.totalUsd === 1300, JSON.stringify(p));
    p = await match("45HC,20DC-DG");
    assert("a 45HC the contract doesn't price: incomplete, 45HC missing (S10c)", p && !p.complete && p.missing.includes("45HC"), JSON.stringify(p));

    console.log("\nThrough the Contract Management Service (contract_source remote)");
    const svcUp = await fetch("http://localhost:3004/health").then(r => r.ok).catch(() => false);
    if (!svcUp) assert("the Contract Management Service answers on :3004", false, "start it to run the remote half");
    else {
      await request("PUT", "/api/settings/contract-source", { value: "remote" }, token);
      await check("remote", `APPLY-R-${stamp}`);
    }
  } catch (e) {
    console.error("\nFatal:", e.message);
    failed++;
  } finally {
    if (token && settingsBefore) await request("PUT", "/api/settings/contract-source", { value: settingsBefore.contract_source === "remote" ? "remote" : "local" }, token);
    console.log(`\n${"─".repeat(50)}`);
    console.log(`Results: ${passed} passed, ${failed} failed`);
    process.exit(failed > 0 ? 1 : 0);
  }
})();
