import { useState, useEffect, useCallback } from "react";
import { api } from "../../api";
import { HZ, HZ_MONO, HZ_BODY } from "../../pages/shipments/shipmentDetailTheme";

// ─── "Before you send" (the CarrierBooking API Hub, story H8, 2026-12-01, mockup 77800e4c screen 3) ───────────────────
// For a carrier with its own API, always on the page beside Send Booking Request (the user's decision 3 of 2026-12-01):
// what stops the send (CargoDesk's DCSA checks and the carrier's own rules), what the carrier has no field for (never a
// refusal), and what it will receive, beside the DCSA booking. GET …/carrier-booking/preview: nothing is sent. The page
// keeps Send disabled while something is needed (onNeeds).
//
// reloadKey: anything that changes it reads the preview again (the page passes its own loads and the extension's saves).

const tag = color => ({ display: "inline-flex", fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".04em", padding: "2px 8px", borderRadius: 5, whiteSpace: "nowrap",
  color, background: `color-mix(in srgb, ${color} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 40%, transparent)` });
const secLabel = { fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted, marginBottom: 6, display: "block" };
const item = tone => ({ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12.5, padding: "7px 10px", borderRadius: 8, lineHeight: 1.45,
  border: `1px solid color-mix(in srgb, ${tone} 32%, transparent)`, background: `color-mix(in srgb, ${tone} 10%, transparent)` });
const segBtn = on => ({ fontFamily: HZ_BODY, fontSize: 11.5, fontWeight: 600, border: 0, borderRadius: 999, padding: "4px 11px", cursor: "pointer",
  color: on ? HZ.chipText : HZ.textMuted, background: on ? HZ.gradCyan : "transparent" });

export default function BeforeYouSend({ shipmentId, reloadKey, onNeeds }) {
  const [preview, setPreview] = useState(null);
  const [which, setWhich] = useState("carrier");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    try { setPreview(await api.carrierBooking.preview(shipmentId)); }
    catch (e) { setPreview({ error: e.message || "The check couldn't run" }); }
    setBusy(false);
  }, [shipmentId]);
  useEffect(() => { load(); }, [load, reloadKey]);

  // A check that couldn't run blocks nothing here: the send runs the same checks and says why if it refuses.
  const ownApi = !!preview?.connector?.ownApi && !preview?.error;
  const needs = [...(preview?.dcsaProblems || []), ...(preview?.problems || [])];
  useEffect(() => { onNeeds?.(ownApi ? needs.length : 0); }, [ownApi, needs.length, onNeeds]);
  if (!ownApi) return null;

  const carrier = preview.connector?.carrierName || "The carrier";
  const shown = which === "carrier" ? preview.carrierRequest : preview.dcsaRequest;
  return (
    <div data-testid="before-you-send" style={{ display: "grid", gap: 12, padding: "14px 16px", borderRadius: 12, border: `1px solid ${HZ.border}`, background: HZ.tint }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontFamily: HZ_BODY, fontSize: 14, fontWeight: 700, color: HZ.text }}>Before you send</span>
          <span style={tag(HZ.violet)}>{carrier}'s own API</span>
          {preview.connector?.demo && <span style={tag(HZ.textMuted)}>DEMO</span>}
        </div>
        <button type="button" onClick={load} disabled={busy} data-testid="before-you-send-check"
          style={{ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, borderRadius: 999, padding: "5px 12px", background: HZ.surface2, color: HZ.text, border: `1px solid ${HZ.border}`, cursor: busy ? "wait" : "pointer" }}>
          {busy ? "Checking…" : "Check again"}</button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))", gap: 14 }}>
        <div style={{ display: "grid", gap: 12, alignContent: "start" }}>
          <div><span style={secLabel}>Needed before sending</span>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }} data-testid="before-you-send-needs">
              {needs.length ? needs.map((n, i) => <li key={i} style={item(HZ.crit)}><span aria-hidden style={{ fontFamily: HZ_MONO, fontWeight: 700, color: HZ.crit }}>✕</span><span>{n}</span></li>)
                : <li style={item(HZ.good)}><span aria-hidden style={{ fontFamily: HZ_MONO, fontWeight: 700, color: HZ.good }}>✓</span><span>Nothing: {carrier}'s checks pass, and its codes were found.</span></li>}
            </ul></div>
          <div><span style={secLabel}>Not sent: {carrier} has no field for it</span>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }} data-testid="before-you-send-dropped">
              {(preview.warnings || []).length ? preview.warnings.map((w, i) => <li key={i} style={item(HZ.warn)}><span aria-hidden style={{ fontFamily: HZ_MONO, fontWeight: 700, color: HZ.warn }}>!</span><span>{w}</span></li>)
                : <li style={{ fontSize: 12.5, color: HZ.textMuted }}>Nothing: everything in the DCSA booking has a place in {carrier}'s request.</li>}
            </ul>
            <span style={{ display: "block", marginTop: 6, fontSize: 11.5, color: HZ.textMuted }}>Never a refusal: the booking goes without it.</span></div>
          {(preview.bookingWarnings || []).length > 0 && (
            <div><span style={secLabel}>{carrier} may ask about</span>
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
                {preview.bookingWarnings.map((w, i) => <li key={i} style={item(HZ.info)}><span aria-hidden style={{ fontFamily: HZ_MONO, fontWeight: 700, color: HZ.info }}>i</span><span>{w}</span></li>)}
              </ul></div>
          )}
        </div>
        <div style={{ display: "grid", gap: 8, minWidth: 0, alignContent: "start" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ ...secLabel, marginBottom: 0 }}>What {carrier} will receive</span>
            <div role="group" aria-label="Which request" style={{ display: "inline-flex", gap: 2, padding: 3, border: `1px solid ${HZ.border}`, borderRadius: 999, background: HZ.surface2 }}>
              <button type="button" aria-pressed={which === "carrier"} style={segBtn(which === "carrier")} onClick={() => setWhich("carrier")} data-testid="before-you-send-carrier-json">{carrier} request</button>
              <button type="button" aria-pressed={which === "dcsa"} style={segBtn(which === "dcsa")} onClick={() => setWhich("dcsa")} data-testid="before-you-send-dcsa-json">DCSA booking</button>
            </div>
          </div>
          {shown ? (
            <pre tabIndex={0} data-testid="before-you-send-json" style={{ margin: 0, fontFamily: HZ_MONO, fontSize: 11, lineHeight: 1.55, color: HZ.text, background: HZ.surfaceSolid,
              border: `1px solid ${HZ.border}`, borderRadius: 10, padding: "10px 12px", maxHeight: 340, overflow: "auto", whiteSpace: "pre" }}>{JSON.stringify(shown, null, 2)}</pre>
          ) : (
            <div style={{ fontSize: 12.5, color: HZ.textMuted, padding: "10px 12px", border: `1px dashed ${HZ.border}`, borderRadius: 10 }}>
              {which === "carrier" ? `${carrier}'s request is built once the items on the left are stated.` : "The DCSA booking can't be built yet: see the items on the left."}</div>
          )}
          <span style={{ fontSize: 11.5, color: HZ.textMuted }}>Both are kept with the message once it's sent.</span>
        </div>
      </div>
    </div>
  );
}
