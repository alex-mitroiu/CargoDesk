"use strict";

// Reason codes (TKT-JD3KC8; phase 2 of the space configuration epic TKT-DSWSBQ, 2026-12-13; ARCHITECTURE.md §8.72). One list
// in Master Data for the reasons a person gives, each assigned to the functions where it can be picked (the user's S2/S8: "the
// reason codes in MDM, and can assign designated functionalities"):
//   steer_against   booking lower than the steering's pick (S2), logged "Booked out of order"
//   steer_without   booking without the steering, from the contract search (S8), logged "Booked without steering"
//   space_skip      skipping a space configuration on a lane with no steering line (D3: the steering's reason replaces it
//                   where a steering line covers the lane)
// A code with needs_note asks a typed note too (Other). Built like the Charge Codes list (the user's answer, 2026-12-13):
// admins and trade managers edit it, a code in use is retired rather than removed. The four space-skip reasons the form had
// (SKIP_REASONS: exhausted, carrier_direct, …) became codes whose names are those values in capitals, so a shipment's stored
// skip reason still reads.

const FUNCTIONS = {
  steer_against: "Booking lower than the steering's pick",
  steer_without: "Booking without the steering",
  space_skip: "Skipping a space configuration (a lane with no steering)",
};
// The words a refusal uses for each function (the last active reason of a kind stays on, 2026-12-21).
const KIND = {
  steer_against: "booking lower than the steering's pick",
  steer_without: "booking without the steering",
  space_skip: "skipping a space configuration",
};
const STEER = ["steer_against", "steer_without"];
const SEED = [
  ["CUSTOMER_CARRIER", "The customer asked for another carrier", STEER, false],
  ["TRANSIT_TIME", "Transit time", STEER, false],
  ["PRICE", "Price", STEER, false],
  ["STEERED_REJECTED", "The steered carriers rejected it", STEER, false],
  ["NO_EQUIPMENT", "No equipment on the steered carriers", STEER, false],
  ["EXHAUSTED", "Allocation exhausted", ["space_skip"], false],
  ["CARRIER_DIRECT", "Carrier-direct booking", ["space_skip"], false],
  ["CUSTOMER_REQUEST", "Customer request", ["space_skip"], false],
  ["OPERATIONAL_EXCEPTION", "Operational exception", ["space_skip"], false],
  ["OTHER", "Other", [...STEER, "space_skip"], true],
];
const CODE = /^[A-Z][A-Z0-9_]{1,29}$/;

module.exports = function createReasonCodes(ctx) {
  const { query } = ctx;
  const parse = s => { try { const v = JSON.parse(s || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
  // active: switched on (2026-12-21, "activate or deactivate them … without having to delete them"); retiredAt = inactive since.
  const map = r => ({ code: r.code, label: r.label, functions: parse(r.functions).filter(f => FUNCTIONS[f]), needsNote: !!r.needs_note,
    sort: Number(r.sort) || 0, active: !r.retired_at, retiredAt: r.retired_at || null, uses: r.uses == null ? undefined : Number(r.uses) || 0 });
  const usesSql = `(SELECT COUNT(*) FROM shipments s WHERE s.steering_reason_code = rc.code OR UPPER(COALESCE(s.space_skip_reason,'')) = rc.code)::int`;

  async function seed() {
    const [{ n }] = await query("SELECT COUNT(*)::int AS n FROM reason_codes");
    if (n) return 0;
    const now = new Date().toISOString();
    for (const [i, [code, label, fns, note]] of SEED.entries())
      await query("INSERT INTO reason_codes (code, label, functions, needs_note, sort, created_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",
        [code, label, JSON.stringify(fns), note, (i + 1) * 10, now]);
    return SEED.length;
  }

  // fn: only the codes for that function; all: retired ones too (the Master Data page).
  async function list({ fn = "", all = false } = {}) {
    const rows = (await query(`SELECT rc.*, ${usesSql} AS uses FROM reason_codes rc ORDER BY rc.sort, rc.label`)).map(map);
    return rows.filter(r => (all || !r.retiredAt) && (!fn || r.functions.includes(fn)));
  }

  function validate(b, existing) {
    const label = String(b.label ?? existing?.label ?? "").trim();
    if (!label) return "The reason needs its words";
    if (label.length > 120) return "Keep the reason under 120 characters";
    const fns = Array.isArray(b.functions) ? [...new Set(b.functions.map(String))] : existing?.functions || [];
    const bad = fns.filter(f => !FUNCTIONS[f]);
    if (bad.length) return `Unknown function${bad.length === 1 ? "" : "s"}: ${bad.join(", ")} (${Object.keys(FUNCTIONS).join(", ")})`;
    if (!fns.length) return "Pick at least one place the reason can be given";
    return { label, functions: fns, needsNote: b.needsNote === undefined ? !!existing?.needsNote : !!b.needsNote,
      sort: b.sort === undefined ? existing?.sort ?? 0 : Number(b.sort) || 0 };
  }
  const fail = (status, error) => ({ fail: { status, body: { error } } });
  const one = async code => (await query(`SELECT rc.*, ${usesSql} AS uses FROM reason_codes rc WHERE rc.code=$1`, [code])).map(map)[0] || null;

  async function create(b, actor = "") {
    const code = String(b.code || "").trim().toUpperCase();
    if (!CODE.test(code)) return fail(400, "A code is 2–30 capitals, digits or _ and starts with a letter (e.g. TRANSIT_TIME)");
    if (await one(code)) return fail(409, `${code} is already on the list`);
    const v = validate(b);
    if (typeof v === "string") return fail(400, v);
    const [{ m }] = await query("SELECT COALESCE(MAX(sort),0)::int AS m FROM reason_codes");
    await query("INSERT INTO reason_codes (code, label, functions, needs_note, sort, created_at, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [code, v.label, JSON.stringify(v.functions), v.needsNote, b.sort === undefined ? m + 10 : v.sort, new Date().toISOString(), actor]);
    return { result: await one(code) };
  }

  // The last active reason of a kind stays on (decided 2026-12-21): with none left, the contract lookup's Confirm, booking against
  // the steering or leaving it would wait for a reason no one can give. after: the code as it would be ({ functions, active }), or
  // null when it is removed. → the refusal's words, or "".
  async function lastOfKind(existing, after) {
    if (!existing.active) return "";
    const others = (await list({ all: true })).filter(r => r.code !== existing.code && r.active);
    for (const f of existing.functions) {
      if (after && after.active && after.functions.includes(f)) continue;
      if (!others.some(r => r.functions.includes(f)))
        return `Keep at least one active reason for ${KIND[f]}: ${existing.label} is the last one. Switch another on first.`;
    }
    return "";
  }

  async function update(code, b, actor = "") {
    const existing = await one(code);
    if (!existing) return fail(404, `${code} isn't on the list`);
    const v = validate(b, existing);
    if (typeof v === "string") return fail(400, v);
    // `active` (the switch) or `retired` (as before); a code switched off keeps the date it was.
    const off = b.active !== undefined ? !b.active : b.retired !== undefined ? !!b.retired : !existing.active;
    const last = await lastOfKind(existing, { functions: v.functions, active: !off });
    if (last) return fail(409, last);
    const retired = off ? existing.retiredAt || new Date().toISOString() : null;
    await query("UPDATE reason_codes SET label=$1, functions=$2, needs_note=$3, sort=$4, retired_at=$5, updated_at=$6, updated_by=$7 WHERE code=$8",
      [v.label, JSON.stringify(v.functions), v.needsNote, v.sort, retired, new Date().toISOString(), actor, code]);
    return { result: await one(code) };
  }

  async function remove(code) {
    const existing = await one(code);
    if (!existing) return fail(404, `${code} isn't on the list`);
    if (existing.uses) return fail(409, `${code} is the reason on ${existing.uses} shipment${existing.uses === 1 ? "" : "s"}: switch it off instead`);
    const last = await lastOfKind(existing, null);
    if (last) return fail(409, last);
    await query("DELETE FROM reason_codes WHERE code=$1", [code]);
    return { result: { removed: code } };
  }

  // A reason given for a function: { code, label, text } (text = the label, with the note after Other) or { error }.
  async function check(fn, code, note = "") {
    const c = String(code || "").trim().toUpperCase();
    if (!c) return { error: "Pick a reason" };
    const r = await one(c);
    if (!r || r.retiredAt) return { error: `${c} isn't a reason that can be given` };
    if (!r.functions.includes(fn)) return { error: `"${r.label}" isn't a reason for ${FUNCTIONS[fn].toLowerCase()}` };
    const n = String(note || "").trim().slice(0, 400);
    if (r.needsNote && n.length < 3) return { error: `"${r.label}" needs a few words on what happened` };
    return { code: c, label: r.label, text: r.needsNote ? `${r.label}: ${n}` : r.label };
  }

  return { FUNCTIONS, seed, list, create, update, remove, check };
};
module.exports.FUNCTIONS = FUNCTIONS;
module.exports.SEED = SEED;
