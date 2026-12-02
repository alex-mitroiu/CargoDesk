import { useState } from "react";
import { T } from "../../tokens";
import { IconUpload, IconDownload } from "../primitives/Icon";

export const EDI_STATUS_COLOR = {
  pending: "#6b7280", sent: "#3b82f6", acknowledged: "#3b82f6",
  confirmed: "#22c55e", accepted: "#22c55e", rejected: "#ef4444", error: "#ef4444",
  confirmed_with_changes: "#eab308",
  // The carrier changed a booking it had confirmed: rolled, another vessel, new dates (routes/edi.js, 2026-11-24, L1).
  changed_by_carrier: "#eab308",
  // An amendment we withdrew, or one the carrier declined: no longer what the carrier holds (L5, 2026-11-24).
  withdrawn: "#6b7280", declined: "#ef4444", amendment_withdrawn: "#6b7280",
  // A real carrier's DCSA booking states (TKT-KG4E49, 2026-10-09).
  received: "#3b82f6", update_sent: "#3b82f6", amendment_requested: "#3b82f6", update_requested: "#eab308",
  cancellation_requested: "#eab308", cancellation_declined: "#ef4444", amendment_declined: "#ef4444", send_failed: "#ef4444", send_unknown: "#eab308",
  amendment_confirmed: "#22c55e", completed: "#22c55e", cancelled: "#6b7280", amendment_cancelled: "#6b7280",
};

const fmtTs = iso => {
  const d = new Date(iso);
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) +
    " · " + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
};

const payloadFor = m => {
  const raw = m.direction === "out" ? m.rawPayload : (m.parsedPayload || m.rawPayload);
  try { return JSON.stringify(JSON.parse(raw), null, 2); } catch { return raw || ""; }
};
// What a carrier with its own API received or answered (the CarrierBooking API Hub, kept beside the DCSA message; H8 2026-12-01,
// mockup 77800e4c screen 6): its query and body as sent, or its answer.
const carrierPayloadFor = m => {
  try { return JSON.stringify(JSON.parse(m.carrierPayload), null, 2); } catch { return m.carrierPayload || ""; }
};

// The payload, with a switch between the DCSA message and the carrier's own when both are kept.
const PayloadView = ({ m, hz }) => {
  const [which, setWhich] = useState("dcsa");
  const both = !!m.carrierPayload;
  const out = m.direction === "out";
  const seg = on => ({ fontFamily: T.body, fontSize: 11, fontWeight: 600, border: 0, borderRadius: 999, padding: "3px 10px", cursor: "pointer",
    color: on ? T.text : T.textMuted, background: on ? T.surface : "transparent" });
  return (
    <div style={{ marginTop: hz ? 10 : 8, display: "flex", flexDirection: "column", gap: 6 }}>
      {both && (
        <div role="group" aria-label="Which message" data-testid="edi-payload-switch"
          style={{ display: "inline-flex", alignSelf: "flex-start", gap: 2, padding: 2, borderRadius: 999, border: `1px solid ${T.border}`, background: T.bg }}>
          <button type="button" aria-pressed={which === "dcsa"} style={seg(which === "dcsa")} onClick={() => setWhich("dcsa")}>DCSA message</button>
          <button type="button" aria-pressed={which === "carrier"} style={seg(which === "carrier")} onClick={() => setWhich("carrier")}
            data-testid="edi-payload-carrier">{out ? "As the carrier received it" : "As the carrier answered"}</button>
        </div>
      )}
      <pre data-testid="edi-payload" style={{ margin: 0, fontFamily: T.mono, fontSize: 10.5, color: T.text,
        background: hz ? T.bg : T.surface, border: `1px solid ${T.border}`, borderRadius: hz ? 7 : 6,
        padding: "10px 12px", overflowX: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
        {which === "carrier" && both ? carrierPayloadFor(m) : payloadFor(m)}
      </pre>
    </div>
  );
};

// Plain message-thread rendering, lifted out of the old EdiMessagesDrawer so the Carrier
// Booking Details/Review pages (and the Test Tools simulator) can all reuse it instead of
// duplicating the same ~60 lines of JSX per consumer.
const EdiMessageList = ({ messages, emptyText = "No EDI messages yet." }) => {
  const [expandedId, setExpandedId] = useState(null);

  if (messages.length === 0) {
    return (
      <div style={{ fontFamily: T.body, fontSize: 13, color: T.textMuted,
        fontStyle: "italic", textAlign: "center", padding: "40px 0" }}>
        {emptyText}
      </div>
    );
  }

  // A shipment page (Trade Horizon, T.hz): each message is a card with a direction tile and a status
  // pill in the theme's status tones; the fixed hexes above only stand in for those tones there.
  if (T.hz) {
    const TONE = {
      "#22c55e": [T.successBg, T.successText], "#3b82f6": [T.infoBg, T.infoText], "#ef4444": [T.dangerBg, T.danger],
      "#eab308": [T.warningBg, T.warning], "#6b7280": [T.neutralBg, T.textMuted],
    };
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {messages.map(m => {
          const [pillBg, pillText] = TONE[EDI_STATUS_COLOR[m.status]] || [T.neutralBg, T.textMuted];
          const expanded = expandedId === m.id;
          const out = m.direction === "out";
          return (
            <div key={m.id} style={{ background: T.surface, border: `1px solid ${T.border}`, boxShadow: T.cardShadow,
              borderRadius: 10, padding: "11px 14px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <span title={out ? "Sent" : "Received"} style={{ width: 28, height: 28, borderRadius: 8, flexShrink: 0,
                  background: out ? T.accentBg : T.purpleBg, color: out ? T.accent : T.purpleText,
                  display: "flex", alignItems: "center", justifyContent: "center" }}>
                  {out ? <IconUpload size={14} /> : <IconDownload size={14} />}
                </span>
                <div style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
                  <span style={{ fontFamily: T.body, fontSize: 12.5, fontWeight: 600, color: T.text }}>
                    {out ? "Sent" : "Received"} · <span style={{ fontFamily: T.mono, fontWeight: 500, color: T.textMuted }}>
                      {m.messageType.replace(/_/g, " ")}</span>
                  </span>
                  <span style={{ fontFamily: T.mono, fontSize: 10.5, color: T.textFaint }}>{fmtTs(m.createdAt)}</span>
                </div>
                <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 12 }}>
                  <button onClick={() => setExpandedId(expanded ? null : m.id)}
                    style={{ background: "none", border: "none", cursor: "pointer", padding: 0,
                      fontFamily: T.body, fontSize: 12, fontWeight: 600, color: T.accent }}>
                    {expanded ? "Hide payload" : "View payload"}
                  </button>
                  <span style={{ fontFamily: T.mono, fontSize: 10, fontWeight: 700, letterSpacing: ".06em",
                    color: pillText, background: pillBg, borderRadius: 5, padding: "3px 8px", textTransform: "uppercase" }}>
                    {m.status}{m.isMock ? " · demo" : ""}
                  </span>
                </span>
              </div>
              {expanded && <PayloadView m={m} hz />}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {messages.map(m => {
        const color = EDI_STATUS_COLOR[m.status] || T.textMuted;
        const expanded = expandedId === m.id;
        return (
          <div key={m.id} style={{ background: T.bg, border: `1px solid ${T.border}`,
            borderRadius: 10, padding: "12px 14px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
              <span style={{ fontFamily: T.body, fontSize: 12, fontWeight: 700, color: T.text,
                display: "inline-flex", alignItems: "center", gap: 4 }}>
                {m.direction === "out" ? <><IconUpload size={11} />Sent</> : <><IconDownload size={11} />Received</>}
              </span>
              <span style={{ fontFamily: T.mono, fontSize: 10.5, color: T.textMuted }}>
                {m.messageType.replace(/_/g, " ")}
              </span>
              <span style={{ marginLeft: "auto", fontFamily: T.mono, fontSize: 10, fontWeight: 700,
                color, background: `${color}18`, border: `1px solid ${color}44`,
                borderRadius: 4, padding: "1px 7px", textTransform: "uppercase" }}>
                {m.status}{m.isMock ? " · demo" : ""}
              </span>
            </div>
            <div style={{ fontFamily: T.mono, fontSize: 10.5, color: T.textMuted, marginBottom: 8 }}>
              {fmtTs(m.createdAt)}
            </div>
            <button onClick={() => setExpandedId(expanded ? null : m.id)}
              style={{ background: "none", border: "none", cursor: "pointer", padding: 0,
                fontFamily: T.body, fontSize: 11, color: T.accent, textDecoration: "underline dotted" }}>
              {expanded ? "Hide payload" : "View payload"}
            </button>
            {expanded && <PayloadView m={m} />}
          </div>
        );
      })}
    </div>
  );
};

export default EdiMessageList;
