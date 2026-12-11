"use strict";
// Re-check on open (validation phase 4, epic TKT-H2C02L; plan ~/.claude/plans/cargodesk-validation-constant.md, design 4):
// today's rules run over a SAVED shipment, so opening its page shows what no longer passes, at the field that holds it
// (the approved phase 0 mockup, screen 2). The same rules the saves use: the shipment's (lib/validation/shipment.js), its
// route's (lib/route-rules.js) and its current sailing's dates (lib/validation/schedule.js). Pure: the caller loads the rows.
//
// → [{ field, rule, page, message, legIndex?, scheduleId? }], page being the sidebar label of the page that fixes it.
// field: the shipment field (pol, shipperId, emoOfficeId…), "route" for a leg rule, "sailing" for the saved sailing.

const { shipmentProblems, PAGE } = require("./shipment");
const { routeProblems } = require("../route-rules");
const { scheduleProblems } = require("./schedule");
const { costLineProblems } = require("./cost-lines");

// shipment: camelCase (shipment.js fromRow); offices: officesOf(); legs: mapped shipment legs in route order; sailing: the
// shipment's current saved sailing (mapSchedule: etd, eta, vesselName, voyageNumber, legs) or null. costLines: its cost lines
// (rows) and chargeIndex: the Charge Codes list's index (K1); names off the list are a problem for Cost Entry (buy lines) and
// one for Invoice Entry (sell lines).
function shipmentCheck({ shipment, offices = {}, legs = [], sailing = null, costLines = [], chargeIndex = null }) {
  const route = routeProblems(legs);
  // The shipment's ETD and ETA come from its legs: a leg's own date problem already says it, once.
  const own = shipmentProblems(shipment, { mode: "update", offices })
    .filter(p => !(p.rule === "eta-before-etd" && route.some(r => r.kind === "dates")));
  const problems = [...own];
  for (const r of route)
    problems.push({ field: "route", rule: `route-${r.kind}`, page: PAGE.route, message: r.message, legIndex: r.legIndex });
  if (sailing) {
    const name = [sailing.vesselName, sailing.voyageNumber].filter(Boolean).join(" / ") || "The saved sailing";
    for (const p of scheduleProblems({ etd: sailing.etd, eta: sailing.eta, legs: sailing.legs }))
      problems.push({ field: "sailing", rule: `sailing-${p.rule}`, page: PAGE.route, message: `${name} · ${p.message}`, scheduleId: sailing.id });
  }
  problems.push(...costLineProblems(costLines, chargeIndex));
  return problems;
}

module.exports = { shipmentCheck };
