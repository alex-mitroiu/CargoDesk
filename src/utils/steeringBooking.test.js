import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { containersParam, containersText, teuOf, configFor, bookingFacts, higherWithSpace, bookable, overbookText, factsFromSpaceCheck, fmtUsd } from "./steeringBooking";

// Booking through Where to book or the contract search (phase 2, §8.72): what the pop-ups work out before the server checks it
// again (lib/steering-booking.js). The container parameter is read by lib/contract-price.js, so the two must agree.
const server = createRequire(import.meta.url)("../../lib/contract-price.js");

const cfg = (over = {}) => ({ id: "ALC-1", allocatedTEU: 140, spaceTEU: 140, confirmedTEU: 130, pendingTEU: 4, freeTEU: 6, overbookTEU: 0,
  overbookMode: "", overbookValue: 0, spaceBasis: "period", matchedRoutingId: "RT-1", ...over });

describe("the containers", () => {
  const ctrs = [{ size: "40", type: "HC" }, { size: "40", type: "hc" }, { size: "20", type: "DC", isDg: true }, { size: "40", type: "RF", isNonOperatingReefer: true }, { size: "", type: "" }];
  it("as Where to book's parameter, one token per container, with -DG and -NOR", () => {
    expect(containersParam(ctrs)).toBe("40HC,40HC,20DC-DG,40RF-NOR");
  });
  it("read back the same by the server", () => {
    expect(server.containersFromParam(containersParam(ctrs))).toEqual([
      { size: "40", type: "HC", isDg: false, isNonOperatingReefer: false }, { size: "40", type: "HC", isDg: false, isNonOperatingReefer: false },
      { size: "20", type: "DC", isDg: true, isNonOperatingReefer: false }, { size: "40", type: "RF", isDg: false, isNonOperatingReefer: true },
    ]);
    expect(server.containersFromParam("40HC, 99XX, 20DC-FOO, 45HC")).toEqual([
      { size: "40", type: "HC", isDg: false, isNonOperatingReefer: false }, { size: "45", type: "HC", isDg: false, isNonOperatingReefer: false }]);
  });
  it("in words and TEU", () => {
    expect(containersText(ctrs)).toBe("2 × 40HC, 1 × 20DC, 1 × 40RF");
    expect(containersText([])).toBe("");
    expect(teuOf([{ size: "20" }, { size: "40" }, { size: "45" }])).toBe(5);
  });
});

describe("booking an option", () => {
  it("takes the configuration with real space, else the one that fits in its overbooking, else the first", () => {
    const a = cfg({ id: "A", freeTEU: 1 }), b = cfg({ id: "B", freeTEU: 4 }), c = cfg({ id: "C", freeTEU: 1, overbookTEU: 5 });
    expect(configFor({ space: [a, b] }, 4).id).toBe("B");
    expect(configFor({ space: [a, c] }, 4).id).toBe("C");
    expect(configFor({ space: [a] }, 4).id).toBe("A");
    expect(configFor({ space: [] }, 4)).toBeNull();
  });
  it("into the overbooking: the TEU past the space, none over", () => {
    const f = bookingFacts({ space: [cfg({ overbookTEU: 14, overbookMode: "pct", overbookValue: 10 })] }, 8);
    expect(f).toMatchObject({ space: 140, overbook: 14, free: 6, room: 20, into: 2, over: 0 });
  });
  it("past the space with overbooking off: over, nothing into", () => {
    expect(bookingFacts({ space: [cfg()] }, 8)).toMatchObject({ free: 6, room: 6, into: 0, over: 2 });
  });
  it("past the overbooking too", () => {
    expect(bookingFacts({ space: [cfg({ overbookTEU: 1 })] }, 10)).toMatchObject({ room: 7, into: 1, over: 3 });
  });
  it("the shipment already on the configuration: its own TEU comes off the pending", () => {
    expect(bookingFacts({ space: [cfg()] }, 4, { currentAllocationId: "ALC-1" })).toMatchObject({ pending: 0, free: 10, over: 0 });
  });
  it("only as much of it as the figures hold (the server says, release audit A1): a rejected booking is held nowhere", () => {
    expect(bookingFacts({ space: [cfg({ ownConfirmedTEU: 0, ownPendingTEU: 0 })] }, 4, { currentAllocationId: "ALC-1" })).toMatchObject({ pending: 4, free: 6 });
    expect(bookingFacts({ space: [cfg({ ownConfirmedTEU: 2, ownPendingTEU: 0 })] }, 4)).toMatchObject({ confirmed: 128, pending: 4, free: 8 });
  });
  it("the configuration for a saved shipment counts its own TEU as room (release audit A1)", () => {
    const full = cfg({ id: "ALC-FULL", freeTEU: 0, ownPendingTEU: 4 }), other = cfg({ id: "ALC-2", freeTEU: 4 });
    expect(configFor({ space: [full, other] }, 4)?.id).toBe("ALC-FULL");
    expect(configFor({ space: [cfg({ id: "ALC-FULL", freeTEU: 0 }), other] }, 4)?.id).toBe("ALC-2");
  });
  it("no space configuration (order only): nothing to count", () => {
    expect(bookingFacts({ space: [] }, 4)).toBeNull();
  });
});

describe("the steering", () => {
  const answer = { options: [
    { rank: 1, status: "full" }, { rank: 2, status: "available" }, { rank: 3, status: "available" }, { rank: 4, status: "unpriced" }, { rank: 5, status: "skipped" },
  ] };
  it("against it only when a higher option has real space (S2, S4, S6)", () => {
    expect(higherWithSpace(answer, answer.options[0])).toBeNull();
    expect(higherWithSpace(answer, answer.options[1])).toBeNull();
    expect(higherWithSpace(answer, answer.options[2]).rank).toBe(2);
  });
  it("an unpriced or skipped option can't be booked (S10c)", () => {
    expect(answer.options.map(bookable)).toEqual([true, true, true, false, false]);
  });
  it("the overbooking in words", () => {
    expect(overbookText(cfg({ overbookMode: "pct", overbookValue: 10 }))).toBe("10 % of 140");
    expect(overbookText(cfg({ overbookMode: "teu", overbookValue: 6 }))).toBe("6 TEU on top");
    expect(overbookText(cfg())).toBe("");
  });
  it("Send's space check as the warning's facts: its confirmed and pending are the other shipments' (release audit A1)", () => {
    expect(factsFromSpaceCheck({ spaceTEU: 10, overbookTEU: 2, confirmedTEU: 6, pendingTEU: 4, shipmentTEU: 4, freeTEU: 0, roomLeft: 2, overBy: 2 }))
      .toMatchObject({ space: 10, overbook: 2, confirmed: 6, pending: 4, others: 10, room: 2, over: 2 });
  });
  it("dollars", () => {
    expect(fmtUsd(3044)).toBe("$3,044");
    expect(fmtUsd(null)).toBe("—");
  });
});
