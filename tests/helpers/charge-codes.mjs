/**
 * Charge names a test needs on the Charge Codes list (K1, 2026-12-08, lib/charge-codes.js). Every cost line, Charge Default and
 * GL mapping names its charge from the list now, so a test that uses a name of its own (a fumigation charge, an "Unmapped-…"
 * name the GL export can't map) adds it first. Idempotent: a name already on the list is left alone. Codes are made from the
 * name (capitals and digits, up to 12) with a counter on a clash. Needs an admin or trade manager token.
 */
const BASE = "http://localhost:3001";

async function call(method, path, token, body) {
  const res = await fetch(`${BASE}${path}`, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    ...(body !== undefined && { body: JSON.stringify(body) }) });
  let parsed = null;
  try { parsed = await res.json(); } catch { /* empty */ }
  return { status: res.status, body: parsed };
}

export async function ensureChargeNames(token, names) {
  const list = (await call("GET", "/api/charge-codes", token)).body || [];
  const have = new Set(list.map(c => c.name.toLowerCase()));
  const codes = new Set(list.map(c => c.code));
  for (const name of names) {
    if (have.has(name.toLowerCase())) continue;
    const base = name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10) || "TEST";
    let code = base, n = 1;
    while (codes.has(code)) code = `${base.slice(0, 9)}${n++}`;
    const r = await call("POST", "/api/charge-codes", token, { code, name, group: "Test" });
    if (r.status !== 201) throw new Error(`ensureChargeNames: ${name} not added (${r.status}: ${JSON.stringify(r.body)})`);
    have.add(name.toLowerCase()); codes.add(code);
  }
}
