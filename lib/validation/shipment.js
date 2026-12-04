"use strict";
// One rule set for a shipment record (validation phase 2a, TKT-VP6HMB, epic TKT-H2C02L; plan
// ~/.claude/plans/cargodesk-validation-constant.md). The user's rule (2026-11-05): "the validation / re-validation must be
// a constant throughout the app": an edit runs exactly the creation rules, on every path. Their answers (2026-12-03/04):
//   A) the fields the New Shipment form requires are required on every path (shipper, consignee, principal, Incoterm,
//      commodity, and for Central a contract);
//   B) an ETA before the ETD is refused, and a cargo-ready date after the ETD on create (an edit already reacts to it by
//      unlinking the booked schedule and contract, routes/shipments.js);
//   the save rule: a FIX ALWAYS GOES THROUGH. A save is refused if it adds a problem, or if the shipment already has
//   problems and the save fixes none of them. A new shipment must have none.
// Pure: the caller looks up the record's offices. The value lists (contract type, status, B/L release types) are checked
// in routes/shipments.js on both paths already.

const PAGE = { route: "Contracts & Schedules", parties: "Parties & Offices", conditions: "Conditions" };
const blank = v => !String(v ?? "").trim();
const day = v => (v ? String(v).slice(0, 10) : "");

// A shipment as the rules read it, from a shipments row (snake_case).
const fromRow = r => ({
  pol: r.pol, pod: r.pod, carrierCode: r.carrier_code, contractType: r.contract_type, contractId: r.contract_id,
  shipperId: r.shipper_id, shipperName: r.shipper_name, consigneeId: r.consignee_id, consigneeName: r.consignee_name,
  principalId: r.principal_id, principalName: r.principal_name, incoterm: r.incoterm, commodityCode: r.commodity_code,
  emoOfficeId: r.emo_office_id, imoOfficeId: r.imo_office_id, etd: r.etd, eta: r.eta, cargoReadyDate: r.cargo_ready_date,
});

const OFFICE_SIDES = [
  ["emoOfficeId", "SE", "export office (EMO)", "an export"],
  ["imoOfficeId", "SI", "import office (IMO)", "an import"],
];

// s: the record (camelCase, as fromRow); mode "create" | "update"; offices: { [id]: { isActive, department, name } } for
// the record's EMO and IMO. → [{ field, rule, page, message }]
function shipmentProblems(s, { mode = "update", offices = {} } = {}) {
  const problems = [];
  const add = (field, rule, page, message) => problems.push({ field, rule, page, message });
  if (blank(s.pol)) add("pol", "required", PAGE.route, "The port of loading is missing");
  if (blank(s.pod)) add("pod", "required", PAGE.route, "The port of discharge is missing");
  if (blank(s.carrierCode)) add("carrierCode", "required", PAGE.route, "The carrier is missing");
  if (blank(s.contractType)) add("contractType", "required", PAGE.conditions, "The contract type is missing");
  if (s.contractType === "Central" && blank(s.contractId))
    add("contractId", "central-contract", PAGE.route, "A Central shipment needs its contract");
  for (const [who, idKey, nameKey] of [["shipper", "shipperId", "shipperName"], ["consignee", "consigneeId", "consigneeName"],
    ["principal", "principalId", "principalName"]])
    if (blank(s[idKey]) && blank(s[nameKey])) add(idKey, "required", PAGE.parties, `The ${who} is missing`);
  if (blank(s.incoterm)) add("incoterm", "required", PAGE.conditions, "The Incoterm is missing");
  if (blank(s.commodityCode)) add("commodityCode", "required", PAGE.conditions, "The commodity is missing");
  for (const [field, dept, label, kind] of OFFICE_SIDES) {
    const id = s[field];
    if (blank(id)) { add(field, "required", PAGE.parties, `The ${label} is missing`); continue; }
    const o = offices[id];
    if (!o) add(field, "office-unknown", PAGE.parties, `The ${label} ${id} doesn't exist`);
    else if (!o.isActive) add(field, "office-inactive", PAGE.parties, `The ${label} ${o.name || id} is no longer active: pick an active one`);
    else if (o.department !== dept) add(field, "office-department", PAGE.parties, `The ${label} must be ${kind} office (${dept}); ${o.name || id} is ${o.department || "neither"}`);
  }
  const etd = day(s.etd), eta = day(s.eta), crd = day(s.cargoReadyDate);
  if (etd && eta && eta < etd) add("eta", "eta-before-etd", PAGE.route, `The ETA (${eta}) is before the ETD (${etd})`);
  if (mode === "create" && crd && etd && crd > etd)
    add("cargoReadyDate", "crd-after-etd", PAGE.route, `The cargo is ready (${crd}) after the ETD (${etd})`);
  return problems;
}

const keyOf = p => `${p.field}:${p.rule}`;

// The save rule. before: the stored shipment's problems ([] on create); after: the saved result's.
// → { ok, added, fixed, remaining }
function saveVerdict(before, after) {
  const had = new Set(before.map(keyOf)), has = new Set(after.map(keyOf));
  const added = after.filter(p => !had.has(keyOf(p)));
  const fixed = before.filter(p => !has.has(keyOf(p)));
  const ok = !added.length && (!after.length || fixed.length > 0);
  return { ok, added, fixed, remaining: after };
}

// The 400 answer: one readable sentence, and the list (each problem marked when this save added it).
function refusal(shipmentId, verdict, { creating = false } = {}) {
  const addedKeys = new Set(verdict.added.map(keyOf));
  const problems = verdict.remaining.map(p => ({ ...p, added: addedKeys.has(keyOf(p)) }));
  const list = ps => ps.map(p => `${p.message} (${p.page})`).join("; ");
  const error = creating ? `The shipment can't be saved: ${list(problems)}`
    : verdict.added.length ? `This change can't be saved: ${list(verdict.added)}`
    : `${shipmentId} has ${problems.length === 1 ? "a problem" : `${problems.length} problems`} to fix first (a save that fixes one goes through): ${list(problems)}`;
  return { code: "VALIDATION", error, problems };
}

// The offices a record names, as shipmentProblems reads them. query: (sql, params) → rows.
async function officesOf(query, ...records) {
  const ids = [...new Set(records.flatMap(r => [r.emoOfficeId, r.imoOfficeId]).filter(id => !blank(id)))];
  if (!ids.length) return {};
  const rows = await query(`SELECT id, name, department, is_active FROM offices WHERE id IN (${ids.map((_, i) => `$${i + 1}`).join(",")})`, ids);
  return Object.fromEntries(rows.map(o => [o.id, { name: o.name, department: o.department, isActive: !!o.is_active }]));
}

module.exports = { PAGE, fromRow, shipmentProblems, saveVerdict, refusal, officesOf, keyOf };
