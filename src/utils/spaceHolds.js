// Space holds expire (TKT-K1RODK, 2026-11-17): the browser's side of lib/space-holds.js.
// A shipment whose hold ended unsent ('released') no longer counts against its space configuration, until its
// booking request goes to the carrier. Same rule as lib/space-holds.js releasedHold / countsSql; keep them equal.

export const HOLD_DAYS = 5;
export const CUTOFF_DAYS = 7;

const holdable = bookingStatus => !bookingStatus || bookingStatus === "Created";
// A request whose send failed never reached the carrier: for a hold it is not sent yet (lib/space-holds.js holdStatus).
const holdStatus = s => (s.bookingStatus === "Pending" && s.bookingSendFailed ? "Created" : s.bookingStatus);
export const releasedHold = s => !!s && s.spaceHoldOutcome === "released" && holdable(holdStatus(s));

// "Sun 22 Nov" for an ISO day.
export const holdDay = day =>
  day ? new Date(`${String(day).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "";

// The chip on a hold: "Held · ends in 5 days", "Held · ends today", "Hold ended 22 Nov", "Hold ended · flagged".
export function holdChip(hold) {
  if (!hold) return null;
  if (hold.state === "held") {
    const n = hold.daysLeft;
    if (n == null) return { tone: "info", text: "Held" };
    if (n <= 0) return { tone: "warn", text: "Held · ends today" };
    return { tone: n <= 1 ? "warn" : "info", text: `Held · ends ${n === 1 ? "tomorrow" : `in ${n} days`}` };
  }
  const ended = hold.endedAt ? new Date(hold.endedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "";
  if (hold.state === "released") return { tone: "bad", text: `Hold ended${ended ? ` ${ended}` : ""}` };
  if (hold.state === "flagged") return { tone: "warn", text: `Hold ended${ended ? ` ${ended}` : ""} · flagged` };
  return null;
}
