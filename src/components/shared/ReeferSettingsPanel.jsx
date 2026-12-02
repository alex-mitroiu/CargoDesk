import React from "react";
import { Inp } from "../primitives/Form";
import { HZ, HZ_MONO, HZ_BODY } from "../../pages/shipments/shipmentDetailTheme";
import { FLAGS, normalize, needsSetPoint } from "../../utils/reeferSettings";

// A reefer's settings beyond its set temperature (2026-11-25, the gap review's F4, TKT-9RJLLR; mockup 4623b3c4 version 3,
// question 11, approved "for as long as … DCSA standardization 100%"): humidity, air exchange (m³/h or ft³/h), O₂ and CO₂ for
// a controlled atmosphere, and six settings to tick. A number goes when typed, a setting when ticked; nothing else is sent.
// Booking 2.0.4 sends them only with the set temperature, so the last line says when one is missing. Trade Horizon Next, inside
// the container form's reefer block. Rules: src/utils/reeferSettings.js = lib/reefer-settings.js.
//
// value: { humidityPct, airExchange, airExchangeUnit, o2Pct, co2Pct (strings or numbers), and the six flags true|false };
// onChange(next); setTemperatureC: the form's set point (string), for the last line.

const secLabel = { fontFamily: HZ_MONO, fontSize: 10.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted };
const chip = on => ({ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, padding: "5px 12px",
  borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? HZ.good + "77" : HZ.border}`, background: on ? `${HZ.good}1c` : HZ.tint,
  color: on ? HZ.good : HZ.textMuted });
const segWrap = { display: "inline-flex", gap: 2, padding: 2, border: `1px solid ${HZ.border}`, borderRadius: 999, background: HZ.bg, alignSelf: "flex-start" };
const segBtn = on => ({ fontFamily: HZ_MONO, fontSize: 11, fontWeight: 700, border: 0, borderRadius: 999, padding: "4px 10px", cursor: "pointer",
  background: on ? HZ.cyanBg : "transparent", color: on ? HZ.cyan : HZ.textMuted });
const num = x => x === "" || /^\d*[.,]?\d*$/.test(x);

export const emptyReeferSettings = () => ({ humidityPct: "", airExchange: "", airExchangeUnit: "MQH", o2Pct: "", co2Pct: "",
  ...Object.fromEntries(FLAGS.map(([k]) => [k, false])) });
// A container's stored reeferSettings (the API's object) → the form's value.
export const reeferSettingsFromContainer = s => {
  const v = { ...emptyReeferSettings(), ...(s || {}) };
  for (const k of ["humidityPct", "airExchange", "o2Pct", "co2Pct"]) v[k] = v[k] == null ? "" : String(v[k]);
  return v;
};

export default function ReeferSettingsPanel({ value, onChange, setTemperatureC = "" }) {
  const v = value || emptyReeferSettings();
  const set = patch => onChange({ ...v, ...patch });
  const checked = normalize(v, "");
  const noSetPoint = !checked.error && needsSetPoint(checked.settings, setTemperatureC === "" ? null : setTemperatureC);
  return (
    <div data-testid="reefer-settings-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <span style={secLabel}>More reefer settings: only what's filled in or ticked goes</span>
      <span style={{ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted, marginTop: -6 }}>O₂ or CO₂ asks the carrier for a controlled atmosphere.</span>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 12 }}>
        <Inp id="ctr-reefer-humidity" label="Humidity (%)" value={v.humidityPct} mono inputMode="decimal" placeholder="0–100"
          onChange={x => { if (num(x)) set({ humidityPct: x }); }} />
        <div>
          <Inp id="ctr-reefer-air" label="Air exchange (per hour)" value={v.airExchange} mono inputMode="decimal" placeholder="e.g. 25"
            onChange={x => { if (num(x)) set({ airExchange: x }); }} />
          <div role="group" aria-label="Air exchange unit" style={{ ...segWrap, marginTop: 6 }} data-testid="reefer-air-unit">
            {[["MQH", "m³/h"], ["FQH", "ft³/h"]].map(([u, label]) => (
              <button key={u} type="button" aria-pressed={v.airExchangeUnit === u} onClick={() => set({ airExchangeUnit: u })} style={segBtn(v.airExchangeUnit === u)}>{label}</button>
            ))}
          </div>
        </div>
        <Inp id="ctr-reefer-o2" label="O₂ (%)" value={v.o2Pct} mono inputMode="decimal" placeholder="0–100"
          onChange={x => { if (num(x)) set({ o2Pct: x }); }} />
        <Inp id="ctr-reefer-co2" label="CO₂ (%)" value={v.co2Pct} mono inputMode="decimal" placeholder="0–100"
          onChange={x => { if (num(x)) set({ co2Pct: x }); }} />
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {FLAGS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={!!v[k]} onClick={() => set({ [k]: !v[k] })} style={chip(!!v[k])} data-testid={`reefer-flag-${k}`}>
            <span aria-hidden="true">{v[k] ? "✓" : "○"}</span>{label}
          </button>
        ))}
      </div>
      {(checked.error || noSetPoint) && (
        <div data-testid="reefer-settings-readiness" style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.warn }}>
          {checked.error || "Booking request: refused until the set temperature is filled in. DCSA sends a reefer's settings only with its set point."}
        </div>
      )}
    </div>
  );
}
