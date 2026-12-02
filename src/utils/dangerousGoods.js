// The browser copy of lib/dangerous-goods.js (identical rules; dangerousGoods.parity.test.js keeps them equal): the container
// form's dangerous goods facts and what the booking will say about them.
//
// A dangerous goods container's DCSA facts (2026-11-24, TKT-L1QKHY, the booking gap review's B3; booking audit epic TKT-K7ICYT).
//
// DCSA Booking 2.0 requires nine yes/no facts on every DangerousGoods entry (isMarinePollutant … isReportableQuantity). Until
// now containers recorded only the UN number, proper shipping name, class and weight, and the booking sent all nine as false:
// a marine pollutant went to the carrier declared as not one. They are now stated per container (containers.dg_details, JSON)
// with the other IMDG facts a carrier's DG desk asks for, and a booking is refused while one of the nine isn't stated (yes or
// no), instead of guessing. The Shipping Instructions and the House B/L carry the same facts as stated (optional there).
//
// Stored shape (camelCase JSON; null = not stated):
//   packingGroup 1|2|3, flashPointC number (°C), netWeightKg number (kg, the goods without their packaging; 2026-11-27), emsNumber "F-E S-D", subsidiaryRisk1/2 "8" or "6.1", technicalName,
//   competentAuthorityApproval (name and reference), and the nine facts below (true | false | null).
// Pure: detailsOf (stored → full object), normalize (a save's body → { details } | { error }), missingFacts, warnings,
// dcsaFields (what a DCSA DangerousGoods entry carries), summary (one line for the History).

export const FACTS = Object.freeze([
  ["marinePollutant", "isMarinePollutant", "marine pollutant"],
  ["limitedQuantity", "isLimitedQuantity", "limited quantity"],
  ["exceptedQuantity", "isExceptedQuantity", "excepted quantity"],
  ["salvagePackings", "isSalvagePackings", "salvage packaging"],
  ["emptyUncleanedResidue", "isEmptyUncleanedResidue", "empty, uncleaned (residue)"],
  ["waste", "isWaste", "waste"],
  ["hot", "isHot", "hot (carried at an elevated temperature)"],
  ["competentAuthorityApprovalRequired", "isCompetentAuthorityApprovalRequired", "competent authority approval required"],
  ["reportableQuantity", "isReportableQuantity", "reportable quantity"],
]);
export const FACT_KEYS = FACTS.map(([k]) => k);
const RISK = /^[0-9](\.[0-9])?$/;
const EMS = /^F-?([A-J])\s*[,;/ ]?\s*S-?([A-Z])$/;

export const EMPTY = Object.freeze({
  packingGroup: null, flashPointC: null, netWeightKg: null, emsNumber: "", subsidiaryRisk1: "", subsidiaryRisk2: "", technicalName: "",
  competentAuthorityApproval: "", ...Object.fromEntries(FACT_KEYS.map(k => [k, null])),
});

const parse = v => { if (!v) return null; if (typeof v === "object") return v; try { return JSON.parse(v); } catch { return null; } };
const str = v => String(v ?? "").trim();
const fact = v => (typeof v === "boolean" ? v : null);

// A stored value (or anything) → every field present; an unreadable value → nothing stated.
export function detailsOf(stored) {
  const o = parse(stored) || {};
  const pg = Number(o.packingGroup);
  const fp = o.flashPointC === null || o.flashPointC === "" || o.flashPointC === undefined ? null : Number(o.flashPointC);
  const nw = o.netWeightKg === null || o.netWeightKg === "" || o.netWeightKg === undefined ? null : Number(o.netWeightKg);
  return {
    packingGroup: [1, 2, 3].includes(pg) ? pg : null,
    flashPointC: Number.isFinite(fp) ? fp : null,
    netWeightKg: Number.isFinite(nw) && nw > 0 ? nw : null,
    emsNumber: EMS.test(str(o.emsNumber).toUpperCase()) ? str(o.emsNumber).toUpperCase().replace(EMS, "F-$1 S-$2") : "",
    subsidiaryRisk1: RISK.test(str(o.subsidiaryRisk1)) ? str(o.subsidiaryRisk1) : "",
    subsidiaryRisk2: RISK.test(str(o.subsidiaryRisk2)) ? str(o.subsidiaryRisk2) : "",
    technicalName: str(o.technicalName).slice(0, 250),
    competentAuthorityApproval: str(o.competentAuthorityApproval).slice(0, 70),
    ...Object.fromEntries(FACT_KEYS.map(k => [k, fact(o[k])])),
  };
}

// A save's dgDetails → { details } or { error } (in words, naming the field). Fields not in the body keep `current`.
// Packing group as 1/2/3 or I/II/III; a fact as true/false/null (also "yes"/"no"/"" from a form).
export function normalize(body = {}, current = null) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return { error: "dgDetails must be an object" };
  const out = detailsOf(current);
  const has = k => Object.prototype.hasOwnProperty.call(body, k);
  if (has("packingGroup")) {
    const raw = str(body.packingGroup).toUpperCase();
    const pg = { "": null, I: 1, II: 2, III: 3, 1: 1, 2: 2, 3: 3 }[raw];
    if (pg === undefined) return { error: "The packing group is I, II or III" };
    out.packingGroup = pg;
  }
  if (has("flashPointC")) {
    const raw = body.flashPointC;
    if (raw === null || raw === "" || raw === undefined) out.flashPointC = null;
    else {
      const n = Number(String(raw).replace(",", "."));
      if (!Number.isFinite(n) || n < -273 || n > 1000) return { error: "The flash point is a temperature in °C (e.g. -18 or 23.5)" };
      out.flashPointC = Math.round(n * 10) / 10;
    }
  }
  // The net weight of the dangerous goods (DCSA DangerousGoods.netWeight, KGM; the CarrierBooking API Hub, 2026-11-27: CMA CGM
  // requires it, HZ3_ERR).
  if (has("netWeightKg")) {
    const raw = body.netWeightKg;
    if (raw === null || raw === "" || raw === undefined) out.netWeightKg = null;
    else {
      const n = Number(String(raw).replace(",", "."));
      if (!Number.isFinite(n) || n <= 0 || n > 100000) return { error: "The net weight is the goods' own weight in kg, without packaging (e.g. 305.3)" };
      out.netWeightKg = Math.round(n * 1000) / 1000;
    }
  }
  if (has("emsNumber")) {
    const raw = str(body.emsNumber).toUpperCase();
    if (raw && !EMS.test(raw)) return { error: "The EmS is the fire and spillage schedules, e.g. F-E S-D" };
    out.emsNumber = raw ? raw.replace(EMS, "F-$1 S-$2") : "";
  }
  for (const k of ["subsidiaryRisk1", "subsidiaryRisk2"]) {
    if (!has(k)) continue;
    const raw = str(body[k]);
    if (raw && !RISK.test(raw)) return { error: "A subsidiary risk is an IMO class, e.g. 8 or 6.1" };
    out[k] = raw;
  }
  if (has("technicalName")) {
    const raw = str(body.technicalName);
    if (raw.length > 250) return { error: "The technical name is 250 characters at most" };
    out.technicalName = raw;
  }
  if (has("competentAuthorityApproval")) {
    const raw = str(body.competentAuthorityApproval);
    if (raw.length > 70) return { error: "The competent authority approval is 70 characters at most (its name and reference)" };
    out.competentAuthorityApproval = raw;
  }
  for (const [k, , label] of FACTS) {
    if (!has(k)) continue;
    const v = body[k];
    if (v === null || v === "" || v === undefined) out[k] = null;
    else if (v === true || v === false) out[k] = v;
    else if (/^(yes|y|true)$/i.test(String(v))) out[k] = true;
    else if (/^(no|n|false)$/i.test(String(v))) out[k] = false;
    else return { error: `Say yes or no for ${label}` };
  }
  if (!out.subsidiaryRisk1 && out.subsidiaryRisk2) { out.subsidiaryRisk1 = out.subsidiaryRisk2; out.subsidiaryRisk2 = ""; }
  return { details: out };
}

export const isEmpty = d => JSON.stringify(detailsOf(d)) === JSON.stringify(EMPTY);
// For the column: '' when nothing is stated.
export const stored = d => (isEmpty(d) ? "" : JSON.stringify(detailsOf(d)));

// The nine facts DCSA Booking 2.0 requires and the container doesn't state yet (their labels).
export const missingFacts = d => { const x = detailsOf(d); return FACTS.filter(([k]) => x[k] === null).map(([, , label]) => label); };

// What an IMDG declaration normally carries and this one doesn't: said when the booking is sent, never a refusal.
// A flash point for class 3, a technical name for an N.O.S. entry, a packing group for the classes that have one.
export function warnings(d, { imoClass = "", properShippingName = "" } = {}) {
  const x = detailsOf(d);
  const cls = str(imoClass);
  const out = [];
  if (/^3(\.|$)/.test(cls) && x.flashPointC === null) out.push("flash point (class 3)");
  if (/\bN\.?O\.?S\.?\b/i.test(properShippingName) && !x.technicalName) out.push("technical name (an N.O.S. entry)");
  if (/^(3|4\.[123]|5\.1|6\.1|8)$/.test(cls) && x.packingGroup === null) out.push(`packing group (class ${cls})`);
  if (x.competentAuthorityApprovalRequired === true && !x.competentAuthorityApproval) out.push("competent authority approval reference");
  return out;
}

// The DCSA DangerousGoods fields this container states (Booking 2.0, and eBL 3.0's SI and transport document, which share
// the schema). The nine facts go only when stated; the booking refuses before this when one isn't (missingFacts).
export function dcsaFields(d) {
  const x = detailsOf(d);
  return {
    ...(x.technicalName ? { technicalName: x.technicalName } : {}),
    ...(x.subsidiaryRisk1 ? { subsidiaryRisk1: x.subsidiaryRisk1 } : {}),
    ...(x.subsidiaryRisk2 ? { subsidiaryRisk2: x.subsidiaryRisk2 } : {}),
    ...(x.packingGroup ? { packingGroup: x.packingGroup } : {}),
    ...(x.emsNumber ? { EMSNumber: x.emsNumber } : {}),
    ...(x.competentAuthorityApproval ? { competentAuthorityApproval: x.competentAuthorityApproval } : {}),
    ...Object.fromEntries(FACTS.filter(([k]) => x[k] !== null).map(([k, dcsa]) => [dcsa, x[k]])),
    ...(x.flashPointC !== null ? { limits: { temperatureUnit: "CEL", flashPoint: x.flashPointC } } : {}),
    ...(x.netWeightKg !== null ? { netWeight: { value: x.netWeightKg, unit: "KGM" } } : {}),
  };
}

// One line for the History: what's stated, in words.
export function summary(d) {
  const x = detailsOf(d);
  const parts = [];
  if (x.packingGroup) parts.push(`PG ${["", "I", "II", "III"][x.packingGroup]}`);
  if (x.flashPointC !== null) parts.push(`flash point ${x.flashPointC} °C`);
  if (x.netWeightKg !== null) parts.push(`net ${x.netWeightKg} kg`);
  if (x.emsNumber) parts.push(`EmS ${x.emsNumber}`);
  const risks = [x.subsidiaryRisk1, x.subsidiaryRisk2].filter(Boolean);
  if (risks.length) parts.push(`subsidiary ${risks.join(", ")}`);
  if (x.technicalName) parts.push(`technical name ${x.technicalName}`);
  const yes = FACTS.filter(([k]) => x[k] === true).map(([, , l]) => l);
  const no = FACTS.filter(([k]) => x[k] === false).length;
  if (yes.length) parts.push(`yes: ${yes.join(", ")}`);
  if (no) parts.push(`${no} × no`);
  if (x.competentAuthorityApproval) parts.push(`approval ${x.competentAuthorityApproval}`);
  return parts.join("; ");
}

