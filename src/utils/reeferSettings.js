// The browser copy of lib/reefer-settings.js (identical rules; reeferSettings.parity.test.js keeps them equal): the container
// form's reefer settings and what the booking will send for them.
//
// A reefer container's settings beyond its set temperature (2026-11-25, the gap review's F4, TKT-9RJLLR; booking audit epic
// TKT-K7ICYT; mockup 4623b3c4 version 3, question 11, approved "for as long as … DCSA standardization 100%").
//
// DCSA Booking 2.0 ActiveReeferSettings carries, beside temperatureSetpoint/temperatureUnit: o2Setpoint, co2Setpoint and
// humiditySetpoint (percentages 0–100), airExchangeSetpoint (≥ 0) with airExchangeUnit (MQH | FQH, mandatory with it and
// empty without it), and six yes/no settings (isVentilationOpen, isDrainholesOpen, isBulbMode, isColdTreatmentRequired,
// isControlledAtmosphereRequired, isPreCoolingRequired, isGeneratorSetRequired). The whole object is only applicable when
// isNonOperatingReefer is false: a non-operating reefer (one shipped as a dry box) sends none.
//
// Kept per container in containers.reefer_settings (JSON). A number goes when typed; a setting goes as true when ticked and is
// not sent otherwise (question 11: unticked isn't stated as "no"). Controlled atmosphere is ticked by giving O₂ or CO₂.
//
// Stored shape: { humidityPct, airExchange, airExchangeUnit, o2Pct, co2Pct, ventilationOpen, drainholesOpen, bulbMode,
// coldTreatment, preCooling, generatorSet } (null / false = not stated). Pure; identical copy in src/utils/reeferSettings.js,
// checked by src/utils/reeferSettings.parity.test.js.

const NUMBERS = Object.freeze([
  ["humidityPct", "Humidity", "humiditySetpoint", 0, 100],
  ["airExchange", "Air exchange", "airExchangeSetpoint", 0, 100000],
  ["o2Pct", "O₂", "o2Setpoint", 0, 100],
  ["co2Pct", "CO₂", "co2Setpoint", 0, 100],
]);
const FLAGS = Object.freeze([
  ["ventilationOpen", "Vents open", "isVentilationOpen"],
  ["drainholesOpen", "Drain holes open", "isDrainholesOpen"],
  ["generatorSet", "Genset", "isGeneratorSetRequired"],
  ["preCooling", "Pre-cool before release", "isPreCoolingRequired"],
  ["coldTreatment", "Cold treatment", "isColdTreatmentRequired"],
  ["bulbMode", "Bulb mode", "isBulbMode"],
]);
const AIR_UNITS = Object.freeze(["MQH", "FQH"]);
const EMPTY = Object.freeze({ humidityPct: null, airExchange: null, airExchangeUnit: "MQH", o2Pct: null, co2Pct: null,
  ventilationOpen: false, drainholesOpen: false, generatorSet: false, preCooling: false, coldTreatment: false, bulbMode: false });

const parse = v => { if (!v) return null; if (typeof v === "object") return v; try { return JSON.parse(v); } catch { return null; } };
const numOrNull = v => (v === null || v === undefined || String(v).trim() === "" ? null : Number(String(v).replace(",", ".")));

// A stored value → the full settings, every field present (anything unreadable → not stated).
function settingsOf(stored) {
  const o = parse(stored) || {};
  const out = { ...EMPTY };
  for (const [k, , , min, max] of NUMBERS) {
    const n = numOrNull(o[k]);
    out[k] = Number.isFinite(n) && n >= min && n <= max ? n : null;
  }
  out.airExchangeUnit = AIR_UNITS.includes(o.airExchangeUnit) ? o.airExchangeUnit : "MQH";
  for (const [k] of FLAGS) out[k] = o[k] === true;
  return out;
}

// A save's body (any subset) → { settings } or { error } naming the field. Missing fields keep `current`.
function normalize(body = {}, current = "") {
  const out = settingsOf(current);
  for (const [k, label, , min, max] of NUMBERS) {
    if (!(k in body)) continue;
    const n = numOrNull(body[k]);
    if (n !== null && !(Number.isFinite(n) && n >= min && n <= max))
      return { error: `${label}: a number from ${min} to ${max}${k === "airExchange" ? "" : " %"}` };
    out[k] = n === null ? null : Math.round(n * 100) / 100;
  }
  if ("airExchangeUnit" in body) {
    const u = String(body.airExchangeUnit || "").trim().toUpperCase();
    if (u && !AIR_UNITS.includes(u)) return { error: "Air exchange: in m³ per hour (MQH) or cubic feet per hour (FQH)" };
    out.airExchangeUnit = u || "MQH";
  }
  for (const [k, label] of FLAGS) {
    if (!(k in body)) continue;
    const v = body[k];
    if (v !== true && v !== false && v !== null) return { error: `${label}: ticked (true) or not (false)` };
    out[k] = v === true;
  }
  return { settings: out };
}

const isEmpty = s => NUMBERS.every(([k]) => s[k] === null) && FLAGS.every(([k]) => !s[k]);
// What a container stores: '' when nothing is stated, else the JSON.
const stored = s => (isEmpty(s) ? "" : JSON.stringify(s));

// The DCSA ActiveReeferSettings for an operating reefer: its set point (with its unit) and what's stated; null without a set
// point, since Booking 2.0.4 requires temperatureSetpoint and temperatureUnit in every ActiveReeferSettings (settings with no set
// point can't be sent: needsSetPoint says so, and the booking is refused rather than dropping them). Never for a non-operating
// reefer (the caller leaves it out).
const tempOf = v => (v === null || v === undefined || v === "" ? null : Number(v));
// The eBL 3.0 transport document's ActiveReeferSettings (the House B/L) has no isPreCoolingRequired or isGeneratorSetRequired:
// those are instructions to the carrier at booking, Booking 2.0 only. standard "ebl" leaves them out.
const BOOKING_ONLY = Object.freeze(["isPreCoolingRequired", "isGeneratorSetRequired"]);
function dcsaFields(storedSettings, setTemperatureC = null, { standard = "bkg" } = {}) {
  const s = settingsOf(storedSettings);
  const t = tempOf(setTemperatureC);
  if (!Number.isFinite(t)) return null;
  const out = {
    temperatureSetpoint: t, temperatureUnit: "CEL",
    ...(s.o2Pct !== null ? { o2Setpoint: s.o2Pct } : {}),
    ...(s.co2Pct !== null ? { co2Setpoint: s.co2Pct } : {}),
    ...(s.humidityPct !== null ? { humiditySetpoint: s.humidityPct } : {}),
    ...(s.airExchange !== null ? { airExchangeSetpoint: s.airExchange, airExchangeUnit: s.airExchangeUnit } : {}),
    ...(s.o2Pct !== null || s.co2Pct !== null ? { isControlledAtmosphereRequired: true } : {}),
  };
  for (const [k, , dcsa] of FLAGS) if (s[k] && !(standard === "ebl" && BOOKING_ONLY.includes(dcsa))) out[dcsa] = true;
  return out;
}
// Settings stated but no set point: nothing of them could go (see dcsaFields).
const needsSetPoint = (storedSettings, setTemperatureC = null) => !isEmpty(settingsOf(storedSettings)) && !Number.isFinite(tempOf(setTemperatureC));

// One line for a person (Test Tools, History): "humidity 85 %, air exchange 25 m³/h, O₂ 5 %, genset".
function summary(storedSettings) {
  const s = settingsOf(storedSettings);
  const parts = [];
  if (s.humidityPct !== null) parts.push(`humidity ${s.humidityPct} %`);
  if (s.airExchange !== null) parts.push(`air exchange ${s.airExchange} ${s.airExchangeUnit === "FQH" ? "ft³/h" : "m³/h"}`);
  if (s.o2Pct !== null) parts.push(`O₂ ${s.o2Pct} %`);
  if (s.co2Pct !== null) parts.push(`CO₂ ${s.co2Pct} %`);
  for (const [k, label] of FLAGS) if (s[k]) parts.push(label.toLowerCase());
  return parts.join(", ");
}

// A stable key for grouping containers into equipment lines: two reefers with other settings can't share a line (DCSA: one
// reefer setting per requested equipment).
const lineKey = storedSettings => { const s = settingsOf(storedSettings); return isEmpty(s) ? "" : JSON.stringify(s); };

export { NUMBERS, FLAGS, AIR_UNITS, EMPTY, settingsOf, normalize, isEmpty, stored, dcsaFields, needsSetPoint, summary, lineKey };
