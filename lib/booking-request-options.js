"use strict";
// The booking request's transport-document and loading fields (2026-11-23, TKT-JV1SF2 point 5, mockup dffb8ab2 approved
// "as drawn"; ARCHITECTURE.md §8.58): five DCSA Booking 2.0 fields the request never sent, kept per shipment in
// shipments.booking_request_options (JSON) and set on Carrier Booking → Details → Transport document and loading.
// The user's decision: each is optional and an empty one isn't sent ("Nothing"), so no booking changes until someone
// fills one in. Pure: normalize (what a save accepts) and dcsaFields (what the request carries).
//
//   transportDocumentType  "BOL" | "SWB" | ""      → transportDocumentTypeCode (the carrier's document to us, the Master B/L)
//   numberOfDocuments      1..99 | null            → requestedNumberOfTransportDocuments (how many B/Ls the booking is split
//                                                     into; not the number of originals)
//   placeOfIssue           UN/LOCODE | ISO country | ""  → placeOfBLIssue { UNLocationCode } or { countryCode } (one, not both)
//   partialLoad            true | false | null     → isPartialLoadAllowed (left out, carriers read it their own way)
//   customsReferences      [{ type, countryCode, values: [..] }]  → customsReferences (≤ 10; type ≤ 50, value ≤ 35)
//
// Added 2026-11-25 (F1–F3, mockup 4623b3c4 version 3, question 13, approved "for as long as … DCSA standardization 100%"):
//   equipmentSubstitution  true | false | null     → isEquipmentSubstitutionAllowed (null: the builder's default, false)
//   arrivalFrom/arrivalTo  "YYYY-MM-DD" | ""       → expectedArrivalAtPlaceOfDeliveryStartDate/EndDate (a range: both or
//                                                     neither; the builder leaves it out when a routingReference goes, which
//                                                     Booking 2.0.4 says it MUST NOT be sent with)
//   purchaseOrders         { shipper: [..], consignee: [..] }  → documentParties.shipper/consignee.purchaseOrderReferences (≤ 35)
//   eblPlatform            an IssueToParty.sendToPlatform code | ""  and
//   eblPlatformId          our id on that platform → the Shipping Instructions' isElectronic and issueTo { sendToPlatform,
//                                                     identifyingCodes }. Never in the booking: sendToPlatform applies only when
//                                                     isElectronic=true, which Booking 2.0.4 can't state (partyFields).

const DOCUMENT_TYPES = Object.freeze(["BOL", "SWB"]);
const UNLOCODE = /^[A-Z]{2}[A-Z2-9]{3}$/;
const COUNTRY = /^[A-Z]{2}$/;
const MAX_REFERENCES = 10;
const MAX_POS = 20;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const { codesOf, EBL_SEND_TO_PLATFORM } = require("./dcsa/codes");
const PLATFORMS = Object.freeze(codesOf(EBL_SEND_TO_PLATFORM));
const EMPTY = Object.freeze({ transportDocumentType: "", numberOfDocuments: null, placeOfIssue: "", partialLoad: null, customsReferences: [],
  equipmentSubstitution: null, arrivalFrom: "", arrivalTo: "", purchaseOrders: { shipper: [], consignee: [] }, eblPlatform: "", eblPlatformId: "" });

const parse = v => { if (!v) return null; if (typeof v === "object") return v; try { return JSON.parse(v); } catch { return null; } };
const str = v => String(v ?? "").trim();

// A stored value (or anything) → the full options, every field present (an unreadable value → the empty options).
function optionsOf(stored) {
  const o = parse(stored) || {};
  return {
    transportDocumentType: DOCUMENT_TYPES.includes(o.transportDocumentType) ? o.transportDocumentType : "",
    numberOfDocuments: Number.isInteger(o.numberOfDocuments) && o.numberOfDocuments >= 1 && o.numberOfDocuments <= 99 ? o.numberOfDocuments : null,
    placeOfIssue: UNLOCODE.test(str(o.placeOfIssue)) || COUNTRY.test(str(o.placeOfIssue)) ? str(o.placeOfIssue) : "",
    partialLoad: typeof o.partialLoad === "boolean" ? o.partialLoad : null,
    customsReferences: Array.isArray(o.customsReferences) ? o.customsReferences.filter(r => r && str(r.type) && COUNTRY.test(str(r.countryCode)) && Array.isArray(r.values) && r.values.length)
      .map(r => ({ type: str(r.type), countryCode: str(r.countryCode), values: r.values.map(str).filter(Boolean) })) : [],
    equipmentSubstitution: typeof o.equipmentSubstitution === "boolean" ? o.equipmentSubstitution : null,
    ...(DATE.test(str(o.arrivalFrom)) && DATE.test(str(o.arrivalTo)) ? { arrivalFrom: str(o.arrivalFrom), arrivalTo: str(o.arrivalTo) } : { arrivalFrom: "", arrivalTo: "" }),
    purchaseOrders: { shipper: posOf(o.purchaseOrders?.shipper), consignee: posOf(o.purchaseOrders?.consignee) },
    ...(PLATFORMS.includes(o.eblPlatform) && str(o.eblPlatformId) ? { eblPlatform: o.eblPlatform, eblPlatformId: str(o.eblPlatformId) } : { eblPlatform: "", eblPlatformId: "" }),
  };
}
// A list of purchase order numbers: each trimmed, up to 35 characters (DCSA), no duplicates, at most MAX_POS.
function posOf(list) {
  return [...new Set((Array.isArray(list) ? list : String(list || "").split(/[,;\n]/)).map(str).filter(Boolean))].filter(p => p.length <= 35).slice(0, MAX_POS);
}

// A save's body → { options } or { error } (in words, naming the field). Missing fields keep `current`.
function normalize(body = {}, current = EMPTY) {
  const out = { ...optionsOf(current) };
  if ("transportDocumentType" in body) {
    const t = str(body.transportDocumentType).toUpperCase();
    if (t && !DOCUMENT_TYPES.includes(t)) return { error: "The transport document is a bill of lading (BOL) or a sea waybill (SWB)" };
    out.transportDocumentType = t;
  }
  if ("numberOfDocuments" in body) {
    const raw = body.numberOfDocuments;
    if (raw === null || raw === "" || raw === undefined) out.numberOfDocuments = null;
    else {
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1 || n > 99) return { error: "How many B/Ls is a whole number from 1 to 99" };
      out.numberOfDocuments = n;
    }
  }
  if ("placeOfIssue" in body) {
    const p = str(body.placeOfIssue).toUpperCase();
    if (p && !UNLOCODE.test(p) && !COUNTRY.test(p)) return { error: "The place of B/L issue is a UN/LOCODE (e.g. NLRTM) or a two-letter country code (e.g. NL)" };
    out.placeOfIssue = p;
  }
  if ("partialLoad" in body) {
    const v = body.partialLoad;
    if (v !== null && typeof v !== "boolean") return { error: "Partial loading is allowed (true), not allowed (false) or not stated (null)" };
    out.partialLoad = v;
  }
  if ("customsReferences" in body) {
    const list = body.customsReferences;
    if (!Array.isArray(list)) return { error: "customsReferences must be a list" };
    if (list.length > MAX_REFERENCES) return { error: `At most ${MAX_REFERENCES} customs references` };
    const refs = [];
    for (const [i, r] of list.entries()) {
      const type = str(r?.type), countryCode = str(r?.countryCode).toUpperCase();
      const values = (Array.isArray(r?.values) ? r.values : [r?.value]).map(str).filter(Boolean);
      if (!type && !countryCode && !values.length) continue; // a row left empty is dropped
      const n = i + 1;
      if (!type || type.length > 50) return { error: `Customs reference ${n}: its type, as that customs calls it (up to 50 characters)` };
      if (!COUNTRY.test(countryCode)) return { error: `Customs reference ${n}: its country, a two-letter code (e.g. EG)` };
      if (!values.length || values.some(v => v.length > 35)) return { error: `Customs reference ${n}: its value (up to 35 characters)` };
      refs.push({ type, countryCode, values });
    }
    out.customsReferences = refs;
  }
  if ("equipmentSubstitution" in body) {
    const v = body.equipmentSubstitution;
    if (v !== null && typeof v !== "boolean") return { error: "Another equipment type is fine (true), not fine (false) or not stated (null)" };
    out.equipmentSubstitution = v;
  }
  if ("arrivalFrom" in body || "arrivalTo" in body) {
    const from = str("arrivalFrom" in body ? body.arrivalFrom : out.arrivalFrom), to = str("arrivalTo" in body ? body.arrivalTo : out.arrivalTo);
    if (!from && !to) { out.arrivalFrom = ""; out.arrivalTo = ""; }
    else {
      if (!DATE.test(from) || !DATE.test(to)) return { error: "Must arrive between: give both dates (YYYY-MM-DD), the first and the last day" };
      if (from > to) return { error: "Must arrive between: the first day comes before the last" };
      out.arrivalFrom = from; out.arrivalTo = to;
    }
  }
  if ("purchaseOrders" in body) {
    const p = body.purchaseOrders || {};
    for (const side of ["shipper", "consignee"]) {
      if (!(side in p)) continue;
      const raw = (Array.isArray(p[side]) ? p[side] : String(p[side] || "").split(/[,;\n]/)).map(str).filter(Boolean);
      const long = raw.find(v => v.length > 35);
      if (long) return { error: `Purchase order ${long.slice(0, 20)}…: up to 35 characters` };
      if (new Set(raw).size > MAX_POS) return { error: `At most ${MAX_POS} purchase orders for the ${side}` };
      out.purchaseOrders = { ...out.purchaseOrders, [side]: posOf(raw) };
    }
  }
  if ("eblPlatform" in body || "eblPlatformId" in body) {
    const platform = str("eblPlatform" in body ? body.eblPlatform : out.eblPlatform).toUpperCase();
    // Our id belongs to its platform: another platform needs its own (the old id is never carried over).
    const id = str("eblPlatformId" in body ? body.eblPlatformId : platform === out.eblPlatform ? out.eblPlatformId : "");
    if (!platform) { out.eblPlatform = ""; out.eblPlatformId = ""; }
    else {
      if (!PLATFORMS.includes(platform)) return { error: `eBL platform: one of ${PLATFORMS.join(", ")} (DCSA)` };
      if (!id || id.length > 150) return { error: "eBL platform: our ID on that platform (up to 150 characters), which the carrier issues the eBL to" };
      out.eblPlatform = platform; out.eblPlatformId = id;
    }
  }
  return { options: out };
}

// True when nothing is stated (then nothing is stored: NULL, as before the field existed).
const isEmpty = o => !o.transportDocumentType && o.numberOfDocuments == null && !o.placeOfIssue && o.partialLoad == null && !o.customsReferences.length
  && o.equipmentSubstitution == null && !o.arrivalFrom && !o.purchaseOrders.shipper.length && !o.purchaseOrders.consignee.length && !o.eblPlatform;

// The options → the DCSA Booking 2.0 fields (only what's stated).
function dcsaFields(stored) {
  const o = optionsOf(stored);
  return {
    ...(o.transportDocumentType ? { transportDocumentTypeCode: o.transportDocumentType } : {}),
    ...(o.numberOfDocuments != null ? { requestedNumberOfTransportDocuments: o.numberOfDocuments } : {}),
    ...(UNLOCODE.test(o.placeOfIssue) ? { placeOfBLIssue: { UNLocationCode: o.placeOfIssue } } : COUNTRY.test(o.placeOfIssue) ? { placeOfBLIssue: { countryCode: o.placeOfIssue } } : {}),
    ...(o.partialLoad != null ? { isPartialLoadAllowed: o.partialLoad } : {}),
    ...(o.customsReferences.length ? { customsReferences: o.customsReferences.map(r => ({ type: r.type, countryCode: r.countryCode, values: r.values })) } : {}),
    ...(o.equipmentSubstitution != null ? { isEquipmentSubstitutionAllowed: o.equipmentSubstitution } : {}),
    ...(o.arrivalFrom ? { expectedArrivalAtPlaceOfDeliveryStartDate: o.arrivalFrom, expectedArrivalAtPlaceOfDeliveryEndDate: o.arrivalTo } : {}),
  };
}
// What goes on the parties rather than the booking's top level: the purchase orders, and the eBL platform for the SI.
function partyFields(stored) {
  const o = optionsOf(stored);
  return { shipperPurchaseOrders: o.purchaseOrders.shipper, consigneePurchaseOrders: o.purchaseOrders.consignee,
    ebl: o.eblPlatform ? { platform: o.eblPlatform, partyCode: o.eblPlatformId } : null };
}

// ─── The booking's transport document beside the Master B/L release type (send audit, 2026-11-24, TKT-K7ICYT) ─────────
// The release type on Conditions (shipments.master_bl_release_type) as the document the carrier issues: a Sea Waybill is
// SWB, any other stated type (Original, Telex Release, Surrendered) a bill of lading; '' when not set.
const releaseTypeCode = release => (!str(release) ? "" : str(release) === "Seaway Bill" ? "SWB" : "BOL");
// The booking states one document and the release type another: the booking and the Shipping Instructions would tell the
// carrier two different things (the SI used to default to a bill of lading whatever the booking had asked for). Both are
// refused until they agree. → what to fix, in words, or "".
function documentTypeConflict(stored, release) {
  const stated = optionsOf(stored).transportDocumentType, rel = releaseTypeCode(release);
  if (!stated || !rel || stated === rel) return "";
  const word = t => (t === "SWB" ? "a sea waybill" : "a bill of lading");
  return `the booking asks for ${word(stated)} (Carrier Booking → Details → Transport document and loading) but the Master B/L release type is ${str(release)} (Conditions): make them agree`;
}
// The document the Shipping Instructions ask for: the release type when set, else what the booking stated, else a B/L.
const siDocumentType = (stored, release) => releaseTypeCode(release) || optionsOf(stored).transportDocumentType || "BOL";

module.exports = { optionsOf, normalize, isEmpty, dcsaFields, partyFields, DOCUMENT_TYPES, PLATFORMS, EMPTY, MAX_REFERENCES, MAX_POS, releaseTypeCode, documentTypeConflict, siDocumentType };
