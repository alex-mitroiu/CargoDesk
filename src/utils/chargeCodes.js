// The Charge Codes list's rules in the browser (K1, 2026-12-08, epic TKT-H2C02L): the charge picker searches it and says why a
// typed name is refused, the way the server refuses it. An identical copy of lib/charge-codes.js's pure part (indexOf,
// isListed, checkTyped, suggestFor); src/utils/chargeCodes.parity.test.js keeps the two equal. Rows are the list as
// GET /api/charge-codes answers it ({ code, name, sides, group, aliases, retired }).

const norm = s => String(s ?? "").trim();
const upper = s => norm(s).toUpperCase();

// An index over the list: names (any case), and codes and aliases (upper case) → the row and how it matched.
export function indexOf(rows) {
  const byName = new Map(), byKey = new Map();
  for (const r of rows) byName.set(r.name.toLowerCase(), r);
  for (const r of rows) byKey.set(upper(r.code), { row: r, via: "code" });
  for (const r of rows) for (const a of r.aliases || []) if (!byKey.has(upper(a))) byKey.set(upper(a), { row: r, via: "alias" });
  return { rows, byName, byKey, other: rows.find(r => r.code === "OTH") || rows.find(r => r.name === "Other") || null };
}

// A stored line name on the list (retired ones too: their lines stay valid)?
export const isListed = (idx, name) => idx.byName.has(norm(name).toLowerCase());

// What a person picked or typed (answer 2 B). type: the line's BUY or SELL. → { ok: true, name } | { error, suggest? }
export function checkTyped(idx, text, { type = "" } = {}) {
  const t = norm(text);
  if (!t) return { error: "Pick a charge from the Charge Codes list" };
  const row = idx.byName.get(t.toLowerCase());
  if (row) {
    if (row.retired) return { error: `${row.name} is inactive on the Charge Codes list: pick another` };
    if (type && row.sides !== "both" && row.sides !== type) return { error: `${row.name} is for ${row.sides === "BUY" ? "buy" : "sell"} lines only` };
    return { ok: true, name: row.name };
  }
  const hit = idx.byKey.get(upper(t));
  const asCode = hit && (hit.via === "code" || /^[A-Z0-9/-]+$/.test(t));
  if (hit) return { error: `${t} is ${hit.row.name}'s ${asCode ? "code" : "other name"}: pick ${hit.row.name}`, suggest: hit.row.name };
  return { error: `${t} isn't on the Charge Codes list: pick one, or ask an admin or trade manager to add it` };
}

const isTerminalHandling = name => /^thc$/i.test(norm(name)) || /terminal handling/i.test(norm(name));
// The name the list suggests for an off-list line. side: the line's charge side or shipment side ("Export" / "Import").
export function suggestFor(idx, name, { side = "" } = {}) {
  if (isTerminalHandling(name)) {
    const want = /import/i.test(side) ? "THC-D" : "THC-O";
    const row = idx.rows.find(r => r.code === want && !r.retired);
    if (row) return row.name;
  }
  const hit = idx.byKey.get(upper(name));
  return hit && !hit.row.retired ? hit.row.name : "";
}

// ── Browser only ──
// The codes a line of this type may pick (retired ones left out; keep: a name to keep even if retired, the line's own).
export const pickable = (rows, type = "", keep = "") => rows.filter(r =>
  (!r.retired || r.name === keep) && (!type || r.sides === "both" || r.sides === type));

// The picker's search: a name, a code or an alias containing what was typed; exact code/alias hits first.
export function searchCodes(rows, text) {
  const q = norm(text).toLowerCase();
  if (!q) return rows;
  const score = r => {
    if (r.name.toLowerCase() === q || r.code.toLowerCase() === q || (r.aliases || []).some(a => a.toLowerCase() === q)) return 0;
    if (r.name.toLowerCase().startsWith(q) || r.code.toLowerCase().startsWith(q)) return 1;
    if (r.name.toLowerCase().includes(q) || (r.aliases || []).some(a => a.toLowerCase().includes(q)) || (r.group || "").toLowerCase().includes(q)) return 2;
    return 9;
  };
  return rows.map(r => [score(r), r]).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0]).map(([, r]) => r);
}

export const sidesText = sides => (sides === "BUY" ? "Buy" : sides === "SELL" ? "Sell" : "Buy, sell");

// A Sel's options from the list for a line of this type; a value that isn't on the list (an older setup's) stays, said so.
export const chargeOptions = (rows, type = "", keep = "") => {
  const opts = pickable(rows, type, keep).map(r => ({ value: r.name, label: `${r.code} · ${r.name}` }));
  if (keep && !opts.some(o => o.value === keep)) opts.unshift({ value: keep, label: rows.length ? `${keep} (not on the list)` : keep });
  return opts;
};
