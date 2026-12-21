import { describe, it, expect } from "vitest";
import { buildLookup, roomElsewhere, ratesOf, defaultOpen, routingText, routingCountOf, unfitRoutings, notPrincipal, spaceOf, lineKey } from "./contractLookup";
import { MATCHES, ALLOCS, MAEU, MSCU, MEG_ORIENT, ALC_MAEU, ALC_MEGO, ALC_MEGF, TWO_40HC, PRINCIPAL, STEERING, price } from "../test/contractLookupFixtures";

// The contract lookup's rules (2026-12-21; mockup AEzqoSoE…, the user's three changes and points 1–7 decided). The seeded demo
// contracts on Shanghai → Jebel Ali plus the mockup's CMDU example with two references (src/test/contractLookupFixtures.js).
const build = (over = {}) => buildLookup({ matches: MATCHES, allocs: ALLOCS, containers: TWO_40HC, teu: 4, principal: PRINCIPAL, ...over });
const rec = (m, id) => m.groups.flatMap(g => g.records).find(r => r.id === id);

describe("contract lookup: rows and order", () => {
  it("groups by contract number, a record per contract (its reference), a route line per routing; cheapest first", () => {
    const m = build();
    expect(m.groups.map(g => g.number)).toEqual(["CMDU-2026-MEG-007", "MAEU-2026-GULF-001", "MSCU-2026-MEA-002"]);
    const cmdu = m.groups[0];
    expect(cmdu.records.map(r => r.ref)).toEqual(["MEG-ORIENT", "MEG-FAK"]);
    expect(rec(m, "EX-FAK").lines.map(l => l.name)).toEqual(["via Port Klang", "Direct"]);
    expect(cmdu.best.total).toBe(2705);
    expect(m.bestKey).toBe(lineKey("EX-ORIENT", "EX-R1"));
  });

  it("counts the routings under the contract number: all of them, or how many of them fit", () => {
    const m = build();
    expect(m.groups[0].routingCount).toBe(4);
    expect(m.groups[0].fitCount).toBe(3);
    expect(routingText(m.groups[0].fitCount, m.groups[0].routingCount)).toBe("3 of 4 routings fit");
    expect(routingText(rec(m, "EX-FAK").fitCount, rec(m, "EX-FAK").routingCount)).toBe("2 of 3 routings fit");
    expect(routingText(1, 1)).toBe("1 routing");
    expect(routingText(3, 3)).toBe("3 routings");
    expect(routingCountOf([{ routingId: "" }, { routingId: "" }])).toBe(1);
    expect(unfitRoutings(MEG_ORIENT.legs.concat(rec(m, "EX-FAK").legs), ["EX-R1", "EX-R2", "EX-R3"])).toEqual([{ routingId: "EX-R4", pol: "CNNGB", pod: "AEJEA" }]);
  });

  it("a route line reads its sea legs: POL, the transshipment ports, POD, the services and the days", () => {
    const l = build().lineByKey[lineKey("CNTR-MAEUGULF", "CRTG-MAEUGULF")];
    expect([l.pol, l.vias.map(v => v.code).join(), l.pod]).toEqual(["CNSHA", "SGSIN", "AEJEA"]);
    expect(l.loops).toEqual(["MGX"]);
    expect(l.days).toBe(13);
    expect(l.polName).toBe("Shanghai");
  });

  it("a container type a contract can't price puts it last, with no best rate", () => {
    const priced45 = MATCHES.map(x => x.id === "CNTR-MAEUGULF" || x.id === "CNTR-MSCUMEA"
      ? { ...x, price: { ...price(3130, { missing: ["45HC"] }) } } : x);
    const m = build({ matches: priced45, containers: [...TWO_40HC, { size: "45", type: "HC" }], teu: 6 });
    // The two that can't price the 45HC keep the search's own order between them (MSCU came first).
    expect(m.groups.map(g => g.number)).toEqual(["CMDU-2026-MEG-007", "MSCU-2026-MEA-002", "MAEU-2026-GULF-001"]);
    const maeu = m.groups.find(g => g.number === "MAEU-2026-GULF-001");
    expect(maeu.unpriced).toEqual(["45HC"]);
    expect(maeu.best).toBeNull();
    expect(m.bestKey).toBe(lineKey("EX-ORIENT", "EX-R1"));
  });

  it("with no containers yet: no prices, the search's own order, space shown without judging it", () => {
    const m = build({ matches: MATCHES.map(({ price: _p, ...x }) => x), containers: [], teu: 0 });
    expect(m.groups.map(g => g.number)).toEqual(["MSCU-2026-MEA-002", "MAEU-2026-GULF-001", "CMDU-2026-MEG-007"]);
    expect(m.bestKey).toBe("");
    expect(rec(m, "CNTR-MAEUGULF").space.state).toBe("info");
  });
});

describe("contract lookup: space configurations in the rows (point 1)", () => {
  it("a configuration sits on every routing it covers; its figures are space − confirmed − pending, + the overbooking", () => {
    const m = build();
    expect(rec(m, "CNTR-MAEUGULF").space).toMatchObject({ free: 130, state: "fits" });
    expect(rec(m, "EX-ORIENT").space).toMatchObject({ free: 0, room: 2, state: "past", over: 2 });
    const fak = rec(m, "EX-FAK");
    expect(fak.lines.map(l => l.alloc?.id)).toEqual(["ALC-MEGF", "ALC-MEGF"]);
    expect(rec(m, "CNTR-MSCUMEA").space).toBeNull();
    expect(m.spaceColumn).toBe(true);
  });

  it("the skip reason only when the routing picked has no configuration while another row has room", () => {
    const m = build();
    expect(roomElsewhere(m, lineKey("CNTR-MSCUMEA", "CRTG-MSCUMEA")).map(l => l.alloc.id)).toEqual(["ALC-FQ2PT9", "ALC-MEGF"]);
    expect(roomElsewhere(m, lineKey("CNTR-MAEUGULF", "CRTG-MAEUGULF"))).toEqual([]);
    const full = build({ allocs: [{ ...ALC_MAEU, confirmedTEU: 140 }, ALC_MEGO] });
    expect(roomElsewhere(full, lineKey("CNTR-MSCUMEA", "CRTG-MSCUMEA"))).toEqual([]);
    const unpricedMaeu = build({ matches: MATCHES.map(x => x.id === "CNTR-MAEUGULF" ? { ...x, price: price(0, { missing: ["40HC"] }) } : x), allocs: [ALC_MAEU] });
    expect(roomElsewhere(unpricedMaeu, lineKey("CNTR-MSCUMEA", "CRTG-MSCUMEA"))).toEqual([]);
  });

  it("a full reference suggests another under the same number that fits, with the buy difference for this shipment", () => {
    const m = build();
    const orient = rec(m, "EX-ORIENT");
    expect(orient.suggestion.record.ref).toBe("MEG-FAK");
    expect(orient.suggestion.diff).toBe(60);
    expect(rec(m, "EX-FAK").suggested).toBe(true);
  });

  it("two configurations on one routing: the first that takes the shipment", () => {
    const everyone = { ...ALC_MAEU, id: "ALC-ALL", customerName: "", confirmedTEU: 0 };
    const m = build({ allocs: [{ ...ALC_MAEU, confirmedTEU: 140 }, everyone] });
    expect(rec(m, "CNTR-MAEUGULF").alloc.id).toBe("ALC-ALL");
  });

  it("a configuration whose contract the search didn't return still gets its row", () => {
    const m = build({ matches: [MSCU], allocs: [ALC_MAEU] });
    const r = rec(m, "CNTR-MAEUGULF");
    expect(r.number).toBe("MAEU-2026-GULF-001");
    expect(r.lines[0].orphan.id).toBe("ALC-FQ2PT9");
    expect(r.space.free).toBe(130);
  });

  it("after \"Don't use the steering\": no configuration counted, no Remaining, no skip reason; the steering's ranks shown", () => {
    const m = build({ unsteered: true, steering: STEERING });
    expect(m.spaceColumn).toBe(false);
    expect(m.lines.every(l => !l.alloc)).toBe(true);
    expect(roomElsewhere(m, lineKey("CNTR-MSCUMEA", "CRTG-MSCUMEA"))).toEqual([]);
    expect(m.groups.find(g => g.number === "MAEU-2026-GULF-001").rank).toBe(1);
    expect(m.groups.find(g => g.number === "MSCU-2026-MEA-002").rank).toBe(2);
    expect(rec(m, "EX-ORIENT").suggestion).toBeNull();
  });
});

describe("contract lookup: the other columns", () => {
  it("marks a named account that isn't the shipment's principal (point 7), by id, else by name", () => {
    const m = build();
    expect(rec(m, "CNTR-MSCUMEA").notPrincipal).toBe(true);
    expect(rec(m, "CNTR-MAEUGULF").notPrincipal).toBe(false);
    expect(rec(m, "EX-FAK").notPrincipal).toBe(false);
    expect(notPrincipal("", "Orient Commodities Pte Ltd", { name: "orient commodities pte ltd" })).toBe(false);
    expect(notPrincipal("", "Arabian Gulf Trading", { id: "CUS-ORIENT", name: "Orient Commodities Pte Ltd" })).toBe(true);
    expect(notPrincipal("CUS-AGT", "Arabian Gulf Trading", {})).toBe(false);
  });

  it("Rates USD: the shipment's own types from the price, a range across routings; the contract's rates with no containers (point 2)", () => {
    const m = build();
    expect(ratesOf(rec(m, "EX-FAK"), true)).toEqual([{ type: "40HC", min: 1120, max: 1180, priceAs: "", missing: false }]);
    const reefer = { lines: [{ price: { types: [{ type: "40RF", priceAs: "40HC", oceanUsd: 1250, missing: false }, { type: "45HC", priceAs: "45HC", oceanUsd: null, missing: true }] } }] };
    expect(ratesOf(reefer, true)).toEqual([{ type: "40RF", min: 1250, max: 1250, priceAs: "40HC", missing: false }, { type: "45HC", min: null, max: null, priceAs: "", missing: true }]);
    expect(ratesOf(rec(m, "CNTR-MAEUGULF"), false).map(x => `${x.type}:${x.min}`)).toEqual(["20DC:650", "40DC:1150", "40HC:1250"]);
  });

  it("opens every number when there are few, and the reference with the cheapest routing", () => {
    const keys = defaultOpen(build());
    expect([...keys].filter(k => k.startsWith("g:")).length).toBe(3);
    expect(keys.has("r:EX-ORIENT")).toBe(true);
    expect(keys.has("r:EX-FAK")).toBe(false);
  });

  it("marks the routing the shipment is already on", () => {
    const m = build({ currentSelection: { contractId: "EX-FAK", routingId: "EX-R3", allocationId: "ALC-MEGF" } });
    expect(m.lineByKey[lineKey("EX-FAK", "EX-R3")].current).toBe(true);
    expect(m.groups[0].current).toBe(true);
    expect(defaultOpen(m).has("r:EX-FAK")).toBe(true);
  });

  it("spaceOf: into the overbooking vs past it", () => {
    expect(spaceOf(ALC_MEGO, 2)).toMatchObject({ state: "into", into: 2, over: 0 });
    expect(spaceOf(ALC_MEGO, 4)).toMatchObject({ state: "past", over: 2 });
    expect(spaceOf(ALC_MEGF, 4)).toMatchObject({ state: "fits", free: 24 });
  });
});
