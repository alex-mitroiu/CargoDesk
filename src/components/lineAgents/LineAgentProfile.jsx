import { useEffect, useState } from "react";
import { api } from "../../api";
import { toast } from "../../toast";
import { Modal } from "../primitives/Modal";
import { HZ, HZ_MONO, HZ_BODY, HZ_DISPLAY } from "../../pages/shipments/shipmentDetailTheme";
import { GlowEdge, frameStyle, sectionLabelStyle, ctaStyle, pillBtnStyle, fmtDate } from "../../pages/shipments/schedules/SchedulesParts";
import { ActiveSwitch } from "../shared/ActiveSwitch";
import PortLookupField from "../spaceConfig/PortLookupField";
import LineAgentForm, { SERVICES, inputStyle, labelStyle } from "./LineAgentForm";
import { DESKS } from "../../utils/lineAgentDesks";

// One line agent's profile, as a page (Master Data → Suppliers → Line Agents, 2026-12-23, ARCHITECTURE.md §8.77; mockup
// https://claude.ai/artifact/KaaUFMeFtLp7X5X9E1vZ9Y, decided): the company, its desks and what the app sends to each, the ports and
// countries it covers for its carrier (edited here: a port beats its country, one agent per carrier, side, role and place), the
// services it provides, its hours, and its history. "Same company" names the other carriers' profiles with the same tax number: a
// hint only, nothing is shared. Trade Horizon Next.

export const DESK_USES = {
  bookings: ["Named as the booking office's contact in the booking request (DCSA)", "Without a DCSA connection the booking request is e-mailed here", "BR01 Carrier Booking Request sent by e-mail"],
  documentation: ["MB01 Master Bill of Lading and DG01 Dangerous Goods Declaration sent by e-mail"],
  import: ["Ask for release, from the Arrival Notice page"],
  equipment: ["E-mail the dispute on a D&D line, from Freight Audit"],
  accounts: ["E-mail the dispute on a carrier invoice, from Freight Audit"],
  general: ["Used whenever the desk needed has no e-mail"],
};
export const ROLE_WORDS = { booking: "Booking office", import: "Import office", billing: "Billing office" };
const UNLOCODE = /^[A-Z]{2}[A-Z2-9]{3}$/;
const portCache = new Map();
const tag = color => ({ display: "inline-flex", fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".04em", padding: "2px 8px", borderRadius: 5,
  whiteSpace: "nowrap", color, background: `color-mix(in srgb, ${color} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 40%, transparent)` });
const factLabel = () => ({ display: "block", fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted });
const th = () => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted, textAlign: "left",
  padding: "8px 10px", borderBottom: `1px solid ${HZ.border}`, whiteSpace: "nowrap" });
const td = (x = {}) => ({ padding: "9px 10px", borderBottom: `1px solid ${HZ.border}`, verticalAlign: "middle", fontSize: 12.5, ...x });
const note = () => ({ margin: 0, fontSize: 12, color: HZ.textMuted, lineHeight: 1.5, maxWidth: 900 });
const HISTORY_WORDS = { CREATED: "Created", UPDATED: "Changed" };

// "＋ Add a port or country": a port (looked up and auto-resolved, as every port field) or a whole country, the side and the role.
function CoverageAdd({ agentId, onAdded }) {
  const [placeType, setPlaceType] = useState("unlocode");
  const [port, setPort] = useState("");
  const [country, setCountry] = useState("");
  const [countries, setCountries] = useState([]);
  const [direction, setDirection] = useState("export");
  const [role, setRole] = useState("booking");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [, setTick] = useState(0);
  useEffect(() => { api.countries.list().then(r => setCountries((Array.isArray(r) ? r : r?.results || []).sort((a, b) => a.name.localeCompare(b.name)))).catch(() => setCountries([])); }, []);
  useEffect(() => {
    const c = port.trim().toUpperCase();
    if (!UNLOCODE.test(c) || portCache.has(c)) return;
    portCache.set(c, undefined);
    const known = p => { portCache.set(c, p ? { name: p.name || "" } : false); setTick(t => t + 1); if (p) setPort(v => (v.trim().toUpperCase() === c ? c : v)); };
    api.ports.get(c).then(known).catch(() => known(null));
  }, [port]);
  const c = port.trim().toUpperCase();
  const v = UNLOCODE.test(c) ? portCache.get(c) : null;
  const code = !UNLOCODE.test(c) ? { state: "none", code: "" } : v === undefined ? { state: "pending", code: "" } : v ? { state: "known", code: c, name: v.name } : { state: "none", code: "" };
  const roles = direction === "export" ? ["booking", "billing"] : ["import", "billing"];
  const place = placeType === "unlocode" ? code.code : country;
  const add = async () => {
    if (!place || busy) return;
    setBusy(true); setProblem("");
    try {
      await api.lineAgents.addCoverage(agentId, { placeType, unlocode: placeType === "unlocode" ? place : undefined, countryIso2: placeType === "country" ? place : undefined,
        direction, role: roles.includes(role) ? role : roles[0] });
      toast.success(`${place} added`);
      setPort(""); setCountry("");
      await onAdded();
    } catch (e) { setProblem(e.message); } finally { setBusy(false); }
  };
  return (
    <div data-testid="line-agent-coverage-add" style={{ display: "grid", gap: 10, border: `1px solid ${HZ.border}`, borderRadius: 12, padding: 12, background: HZ.tint }}>
      {/* Two rows of two (where and the place; side and role): the coverage frame is half the page, too narrow for one row of four
          (the place's list sat under Side at 1,250 px, found by Cypress 2026-12-24). */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 10, alignItems: "end" }}>
        <label><span style={labelStyle()}>Where</span>
          <select data-testid="la-cov-type" value={placeType} onChange={e => setPlaceType(e.target.value)} style={inputStyle()}>
            <option value="unlocode">A port</option><option value="country">A whole country</option></select></label>
        {placeType === "unlocode"
          ? <PortLookupField testId="la-cov-port" label="Port" value={port} onChange={setPort} code={code} placeholder="e.g. ESVLC or Valencia" />
          : <label><span style={labelStyle()}>Country</span>
              <select data-testid="la-cov-country" value={country} onChange={e => setCountry(e.target.value)} style={inputStyle()}>
                <option value="">Pick a country…</option>
                {countries.map(x => <option key={x.iso2} value={x.iso2}>{x.name} ({x.iso2})</option>)}
              </select></label>}
        <label><span style={labelStyle()}>Side</span>
          <select data-testid="la-cov-direction" value={direction} onChange={e => { setDirection(e.target.value); setRole(e.target.value === "export" ? "booking" : "import"); }} style={inputStyle()}>
            <option value="export">Export (port of loading)</option><option value="import">Import (port of discharge)</option></select></label>
        <label><span style={labelStyle()}>Acts as</span>
          <select data-testid="la-cov-role" value={roles.includes(role) ? role : roles[0]} onChange={e => setRole(e.target.value)} style={inputStyle()}>
            {roles.map(r => <option key={r} value={r}>{ROLE_WORDS[r]}</option>)}</select></label>
      </div>
      {problem && <div role="alert" data-testid="line-agent-coverage-problem" style={{ fontSize: 12.5, color: HZ.crit }}>{problem}</div>}
      <div><button type="button" data-testid="la-cov-add" style={pillBtnStyle({ accent: true, disabled: !place || busy })} disabled={!place || busy} onClick={add}>
        {busy ? "Adding…" : "＋ Add"}</button></div>
    </div>
  );
}

export default function LineAgentProfile({ id, canEdit, onBack, onOpen, onChanged }) {
  const [a, setA] = useState(null);
  const [failed, setFailed] = useState("");
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const load = () => api.lineAgents.get(id).then(r => { setA(r); setFailed(""); }).catch(e => setFailed(e.message));
  useEffect(() => { setA(null); load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = async () => { await load(); onChanged?.(); };
  const flip = async active => {
    try {
      await api.lineAgents.update(id, { isActive: active });
      toast.success(active ? `${a.name} (${a.carrierCode}) is active again: shipments pick it by its coverage`
        : `${a.name} (${a.carrierCode}) switched off: shipments that have it keep it; new ones won't pick it`);
      await changed();
    } catch (e) { toast.error(e.message); }
  };
  const save = async body => { await api.lineAgents.update(id, body); toast.success(`${body.name} saved`); setEditing(false); await changed(); };
  const removeCov = async c => {
    try { await api.lineAgents.removeCoverage(c.id); toast.success(`${c.place} removed`); await changed(); } catch (e) { toast.error(e.message); }
  };

  if (failed) return <div style={{ ...frameStyle(), padding: 20 }}><p style={note()}>This line agent couldn't be read: {failed}</p><button type="button" style={pillBtnStyle()} onClick={onBack}>Back to Line Agents</button></div>;
  if (!a) return <div style={{ ...frameStyle(), padding: 20, color: HZ.textMuted, fontSize: 13 }}>Loading…</div>;
  const facts = [["Legal name", a.name], ["Carrier", `${a.carrierCode}${a.carrierName ? ` · ${a.carrierName}` : ""}`], ["Based at", [a.unlocode, a.city, a.countryIso2].filter(Boolean).join(" · ")],
    ["Address", [a.address1, a.address2, [a.postalCode, a.city].filter(Boolean).join(" "), a.countryIso2].filter(Boolean).join(", ") || "—"],
    ["Tax / VAT number", a.taxNumber || "—"], ["Creditor code", a.creditorCode || "None yet: GL Export leaves Counterparty empty"],
    ["Shipments", String(a.shipments)], ["Carrier invoices issued", String(a.invoices)]];

  return (
    <div data-testid="line-agent-profile" data-id={a.id} style={{ display: "grid", gap: 16 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12, color: HZ.textMuted, fontWeight: 600 }}>
        <button type="button" data-testid="line-agent-back" onClick={onBack} style={{ background: "none", border: 0, padding: 0, color: HZ.cyan, cursor: "pointer", font: "inherit" }}>Master Data › Suppliers › Line Agents</button>
        {" "}› {a.name} · {a.carrierCode}
      </nav>
      <section style={{ ...frameStyle(), overflow: "hidden", padding: "20px 22px", display: "grid", gap: 12 }}>
        <GlowEdge />
        <div style={{ position: "relative", display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 460px", minWidth: 0 }}>
            <span style={sectionLabelStyle()}>Line agent for {a.carrierCode}</span>
            <h1 data-testid="line-agent-name" style={{ fontFamily: HZ_DISPLAY, fontSize: 24, margin: "4px 0 6px", letterSpacing: "-.01em" }}>{a.name}</h1>
            <p style={{ margin: 0, fontSize: 13, color: HZ.textMuted }}>{[a.address1, a.city].filter(Boolean).join(", ") || "No address"} · based at {a.unlocode}</p>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
              <span style={tag(HZ.cyan)}>{a.carrierCode}{a.carrierName ? ` · ${a.carrierName}` : ""}</span>
              {a.legacyAgentId && <span style={tag(HZ.textMuted)}>MOVED FROM CARRIER AGENTS</span>}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, alignItems: "flex-end" }}>
            {canEdit ? <ActiveSwitch active={a.isActive} since={a.isActive ? "" : a.history.find(h => h.field === "active" && h.to === "false")?.at || ""} testId="line-agent-active" onChange={flip} />
              : <span style={{ fontSize: 12 }}>{a.isActive ? "Active" : "Inactive"}</span>}
            {canEdit && <button type="button" data-testid="line-agent-edit" style={ctaStyle()} onClick={() => setEditing(true)}>✎ Edit profile</button>}
          </div>
        </div>
        {a.sameCompany.length > 0 && (
          <div data-testid="line-agent-same-company" style={{ position: "relative", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 12.5, padding: "8px 12px", borderRadius: 12,
            border: `1px solid color-mix(in srgb, ${HZ.violet} 45%, transparent)`, background: `color-mix(in srgb, ${HZ.violet} 10%, transparent)` }}>
            <span>Same company, by tax number {a.taxNumber}: also the profile{a.sameCompany.length > 1 ? "s" : ""} for</span>
            {a.sameCompany.map(t => (
              <button key={t.id} type="button" data-testid={`line-agent-twin-${t.id}`} onClick={() => onOpen(t.id)}
                style={{ background: "none", border: 0, padding: 0, color: HZ.violet, fontWeight: 700, cursor: "pointer", textDecoration: "underline", font: "inherit" }}>{t.carrierCode}</button>
            ))}
            <span style={{ color: HZ.textMuted }}>Nothing is shared: each profile keeps its own desks and coverage.</span>
          </div>
        )}
      </section>

      <section style={{ ...frameStyle(), padding: "14px 18px 18px", display: "grid", gap: 12 }}>
        <span style={sectionLabelStyle()}>Company</span>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0,1fr))", gap: "12px 18px" }}>
          {facts.map(([k, v]) => <div key={k} style={{ minWidth: 0 }}><span style={factLabel()}>{k}</span><b style={{ fontWeight: 600, fontSize: 13, wordBreak: "break-word" }}>{v}</b></div>)}
        </div>
        {a.note && <p style={note()}>{a.note}</p>}
      </section>

      <section data-testid="line-agent-desks" style={{ ...frameStyle(), padding: "14px 18px 18px", display: "grid", gap: 12 }}>
        <span style={sectionLabelStyle()}>Desks</span>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 12 }}>
          {DESKS.map(d => {
            const x = a.desks[d.key];
            return (
              <div key={d.key} data-testid={`line-agent-desk-${d.key}`} data-filled={x ? "true" : "false"}
                style={{ border: `1px ${x ? "solid" : "dashed"} ${HZ.border}`, borderRadius: 12, padding: 12, background: HZ.tint, display: "grid", gap: 6, alignContent: "start" }}>
                <b style={{ fontFamily: HZ_DISPLAY, fontSize: 13.5 }}>{d.label}</b>
                {x ? (
                  <div style={{ display: "grid", gap: 3, fontSize: 12.5 }}>
                    {[["E-mail", x.email], ["Cc", x.cc], ["Person", x.person], ["Phone", x.phone], ["Hours", x.hours]].filter(([, v]) => v).map(([k, v]) => (
                      <div key={k} style={{ display: "flex", gap: 8 }}><span style={{ ...factLabel(), width: 50, flexShrink: 0, paddingTop: 2 }}>{k}</span><span style={{ wordBreak: "break-all" }}>{v}</span></div>
                    ))}
                  </div>
                ) : <span style={{ fontSize: 12.5, color: HZ.textMuted }}>{d.key === "general" ? "Empty." : a.desks.general?.email ? `Empty: the General desk is used (${a.desks.general.email}).` : "Empty, and no General desk: nothing is filled in."}</span>}
                <ul style={{ margin: "2px 0 0", paddingLeft: 16, fontSize: 11.5, color: HZ.textMuted, display: "grid", gap: 2 }}>
                  {(DESK_USES[d.key] || []).map(u => <li key={u}>{u}</li>)}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.1fr) minmax(0,1fr)", gap: 16, alignItems: "start" }}>
        <section data-testid="line-agent-coverage" style={{ ...frameStyle(), padding: "14px 18px 18px", display: "grid", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={sectionLabelStyle()}>Coverage for {a.carrierCode}</span><span style={{ flex: 1 }} />
            {canEdit && <button type="button" data-testid="line-agent-coverage-open" style={pillBtnStyle()} onClick={() => setAdding(x => !x)}>{adding ? "Close" : "＋ Add a port or country"}</button>}
          </div>
          {adding && canEdit && <CoverageAdd agentId={a.id} onAdded={changed} />}
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><th style={th()}>Place</th><th style={th()}>Side</th><th style={th()}>Acts as</th><th style={{ ...th(), width: 1 }}><span style={{ position: "absolute", left: -9999 }}>Remove</span></th></tr></thead>
            <tbody>
              {a.coverage.length === 0 ? <tr><td colSpan={4} style={td({ color: HZ.textMuted })}>No ports or countries yet: no shipment picks this agent.</td></tr>
                : a.coverage.map(c => (
                  <tr key={c.id} data-testid="line-agent-coverage-row" data-place={c.place}>
                    <td style={td()}><span style={{ fontFamily: HZ_MONO, fontWeight: 700 }}>{c.place}</span> <span style={{ color: HZ.textMuted }}>{c.placeType === "country" ? `${c.placeName || ""} (whole country)` : c.placeName}</span></td>
                    <td style={td()}>{c.direction === "export" ? "Export" : "Import"}</td>
                    <td style={td()}>{ROLE_WORDS[c.role]}</td>
                    <td style={td({ textAlign: "right" })}>{canEdit && <button type="button" aria-label={`Remove ${c.place}`} data-testid={`line-agent-coverage-remove-${c.id}`}
                      onClick={() => removeCov(c)} style={{ ...pillBtnStyle(), padding: "2px 10px" }}>×</button>}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          <p style={note()}>A port beats its country. One agent per carrier, side, role and place: the same place, side and role on a second profile of {a.carrierCode} is refused, naming the first.
            With no billing office, the booking office bills the export side and the import office the import side. Shipments already set up keep their agents.</p>
        </section>
        <section style={{ ...frameStyle(), padding: "14px 18px 18px", display: "grid", gap: 12 }}>
          <span style={sectionLabelStyle()}>Services it provides</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {SERVICES.map(([k, l]) => { const on = a.capabilities.includes(k); return (
              <span key={k} data-on={on || undefined} style={{ fontSize: 11.5, fontWeight: 600, padding: "3px 10px", borderRadius: 999, color: on ? HZ.text : HZ.textFaint,
                background: on ? HZ.cyanBg : "transparent", border: `1px solid ${on ? `color-mix(in srgb, ${HZ.cyan} 40%, transparent)` : HZ.border}` }}>{l}</span>); })}
          </div>
          <p style={note()}>A shipment asking this agent for something it doesn't provide (carrier haulage by rail, for example) is flagged on Contracts &amp; Schedules.</p>
          <span style={sectionLabelStyle()}>Working hours</span>
          <p style={note()}>{a.hours.length ? a.hours.map(h => `${h.days.join(", ")} ${h.startTime}–${h.endTime}`).join(" · ") : "Not set."}</p>
          <span style={sectionLabelStyle()}>Compliance</span>
          <p style={note()}>Screened by name with every shipment's parties. A hit stops the shipment the same way.</p>
          <span style={sectionLabelStyle()}>History</span>
          <ul data-testid="line-agent-history" style={{ margin: 0, paddingLeft: 16, fontSize: 12, color: HZ.textMuted, display: "grid", gap: 3 }}>
            {a.history.length === 0 ? <li>Nothing recorded yet.</li> : a.history.map((h, i) => (
              <li key={i}>{fmtDate(h.at)} · {HISTORY_WORDS[h.event] || h.event}{h.field ? ` ${h.field}` : ""}{h.field && h.to != null ? `: ${h.from ?? "—"} → ${h.to}` : ""}{h.by ? ` · ${h.by}` : ""}</li>
            ))}
          </ul>
        </section>
      </div>

      {editing && (
        <Modal title={`Edit ${a.name}`} onClose={() => setEditing(false)} width={820}>
          <LineAgentForm initial={a} onSave={save} onClose={() => setEditing(false)} />
        </Modal>
      )}
    </div>
  );
}
