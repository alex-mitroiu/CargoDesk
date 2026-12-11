import { useEffect, useState } from "react";
import { api } from "../../api";
import { toast } from "../../toast";
import { HZ, HZ_MONO, HZ_BODY } from "../../pages/shipments/shipmentDetailTheme";
import { DotPill } from "../../pages/shipments/schedules/SchedulesParts";
import { NextFrame, Fact, factGridStyle } from "./NextFacts";

// ─── Organization → Offices → Email Settings → When the carrier answers a booking (C2, 2026-12-08) ──────────────────────────────
// Mockup "Charge Codes, Retries, E-mails and Copy" (XV6vQpWD…, C2) in Trade Horizon Next; the SMTP fields above it keep their
// look (the mockup didn't draw them). Answer 8 A: off for every office until switched on here; which answers send an e-mail.
// Answer 9 B: the addresses are typed on each shipment (Carrier Booking → Details), so "Who gets it" says so. Each switch
// saves at once (GET/PUT /api/offices/:id/booking-notices, admins); the mail account must be saved first: the e-mails go from it.

export function Switch({ on, onChange, disabled, testId, children }) {
  return (
    <button type="button" role="switch" aria-checked={on} data-testid={testId} disabled={disabled} onClick={() => onChange(!on)}
      style={{ display: "flex", alignItems: "center", gap: 10, background: "none", border: 0, padding: "4px 0", cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.55 : 1, textAlign: "left", fontFamily: HZ_BODY, fontSize: 13, color: HZ.text }}>
      <span aria-hidden style={{ width: 30, height: 17, borderRadius: 999, flex: "none", position: "relative", transition: "background .15s ease",
        background: on ? HZ.cyan : HZ.surface2, border: `1px solid ${on ? HZ.cyan : HZ.border}`, boxShadow: on ? `0 0 10px -2px ${HZ.cyan}` : "none" }}>
        <span style={{ position: "absolute", top: 2, left: on ? 15 : 2, width: 11, height: 11, borderRadius: "50%", transition: "left .15s ease",
          background: on ? HZ.chipText : HZ.textMuted }} />
      </span>
      <span>{children}</span>
    </button>
  );
}

// accountSaved: the office has a saved mail account (the dialog's settings row); accountActive: its Active tick as saved.
export default function OfficeBookingNotices({ officeId, accountSaved, accountActive }) {
  const [view, setView] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.officeMail.bookingNotices(officeId).then(setView).catch(() => setView(null));
  }, [officeId, accountSaved, accountActive]);
  if (!view) return null;

  const save = async body => {
    setBusy(true);
    try {
      const next = await api.officeMail.updateBookingNotices(officeId, { enabled: view.enabled, events: view.events, ...body });
      setView(v => ({ ...v, ...next }));
      toast.success(next.enabled ? "Saved: the carrier's answers are e-mailed" : "Saved: no e-mails when the carrier answers");
    } catch (e) { toast.error(e.message); }
    finally { setBusy(false); }
  };
  const toggleEvent = (key, on) => save({ events: on ? [...view.events, key] : view.events.filter(k => k !== key) });
  const locked = busy || !accountSaved;
  const state = !accountSaved ? ["Mail account first", HZ.textFaint] : !view.enabled ? ["Off", HZ.textFaint]
    : !accountActive ? ["On · account inactive", HZ.warn] : ["On", HZ.good];

  return (
    <NextFrame testId="office-booking-notices" label="When the carrier answers a booking" right={<DotPill color={state[1]} testId="office-booking-notices-state">{state[0]}</DotPill>}
      style={{ marginBottom: 18 }}>
      <Switch on={!!view.enabled} disabled={locked} testId="office-booking-notices-enabled" onChange={on => save({ enabled: on })}>
        <b>E-mail the shipment's addresses when the carrier answers its booking</b>
      </Switch>
      {!accountSaved && <div style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.warn }}>Save the mail account above first: the e-mails are sent from it.</div>}
      {accountSaved && view.enabled && !accountActive && (
        <div style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.warn }}>The mail account is not Active, so nothing goes out until it is ticked and saved.</div>
      )}
      <div role="group" aria-label="Which answers send an e-mail" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))", gap: "2px 16px",
        paddingLeft: 4, opacity: view.enabled ? 1 : 0.6 }}>
        {(view.choices || []).map(c => (
          <Switch key={c.key} on={view.events.includes(c.key)} disabled={locked || !view.enabled} testId={`office-booking-notices-event-${c.key}`}
            onChange={on => toggleEvent(c.key, on)}>{c.label}</Switch>
        ))}
      </div>
      {(view.choices || []).some(c => c.optIn) && (
        <div style={{ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted, marginTop: -4 }}>
          {(view.choices || []).filter(c => c.optIn).map(c => c.label.replace(/ \(.*\)$/, "")).join(", ")} stays off unless switched on here, even with every other answer on.
        </div>
      )}
      <div style={factGridStyle(2)}>
        <Fact label="Who gets it">The addresses on each shipment's Carrier Booking → Details</Fact>
        <Fact label="Sent from">This office's mail account</Fact>
        <Fact label="Attached">The Booking Confirmation (BC01), when confirmed</Fact>
        <Fact label="Copy">The shipment's export operator (whoever sent the booking request)</Fact>
      </div>
      <div style={{ fontFamily: HZ_MONO, fontSize: 10.5, color: HZ.textMuted }}>This office's shipments are the ones it is the export office of. Off for every office until switched on here.</div>
    </NextFrame>
  );
}
