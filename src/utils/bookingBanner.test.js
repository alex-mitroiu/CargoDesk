import { describe, it, expect } from "vitest";
import { bookingBanner, changeSummary } from "./bookingBanner";

// Carrier Booking → Booking & Review's banner (2026-11-24, mockup 4623b3c4 screens 2–3): what the carrier asks of us (L2), and
// a change to a booking it had confirmed (L1), beside the waiting and confirmed lines it had before.
const base = { carrierBookingRequestReference: "SIM-1", carrierCode: "MAEU", bookingRef: "MAEU970311E0V" };
const roll = [{ field: "vessel", label: "Vessel / voyage", before: "MAERSK KENSINGTON · 443W", after: "DEMO SUBSTITUTE · 444W" },
  { field: "dates", label: "Departure", before: "2026-11-16", after: "2026-11-23", days: 7 },
  { field: "cutoffs", label: "Cut-offs (UTC)", before: "x", after: "y" }];

describe("bookingBanner", () => {
  it("a booking made by e-mail (no DCSA reference) gets a banner that says to record the carrier's answer (pre-release audit of 0.91.25, A5)", () => {
    const b = { carrierCode: "HLCU", channel: "email", emailedTo: "bookings@agent.example", status: "Pending", lastResponseStatus: "emailed" };
    const p = bookingBanner(b);
    expect(p.tone).toBe("act");
    expect(p.text).toContain("e-mailed to bookings@agent.example");
    expect(p.text).toContain("record its answer below");
    expect(p.text).not.toContain("nothing is needed");
    expect(bookingBanner({ ...b, status: "Confirmed", lastResponseStatus: "cancellation_requested" }).text).toContain("The cancellation was e-mailed");
    expect(bookingBanner({ ...b, status: "Confirmed", bookingRef: "HL1", lastResponseStatus: "update_emailed" }).title).toContain("an update waits for its answer");
    // A DCSA booking keeps its words.
    expect(bookingBanner({ ...b, channel: "", carrierBookingRequestReference: "REQ-1", lastResponseStatus: "" }).text).toContain("nothing is needed from you");
    expect(bookingBanner({ ...b, status: "Confirmed", bookingRef: "HL1", lastResponseStatus: "update_confirmed" }).title).toBe("Confirmed by HLCU, booking HL1, by e-mail.");
  });

  it("quotes the carrier's update request; its action sends the update", () => {
    const b = bookingBanner({ ...base, status: "Pending", carrierTask: "carrier_booking_update_required",
      carrierState: { bookingStatus: "PENDING_UPDATE", feedbacks: [{ severity: "WARN", code: "PROPERTY_VALUE_MUST_CHANGE", message: "Please send an update: 1 × 45R1: no temperature set point" }] } });
    expect(b.tone).toBe("act");
    expect(b.title).toBe("MAEU asks for an update before it confirms.");
    expect(b.quote).toEqual({ meta: "MAEU · WARN · PROPERTY_VALUE_MUST_CHANGE", message: "Please send an update: 1 × 45R1: no temperature set point" });
    expect(b.cta).toBe("send-update");
    expect(b.text).toBe("Change the shipment as asked, then send the update.");
    expect(b.task).toMatch(/closes when the update goes/);
  });
  it("once the update has gone, waits for the carrier instead of asking again (until the carrier asks anew)", () => {
    const ask = { bookingStatus: "PENDING_UPDATE", feedbacks: [{ severity: "WARN", message: "Please confirm the flash point" }] };
    const sent = bookingBanner({ ...base, status: "Pending", lastResponseStatus: "update_sent", carrierState: ask,
      carrierStateAt: "2026-11-25T09:00:00.000Z", updatedAt: "2026-11-25T09:05:00.000Z" });
    expect(sent).toMatchObject({ tone: "wait", title: "Update sent to MAEU." });
    expect(sent.cta).toBeUndefined();
    const askedAgain = bookingBanner({ ...base, status: "Pending", lastResponseStatus: "update_sent", carrierState: ask,
      carrierStateAt: "2026-11-25T09:10:00.000Z", updatedAt: "2026-11-25T09:10:00.000Z" });
    expect(askedAgain).toMatchObject({ tone: "act", cta: "send-update" });
    const amended = bookingBanner({ ...base, status: "Confirmed", lastResponseStatus: "amendment_requested",
      carrierState: { bookingStatus: "PENDING_AMENDMENT" }, carrierStateAt: "2026-11-25T09:00:00.000Z", updatedAt: "2026-11-25T09:01:00.000Z" });
    expect(amended).toMatchObject({ tone: "wait", title: "Amendment sent to MAEU." });
  });
  it("an amendment request on a confirmed booking", () => {
    const b = bookingBanner({ ...base, status: "Confirmed", carrierState: { bookingStatus: "PENDING_AMENDMENT", feedbacks: [{ severity: "WARN", message: "Please confirm the cargo weight per container" }] } });
    expect(b.title).toBe("MAEU asks to amend booking MAEU970311E0V.");
    expect(b.text).toMatch(/stays confirmed as it is/);
    expect(b.cta).toBe("send-update");
    expect(b.task).toBe("");
  });
  it("a roll after confirmation, until someone accepts it", () => {
    const latestInbound = { status: "changed_by_carrier", createdAt: "2026-11-24T14:05:00Z",
      parsedPayload: JSON.stringify({ changes: roll, feedbacks: [{ severity: "WARN", message: "Rolled to the next sailing: no space left on MAERSK KENSINGTON 443W" }] }) };
    const b = bookingBanner({ ...base, status: "Confirmed", withChanges: true, carrierTask: "carrier_booking_changed", carrierState: { bookingStatus: "CONFIRMED" } }, { latestInbound });
    expect(b.tone).toBe("act");
    expect(b.title).toMatch(/^MAEU changed booking MAEU970311E0V after confirming it \(24 Nov 2026, /);
    expect(b.text).toBe("Rolled to DEMO SUBSTITUTE · 444W, departing 23 Nov (+7 days). The shipment keeps MAERSK KENSINGTON · 443W until you accept MAEU's version below.");
    expect(b.quote.message).toMatch(/^Rolled to the next sailing/);
    const accepted = bookingBanner({ ...base, status: "Confirmed", withChanges: true, changesAcceptedAt: "2026-11-24T15:00:00Z", carrierState: { bookingStatus: "CONFIRMED" } }, { latestInbound });
    expect(accepted.tone).toBe("good");
  });
  it("keeps the earlier lines", () => {
    expect(bookingBanner({ ...base, status: "Pending", lastResponseStatus: "send_failed" }).tone).toBe("bad");
    expect(bookingBanner({ ...base, status: "Confirmed", lastResponseStatus: "cancellation_requested" }).title).toBe("Waiting for MAEU.");
    expect(bookingBanner({ ...base, status: "Pending", carrierState: { bookingStatus: "RECEIVED" } }).text).toMatch(/nothing is needed from you/);
    expect(bookingBanner({ ...base, status: "Confirmed", carrierState: { bookingStatus: "CONFIRMED" } }).title).toBe("Confirmed by MAEU, booking MAEU970311E0V.");
    expect(bookingBanner({ status: "Pending" })).toBeNull();
  });
  it("describes other changes in words", () => {
    expect(changeSummary([{ field: "arrival", label: "Arrival", before: "2026-11-27", after: "2026-11-29", days: 2 }])).toBe("arriving 29 Nov (+2 days)");
    expect(changeSummary([{ field: "cutoffs", label: "Cut-offs (UTC)" }])).toBe("new cut-off times");
  });
  it("an amendment waiting at the carrier can be withdrawn (L5)", () => {
    const b = bookingBanner({ ...base, status: "Confirmed", carrierState: { bookingStatus: "PENDING_AMENDMENT", amendedBookingStatus: "AMENDMENT_RECEIVED" } },
      { latestAmendment: { createdAt: "2026-11-25T10:12:00Z" } });
    expect(b.tone).toBe("wait");
    expect(b.title).toBe("Waiting for MAEU to answer the amendment");
    expect(b.text).toMatch(/^sent 25 Nov 2026, .*The booking stays confirmed as it was until MAEU confirms it.$/);
    expect(b.withdraw).toBe(true);
  });
  it("a partial confirmation says what the carrier confirmed and what space counts (L4)", () => {
    const b = bookingBanner({ ...base, status: "Confirmed", carrierState: { bookingStatus: "CONFIRMED" },
      partial: { lines: [{ code: "45G1", asked: 3, confirmed: 2 }], asked: 3, confirmed: 2, confirmedTeu: 4 } });
    expect(b.tone).toBe("act");
    expect(b.title).toBe("MAEU confirmed 2 of the 3 × 45G1 you asked for.");
    expect(b.text).toBe("Space counts only what MAEU confirmed (4 TEU). Book the other 1 on a part of their own, on the next sailing, or ask MAEU to amend.");
    // C1: "Book the other N separately" opens the split with N containers.
    expect(b.cta).toBe("split");
    expect(b.splitCount).toBe(1);
  });
  // Story TKT-CDKTEN (2026-12-01, mockup da469eb5 screens 1 and 3).
  it("a completed booking (UC12) says so, and nothing else", () => {
    const b = bookingBanner({ ...base, status: "Confirmed", carrierStateAt: "2026-11-28T10:00:00.000Z", carrierState: { bookingStatus: "COMPLETED" } });
    expect(b.tone).toBe("done");
    expect(b.title).toBe("Completed by MAEU, booking MAEU970311E0V.");
    expect(b.text).toMatch(/^MAEU closed this booking on 28 Nov 2026: the B\/L was surrendered for delivery\. A completed booking can't be updated or cancelled/);
  });
  it("a request that timed out waits to hear from the carrier, even with no reference yet; after the wait it says Send again is possible", () => {
    const later = new Date(Date.now() + 20 * 60000).toISOString();
    const waiting = bookingBanner({ carrierCode: "MAEU", status: "Pending", lastResponseStatus: "send_unknown", carrierBookingRequestReference: "" }, { connection: { waitUntil: later } });
    expect(waiting).toMatchObject({ tone: "wait", title: "Waiting to hear from MAEU.", waiting: true });
    expect(waiting.text).toMatch(/may have reached MAEU.*Send again is possible from \d{2}:\d{2} if MAEU hasn't answered/);
    const over = bookingBanner({ carrierCode: "MAEU", status: "Pending", lastResponseStatus: "send_unknown" }, { connection: { waitUntil: "2026-01-01T00:00:00.000Z" } });
    expect(over.text).toMatch(/You can send it again from the Details tab; if MAEU did get the first one, cancel the extra booking/);
  });
});
