// Split a shipment (C1, TKT-7ZSQ0F): mockup "Split and Combine", https://claude.ai/code/artifact/c5ba86a6-a6dd-4746-8528-51382ae85ad5,
// all seven recommendations approved 2026-12-06. Trade Horizon Next. The containers that move (a row that can't says why),
// the sailing the new part takes, and what happens: the new part, what the original keeps, what to tell the carrier, the
// space, the costs. GET/POST /api/shipments/:id/split (lib/shipment-split.js). `preselect` { count, sailing }: the partial
// confirmation's "Book the other N separately" picks the last N containers that can move, and the next sailing.
import { useEffect, useMemo, useState } from "react";
import { api } from "../../api";
import { toast } from "../../toast";
import { Modal } from "../primitives/Modal";
import Spinner from "../primitives/Spinner";
import { HZ, HZ_BODY, HZ_MONO, useHorizonFonts } from "../../pages/shipments/shipmentDetailTheme";
import { ctaStyle, pillBtnStyle, sectionLabelStyle, fmtDay } from "../../pages/shipments/schedules/SchedulesParts";

const teuOf = c => (String(c.size) === "20" ? 1 : 2);
const countBy = list => {
  const m = new Map();
  for (const c of list) m.set(c.code || "?", (m.get(c.code || "?") || 0) + 1);
  return [...m].map(([code, n]) => `${n} × ${code}`).join(", ") || "no containers";
};
const sailingLine = s => s ? `${[s.vesselName, s.voyageNumber].filter(Boolean).join(" ")}${s.etd ? ` · ETD ${fmtDay(s.etd)}` : ""}${s.eta ? ` · ETA ${fmtDay(s.eta)}` : ""}` : "";
const money = (amount, currency) => `${currency || "USD"} ${Number(amount || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

export default function SplitShipmentModal({ shipment, preselect = null, onClose, onDone }) {
  useHorizonFonts();
  const [o, setO] = useState(null);
  const [sel, setSel] = useState(new Set());
  const [sailing, setSailing] = useState("later");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api.shipments.splitOptions(shipment.id).then(opts => {
      if (!live) return;
      setO(opts);
      const movable = opts.containers.filter(c => !c.lockedReason);
      if (preselect?.count) setSel(new Set(movable.slice(-preselect.count).map(c => c.id)));
      const want = preselect?.sailing || (opts.sailings.next ? "next" : opts.sailings.same ? "same" : "later");
      setSailing(want === "next" && !opts.sailings.next ? "later" : want === "same" && !opts.sailings.same ? "later" : want);
    }).catch(e => { toast.error(e.message); onClose(); });
    return () => { live = false; };
  }, [shipment.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const moving = useMemo(() => (o?.containers || []).filter(c => sel.has(c.id)), [o, sel]);
  const staying = useMemo(() => (o?.containers || []).filter(c => !sel.has(c.id)), [o, sel]);
  if (!o) return <Modal title={`Split ${shipment.id}`} onClose={onClose} width={720}><Spinner /></Modal>;

  const total = o.containers.length, k = moving.length, stays = total - k;
  const carrier = o.booking.carrierCode || o.carrierCode || "the carrier";
  const rootId = o.order?.parts?.length ? o.order.rootId : o.shipmentId;
  const partNo = o.order?.parts?.length ? Math.max(...o.order.parts.map(p => p.part || 1)) + 1 : 2;
  const chosen = sailing === "same" ? o.sailings.same : sailing === "next" ? o.sailings.next : null;
  const toggle = id => setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const partBooking = chosen ? `The new part sends its own booking request: ${countBy(moving)} on ${[chosen.vesselName, chosen.voyageNumber].filter(Boolean).join(" ")}.`
    : "The new part sends its own booking request once it has a sailing.";
  const b = o.booking;
  const carrierStep = b.state === "pending"
    ? { tone: HZ.warn, k: carrier, h: <><b>{o.shipmentId}: Send update</b> to {carrier}, {total} → {stays} containers.</>, sub: `${carrier} hasn't answered yet, so it answers the update; Carrier Booking shows the shipment changed since sent. ${partBooking}` }
    : b.state === "confirmed"
      ? { tone: HZ.warn, k: carrier, h: <><b>{o.shipmentId}: ask {carrier} to amend</b> booking {b.reference || ""}, {total} → {stays} containers.</>, sub: `${carrier} keeps all ${total} until it confirms the amendment. ${partBooking}` }
      : b.state === "partial"
        ? (stays === b.confirmed
          ? { tone: HZ.good, k: carrier, h: <><b>{o.shipmentId}: nothing to send.</b> Its {stays} containers are what {carrier} confirmed.</>, sub: partBooking }
          : { tone: HZ.warn, k: carrier, h: <><b>{o.shipmentId}: ask {carrier} to amend</b> booking {b.reference || ""} to {stays} containers.</>, sub: `${carrier} confirmed ${b.confirmed}; the shipment would keep ${stays}. ${partBooking}` })
        : { tone: HZ.cyan, k: carrier, h: <><b>Nothing to tell {carrier} yet.</b> Each shipment sends its own booking request.</>, sub: chosen ? partBooking : "" };
  const steps = [
    { tone: HZ.cyan, k: "New shipment", h: <><b>A new shipment, part {partNo} of {rootId}</b>, with {countBy(moving)}{k ? ` (${moving.map(c => c.number || "no number yet").join(", ")})` : ""}.</>,
      sub: `Copied: parties, offices, Incoterm, payment terms, commodity, ${o.contractRef ? `contract ${o.contractRef} and its routing line` : "the contract type"}${o.allocationId ? ", the space configuration" : ""}, the services with their vendor and stops (times are per container, so not copied). Not copied: documents, the B/L number, the booking, Shipping Instructions, VGM, customs filings, messages.` },
    { tone: HZ.cyan, k: o.shipmentId, h: <><b>Keeps {countBy(staying)}</b>{o.order?.parts?.length ? "." : " and becomes part 1 of 2."}</>, sub: "" },
    carrierStep,
    ...(o.allocationId ? [{ tone: HZ.violet, k: "Space", h: <>{o.shipmentId} counts <b>{staying.reduce((n, c) => n + teuOf(c), 0)} TEU</b>; the new part takes <b>{moving.reduce((n, c) => n + teuOf(c), 0)} TEU</b> of the same space configuration{chosen?.etd ? `, in the week of ${fmtDay(chosen.etd)}` : ""}.</>,
      sub: `Until its booking request goes to ${carrier}, the new part only holds that space, under the hold rule.` }] : []),
    { tone: HZ.amber, k: "Costs", h: o.contractType === "Central" && o.contractRef
        ? <>Contract lines are worked out again on both, per container: one more B/L, one more B/L fee.</>
        : <>No contract lines to work out again{o.spotOfferId ? `: the spot offer and its lines stay on ${o.shipmentId}` : ""}.</>,
      sub: o.handEntered.length ? `Not from the contract, these stay on ${o.shipmentId}: ${o.handEntered.map(l => `${l.type} ${l.chargeCode} ${money(l.amount, l.currency)}`).join(", ")}. Move what belongs to the new part yourself.` : "" },
  ];

  const problem = o.whole ? o.whole
    : k === 0 ? "Pick the containers that move to the new part."
    : k >= total ? `Leave at least one container on ${o.shipmentId}. To move them all, change its sailing instead.` : "";
  const split = async () => {
    setBusy(true);
    try {
      const r = await api.shipments.split(o.shipmentId, { containerIds: [...sel], sailing });
      toast.success(`Split. ${r.partId} has ${countBy(moving)}${chosen ? ` on ${[chosen.vesselName, chosen.voyageNumber].filter(Boolean).join(" ")}` : ""}. Next: send its booking request from Carrier Booking.`);
      if (r.sailingNote) toast.warning(`The sailing wasn't saved on ${r.partId}: ${r.sailingNote}`);
      onDone?.(r);
    } catch (e) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  const row = { display: "grid", gridTemplateColumns: "22px minmax(110px,1fr) 70px 100px 80px", gap: 10, alignItems: "center" };
  return (
    <Modal title={`Split ${o.shipmentId}`} onClose={() => !busy && onClose()} width={760} data-testid="split-shipment-modal">
      <div style={{ display: "flex", flexDirection: "column", gap: 18, fontFamily: HZ_BODY, color: HZ.text }}>
        <span style={{ fontSize: 12.5, color: HZ.textMuted }}>{[o.shipper, o.consignee].filter(Boolean).join(" → ")}</span>

        <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={sectionLabelStyle()}>Containers that move to the new part</span>
          <div style={{ ...row, fontSize: 11, color: HZ.textMuted, fontFamily: HZ_MONO }}><span /><span>Container</span><span>Type</span><span style={{ textAlign: "right" }}>Gross</span><span style={{ textAlign: "right" }}>Packages</span></div>
          {o.containers.map(c => {
            const on = sel.has(c.id), locked = !!c.lockedReason;
            return (
              <label key={c.id} data-testid={`split-container-${c.id}`} data-locked={locked || undefined} style={{ display: "flex", flexDirection: "column", gap: 3, padding: "8px 10px", borderRadius: 10,
                border: `1px solid ${on ? `color-mix(in srgb, ${HZ.cyan} 55%, ${HZ.border})` : HZ.border}`, background: on ? HZ.cyanBg : HZ.tint,
                opacity: locked ? 0.75 : 1, cursor: locked ? "not-allowed" : "pointer" }}>
                <span style={row}>
                  <input type="checkbox" checked={on} disabled={locked || busy} onChange={() => toggle(c.id)} aria-label={`Move ${c.number || c.id}`} />
                  <span style={{ fontFamily: HZ_MONO, fontSize: 12.5 }}>{c.number || <i style={{ color: HZ.textMuted }}>no number yet</i>}</span>
                  <span style={{ fontFamily: HZ_MONO, fontSize: 12.5 }}>{c.code}</span>
                  <span style={{ fontSize: 12.5, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{c.grossWeightKg != null ? `${Number(c.grossWeightKg).toLocaleString("en-US")} kg` : "—"}</span>
                  <span style={{ fontSize: 12.5, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{c.packages != null ? `${c.packages} ${c.packageCode}`.trim() : "—"}</span>
                </span>
                {locked && <span style={{ fontSize: 11.5, color: HZ.warn, paddingLeft: 32 }}>{c.lockedReason}.</span>}
              </label>
            );
          })}
        </section>

        <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={sectionLabelStyle()}>The new part sails on</span>
          {[["same", "The same sailing", o.sailings.same ? sailingLine(o.sailings.same) : `${o.shipmentId} has no sailing yet`, !!o.sailings.same],
            ["next", "The next sailing", o.sailings.next ? sailingLine(o.sailings.next) : `${carrier} has no later sailing in the next 8 weeks`, !!o.sailings.next],
            ["later", "Pick it later", "On the new part's Contracts & Schedules page", true]].map(([key, label, sub, can]) => (
            <label key={key} data-testid={`split-sailing-${key}`} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "9px 12px", borderRadius: 10,
              border: `1px solid ${sailing === key ? `color-mix(in srgb, ${HZ.cyan} 55%, ${HZ.border})` : HZ.border}`, background: sailing === key ? HZ.cyanBg : "transparent",
              opacity: can ? 1 : 0.55, cursor: can ? "pointer" : "not-allowed" }}>
              <input type="radio" name="split-sailing" value={key} checked={sailing === key} disabled={!can || busy} onChange={() => setSailing(key)} style={{ marginTop: 3 }} />
              <span style={{ display: "flex", flexDirection: "column", gap: 2 }}><b style={{ fontSize: 13 }}>{label}</b><span style={{ fontSize: 12, color: HZ.textMuted }}>{sub}</span></span>
            </label>
          ))}
        </section>

        <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={sectionLabelStyle()}>What happens</span>
          <ol data-testid="split-steps" style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            {steps.map((s, i) => (
              <li key={i} style={{ display: "flex", flexDirection: "column", gap: 3, padding: "8px 12px", borderLeft: `3px solid ${s.tone}`, borderRadius: 6, background: HZ.tint, fontSize: 13 }}>
                <span style={{ fontFamily: HZ_MONO, fontSize: 10.5, letterSpacing: ".06em", textTransform: "uppercase", color: HZ.textMuted }}>{s.k}</span>
                <span>{s.h}</span>
                {s.sub && <span style={{ fontSize: 12, color: HZ.textMuted, lineHeight: 1.5 }}>{s.sub}</span>}
              </li>
            ))}
          </ol>
        </section>

        <div style={{ display: "flex", gap: 10, alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap" }}>
          <span data-testid="split-message" style={{ marginRight: "auto", fontSize: 12.5, color: problem ? HZ.warn : HZ.textMuted }}>
            {problem || `${k} of ${total} containers move.`}</span>
          <button type="button" onClick={onClose} disabled={busy} style={pillBtnStyle({ disabled: busy })} data-testid="split-cancel">Cancel</button>
          <button type="button" onClick={split} disabled={busy || !!problem} style={ctaStyle({ disabled: busy || !!problem })} data-testid="split-submit">
            {busy ? "Splitting…" : "Split into 2 shipments"}</button>
        </div>
      </div>
    </Modal>
  );
}
