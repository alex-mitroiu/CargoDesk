import { useState } from "react";
import { HZ, HZ_MONO, HZ_BODY } from "../../pages/shipments/shipmentDetailTheme";
import { pillBtnStyle } from "../../pages/shipments/schedules/SchedulesParts";
import { DESKS, cleanDesks } from "../../utils/lineAgentDesks";

// A line agent's profile, added or edited (Master Data → Suppliers → Line Agents, 2026-12-23, ARCHITECTURE.md §8.77; mockup
// https://claude.ai/artifact/KaaUFMeFtLp7X5X9E1vZ9Y, decided). One profile is one agency for one carrier: the carrier is picked when
// it's added and stays. The company, its six desks (General is used whenever a desk has no e-mail), the services it provides and its
// working hours. Trade Horizon Next, inside the shared Modal. onSave(body) → a promise; a refusal stays in the dialog.

export const SERVICES = [
  ["port_agency", "Port agency"], ["documentation", "Documentation & B/L release"], ["customs_clearance", "Customs clearance"],
  ["road_haulage", "Road haulage"], ["rail_haulage", "Rail haulage"], ["barge_haulage", "Barge haulage"], ["warehousing", "Warehousing"],
  ["cy_storage", "CY storage"], ["fumigation", "Fumigation"], ["empty_equipment", "Empty equipment depot"],
];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const UNLOCODE = /^[A-Z]{2}[A-Z2-9]{3}$/;
export const inputStyle = (mono = false) => ({ fontFamily: mono ? HZ_MONO : HZ_BODY, fontSize: 13, color: HZ.text, background: HZ.surface2,
  border: `1px solid ${HZ.border}`, borderRadius: 10, padding: "7px 10px", width: "100%", minWidth: 0, boxSizing: "border-box" });
export const labelStyle = () => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase",
  color: HZ.textMuted, marginBottom: 4, display: "block" });
const legend = () => ({ ...labelStyle(), fontSize: 10.5, color: HZ.text, marginBottom: 8 });
const grid = cols => ({ display: "grid", gridTemplateColumns: cols, gap: 10 });

const F = ({ id, label, value, onChange, mono, max, placeholder, testId, type = "text" }) => (
  <label style={{ minWidth: 0 }}><span style={labelStyle()}>{label}</span>
    <input id={id} data-testid={testId || id} type={type} value={value} maxLength={max} placeholder={placeholder}
      onChange={e => onChange(e.target.value)} style={inputStyle(mono)} /></label>
);

const blank = { carrierCode: "", name: "", unlocode: "", address1: "", address2: "", city: "", postalCode: "", countryIso2: "", taxNumber: "",
  creditorCode: "", note: "", capabilities: [], hours: [], desks: {} };

export default function LineAgentForm({ initial, carriers = [], onSave, onClose }) {
  const edit = !!initial?.id;
  const [f, setF] = useState(() => ({ ...blank, ...(initial || {}),
    desks: Object.fromEntries(DESKS.map(d => [d.key, { email: "", cc: "", person: "", phone: "", hours: "", ...(initial?.desks?.[d.key] || {}) }])),
    hours: (initial?.hours || []).map(h => ({ days: h.days, startTime: h.startTime, endTime: h.endTime })) }));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const set = patch => { setF(x => ({ ...x, ...patch })); setProblem(""); };
  const setDesk = (key, field, v) => { setF(x => ({ ...x, desks: { ...x.desks, [key]: { ...x.desks[key], [field]: v } } })); setProblem(""); };
  const toggleCap = c => set({ capabilities: f.capabilities.includes(c) ? f.capabilities.filter(x => x !== c) : [...f.capabilities, c] });
  const desksCheck = cleanDesks(f.desks);
  const loc = String(f.unlocode || "").toUpperCase();
  const ready = (edit || f.carrierCode) && f.name.trim() && UNLOCODE.test(loc) && !desksCheck.error;
  const save = async () => {
    if (!ready || busy) return;
    setBusy(true); setProblem("");
    const body = { name: f.name.trim(), unlocode: loc, address1: f.address1, address2: f.address2, city: f.city, postalCode: f.postalCode,
      countryIso2: String(f.countryIso2 || "").toUpperCase(), taxNumber: f.taxNumber, creditorCode: f.creditorCode, note: f.note,
      capabilities: f.capabilities, hours: f.hours, desks: desksCheck.desks, ...(edit ? {} : { carrierCode: f.carrierCode }) };
    try { await onSave(body); } catch (e) { setProblem(e.message || "Couldn't save the line agent"); } finally { setBusy(false); }
  };
  const hoursRow = (i, patch) => set({ hours: f.hours.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const toggleDay = (i, day) => set({ hours: f.hours.map((r, j) => (j === i
    ? { ...r, days: r.days.includes(day) ? r.days.filter(d => d !== day) : [...r.days, day] } : { ...r, days: r.days.filter(d => d !== day) })) });

  return (
    <div data-testid="line-agent-form" style={{ display: "grid", gap: 16, fontFamily: HZ_BODY, color: HZ.text }}>
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 10 }}>
        <legend style={legend()}>Company</legend>
        <div style={grid("minmax(0,2fr) minmax(0,1fr)")}>
          <F id="la-name" label="Name" value={f.name} onChange={v => set({ name: v })} max={70} placeholder="e.g. Valencia Maritime Agency S.L." />
          {edit
            ? <div><span style={labelStyle()}>Carrier</span><div style={{ ...inputStyle(true), opacity: 0.75 }}>{initial.carrierCode}</div></div>
            : <label><span style={labelStyle()}>Acts for the carrier</span>
                <select id="la-carrier" data-testid="la-carrier" value={f.carrierCode} onChange={e => set({ carrierCode: e.target.value })} style={inputStyle()}>
                  <option value="">Pick the carrier…</option>
                  {carriers.map(c => <option key={c.code} value={c.code}>{c.code} · {c.name}</option>)}
                </select></label>}
        </div>
        <div style={grid("minmax(0,1fr) minmax(0,1fr) minmax(0,1fr)")}>
          <F id="la-unlocode" label="Based at (UN/LOCODE)" value={f.unlocode} onChange={v => set({ unlocode: v.toUpperCase() })} mono max={5} placeholder="ESVLC" />
          <F id="la-tax" label="Tax / VAT number" value={f.taxNumber} onChange={v => set({ taxNumber: v })} mono max={40} placeholder="ESB46123456" />
          <F id="la-creditor" label="Creditor code" value={f.creditorCode} onChange={v => set({ creditorCode: v })} mono max={40} placeholder="GL Export's Counterparty" />
        </div>
        {f.unlocode && !UNLOCODE.test(loc) && <span style={{ fontSize: 11.5, color: HZ.warn }}>Where it's based is a UN/LOCODE: 5 characters, such as ESMAD for Madrid (it needn't be a port).</span>}
        <div style={grid("minmax(0,1fr) minmax(0,1fr)")}>
          <F id="la-address1" label="Street" value={f.address1} onChange={v => set({ address1: v })} max={70} />
          <F id="la-address2" label="Street, line 2" value={f.address2} onChange={v => set({ address2: v })} max={70} />
        </div>
        <div style={grid("minmax(0,2fr) minmax(0,1fr) minmax(0,1fr)")}>
          <F id="la-city" label="City" value={f.city} onChange={v => set({ city: v })} max={35} />
          <F id="la-postal" label="Postcode" value={f.postalCode} onChange={v => set({ postalCode: v })} max={10} />
          <F id="la-country" label="Country" value={f.countryIso2} onChange={v => set({ countryIso2: v.toUpperCase() })} mono max={2} placeholder="ES" />
        </div>
      </fieldset>

      <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 10 }}>
        <legend style={legend()}>Desks</legend>
        <span style={{ fontSize: 12, color: HZ.textMuted, marginTop: -6 }}>The app fills in the desk that handles each message; General is used whenever that desk has no e-mail.</span>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 10 }}>
          {DESKS.map(d => (
            <div key={d.key} data-testid={`la-desk-${d.key}`} style={{ border: `1px solid ${HZ.border}`, borderRadius: 12, padding: 10, display: "grid", gap: 8, background: HZ.tint }}>
              <b style={{ fontSize: 13 }}>{d.label}</b>
              <F id={`la-desk-${d.key}-email`} label="E-mail" value={f.desks[d.key].email} onChange={v => setDesk(d.key, "email", v)} max={100} type="email" />
              <F id={`la-desk-${d.key}-cc`} label="Cc" value={f.desks[d.key].cc} onChange={v => setDesk(d.key, "cc", v)} max={300} placeholder="Optional, comma-separated" />
              <div style={grid("minmax(0,1fr) minmax(0,1fr)")}>
                <F id={`la-desk-${d.key}-person`} label="Person" value={f.desks[d.key].person} onChange={v => setDesk(d.key, "person", v)} max={35} />
                <F id={`la-desk-${d.key}-phone`} label="Phone" value={f.desks[d.key].phone} onChange={v => setDesk(d.key, "phone", v)} max={30} />
              </div>
              <F id={`la-desk-${d.key}-hours`} label="Hours" value={f.desks[d.key].hours} onChange={v => setDesk(d.key, "hours", v)} max={60} placeholder="e.g. Mon–Fri 08:30–18:00" />
            </div>
          ))}
        </div>
        {desksCheck.error && <span role="alert" style={{ fontSize: 12, color: HZ.crit }}>{desksCheck.error}</span>}
      </fieldset>

      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend style={legend()}>Services it provides</legend>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: "4px 16px" }}>
          {SERVICES.map(([code, label]) => (
            <label key={code} style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 12.5 }}>
              <input type="checkbox" data-testid={`la-cap-${code}`} checked={f.capabilities.includes(code)} onChange={() => toggleCap(code)} />{label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 8 }}>
        <legend style={legend()}>Working hours</legend>
        {f.hours.map((row, i) => (
          <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap", flex: 1 }}>
              {DAYS.map(day => (
                <button key={day} type="button" aria-pressed={row.days.includes(day)} onClick={() => toggleDay(i, day)}
                  style={{ fontFamily: HZ_MONO, fontSize: 10.5, fontWeight: 700, borderRadius: 6, padding: "3px 7px", cursor: "pointer",
                    color: row.days.includes(day) ? HZ.chipText : HZ.textMuted, background: row.days.includes(day) ? HZ.gradCyan : "transparent",
                    border: `1px solid ${row.days.includes(day) ? "transparent" : HZ.border}` }}>{day}</button>
              ))}
            </span>
            {["startTime", "endTime"].map(k => (
              <input key={k} type="time" aria-label={k === "startTime" ? "Opens" : "Closes"} value={row[k]} onChange={e => hoursRow(i, { [k]: e.target.value })}
                style={{ ...inputStyle(true), width: 120 }} />
            ))}
            <button type="button" aria-label="Remove these hours" onClick={() => set({ hours: f.hours.filter((_, j) => j !== i) })}
              style={{ ...pillBtnStyle(), padding: "3px 10px" }}>×</button>
          </div>
        ))}
        <div><button type="button" style={pillBtnStyle()} onClick={() => set({ hours: [...f.hours, { days: [], startTime: "09:00", endTime: "18:00" }] })}>＋ Add hours</button></div>
      </fieldset>

      <F id="la-note" label="Note" value={f.note} onChange={v => set({ note: v })} max={500} />
      {problem && <div role="alert" data-testid="line-agent-problem" style={{ fontSize: 12.5, color: HZ.crit, lineHeight: 1.45 }}>{problem}</div>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button type="button" style={pillBtnStyle()} onClick={onClose}>Cancel</button>
        <button type="button" data-testid="line-agent-save" style={pillBtnStyle({ accent: true, disabled: !ready || busy })} disabled={!ready || busy} onClick={save}>
          {busy ? "Saving…" : edit ? "Save" : "Add line agent"}</button>
      </div>
    </div>
  );
}
