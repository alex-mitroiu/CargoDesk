"use strict";

// ─── The Charge Codes list (K1, 2026-12-08, epic TKT-H2C02L "validation must be constant") ──────────────────────────────
// Mockup "Charge Codes, Retries, E-mails and Copy", https://claude.ai/artifact/XV6vQpWDHEjkmJbFRtSXZh (K1, second edition).
// The user's answers: 1, a line whose name isn't on the list is flagged and must be corrected on the line itself (it can't be
// posted, invoiced, adjusted, put on a statement or sent to the GL until a name from the list is picked; posted and invoiced
// lines too: only the name changes, History keeps the old one, the issued invoice stays as it was); 2 B, a person typing an
// alias (OFR) is refused with the name to use; 3 A, admins and trade managers edit the list; 4 A, a carrier's or contract's
// code is an alias: mapped to its name on automatic paths, an unknown one lands as Other with the code in the note (Freight
// Audit warns); 14 B, each flagged line is corrected on its own.
// A cost line stores the NAME (shipment_cost_lines.charge_code), as before: GL mappings, Charge Defaults and charge_code_sides
// keep keying by it. The table: charge_codes (lib/schema.js). Built once as ctx.chargeCodes; the pure parts are exported.

// Seeded once on an empty table: today's cost-form names and the contract surcharges (the old SERVICE_CODE_MAP), every code
// for buy and sell lines (the user's data bills BAF, CAF, AMS and IMO/DG to customers too; an admin can restrict one).
const SEED = [
  ["OF", "Ocean Freight", "Freight", ["OCF", "OFR", "OFT"]],
  ["THC-O", "Origin THC", "Origin", ["THC", "OTHC", "ORI"]],
  ["THC-D", "Destination THC", "Destination", ["DTHC", "DEST"]],
  ["BL", "B/L Fee", "Documentation", ["BLF"]],
  ["DOC", "Documentation Fee", "Documentation", ["Documentation"]],
  ["BAF", "Bunker Adjustment Factor", "Surcharge", []],
  ["CAF", "Currency Adjustment Factor", "Surcharge", []],
  ["EBS", "Emergency Bunker Surcharge", "Surcharge", []],
  ["PSS", "Peak Season Surcharge", "Surcharge", []],
  ["ISPS", "ISPS Security Surcharge", "Surcharge", []],
  ["IMO", "IMO/DG Surcharge", "Surcharge", []],
  ["AMS", "Advance Manifest Surcharge", "Surcharge", []],
  ["ENS", "Entry Summary Declaration", "Surcharge", []],
  ["CUC", "Carrier Uplift Charge", "Surcharge", []],
  ["WRS", "War Risk Surcharge", "Surcharge", []],
  ["SCS", "Suez Canal Surcharge", "Surcharge", []],
  ["CUS", "Customs", "Customs", ["CUST"]],
  ["INL", "Inland", "Inland", ["INLAND"]],
  ["HAU", "Haulage", "Inland", []],
  ["DET", "Detention", "Equipment", []],
  ["DEM", "Demurrage", "Equipment", []],
  ["OTH", "Other", "Other", []],
];
const SIDES = ["both", "BUY", "SELL"];
const CODE_RE = /^[A-Z0-9][A-Z0-9-]{0,11}$/;
const norm = s => String(s ?? "").trim();
const upper = s => norm(s).toUpperCase();
const aliasesOf = r => { try { const a = typeof r.aliases === "string" ? JSON.parse(r.aliases || "[]") : r.aliases; return Array.isArray(a) ? a.map(norm).filter(Boolean) : []; } catch { return []; } };
// active: switched on (2026-12-21); retired/retiredAt kept for every caller that reads them (retiredAt = inactive since).
const mapRow = r => ({ code: r.code, name: r.name, sides: r.sides || "both", group: r.grp || "", aliases: aliasesOf(r),
  active: !r.retired_at, retired: !!r.retired_at, retiredAt: r.retired_at || null, createdAt: r.created_at, updatedAt: r.updated_at || null, updatedBy: r.updated_by || "" });
// Other stays active (decided 2026-12-21): a carrier's charge the list doesn't know lands on it (fromCarrierCode) and a line named
// off the list is told to pick it, so it can't be switched off or removed.
const OTHER_STAYS = "Other stays active: a carrier's charge the list doesn't know lands on it, and a line named off the list is told to pick it";

// ── Pure ──
// An index over the list (mapped rows): names (any case), and codes and aliases (upper case) → the row and how it matched.
function indexOf(rows) {
  const byName = new Map(), byKey = new Map();
  for (const r of rows) byName.set(r.name.toLowerCase(), r);
  for (const r of rows) byKey.set(upper(r.code), { row: r, via: "code" });
  for (const r of rows) for (const a of r.aliases) if (!byKey.has(upper(a))) byKey.set(upper(a), { row: r, via: "alias" });
  return { rows, byName, byKey, other: rows.find(r => r.code === "OTH") || rows.find(r => r.name === "Other") || null };
}
// A stored line name on the list (retired ones too: their lines stay valid)?
const isListed = (idx, name) => idx.byName.has(norm(name).toLowerCase());
// What a person picked or typed (answer 2 B). type: the line's BUY or SELL. → { ok: true, name } | { error, suggest? }
function checkTyped(idx, text, { type = "" } = {}) {
  const t = norm(text);
  if (!t) return { error: "Pick a charge from the Charge Codes list" };
  const row = idx.byName.get(t.toLowerCase());
  if (row) {
    if (row.retired) return { error: `${row.name} is inactive on the Charge Codes list: pick another` };
    if (type && row.sides !== "both" && row.sides !== type) return { error: `${row.name} is for ${row.sides === "BUY" ? "buy" : "sell"} lines only` };
    return { ok: true, name: row.name };
  }
  const hit = idx.byKey.get(upper(t));
  // An alias written like a code (OFR, BLF) is called one, as the mockup has it; a word alias is another name.
  const asCode = hit && (hit.via === "code" || /^[A-Z0-9/-]+$/.test(t));
  if (hit) return { error: `${t} is ${hit.row.name}'s ${asCode ? "code" : "other name"}: pick ${hit.row.name}`, suggest: hit.row.name };
  return { error: `${t} isn't on the Charge Codes list: pick one, or ask an admin or trade manager to add it` };
}
// A carrier's or a contract's code on an automatic path (answer 4 A). → { name, known }
function fromCarrierCode(idx, code) {
  const t = norm(code);
  const row = t && idx.byName.get(t.toLowerCase());
  if (row) return { name: row.name, known: true };
  const hit = t && idx.byKey.get(upper(t));
  if (hit) return { name: hit.row.name, known: true };
  return { name: idx.other?.name || "Other", known: false };
}
const looksLikeTest = name => /^test\b/i.test(norm(name)) || /-[A-Z0-9]{6}$/.test(norm(name));
const isTerminalHandling = name => /^thc$/i.test(norm(name)) || /terminal handling/i.test(norm(name));
// The name the list suggests for an off-list line. side: the line's charge side or the shipment side it belongs to
// ("Export" / "Import"), which decides THC and Terminal Handling. → a listed name or "".
function suggestFor(idx, name, { side = "" } = {}) {
  if (isTerminalHandling(name)) {
    const want = /import/i.test(side) ? "THC-D" : "THC-O";
    const row = idx.rows.find(r => r.code === want && !r.retired);
    if (row) return row.name;
  }
  const hit = idx.byKey.get(upper(name));
  return hit && !hit.row.retired ? hit.row.name : "";
}
// What the list says about an off-list name (the Names to correct report). → { kind, text, suggest }
function describe(idx, name) {
  if (looksLikeTest(name)) return { kind: "test", text: "Test data", suggest: "" };
  if (isTerminalHandling(name)) return { kind: "side", text: "Origin or destination: the line's side suggests one", suggest: "" };
  const hit = idx.byKey.get(upper(name));
  if (hit) return { kind: hit.via, text: `${hit.via === "code" ? "The code" : "An alias"} of ${hit.row.name}${hit.via === "code" ? "" : ` (${hit.row.code})`}: suggested`, suggest: hit.row.name };
  return { kind: "unknown", text: "Not on the list: add it, or pick Other", suggest: "" };
}
// The refusal for lines that still need a name (post, invoice, adjust, statement, reversal). names: their off-list names.
const needNames = names => {
  const list = [...new Set(names)];
  return `${list.length === 1 ? `${list[0]} isn't` : `${list.join(", ")} aren't`} on the Charge Codes list: pick a name from the list on Cost Entry first`;
};

module.exports = function createChargeCodes(ctx) {
  const { query } = ctx;
  let cached = null;
  // ctx.SERVICE_CODE_MAP (server.js) is read synchronously by every automatic path that names a charge from a code: contract
  // import and its snapshots, carrier invoices, quote conversion, arrival notices, spot offers (`MAP[code] || "Other"`). It is
  // refilled from the list each time the list loads, so those paths follow the list: a code, an alias or a name → the name.
  const refreshMap = idx => {
    const map = ctx.SERVICE_CODE_MAP;
    if (!map || !idx.rows.length) return;
    for (const k of Object.keys(map)) delete map[k];
    for (const r of idx.rows) map[upper(r.name)] = r.name;
    for (const [k, hit] of idx.byKey) map[k] = hit.row.name;
  };
  const index = async () => {
    if (cached) return cached;
    cached = indexOf((await query("SELECT * FROM charge_codes ORDER BY code")).map(mapRow));
    refreshMap(cached);
    return cached;
  };
  const invalidate = () => { cached = null; };
  const reload = async () => { invalidate(); return index(); };

  // Seeded once, on an empty table (a code an admin removes stays removed).
  async function seed() {
    const [{ n }] = await query("SELECT COUNT(*)::int AS n FROM charge_codes");
    if (Number(n) > 0) return 0;
    const now = new Date().toISOString();
    for (const [code, name, grp, aliases] of SEED)
      await query("INSERT INTO charge_codes (code, name, sides, grp, aliases, created_at, updated_by) VALUES ($1,$2,'both',$3,$4,$5,'CargoDesk') ON CONFLICT DO NOTHING",
        [code, name, grp, JSON.stringify(aliases), now]);
    await reload();
    return SEED.length;
  }

  // The list with each code's cost lines (the page).
  async function list() {
    const idx = await index();
    const counts = Object.fromEntries((await query("SELECT charge_code, COUNT(*)::int AS n FROM shipment_cost_lines GROUP BY charge_code")).map(r => [r.charge_code, Number(r.n)]));
    return idx.rows.map(r => ({ ...r, lines: counts[r.name] || 0 }));
  }

  // A new or changed code. → { result } | { fail }
  const fail = (status, error) => ({ fail: { status, body: { error } } });
  async function validate(body, existing = null) {
    const idx = await index();
    const code = existing ? existing.code : upper(body.code);
    const name = norm(body.name ?? existing?.name);
    const sides = body.sides ?? existing?.sides ?? "both";
    const aliases = [...new Set((Array.isArray(body.aliases) ? body.aliases : existing?.aliases || []).map(norm).filter(Boolean))];
    if (!existing && !CODE_RE.test(code)) return fail(400, "The code is 1 to 12 capital letters, digits or -");
    if (!existing && idx.byKey.get(code)) return fail(409, `${code} is already ${idx.byKey.get(code).via === "code" ? "a code" : `an alias of ${idx.byKey.get(code).row.name}`}`);
    if (!name || name.length > 60) return fail(400, "The name is 1 to 60 characters");
    const sameName = idx.byName.get(name.toLowerCase());
    if (sameName && sameName.code !== code) return fail(409, `${sameName.name} is already ${sameName.code}'s name`);
    if (!SIDES.includes(sides)) return fail(400, "sides is both, BUY or SELL");
    for (const a of aliases) {
      const hit = idx.byKey.get(upper(a)), named = idx.byName.get(a.toLowerCase());
      if ((hit && hit.row.code !== code) || (named && named.code !== code)) return fail(409, `${a} already belongs to ${(hit?.row || named).name}`);
      if (upper(a) === code || a.toLowerCase() === name.toLowerCase()) return fail(400, `${a} is this code's own code or name`);
    }
    // Cost lines, Charge Defaults and GL mappings key by the name (pre-release audit TKT-T391WX, A4: only cost lines were counted).
    if (existing && name !== existing.name) {
      const [u] = await query(`SELECT (SELECT COUNT(*) FROM shipment_cost_lines WHERE charge_code=$1)::int AS lines,
        (SELECT COUNT(*) FROM charge_default_lines WHERE charge_code=$1)::int AS defaults,
        (SELECT COUNT(*) FROM gl_account_mappings WHERE charge_code=$1)::int AS mappings`, [existing.name]);
      const uses = [[u.lines, "cost line"], [u.defaults, "Charge Default line"], [u.mappings, "GL mapping"]].filter(([n]) => Number(n) > 0)
        .map(([n, what]) => `${n} ${what}${Number(n) === 1 ? "" : "s"}`);
      if (uses.length) return fail(409, `The name ${existing.name} is used by ${uses.join(", ")}: it can't be renamed (retire it and add another)`);
    }
    return { code, name, sides, aliases };
  }
  async function create(body, actor = "") {
    const v = await validate(body);
    if (v.fail) return v;
    await query("INSERT INTO charge_codes (code, name, sides, grp, aliases, created_at, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [v.code, v.name, v.sides, norm(body.group).slice(0, 40), JSON.stringify(v.aliases), new Date().toISOString(), actor]);
    await reload();
    // Lines that already carry the new name were off the list until now: their shipments are checked again (phase 5, §8.74).
    ctx.validationIssues?.dependantsChanged("charge_code", [v.name], { key: v.code, label: v.name, text: `Charge code ${v.name} was added to the list`, by: actor });
    return { result: (await list()).find(r => r.code === v.code) };
  }
  async function update(code, body, actor = "") {
    const idx = await index();
    const existing = idx.rows.find(r => r.code === code);
    if (!existing) return fail(404, "Charge code not found");
    const v = await validate(body, existing);
    if (v.fail) return v;
    // `active` (the switch) or `retired` (as before).
    const retired = body.active !== undefined ? !body.active : body.retired === undefined ? existing.retired : !!body.retired;
    if (retired && !existing.retired && idx.other?.code === code) return fail(409, OTHER_STAYS);
    await query(`UPDATE charge_codes SET name=$1, sides=$2, grp=$3, aliases=$4, retired_at=$5, updated_at=$6, updated_by=$7 WHERE code=$8`,
      [v.name, v.sides, body.group === undefined ? existing.group : norm(body.group).slice(0, 40), JSON.stringify(v.aliases),
       retired ? (existing.retiredAt || new Date().toISOString()) : null, new Date().toISOString(), actor, code]);
    await reload();
    // The shipments with lines under its names (old and new, aliases included) are checked again in the background (validation
    // phase 5, §8.74): a new name lines already carry puts them on the list. Retiring keeps lines valid (isListed), so it raises none.
    const what = retired && !existing.retired ? "switched off" : !retired && existing.retired ? "switched on again" : "changed";
    ctx.validationIssues?.dependantsChanged("charge_code", [existing.name, v.name, ...(existing.aliases || []), ...(v.aliases || [])],
      { key: code, label: v.name, text: `Charge code ${v.name} was ${what}`, by: actor });
    return { result: (await list()).find(r => r.code === code) };
  }
  // Removed only while nothing names it (else it is retired).
  async function remove(code) {
    const idx = await index();
    const row = idx.rows.find(r => r.code === code);
    if (!row) return fail(404, "Charge code not found");
    if (idx.other?.code === code) return fail(409, OTHER_STAYS);
    const [{ n }] = await query(`SELECT (SELECT COUNT(*) FROM shipment_cost_lines WHERE charge_code=$1) + (SELECT COUNT(*) FROM charge_default_lines WHERE charge_code=$1)
      + (SELECT COUNT(*) FROM gl_account_mappings WHERE charge_code=$1) AS n`, [row.name]);
    if (Number(n) > 0) return fail(409, `${row.name} is in use (${n}): switch it off instead`);
    await query("DELETE FROM charge_codes WHERE code=$1", [code]);
    await reload();
    return { result: { removed: code } };
  }

  // The names on cost lines that aren't on the list (the Names to correct report).
  async function namesToCorrect() {
    const idx = await index();
    const rows = await query(`SELECT l.charge_code AS name, COUNT(*)::int AS lines, COUNT(DISTINCT l.shipment_id)::int AS shipments,
        SUM(CASE WHEN l.status='posted' THEN 1 ELSE 0 END)::int AS posted FROM shipment_cost_lines l GROUP BY l.charge_code`);
    const off = rows.filter(r => !isListed(idx, r.name));
    const invoiced = await invoicedLineIds();
    const lineIds = off.length ? await query(`SELECT id, charge_code FROM shipment_cost_lines WHERE charge_code IN (${off.map((_, i) => `$${i + 1}`).join(",")})`, off.map(r => r.name)) : [];
    const onInvoice = {};
    for (const l of lineIds) if (invoiced.has(l.id)) onInvoice[l.charge_code] = (onInvoice[l.charge_code] || 0) + 1;
    return off.map(r => ({ name: r.name, lines: Number(r.lines), shipments: Number(r.shipments), posted: Number(r.posted), onInvoice: onInvoice[r.name] || 0, ...describe(idx, r.name) }))
      .sort((a, b) => b.lines - a.lines || a.name.localeCompare(b.name));
  }
  // The shipments with lines under one off-list name (the report's expanded row; the caller filters by access).
  async function shipmentsWith(name) {
    return query(`SELECT s.id, s.pol, s.pod, s.carrier_code, s.status, COUNT(l.id)::int AS lines,
        SUM(CASE WHEN l.type='BUY' THEN 1 ELSE 0 END)::int AS buy_lines, SUM(CASE WHEN l.type='SELL' THEN 1 ELSE 0 END)::int AS sell_lines
      FROM shipment_cost_lines l JOIN shipments s ON s.id = l.shipment_id
      WHERE l.charge_code=$1 GROUP BY s.id, s.pol, s.pod, s.carrier_code, s.status ORDER BY s.id`, [norm(name)]);
  }
  // The cost line ids on a confirmed FR01/FR02/CN01 (source_cost_line_ids).
  async function invoicedLineIds(shipmentId = null) {
    const docs = await query(`SELECT source_cost_line_ids FROM shipment_documents WHERE doc_type IN ('FR01','FR02','CN01') AND status='confirmed'${shipmentId ? " AND shipment_id=$1" : ""}`,
      shipmentId ? [shipmentId] : []);
    const ids = new Set();
    for (const d of docs) { try { for (const id of JSON.parse(d.source_cost_line_ids || "[]")) ids.add(id); } catch { /* not a list */ } }
    return ids;
  }

  // For the routes: what a person typed, a carrier's code, the off-list names among some lines.
  const checkTypedAsync = async (text, opts) => checkTyped(await index(), text, opts);
  const fromCarrierCodeAsync = async code => fromCarrierCode(await index(), code);
  const offList = async lines => { const idx = await index(); return lines.filter(l => !isListed(idx, l.charge_code)); };
  const suggestAsync = async (name, opts) => suggestFor(await index(), name, opts);

  return { SEED, index, invalidate, reload, seed, list, create, update, remove, namesToCorrect, shipmentsWith, invoicedLineIds,
    checkTyped: checkTypedAsync, fromCarrierCode: fromCarrierCodeAsync, offList, suggestFor: suggestAsync, isListed: async n => isListed(await index(), n) };
};
Object.assign(module.exports, { SEED, SIDES, indexOf, isListed, checkTyped, fromCarrierCode, suggestFor, describe, looksLikeTest, needNames, mapRow });
