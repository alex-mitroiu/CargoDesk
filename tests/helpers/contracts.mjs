/**
 * A carrier contract for a test's Central shipment (validation phase 2a, TKT-VP6HMB): a Central shipment needs its
 * contract on every path (the user's answer A, 2026-12-03), where tests used to send only a typed contract reference.
 *
 * ensureContract(token, { carrierCode, contractNumber, pol, pod }) resolves { id, contractNumber }: that carrier's contract
 * with that number, created the first time (one leg pol → pod, valid to the end of the year after next, so the hourly expiry
 * sweep never reaches it; TKT-WZ9QM1) and reused afterwards, so runs don't pile up copies. A copy an earlier run left expired
 * is made Active again. A contract number is unique across carriers: one another carrier already holds gets the carrier's
 * code appended. Dangerous goods are allowed (every IMDG class): the typed reference it replaces checked nothing, and a
 * test's DG container must not be refused by its contract. Its own reference is left empty: the booking request then sends
 * the contract number as serviceContractReference, the value the typed reference used to give (routes/edi.js).
 * Twin: cypress/support/contracts.js — keep the two behaviorally identical.
 */
const BASE = "http://localhost:3001";
const VALID_TO = `${new Date().getUTCFullYear() + 2}-12-31`;

async function call(method, path, token, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  let parsed = null;
  try { parsed = await res.json(); } catch { /* empty */ }
  return { status: res.status, body: parsed };
}
const asList = body => (Array.isArray(body) ? body : (body?.results ?? body?.contracts ?? []));

export async function ensureContract(token, { carrierCode, contractNumber, pol, pod }) {
  const today = new Date().toISOString().slice(0, 10);
  const holders = async n => asList((await call("GET", `/api/contracts?search=${encodeURIComponent(n)}&limit=50`, token)).body)
    .filter(c => c.contractNumber === n);
  let number = contractNumber || `${carrierCode}-SC-TEST-${pol}-${pod}`;
  let held = await holders(number);
  if (held.length && !held.some(c => c.carrierCode === carrierCode)) { number = `${number}-${carrierCode}`; held = await holders(number); }
  const mine = held.find(c => c.carrierCode === carrierCode);
  if (mine) {
    const usable = mine.status === "Active" && (!mine.validTo || mine.validTo >= today);
    if (!usable || !mine.dgAllowed) await call("PUT", `/api/contracts/${mine.id}`, token, { contractNumber: number, carrierCode, status: "Active",
      validFrom: mine.validFrom || "2026-01-01", validTo: usable ? mine.validTo : VALID_TO, dgAllowed: true });
    return { id: mine.id, contractNumber: number };
  }
  const created = await call("POST", "/api/contracts", token, { contractNumber: number, carrierCode, status: "Active",
    validFrom: "2026-01-01", validTo: VALID_TO, dgAllowed: true, legs: [{ pol, pod }] });
  if (created.status !== 201) throw new Error(`ensureContract: ${number} not created (${created.status}: ${JSON.stringify(created.body).slice(0, 300)})`);
  return { id: created.body.id, contractNumber: number };
}
