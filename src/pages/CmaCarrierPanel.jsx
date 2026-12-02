import { useState, useEffect, useCallback } from "react";
import { api } from "../api";
import { toast } from "../toast";
import { useAuth } from "../AuthContext";
import { HZ, HZ_MONO, HZ_BODY, HZ_DISPLAY, useHorizonFonts } from "./shipments/shipmentDetailTheme";
import { GlowEdge, frameStyle, sectionLabelStyle, pillBtnStyle, ctaStyle } from "./shipments/schedules/SchedulesParts";

// ─── Test Tools → Demo CMA CGM (the CarrierBooking API Hub, story H8, 2026-12-01, mockup 77800e4c screen 6) ─────────────
// Plays CMA CGM until there's real CMA access: connects CMDU to the demo's own API (lib/cma-simulator, admins), sets how the
// next booking request is answered (CMA's 201, a rejection AC2/AC5/AC7, or 202 with no reference yet), and makes CMA's
// decisions on its bookings: confirm (also on another voyage, or with fewer containers) or turn down. CMA sends no
// notifications, so after each decision CargoDesk asks CMA's shipment status at once, as its 15-minute check would.
// routes/cma-simulator.js. Trade Horizon Next.

const ANSWERS = [[null, "As normal (201)"], ["AC2_ERR", "No routing (AC2)"], ["AC5_ERR", "No space (AC5)"], ["AC7_ERR", "Too heavy (AC7)"], ["202", "No reference yet (202)"],
  // Connection failures (story TKT-CDKTEN): no answer in time, its system down.
  ["TIMEOUT", "No answer in time"], ["503", "System down (503)"]];
const tag = color => ({ display: "inline-flex", fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".04em", padding: "2px 8px", borderRadius: 5, whiteSpace: "nowrap",
  color, background: `color-mix(in srgb, ${color} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 40%, transparent)` });
const segWrap = { display: "inline-flex", gap: 2, padding: 3, border: `1px solid ${HZ.border}`, borderRadius: 999, background: HZ.tint, flexWrap: "wrap" };
const segBtn = on => ({ fontFamily: HZ_BODY, fontSize: 11.5, fontWeight: 600, border: 0, borderRadius: 999, padding: "4px 11px", cursor: "pointer",
  color: on ? HZ.chipText : HZ.textMuted, background: on ? HZ.gradCyan : "transparent" });
const inp = () => ({ fontFamily: HZ_MONO, fontSize: 12.5, color: HZ.text, background: HZ.surface2, border: `1px solid ${HZ.border}`, borderRadius: 8, padding: "5px 8px", minWidth: 0 });
const statusTone = s => ({ Confirmed: HZ.good, Cancelled: HZ.textMuted, Received: HZ.info }[s] || HZ.textMuted);
const cdTone = s => ({ Confirmed: HZ.good, Pending: HZ.cyan, Rejected: HZ.crit, Cancelled: HZ.textMuted }[s] || HZ.textMuted);

// One booking's decision being typed: another voyage, fewer containers, or the reason it's turned down.
function DecisionForm({ kind, booking, onDone, onCancel }) {
  const [voyage, setVoyage] = useState("");
  const [units, setUnits] = useState(() => Object.fromEntries((booking.cargos || []).map(c => [c.iso, String(Math.max(0, (c.quantity || 0) - 1))])));
  const [reason, setReason] = useState("No space on this sailing");
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const r = kind === "cancel" ? await api.cmaSim.cancel(booking.bookingReference, reason)
        : await api.cmaSim.confirm(booking.bookingReference, kind === "voyage" ? { voyageReference: voyage.trim() }
          : { units: Object.fromEntries(Object.entries(units).map(([k, v]) => [k, Math.max(0, Number(v) || 0)])) });
      toast.success(r.polled?.changed ? "Done: CargoDesk read CMA CGM's new status at once" : "Done at CMA CGM");
      if (r.polled && !r.polled.ok) toast.warning(`CargoDesk couldn't read the status: ${r.polled.error}`);
      onDone();
    } catch (e) { toast.error(e.message); }
    setBusy(false);
  };
  const ready = kind === "voyage" ? !!voyage.trim() : kind === "cancel" ? !!reason.trim() : true;
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: "8px 10px", borderRadius: 10, background: HZ.tint, border: `1px solid ${HZ.border}` }}>
      {kind === "voyage" && <label style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 12 }}>Voyage
        <input aria-label="Voyage reference" value={voyage} onChange={e => setVoyage(e.target.value.toUpperCase())} placeholder="e.g. 0FL3W" style={{ ...inp(), width: 110 }} /></label>}
      {kind === "units" && (booking.cargos || []).map(c => (
        <label key={c.iso} style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 12 }}>{c.iso} (asked {c.quantity})
          <input aria-label={`${c.iso} confirmed`} inputMode="numeric" value={units[c.iso] ?? ""} onChange={e => setUnits(u => ({ ...u, [c.iso]: e.target.value.replace(/\D/g, "") }))}
            style={{ ...inp(), width: 56 }} /></label>))}
      {kind === "cancel" && <label style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 12, flex: "1 1 260px" }}>Why
        <input aria-label="Why CMA CGM turns it down" value={reason} onChange={e => setReason(e.target.value)} style={{ ...inp(), fontFamily: HZ_BODY, flex: 1 }} /></label>}
      <button type="button" style={pillBtnStyle()} onClick={onCancel}>Back</button>
      <button type="button" data-testid="cma-sim-decide" style={ctaStyle({ disabled: busy || !ready })} disabled={busy || !ready} onClick={run}>
        {busy ? "Working…" : kind === "cancel" ? "Turn down" : "Confirm"}</button>
    </div>
  );
}

export default function CmaCarrierPanel({ navigate }) {
  useHorizonFonts();
  const { isAdmin } = useAuth();
  const [status, setStatus] = useState(null);
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState("");
  const [deciding, setDeciding] = useState(null); // { ref, kind }

  const load = useCallback(async () => {
    try {
      const s = await api.cmaSim.status();
      setStatus(s);
      setRows(s.available ? await api.cmaSim.bookings() : []);
    } catch (e) { toast.error(e.message); setRows([]); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const connect = async on => {
    setBusy("connect");
    try { await (on ? api.cmaSim.connect() : api.cmaSim.disconnect()); toast.success(on ? "CMDU now books through the demo CMA CGM" : "CMDU's demo connection removed"); await load(); }
    catch (e) { toast.error(e.message); }
    setBusy("");
  };
  const setAnswer = async answer => {
    try { const r = await api.cmaSim.nextAnswer(answer); setStatus(s => ({ ...s, nextAnswer: r.nextAnswer })); }
    catch (e) { toast.error(e.message); }
  };
  const confirmNow = async ref => {
    setBusy(ref);
    try {
      const r = await api.cmaSim.confirm(ref, {});
      toast.success(r.polled?.changed ? "Confirmed: CargoDesk read CMA CGM's new status at once" : "Confirmed at CMA CGM");
      if (r.polled && !r.polled.ok) toast.warning(`CargoDesk couldn't read the status: ${r.polled.error}`);
      await load();
    } catch (e) { toast.error(e.message); }
    setBusy("");
  };

  const th = { fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 600, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted, textAlign: "left", padding: "7px 8px", borderBottom: `1px solid ${HZ.border}` };
  const td = { padding: "9px 8px", borderBottom: `1px solid ${HZ.border}`, verticalAlign: "middle", fontSize: 12.5 };

  if (!status) return <div style={{ fontFamily: HZ_BODY, color: HZ.textMuted, padding: 20 }}>Loading…</div>;
  return (
    <div data-testid="cma-sim-panel" style={{ display: "grid", gap: 14, fontFamily: HZ_BODY, color: HZ.text }}>
      <section style={{ ...frameStyle(), overflow: "hidden", padding: "16px 20px", display: "grid", gap: 12 }}>
        <GlowEdge />
        <div style={{ position: "relative", display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div style={{ minWidth: 0, flex: "1 1 420px" }}>
            <span style={sectionLabelStyle()}>Test Tools</span>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", margin: "4px 0 4px" }}>
              <h2 style={{ fontFamily: HZ_DISPLAY, fontSize: 20, margin: 0 }}>Demo CMA CGM</h2>
              <span data-testid="cma-sim-connected" style={tag(status.connected ? HZ.good : HZ.textMuted)}>{status.connected ? "CONNECTED" : "NOT CONNECTED"}</span>
            </div>
            <p style={{ margin: 0, fontSize: 12.5, color: HZ.textMuted, maxWidth: 680 }}>
              {status.available === false ? "Off: the demo carriers are off in production unless App Settings → Demo carrier is on."
                : status.connected ? "CMDU books through CMA CGM's own API, played by this server, until you have CMA access."
                : status.otherConnection ? `CMDU already has a connection of its own (${status.otherConnection}): remove it in Carrier Integrations to use the demo.`
                : "Connect, and CMDU books through CMA CGM's own booking API, played by this server: the CMA connector, its sign-in and CMA's own rules, end to end."}
            </p>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" style={pillBtnStyle()} onClick={load}>Refresh</button>
            {isAdmin && status.available !== false && (status.connected
              ? <button type="button" data-testid="cma-sim-disconnect" style={{ ...pillBtnStyle({ disabled: !!busy }), color: HZ.crit }} disabled={!!busy} onClick={() => connect(false)}>Disconnect</button>
              : <button type="button" data-testid="cma-sim-connect" style={ctaStyle({ disabled: !!busy || !!status.otherConnection })} disabled={!!busy || !!status.otherConnection} onClick={() => connect(true)}>Connect</button>)}
          </div>
        </div>
        {status.available !== false && (
          <div style={{ position: "relative", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <span style={sectionLabelStyle()}>Next answer to a booking request</span>
            <div role="group" aria-label="Next answer to a booking request" style={segWrap} data-testid="cma-sim-next-answer">
              {ANSWERS.map(([k, t]) => <button key={t} type="button" aria-pressed={(status.nextAnswer || null) === k} style={segBtn((status.nextAnswer || null) === k)} onClick={() => setAnswer(k)}>{t}</button>)}
            </div>
          </div>
        )}
      </section>

      {status.available !== false && (
        <section style={{ ...frameStyle(), padding: "12px 16px 16px", display: "grid", gap: 10 }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
              <thead><tr>{["CMA reference", "Shipment", "Contract", "At CMA", "CargoDesk", ""].map((h, i) => <th key={i} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {rows === null ? <tr><td colSpan={6} style={{ ...td, color: HZ.textMuted }}>Loading…</td></tr>
                  : rows.length === 0 ? <tr><td colSpan={6} style={{ ...td, color: HZ.textMuted, textAlign: "center", padding: 24 }}>
                      No booking requests yet. Send one from a CMDU shipment's Carrier Booking → Details.</td></tr>
                  : rows.map(b => {
                    const open = b.status !== "Cancelled";
                    const d = deciding?.ref === b.bookingReference ? deciding.kind : null;
                    return [
                      <tr key={b.bookingReference} data-testid={`cma-sim-row-${b.bookingReference}`}>
                        <td style={{ ...td, fontFamily: HZ_MONO, fontWeight: 700 }}>{b.bookingReference}</td>
                        <td style={td}>{b.shipmentId
                          ? <button type="button" onClick={() => navigate?.("shipment-carrier-booking-review", b.shipmentId)}
                              style={{ background: "none", border: 0, padding: 0, cursor: "pointer", fontFamily: HZ_MONO, fontSize: 12.5, color: HZ.cyan }}>{b.shipmentId}</button>
                          : <span style={{ color: HZ.textMuted }}>—</span>}</td>
                        <td style={{ ...td, fontFamily: HZ_MONO, fontSize: 11.5 }}>{b.agreementReference || "—"}</td>
                        <td style={td}><span style={tag(statusTone(b.status))}>{String(b.status).toUpperCase()}</span></td>
                        <td style={td}>{b.cargoDeskBooking ? <span style={tag(cdTone(b.cargoDeskBooking.status))}>{String(b.cargoDeskBooking.status).toUpperCase()}</span>
                          : <span style={{ color: HZ.textMuted }}>—</span>}</td>
                        <td style={{ ...td, textAlign: "right" }}>
                          {open && !d && (
                            <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                              <button type="button" data-testid="cma-sim-confirm" style={pillBtnStyle({ disabled: busy === b.bookingReference })} disabled={busy === b.bookingReference} onClick={() => confirmNow(b.bookingReference)}>Confirm</button>
                              <button type="button" style={pillBtnStyle()} onClick={() => setDeciding({ ref: b.bookingReference, kind: "voyage" })}>Confirm on another voyage…</button>
                              {(b.cargos || []).some(c => c.quantity > 1) && <button type="button" style={pillBtnStyle()} onClick={() => setDeciding({ ref: b.bookingReference, kind: "units" })}>Fewer containers…</button>}
                              <button type="button" data-testid="cma-sim-turn-down" style={{ ...pillBtnStyle(), color: HZ.crit }} onClick={() => setDeciding({ ref: b.bookingReference, kind: "cancel" })}>Turn down…</button>
                            </div>
                          )}
                        </td>
                      </tr>,
                      d && <tr key={`${b.bookingReference}-d`}><td colSpan={6} style={{ padding: "6px 8px 10px", borderBottom: `1px solid ${HZ.border}` }}>
                        <DecisionForm kind={d} booking={b} onCancel={() => setDeciding(null)} onDone={() => { setDeciding(null); load(); }} /></td></tr>,
                    ];
                  })}
              </tbody>
            </table>
          </div>
          <p style={{ margin: 0, fontSize: 12, color: HZ.textMuted, maxWidth: 820 }}>After each decision CargoDesk asks CMA CGM's shipment status at once, as its 15-minute check would.
            Turn down = CMA CGM cancels the booking itself: rejected before a confirmation, declined after one.</p>
        </section>
      )}
    </div>
  );
}
