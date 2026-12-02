import { useState } from "react";
import { HZ, HZ_MONO, HZ_BODY } from "../../pages/shipments/shipmentDetailTheme";

// ─── The connection line (story TKT-CDKTEN, 2026-12-01, mockup da469eb5 screen 1) ─────────────────────────────────────
// When a call to the carrier failed: what didn't work, in a few words, who can fix it, the cause code and the reference the
// admin looks up (the user: "the user should be informed what actually did not work with some brief details"). A status of its
// own, beside the booking's DCSA status, never in it: a confirmed booking stays confirmed while its status checks fail.
//
// error: GET /api/shipments/:id/carrier-connection's `error` (lib/carrier-connections.js viewOf + known); carrier: its name.

const OPERATION = {
  "booking-request": "Booking request", "booking-update": "Update", "booking-amendment": "Amendment", "booking-cancel": "Cancellation",
  "status-check": "Status check", "si-submit": "Shipping Instructions", "si-update": "Shipping Instructions update", "vgm": "VGM declaration",
};
const RECEIVED = { yes: "Yes", no: "No", maybe: "Maybe: no answer came" };
const tone = code => (["CARRIER-TIMEOUT", "CARRIER-DOWN", "CARRIER-BAD-ANSWER"].includes(code) ? HZ.warn : HZ.crit);
export const fmtWhen = iso => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
export const fmtClock = iso => (iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "");
const pill = c => ({ display: "inline-flex", fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".04em", padding: "2px 8px", borderRadius: 5, whiteSpace: "nowrap",
  color: c, background: `color-mix(in srgb, ${c} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${c} 40%, transparent)` });

export default function ConnectionLine({ error, carrier = "The carrier", testId = "connection-line" }) {
  const [copied, setCopied] = useState(false);
  if (!error) return null;
  const c = tone(error.code);
  const copy = () => {
    try { navigator.clipboard?.writeText(error.ref); } catch { /* the reference is on screen anyway */ }
    setCopied(true); setTimeout(() => setCopied(false), 1200);
  };
  const again = error.tries > 1 ? ` · tried ${error.tries} times, last at ${fmtClock(error.lastTryAt)}` : "";
  const waiting = error.waitUntil && error.waitUntil > new Date().toISOString();
  return (
    <div data-testid={testId} data-code={error.code} style={{ display: "grid", gridTemplateColumns: "4px minmax(0,1fr)", border: `1px solid ${HZ.border}`, borderRadius: 12,
      overflow: "hidden", background: HZ.surface, fontFamily: HZ_BODY }}>
      <span aria-hidden style={{ background: c }} />
      <div style={{ padding: "12px 16px", display: "grid", gap: 7, minWidth: 0 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 10px", alignItems: "center" }}>
          <span style={{ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted }}>Connection</span>
          <span style={pill(c)}>{error.code}</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: HZ_MONO, fontSize: 12, fontWeight: 600, padding: "2px 4px 2px 10px",
            border: `1px solid ${HZ.border}`, borderRadius: 999, background: HZ.tint, color: HZ.text }}>
            <span data-testid={`${testId}-ref`}>{error.ref}</span>
            <button type="button" onClick={copy} style={{ fontFamily: HZ_BODY, fontSize: 11, fontWeight: 600, border: 0, background: HZ.neutralBg, color: HZ.text,
              borderRadius: 999, padding: "2px 9px", cursor: "pointer" }}>{copied ? "Copied" : "Copy"}</button>
          </span>
        </div>
        <div data-testid={`${testId}-title`} style={{ fontSize: 14.5, fontWeight: 700, color: HZ.text }}>{error.title}</div>
        <div style={{ fontSize: 13, color: HZ.text, maxWidth: 780 }}>{error.brief}</div>
        {error.words && <div data-testid={`${testId}-words`} style={{ fontFamily: HZ_MONO, fontSize: 12, padding: "7px 10px", borderRadius: 8, background: HZ.surfaceSolid,
          border: `1px solid ${HZ.border}`, maxWidth: 780, overflowWrap: "anywhere", color: HZ.text }}>{error.words}</div>}
        <div style={{ fontSize: 12.5, color: HZ.textMuted, maxWidth: 780 }}>{error.fix}{waiting ? ` Send again is possible from ${fmtClock(error.waitUntil)} if ${carrier} hasn't answered.` : ""}</div>
        {error.known && (
          <div data-testid={`${testId}-known`} style={{ fontSize: 12.5, padding: "7px 10px", borderRadius: 8, maxWidth: 780, color: HZ.text,
            background: `color-mix(in srgb, ${HZ.info} 10%, transparent)`, border: `1px solid color-mix(in srgb, ${HZ.info} 30%, transparent)` }}>
            A known problem with {carrier}'s connection since {fmtWhen(error.known.since)}: it affects {error.known.bookingsAffected || 1} booking{(error.known.bookingsAffected || 1) === 1 ? "" : "s"}, and your admin was told.
          </div>
        )}
        <details style={{ borderTop: `1px dashed ${HZ.border}`, paddingTop: 7 }}>
          <summary style={{ cursor: "pointer", fontSize: 12, fontWeight: 600, color: HZ.cyan }}>Details for your admin</summary>
          <dl style={{ display: "grid", gridTemplateColumns: "minmax(120px, 190px) minmax(0,1fr)", gap: "4px 14px", fontSize: 12.5, margin: "8px 0 0" }}>
            {[["What CargoDesk tried", OPERATION[error.operation] || error.operation], ["When", `${fmtWhen(error.at)}${again}`],
              ["The carrier answered", error.httpStatus ? `HTTP ${error.httpStatus}` : "Nothing"], [`Did ${carrier} get it`, RECEIVED[error.received] || error.received],
              ["Reference", error.ref]].map(([k, v]) => (
              <div key={k} style={{ display: "contents" }}><dt style={{ color: HZ.textMuted }}>{k}</dt><dd style={{ margin: 0, fontFamily: HZ_MONO, fontSize: 12, overflowWrap: "anywhere" }}>{v}</dd></div>
            ))}
          </dl>
        </details>
      </div>
    </div>
  );
}
