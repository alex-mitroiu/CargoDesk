import { useState, useEffect, useCallback } from "react";
import { api } from "../../api";
import { HZ, HZ_MONO, HZ_BODY, HZ_DISPLAY } from "../../pages/shipments/shipmentDetailTheme";
import { frameStyle, sectionLabelStyle, ctaStyle, pillBtnStyle } from "../../pages/shipments/schedules/SchedulesParts";

// ─── Master Data → Carrier Integrations → Connection errors (story TKT-CDKTEN, 2026-12-01, mockup da469eb5 screen 4) ───────
// Admins only. The user: "generate an error code key that can be traced in the backend logs and the admin can tell what is
// what". A reference (CE-XXXXXX) from a user's screen is looked up here: the whole record, live or from the archive (records
// move there after 90 days and are kept for good), and the server log line that starts with it. Below: the latest failures, and
// the six cause codes with what each means and who fixes it.

const OPERATION = {
  "booking-request": "Booking request", "booking-update": "Update", "booking-amendment": "Amendment", "booking-cancel": "Cancellation",
  "status-check": "Status check", "si-submit": "Shipping Instructions", "si-update": "Shipping Instructions update", vgm: "VGM declaration", "health-check": "Connection check",
};
const RECEIVED = { yes: "Yes", no: "No", maybe: "Maybe: no answer came" };
const fmt = iso => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const tag = color => ({ display: "inline-flex", fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".04em", padding: "2px 8px", borderRadius: 5, whiteSpace: "nowrap",
  color, background: `color-mix(in srgb, ${color} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 40%, transparent)` });
const codeTone = code => (["CARRIER-TIMEOUT", "CARRIER-DOWN", "CARRIER-BAD-ANSWER"].includes(code) ? HZ.warn : HZ.crit);

export default function ConnectionErrorsPanel() {
  const [q, setQ] = useState("");
  const [record, setRecord] = useState(null);
  const [msg, setMsg] = useState("");
  const [recent, setRecent] = useState(null);
  const [codes, setCodes] = useState([]);

  const loadRecent = useCallback(() => api.carrierConnection.recent(30).then(setRecent).catch(() => setRecent([])), []);
  useEffect(() => { loadRecent(); api.carrierConnection.codes().then(setCodes).catch(() => setCodes([])); }, [loadRecent]);

  const look = async ref => {
    const r = String(ref || "").trim().toUpperCase();
    setQ(r);
    if (!/^CE-[A-Z0-9]{6}$/.test(r)) { setRecord(null); setMsg("A reference looks like CE-7K3QXM."); return; }
    setMsg("");
    try { setRecord(await api.carrierConnection.lookup(r)); }
    catch (e) { setRecord(null); setMsg(e.status === 404 ? "No error with that reference, here or in the archive." : e.message); }
  };

  const th = { fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 600, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted, textAlign: "left", padding: "7px 8px", borderBottom: `1px solid ${HZ.border}` };
  const td = { padding: "9px 8px", borderBottom: `1px solid ${HZ.border}`, verticalAlign: "top", fontSize: 12.5 };
  const rows = record ? [
    ["Code", record.code], ["When", `${fmt(record.at)}${record.tries > 1 ? ` · ${record.tries} tries, last ${fmt(record.lastTryAt)}` : ""}`],
    ["Carrier", `${record.carrierCode || "—"}${record.adapterKey ? ` · ${record.adapterKey}` : ""}`],
    ["What CargoDesk tried", `${OPERATION[record.operation] || record.operation}${record.request ? ` · ${record.request}` : ""}`],
    ["Shipment", record.shipmentId || "—"], ["Who", record.userName || "Automatic"],
    ["The carrier answered", record.httpStatus ? `HTTP ${record.httpStatus}` : "Nothing"], ["Its words", record.carrierWords || "—"],
    ["Network", record.networkCode || "—"], ["Took", record.ms != null ? `${record.ms} ms` : "—"],
    ["Did the carrier get it", RECEIVED[record.received] || record.received],
    ["Settled", record.resolvedAt ? `${fmt(record.resolvedAt)}${record.resolvedHow ? ` · ${record.resolvedHow}` : ""}` : "Open"],
    ["Kept", record.archived ? `In the archive since ${fmt(record.archivedAt)}, for good` : "Here for 90 days, then in the archive for good"],
  ] : [];

  return (
    <section data-testid="connection-errors" style={{ ...frameStyle(), padding: "16px 18px", display: "grid", gap: 14, fontFamily: HZ_BODY, color: HZ.text }}>
      <div>
        <span style={sectionLabelStyle()}>Admins</span>
        <h2 style={{ fontFamily: HZ_DISPLAY, fontSize: 18, margin: "4px 0 4px" }}>Connection errors</h2>
        <p style={{ margin: 0, fontSize: 12.5, color: HZ.textMuted, maxWidth: 760 }}>Each failed call to a carrier has a reference the user sees, such as CE-7K3QXM.
          Look it up to see everything about it; the server log line starts with the same reference.</p>
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <label htmlFor="ce-ref" style={{ fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted }}>Reference</label>
        <input id="ce-ref" data-testid="ce-ref" value={q} onChange={e => setQ(e.target.value.toUpperCase())} onKeyDown={e => { if (e.key === "Enter") look(q); }}
          placeholder="CE-7K3QXM" spellCheck={false} autoComplete="off"
          style={{ fontFamily: HZ_MONO, fontSize: 13, fontWeight: 600, color: HZ.text, background: HZ.surface2, border: `1px solid ${HZ.borderStrong || HZ.border}`, borderRadius: 10, padding: "7px 12px", width: 200 }} />
        <button type="button" data-testid="ce-look-up" style={ctaStyle()} onClick={() => look(q)}>Look up</button>
        <button type="button" style={pillBtnStyle()} onClick={loadRecent}>Refresh</button>
        {msg && <span data-testid="ce-msg" style={{ fontSize: 12.5, color: HZ.textMuted }}>{msg}</span>}
      </div>

      {record && (
        <div data-testid="ce-record" style={{ border: `1px solid ${HZ.border}`, borderRadius: 12, padding: "12px 14px", display: "grid", gap: 10, background: HZ.tint }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontFamily: HZ_MONO, fontSize: 14, fontWeight: 700, color: HZ.cyan }}>{record.ref}</span>
            <span style={tag(codeTone(record.code))}>{record.code}</span>
            {record.archived && <span style={tag(HZ.textMuted)}>ARCHIVED</span>}
            <span style={{ fontSize: 13, fontWeight: 600 }}>{record.title}</span>
          </div>
          <dl style={{ display: "grid", gridTemplateColumns: "minmax(130px, 190px) minmax(0,1fr)", gap: "5px 14px", margin: 0, fontSize: 12.5 }}>
            {rows.map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt style={{ color: HZ.textMuted }}>{k}</dt><dd style={{ margin: 0, fontFamily: HZ_MONO, fontSize: 12, overflowWrap: "anywhere" }}>{v}</dd></div>)}
          </dl>
          <div>
            <span style={{ fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted }}>The server log line</span>
            <pre data-testid="ce-log-line" style={{ margin: "6px 0 0", fontFamily: HZ_MONO, fontSize: 11.5, lineHeight: 1.55, background: HZ.surfaceSolid, border: `1px solid ${HZ.border}`,
              borderRadius: 10, padding: "10px 12px", overflowX: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{record.logLine}</pre>
          </div>
          {record.answer && (
            <details><summary style={{ cursor: "pointer", fontSize: 12, fontWeight: 600, color: HZ.cyan }}>The carrier's whole answer, as received</summary>
              <pre style={{ margin: "6px 0 0", fontFamily: HZ_MONO, fontSize: 11, background: HZ.surfaceSolid, border: `1px solid ${HZ.border}`, borderRadius: 10, padding: "10px 12px",
                maxHeight: 280, overflow: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{record.answer}</pre></details>
          )}
        </div>
      )}

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }} aria-label="Recent connection errors">
          <thead><tr>{["Reference", "When", "Code", "Carrier", "What CargoDesk tried", "Shipment", "Who", ""].map((h, i) => <th key={i} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {recent === null ? <tr><td colSpan={8} style={{ ...td, color: HZ.textMuted }}>Loading…</td></tr>
              : recent.length === 0 ? <tr><td colSpan={8} style={{ ...td, color: HZ.textMuted, textAlign: "center" }}>No connection errors in the last 90 days.</td></tr>
              : recent.map(r => (
                <tr key={r.ref} data-testid={`ce-row-${r.ref}`} tabIndex={0} onClick={() => look(r.ref)} onKeyDown={e => { if (e.key === "Enter") look(r.ref); }}
                  style={{ cursor: "pointer", background: record?.ref === r.ref ? HZ.cyanBg : undefined }}>
                  <td style={{ ...td, fontFamily: HZ_MONO, fontWeight: 700 }}>{r.ref}</td>
                  <td style={td}>{fmt(r.lastTryAt || r.at)}</td>
                  <td style={td}><span style={tag(codeTone(r.code))}>{r.code}</span></td>
                  <td style={{ ...td, fontFamily: HZ_MONO }}>{r.carrierCode || "—"}</td>
                  <td style={td}>{OPERATION[r.operation] || r.operation}</td>
                  <td style={{ ...td, fontFamily: HZ_MONO }}>{r.shipmentId || "—"}</td>
                  <td style={td}>{r.userName || "Automatic"}</td>
                  <td style={td}>{r.resolvedAt ? <span style={tag(HZ.good)}>SETTLED</span> : <span style={tag(HZ.warn)}>OPEN</span>}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {codes.length > 0 && (
        <details>
          <summary style={{ cursor: "pointer", fontSize: 12.5, fontWeight: 600, color: HZ.cyan }}>The six cause codes</summary>
          <div style={{ overflowX: "auto", marginTop: 8 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 680 }} aria-label="Cause codes">
              <thead><tr>{["Code", "What happened", "Did the carrier get it?", "Who fixes it"].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>{codes.map(c => (
                <tr key={c.code}><td style={{ ...td, fontFamily: HZ_MONO }}>{c.code}</td><td style={td}>{c.what}</td><td style={td}>{RECEIVED[c.received] || c.received}</td><td style={td}>{c.who}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
