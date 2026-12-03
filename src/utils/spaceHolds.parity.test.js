import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import * as browser from "./spaceHolds";

// Space holds (TKT-K1RODK): the server counts a configuration's space (lib/space-holds.js countsSql/releasedHold) and
// the dashboard counts it again in the browser (contractConsumption.js, DashboardPage). Both must leave out the same
// shipments, and the screens must show the same fixed days the server applies.
const server = createRequire(import.meta.url)("../../lib/space-holds.js");

describe("Space holds: browser and server agree", () => {
  it("use the same fixed days", () => {
    expect(browser.HOLD_DAYS).toBe(server.HOLD_DAYS);
    expect(browser.CUTOFF_DAYS).toBe(server.CUTOFF_DAYS);
  });

  it.each([
    ["released", null], ["released", ""], ["released", "Created"], ["released", "Pending"], ["released", "Confirmed"],
    ["released", "Rejected"], ["flagged", null], ["flagged", "Created"], ["", null], ["", "Pending"],
  ])("a hold %s with a booking %s counts the same way", (outcome, bookingStatus) => {
    expect(browser.releasedHold({ spaceHoldOutcome: outcome, bookingStatus })).toBe(server.releasedHold(outcome, bookingStatus));
  });

  // A request whose send failed stays Pending but never reached the carrier: a hold that ended stays released (audit 2026-12-03).
  it.each([["released", "Pending", true, true], ["released", "Pending", false, false], ["released", "Confirmed", true, false], ["", "Pending", true, false]])(
    "a hold %s with a booking %s, send failed %s, counts the same way (released: %s)", (outcome, bookingStatus, sendFailed, released) => {
      expect(browser.releasedHold({ spaceHoldOutcome: outcome, bookingStatus, bookingSendFailed: sendFailed })).toBe(released);
      expect(server.releasedHold(outcome, bookingStatus, sendFailed ? "send_failed" : "")).toBe(released);
    });

  it("chips say how long a hold has left, or that it ended", () => {
    expect(browser.holdChip({ state: "held", daysLeft: 5 }).text).toBe("Held · ends in 5 days");
    expect(browser.holdChip({ state: "held", daysLeft: 1 }).text).toBe("Held · ends tomorrow");
    expect(browser.holdChip({ state: "held", daysLeft: 0 }).text).toBe("Held · ends today");
    expect(browser.holdChip({ state: "released", endedAt: "2026-11-22T00:00:00Z" }).text).toBe("Hold ended 22 Nov");
    expect(browser.holdChip({ state: "flagged", endedAt: "2026-11-22T00:00:00Z" }).text).toBe("Hold ended 22 Nov · flagged");
    expect(browser.holdChip({ state: "sent" })).toBeNull();
  });
});
