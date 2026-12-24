// What Carrier Booking → Booking & Review's banner says (2026-11-24; mockup 4623b3c4 screens 2–3, approved; the first banner
// was mockup YWTqiqFffgjxDPq827CdPD): what CargoDesk is waiting for, or what the carrier asks of us, in one place.
//
// booking: the carrier booking as the API maps it (status, carrierCode, bookingRef, lastResponseStatus, carrierState with the
// carrier's feedbacks, withChanges, changesAcceptedAt, carrierTask); latestInbound: the carrier's latest booking message.
// → null | { tone: "wait" | "bad" | "good" | "act" | "done", title, text, quote?: { meta, message }, cta?: "details", task?, waiting? }
import { dcsaLabel } from "./dcsaCodes";

const fmtDay = v => (/^\d{4}-\d{2}-\d{2}/.test(String(v || ""))
  ? new Date(`${String(v).slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : String(v || ""));
const fmtWhen = v => {
  const d = new Date(v || "");
  return Number.isNaN(d.getTime()) ? "" : `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
};
const parse = v => { try { return typeof v === "string" ? JSON.parse(v) : v || null; } catch { return null; } };
const quoteOf = (carrier, fb, at = "") => (fb?.message ? { meta: [carrier, fb.severity, fb.code, at].filter(Boolean).join(" · "), message: fb.message } : null);

// The carrier's change to a confirmed booking (L1) in words: "rolled to DEMO SUBSTITUTE · 444W, departing 23 Nov (+7 days)".
export function changeSummary(changes = []) {
  const by = f => changes.find(c => c.field === f);
  const vessel = by("vessel"), dep = by("dates"), arr = by("arrival");
  const parts = [];
  if (vessel) parts.push(`${dep ? "rolled to" : "the vessel is now"} ${vessel.after}`);
  if (dep) parts.push(`departing ${fmtDay(dep.after)}${dep.days ? ` (${dep.days > 0 ? "+" : ""}${dep.days} day${Math.abs(dep.days) === 1 ? "" : "s"})` : ""}`);
  else if (arr) parts.push(`arriving ${fmtDay(arr.after)}${arr.days ? ` (${arr.days > 0 ? "+" : ""}${arr.days} day${Math.abs(arr.days) === 1 ? "" : "s"})` : ""}`);
  for (const c of changes.filter(x => !["vessel", "dates", "arrival", "cutoffs"].includes(x.field))) parts.push(`${c.label.toLowerCase()} ${c.before || "—"} → ${c.after || "—"}`);
  if (!parts.length && by("cutoffs")) parts.push("new cut-off times");
  return parts.join(", ");
}

// latestAmendment: our latest amendment message that wasn't withdrawn or declined (L5's "sent at").
// connection: the open connection failure on the booking (story TKT-CDKTEN), for the timeout's wait.
export function bookingBanner(booking, { latestInbound = null, latestAmendment = null, connection = null } = {}) {
  const carrier = booking?.carrierCode || "the carrier";
  // A request that timed out (B5, story TKT-CDKTEN, 2026-12-01): the carrier may have it; CargoDesk waits to hear from it.
  if (booking?.status === "Pending" && booking.lastResponseStatus === "send_unknown") {
    const until = connection?.waitUntil && connection.waitUntil > new Date().toISOString() ? connection.waitUntil : null;
    return { tone: "wait", title: `Waiting to hear from ${carrier}.`, waiting: true,
      text: until ? `The booking request may have reached ${carrier}: its answer is matched to this booking when it comes. Send again is possible from ${fmtWhen(until).split(", ")[1]} if ${carrier} hasn't answered.`
        : `${carrier} hasn't answered the booking request. You can send it again from the Details tab; if ${carrier} did get the first one, cancel the extra booking when it confirms them.` };
  }
  // Booked by e-mail (§8.77): no DCSA request reference, so the banner used to show nothing; the carrier answers by e-mail, and the
  // banner says to record its answer below (pre-release audit of 0.91.25, A5).
  if (booking?.channel === "email") {
    const ref = booking.bookingRef || "";
    if (booking.lastResponseStatus === "cancellation_requested" && booking.status === "Confirmed")
      return { tone: "act", title: `Waiting for ${carrier}'s answer by e-mail.`, text: `The cancellation was e-mailed to ${booking.emailedTo}. The booking stays confirmed until ${carrier} agrees: record its answer below.` };
    if (booking.status === "Pending")
      return { tone: "act", title: `Waiting for ${carrier}'s answer by e-mail.`, text: `The booking request was e-mailed to ${booking.emailedTo}. When ${carrier} answers, record its answer below.` };
    if (booking.status === "Confirmed" && booking.lastResponseStatus === "update_emailed")
      return { tone: "act", title: `Confirmed by ${carrier}${ref ? `, booking ${ref}` : ""}; an update waits for its answer.`, text: `The update was e-mailed to ${booking.emailedTo}. When ${carrier} confirms it, record that below.` };
    if (booking.status === "Confirmed") return { tone: "good", title: `Confirmed by ${carrier}${ref ? `, booking ${ref}` : ""}, by e-mail.`, text: "" };
    return null;
  }
  if (!booking?.carrierBookingRequestReference) return null;
  const status = booking.status || "Created";
  const cs = booking.carrierState || {};
  const dcsaState = cs.bookingStatus || "";
  const fb = (cs.feedbacks || [])[0];
  const ref = booking.bookingRef || "";
  // UC12 (the DCSA state diagram check, 2026-12-01; mockup da469eb5 screen 3): the B/L was surrendered for delivery, the booking
  // is closed. No action applies to it any more.
  if (dcsaState === "COMPLETED")
    return { tone: "done", title: `Completed by ${carrier}${ref ? `, booking ${ref}` : ""}.`,
      text: `${carrier} closed this booking${booking.carrierStateAt ? ` on ${fmtWhen(booking.carrierStateAt).split(",")[0]}` : ""}: the B/L was surrendered for delivery. A completed booking can't be updated or cancelled, and CargoDesk no longer checks its status.` };
  if (booking.lastResponseStatus === "cancellation_requested")
    return { tone: "wait", title: `Waiting for ${carrier}.`, text: `The cancellation was requested (DCSA CANCELLATION_RECEIVED). The booking stays confirmed until ${carrier} agrees.` };
  if (status === "Pending" && booking.lastResponseStatus === "send_failed")
    return { tone: "bad", title: `${carrier} didn't receive the request.`, text: "Send it again from the Details tab." };
  // L5 (2026-11-25, mockup version 2, approved): an amendment we sent waits at the carrier, and can be withdrawn.
  if (status === "Confirmed" && cs.amendedBookingStatus === "AMENDMENT_RECEIVED")
    return { tone: "wait", title: `Waiting for ${carrier} to answer the amendment`,
      text: `${latestAmendment?.createdAt ? `sent ${fmtWhen(latestAmendment.createdAt)}` : "sent"}. The booking stays confirmed as it was until ${carrier} confirms it.`,
      withdraw: true };
  // L2: the carrier asks for more. The action sends the update from this page, where Send update to carrier is (the mockup's
  // "Go to Details" was wrong: corrected 2026-11-25). Once the update or amendment has gone (sent after the carrier's last
  // state), the banner waits for the carrier: its acknowledgement comes as a notification a moment later, and the ask
  // shouldn't stand, with its button, until then.
  const answered = ["update_sent", "amendment_requested"].includes(booking.lastResponseStatus)
    && booking.updatedAt && booking.carrierStateAt && new Date(booking.updatedAt) > new Date(booking.carrierStateAt);
  if (answered && status === "Pending" && dcsaState === "PENDING_UPDATE")
    return { tone: "wait", title: `Update sent to ${carrier}.`, text: `${carrier} asked for it; it confirms or rejects the booking next.` };
  if (answered && status === "Confirmed" && dcsaState === "PENDING_AMENDMENT")
    return { tone: "wait", title: `Amendment sent to ${carrier}.`, text: `The booking stays confirmed as it is until ${carrier} answers.` };
  if (status === "Pending" && dcsaState === "PENDING_UPDATE")
    return { tone: "act", title: `${carrier} asks for an update before it confirms.`, text: "Change the shipment as asked, then send the update.",
      quote: quoteOf(carrier, fb), cta: "send-update",
      task: booking.carrierTask === "carrier_booking_update_required" ? "A High task is on the board. It closes when the update goes, and the no-answer time runs again from then." : "" };
  if (status === "Confirmed" && dcsaState === "PENDING_AMENDMENT")
    return { tone: "act", title: `${carrier} asks to amend booking ${ref || "the booking"}.`, text: `Change the shipment as asked, then send the update. It stays confirmed as it is until ${carrier} confirms the amendment.`,
      quote: quoteOf(carrier, fb), cta: "send-update",
      task: booking.carrierTask === "carrier_booking_update_required" ? "A High task is on the board. It closes when the amendment goes." : "" };
  // L1: the carrier changed the booking after confirming it, and nobody has accepted its version yet.
  if (status === "Confirmed" && latestInbound?.status === "changed_by_carrier" && booking.withChanges && !booking.changesAcceptedAt) {
    const parsed = parse(latestInbound.parsedPayload) || {};
    const changes = Array.isArray(parsed.changes) ? parsed.changes : [];
    const vessel = changes.find(c => c.field === "vessel");
    const summary = changeSummary(changes);
    return { tone: "act", title: `${carrier} changed booking ${ref || "the booking"} after confirming it (${fmtWhen(latestInbound.createdAt)}).`,
      text: `${summary ? `${summary[0].toUpperCase()}${summary.slice(1)}. ` : ""}The shipment keeps ${vessel?.before || "its sailing"} until you accept ${carrier}'s version below.`,
      quote: quoteOf(carrier, (parsed.feedbacks || [])[0]),
      task: booking.carrierTask === "carrier_booking_changed" ? "A High task is on the board. It closes when someone accepts the carrier's version, escalates, or the booking is cancelled." : "" };
  }
  // L4 (2026-11-25, option A, approved): the carrier confirmed fewer containers than asked; space counts what it confirmed.
  if (status === "Confirmed" && booking.partial?.lines?.length) {
    const what = booking.partial.lines.map(l => `${l.confirmed} of the ${l.asked} × ${l.code}`).join(" and ");
    // "Book the other N separately" (C1, mockup c5ba86a6 question 2 A): opens the split with those containers and the next sailing.
    const rest = booking.partial.lines.reduce((n, l) => n + Math.max(0, (Number(l.asked) || 0) - (Number(l.confirmed) || 0)), 0);
    return { tone: "act", title: `${carrier} confirmed ${what} you asked for.`,
      text: `Space counts only what ${carrier} confirmed (${booking.partial.confirmedTeu} TEU). Book the other ${rest} on a part of their own, on the next sailing, or ask ${carrier} to amend.`,
      ...(rest > 0 ? { cta: "split", splitCount: rest } : {}) };
  }
  if (status === "Pending")
    return { tone: "wait", title: `Waiting for ${carrier}.`, text: `The booking request was ${dcsaState ? `answered ${dcsaState} (${dcsaLabel(dcsaState).toLowerCase()})` : "sent"}. ${carrier} confirms or rejects it; nothing is needed from you.` };
  if (status === "Confirmed") return { tone: "good", title: `Confirmed by ${carrier}${ref ? `, booking ${ref}` : ""}.`, text: "" };
  return null;
}
