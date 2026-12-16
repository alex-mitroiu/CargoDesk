import { describe, it, expect } from "vitest";
import { contractLines, loopsOf, lineOnLoop, commodityCodesOf, findClashes, periodProblems, periodDays, nextFreePeriod, overlappingConfigs,
  fixedPorts, accountOf, notNamedAccount, scopeKeys, clashLabel, defaultsFor, routingProblems } from "./spaceConfigRules";

const leg = (routingId, legOrder, pol, pod, vesselService = "") => ({ routingId, legOrder, pol, pod, vesselService, polLocType: "Terminal", podLocType: "Terminal" });
// Your VNVUT example: one reference, two lines, loops TPX (both) and PN3 (Long Beach only).
const contract = {
  id: "CNTR-EX", commodityTypes: "9999,002001",
  routings: [{ id: "R-LGB", name: "" }, { id: "R-SAV", name: "" }],
  legs: [leg("R-LGB", 0, "VNVUT", "USLGB", "TPX"), leg("R-LGB", 1, "VNVUT", "USLGB", "PN3"), leg("R-SAV", 2, "VNVUT", "USSAV", "TPX")],
};
const cfg = (id, extra) => ({ id, contractId: "CNTR-EX", effectiveDate: "2026-10-01", endDate: "2026-10-31", loopCode: "TPX", customerId: "", commodityCode: "9999", routingIds: ["R-LGB"], ...extra });

describe("contractLines / loops", () => {
  it("builds one entry per routing line with its chain and loops", () => {
    const lines = contractLines({ ...contract, legs: [leg("R-LGB", 0, "VNVUT", "USLGB", "TPX"), leg("R-SAV", 1, "VNVUT", "USSAV", "TPX")] });
    expect(lines.map(l => [l.id, l.label, l.loops])).toEqual([["R-LGB", "VNVUT → USLGB", ["TPX"]], ["R-SAV", "VNVUT → USSAV", ["TPX"]]]);
  });
  it("collects every loop and lets a line with no loop code go with any loop", () => {
    const lines = [{ loops: ["TPX", "PN3"] }, { loops: ["TPX"] }, { loops: [] }];
    expect(loopsOf(lines)).toEqual(["TPX", "PN3"]);
    expect(lineOnLoop(lines[1], "PN3")).toBe(false);
    expect(lineOnLoop(lines[2], "PN3")).toBe(true);
  });
  it("reads the contract's commodity codes, FAK when none", () => {
    expect(commodityCodesOf(contract)).toEqual(["9999", "002001"]);
    expect(commodityCodesOf({ commodityTypes: "" })).toEqual(["9999"]);
  });
});

describe("findClashes — duplicates are per routing line", () => {
  const configs = [cfg("ALC-1"), cfg("ALC-2", { customerId: "CUS-ACME" }), cfg("ALC-3", { loopCode: "PN3" })];
  const base = { contractId: "CNTR-EX", loopCode: "TPX", customerId: "", commodityCode: "9999", from: "2026-10-01", to: "2026-10-31" };
  it("a separate configuration for another line of the same reference is fine", () => {
    expect(findClashes(configs, { ...base, routingIds: ["R-SAV"] })).toEqual([]);
  });
  it("the same line with the same loop, customer and commodity clashes", () => {
    expect(findClashes(configs, { ...base, routingIds: ["R-LGB", "R-SAV"] }).map(c => [c.routingId, c.config.id])).toEqual([["R-LGB", "ALC-1"]]);
  });
  it("another customer, loop or commodity doesn't clash", () => {
    expect(findClashes(configs, { ...base, routingIds: ["R-LGB"], customerId: "CUS-OTHER" })).toEqual([]);
    expect(findClashes(configs, { ...base, routingIds: ["R-LGB"], loopCode: "XYZ" })).toEqual([]);
    expect(findClashes(configs, { ...base, routingIds: ["R-LGB"], commodityCode: "002001" })).toEqual([]);
  });
  it("a period that doesn't overlap doesn't clash, and editing a configuration ignores itself", () => {
    expect(findClashes(configs, { ...base, routingIds: ["R-LGB"], from: "2026-11-01", to: "2026-11-30" })).toEqual([]);
    expect(findClashes(configs, { ...base, routingIds: ["R-LGB"], excludeId: "ALC-1" })).toEqual([]);
  });
  it("lists the configurations overlapping a period", () => {
    expect(overlappingConfigs(configs, { contractId: "CNTR-EX", from: "2026-10-15", to: "2026-11-15", excludeId: "ALC-3" }).map(c => c.id)).toEqual(["ALC-1", "ALC-2"]);
  });
});

describe("contract first (TKT-PH7H6Y): services, added routings, open contracts", () => {
  const base = { contractId: "CNTR-EX", customerId: "", commodityCode: "9999", from: "2026-10-01", to: "2026-10-31" };
  it("All ('') overlaps every service; two different services don't", () => {
    const configs = [cfg("ALC-ALL", { loopCode: "" })];
    expect(findClashes(configs, { ...base, routingIds: ["R-LGB"], loopCode: "PN3" }).map(c => c.config.id)).toEqual(["ALC-ALL"]);
    expect(findClashes([cfg("ALC-PN3", { loopCode: "PN3" })], { ...base, routingIds: ["R-LGB"], loopCode: "" }).map(c => c.config.id)).toEqual(["ALC-PN3"]);
    expect(findClashes([cfg("ALC-PN3", { loopCode: "PN3" })], { ...base, routingIds: ["R-LGB"], loopCode: "TPX" })).toEqual([]);
  });
  it("an added routing clashes by its pair; an open contract by its POL/POD", () => {
    const added = [cfg("ALC-OWN", { routingIds: [], ownRoutings: [{ id: "ARTG-1", pol: "DEHAM", pod: "USNYC" }] })];
    const hit = findClashes(added, { ...base, loopCode: "TPX", ownRoutings: [{ pol: "deham", pod: "usnyc" }] });
    expect(hit.map(c => [c.config.id, c.key])).toEqual([["ALC-OWN", "pair:DEHAM>USNYC"]]);
    expect(clashLabel(hit[0].key)).toBe("DEHAM → USNYC");
    const open = [cfg("ALC-OPEN", { routingIds: [], pol: "NLRTM", pod: "USNYC" })];
    expect(findClashes(open, { ...base, loopCode: "TPX", pol: "NLRTM", pod: "USNYC" }).length).toBe(1);
    expect(findClashes(open, { ...base, loopCode: "TPX", pol: "DEHAM", pod: "USNYC" })).toEqual([]);
    expect(scopeKeys({ routingIds: [], ownRoutings: [], pol: "", pod: "" })).toEqual([]);
  });
  it("the ticked lines fix POL and POD when they all have them", () => {
    const lines = contractLines(contract);
    expect(fixedPorts(lines, ["R-LGB"])).toEqual({ pol: ["VNVUT"], pod: ["USLGB"] });
    expect(fixedPorts(lines, ["R-LGB", "R-SAV"])).toEqual({ pol: ["VNVUT"], pod: ["USLGB", "USSAV"] });
    expect(fixedPorts(lines, [])).toEqual({ pol: null, pod: null });
  });
  it("the named account: by ID, by name only, none; another customer is noted", () => {
    expect(accountOf({ namedAccount: "Orient", namedAccountId: "CUS-1" })).toEqual({ kind: "id", id: "CUS-1", name: "Orient" });
    expect(accountOf({ namedAccount: "Orient" }).kind).toBe("noid");
    expect(accountOf({}).kind).toBe("none");
    expect(notNamedAccount({ id: "CUS-2", name: "Gulf" }, { namedAccount: "Orient", namedAccountId: "CUS-1" })).toBe(true);
    expect(notNamedAccount({ id: "CUS-1", name: "Orient" }, { namedAccount: "Orient", namedAccountId: "CUS-1" })).toBe(false);
    expect(notNamedAccount({ id: "CUS-9", name: "orient " }, { namedAccount: "Orient" })).toBe(false);
    expect(notNamedAccount(null, { namedAccount: "Orient" })).toBe(false);
    expect(notNamedAccount({ id: "CUS-2", name: "Gulf" }, {})).toBe(false);
  });
  it("a picked contract starts after its last configuration, to the month's end, with that configuration's TEU", () => {
    const c = { validFrom: "2026-01-01", validTo: "2026-12-15" };
    expect(defaultsFor(c, [{ endDate: "2026-11-30", allocatedTEU: 140 }, { endDate: "2026-09-30", allocatedTEU: 80 }], "2026-10-10"))
      .toEqual({ from: "2026-12-01", to: "2026-12-15", teu: "140" });
    expect(defaultsFor(c, [], "2026-10-10")).toEqual({ from: "2026-10-10", to: "2026-10-31", teu: "" });
    expect(defaultsFor({ validFrom: "2027-02-01", validTo: "2027-12-31" }, [], "2026-10-10")).toEqual({ from: "2027-02-01", to: "2027-02-28", teu: "" });
  });
  it("Add a routing: checked as typed", () => {
    const lines = contractLines(contract);
    const opts = { lines, own: [{ pol: "DEHAM", pod: "USNYC" }], knownPort: c => c !== "QQ999", linked: c => (c === "USSAV" ? ["USCHS"] : c === "USCHS" ? ["USSAV"] : []) };
    expect(routingProblems({ pol: "XX", pod: "" }, opts).pol).toMatch(/five letters or digits/);
    expect(routingProblems({ pol: "NLRTM", pod: "QQ999" }, opts).pod).toMatch(/Port Locations/);
    expect(routingProblems({ pol: "VNVUT", pod: "VNVUT" }, opts).pair).toMatch(/same port/);
    expect(routingProblems({ pol: "vnvut", pod: "ussav" }, opts).pair).toMatch(/already a routing line/);
    expect(routingProblems({ pol: "DEHAM", pod: "USNYC" }, opts).pair).toMatch(/already added/);
    expect(routingProblems({ pol: "DEHAM", pod: "USNYC" }, { ...opts, editing: 0 }).pair).toBe("");
    expect(routingProblems({ pol: "VNVUT", pod: "USCHS" }, opts).warning).toMatch(/through linked ports/);
  });
});

describe("periods", () => {
  it("counts days inclusively", () => {
    expect(periodDays("2026-10-01", "2026-10-31")).toBe(31);
  });
  it("flags a period outside the contract's validity, and sets no length limit (dropped 2026-10-09, TKT-3WX973)", () => {
    expect(periodProblems({ from: "2026-12-15", to: "2027-01-15", validFrom: "2026-10-01", validTo: "2026-12-31" })[0]).toMatch(/inside the contract/);
    expect(periodProblems({ from: "2026-01-01", to: "2026-06-30" })).toEqual([]);
    expect(periodProblems({ from: "2026-09-01", to: "2026-11-30", validFrom: "2026-01-01", validTo: "2026-12-31" })).toEqual([]); // the four 91-day configs
    expect(periodProblems({ from: "2026-10-01", to: "2026-10-31", validFrom: "2026-10-01", validTo: "2026-12-31" })).toEqual([]);
  });
  it("proposes the month after the last clashing configuration, within the contract", () => {
    const configs = [cfg("ALC-1")];
    expect(nextFreePeriod(configs, { contractId: "CNTR-EX", routingIds: ["R-LGB"], loopCode: "TPX", customerId: "", commodityCode: "9999", validFrom: "2026-10-01", validTo: "2026-12-31" }))
      .toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(nextFreePeriod([cfg("ALC-9", { endDate: "2026-12-31" })], { contractId: "CNTR-EX", routingIds: ["R-LGB"], loopCode: "TPX", customerId: "", commodityCode: "9999", validTo: "2026-12-31" }))
      .toBeNull();
  });
});
