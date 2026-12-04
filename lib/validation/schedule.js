"use strict";
// A saved sailing's dates (validation phase 2c, L4, TKT-VP6HMB; the user's answer B, 2026-12-03: an ETA before the ETD is
// refused on every path): the sailing's own and each of its legs'. Saved by Contracts & Schedules (a shipment's copy,
// POST/PUT /api/shipments/:id/schedules) and by the Schedule Generator (a template, POST /api/schedules). A carrier's own
// schedules (OVS, AIS) don't come through here: a carrier's message is never refused.
const day = v => (v ? String(v).slice(0, 10) : "");

// { etd, eta, legs: [{ etd, eta }] } → [{ field, rule, page, message }]
function scheduleProblems({ etd, eta, legs } = {}) {
  const problems = [];
  const check = (dep, arr, where, field) => {
    if (day(dep) && day(arr) && day(arr) < day(dep))
      problems.push({ field, rule: "eta-before-etd", page: "Contracts & Schedules", message: `${where}: the ETA (${day(arr)}) is before the ETD (${day(dep)})` });
  };
  check(etd, eta, "The sailing", "eta");
  (Array.isArray(legs) ? legs : []).forEach((l, i) => check(l?.etd, l?.eta, `Leg ${i + 1}`, `legs.${i}.eta`));
  return problems;
}

// The 400 answer, shaped like the shipment's (lib/validation/shipment.js).
const refusal = problems => ({ code: "VALIDATION", error: `The sailing can't be saved: ${problems.map(p => p.message).join("; ")}`, problems });

module.exports = { scheduleProblems, refusal };
