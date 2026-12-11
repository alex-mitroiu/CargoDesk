// Put a split part back into the order's first shipment (C1 question 6 A; mockup c5ba86a6 "Putting a part back"). Trade Horizon
// Next. The steps depend on where each booking stands: the first shipment's carrier is told first (an update, or an amendment
// of a confirmed booking), and the part's booking goes once it confirms; if the carrier declines, nothing moves.
// GET/POST /api/shipments/:id/put-back (lib/shipment-split.js).
import { useEffect, useState } from "react";
import { api } from "../../api";
import { toast } from "../../toast";
import { Modal } from "../primitives/Modal";
import Spinner from "../primitives/Spinner";
import { HZ, HZ_BODY, HZ_MONO, useHorizonFonts } from "../../pages/shipments/shipmentDetailTheme";
import { ctaStyle, pillBtnStyle } from "../../pages/shipments/schedules/SchedulesParts";

// The steps, in order, for the two bookings' states (none | pending | confirmed). Exported for the tests.
export function putBackSteps(o) {
  const carrier = o.carrierCode || "the carrier", n = o.containers.length, into = o.intoId, part = o.partId;
  const tell = o.intoBooking.state !== "none", amend = o.intoBooking.state === "confirmed";
  const steps = [];
  if (tell) steps.push({ tone: HZ.warn, k: carrier, h: amend
      ? <><b>{into}: ask {carrier} to amend</b> booking {o.intoBooking.reference || ""}, {o.intoContainers} → {o.intoContainers + n} containers.</>
      : <><b>{into}: send {carrier} an update</b>, {o.intoContainers} → {o.intoContainers + n} containers.</>,
    sub: amend ? "DCSA: an amendment of a confirmed booking. The containers are on it from now; the part's booking stays until then."
      : `DCSA: an updated booking request; ${carrier} hasn't confirmed it yet, so it answers the new one.` });
  const when = tell ? `When ${carrier} confirms` : "Now";
  const cancelled = { tone: HZ.cyan, h: <>{n === 1 ? "The container stays" : `The ${n} containers stay`} on {into}; <b>{part} becomes Cancelled</b>, "Put back into {into}".</> };
  if (o.partBooking.state === "confirmed") {
    steps.push({ tone: HZ.warn, k: when, h: <><b>Ask {carrier} to cancel</b> {part}'s booking {o.partBooking.reference || ""}.</>,
      sub: "DCSA: the cancellation of a confirmed booking; the carrier answers it, as for any cancelled booking." });
    steps.push({ ...cancelled, k: `When ${carrier} confirms the cancellation` });
  } else if (o.partBooking.state === "pending") {
    steps.push({ tone: HZ.warn, k: when, h: <><b>{part}'s booking request is withdrawn</b> (DCSA: booking request CANCELLED).</>, sub: "Allowed while the carrier hasn't confirmed it." });
    steps.push({ ...cancelled, k: "Then" });
  } else {
    steps.push({ ...cancelled, k: when, sub: `${part} sent the carrier nothing, so there's nothing to cancel there.` });
  }
  return steps;
}

export default function PutBackModal({ shipment, onClose, onDone }) {
  useHorizonFonts();
  const [o, setO] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    api.shipments.putBackOptions(shipment.id).then(x => { if (live) setO(x); }).catch(e => { toast.error(e.message); onClose(); });
    return () => { live = false; };
  }, [shipment.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!o) return <Modal title={`Put ${shipment.id} back`} onClose={onClose} width={640}><Spinner /></Modal>;

  const carrier = o.carrierCode || "the carrier", locked = o.containers.filter(c => c.lockedReason);
  const tell = o.intoBooking.state !== "none";
  const problem = o.open ? `${o.partId} is already being put back.` : !o.containers.length ? `${o.partId} has no containers to put back.`
    : locked.length ? `Its containers can't go back now: ${locked.map(c => `${c.number || c.id}: ${c.lockedReason}`).join("; ")}.` : "";
  const label = tell ? `Ask ${carrier}` : o.partBooking.state === "confirmed" ? `Ask ${carrier} to cancel` : "Put back";
  const go = async () => {
    setBusy(true);
    try {
      const r = await api.shipments.putBack(o.partId);
      const pb = r.putBack;
      toast.success(pb.status === "done" ? `Put back. ${o.partId} is Cancelled; its containers are on ${o.intoId}.`
        : pb.status === "amending" ? `Sent to ${carrier}: the containers are on ${o.intoId}. ${o.partId}'s booking goes once ${carrier} confirms.`
        : pb.status === "cancelling" ? `Asked ${carrier} to cancel ${o.partId}'s booking; the containers are on ${o.intoId}.`
        : `${o.partId} wasn't put back: ${pb.note}`);
      onDone?.(r);
    } catch (e) { toast.error(e.message); }
    finally { setBusy(false); }
  };
  return (
    <Modal title={`Put ${o.partId} back into ${o.intoId}`} onClose={() => !busy && onClose()} width={640} data-testid="put-back-modal">
      <div style={{ display: "flex", flexDirection: "column", gap: 14, fontFamily: HZ_BODY, color: HZ.text }}>
        <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55 }}>
          {o.containers.length === 1 ? "Its container" : `Its ${o.containers.length} containers`} (<span style={{ fontFamily: HZ_MONO, fontSize: 12.5 }}>{o.containers.map(c => c.number || c.id).join(", ")}</span>)
          {o.containers.length === 1 ? " goes" : " go"} back to {o.intoId}{o.intoVessel ? <> and its sailing, {o.intoVessel}</> : null}.</p>
        <ol data-testid="put-back-steps" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {putBackSteps(o).map((s, i) => (
            <li key={i} style={{ display: "flex", flexDirection: "column", gap: 3, padding: "8px 12px", borderLeft: `3px solid ${s.tone}`, borderRadius: 6, background: HZ.tint, fontSize: 13 }}>
              <span style={{ fontFamily: HZ_MONO, fontSize: 10.5, letterSpacing: ".06em", textTransform: "uppercase", color: HZ.textMuted }}>{s.k}</span>
              <span>{s.h}</span>
              {s.sub && <span style={{ fontSize: 12, color: HZ.textMuted, lineHeight: 1.5 }}>{s.sub}</span>}
            </li>
          ))}
        </ol>
        {tell && <p style={{ margin: 0, fontSize: 12.5, color: HZ.textMuted }}>The order matters: {o.intoId} is {o.intoBooking.state === "confirmed" ? "amended" : "updated"} first, and {o.partId}'s booking goes only once {carrier} confirms. If {carrier} declines, nothing moves and both bookings stand.</p>}
        <div style={{ display: "flex", gap: 10, alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap" }}>
          <span data-testid="put-back-message" style={{ marginRight: "auto", fontSize: 12.5, color: problem ? HZ.warn : HZ.textMuted }}>{problem}</span>
          <button type="button" onClick={onClose} disabled={busy} style={pillBtnStyle({ disabled: busy })} data-testid="put-back-cancel">Cancel</button>
          <button type="button" onClick={go} disabled={busy || !!problem} style={ctaStyle({ disabled: busy || !!problem })} data-testid="put-back-submit">
            {busy ? "Sending…" : label}</button>
        </div>
      </div>
    </Modal>
  );
}
