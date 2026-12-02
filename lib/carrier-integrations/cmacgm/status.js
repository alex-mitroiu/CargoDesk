"use strict";
// CMA CGM's shipment (shipping.shipment.v3, GET /shipments/{bookingReference}, version 3.14.2, read 2026-11-27) → the booking's
// state in DCSA Booking 2.0 terms and a DCSA-shaped confirmed booking (the CarrierBooking API Hub, epic TKT-88BNTD story H4).
// Pure. The hub keeps the booking's state in DCSA terms whatever the carrier answered, so Requested vs Carrier, a roll on a
// confirmed booking (L1) and a partial confirmation (L4) work for CMA CGM unchanged.
//
// CMA CGM's API has no booking status of its own beyond the shipment's:
//   404 PRC_BKG ("Booking being processed")          → RECEIVED (nothing new)
//   shipmentStatus Confirmed / Draft BL / Final BL issued → CONFIRMED, its bookingReference the carrier's booking number
//   shipmentStatus Cancelled → CANCELLED when we withdrew it; once we asked to cancel a confirmed booking,
//                              CANCELLATION_CONFIRMED; otherwise the carrier turned it down: REJECTED before a confirmation,
//                              DECLINED after one. cancellationReason becomes the carrier's feedback.
// It has no amendment status either: an amendment we sent is AMENDMENT_RECEIVED until the shipment shows what it asked
// (the containers per ISO code and, when it named one, the voyage), then AMENDMENT_CONFIRMED.

const MODE = { Vessel: "VESSEL", Feeder: "VESSEL", Road: "TRUCK", Rail: "RAIL", Barge: "BARGE", "Rail/Road": "RAIL_TRUCK",
  "Barge/Road": "BARGE_TRUCK", "Rail/Barge": "BARGE_RAIL", Intermodal: "MULTIMODAL", Mixed: "MULTIMODAL" };
const CONFIRMED = /^(confirmed|draft\s*bl|final\s*bl\s*issued)$/i;
const clip = (s, n) => String(s ?? "").trim().slice(0, n);

const unlocodeOf = l => (l?.locationCodifications || []).find(c => c.codificationType === "UN/Locode")?.codification || "";
const locationOf = l => {
  const code = unlocodeOf(l);
  return code ? { UNLocationCode: code, ...(l?.name ? { locationName: clip(l.name, 100) } : {}) } : l?.name ? { locationName: clip(l.name, 100) } : null;
};

// Equipment per ISO code: { "45G1": 2 }.
const tally = list => {
  const n = {};
  for (const e of list || []) { const k = e.ISOEquipmentCode || e.equipmentIsoCode; if (k) n[k] = (n[k] || 0) + (Number(e.units) || 1); }
  return n;
};

// The shipment's journey legs → DCSA's transportPlan. Legs before the first vessel are pre-carriage, after the last on-carriage.
function transportPlanOf(legs = []) {
  const sorted = [...legs].sort((a, b) => (a.legSequence || 0) - (b.legSequence || 0));
  const isSea = l => ["VESSEL"].includes(MODE[l.transportation?.meanOfTransport] || (l.transportation?.vehicule?.vehiculeType === "Vessel" ? "VESSEL" : ""));
  const first = sorted.findIndex(isSea), last = sorted.length - 1 - [...sorted].reverse().findIndex(isSea);
  return sorted.map((l, i) => {
    const v = l.transportation?.vehicule, voyage = l.transportation?.voyage;
    const mode = MODE[l.transportation?.meanOfTransport] || (v?.vehiculeType === "Vessel" ? "VESSEL" : "");
    return {
      transportPlanStage: first < 0 || (i >= first && i <= last) ? "MNC" : i < first ? "PRC" : "ONC",
      transportPlanStageSequenceNumber: l.legSequence || i + 1,
      loadLocation: locationOf(l.pointFrom?.location) || {},
      dischargeLocation: locationOf(l.pointTo?.location) || {},
      plannedDepartureDate: l.pointFrom?.departureDateLocal || "",
      plannedArrivalDate: l.pointTo?.arrivalDateLocal || "",
      ...(mode ? { modeOfTransport: mode } : {}),
      ...(v?.referenceType === "IMO" && v.reference ? { vesselIMONumber: clip(v.reference, 8) } : {}),
      ...(voyage?.voyageReference ? { carrierExportVoyageNumber: clip(voyage.voyageReference, 50) } : {}),
      ...(voyage?.service?.code ? { carrierServiceCode: clip(voyage.service.code, 11) } : {}),
    };
  });
}

// Does the shipment show what the amendment asked? Containers per ISO code, and the voyage when the amendment named one.
function amendmentShown(shipment, amendment) {
  if (!amendment) return false;
  const asked = tally(amendment.requestedEquipments), got = tally((shipment.equipments || []).map(e => ({ equipmentIsoCode: e.equipmentIsoCode, units: 1 })));
  const same = Object.keys({ ...asked, ...got }).every(k => (asked[k] || 0) === (got[k] || 0));
  if (!same) return false;
  if (!amendment.carrierExportVoyageNumber) return true;
  return (shipment.journeyLegs || []).some(l => String(l.transportation?.voyage?.voyageReference || "").toUpperCase() === String(amendment.carrierExportVoyageNumber).toUpperCase());
}

// shipment = CMA's 200 body. ctx = { current: the DCSA state kept on the booking, requestRef, requested: the DCSA body the
// carrier holds (the last request or update), amendment: the DCSA body of an amendment not yet answered, cancelRequested }.
// → { state, raw } with raw a DCSA-shaped booking (Booking 2.0 field names).
function fromShipment(shipment = {}, ctx = {}) {
  const current = ctx.current || {};
  const status = String(shipment.shipmentStatus || "").trim();
  const ref = clip(shipment.bookingReference, 35);
  const feedbacks = [];
  let bookingStatus = current.bookingStatus || "RECEIVED", amendedBookingStatus = current.amendedBookingStatus || "", bookingCancellationStatus = current.bookingCancellationStatus || "";
  if (CONFIRMED.test(status)) {
    bookingStatus = "CONFIRMED";
    if (ctx.amendment) amendedBookingStatus = amendmentShown(shipment, ctx.amendment) ? "AMENDMENT_CONFIRMED" : "AMENDMENT_RECEIVED";
  } else if (/^cancel/i.test(status)) {
    if (shipment.cancellationReason) feedbacks.push({ severity: "INFO", code: "INFORMATIONAL_MESSAGE", message: clip(`CMA CGM: ${shipment.cancellationReason}`, 5000) });
    const wasConfirmed = current.bookingStatus === "CONFIRMED";
    if (ctx.cancelRequested && wasConfirmed) bookingCancellationStatus = "CANCELLATION_CONFIRMED";
    else if (ctx.cancelRequested) bookingStatus = "CANCELLED";
    else bookingStatus = wasConfirmed ? "DECLINED" : "REJECTED";
  } else if (status) {
    feedbacks.push({ severity: "INFO", code: "INFORMATIONAL_MESSAGE", message: clip(`CMA CGM shows the shipment as "${status}"`, 5000) });
  }
  const equipment = tally((shipment.equipments || []).map(e => ({ equipmentIsoCode: e.equipmentIsoCode, units: 1 })));
  const raw = {
    carrierBookingRequestReference: ctx.requestRef || ref,
    ...(bookingStatus === "CONFIRMED" || CONFIRMED.test(status) ? { carrierBookingReference: ref } : {}),
    bookingStatus,
    ...(amendedBookingStatus ? { amendedBookingStatus } : {}),
    ...(bookingCancellationStatus ? { bookingCancellationStatus } : {}),
    ...(ctx.requested?.requestedEquipments ? { requestedEquipments: ctx.requested.requestedEquipments } : {}),
    ...(Object.keys(equipment).length ? { confirmedEquipments: Object.entries(equipment).map(([ISOEquipmentCode, units]) => ({ ISOEquipmentCode, units })) } : {}),
    ...((shipment.journeyLegs || []).length ? { transportPlan: transportPlanOf(shipment.journeyLegs) } : {}),
    ...(feedbacks.length ? { feedbacks } : {}),
  };
  const state = {
    bookingStatus, amendedBookingStatus, bookingCancellationStatus,
    carrierBookingRequestReference: ctx.requestRef || ref || null,
    carrierBookingReference: raw.carrierBookingReference || null,
    feedbacks,
  };
  return { state, raw };
}

// Still being processed (404 PRC_BKG): the state as it was.
function stillProcessing(ctx = {}) {
  const current = ctx.current || {};
  const state = { bookingStatus: current.bookingStatus || "RECEIVED", amendedBookingStatus: current.amendedBookingStatus || "",
    bookingCancellationStatus: current.bookingCancellationStatus || "", carrierBookingRequestReference: ctx.requestRef || null,
    carrierBookingReference: current.carrierBookingReference || null, feedbacks: [] };
  return { state, raw: { carrierBookingRequestReference: ctx.requestRef || null, bookingStatus: state.bookingStatus } };
}

module.exports = { fromShipment, stillProcessing, transportPlanOf, amendmentShown, MODE };
