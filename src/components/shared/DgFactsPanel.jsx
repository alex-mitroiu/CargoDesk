import React from "react";
import { Inp } from "../primitives/Form";
import { HZ, HZ_MONO, HZ_BODY } from "../../pages/shipments/shipmentDetailTheme";
import { FACTS, normalize, missingFacts, warnings } from "../../utils/dangerousGoods";

// The rest of a dangerous goods container's DCSA facts (2026-11-24, TKT-L1QKHY, mockup 4623b3c4 screen 1, approved): packing
// group, flash point, EmS, subsidiary risks, the technical name for an N.O.S. entry, the nine yes/no facts DCSA Booking 2.0
// requires (each starts "Not stated"; the booking is refused until all nine are answered) and the competent authority's
// approval when one is required. Trade Horizon Next inside the container form's Dangerous Goods section. The last line says
// what the booking request would do now (src/utils/dangerousGoods.js = lib/dangerous-goods.js).
//
// value: the form's facts ({ packingGroup 1|2|3|null, flashPointC string, netWeightKg string, emsNumber, subsidiaryRisk1, subsidiaryRisk2,
// technicalName, competentAuthorityApproval, and the nine facts true|false|null }); onChange(next).

const LABEL = {
  marinePollutant: "Marine pollutant", limitedQuantity: "Limited quantity", exceptedQuantity: "Excepted quantity",
  salvagePackings: "Salvage packaging", emptyUncleanedResidue: "Empty, uncleaned (residue)", waste: "Waste",
  hot: "Hot (elevated temperature)", competentAuthorityApprovalRequired: "Competent authority approval required",
  reportableQuantity: "Reportable quantity",
};

const secLabel = { fontFamily: HZ_MONO, fontSize: 10.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted };
const pill = (tone) => ({ fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".04em", padding: "2px 8px", borderRadius: 5, whiteSpace: "nowrap",
  background: tone === "good" ? `${HZ.good}1f` : `${HZ.warn}1f`, color: tone === "good" ? HZ.good : HZ.warn,
  border: `1px solid ${tone === "good" ? HZ.good : HZ.warn}55` });
const segWrap = { display: "inline-flex", gap: 2, padding: 2, border: `1px solid ${HZ.border}`, borderRadius: 999, background: HZ.bg, alignSelf: "flex-start" };
const segBtn = (on, tone) => ({
  fontFamily: HZ_BODY, fontSize: 11.5, fontWeight: 600, border: 0, borderRadius: 999, padding: "4px 11px", cursor: "pointer",
  background: on ? (tone === "yes" ? `${HZ.warn}24` : tone === "pg" ? HZ.cyanBg : HZ.neutralBg) : "transparent",
  color: on ? (tone === "yes" ? HZ.warn : tone === "pg" ? HZ.cyan : HZ.text) : HZ.textMuted,
});

export const emptyDgFacts = () => ({ packingGroup: null, flashPointC: "", netWeightKg: "", emsNumber: "", subsidiaryRisk1: "", subsidiaryRisk2: "", technicalName: "",
  competentAuthorityApproval: "", ...Object.fromEntries(FACTS.map(([k]) => [k, null])) });

// A container's stored dgDetails (the API's object) → the form's value.
export const dgFactsFromContainer = d => ({ ...emptyDgFacts(), ...(d || {}), flashPointC: d?.flashPointC == null ? "" : String(d.flashPointC),
  netWeightKg: d?.netWeightKg == null ? "" : String(d.netWeightKg) });

// What the booking request would say, in words (the server says the same: routes/edi.js dcsaBookingExtras).
export function dgReadiness(value, { containerNumber = "", unNumber = "", imoClass = "", properShippingName = "" } = {}) {
  const missing = missingFacts(value);
  const checked = normalize(value, "");
  const soft = checked.error ? [] : warnings(checked.details, { imoClass, properShippingName });
  const name = containerNumber ? `container ${containerNumber}` : "this container";
  if (checked.error) return { tone: "warn", status: "Can't be saved yet", text: checked.error };
  if (missing.length) return { tone: "warn", status: "Booking request: refused", text: `${name} needs a yes or no for ${missing.join(", ")}` };
  return { tone: "good", status: "Booking request: ready", text: soft.length ? `Sent with a warning: ${name}${unNumber ? ` (UN ${unNumber})` : ""} has no ${soft.join(", ")}.` : "Nothing missing." };
}

export default function DgFactsPanel({ value, onChange, imoClass = "", properShippingName = "", containerNumber = "", unNumber = "" }) {
  const v = value || emptyDgFacts();
  const set = patch => onChange({ ...v, ...patch });
  const missing = missingFacts(v);
  const nos = /\bN\.?O\.?S\.?\b/i.test(properShippingName) || !!v.technicalName;
  const ready = dgReadiness(v, { containerNumber, unNumber, imoClass, properShippingName });
  return (
    <div data-testid="dg-facts-panel" style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <span style={secLabel}>IMDG facts the carrier is told</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
        <div>
          <div style={{ fontFamily: HZ_BODY, fontSize: 11, fontWeight: 600, color: HZ.textMuted, marginBottom: 6 }}>Packing group</div>
          <div role="group" aria-label="Packing group" style={segWrap} data-testid="dg-packing-group">
            {[[null, "—"], [1, "I"], [2, "II"], [3, "III"]].map(([pg, label]) => (
              <button key={label} type="button" aria-pressed={v.packingGroup === pg} onClick={() => set({ packingGroup: pg })}
                style={{ ...segBtn(v.packingGroup === pg, "pg"), fontFamily: HZ_MONO }} data-testid={`dg-pg-${pg || "none"}`}>{label}</button>
            ))}
          </div>
        </div>
        <Inp id="ctr-dg-flash-point" label="Flash point (°C)" value={v.flashPointC} mono inputMode="decimal" placeholder="e.g. 23"
          onChange={x => { if (x === "" || /^-?\d*[.,]?\d*$/.test(x)) set({ flashPointC: x }); }} />
        <Inp id="ctr-dg-ems" label="EmS" value={v.emsNumber} mono maxLength={9} placeholder="F-E S-E" onChange={x => set({ emsNumber: x.toUpperCase() })} />
        {/* The goods' own weight without packaging (DCSA netWeight, 2026-12-01, mockup 77800e4c screen 4): CMA CGM refuses a DG
            booking without it (HZ3_ERR); every carrier gets it. */}
        <Inp id="ctr-dg-net-weight" label="Net weight (kg)" value={v.netWeightKg} mono inputMode="decimal" placeholder="Without packaging"
          hint="CMA CGM requires it; every carrier gets it as DCSA's netWeight."
          onChange={x => { if (x === "" || /^\d*[.,]?\d*$/.test(x)) set({ netWeightKg: x }); }} />
        <Inp id="ctr-dg-subsidiary-risk" label="Subsidiary risk" value={v.subsidiaryRisk1} mono maxLength={3} placeholder="e.g. 8"
          onChange={x => set({ subsidiaryRisk1: x })} />
      </div>
      {nos && (
        <Inp id="ctr-dg-technical-name" label="Technical name (an N.O.S. entry needs it)" value={v.technicalName} maxLength={250}
          placeholder="e.g. XYLENE" onChange={x => set({ technicalName: x })} />
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <span style={secLabel}>Yes or no: DCSA asks for all nine</span>
        <span data-testid="dg-facts-count" style={pill(missing.length ? "warn" : "good")}>{missing.length ? `${missing.length} to state` : "all stated"}</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 8 }}>
        {FACTS.map(([k]) => (
          <div key={k} data-testid={`dg-fact-${k}`} style={{ display: "flex", flexDirection: "column", gap: 6, padding: "9px 10px", borderRadius: 10,
            background: HZ.tint, border: `1px solid ${v[k] === null || v[k] === undefined ? `${HZ.warn}66` : HZ.border}` }}>
            <span style={{ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, color: HZ.text }}>{LABEL[k]}</span>
            <div role="group" aria-label={LABEL[k]} style={segWrap}>
              {[[null, "Not stated", "none"], [true, "Yes", "yes"], [false, "No", "no"]].map(([val, label, tone]) => (
                <button key={label} type="button" aria-pressed={(v[k] ?? null) === val} onClick={() => set({ [k]: val })}
                  style={segBtn((v[k] ?? null) === val, tone)} data-testid={`dg-fact-${k}-${tone}`}>{label}</button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {v.competentAuthorityApprovalRequired === true && (
        <Inp id="ctr-dg-approval" label="Competent authority approval (name and reference)" value={v.competentAuthorityApproval} maxLength={70}
          placeholder="e.g. BAM Berlin D/BAM 12345/1.4" onChange={x => set({ competentAuthorityApproval: x })} />
      )}

      <div data-testid="dg-readiness" style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", borderTop: `1px dashed ${HZ.border}`, paddingTop: 10,
        fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600, fontSize: 11, padding: "3px 10px", borderRadius: 999,
          border: `1px solid ${HZ.border}`, background: HZ.tint, color: HZ.text }}>
          <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: "50%", background: ready.tone === "good" ? HZ.good : HZ.warn,
            boxShadow: `0 0 8px ${ready.tone === "good" ? HZ.good : HZ.warn}` }} />
          {ready.status}
        </span>
        <span>{ready.text}</span>
      </div>
    </div>
  );
}
