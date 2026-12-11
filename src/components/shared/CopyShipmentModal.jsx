// Copy a shipment (C3, 2026-12-08): mockup "Charge Codes, Retries, E-mails and Copy", https://claude.ai/artifact/XV6vQpWDHEjkmJbFRtSXZh
// (C3), the user's answers 11 A (containers without weights), 12 A (1 to 10 copies), 13 A (the header's icon row and the
// Shipments list's row menu), space not copied. Trade Horizon Next. What the copy takes, ticked; what every shipment needs is
// ticked and locked (the shipment's rules, §8.64), so only containers and services can be left out. GET/POST
// /api/shipments/:id/copy (lib/shipment-copy.js). Portaled: the header it opens from has a backdrop-filter (CLAUDE.md).
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../../api";
import { toast } from "../../toast";
import { Modal } from "../primitives/Modal";
import Spinner from "../primitives/Spinner";
import { HZ, HZ_BODY, HZ_MONO, useHorizonFonts } from "../../pages/shipments/shipmentDetailTheme";
import { ctaStyle, pillBtnStyle, sectionLabelStyle } from "../../pages/shipments/schedules/SchedulesParts";

export const copyButtonText = (n, busy) => (busy ? "Copying…" : `Create ${n} ${n === 1 ? "copy" : "copies"}`);
// The copies field's value as a number of copies, or null when it isn't 1 to max.
export const copiesOf = (text, max = 10) => {
  const n = Number(String(text).trim());
  return Number.isInteger(n) && n >= 1 && n <= max ? n : null;
};

export default function CopyShipmentModal({ shipmentId, onClose, onDone }) {
  useHorizonFonts();
  const [o, setO] = useState(null);
  const [take, setTake] = useState({ containers: true, services: true });
  const [count, setCount] = useState("1");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api.shipments.copyOptions(shipmentId).then(opts => {
      if (!live) return;
      setO(opts);
      const g = Object.fromEntries(opts.groups.map(x => [x.key, x]));
      setTake({ containers: !!g.containers?.on, services: !!g.services?.on });
    }).catch(e => { toast.error(e.message); onClose(); });
    return () => { live = false; };
  }, [shipmentId]); // eslint-disable-line react-hooks/exhaustive-deps

  const shell = body => createPortal(body, document.body);
  if (!o) return shell(<Modal title={`Copy ${shipmentId}`} onClose={onClose} width={680}><Spinner /></Modal>);

  const n = copiesOf(count, o.maxCopies);
  const problem = n === null ? `Copies: a whole number from 1 to ${o.maxCopies}.` : "";
  const run = async () => {
    if (problem) return;
    setBusy(true);
    try {
      const r = await api.shipments.copy(o.shipmentId, { containers: take.containers, services: take.services, copies: n });
      toast.success(r.ids.length === 1 ? `Copied to ${r.ids[0]}. Pick its sailing on Contracts & Schedules.`
        : `${r.ids.length} copies: ${r.ids.join(", ")}. The first opens on Contracts & Schedules; the others are in the Shipments list.`);
      onDone?.(r);
    } catch (e) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  return shell(
    <Modal title={`Copy ${o.shipmentId}`} onClose={() => !busy && onClose()} width={680} data-testid="copy-shipment-modal">
      <div style={{ display: "flex", flexDirection: "column", gap: 16, fontFamily: HZ_BODY, color: HZ.text }}>
        <span style={{ fontSize: 12.5, color: HZ.textMuted }}>A new shipment with what you tick. Dates, the sailing and everything that happened to this one stay behind.</span>

        <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {o.groups.map(g => {
            const optional = !g.locked && g.available !== false;
            const on = g.locked ? g.on : optional && !!take[g.key];
            return (
              <label key={g.key} data-testid={`copy-group-${g.key}`} data-locked={g.locked || undefined}
                title={g.locked ? "Every shipment needs it, so the copy always takes it" : undefined}
                style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "8px 12px", borderRadius: 10,
                  border: `1px solid ${on ? `color-mix(in srgb, ${HZ.cyan} 45%, ${HZ.border})` : HZ.border}`, background: on ? HZ.cyanBg : HZ.tint,
                  cursor: optional ? "pointer" : "default", opacity: !g.locked && g.available === false ? 0.65 : 1 }}>
                <input type="checkbox" checked={on} disabled={!optional || busy} aria-label={g.label} style={{ marginTop: 3 }}
                  onChange={() => optional && setTake(t => ({ ...t, [g.key]: !t[g.key] }))} />
                <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                  <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <b style={{ fontSize: 13 }}>{g.label}</b>
                    {g.locked && <span style={{ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: HZ.textMuted,
                      border: `1px solid ${HZ.border}`, borderRadius: 5, padding: "0 6px" }}>always</span>}
                  </span>
                  <span data-testid={`copy-group-${g.key}-summary`} style={{ fontSize: 12, color: g.warn ? HZ.warn : HZ.textMuted, lineHeight: 1.45, overflowWrap: "anywhere" }}>{g.summary}</span>
                </span>
              </label>
            );
          })}
        </section>

        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <label htmlFor="copy-count" style={sectionLabelStyle()}>Copies</label>
          <input id="copy-count" data-testid="copy-count" type="number" min={1} max={o.maxCopies} value={count} disabled={busy}
            aria-invalid={problem ? "true" : undefined} onChange={e => setCount(e.target.value)}
            style={{ width: 70, fontFamily: HZ_MONO, fontSize: 13, color: HZ.text, background: HZ.surface2, border: `1px solid ${problem ? HZ.warn : HZ.border}`,
              borderRadius: 10, padding: "6px 10px" }} />
          <span style={{ fontSize: 12, color: HZ.textMuted }}>each with its own new SHP number</span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))", gap: "8px 18px", padding: "10px 12px", borderRadius: 10,
          background: HZ.tint, border: `1px solid ${HZ.border}` }}>
          <span><span style={{ ...sectionLabelStyle(), display: "block", marginBottom: 3 }}>Never copied</span><span style={{ fontSize: 12, color: HZ.textMuted, lineHeight: 1.5 }}>{o.neverCopied}</span></span>
          <span><span style={{ ...sectionLabelStyle(), display: "block", marginBottom: 3 }}>After</span><span style={{ fontSize: 12, color: HZ.textMuted, lineHeight: 1.5 }}>
            {n && n > 1 ? "Opens the first copy on Contracts & Schedules to pick a sailing; the others are in the Shipments list" : "Opens the copy on Contracts & Schedules to pick a sailing"}</span></span>
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap" }}>
          <span data-testid="copy-message" style={{ marginRight: "auto", fontSize: 12.5, color: problem ? HZ.warn : HZ.textMuted }}>{problem}</span>
          <button type="button" onClick={onClose} disabled={busy} style={pillBtnStyle({ disabled: busy })} data-testid="copy-cancel">Cancel</button>
          <button type="button" onClick={run} disabled={busy || !!problem} style={ctaStyle({ disabled: busy || !!problem })} data-testid="copy-submit">
            {copyButtonText(n || 1, busy)}</button>
        </div>
      </div>
    </Modal>
  );
}
