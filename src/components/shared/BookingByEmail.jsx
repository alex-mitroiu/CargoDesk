import { useEffect, useState } from "react";
import { api } from "../../api";
import { toast } from "../../toast";
import { HZ, HZ_MONO, HZ_BODY } from "../../pages/shipments/shipmentDetailTheme";
import { ctaStyle, pillBtnStyle, sectionLabelStyle, fmtDate } from "../../pages/shipments/schedules/SchedulesParts";
import { generateBookingRequestDocument } from "../../utils/bookingRequestDocument";

// Booking by e-mail (2026-12-23, ARCHITECTURE.md §8.77; mockup https://claude.ai/artifact/KaaUFMeFtLp7X5X9E1vZ9Y, points 3 and 9–11).
// A carrier with no DCSA connection is booked by e-mail: the BR01 Carrier Booking Request goes to the booking agent's Bookings desk
// (General when that desk has no e-mail). The address shows before sending and can be changed; a changed one is the shipment's own
// from then on, with a way back to the desk's. The carrier answers by e-mail, so a person records it on Booking & Review.
// Trade Horizon Next. Server: routes/edi.js (GET/POST /api/shipments/:id/booking-request/email, …/email/answer).

const inp = (mono = false) => ({ fontFamily: mono ? HZ_MONO : HZ_BODY, fontSize: 13, color: HZ.text, background: HZ.surface2, border: `1px solid ${HZ.border}`,
  borderRadius: 10, padding: "7px 10px", width: "100%", minWidth: 0, boxSizing: "border-box" });
const lbl = () => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted, marginBottom: 4, display: "block" });
const note = (tone) => ({ fontFamily: HZ_BODY, fontSize: 12, color: tone === "warn" ? HZ.warn : HZ.textMuted, lineHeight: 1.5 });
const box = () => ({ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text, background: HZ.surface2, border: `1px solid ${HZ.border}`, borderRadius: 10, padding: "8px 10px" });

// The send panel (Carrier Booking → Details). beforeSend(): the page's own checks (credit hold, the space warning), true to go on.
export function EmailBookingSend({ shipment, booking, canEdit, beforeSend, onSent }) {
  const [view, setView] = useState(null);
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [busy, setBusy] = useState("");
  const load = () => api.carrierBooking.emailView(shipment.id).then(v => { setView(v); setTo(v.to || ""); setCc(v.cc || ""); }).catch(() => setView({ to: "", cc: "" }));
  useEffect(() => { load(); }, [shipment.id, booking?.status, booking?.emailedTo]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!view) return null;
  const status = booking?.channel === "email" ? booking.status : "";
  const deskEmail = view.desk?.email || "";
  const changed = to.trim() && to.trim() !== deskEmail;
  const label = status === "Confirmed" ? "Send an update by e-mail" : status === "Pending" ? "Send again by e-mail" : "Send booking request by e-mail";
  const carrier = shipment.carrierCode || "the carrier";
  const send = async () => {
    if (!to.trim() || busy) return;
    if (beforeSend && !(await beforeSend())) return;
    setBusy("Building the booking request…");
    try {
      const built = await generateBookingRequestDocument(shipment);
      if (built.missing) { toast.error(`The booking request can't be built yet — missing:\n${built.missing.map(m => `• ${m}`).join("\n")}`); return; }
      setBusy("Sending…");
      const r = await api.carrierBooking.emailSend(shipment.id, { documentId: built.doc.id, to: to.trim(), cc: cc.trim() });
      toast.success(r.kind === "update" ? `Update e-mailed to ${to.trim()}: record ${carrier}'s answer on Booking & Review`
        : `Booking request e-mailed to ${to.trim()}: record ${carrier}'s answer on Booking & Review when it comes`);
      await onSent?.();
      await load();
    } catch (e) { toast.error(e.message); }
    finally { setBusy(""); }
  };
  return (
    <div data-testid="email-booking" style={{ display: "grid", gap: 10, border: `1px solid ${HZ.border}`, borderRadius: 12, padding: 14, background: HZ.tint }}>
      <span style={sectionLabelStyle()}>No DCSA connection for {carrier}: the booking request goes by e-mail</span>
      {status && (
        <div data-testid="email-booking-state" style={note()}>
          {status === "Pending" && `E-mailed to ${booking.emailedTo} on ${fmtDate(booking.requestedAt)}${booking.requestedBy ? ` by ${booking.requestedBy}` : ""}: waiting for ${carrier}'s answer. Record it on Booking & Review.`}
          {status === "Confirmed" && `Confirmed by ${carrier}${booking.bookingRef ? ` (${booking.bookingRef})` : ""}, by e-mail. An update goes to the same address.`}
          {status === "Rejected" && `${carrier} turned the request down: send a new one when the shipment is changed.`}
          {status === "Cancelled" && "Cancelled. A new request can be sent."}
        </div>
      )}
      <label><span style={lbl()}>To</span>
        <input data-testid="email-booking-to" type="email" value={to} onChange={e => setTo(e.target.value)} disabled={!canEdit} style={inp(true)}
          placeholder="the booking agent's e-mail" /></label>
      <div data-testid="email-booking-to-note" style={note(view.desk?.fallback || !deskEmail ? "warn" : "")}>
        {changed && deskEmail ? <>Changed for this shipment. <button type="button" data-testid="email-booking-reset" onClick={() => setTo(deskEmail)}
          style={{ background: "none", border: 0, padding: 0, color: HZ.cyan, cursor: "pointer", font: "inherit" }}>Back to the {view.desk.label} desk ({deskEmail})</button></>
          : deskEmail ? `The ${view.desk.label} desk of ${view.agent?.name}, the shipment's booking agent for ${carrier}${view.desk.fallback ? " (it has no Bookings desk e-mail)" : ""}.${view.desk.person ? ` ${view.desk.person}${view.desk.phone ? `, ${view.desk.phone}` : ""}.` : ""}`
          : view.agent ? `${view.agent.name} has no e-mail on its Bookings or General desk: type the address, or add it under Master Data → Suppliers → Line Agents.`
          : `No line agent of ${carrier} covers this port of loading: type the address, or add the agent under Master Data → Suppliers → Line Agents.`}
      </div>
      <label><span style={lbl()}>Cc</span>
        <input data-testid="email-booking-cc" value={cc} onChange={e => setCc(e.target.value)} disabled={!canEdit} style={inp()} placeholder="Optional, comma-separated" /></label>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 10 }}>
        <div><span style={lbl()}>Attached</span><div style={box()}>BR01 Carrier Booking Request (PDF), built from the booking as it stands</div></div>
        <div><span style={lbl()}>From</span><div style={box()}>{shipment.emoOfficeName || "The export office"}'s mailbox</div></div>
      </div>
      {!view.mailReady && <div data-testid="email-booking-no-mail" style={note("warn")}>The export office has no e-mail settings yet: set them under Organization → Offices → Email Settings.</div>}
      {canEdit && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" data-testid="email-booking-send" onClick={send} disabled={!to.trim() || !!busy || !view.mailReady}
            style={to.trim() && view.mailReady ? ctaStyle({ disabled: !!busy }) : pillBtnStyle({ disabled: true })}>{busy || label}</button>
          <span style={note()}>{status === "Confirmed" ? "The booking stays confirmed until the carrier answers the update." : "The booking is Pending until you record the carrier's answer."}</span>
        </div>
      )}
    </div>
  );
}

// The carrier's answer to an e-mailed booking (Booking & Review), recorded by a person; then it runs as a DCSA answer does.
export function EmailBookingAnswer({ shipment, booking, canEdit, onRecorded }) {
  const cancelAsked = booking?.lastResponseStatus === "cancellation_requested";
  const updateSent = booking?.status === "Confirmed" && booking?.lastResponseStatus === "update_emailed";
  const choices = cancelAsked ? [["cancelled", "Cancelled"]] : updateSent ? [["confirmed", "Update confirmed"]] : booking?.status === "Pending" ? [["confirmed", "Confirmed"], ["rejected", "Rejected"]] : [];
  const [answer, setAnswer] = useState(choices[0]?.[0] || "");
  const [ref, setRef] = useState(booking?.bookingRef || "");
  const [reason, setReason] = useState("");
  const [noteText, setNoteText] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setAnswer(choices[0]?.[0] || ""); }, [booking?.status, booking?.lastResponseStatus]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!booking || booking.channel !== "email" || !choices.length || !canEdit) return null;
  const carrier = shipment.carrierCode || "the carrier";
  const ready = answer === "confirmed" ? ref.trim() : answer === "rejected" ? reason.trim() : !!answer;
  const record = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      await api.carrierBooking.emailAnswer(shipment.id, { answer, carrierBookingReference: ref.trim(), reason: reason.trim(), note: noteText.trim() });
      toast.success(answer === "confirmed" ? `Recorded: confirmed by ${carrier} (${ref.trim()})` : answer === "rejected" ? `Recorded: ${carrier} turned it down` : "Recorded: cancelled");
      await onRecorded?.();
    } catch (e) { toast.error(e.message); }
    finally { setBusy(false); }
  };
  const seg = on => ({ fontFamily: HZ_BODY, fontSize: 12.5, fontWeight: 600, border: 0, borderRadius: 999, padding: "6px 14px", cursor: "pointer",
    color: on ? HZ.text : HZ.textMuted, background: on ? `linear-gradient(180deg, ${HZ.cyanBg}, transparent)` : "none",
    boxShadow: on ? `inset 0 0 0 1px color-mix(in srgb, ${HZ.cyan} 40%, transparent)` : "none" });
  return (
    <section data-testid="email-booking-answer" style={{ display: "grid", gap: 10, marginBottom: 16, border: `1px solid color-mix(in srgb, ${HZ.cyan} 35%, ${HZ.border})`, borderRadius: 12, padding: 14, background: HZ.tint }}>
      <span style={sectionLabelStyle()}>{carrier}'s answer, by e-mail</span>
      <p style={{ ...note(), margin: 0 }}>{cancelAsked ? `The cancellation went to ${booking.emailedTo}. When ${carrier} confirms it, record it here.`
        : updateSent ? `The update went to ${booking.emailedTo}. When ${carrier} confirms it, record it here (its booking number, if it gave a new one).`
        : `The request went to ${booking.emailedTo}${booking.requestedAt ? ` on ${fmtDate(booking.requestedAt)}` : ""}. Record ${carrier}'s answer from its e-mail: from then on it counts as the carrier's answer (space, milestones, the e-mails to your people, an escalation on a rejection).`}</p>
      {choices.length > 1 && (
        <nav aria-label="The answer" style={{ display: "inline-flex", gap: 2, padding: 4, border: `1px solid ${HZ.border}`, borderRadius: 999, background: HZ.surfaceSolid, justifySelf: "start" }}>
          {choices.map(([k, l]) => <button key={k} type="button" data-testid={`email-answer-${k}`} aria-pressed={answer === k} style={seg(answer === k)} onClick={() => setAnswer(k)}>{l}</button>)}
        </nav>
      )}
      {answer === "confirmed" && <label><span style={lbl()}>The carrier's booking number</span>
        <input data-testid="email-answer-ref" value={ref} onChange={e => setRef(e.target.value)} maxLength={35} style={inp(true)} placeholder="e.g. HLCUMAD2612345" /></label>}
      {answer === "rejected" && <label><span style={lbl()}>Why, as its e-mail says</span>
        <input data-testid="email-answer-reason" value={reason} onChange={e => setReason(e.target.value)} maxLength={500} style={inp()} placeholder="e.g. No space on the vessel" /></label>}
      <label><span style={lbl()}>Note</span><input data-testid="email-answer-note" value={noteText} onChange={e => setNoteText(e.target.value)} maxLength={500} style={inp()} placeholder="Optional" /></label>
      <div><button type="button" data-testid="email-answer-record" onClick={record} disabled={!ready || busy} style={ready ? ctaStyle({ disabled: busy }) : pillBtnStyle({ disabled: true })}>
        {busy ? "Recording…" : "Record the answer"}</button></div>
    </section>
  );
}
