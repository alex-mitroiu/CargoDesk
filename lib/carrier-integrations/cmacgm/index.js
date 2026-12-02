"use strict";
// The CMA CGM booking connector, adapter key "cmacgm-bookingrequest-v1" (the CarrierBooking API Hub, 2026-11-27, epic
// TKT-88BNTD stories H3–H5; the design: the research document "CMA CGM vs DCSA Booking Request",
// https://claude.ai/artifact/HAv1rXfpxuTUpDXwSeEzhq). The same functions as the DCSA adapter (dcsa-bkg-v2), so routes/edi.js
// sends, updates, cancels and polls through it unchanged; each takes the hub's input as an extra last argument:
//   hub = { input: { booking, lines, behalfOfDefault }, prepared?: prepareBooking's result, status?: { current, requestRef,
//           requested, amendment, cancelRequested, lastSentQuery, lastSentBody, sentAt } }
//
// The booking is always CargoDesk's DCSA Booking 2.0.4 body, built and checked as for every carrier (buildBookingRequest and
// the Conditions are DCSA's). prepareBooking looks CMA's codes up, maps the body and the CMA extension to CMA's Booking
// Request 1.12.0 (mapper.js), applies CMA's own rules, and checks the result against CargoDesk's schema of CMA's request
// (schema.js). Its `problems` refuse the send; its `warnings` (DCSA values CMA can't take) never do.
//
// CMA's answers in DCSA terms (status.js): 201 → RECEIVED with CMA's bookingReference; 202 → RECEIVED with no reference yet
// (kept as "cma-ecr:<our reference>" and found later in the contract's bookings); 400 AC2/AC5/AC7 (no routing, no volume, too
// heavy) → the carrier REJECTED it; any other 400 → not sent, with CMA's code. Confirmation by polling shipping.shipment.v3.

const dcsa = require("../dcsa-bkg-v2");
const { NAME, lookupsNeeded, buildCmaBooking } = require("./mapper");
const { validateCmaBooking } = require("./schema");
const { cmaCall, lookUp } = require("./client");
const { fromShipment, stillProcessing } = require("./status");

const ADAPTER_KEY = "cmacgm-bookingrequest-v1";
const REJECTIONS = { AC2_ERR: "no routing for this booking", AC5_ERR: "no space (volume availability)", AC7_ERR: "TEU or the maximum weight per container exceeded" };
const ECR = "cma-ecr:";

// → { ok, body, query, extension, warnings, problems }; ok is false when there are problems.
async function prepareBooking(config, dcsaBody, input = {}) {
  const needed = lookupsNeeded(dcsaBody);
  const behalfOf = String(input.booking?.behalfOf || input.behalfOfDefault || "").trim();
  const { refs, problems: lookupProblems } = await lookUp(config, needed, { behalfOf });
  const r = buildCmaBooking(dcsaBody, input, refs);
  const problems = [...lookupProblems, ...r.problems];
  if (!problems.length) {
    const v = validateCmaBooking(r.body);
    if (!v.ok) problems.push(...v.errors.slice(0, 5).map(e => `CMA CGM Booking Request 1.12.0: ${e}`));
  }
  return { ok: !problems.length, ...r, problems };
}

const refused = p => ({ ok: false, invalid: true, problems: p.problems, error: `Not sent: CMA CGM needs ${p.problems.join("; ")}` });
const carrierPayload = (method, path, query, body) => ({ method, path, ...(query && Object.keys(query).length ? { query } : {}), ...(body !== undefined ? { body } : {}) });
const messagesOf = raw => (Array.isArray(raw?.messages) ? raw.messages.map(m => `${m.category || "INFO"} ${m.code || ""}: ${m.description || ""}`.trim()) : []);

async function send(config, method, path, dcsaBody, hub = {}) {
  const prep = hub.prepared || await prepareBooking(config, dcsaBody, hub.input || {});
  if (!prep.ok) return refused(prep);
  const sent = carrierPayload(method, `/shipping/bookingrequest/v1${path}`, prep.query, prep.body);
  const r = await cmaCall(config, "booking", method, path, { body: prep.body, query: prep.query, expect: [201, 202] });
  const base = { carrierPayload: sent, carrierFormat: NAME, extension: prep.extension, warnings: prep.warnings };
  if (!r.ok) {
    if (REJECTIONS[r.code]) return { ok: false, rejected: true, code: r.code, error: `CMA CGM turned the booking down: ${r.raw?.description || REJECTIONS[r.code]} (${r.code})`, raw: r.raw, ...base };
    return { ok: false, code: r.code || "", error: r.error, raw: r.raw, failure: r.failure, ...base };
  }
  const answer = r.raw && typeof r.raw === "object" ? r.raw : {};
  return { ok: true, status: r.status, answer, carrierMessages: messagesOf(answer),
    availability: answer.availabilityBookingDescription ? `${answer.availabilityBookingDescription}${answer.availabilityBookingCode !== undefined ? ` (${answer.availabilityBookingCode})` : ""}` : "",
    bookingReference: answer.bookingReference || "", ...base };
}

// POST /bookingRequests?behalfOf= → 201 { bookingReference, technicalControlNumber, availabilityBooking…, messages } | 202.
async function createBooking(config, dcsaBody, hub = {}) {
  const r = await send(config, "POST", "/bookingRequests", dcsaBody, hub);
  // No answer in time (B5, story TKT-CDKTEN): CMA may have it. Kept under our own reference, as after a 202, so the status check
  // searches the contract's bookings for ours instead of anyone sending it twice.
  if (!r.ok && r.failure?.received === "maybe") return { ...r, uncertain: true, carrierBookingRequestReference: `${ECR}${r.carrierPayload?.body?.electronicCustomerReference || ""}` };
  if (!r.ok) return r;
  const ref = r.bookingReference || `${ECR}${r.carrierPayload.body?.electronicCustomerReference || ""}`;
  return { ...r, carrierBookingRequestReference: ref, raw: r.answer };
}

// PUT /bookingRequests/{bookingReference}?behalfOf= — the whole booking again, before or after confirmation alike.
async function updateBooking(config, ref, dcsaBody, hub = {}) {
  if (String(ref || "").startsWith(ECR)) return { ok: false, error: "CMA CGM hasn't given this booking its reference yet; it can be updated once it has (Check status)" };
  return send(config, "PUT", `/bookingRequests/${encodeURIComponent(ref)}`, dcsaBody, hub);
}

// PUT /bookingRequests/{bookingReference}/cancellation?reason=&behalfOf= → 201. Allowed until CMA's "Export Closed".
async function cancelBooking(config, ref, { reason = "", hub = {} } = {}) {
  if (String(ref || "").startsWith(ECR)) return { ok: false, error: "CMA CGM hasn't given this booking its reference yet; it can be cancelled once it has (Check status)" };
  const behalfOf = String(hub.status?.lastSentQuery?.behalfOf || hub.input?.booking?.behalfOf || hub.input?.behalfOfDefault || "").trim();
  const query = { ...(reason ? { reason: String(reason).slice(0, 500) } : {}), ...(behalfOf ? { behalfOf } : {}) };
  const path = `/bookingRequests/${encodeURIComponent(ref)}/cancellation`;
  const r = await cmaCall(config, "booking", "PUT", path, { query, expect: [201, 202] });
  const sent = carrierPayload("PUT", `/shipping/bookingrequest/v1${path}`, query);
  return r.ok ? { ok: true, carrierPayload: sent, carrierFormat: NAME, raw: r.raw } : { ok: false, error: r.error, code: r.code, carrierPayload: sent, failure: r.failure };
}

// CMA CGM's API has no way to withdraw an amendment.
async function cancelAmendment() {
  return { ok: false, unsupported: true, error: "CMA CGM's booking API can't withdraw an amendment: send the booking again as it was (Send update)" };
}

// The booking's state, read from CMA's shipment API (it has no notifications). ref = CMA's bookingReference, or
// "cma-ecr:<our reference>" while CMA gave none: then the contract's bookings around the send date are searched for ours.
async function getBookingStatus(config, ref, hub = {}) {
  const st = hub.status || {};
  const behalfOf = String(st.lastSentQuery?.behalfOf || "").trim();
  let bookingRef = String(ref || "");
  if (bookingRef.startsWith(ECR)) {
    const ecr = bookingRef.slice(ECR.length), agreement = st.lastSentBody?.agreementReference;
    if (!agreement) return { ok: false, error: "The contract the booking was sent on isn't known, so CMA CGM's bookings can't be searched" };
    const day = d => new Date(d).toISOString().slice(0, 10);
    const sentAt = st.sentAt ? new Date(st.sentAt) : new Date();
    const list = await cmaCall(config, "shipmentList", "GET", `/agreements/${encodeURIComponent(agreement)}/shipments`,
      { query: { periodStartDate: day(sentAt.getTime() - 86400000), periodEndDate: day(Math.min(Date.now(), sentAt.getTime() + 7 * 86400000)), ...(behalfOf ? { behalfOf } : {}) }, expect: [200, 206] });
    if (!list.ok) return { ok: false, error: list.error, failure: list.failure };
    bookingRef = "";
    for (const candidate of (Array.isArray(list.raw) ? list.raw : []).slice(0, 50)) {
      const s = await cmaCall(config, "shipment", "GET", `/shipments/${encodeURIComponent(candidate)}`, { query: behalfOf ? { behalfOf } : {} });
      if (s.ok && s.raw?.electronicCustomerReference === ecr) { bookingRef = candidate; break; }
    }
    if (!bookingRef) return { ok: true, ...stillProcessing({ ...st, requestRef: ref }), carrierRaw: null };
  }
  const r = await cmaCall(config, "shipment", "GET", `/shipments/${encodeURIComponent(bookingRef)}`, { query: behalfOf ? { behalfOf } : {}, expect: [200] });
  if (!r.ok && r.status === 404 && r.code === "PRC_BKG") return { ok: true, ...stillProcessing({ ...st, requestRef: ref }), carrierRaw: r.raw };
  if (!r.ok) return { ok: false, error: r.error, failure: r.failure };
  const { state, raw } = fromShipment(r.raw || {}, { ...st, requestRef: ref });
  return { ok: true, state, raw, carrierRaw: r.raw, carrierFormat: NAME };
}

// The connection's check (story TKT-CDKTEN): sign in and ask CMA's shipment API for a booking that can't exist; 404 = reached.
async function healthCheck(config) {
  const r = await cmaCall(config, "shipment", "GET", "/shipments/CARGODESK-HEALTH-CHECK", { expect: [200, 404] });
  return r.ok ? { ok: true } : { ...r, request: "GET /shipping/shipment/v3/shipments/CARGODESK-HEALTH-CHECK" };
}

// CMA CGM sends no notifications in this API: nothing to verify or parse.
const verifyCallback = () => false;
const parseCallback = () => ({ status: "update_requested", state: {}, raw: null });

module.exports = {
  adapterKey: ADAPTER_KEY, extension: NAME, carrierName: "CMA CGM", partnerIdType: "CMA CGM partner code",
  noAmendmentWithdrawal: true, hasNotifications: false,
  // What a connection with this connector can be used for (Carrier Integrations' "Used for", H8 2026-12-01): bookings only.
  capabilities: ["booking"],
  buildBookingRequest: dcsa.buildBookingRequest, bookingConditionProblems: dcsa.bookingConditionProblems,
  prepareBooking, createBooking, updateBooking, cancelBooking, cancelAmendment, getBookingStatus, healthCheck,
  normalizeBookingState: dcsa.normalizeBookingState, verifyCallback, parseCallback, isoEquipmentCode: dcsa.isoEquipmentCode,
};
