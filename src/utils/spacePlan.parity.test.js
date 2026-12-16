import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import * as browser from "./spacePlan";

// A configuration's space (TKT-PH7H6Y): the server works out every figure (lib/space-plan.js) and the form and the dashboards
// work them out again in the browser. Both must give the same planner, the same overbooking and the same space per week.
const server = createRequire(import.meta.url)("../../lib/space-plan.js");

const PLANS = [
  { from: "2026-09-07", to: "2026-10-11", teu: 40 },                                          // 5 whole weeks
  { from: "2026-09-07", to: "2026-10-11", teu: 41 },                                          // remainder to the first week
  { from: "2026-09-09", to: "2026-10-08", teu: 40 },                                          // part weeks at both ends
  { from: "2026-09-07", to: "2026-10-11", teu: 10, reading: "week" },                         // the same figure every week
  { from: "2026-09-07", to: "2026-10-11", teu: 40, overbookMode: "pct", overbookValue: 10 },
  { from: "2026-09-07", to: "2026-10-11", teu: 40, overbookMode: "teu", overbookValue: 6 },
  { from: "2026-09-07", to: "2026-10-11", teu: 10, reading: "week", overbookMode: "teu", overbookValue: 2 },
  { from: "2026-09-07", to: "2026-10-11", teu: 40, weeks: { "2026-09-07": 12, "2026-09-14": "" } },
  { from: "2026-09-07", to: "2026-10-11", teu: 40, overbookMode: "pct", overbookValue: 10, weeks: { "2026-09-07": 20, "2026-09-14": 20 } },
  { from: "2026-10-11", to: "2026-09-07", teu: 40 },                                          // dates the wrong way round
  { from: "", to: "", teu: 40 },
];

const CONFIGS = [
  { spaceBasis: "period", allocatedTEU: 140, effectiveDate: "2026-09-01", endDate: "2026-11-30" },
  { spaceBasis: "period", allocatedTEU: 140, overbookMode: "pct", overbookValue: 10, effectiveDate: "2026-09-01", endDate: "2026-11-30" },
  { spaceBasis: "period", allocatedTEU: 140, overbookMode: "teu", overbookValue: 6, effectiveDate: "2026-09-01", endDate: "2026-11-30" },
  { spaceBasis: "week", weekReading: "period", allocatedTEU: 40, effectiveDate: "2026-09-07", endDate: "2026-10-11",
    plannedWeeks: { "2026-09-07": 9, "2026-09-14": 8, "2026-09-21": 8, "2026-09-28": 8, "2026-10-05": 7 } },
  { spaceBasis: "week", weekReading: "week", allocatedTEU: 10, overbookMode: "teu", overbookValue: 2, effectiveDate: "2026-09-07", endDate: "2026-10-11",
    plannedWeeks: { "2026-09-07": 12, "2026-09-14": 10, "2026-09-21": 10, "2026-09-28": 10, "2026-10-05": 10 } },
];

describe("Space plan: browser and server agree", () => {
  it.each([[40, 5], [41, 5], [3, 5], [0, 4], [12, 0]])("even shares of %i over %i weeks", (teu, n) => {
    expect(browser.evenShares(teu, n)).toEqual(server.evenShares(teu, n));
  });

  it.each(PLANS.map((p, i) => [i, p]))("plan %i", (_, p) => {
    expect(browser.weekPlan(p)).toEqual(server.weekPlan(p));
  });

  it.each(CONFIGS.map((c, i) => [i, c]))("configuration %i: space per week, period, range, overbooking room and label", (_, c) => {
    for (const m of ["2026-09-07", "2026-09-21", "2026-10-05", "2026-12-07", ""]) expect(browser.spaceOf(c, m)).toBe(server.spaceOf(c, m));
    expect(browser.periodSpaceOf(c)).toBe(server.periodSpaceOf(c));
    for (const [a, b] of [["2026-09-01", "2026-09-30"], ["2026-09-15", "2026-10-31"], ["", ""]]) expect(browser.spaceOverRange(c, a, b)).toBe(server.spaceOverRange(c, a, b));
    expect(browser.overbookRoomOf(c)).toBe(server.overbookRoomOf(c));
    expect(browser.spaceLabel(c)).toBe(server.spaceLabel(c));
  });
});

describe("The planner as the mockup drew it (answers 8 and 11)", () => {
  it("40 confirmed TEU over 5 ISO weeks spread to 8 a week", () => {
    const p = browser.weekPlan({ from: "2026-09-07", to: "2026-10-11", teu: 40 });
    expect(p.shares).toEqual([8, 8, 8, 8, 8]);
    expect([p.confirmed, p.cap, p.total, p.over]).toEqual([40, 40, 40, false]);
  });
  it("a remainder goes to the first weeks; part weeks get a full share", () => {
    expect(browser.weekPlan({ from: "2026-09-07", to: "2026-10-11", teu: 42 }).shares).toEqual([9, 9, 8, 8, 8]);
    const part = browser.weekPlan({ from: "2026-09-09", to: "2026-10-08", teu: 40 });
    expect(part.mondays).toEqual(["2026-09-07", "2026-09-14", "2026-09-21", "2026-09-28", "2026-10-05"]);
  });
  it("read for each week: the same figure every week, the period's confirmed TEU is that times the weeks", () => {
    const p = browser.weekPlan({ from: "2026-09-07", to: "2026-10-11", teu: 10, reading: "week", overbookMode: "teu", overbookValue: 2 });
    expect([p.confirmed, p.overbook, p.cap]).toEqual([50, 10, 60]);
  });
  it("weeks may be planned freely up to confirmed + overbooking; more is over", () => {
    const ok = browser.weekPlan({ from: "2026-09-07", to: "2026-10-11", teu: 40, overbookMode: "pct", overbookValue: 10, weeks: { "2026-09-07": 12 } });
    expect([ok.cap, ok.total, ok.over, ok.edited]).toEqual([44, 44, false, true]);
    const over = browser.weekPlan({ from: "2026-09-07", to: "2026-10-11", teu: 40, overbookMode: "pct", overbookValue: 10, weeks: { "2026-09-07": 13 } });
    expect(over.over).toBe(true);
  });
  it("period space: overbooking is room above the Confirmed TEU; weekly: none on top (planned into the weeks)", () => {
    expect(browser.overbookRoomOf(CONFIGS[1])).toBe(14);
    expect(browser.overbookRoomOf(CONFIGS[2])).toBe(6);
    expect(browser.overbookRoomOf(CONFIGS[4])).toBe(0);
    expect(browser.spaceOf(CONFIGS[4], "2026-09-07")).toBe(12);
  });
});
