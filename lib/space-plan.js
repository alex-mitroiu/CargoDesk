"use strict";

// A space configuration's space: its Confirmed TEU, its overbooking and, allocated by ISO week, the planner's TEU per week
// (space configuration rework, TKT-PH7H6Y, mockup 5HKaMydV answers 8 and 11, 2026-12-11). The one reader of how much space a
// configuration has for a week or for its period: the server's figures (routes/allocations.js), the space badge, the holds
// and Where to book go through it, and src/utils/spacePlan.js is its identical copy for the screens (spacePlan.parity.test.js).
//
// Allocated by Period: the Confirmed TEU is for the whole period; an overbooking adds room above it.
// Allocated by ISO week: the Confirmed TEU is read for the whole period, spread evenly over its ISO weeks (whole TEU, the
// remainder to the first weeks), or as the same figure every week. A week only partly in the period gets a full share. The
// trade may then change any week, as long as the weeks add up to no more than the confirmed TEU plus the overbooking: the
// overbooking is planned INTO the weeks (answer 11), so nothing is added on top of a week's TEU.

const { mondaysBetween } = require("./iso-week");

const whole = v => Math.max(0, Math.round(Number(v) || 0));
const OVERBOOK_MODES = ["", "pct", "teu"];
const WEEK_READINGS = ["period", "week"];

// Even shares of `teu` over `n` weeks: whole TEU, the remainder to the first weeks.
function evenShares(teu, n) {
  const t = whole(teu);
  if (!(n > 0)) return [];
  return Array.from({ length: n }, (_, i) => Math.floor(t / n) + (i < t % n ? 1 : 0));
}

// The overbooking in TEU: a percentage of the confirmed TEU (rounded) or TEU on top; 0 when off. `confirmed` is the period's
// confirmed TEU. TEU on top is for the period, except for a weekly configuration read "for each week", where it is per week.
function overbookTeu({ mode = "", value = 0, confirmed = 0, weekCount = 1, perWeek = false } = {}) {
  if (mode === "pct") return Math.round(whole(confirmed) * whole(value) / 100);
  if (mode === "teu") return whole(value) * (perWeek ? Math.max(1, weekCount) : 1);
  return 0;
}

// The ISO-week planner. weeks: { 'YYYY-MM-DD' (the Monday): teu } as the trade typed them; a week not typed takes its share.
// Returns the Mondays, each week's share and planned TEU, the confirmed and overbooking TEU of the period, the cap (their sum),
// the planned total, whether it is over the cap, and whether any week was typed differently from its share.
function weekPlan({ from, to, teu, reading = "period", overbookMode = "", overbookValue = 0, weeks = {} } = {}) {
  const mondays = from && to && from <= to ? mondaysBetween(from, to) : [];
  const n = mondays.length, t = whole(teu), perWeek = reading === "week";
  const shares = perWeek ? mondays.map(() => t) : evenShares(t, n);
  const typed = weeks || {};
  const planned = {};
  let total = 0, edited = false;
  mondays.forEach((m, i) => {
    const has = typed[m] != null && String(typed[m]).trim() !== "";
    const v = has ? whole(typed[m]) : shares[i];
    if (has && v !== shares[i]) edited = true;
    planned[m] = v;
    total += v;
  });
  const confirmed = perWeek ? t * n : t;
  const overbook = overbookTeu({ mode: overbookMode, value: overbookValue, confirmed, weekCount: n, perWeek });
  const cap = confirmed + overbook;
  return { mondays, shares, planned, confirmed, overbook, cap, total, over: n > 0 && total > cap, edited };
}

// A configuration as these helpers read it (the API's camelCase): { spaceBasis, allocatedTEU, overbookMode, overbookValue,
// weekReading, effectiveDate, endDate, plannedWeeks: { monday: teu } }.

// Its space for the ISO week starting on `monday` (allocated by ISO week: the planner's TEU, a week outside its plan has none),
// or for the period (allocated by Period: the Confirmed TEU).
function spaceOf(config, monday) {
  if (!config) return 0;
  if (config.spaceBasis !== "week") return whole(config.allocatedTEU);
  const planned = config.plannedWeeks || {};
  return monday && planned[monday] != null ? whole(planned[monday]) : 0;
}

// Its space over the whole period: the Confirmed TEU, or the planned weeks added up.
function periodSpaceOf(config) {
  if (!config) return 0;
  if (config.spaceBasis !== "week") return whole(config.allocatedTEU);
  return Object.values(config.plannedWeeks || {}).reduce((n, v) => n + whole(v), 0);
}

// Its space over the part of a date range inside its period: Period = the whole Confirmed TEU (as the dashboards have always
// counted it), ISO week = the planned TEU of every week of the range in its plan.
function spaceOverRange(config, from, to) {
  if (!config) return 0;
  if (config.spaceBasis !== "week") return whole(config.allocatedTEU);
  const lo = from && from > config.effectiveDate ? from : config.effectiveDate, hi = to && to < config.endDate ? to : config.endDate;
  if (!(lo && hi && lo <= hi)) return 0;
  const planned = config.plannedWeeks || {};
  return mondaysBetween(lo, hi).reduce((n, m) => n + (planned[m] != null ? whole(planned[m]) : 0), 0);
}

// Its overbooking room in TEU above its space: Period = the overbooking on the Confirmed TEU; ISO week = 0 (planned into the
// weeks, answer 11).
function overbookRoomOf(config) {
  if (!config || config.spaceBasis === "week") return 0;
  return overbookTeu({ mode: config.overbookMode, value: config.overbookValue, confirmed: config.allocatedTEU });
}

// "140 TEU", "140 TEU + 10 %", "140 TEU + 6 TEU", "by ISO week" — the configuration's space in a few words.
function spaceLabel(config) {
  if (!config) return "";
  const ob = config.overbookMode === "pct" ? ` + ${whole(config.overbookValue)} %` : config.overbookMode === "teu" ? ` + ${whole(config.overbookValue)} TEU` : "";
  if (config.spaceBasis === "week") {
    const each = config.weekReading === "week";
    return `${whole(config.allocatedTEU)} TEU${each ? "/wk" : ""}${ob}${ob && each && config.overbookMode === "teu" ? "/wk" : ""} · by ISO week`;
  }
  return `${whole(config.allocatedTEU)} TEU${ob}`;
}

module.exports = { OVERBOOK_MODES, WEEK_READINGS, evenShares, overbookTeu, weekPlan, spaceOf, periodSpaceOf, spaceOverRange, overbookRoomOf, spaceLabel };
