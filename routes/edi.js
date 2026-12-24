"use strict";

const { validateOutbound, errorsText, specVersion } = require("../lib/dcsa/validate");
const { freightTermOf } = require("../lib/payment-terms");
const { comparisonRows, planLegs, confirmationDiff, partialConfirmation } = require("../lib/carrier-confirmation");
// The TEU a carrier confirmed when it confirmed fewer containers than asked (L4); null = all of it (carrier_bookings.confirmed_teu).
const confirmedTeuOf = dcsa => partialConfirmation(dcsa)?.confirmedTeu ?? null;
// The version of the DCSA booking request CargoDesk builds, kept on every request, update and amendment it sends
// (parsed_payload.requestFormat). Raise it whenever the built request changes shape (a field added or worked out differently),
// so the "changed since sent" check (bookingDrift) doesn't report CargoDesk's own change as the shipment's.
// 1 = up to 2026-11-24 (unstamped); 2 = 2026-11-25 (F1, F2, F5: other parties, volumes, extended HS codes, carriage modes…);
// 3 = 2026-11-25 (F1–F4 screens: the service contract owner, isNonOperatingReefer on every reefer line, SOC, issueTo, POs…).
const REQUEST_FORMAT = 3;
// The fields each format built differently from the one before it: for a request of an older format, only these are compared with
// the baseline; every other field (vessel, voyage, dates, contract, carrier…) still with what was actually sent, so a real change
// made before the baseline isn't hidden. Measured on a copy of the user's data (2026-11-25): these differed in all 193 open
// bookings by format alone; vessel, voyage, departure and contract differed in 12, each a real change.
const FORMAT_KEYS = {
  2: ["documentParties", "requestedEquipments", "shipmentLocations", "receiptTypeAtOrigin", "deliveryTypeAtDestination", "references",
    "freightPaymentTermCode", "originChargesPaymentTerm", "destinationChargesPaymentTerm", "invoicePayableAt",
    "requestedPreCarriageModeOfTransport", "requestedOnCarriageModeOfTransport", "expectedDepartureFromPlaceOfReceiptDate", "routingReference"],
  // The service contract owner and issueTo on every contract / bill-of-lading booking; isNonOperatingReefer on every reefer line.
  3: ["documentParties", "requestedEquipments"],
};
const formatKeysSince = format => new Set(Object.entries(FORMAT_KEYS).filter(([v]) => Number(v) > format).flatMap(([, keys]) => keys));
const codes = require("../lib/dcsa/codes");
const { containerIso } = codes;
const dgFacts = require("../lib/dangerous-goods");
const reeferSettingsRules = require("../lib/reefer-settings");
const { seaRouteFor } = require("../lib/sea-route");
const { doorLegs, doorPoint, dcsaAddress, addressGaps, doorContact, doorLocation, positioningTimes, carrierPlaceLegs, placeLocation,
  doorPlaceCheck, localDateTime } = require("../lib/booking-doors");
const { timezoneFor } = require("../lib/timezones");
const { dcsaPartyCodes } = require("../lib/dcsa/parties");
const requestOptions = require("../lib/booking-request-options");
const extensions = require("../lib/carrier-integrations/extensions");

// A container's equipment line in the booking (the gap review's B1 and B4, TKT-E3DBCA / TKT-84FLHM, 2026-11-24): its ISO
// 6346 code, and for a reefer (type group R: 22R1, 42R1, 45R1, L5R1) its set point. A reefer was told by CargoDesk's
// type 'RF', so a 40' high-cube reefer ('RH', 45R1) went with no temperature; and two set points on one ISO code went as
// one line at the first temperature. One line per ISO code and set point now. → { iso, setTemperatureC, line }.
const isReeferIso = iso => /^[0-9L][0-9A-Z]R/.test(String(iso || ""));
// F3/F4 (2026-11-25): a non-operating reefer (a reefer shipped as a dry box) has no set point and no settings, on its own line
// (isNonOperatingReefer); an operating reefer's settings split lines too (DCSA: one reefer setting per requested equipment); a
// shipper-owned container is always a line of its own, with its number and tare weight (SOC). Every caller groups by `line`.
function equipmentLineOf(c) {
  const iso = containerIso(c) || `${c.size || ""}${c.type || ""}`;
  const reefer = isReeferIso(iso);
  const nor = reefer && !!c.is_non_operating_reefer;
  const t = reefer && !nor && c.set_temperature_c !== null && c.set_temperature_c !== undefined && c.set_temperature_c !== ""
    ? Number(c.set_temperature_c) : null;
  const setTemperatureC = Number.isFinite(t) ? t : null;
  const settings = reefer && !nor ? reeferSettingsRules.lineKey(c.reefer_settings) : "";
  const soc = !!c.is_shipper_owned;
  let line = setTemperatureC === null ? iso : `${iso}@${setTemperatureC}`;
  if (nor) line = `${iso}:NOR`;
  if (settings) line += `#${settings}`;
  if (soc) line += `:SOC:${c.id}`;
  return { iso, setTemperatureC, line, nor, soc, reeferSettings: settings ? c.reefer_settings : "" };
}

module.exports = function ediRoutes(app, ctx) {
  const { query, ok, err, uid, auth, requireRole, shipmentSubs,
          mapEdiMessage, mapCarrierBooking, mapShipment, applyShipmentAccessFilter,
          autoCompleteMilestone, logEntityEvent, isEdiBookable, supersedeIfCarrierChanged,
          getCustomerRow, getCarrierAdapter, getSettings,
          officeSideOf, blockIfWrongSide, recomputeSpacePool, carrierIntegrationFor, shipmentLoopCode, logEvent } = ctx;

  // occ_bk has canEditShipments:true on the frontend and already sees an enabled Send
  // button — this used to exclude occ_bk (a pre-existing 403-on-click gap), fixed here.
  const write = requireRole(["operator", "admin", "occ_bk"]);

  function broadcast(shipmentId, frame) {
    const subs = shipmentSubs.get(shipmentId);
    if (!subs) return;
    const json = JSON.stringify(frame);
    for (const ws of subs) { if (ws.readyState === ws.OPEN) ws.send(json); }
  }

  // ─── A real carrier's booking state (DCSA, TKT-KG4E49, 2026-10-09) ─────────────────────────
  // What a carrier reports — by notification (routes/carrier-webhooks.js) or when polled — is the
  // DCSA state triple { bookingStatus, amendedBookingStatus, bookingCancellationStatus }. Only a
  // CHANGE is recorded (an inbound message + the booking updated); a repeated callback or an
  // unchanged poll just stamps carrier_state_at. Of several fields changing at once the most
  // specific one leads: cancellation, then amendment, then the booking status.
  //   booking CONFIRMED            → Confirmed, with the carrier's booking number: the shipment's
  //                                  booking ref is set and "Booking Confirmed" completes. Since
  //                                  2026-10-11 (DCSA-everywhere, decided by the user) this is the
  //                                  only way a booking is confirmed — the operator's Confirm click
  //                                  is gone — so it is also what deducts space.
  //   booking REJECTED / DECLINED  → Rejected
  //   booking CANCELLED, or CANCELLATION_CONFIRMED → Cancelled (frees its space)
  //   CANCELLATION_DECLINED        → stays Confirmed, last response "cancellation_declined"
  //   everything else              → recorded as the last response (received, update_requested,
  //                                  amendment_requested/confirmed/declined, completed, …)
  // The reference a booking is addressed by at the carrier (DCSA Booking 2.0's bookingReference path parameter): the carrier's
  // booking number once it has confirmed one, else the request reference. A cancellation request and an amendment's withdrawal
  // MUST name the booking number (a real carrier answers 404 otherwise; the demo carrier now does too); a request not yet
  // confirmed is withdrawn under its request reference (the send audit's A10, 2026-11-24). booking_ref is only trusted on a
  // Confirmed booking: a new request on the same row keeps the old number until the carrier confirms again.
  const carrierRefOf = b => (b?.status === "Confirmed" && String(b.booking_ref || "").trim()) || b?.carrier_booking_request_reference || "";
  ctx.carrierRefOf = carrierRefOf;

  const STATE_KEYS = ["bookingStatus", "amendedBookingStatus", "bookingCancellationStatus"];
  // The Master B/L states in which an amendment through the booking may touch it (DCSA Booking 2.0.4's state diagram, note *).
  const AMENDABLE_TD = ["DRAFT", "ISSUED", "PENDING_SURRENDER_FOR_AMENDMENT"];
  const AMENDMENT_LABEL = { AMENDMENT_RECEIVED: "amendment_requested", AMENDMENT_CONFIRMED: "amendment_confirmed",
    AMENDMENT_DECLINED: "amendment_declined", AMENDMENT_CANCELLED: "amendment_cancelled" };
  const CANCELLATION_LABEL = { CANCELLATION_RECEIVED: "cancellation_requested", CANCELLATION_CONFIRMED: "cancelled",
    CANCELLATION_DECLINED: "cancellation_declined" };
  const BOOKING_LABEL = { RECEIVED: "received", UPDATE_RECEIVED: "received", PENDING_UPDATE: "update_requested",
    PENDING_AMENDMENT: "update_requested", CONFIRMED: "confirmed", REJECTED: "rejected", DECLINED: "rejected",
    CANCELLED: "cancelled", COMPLETED: "completed" };
  const DECISION_STATES = ["CONFIRMED", "REJECTED", "DECLINED", "PENDING_UPDATE"];
  // The carrier asks for more (the gap review's L2, TKT-EWWKTC): an update of the open request, or an amendment of the
  // confirmed booking.
  const ASKS_STATES = ["PENDING_UPDATE", "PENDING_AMENDMENT"];
  // The carrier's feedback with a state (DCSA feedbacks: severity, code, message), kept beside the three states so the
  // Booking & Review banner can quote it.
  const feedbacksOf = state => (Array.isArray(state?.feedbacks) ? state.feedbacks : []).filter(f => f && String(f.message || "").trim())
    .slice(0, 10).map(f => ({ severity: String(f.severity || "INFO"), code: String(f.code || ""), message: String(f.message).trim().slice(0, 1000) }));

  // ─── A task for the export side when the carrier needs something (2026-11-24, L1 and L2) ──────────────────────────
  // A Kanban task on the shipment, the way the carrier's draft Master B/L asks for a review (ensureOpsTicket): opened when
  // the carrier asks for an update or an amendment, or changes a booking it had confirmed; closed when someone acts (an
  // update or amendment sent, the carrier's version accepted, the booking escalated or cancelled) or the carrier moves on.
  // One at a time per booking: carrier_bookings.carrier_task = { type, sourceId }.
  const TASK = { update: "carrier_booking_update_required", changed: "carrier_booking_changed" };
  async function closeCarrierTask(bookingId, note) {
    const [b] = await query("SELECT shipment_id, carrier_task FROM carrier_bookings WHERE id=$1", [bookingId]);
    let t = null;
    try { t = b?.carrier_task ? JSON.parse(b.carrier_task) : null; } catch { t = null; }
    if (!t?.type) return 0;
    await query("UPDATE carrier_bookings SET carrier_task='' WHERE id=$1", [bookingId]);
    return ctx.resolveOpsTickets ? ctx.resolveOpsTickets(t.type, [{ sourceId: t.sourceId, shipmentId: b.shipment_id, note }]).catch(e => { console.error("Carrier task close:", e.message); return 0; }) : 0;
  }
  async function openCarrierTask(bookingId, type, sourceId, { shipmentId, title, description }) {
    await closeCarrierTask(bookingId, "the carrier sent something newer");
    if (!ctx.ensureOpsTicket) return;
    await ctx.ensureOpsTicket(type, sourceId, { shipmentId, title, description, priority: "High" }).catch(e => console.error("Carrier task:", e.message));
    await query("UPDATE carrier_bookings SET carrier_task=$1 WHERE id=$2", [JSON.stringify({ type, sourceId }), bookingId]);
  }
  ctx.carrierTasks = { open: openCarrierTask, close: closeCarrierTask, TASK };

  // carrierRaw/carrierFormat: the answer as a carrier with its own API gave it (the CarrierBooking API Hub); raw is then its DCSA
  // translation, which everything below reads.
  async function applyCarrierState(shipment, booking, state, { source = "callback", raw = null, simulated = false, carrierRaw = null, carrierFormat = "" } = {}) {
    const now = new Date().toISOString();
    let prev = {};
    try { prev = booking.carrier_state ? JSON.parse(booking.carrier_state) : {}; } catch { prev = {}; }
    const next = Object.fromEntries(STATE_KEYS.map(k => [k, state[k] || ""]));
    const changed = STATE_KEYS.filter(k => next[k] !== (prev[k] || ""));
    const feedbacks = feedbacksOf(state);
    // The carrier asks AGAIN, with something new (DCSA's state diagram: from PENDING_UPDATE, "Carrier → Update → UC2"; from
    // PENDING_AMENDMENT, "Carrier → Update → UC6"; checked 2026-12-01): the state doesn't change, so it used to be dropped. A
    // different message than the one kept is a new ask: recorded, with a new task. The same message again (a retried
    // notification, a poll) is not.
    const messagesOf = list => JSON.stringify((Array.isArray(list) ? list : []).map(f => String(f?.message || "").trim()));
    if (!changed.length && ASKS_STATES.includes(next.bookingStatus) && feedbacks.length && messagesOf(feedbacks) !== messagesOf(prev.feedbacks))
      changed.push("bookingStatus");
    if (!changed.length) {
      // The same three states, but a booking the carrier had confirmed may still have moved: rolled to another sailing,
      // the vessel swapped, new dates or cut-offs (L1, TKT-TKU0KA). Compared with the confirmation kept on the booking.
      if (next.bookingStatus === "CONFIRMED" && booking.status === "Confirmed" && next.bookingCancellationStatus !== "CANCELLATION_RECEIVED") {
        const moved = await carrierChangedConfirmation(shipment, booking, state, { source, raw, simulated, now, next, feedbacks, carrierRaw, carrierFormat });
        if (moved) return moved;
      }
      await query("UPDATE carrier_bookings SET carrier_state_at=$1 WHERE id=$2", [now, booking.id]);
      const [row] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [booking.id]);
      return { changed: false, booking: mapCarrierBooking(row), message: null };
    }
    // One message can move two or three states at once (DCSA's state diagram, checked 2026-12-01): UC10, the carrier declining a
    // confirmed booking while an amendment waits, sends DECLINED with AMENDMENT_DECLINED; UC14, a cancellation confirmed, sends
    // CANCELLED with CANCELLATION_CONFIRMED and AMENDMENT_CANCELLED. The booking's status follows every state that changed (it
    // used to follow only one, so a decline with an amendment pending left the booking Confirmed, its space held); the label
    // names the one that matters most: a final booking state, then the cancellation, then the amendment, then the booking.
    let label, status = booking.status;
    const bookingChanged = changed.includes("bookingStatus");
    if (bookingChanged && (next.bookingStatus === "REJECTED" || next.bookingStatus === "DECLINED")) status = "Rejected";
    if (bookingChanged && next.bookingStatus === "CANCELLED") status = "Cancelled";
    if (changed.includes("bookingCancellationStatus") && next.bookingCancellationStatus === "CANCELLATION_CONFIRMED") status = "Cancelled";
    if (next.bookingStatus === "CONFIRMED" && ["Created", "Pending"].includes(booking.status)) status = "Confirmed";
    if (bookingChanged && ["REJECTED", "DECLINED", "CANCELLED", "COMPLETED"].includes(next.bookingStatus))
      label = BOOKING_LABEL[next.bookingStatus];
    else if (changed.includes("bookingCancellationStatus") && next.bookingCancellationStatus)
      label = CANCELLATION_LABEL[next.bookingCancellationStatus] || next.bookingCancellationStatus.toLowerCase();
    else if (changed.includes("amendedBookingStatus") && next.amendedBookingStatus)
      label = AMENDMENT_LABEL[next.amendedBookingStatus] || next.amendedBookingStatus.toLowerCase();
    else label = BOOKING_LABEL[next.bookingStatus] || (next.bookingStatus || "update").toLowerCase();
    const bookingRef = state.carrierBookingReference || booking.booking_ref || "";
    const inId = `EDI-${uid()}`;
    await query(`
      INSERT INTO edi_messages
        (id, shipment_id, carrier_code, direction, message_type, format, raw_payload, parsed_payload,
         status, correlation_id, is_mock, created_at, processed_at, carrier_payload, carrier_format)
      VALUES ($1,$2,$3,'in',$4,'JSON',$5,$6,$7,$8,FALSE,$9,$9,$10,$11)
    `, [inId, shipment.id, booking.carrier_code || shipment.carrier_code, source === "poll" ? "booking_status" : source === "answer" ? "booking_answer" : "booking_notification",
        JSON.stringify(raw ?? state), JSON.stringify({ ...next, carrierBookingReference: state.carrierBookingReference || null, feedbacks }),
        label, booking.correlation_id, now, carrierRaw ? JSON.stringify(carrierRaw) : null, carrierFormat || ""]);
    const cancelledNow = status === "Cancelled" && booking.status !== "Cancelled";
    const confirmedNow = status === "Confirmed" && booking.status !== "Confirmed";
    // The carrier's first DECISION on this request (booking escalations, TKT-ASIYFL): RECEIVED is
    // automatic and doesn't count, so "no answer" means no decision within the no-answer time.
    const decidedNow = changed.includes("bookingStatus") && DECISION_STATES.includes(next.bookingStatus);
    await query(`
      UPDATE carrier_bookings SET last_response_status=$1, booking_ref=$2, status=$3, responded_at=$4, is_mock=$8,
        confirmed_at=CASE WHEN $9 THEN $4 ELSE confirmed_at END,
        confirmed_by=CASE WHEN $9 THEN $10 ELSE confirmed_by END,
        carrier_state=$5, carrier_state_at=$4, updated_at=$4,
        decided_at=CASE WHEN $11 AND decided_at IS NULL THEN $4 ELSE decided_at END,
        cancelled_at=CASE WHEN $6 THEN $4 ELSE cancelled_at END,
        cancelled_by=CASE WHEN $6 THEN 'Carrier' ELSE cancelled_by END,
        cancel_reason=CASE WHEN $6 AND COALESCE(cancel_reason,'')='' THEN 'Cancelled by the carrier' ELSE cancel_reason END
      WHERE id=$7`,
      [label, bookingRef, status, now, JSON.stringify({ ...next, ...(feedbacks.length ? { feedbacks } : {}) }), cancelledNow, booking.id,
       !!(simulated || booking.is_mock), confirmedNow, booking.carrier_code || "Carrier", decidedNow]);
    // A declined amendment is not what the carrier holds: Requested vs Carrier and the change-since-sent check go back to the
    // request before it, as after a withdrawal (L5, 2026-11-24).
    if (changed.includes("amendedBookingStatus") && next.amendedBookingStatus === "AMENDMENT_DECLINED")
      await query(`UPDATE edi_messages SET status='declined' WHERE id = (SELECT id FROM edi_messages WHERE shipment_id=$1 AND direction='out'
        AND message_type='booking_amendment' AND correlation_id=$2 AND status NOT IN ('withdrawn','declined') ORDER BY created_at DESC LIMIT 1)`,
        [shipment.id, booking.correlation_id]);
    // The carrier moved on: a task raised over its earlier answer is done. When it now asks for an update or an amendment
    // (L2, TKT-EWWKTC), the export side gets a task that quotes what it asked; the Review banner says the same.
    const carrierName = booking.carrier_code || shipment.carrier_code || "The carrier";
    await closeCarrierTask(booking.id, `${carrierName} answered: ${label.replace(/_/g, " ")}`);
    if (changed.includes("bookingStatus") && ASKS_STATES.includes(next.bookingStatus)) {
      const amend = next.bookingStatus === "PENDING_AMENDMENT";
      const said = feedbacks.map(f => `“${f.message}”`).join(" ");
      await openCarrierTask(booking.id, TASK.update, `${booking.id}/${inId}`, { shipmentId: shipment.id,
        title: amend ? `${carrierName} asks to amend booking ${bookingRef || shipment.id}` : `${carrierName} asks for an update to the booking request for ${shipment.id}`,
        description: `${carrierName} ${amend ? "asks for an amendment of the confirmed booking" : "asks for an update before it confirms the booking request"}`
          + `${said ? `: ${said}` : " and gave no reason (check its message on Carrier Booking → Booking & Review)"}.\n\n`
          + `Change the shipment as asked, then send it from Carrier Booking → Booking & Review → Send update to carrier. `
          + (amend ? "The booking stays confirmed as it was until the carrier confirms the amendment." : "The booking stays unconfirmed until then.") });
    }
    // We asked to cancel a confirmed booking and the carrier let it go: its spot offer's cancellation
    // or no-show fee is now owed (lib/spot-offers.js; a carrier cancelling on its own charges nothing).
    if (cancelledNow && next.bookingCancellationStatus === "CANCELLATION_CONFIRMED" && booking.status === "Confirmed")
      await ctx.spotOffers.accrueCancellationFee(shipment.id).catch(e => console.error("Spot offer penalty:", e.message));
    // Accepted with changes (Epic TKT-ASIYFL, Story 6): a fresh confirmation is compared with what was
    // asked for before the escalation hook below sees it. A notification carries only the status, so the
    // booking is fetched (GET); a poll already has it in hand.
    if (next.bookingStatus === "CONFIRMED" && (confirmedNow || changed.includes("amendedBookingStatus"))) {
      const { dcsa, changes } = await confirmationChanges(booking, raw);
      await query("UPDATE carrier_bookings SET changed_fields=$1, carrier_confirmation=$2, changes_accepted_at=NULL, changes_accepted_by='', confirmed_teu=$4 WHERE id=$3",
        [changes.length ? JSON.stringify(changes) : "", dcsa ? JSON.stringify(dcsa) : "", booking.id, confirmedTeuOf(dcsa)]);
      // An amendment confirmed with fewer (or all) units moves the space too; a first confirmation recomputes below anyway (L4).
      if (!confirmedNow && Number(booking.confirmed_teu ?? -1) !== Number(confirmedTeuOf(dcsa) ?? -1)) await recomputeSpacePool(shipment.id);
      // The carrier's cut-offs fill the containers' empty CY and VGM cut-off; a typed one stays (§8.56, decision E).
      if (dcsa && ctx.haulage) await ctx.haulage.fillCutOffs(shipment.id, dcsa, booking.carrier_code || "Carrier").catch(e => console.error("Cut-offs:", e.message));
      // The thread and Reports → Carrier Responses count it per request.
      if (changes.length) await query("UPDATE edi_messages SET status='confirmed_with_changes' WHERE id=$1", [inId]);
    }
    if (confirmedNow && bookingRef) {
      await query("UPDATE shipments SET booking_ref=$1 WHERE id=$2", [bookingRef, shipment.id]);
      await ctx.milestoneEvents.onEvent(shipment.id, { eventType: "SHIPMENT", code: "CONFIRMED", documentType: "BOOKING" },
        `Confirmed by ${booking.carrier_code || "the carrier"}${simulated ? " (demo carrier)" : ""} (ref ${bookingRef})`);
    }
    await logEntityEvent('carrier_booking', booking.id, 'CARRIER_STATE', null, booking.status, status,
      JSON.stringify({ ...next, source, label }));
    const [msgRow] = await query("SELECT * FROM edi_messages WHERE id=$1", [inId]);
    const message = mapEdiMessage(msgRow);
    broadcast(shipment.id, { type: "new_edi_message", message });
    const [row] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [booking.id]);
    const updated = mapCarrierBooking(row);
    broadcast(shipment.id, { type: "booking_status_changed", booking: updated });
    if (status !== booking.status) await recomputeSpacePool(shipment.id);
    // An open escalation follows the carrier (lib/booking-escalations.js): a booked-as-instructed
    // confirmation resolves it, so does the original carrier confirming after all.
    await ctx.bookingEscalations?.onCarrierState(shipment.id, row).catch(e => console.error("Booking escalation hook:", e.message));
    // A split part being put back waits for the carrier (C1, lib/shipment-split.js): the amendment confirmed, the part's booking cancelled.
    await ctx.shipmentSplit?.onCarrierState(shipment.id, row).catch(e => console.error("Put back hook:", e.message));
    // The shipment's recipients are e-mailed when the export office has it on (C2, lib/booking-notices.js). Not awaited: the
    // carrier's message is applied whatever happens to the mail, and the BC01 takes a PDF render.
    if (ctx.bookingNotices) {
      let changes = [];
      try { changes = row.changed_fields ? JSON.parse(row.changed_fields) : []; } catch { changes = []; }
      const event = ctx.bookingNotices.eventOf({ before: booking.status, after: status, next, changed, changes, partial: updated.partial });
      if (event) ctx.bookingNotices.onCarrierAnswer({ shipmentId: shipment.id, bookingId: booking.id, ediMessageId: inId, event,
        feedback: feedbacks.map(f => f.message).join(" ") }).catch(e => console.error("Booking notice:", e.message));
    }
    return { changed: true, booking: updated, message };
  }
  ctx.applyCarrierState = applyCarrierState;

  // The carrier's confirmed booking (the DCSA GET; a poll already has it) and what it changed: no
  // changes when it confirmed as asked, or when the confirmed booking can't be read (nothing is claimed
  // that wasn't seen). → { dcsa, changes }.
  async function confirmationChanges(booking, raw) {
    const be = ctx.bookingEscalations;
    if (!be) return { dcsa: null, changes: [] };
    let dcsa = raw && typeof raw === "object" && Array.isArray(raw.transportPlan) ? raw : null;
    if (!dcsa && booking.carrier_booking_request_reference) {
      const integ = await carrierIntegrationFor(booking.carrier_code, "booking");
      if (integ?.adapter.getBookingStatus) {
        const r = await integ.adapter.getBookingStatus(integ.config, carrierRefOf(booking), { status: await hubStatusFor(booking) });
        if (r.ok) dcsa = r.raw;
        else console.error(`Booking ${booking.id}: reading ${booking.carrier_code}'s confirmation failed:`, r.error);
      }
    }
    return { dcsa, changes: dcsa ? be.confirmationChanges(dcsa, (await be.settings()).changeRules, { requestedEta: booking.requested_eta || "" }) : [] };
  }

  // ─── A carrier's change to a booking it had confirmed (the gap review's L1, TKT-TKU0KA, 2026-11-24) ──────────────────
  // A carrier that rolls the cargo, swaps the vessel or moves the dates sends the booking again as CONFIRMED (a
  // notification, maybe with the whole booking under data.booking; or the poll's GET), so the three states don't change and
  // applyCarrierState used to stop there: the shipment kept the old vessel and nobody was told. The booking as the carrier
  // now holds it is compared with the confirmation kept on carrier_bookings (lib/carrier-confirmation.js confirmationDiff).
  // A difference is recorded like a confirmation with changes, the agreed path (2026-10-21): the carrier's message on the
  // thread and in History, Requested vs Carrier shows the new version (Accept / Ask to amend / Escalate), the Shipments
  // list's Booking column says "Confirmed with changes", an open escalation hears of it; and the export side gets a task.
  // Counted as changes (changed_fields) is what differs from the request under App Settings' change rules — or, once
  // someone accepted an earlier version (the shipment holds that one), what differs from that version under the same rules.
  // → the applyCarrierState result, or null when nothing changed (or the booking can't be read).
  async function carrierChangedConfirmation(shipment, booking, state, { source, raw, simulated, now, next, feedbacks, carrierRaw = null, carrierFormat = "" }) {
    let before = null;
    try { before = booking.carrier_confirmation ? JSON.parse(booking.carrier_confirmation) : null; } catch { before = null; }
    const inData = raw && typeof raw === "object" && raw.data && typeof raw.data === "object" ? raw.data.booking : null;
    let dcsa = raw && typeof raw === "object" && Array.isArray(raw.transportPlan) ? raw
      : inData && typeof inData === "object" && Array.isArray(inData.transportPlan) ? inData : null;
    if (!dcsa) dcsa = (await confirmationChanges(booking, null)).dcsa;
    if (!dcsa || !Array.isArray(dcsa.transportPlan) || !dcsa.transportPlan.length) return null;
    // Confirmed before the confirmation was kept (2026-10-21): keep it now; nothing to compare it with.
    if (!before) {
      await query("UPDATE carrier_bookings SET carrier_confirmation=$1, confirmed_teu=$3 WHERE id=$2", [JSON.stringify(dcsa), booking.id, confirmedTeuOf(dcsa)]);
      return null;
    }
    const diff = confirmationDiff(before, dcsa);
    if (!diff.length) return null;

    const be = ctx.bookingEscalations;
    const rules = be ? (await be.settings()).changeRules : null;
    const vsRequest = be ? be.confirmationChanges(dcsa, rules, { requestedEta: booking.requested_eta || "" }) : [];
    const significant = rules ? diff.filter(d => (d.field === "vessel" && rules.vessel) || (d.field === "ports" && rules.ports)
      || (d.field === "equipment" && rules.equipment)
      || (["dates", "arrival"].includes(d.field) && rules.dates && (d.days === null || d.days === undefined || Math.abs(d.days) > rules.toleranceDays))) : [];
    const counted = vsRequest.length ? vsRequest
      : booking.changes_accepted_at ? significant.map(d => ({ field: d.field, label: d.label, requested: d.before, confirmed: d.after })) : [];

    const carrier = booking.carrier_code || shipment.carrier_code || "The carrier";
    const ref = booking.booking_ref || state.carrierBookingReference || "";
    const inId = `EDI-${uid()}`;
    await query(`
      INSERT INTO edi_messages
        (id, shipment_id, carrier_code, direction, message_type, format, raw_payload, parsed_payload,
         status, correlation_id, is_mock, created_at, processed_at, carrier_payload, carrier_format)
      VALUES ($1,$2,$3,'in',$4,'JSON',$5,$6,'changed_by_carrier',$7,FALSE,$8,$8,$9,$10)
    `, [inId, shipment.id, carrier, source === "poll" ? "booking_status" : "booking_notification", JSON.stringify(raw ?? state),
        JSON.stringify({ ...next, carrierBookingReference: state.carrierBookingReference || ref || null, feedbacks, changes: diff }),
        booking.correlation_id, now, carrierRaw ? JSON.stringify(carrierRaw) : null, carrierFormat || ""]);
    await query(`UPDATE carrier_bookings SET carrier_confirmation=$1, changed_fields=$2,
        changes_accepted_at=CASE WHEN $3 THEN NULL ELSE changes_accepted_at END, changes_accepted_by=CASE WHEN $3 THEN '' ELSE changes_accepted_by END,
        carrier_state=$4, responded_at=$5, carrier_state_at=$5, updated_at=$5, is_mock=$6, confirmed_teu=$8 WHERE id=$7`,
      [JSON.stringify(dcsa), counted.length ? JSON.stringify(counted) : "", counted.length > 0,
       JSON.stringify({ ...next, ...(feedbacks.length ? { feedbacks } : {}) }), now, !!(simulated || booking.is_mock), booking.id, confirmedTeuOf(dcsa)]);
    // A change in what the carrier confirmed (fewer units, or all again) moves the space it uses (L4).
    if (Number(booking.confirmed_teu ?? -1) !== Number(confirmedTeuOf(dcsa) ?? -1)) await recomputeSpacePool(shipment.id);
    // Its cut-offs fill the containers' empty ones (decision E); accepting the carrier's version sets them all.
    if (ctx.haulage) await ctx.haulage.fillCutOffs(shipment.id, dcsa, carrier).catch(e => console.error("Cut-offs:", e.message));
    const text = side => diff.map(d => `${d.label}: ${d[side] || "—"}`).join("; ");
    await logEvent(shipment.id, "CARRIER_BOOKING_CHANGED", "carrier_booking", text("before"), text("after"),
      JSON.stringify({ carrier, bookingRef: ref, changes: diff, counted: counted.length > 0, source, ...(feedbacks.length ? { feedback: feedbacks.map(f => f.message) } : {}) }), carrier);
    await logEntityEvent("carrier_booking", booking.id, "CARRIER_CHANGED", null, booking.status, booking.status, JSON.stringify({ ...next, source, changes: diff }));
    const [msgRow] = await query("SELECT * FROM edi_messages WHERE id=$1", [inId]);
    const message = mapEdiMessage(msgRow);
    broadcast(shipment.id, { type: "new_edi_message", message });
    const [row] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [booking.id]);
    const updated = mapCarrierBooking(row);
    broadcast(shipment.id, { type: "booking_status_changed", booking: updated });
    await ctx.bookingEscalations?.onCarrierState(shipment.id, row).catch(e => console.error("Booking escalation hook:", e.message));
    // C2's seventh answer, opt-in: the shipment's addresses hear of the change when the export office ticked it. Not awaited.
    ctx.bookingNotices?.onCarrierAnswer({ shipmentId: shipment.id, bookingId: booking.id, ediMessageId: inId, event: "changed_after_confirming",
      feedback: feedbacks.map(f => f.message).join(" "), diff }).catch(e => console.error("Booking notice:", e.message));
    if (counted.length) {
      const said = feedbacks.map(f => `“${f.message}”`).join(" ");
      await openCarrierTask(booking.id, TASK.changed, `${booking.id}/${inId}`, { shipmentId: shipment.id,
        title: `${carrier} changed confirmed booking ${ref || shipment.id}`,
        description: `${carrier} changed the booking after confirming it: ${diff.map(d => `${d.label} ${d.before || "—"} → ${d.after || "—"}`).join("; ")}`
          + `${said ? `. It said: ${said}` : ""}.\n\nThe shipment still has the sailing it had. On Carrier Booking → Booking & Review, accept `
          + `${carrier}'s version (the shipment takes it), ask ${carrier} to amend, or escalate.` });
    } else await closeCarrierTask(booking.id, `${carrier} changed the booking again, within the change rules`);
    return { changed: true, booking: updated, message };
  }

  // An outbound message to a carrier (update, amendment, cancellation) on the shipment's thread:
  // raw_payload is the DCSA body exactly as sent, parsed_payload CargoDesk's own summary of the request
  // (what the Requested vs Carrier comparison reads) when there is one.
  // carrier = { payload, format }: what a carrier with its own API actually received (the CarrierBooking API Hub), kept beside
  // the canonical DCSA body (raw_payload).
  async function recordOutbound(shipment, booking, messageType, dcsaBody, summary = null, carrier = null) {
    const id = `EDI-${uid()}`;
    await query(`
      INSERT INTO edi_messages (id, shipment_id, carrier_code, direction, message_type, format, raw_payload, parsed_payload, status, correlation_id, is_mock, created_at,
        carrier_payload, carrier_format)
      VALUES ($1,$2,$3,'out',$4,'JSON',$5,$6,'sent',$7,FALSE,$8,$9,$10)
    `, [id, shipment.id, booking.carrier_code || shipment.carrier_code, messageType, JSON.stringify(dcsaBody), summary ? JSON.stringify(summary) : null,
        booking.correlation_id, new Date().toISOString(), carrier?.payload ? JSON.stringify(carrier.payload) : null, carrier?.format || ""]);
    const [row] = await query("SELECT * FROM edi_messages WHERE id=$1", [id]);
    const message = mapEdiMessage(row);
    broadcast(shipment.id, { type: "new_edi_message", message });
    return message;
  }

  // ─── The CarrierBooking API Hub (2026-11-27, epic TKT-88BNTD; lib/carrier-integrations/extensions.js, cmacgm/) ──────────
  // A connector with its own carrier API (adapter.prepareBooking) gets the canonical DCSA body plus `hubInputFor`: its
  // extension's stored values (the booking's on the shipment; each container's on the container, under the DCSA equipment
  // line the container falls in, counted from 1 in requestedEquipments' order) and the partner code of the customer we book
  // for (the principal, else the shipper; adapter.partnerIdType names the identifier). DCSA carriers get nothing extra.
  async function hubInputFor(shipment, adapter, requestPayload) {
    if (!adapter?.extension) return {};
    const name = adapter.extension;
    const booking = extensions.parseStored(shipment.carrier_extensions)[name] || {};
    const ctrs = await query("SELECT id, container_number, size, type, iso_equipment_code, set_temperature_c, is_shipper_owned, is_non_operating_reefer, reefer_settings, carrier_extensions FROM containers WHERE shipment_id=$1 ORDER BY container_number, id", [shipment.id]);
    const order = (requestPayload.equipment || []).filter(eq => (eq.count || 0) > 0).map(eq => eq.line);
    const lines = new Map();
    for (const c of ctrs) {
      const index = order.indexOf(equipmentLineOf(c).line) + 1;
      if (!index) continue;
      if (!lines.has(index)) lines.set(index, { index, containers: [] });
      lines.get(index).containers.push({ id: c.id, number: c.container_number || "", value: extensions.parseStored(c.carrier_extensions)[name] || {} });
    }
    let behalfOfDefault = "";
    if (adapter.partnerIdType) {
      for (const id of [shipment.principal_id, shipment.shipper_id].filter(Boolean)) {
        const code = (await customerIdentifiers(id)).find(i => String(i.idType || "").trim().toUpperCase() === adapter.partnerIdType.toUpperCase())?.idCode;
        if (String(code || "").trim()) { behalfOfDefault = String(code).trim(); break; }
      }
    }
    return { booking, lines: [...lines.values()].sort((a, b) => a.index - b.index), behalfOfDefault,
      bookingForName: shipment.principal_name || shipment.shipper_name || "", emptyPickupOperatorDefault: await pickupTruckerOf(shipment.id) };
  }
  // An update with nothing new still goes when it answers the carrier: it asked for an update or amendment (PENDING_UPDATE /
  // PENDING_AMENDMENT), or it changed the booking since our last request (changed_by_carrier, confirmed_with_changes).
  async function unchangedSendAllowed(shipment, booking, state) {
    if (["PENDING_UPDATE", "PENDING_AMENDMENT"].includes(state?.bookingStatus)) return true;
    const [lastOut] = await query(`SELECT created_at FROM edi_messages WHERE shipment_id=$1 AND direction='out'
      AND message_type IN ('booking_request','booking_update','booking_amendment') AND correlation_id=$2 ORDER BY created_at DESC LIMIT 1`, [shipment.id, booking.correlation_id]);
    const [changed] = await query(`SELECT 1 AS x FROM edi_messages WHERE shipment_id=$1 AND direction='in' AND status IN ('changed_by_carrier','confirmed_with_changes')
      AND created_at > $2 LIMIT 1`, [shipment.id, lastOut?.created_at || ""]);
    return !!changed;
  }
  ctx.unchangedSendAllowed = unchangedSendAllowed;
  // The booking request that timed out and isn't settled yet (B5, story TKT-CDKTEN): its open failure, "maybe received".
  async function timedOutRequest(shipmentId) {
    const [r] = await query(`SELECT * FROM carrier_call_errors WHERE shipment_id=$1 AND area='booking' AND operation='booking-request'
      AND received='maybe' AND resolved_at IS NULL ORDER BY at DESC LIMIT 1`, [shipmentId]);
    return r || null;
  }
  ctx.timedOutRequest = timedOutRequest;
  const fmtClock = iso => `${new Date(iso).toISOString().slice(11, 16)} UTC`;
  // The Pickup service's trucker (its vendor): the empty's operator a carrier's own API asks for when none is stated (H8, the
  // user's decision 2 of 2026-12-01: filled in from the trucker, still editable; none without a Pickup service).
  async function pickupTruckerOf(shipmentId) {
    const [svc] = await query(`SELECT vendor_name FROM shipment_services WHERE shipment_id=$1 AND side='Export' AND service_type='Pickup'
      AND status<>'Cancelled' ORDER BY created_at LIMIT 1`, [shipmentId]);
    return String(svc?.vendor_name || "").trim();
  }
  // The booking's equipment lines as the request groups them, for the carrier-extension screen (H8, decision 1: one edit per
  // line): each container's line (1-based, as in requestedEquipments; 0 = not in the request), whether the carrier hauls at
  // origin (a door, or a place of receipt: then CMA CGM takes no empty pick-up, EPU_ERR), and the Pickup service's trucker.
  ctx.bookingLinesFor = async shipment => {
    const requestPayload = await bookingRequestPayload(shipment, {});
    const order = (requestPayload.equipment || []).filter(eq => (eq.count || 0) > 0).map(eq => eq.line);
    let originCarrierHaulage = false;
    try {
      const integ = shipment.carrier_code ? await carrierIntegrationFor(shipment.carrier_code, "booking") : null;
      if (integ?.adapter?.buildBookingRequest) {
        const dcsa = integ.adapter.buildBookingRequest(shipment, { ...requestPayload, ...(await dcsaBookingExtras(shipment)) });
        originCarrierHaulage = dcsa.receiptTypeAtOrigin === "SD" || (dcsa.shipmentLocations || []).some(l => l.locationTypeCode === "PRE");
      }
    } catch { /* the lines still show, with the empty pick-up's fields */ }
    return { lineOf: c => order.indexOf(equipmentLineOf(c).line) + 1, originCarrierHaulage, pickupTrucker: await pickupTruckerOf(shipment.id) };
  };
  // What a connector with no notifications needs to read the booking's state (cmacgm getBookingStatus): the state kept, the
  // request reference, what the carrier holds (the latest request or update, DCSA), an amendment not answered yet, whether we
  // asked to cancel, and what the carrier itself received last (its query and body). Cheap for a DCSA carrier, which ignores it.
  async function hubStatusFor(booking) {
    const parse = t => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
    const current = parse(booking.carrier_state) || {};
    const sent = await query(`SELECT message_type, raw_payload, carrier_payload, status, created_at FROM edi_messages WHERE shipment_id=$1 AND direction='out'
      AND message_type IN ('booking_request','booking_update','booking_amendment') AND correlation_id=$2 ORDER BY created_at DESC`, [booking.shipment_id, booking.correlation_id]);
    const live = sent.filter(m => !["withdrawn", "declined"].includes(m.status));
    const pendingAmendment = booking.last_response_status === "amendment_requested" ? live.find(m => m.message_type === "booking_amendment") : null;
    const held = live.find(m => m !== pendingAmendment) || null;
    const request = sent.find(m => m.message_type === "booking_request") || null;
    const lastCarrier = parse(sent[0]?.carrier_payload);
    return {
      current, requestRef: booking.carrier_booking_request_reference || "",
      requested: parse(held?.raw_payload), amendment: pendingAmendment ? parse(pendingAmendment.raw_payload) : null,
      cancelRequested: booking.last_response_status === "cancellation_requested" || current.bookingCancellationStatus === "CANCELLATION_RECEIVED",
      lastSentQuery: lastCarrier?.query || {}, lastSentBody: parse(request?.carrier_payload)?.body || lastCarrier?.body || null,
      sentAt: request?.created_at || null,
    };
  }
  ctx.hubStatusFor = hubStatusFor;

  async function upsertPendingBooking(shipment, correlationId, requestedBy) {
    const now = new Date().toISOString();
    let [existing] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipment.id]);
    // A task raised over the earlier request is done: this one replaces it (L1/L2).
    if (existing) await closeCarrierTask(existing.id, "a new booking request was sent");
    // Any not-yet-Confirmed booking under a since-changed carrier — including one still
    // Pending — gets auto-cancelled and archived (own BKG- id preserved) rather than silently
    // reused here. This used to be the actual still-visible shape of the SHP-Y9E98X bug:
    // clicking Send again just overwrote the same row's carrier in place, discarding what
    // carrier the earlier attempt was really for.
    existing = await supersedeIfCarrierChanged(shipment, existing);
    if (existing) {
      await query(`
        UPDATE carrier_bookings SET status='Pending', last_response_status='', correlation_id=$1,
          carrier_code=$2, requested_at=$3, requested_by=$4, responded_at=NULL,
          cancelled_at=NULL, cancelled_by='', cancel_reason='',
          carrier_booking_request_reference='', carrier_state='', carrier_state_at=NULL, events_synced_at=NULL,
          decided_at=NULL, changed_fields='', requested_eta=$7, carrier_confirmation='', changes_accepted_at=NULL, changes_accepted_by='', drift='', confirmed_teu=NULL,
          channel='', emailed_to='', emailed_cc='',
          updated_at=$5 WHERE id=$6
      `, [correlationId, shipment.carrier_code, now, requestedBy, now, existing.id, String(shipment.eta || "").slice(0, 10)]);
      const [fresh] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [existing.id]);
      return fresh;
    }
    const bookingId = `BKG-${uid()}`;
    await query(`
      INSERT INTO carrier_bookings (id, shipment_id, carrier_code, status, correlation_id, requested_at, requested_by, created_at, updated_at, requested_eta)
      VALUES ($1,$2,$3,'Pending',$4,$5,$6,$7,$8,$9)
    `, [bookingId, shipment.id, shipment.carrier_code, correlationId, now, requestedBy, now, now, String(shipment.eta || "").slice(0, 10)]);
    const [fresh] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [bookingId]);
    return fresh;
  }

  // The port of loading and of discharge the carrier is booked for (B2, TKT-IP745Z, 2026-11-24): the first SEA leg's POL
  // and the last SEA leg's POD — the same sea-leg test as syncShipmentFromLegs and the carrier offices (portsOf); the
  // shipment's own pol/pod only when it has no sea leg yet.
  async function seaPortsOf(shipment) {
    const { pol, pod } = await seaRouteFor(query, shipment); // lib/sea-route.js, shared with the SI, VGM and House B/L
    return { pol, pod };
  }

  // The booking-request payload — the conveyance, equipment, DG, reefer, contract, parties and
  // compliance data every booking request carries, simulated or real. Shared by Send Booking
  // Request and Send Update to Carrier (TKT-KG4E49, 2026-10-09), so an update can never describe
  // the booking differently from the request. `body` = the caller's own overrides.
  async function bookingRequestPayload(shipment, body) {
    // Equipment summary — TKT-0H9TSP: a real carrier can't allocate space against a
    // booking that says nothing about what's being shipped. Grouped by size+type (the
    // same "40HC"/"20GP" convention used everywhere else in this app) rather than listed
    // per-container — a carrier booking request states quantities per equipment type, not
    // individual container numbers (those aren't assigned until the carrier responds).
    // The same columns equipmentLineOf reads in dcsaBookingExtras (SELECT *): the lines must come out the same in both.
    const containerRows = await query(
      `SELECT id, container_number, size, type, iso_equipment_code, gross_weight_kg, volume_cbm, is_dg, dg_class, set_temperature_c,
         is_shipper_owned, tare_weight_kg, is_non_operating_reefer, reefer_settings FROM containers WHERE shipment_id=$1`, [shipment.id]
    );
    // One line per ISO code and, for a reefer, set point (equipmentLineOf: B1, B4); `line` ties the dangerous goods to it. A
    // non-operating reefer, a reefer's other settings and a shipper-owned container are their own lines (F3/F4, 2026-11-25).
    const equipmentByType = {};
    for (const c of containerRows) {
      const { iso, setTemperatureC, line, nor, soc, reeferSettings } = equipmentLineOf(c);
      const entry = equipmentByType[line] || (equipmentByType[line] = { type: iso, line, ...(setTemperatureC !== null ? { setTemperatureC } : {}),
        ...(nor ? { nonOperatingReefer: true } : {}), ...(reeferSettings ? { reeferSettings } : {}),
        ...(soc ? { shipperOwned: { containerNumber: c.container_number || "", tareWeightKg: c.tare_weight_kg ?? null } } : {}),
        count: 0, totalWeightKg: 0, totalVolumeCbm: 0 });
      entry.count += 1;
      entry.totalWeightKg += c.gross_weight_kg || 0;
      entry.totalVolumeCbm += c.volume_cbm || 0;
    }

    // DG declaration — TKT-O57N94: IFTMBF's DGS segment carries hazmat declarations at
    // booking time, not after the carrier has already allocated space. Same size+type
    // grouping as equipment above, plus the IMDG class. Also reaches into container_packages'
    // own is_dg/dg_class (v0.47.0) — a container can be clean at its own level but carry a
    // single DG-flagged pallet/carton inside it; declaring only container-level flags meant
    // that cargo sailed with zero DG declaration to the carrier. A container counts as DG if
    // either its own row OR any of its pack items (any depth) is flagged.
    const dgPackRows = await query(`
      SELECT cp.container_id, cp.dg_class FROM container_packages cp
      JOIN containers c ON c.id = cp.container_id
      WHERE c.shipment_id=$1 AND cp.is_dg=TRUE
    `, [shipment.id]);
    const packDgClassesByContainer = {};
    for (const p of dgPackRows) {
      (packDgClassesByContainer[p.container_id] ||= new Set()).add(p.dg_class || '');
    }
    const dgByType = {};
    for (const c of containerRows) {
      const packClasses = packDgClassesByContainer[c.id] || new Set();
      if (!c.is_dg && packClasses.size === 0) continue;
      const classes = new Set(packClasses);
      if (c.dg_class) classes.add(c.dg_class);
      classes.delete('');
      const key = equipmentLineOf(c).iso;
      const entry = dgByType[key] || (dgByType[key] = { type: key, dgClass: [...classes].join('/'), count: 0 });
      entry.count += 1;
    }

    // Reefer set-point declaration — a carrier can't hold a reefer booking without knowing the required temperature, and
    // different reefer containers on the same shipment can carry different cargo (and so different set points). A reefer
    // is told by its ISO code (type group R), not by CargoDesk's type 'RF' (B1: a 40RH, 45R1, used to go without one);
    // the set point itself goes on its own equipment line above.
    const reeferByKey = {};
    for (const c of containerRows) {
      const { iso, setTemperatureC, line } = equipmentLineOf(c);
      if (setTemperatureC === null) continue;
      const entry = reeferByKey[line] || (reeferByKey[line] = { type: iso, setTemperatureC, count: 0 });
      entry.count += 1;
    }
    // The ports the vessel loads and discharges at (B2, TKT-IP745Z): the first and last SEA leg's, not the shipment's
    // pol/pod, which are the route's first and last leg (a pick-up town before a Pick-up leg).
    const { pol, pod } = await seaPortsOf(shipment);

    // Same lookup importContractRates already uses to find the rate set that priced this
    // shipment (server.js) — reused rather than reinvented. null for SPOT/manual-contract
    // shipments, which never get a snapshot (they were never Central-contract-priced).
    const [rateSnapshot] = await query(
      "SELECT id FROM shipment_rate_snapshots WHERE shipment_id=$1 ORDER BY generated_at DESC LIMIT 1", [shipment.id]
    );

    // Real contract number + reference as two distinct fields (direct request, 2026-09-25):
    // some carriers (this app's own comment: "only searches by the contract number") match a
    // booking request against nothing but the bare contract number; a carrier equipped to use
    // both (Hapag was named as the example) wants the number AND its own separate reference.
    // shipment.contract_ref is NOT that reference — it's set to the contract's contractNumber at
    // assignment time (ShipmentSchedulesPage.jsx), so re-sending it here would just duplicate the
    // number under a different key. The contract's real, independent reference (confirmed live:
    // e.g. contract "EC-HLCU-NLAMS-USNYC" carries its own ref "REF00404", never surfaced past the
    // Contracts MDM record before this) only exists on the contracts row itself.
    let contractNumber = null, contractRefForCarrier = shipment.contract_ref || null;
    if (shipment.contract_type === "Central" && shipment.contract_id) {
      const [linkedContract] = await query("SELECT contract_number, contract_ref FROM contracts WHERE id=$1", [shipment.contract_id]);
      if (linkedContract) {
        contractNumber = linkedContract.contract_number || null;
        contractRefForCarrier = linkedContract.contract_ref || null;
      }
    }

    // NVOCC support (Epic TKT-Q52B38) — when this shipment is being handled through an NVOCC,
    // THAT party (not the underlying cargo owner) is the real shipper of record on the vessel
    // operator's own booking/Master B/L; shipment.shipper_name is the House B/L shipper, a
    // different, legally distinct party. Falls back to today's exact behavior when no NVOCC
    // party is assigned — byte-identical payload for every shipment booked direct with a carrier.
    const [nvoccParty] = await query(
      "SELECT customer_name FROM shipment_parties WHERE shipment_id=$1 AND role='NVOCC'", [shipment.id]
    );

    // ITN (Internal Transaction Number, TKT-6A7J45 story 1) — an Accepted AES/EEI filing's
    // confirmation_number IS the ITN. A carrier is legally required to have a valid one on
    // the export manifest before loading cargo, so it belongs in the booking-request payload
    // exactly like every other conveyance/compliance field above — previously generated and
    // then never referenced anywhere else in the app. null when no filing exists yet or it
    // hasn't been Accepted, same "nothing to show" convention as rateSnapshotId above.
    const [aesFiling] = await query(
      "SELECT confirmation_number FROM customs_filings WHERE shipment_id=$1 AND filing_type='AES_EEI' AND status='Accepted'", [shipment.id]
    );

    // SPOT rates (2026-10-21): a SPOT shipment priced on a carrier's spot offer books with the offer's
    // reference — DCSA's contractQuotationReference, the counterpart of a contract's serviceContractReference.
    const quotationReference = await ctx.spotOffers.quotationReferenceFor(shipment);

    const requestPayload = {
      pol, pod,
      carrierCode: shipment.carrier_code,
      etd: shipment.etd || null,
      vessel: shipment.vessel || null, voyage: shipment.voyage || null,
      vesselImo: shipment.vessel_imo || null,
      contractType: shipment.contract_type || null,
      contractNumber, contractRef: contractRefForCarrier,
      ...(quotationReference ? { quotationReference } : {}),
      rateSnapshotId: rateSnapshot?.id || null,
      cargoReadyDate: shipment.cargo_ready_date || null,
      placeOfReceipt: shipment.place_of_receipt || null,
      placeOfDelivery: shipment.place_of_delivery || null,
      shipperName: nvoccParty?.customer_name || shipment.shipper_name || null,
      consigneeName: shipment.consignee_name || null,
      notifyName: shipment.notify_name || null,
      commodityCode: shipment.commodity_code || null,
      containerCount: containerRows.length,
      equipment: Object.values(equipmentByType),
      dgCargo: Object.values(dgByType),
      reeferCargo: Object.values(reeferByKey),
      exportFilingItn: aesFiling?.confirmation_number || null,
      ...(body || {}),
    };
    return requestPayload;
  }

  // What a DCSA booking needs beyond the shared payload (required by the spec, or carried when
  // CargoDesk has it): service/movement/freight terms, the booking agent (the legal entity behind
  // the shipment's export office), the commodity description and HS codes, the loop as service code.
  async function dcsaBookingExtras(shipment) {
    // The booking agent: the legal entity behind the export office. Its contact is the entity's e-mail or phone, else the
    // export office's own mail address (TKT-JV1SF2 point 4, 2026-11-23: the carrier needs someone to reach).
    const [agent] = shipment.emo_office_id ? await query(
      `SELECT o.name AS office_name, b.name AS branch_name, b.email AS branch_email, b.phone AS branch_phone, m.from_address AS office_email
       FROM offices o LEFT JOIN branches b ON b.id = o.branch_id
       LEFT JOIN office_mail_settings m ON m.office_id = o.id AND m.is_active = TRUE WHERE o.id=$1`,
      [shipment.emo_office_id]) : [];
    const [commodity] = shipment.commodity_code ? await query("SELECT description FROM commodities WHERE code=$1", [shipment.commodity_code]) : [];
    const ctrs = await query("SELECT * FROM containers WHERE shipment_id=$1 ORDER BY container_number, id", [shipment.id]);
    // What the carrier is told the goods are (TKT-JV1SF2 point 2, 2026-11-23): FAK (Freight All Kinds) is how the contract
    // rates the shipment and stays its commodity, but it doesn't describe the goods; then the containers' own cargo
    // descriptions go, as typed (each once). Any other commodity goes by its description, as before.
    const cargoDescriptions = [...new Set(ctrs.map(c => String(c.cargo_description || "").trim()).filter(Boolean))];
    const isFak = String(shipment.commodity_code || "").split(",").map(s => s.trim()).filter(Boolean).every(c => c === ctx.FAK_COMMODITY)
      && !!shipment.commodity_code;
    const commodityDescription = (isFak && cargoDescriptions.length ? cargoDescriptions.join("; ")
      : commodity?.description || cargoDescriptions[0] || "").slice(0, 550);
    // Each equipment line says what ITS containers carry (send audit, 2026-11-24): the HS codes of those containers, and on a
    // FAK shipment their own cargo descriptions. Every line used to carry every container's codes and descriptions, so a dry
    // box of canned fish and a reefer of frozen fish both read as both. keyed by equipmentLineOf(c).line.
    // F5 (2026-11-25): each line also says its volume (the containers' cbm), and from the containers' packages their Schedule B
    // numbers (a national commodity code) and whether an export licence is needed (the AES licence type: License Required →
    // needed, with its number; NLR or a License Exception → not needed). Only what's stated goes.
    const packs = ctrs.length ? await query(`SELECT container_id, schedule_b_number, license_type, license_value FROM container_packages
      WHERE container_id = ANY($1)`, [ctrs.map(c => c.id)]) : [];
    const packsOf = id => packs.filter(p => p.container_id === id);
    const commodityByLine = {};
    for (const c of ctrs) {
      const e = commodityByLine[equipmentLineOf(c).line] ||= { descriptions: new Set(), hsCodes: new Set(), volume: 0, scheduleB: new Set(), licences: [] };
      const d = String(c.cargo_description || "").trim(), hs = String(c.hs_code || "").replace(/\D/g, "");
      if (d) e.descriptions.add(d);
      if (hs.length >= 6) e.hsCodes.add(hs.slice(0, 12));
      if (Number(c.volume_cbm) > 0) e.volume += Number(c.volume_cbm);
      for (const p of packsOf(c.id)) {
        const sb = String(p.schedule_b_number || "").replace(/\D/g, "");
        if (sb.length >= 6) e.scheduleB.add(sb.slice(0, 16));
        if (p.license_type) e.licences.push({ type: p.license_type, value: String(p.license_value || "").trim() });
      }
    }
    const licenceWarnings = [];
    for (const [line, e] of Object.entries(commodityByLine)) {
      const required = e.licences.filter(l => l.type === "License Required");
      const refs = [...new Set(required.map(l => l.value).filter(Boolean))];
      if (refs.length > 1) licenceWarnings.push(`${line}: export licences ${refs.join(", ")} on one equipment line; the booking can carry one, ${refs[0]} goes`);
      const exportLicence = required.length ? { isRequired: true, ...(refs[0] ? { reference: refs[0].slice(0, 35) } : {}) }
        : e.licences.length ? { isRequired: false } : null;
      commodityByLine[line] = { description: (isFak && e.descriptions.size ? [...e.descriptions].join("; ") : commodityDescription).slice(0, 550),
        hsCodes: [...e.hsCodes], ...(e.volume > 0 ? { volumeCbm: Math.round(e.volume * 1000) / 1000 } : {}),
        ...(e.scheduleB.size ? { scheduleB: [...e.scheduleB] } : {}), ...(exportLicence ? { exportLicence } : {}) };
    }
    // Dangerous goods (2026-10-29: the booking audit found the request carried none): each DG container —
    // flagged itself, or holding a DG package — with its UN number, proper shipping name, class, weight and
    // packages, on its equipment line (the ISO code), and the company's DG emergency contact. What's missing
    // is said before anything is sent (dgMissing): a carrier can't accept DG cargo it isn't told about.
    const dgPacks = new Set((await query(`SELECT DISTINCT cp.container_id FROM container_packages cp JOIN containers c ON c.id = cp.container_id
      WHERE c.shipment_id=$1 AND cp.is_dg=TRUE`, [shipment.id])).map(r => r.container_id));
    const dgMissing = [];
    const dangerousGoods = [];
    const dgWarnings = [];
    const nameOf = c => `container ${c.container_number || `${c.size}' ${c.type}`}`;
    for (const c of ctrs.filter(x => x.is_dg || dgPacks.has(x.id))) {
      const un = String(c.dg_un_number || "").trim().replace(/^UN\s*/i, ""), psn = String(c.dg_proper_shipping_name || "").trim();
      // The nine yes/no facts DCSA requires (B3, TKT-L1QKHY): stated on the container, never sent as a guessed "no".
      const facts = c.is_dg ? dgFacts.missingFacts(c.dg_details) : [];
      const gaps = [!/^\d{4}$/.test(un) && "UN number", !psn && "proper shipping name", !c.dg_class && "IMO class",
        !(Number(c.gross_weight_kg) > 0) && "gross weight", facts.length && `a yes or no for ${facts.join(", ")}`].filter(Boolean);
      if (gaps.length) { dgMissing.push(`${nameOf(c)} (dangerous goods${c.is_dg ? "" : " in its packages: mark it Dangerous Goods"}): ${gaps.join(", ")}`); continue; }
      const soft = dgFacts.warnings(c.dg_details, { imoClass: c.dg_class, properShippingName: psn });
      if (soft.length) dgWarnings.push(`${nameOf(c)} (UN ${un}) has no ${soft.join(", ")}`);
      const { iso, line } = equipmentLineOf(c);
      dangerousGoods.push({ type: iso, line, UNNumber: un, properShippingName: psn, imoClass: String(c.dg_class).trim(),
        grossWeightKg: Number(c.gross_weight_kg), packages: Number(c.number_of_packages) || 0, packageCode: c.package_code || "",
        packageDescription: c.package_description || "", hsCode: String(c.hs_code || "").replace(/\D/g, ""), dcsa: dgFacts.dcsaFields(c.dg_details) });
    }
    // A reefer with no set temperature goes without one (absent, not made up): the carrier will ask, unless it goes as a dry
    // box (non-operating, F3, 2026-11-25), which needs none.
    const reeferWarnings = ctrs.filter(c => isReeferIso(equipmentLineOf(c).iso) && !equipmentLineOf(c).nor && equipmentLineOf(c).setTemperatureC === null)
      .map(c => `${nameOf(c)} is a reefer (${equipmentLineOf(c).iso}) with no set temperature (or mark it non-operating, to go as a dry box)`);
    // What DCSA requires of the equipment and isn't there (F3/F4, 2026-11-25), said before anything is sent, like the DG gaps:
    // a shipper-owned container's tare weight (TareWeight: "In case of Shipper Owned Containers (SOC) this is a required
    // property"), and an operating reefer's set point when it has other settings (ActiveReeferSettings requires
    // temperatureSetpoint; the settings would otherwise be lost).
    const equipmentMissing = [];
    for (const c of ctrs) {
      const l = equipmentLineOf(c);
      if (l.soc && !(Number(c.tare_weight_kg) > 0)) equipmentMissing.push(`${nameOf(c)} is shipper-owned: add its tare weight (Cargo → the container)`);
      if (isReeferIso(l.iso) && !l.nor && reeferSettingsRules.needsSetPoint(c.reefer_settings, c.set_temperature_c))
        equipmentMissing.push(`${nameOf(c)} has reefer settings but no set temperature: add it (DCSA sends a reefer's settings only with its set point)`);
    }
    // The emergency contact is the shipment's shipper's own (2026-10-29, the user's call): the shipper knows the
    // goods. No fallback — not the forwarder's, not a hotline.
    // Asked for whenever the shipment carries dangerous goods, even while every DG container still has gaps of its own, so
    // one refusal names everything to add.
    const anyDg = ctrs.some(x => x.is_dg || dgPacks.has(x.id));
    const shipperRow = anyDg && shipment.shipper_id ? await getCustomerRow(shipment.shipper_id).catch(() => null) : null;
    const dgEmergencyContact = shipperRow?.dgEmergencyContact || null;
    if (anyDg && !dgEmergencyContact) dgMissing.push(shipperRow
      ? `the shipper's dangerous goods emergency contact: add a name and a 24-hour phone to ${shipperRow.companyName}'s customer profile`
      : "a shipper with a dangerous goods emergency contact on its customer profile");
    const loop = await shipmentLoopCode(shipment.id).catch(() => "");
    // The carrier's haulage at a door (2026-11-20, the user's rule; lib/booking-doors.js, ARCHITECTURE.md §8.55): only the
    // route's Carrier's Haulage leg from a Door or GPS point (pick-up: DR-CY, DR-PT) or to one (delivery: CY-DR, PT-DR) makes
    // the booking Store Door, and the shipper's or the consignee's customer profile says where the carrier goes and whom it
    // calls, its name and details on the party. A door the carrier can't find, or no one to call, is said before anything is
    // sent (doorMissing), like the DG gaps. A GPS leg is found by its own coordinates.
    const legs = await query("SELECT * FROM shipment_legs WHERE shipment_id=$1 ORDER BY leg_order, created_at", [shipment.id]);
    const { pickUp, delivery } = doorLegs(legs);
    const doorMissing = [];
    const doorWarnings = [];
    const [nvocc] = pickUp ? await query("SELECT 1 FROM shipment_parties WHERE shipment_id=$1 AND role='NVOCC'", [shipment.id]) : [];
    const doorOf = async (leg, side) => {
      if (!leg) return null;
      const origin = side === "origin";
      const end = origin ? "pol" : "pod";
      // Who is at the door (the user's P2 option A, 2026-11-25): the leg's "Pick up at" / "Deliver at" customer when one is
      // named (a supplier's warehouse, a 3PL), else the shipper / the consignee as before.
      const named = String(leg[`${end}_customer_id`] || "").trim();
      const partyId = origin ? shipment.shipper_id : shipment.consignee_id;
      const id = named || partyId;
      const atParty = !named || named === partyId;
      const pickUpAt = origin ? "Pick up at" : "Deliver at";
      const what = !atParty ? `the carrier's ${origin ? "pick-up at" : "delivery to"} ${leg[`${end}_customer_name`] || "the door"}`
        : origin ? "the carrier's pick-up at the shipper's door" : "the carrier's delivery to the consignee's door";
      const profile = id ? await getCustomerRow(id).catch(() => null) : null;
      if (!profile) {
        doorMissing.push(!atParty
          ? `${what}: that customer profile no longer exists; choose another in "${pickUpAt}" on the leg (Contracts & Schedules)`
          : `${what}: choose the ${origin ? "shipper" : "consignee"} from Master Data → Customers (${(origin ? shipment.shipper_name : shipment.consignee_name) || "none is set"}), or name the door in "${pickUpAt}" on the leg (Contracts & Schedules), so the carrier gets its address`);
        return null;
      }
      const point = doorPoint(leg, side);
      // The leg's place against the address sent (P2): another country is refused, since the carrier would be sent two
      // places at once (name the right door in "Pick up at" / "Deliver at"); another town is only said, since a UN/LOCODE
      // often names the nearest town.
      const registry = point.code ? (await query("SELECT name FROM port_locations WHERE unlocode=$1", [point.code]))[0] || null : null;
      const check = doorPlaceCheck(profile, point, registry, side);
      if (check?.kind === "country") {
        doorMissing.push(`${what}: ${check.text}. Name the door's customer in "${pickUpAt}" on the leg, or correct the leg's place (Contracts & Schedules)`);
        return null;
      }
      if (check) doorWarnings.push(`${what}: ${check.text}`);
      const gaps = point.gps ? (point.latitude != null && point.longitude != null ? [] : ["GPS coordinates on the leg"]) : addressGaps(profile);
      if (gaps.length) doorMissing.push(point.gps ? `${what}: add the GPS coordinates to the leg (Contracts & Schedules)`
        : `${what}: add the ${gaps.join(", ")} to ${profile.companyName}'s address (Master Data → Customers)`);
      const contact = doorContact(profile, await customerContacts(profile.id));
      // At the shipper's or the consignee's own door its contact goes on the party, so one is required. At a door of someone
      // else's, DCSA Booking 2.0 has no contact on a place: the carrier gets that company's name and address on the place of
      // receipt / delivery and the positioning, and calls the shipper / consignee party (its own profile's contact).
      if (!contact && atParty) doorMissing.push(`${what}: add a contact with a phone or e-mail to ${profile.companyName}'s customer profile`);
      if (gaps.length || (!contact && atParty)) return null;
      const door = { location: doorLocation(profile, point), contact, partyAddress: dcsaAddress(profile),
        detailsOnParty: atParty && (origin ? !nvocc : true),
        customerId: profile.id, customerName: profile.companyName, atParty };
      if (origin) {
        // When the containers are to be at the door: the Loading service's planned time per container, the earliest per
        // equipment line, in the door's own time zone. No Loading plan with a time: no date is sent (none is made up).
        const plan = await query(`SELECT l.container_id, l.planned_date FROM shipment_loading_plan_lines l JOIN shipment_services s ON s.id = l.service_id
          WHERE s.shipment_id=$1 AND s.side='Export' AND s.service_type='Loading' AND s.status<>'Cancelled'`, [shipment.id]);
        const tz = timezoneFor(point.gps ? { countryCode: profile.countryIso2, latitude: point.latitude, longitude: point.longitude }
          : { unlocode: point.code, countryCode: profile.countryIso2, latitude: profile.latitude, longitude: profile.longitude });
        door.positioningByType = positioningTimes(plan, ctrs, tz);
      }
      return door;
    };
    const originDoor = await doorOf(pickUp, "origin");
    const destinationDoor = await doorOf(delivery, "destination");
    // The carrier's pick-up or delivery at an inland terminal, container yard or CFS (P1, 2026-11-24): its place goes as the
    // place of receipt (PRE) or of delivery (PDE), receipt and delivery staying CY. It used to send nothing: port to port.
    const places = carrierPlaceLegs(legs);
    const registryName = async code => (await query("SELECT name FROM port_locations WHERE unlocode=$1", [String(code || "").toUpperCase()]))[0]?.name || "";
    const originPlace = !pickUp && places.pickUp ? placeLocation(places.pickUp, "origin", await registryName(places.pickUp.pol)) : null;
    const destinationPlace = !delivery && places.delivery ? placeLocation(places.delivery, "destination", await registryName(places.delivery.pod)) : null;
    // The payment terms (CPI, the office split, §8.52): freight, origin and destination charges. Saved, or as shown before
    // they are (D1: the freight from Freight Terms, the rest from the Incoterm), which is exactly what the send then saves
    // (audit B, 2026-11-24: the request is built and checked before anything is saved).
    let paymentTerms = null, freightTerm = freightTermOf(shipment.freight_terms) || "";
    let terms = null;
    if (ctx.officeSplit) {
      const split = await ctx.officeSplit.loadShipment(shipment.id);
      terms = split && ctx.officeSplit.rules.termsOf(split.shipment);
      if (terms?.categories?.freight?.term) freightTerm = terms.categories.freight.term;
    }
    // The carrier's offices (§8.53): the booking office at its own location, our customer number at the carrier for the
    // legal entity behind the export office, and where the freight is payable: the carrier's billing (creditor) office
    // of the side that pays it (the user, 2026-11-16), else the port of loading or discharge.
    const carrier = ctx.carrierOffices ? await ctx.carrierOffices.forBooking(shipment, { freightTerm })
      : { bookingOffice: null, identifyingCodes: [], payableAt: "" };
    if (terms) paymentTerms = ctx.officeSplit.rules.dcsaPaymentTerms(terms, { freightPayableAt: carrier.payableAt || "" });

    // The shipper's and the consignee's own details on every booking (TKT-JV1SF2 point 1, 2026-11-23): the customer profile's
    // address, a contact (the door rule: Operations first, then the primary contact, then the company's phone or e-mail), its
    // identifiers (LEI, DUNS, …) and tax numbers (VAT, EORI, …). The booking's shipper is the NVOCC when one handles the
    // shipment (its own profile, not the cargo owner's). Only what the profile holds goes; a profile with no address sends
    // none (no refusal: DCSA asks only for the name, and a carrier's door still refuses through doorMissing above).
    const [nvoccRow] = await query("SELECT customer_id FROM shipment_parties WHERE shipment_id=$1 AND role='NVOCC'", [shipment.id]);
    const partyOf = async customerId => {
      const profile = customerId ? await getCustomerRow(customerId).catch(() => null) : null;
      if (!profile) return null;
      const where = dcsaAddress(profile);
      const contact = doorContact(profile, await customerContacts(profile.id));
      const { identifyingCodes, taxLegalReferences } = dcsaPartyCodes(await customerIdentifiers(profile.id), profile.countryIso2);
      return { ...(where || {}), ...(contact ? { contact } : {}), identifyingCodes, taxLegalReferences };
    };
    const shipperDetails = await partyOf(nvoccRow?.customer_id || shipment.shipper_id);
    const consigneeDetails = await partyOf(shipment.consignee_id);

    // The booking's other parties (F1, 2026-11-25), by DCSA party function: N1 the shipment's notify party, N2 its Also Notify
    // Party, NAC the named account of the Central contract the booking names (DCSA "Named Account Customer": the customer
    // whose cargo may move on our contract). The service contract owner is NOT the named account: DCSA defines it as the
    // party that signed the contract with the carrier, which waits for the user's call (mockup).
    const otherParties = [];
    const addOther = async (partyFunction, customerId, name) => {
      const n = String(name || "").trim();
      if (!n) return;
      otherParties.push({ partyFunction, name: n, details: await partyOf(customerId) });
    };
    await addOther("N1", shipment.notify_id, shipment.notify_name);
    const [alsoNotify] = await query("SELECT customer_id, customer_name FROM shipment_parties WHERE shipment_id=$1 AND role='Also Notify Party'", [shipment.id]);
    if (alsoNotify) await addOther("N2", alsoNotify.customer_id, alsoNotify.customer_name);
    let contractRow = null;
    if (shipment.contract_type === "Central" && shipment.contract_id) {
      [contractRow] = await query("SELECT named_account_id, named_account, signed_by_branch_id, signed_by_name FROM contracts WHERE id=$1", [shipment.contract_id]);
      if (contractRow?.named_account) await addOther("NAC", contractRow.named_account_id, contractRow.named_account);
    }
    // The service contract owner (F1, question 15 approved B, 2026-11-25): "the party signing the service contract with the
    // carrier". A Central contract: the legal entity on its "Signed by", else the booking agent's (the legal entity behind the
    // export office). A Customer Own contract: the customer, the principal. Only when the booking names a contract number
    // (a SPOT quotation, or a Pending contract, has none); no legal entity known → none (never an office's name).
    let serviceContractOwner = null;
    if (shipment.contract_type === "Central") {
      const name = contractRow?.signed_by_name || agent?.branch_name || "";
      if (name) serviceContractOwner = { name };
    } else if (shipment.contract_type === "Customer Own" && shipment.principal_name) {
      serviceContractOwner = { name: shipment.principal_name, details: await partyOf(shipment.principal_id) };
    }
    // The booking request options' party fields (F1, question 13): the shipper's and the consignee's purchase orders. And who
    // receives the original B/L (issueTo): us, the booking agent's legal entity, when the booking asks for a bill of lading. The
    // booking names the party only: its eBL platform can't go here (sendToPlatform applies only when isElectronic=true, which
    // Booking 2.0.4 has no field for); the Shipping Instructions carry it.
    const optionParties = requestOptions.partyFields(shipment.booking_request_options);
    const askedBol = requestOptions.dcsaFields(shipment.booking_request_options).transportDocumentTypeCode === "BOL";
    const issueTo = askedBol && agent?.branch_name ? { name: agent.branch_name } : null;

    // The empty pick-up the trucker plans (F3, question 14 approved: derived, never typed twice): the Pickup service's
    // empty-pick-up stop, its depot and planned time, per equipment line: DCSA originEmptyContainerPickup ("applicable to all
    // receipt types"). Only when every container of the line has the same depot; the time is the earliest planned one, in the
    // depot's own time zone. A depot with an SMDG or BIC code goes as a facility, else by its name and UN/LOCODE.
    const emptyPickupByLine = {};
    const [pickupService] = await query(`SELECT id FROM shipment_services WHERE shipment_id=$1 AND side='Export' AND service_type='Pickup'
      AND status<>'Cancelled' ORDER BY created_at LIMIT 1`, [shipment.id]);
    const plan = pickupService && ctx.haulage ? await ctx.haulage.planFor(shipment.id, pickupService.id).catch(() => null) : null;
    if (plan) {
      const byLine = {};
      for (const c of ctrs) {
        const pc = plan.containers.find(x => x.id === c.id);
        const stop = (pc?.stops || plan.stops || []).find(s => s.purpose === "EMPTY_PICKUP");
        const place = stop?.place;
        const code = String(place?.code || "").trim().toUpperCase(), list = String(place?.codeList || (place?.source === "smdg" ? "SMDG" : "")).toUpperCase();
        const unlocode = String(stop?.unlocode || place?.unlocode || "").toUpperCase();
        const location = place?.kind === "facility" && (unlocode || code)
          ? { ...(place.name ? { locationName: String(place.name).slice(0, 100) } : {}),
              ...(code && code.length <= 6 && ["SMDG", "BIC"].includes(list) ? { facility: { facilityCode: code, facilityCodeListProvider: list } } : {}),
              ...(/^[A-Z]{2}[A-Z2-9]{3}$/.test(unlocode) ? { UNLocationCode: unlocode } : {}) }
          : null;
        const at = stop && pc?.times?.[stop.id]?.plannedIn ? localDateTime(pc.times[stop.id].plannedIn, stop.timezone) : null;
        (byLine[equipmentLineOf(c).line] ||= []).push({ location: location && (location.facility || location.UNLocationCode) ? location : null, at });
      }
      for (const [line, list] of Object.entries(byLine)) {
        const keys = new Set(list.map(x => JSON.stringify(x.location)));
        if (keys.size !== 1 || !list[0].location) continue;
        const times = list.map(x => x.at).filter(Boolean).sort();
        emptyPickupByLine[line] = { depotReleaseLocation: list[0].location, ...(times.length ? { dateTime: times[0] } : {}) };
      }
    }

    // F2 (2026-11-25): how the carrier's own pre- and on-carriage moves (the carrier's haulage legs' "Movement by") and when the
    // goods are handed to it at an inland place of receipt (its Pick-up leg's date). Merchant's haulage is ours: nothing goes.
    const CARRIAGE_MODE = { Truck: "TRUCK", Rail: "RAIL", Barge: "BARGE" };
    const chPickUp = legs.find(l => l.leg_type === "Pick-up" && l.movement_type === "Carrier's Haulage") || null;
    const chDelivery = legs.find(l => l.leg_type === "Delivery" && l.movement_type === "Carrier's Haulage") || null;
    const preCarriageMode = CARRIAGE_MODE[chPickUp?.movement_by] || "";
    const onCarriageMode = CARRIAGE_MODE[chDelivery?.movement_by] || "";
    const departureFromReceipt = (originDoor || originPlace) && /^\d{4}-\d{2}-\d{2}/.test(String(chPickUp?.etd || "")) ? String(chPickUp.etd).slice(0, 10) : "";
    // The carrier's routing for the sailing picked from its Commercial Schedules (routingReference, kept on the saved sailing):
    // the latest saved sailing of this carrier that has one.
    const [routed] = await query(`SELECT routing_reference FROM shipment_schedules WHERE shipment_id=$1 AND COALESCE(routing_reference,'')<>''
      AND (COALESCE(carrier,'')='' OR carrier=$2) ORDER BY saved_at DESC LIMIT 1`, [shipment.id, shipment.carrier_code || ""]);
    const routingReference = routed?.routing_reference || "";

    // What the carrier may hold against the request, said when it's sent but never refused (TKT-JV1SF2 point 4): no
    // customer number of ours for the export office's legal entity at this carrier, no contact at the booking agent.
    const agentName = agent?.branch_name || agent?.office_name || "";
    const agentContact = { name: agent?.office_name || agent?.branch_name, email: agent?.branch_email || agent?.office_email || "", phone: agent?.branch_phone || "" };
    const bookingWarnings = [];
    if (agentName && !(carrier.identifyingCodes || []).length)
      bookingWarnings.push(`no customer number of ${agentName} at ${shipment.carrier_code} (Master Data → Carriers → ${shipment.carrier_code} → Our account numbers), so the carrier may not know who is booking`);
    if (agentName && !agentContact.email && !agentContact.phone)
      bookingWarnings.push(`no e-mail or phone for ${agentName} (its legal entity, or the export office's mail settings), so the carrier has no one to contact at the booking agent`);
    // What an IMDG declaration or a reefer booking normally carries and this one doesn't (2026-11-24, TKT-L1QKHY / TKT-E3DBCA).
    bookingWarnings.push(...dgWarnings, ...reeferWarnings, ...doorWarnings, ...licenceWarnings);
    if (routingReference && requestOptions.optionsOf(shipment.booking_request_options).arrivalFrom)
      bookingWarnings.push(`the arrival window (Carrier Booking → Details) isn't sent: the sailing was picked from ${shipment.carrier_code}'s schedules with a routing reference, and DCSA doesn't allow both`);
    // A door of someone else's ("Pick up at" / "Deliver at"): DCSA has no contact on a place, so the carrier's only person to
    // call is the shipper's or the consignee's own contact on the party.
    if (originDoor && !originDoor.atParty && !shipperDetails?.contact)
      bookingWarnings.push(`the carrier's pick-up at ${originDoor.customerName}: DCSA sends no contact for a place, and the shipper's customer profile has none, so the carrier has no one to call about the pick-up`);
    if (destinationDoor && !destinationDoor.atParty && !consigneeDetails?.contact)
      bookingWarnings.push(`the carrier's delivery to ${destinationDoor.customerName}: DCSA sends no contact for a place, and the consignee's customer profile has none, so the carrier has no one to call about the delivery`);
    return {
      paymentTerms,
      movementType: shipment.movement_type || "FCL",
      freightTerms: shipment.freight_terms || "", incoterm: shipment.incoterm || "",
      declaredValue: shipment.declared_value, declaredValueCurrency: shipment.declared_value_currency || "USD",
      bookingAgent: agentName ? { name: agentName, contact: agentContact, identifyingCodes: carrier.identifyingCodes } : null,
      carrierBookingOffice: carrier.bookingOffice,
      invoicePayableAt: carrier.payableAt || "",
      commodityDescription, commodityByLine,
      hsCodes: [...new Set(ctrs.map(c => c.hs_code).filter(Boolean))],
      ...(loop ? { service: loop } : {}),
      dangerousGoods, dgEmergencyContact, dgMissing,
      originDoor, destinationDoor, doorMissing, originPlace, destinationPlace,
      shipperDetails, consigneeDetails, bookingWarnings, otherParties, equipmentMissing,
      ...(serviceContractOwner ? { serviceContractOwner } : {}), ...(issueTo ? { issueTo } : {}), emptyPickupByLine,
      shipperPurchaseOrders: optionParties.shipperPurchaseOrders, consigneePurchaseOrders: optionParties.consigneePurchaseOrders,
      ...(preCarriageMode ? { preCarriageMode } : {}), ...(onCarriageMode ? { onCarriageMode } : {}),
      ...(departureFromReceipt ? { departureFromReceipt } : {}), ...(routingReference ? { routingReference } : {}),
      // The transport document and loading (TKT-JV1SF2 point 5): what's stated on Carrier Booking → Details, nothing else.
      requestOptionFields: requestOptions.dcsaFields(shipment.booking_request_options),
    };
  }

  // ─── The transport document and loading (2026-11-23, TKT-JV1SF2 point 5, mockup dffb8ab2) ───────────────────────────
  // GET: the shipment's options (every field, empty = not stated) and whether this user may change them. PUT: any of the
  // fields; who may is whoever may change the payment terms (the export side's OCC/BK, admins, operators). Locked on a
  // Completed or Cancelled shipment (server.js shipmentStatusLock). A change is logged in History; it goes with the next
  // booking request, update or amendment.
  // What the card shows beside the options (F1–F3, 2026-11-25): what the booking's parties and the Shipping Instructions carry
  // from them, the empty pick-up the Pickup plan gives, the eBL platforms DCSA allows, and who "us" is.
  async function optionsView(shipment, options, canEdit) {
    const extras = await dcsaBookingExtras(shipment).catch(() => null);
    const party = optionsOfParties(options);
    const [office] = shipment.emo_office_id ? await query(
      "SELECT b.name AS branch_name FROM offices o LEFT JOIN branches b ON b.id = o.branch_id WHERE o.id=$1", [shipment.emo_office_id]) : [];
    const ourEntity = office?.branch_name || "";
    const dcsa = requestOptions.dcsaFields(options);
    const bol = requestOptions.siDocumentType(options, shipment.master_bl_release_type) === "BOL";
    return {
      options, dcsa, canEdit, portOfLoading: (await seaPortsOf(shipment)).pol, ourEntity,
      platforms: codes.EBL_SEND_TO_PLATFORM.map(x => [x.code, x.label]),
      parties: {
        ...(party.shipperPurchaseOrders.length ? { shipper: { purchaseOrderReferences: party.shipperPurchaseOrders } } : {}),
        ...(party.consigneePurchaseOrders.length ? { consignee: { purchaseOrderReferences: party.consigneePurchaseOrders } } : {}),
        ...(dcsa.transportDocumentTypeCode === "BOL" && ourEntity ? { issueTo: { partyName: ourEntity } } : {}),
      },
      shippingInstructions: party.ebl && bol && ourEntity ? { isElectronic: true, issueTo: { partyName: ourEntity, sendToPlatform: party.ebl.platform,
        identifyingCodes: [{ codeListProvider: party.ebl.platform, partyCode: party.ebl.partyCode }] } } : null,
      eblProblem: party.ebl && !bol ? "the document is a sea waybill: an eBL platform applies only to a bill of lading" : party.ebl && !ourEntity ? "no legal entity behind the export office to issue it to" : "",
      emptyPickups: Object.entries(extras?.emptyPickupByLine || {}).map(([line, e]) => ({ line, place: e.depotReleaseLocation?.locationName || e.depotReleaseLocation?.UNLocationCode || "",
        facility: e.depotReleaseLocation?.facility?.facilityCode || "", dateTime: e.dateTime || "" })),
      arrivalDropped: !!(extras?.routingReference && options.arrivalFrom),
    };
  }
  const optionsOfParties = o => requestOptions.partyFields(o);

  app.get("/api/shipments/:id/booking-request-options", auth(), async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    const options = requestOptions.optionsOf(shipment.booking_request_options);
    const canEdit = ctx.officeSplit ? !!(await ctx.officeSplit.mayEdit(req.user, req, shipment)) : false;
    ok(res, await optionsView(shipment, options, canEdit));
  });

  app.put("/api/shipments/:id/booking-request-options", auth(), async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    if (!ctx.officeSplit || !(await ctx.officeSplit.mayEdit(req.user, req, shipment)))
      return err(res, "Only the shipment's OCC/BK (export side), an admin or an operator can change what the booking request states", 403);
    const before = requestOptions.optionsOf(shipment.booking_request_options);
    const r = requestOptions.normalize(req.body || {}, before);
    if (r.error) return err(res, r.error, 400);
    const stored = requestOptions.isEmpty(r.options) ? null : JSON.stringify(r.options);
    if (JSON.stringify(before) !== JSON.stringify(r.options)) {
      await query("UPDATE shipments SET booking_request_options=$1 WHERE id=$2", [stored, shipment.id]);
      await logEvent(shipment.id, "FIELD_UPDATED", "booking_request_options", JSON.stringify(requestOptions.dcsaFields(before)),
        JSON.stringify(requestOptions.dcsaFields(r.options)), JSON.stringify({ reason: "Transport document and loading, for the booking request" }),
        req.user?.name || req.user?.email || "");
    }
    const [fresh] = await query("SELECT * FROM shipments WHERE id=$1", [shipment.id]);
    ok(res, await optionsView(fresh || shipment, r.options, true));
  });

  // A customer's identifiers (Master Data → Customers → Identifiers), from the Customer Service when it owns them.
  async function customerIdentifiers(customerId) {
    if (((await getSettings()).customer_source || "local") === "remote") {
      try { return (await ctx.callCustomerService("GET", `/internal/customers/${customerId}/identifiers`)) || []; } catch { return []; }
    }
    return (await query("SELECT id_type, id_code, country_iso2 FROM customer_identifiers WHERE customer_id=$1 ORDER BY is_primary DESC, created_at", [customerId]))
      .map(r => ({ idType: r.id_type, idCode: r.id_code, countryIso2: r.country_iso2 || "" }));
  }

  // The doors the printed booking request (BR01) shows (2026-11-20, §8.56): exactly what the DCSA booking sends (§8.55), so
  // the paper and the message agree. A carrier's door with a profile it can't use comes back without a location, and its
  // gaps in missing.
  app.get("/api/shipments/:id/booking-doors", auth(), async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    const legs = await query("SELECT * FROM shipment_legs WHERE shipment_id=$1 ORDER BY leg_order, created_at", [shipment.id]);
    const { pickUp, delivery } = doorLegs(legs);
    let extras = { originDoor: null, destinationDoor: null, doorMissing: [] };
    if (pickUp || delivery) {
      try { extras = await dcsaBookingExtras(shipment); } catch (e) { return err(res, e.message, 500); }
    }
    const view = (door, leg, side) => (leg ? {
      carrierHaulage: true, gps: (side === "origin" ? leg.pol_loc_type : leg.pod_loc_type) === "GPS Coordinates",
      location: door?.location || null, contact: door?.contact || null, partyAddress: door?.partyAddress || null,
      detailsOnParty: !!door?.detailsOnParty, positioning: door?.positioningByType || {},
      // Whose door it is (P2, 2026-11-25): the leg's "Pick up at" / "Deliver at" customer, else the shipper / consignee.
      customerId: door?.customerId || "", customerName: door?.customerName || "", atParty: door ? !!door.atParty : true,
    } : null);
    ok(res, { origin: view(extras.originDoor, pickUp, "origin"), destination: view(extras.destinationDoor, delivery, "destination"), missing: extras.doorMissing || [] });
  });

  // A customer's contacts (Master Data → Customers → Contacts), from the Customer Service when it owns them.
  async function customerContacts(customerId) {
    if (((await getSettings()).customer_source || "local") === "remote") {
      try { return await ctx.callCustomerService("GET", `/internal/customers/${customerId}/contacts`); } catch { return []; }
    }
    return (await query("SELECT * FROM customer_contacts WHERE customer_id=$1 ORDER BY is_primary DESC, created_at ASC", [customerId])).map(ctx.mapCustomerContact);
  }

  app.get("/api/shipments/:id/edi-messages", auth(), async (req, res) => {
    const rows = await query("SELECT * FROM edi_messages WHERE shipment_id=$1 ORDER BY created_at DESC", [req.params.id]);
    ok(res, rows.map(mapEdiMessage));
  });

  app.get("/api/shipments/:id/carrier-booking", auth(), async (req, res) => {
    const [row] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [req.params.id]);
    ok(res, row ? mapCarrierBooking(row) : null);
  });

  // Superseded booking attempts — see ensureBookingCreated (server.js) for what actually
  // archives one. Newest-first; each entry keeps its own original BKG- id from when it was
  // the live booking, so "which schedule/carrier this attempt was actually for" stays exact.
  app.get("/api/shipments/:id/carrier-booking-history", auth(), async (req, res) => {
    const rows = await query("SELECT * FROM carrier_booking_archive WHERE shipment_id=$1 ORDER BY archived_at DESC", [req.params.id]);
    ok(res, rows.map(mapCarrierBooking));
  });

  // Cross-shipment list of carrier bookings — the one route in this
  // file that needs office-access scoping, since it lets a user browse shipments they
  // haven't specifically navigated to (the single-shipment routes above don't bother,
  // matching this file's existing precedent).
  app.get("/api/carrier-bookings", auth(), async (req, res) => {
    const { status } = req.query;
    const rows = status
      ? await query("SELECT * FROM carrier_bookings WHERE status=$1 ORDER BY updated_at DESC", [status])
      : await query("SELECT * FROM carrier_bookings ORDER BY updated_at DESC");
    if (rows.length === 0) return ok(res, []);

    const shipmentIds = [...new Set(rows.map(r => r.shipment_id))];
    const ph = shipmentIds.map((_, i) => `$${i + 1}`).join(",");
    const shipmentRows = await query(`SELECT * FROM shipments WHERE id IN (${ph})`, shipmentIds);
    const allowedShipments = await applyShipmentAccessFilter(shipmentRows.map(mapShipment), req.user, req);
    const shipmentById = new Map(allowedShipments.map(s => [s.id, s]));

    ok(res, rows
      .filter(r => shipmentById.has(r.shipment_id))
      .map(r => ({ ...mapCarrierBooking(r), shipment: shipmentById.get(r.shipment_id) })));
  });

  // Sends the shipment's booking request to its carrier — the route below, and Book As Instructed
  // (booking escalations, Epic TKT-ASIYFL). A refusal comes back as { status, body: { error } }, never
  // thrown; the caller checks the office side first (blockIfWrongSide).
  async function sendBookingRequest(shipmentId, { user = null, body = {} } = {}) {
    const fail = (status, error) => ({ status, body: { error } });
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
    if (!shipment) return fail(404, "Shipment not found");
    // An imported shipment (QA export) never books with a carrier, whoever asks: a route, an escalation's rebook.
    if (shipment.imported_from) return fail(409, ctx.importedSendError(shipment.id));
    // DCSA only (2026-10-11): the carrier's own integration, or the built-in simulator where allowed.
    const integ = await carrierIntegrationFor(shipment.carrier_code, "booking");
    if (!integ)
      return fail(400, `No DCSA connection for ${shipment.carrier_code}: send the booking request by e-mail from Carrier Booking → Details, or set up a connection under Carrier Integrations`);

    const [existingBooking] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipment.id]);
    // A request that timed out (B5, story TKT-CDKTEN): the carrier may have it. Nothing goes again while CargoDesk waits to hear
    // from the carrier (30 minutes, the user's decision 3); after that, only when the sender says so (a duplicate is possible).
    const waiting = existingBooking ? await timedOutRequest(shipment.id) : null;
    if (waiting) {
      const carrierName = integ.adapter.carrierName || shipment.carrier_code;
      if (waiting.wait_until && waiting.wait_until > new Date().toISOString())
        return { status: 409, body: { error: `Waiting to hear from ${carrierName}: the request may have reached it. Send again is possible from ${fmtClock(waiting.wait_until)} if ${carrierName} hasn't answered.`,
          code: "WAITING_FOR_CARRIER", waitUntil: waiting.wait_until, ref: waiting.ref } };
      if (body?.resendAfterTimeout !== true)
        return { status: 409, body: { error: `${carrierName} may already have the first request (${waiting.ref}). Confirm to send it again: if both arrive, cancel the extra booking.`,
          code: "DUPLICATE_RISK", ref: waiting.ref } };
    }
    // A request the carrier never received (send_failed) is sent again; one it has is pending (audit 2026-11-18, B1:
    // Review said "send it again from the Details tab" while this refused it).
    if (existingBooking && existingBooking.status === "Pending" && existingBooking.last_response_status !== "send_failed" && !waiting)
      return fail(409, "A booking request is already pending for this shipment");

    // SPOT rates (the user, 2026-10-21): an expired digital spot offer can't be booked on; an expired
    // classic quote goes, with a warning (its terms may still hold).
    const spotCheck = await ctx.spotOffers.bookingCheck(shipment);
    if (spotCheck.block) return fail(409, spotCheck.block);

    // Earlier credit-check trigger point (TKT-Q00WHF, Credit Control Depth) — server-side
    // enforcement of the same hold-block the frontend already checks before ever calling this
    // route (ShipmentCarrierBookingDetailsPage.jsx's handleSend), so it can't be bypassed by
    // calling the API directly. Real commitment (a request actually sent to a carrier) is the
    // right moment for this to be a hard block, same as it already is at invoice-generation
    // time — only credit_hold blocks here, not the softer over-limit warning, since nothing's
    // being invoiced yet.
    const heldParties = [];
    for (const [pid, role] of [[shipment.shipper_id, 'Shipper'], [shipment.consignee_id, 'Consignee'], [shipment.principal_id, 'Principal']]) {
      if (!pid) continue;
      const cust = await getCustomerRow(pid);
      if (cust?.creditHold) heldParties.push({ companyName: cust.companyName, role, reason: cust.creditHoldReason || '' });
    }
    if (heldParties.length) {
      const names = heldParties.map(h => `${h.companyName} (${h.role})`).join(", ");
      return fail(409, `On credit hold: ${names} — clear the hold on their customer profile before sending a booking request`);
    }

    const now = new Date().toISOString();
    const correlationId = `EDI-${uid()}`;

    const requestPayload = await bookingRequestPayload(shipment, body);
    // Built and checked against DCSA Booking 2.0 before anything is recorded: a request the carrier
    // would answer 400 is refused here, with the reasons, instead of becoming a "sent" message and a
    // Pending booking that was never sent.
    const extras = await dcsaBookingExtras(shipment);
    const docConflict = requestOptions.documentTypeConflict(shipment.booking_request_options, shipment.master_bl_release_type);
    if (docConflict) return fail(400, `Can't send the booking request: ${docConflict}`);
    if (extras.dgMissing.length) return fail(400, `Can't send the booking request: the carrier needs the dangerous goods declared — add ${extras.dgMissing.join("; ")}`);
    if (extras.equipmentMissing.length) return fail(400, `Can't send the booking request: DCSA needs it for the equipment — ${extras.equipmentMissing.join("; ")}`);
    if (extras.doorMissing.length) return fail(400, `Can't send the booking request: the carrier needs to know where to go and whom to call — ${extras.doorMissing.join("; ")}`);
    const dcsaPayload = integ.adapter.buildBookingRequest(shipment, { ...requestPayload, ...extras });
    const check = validateOutbound("bkg", "post", "/v2/bookings", dcsaPayload);
    if (!check.ok) {
      // The two gaps people actually hit, said plainly; anything else names the spec's own reasons.
      const missing = [check.errors.some(e => e.path.startsWith("/requestedEquipments")) && "at least one container",
        check.errors.some(e => e.path.startsWith("/shipmentLocations")) && "the port of loading and port of discharge"].filter(Boolean);
      return fail(400, missing.length ? `Can't send the booking request: add ${missing.join(" and ")} first (a DCSA booking needs them)`
        : `Can't send the booking request: it doesn't meet DCSA Booking ${specVersion("bkg")} (${errorsText(check.errors, 3)})`);
    }
    const conditions = integ.adapter.bookingConditionProblems ? integ.adapter.bookingConditionProblems(dcsaPayload) : [];
    if (conditions.length) return fail(400, `Can't send the booking request: a DCSA booking needs ${conditions.join(", ")}`);
    // A connector with its own carrier API (the CarrierBooking API Hub, epic TKT-88BNTD): the carrier's codes looked up, the DCSA
    // body and its extension mapped to the carrier's format and checked by the carrier's own rules, before anything is recorded.
    let hub = null;
    if (integ.adapter.prepareBooking) {
      const input = await hubInputFor(shipment, integ.adapter, requestPayload);
      const prepared = await integ.adapter.prepareBooking(integ.config, dcsaPayload, input);
      if (!prepared.ok) return fail(400, `Can't send the booking request to ${integ.adapter.carrierName || shipment.carrier_code}: ${prepared.problems.join("; ")}`);
      hub = { input, prepared };
    }

    // The booking settles the payment terms with the carrier (the office split, §8.52): terms never saved are saved now,
    // exactly as the request above carries them (D1: as shown), and the shipment is split between its offices from here on.
    // Only once every check has passed (audit B, 2026-11-24, TKT-FXZUWR): a request refused above saves nothing.
    if (ctx.officeSplit && !shipment.payment_terms) {
      await ctx.officeSplit.activate(shipment.id, user?.name || user?.email || "CargoDesk");
      Object.assign(shipment, (await query("SELECT * FROM shipments WHERE id=$1", [shipment.id]))[0]);
    }

    // Outbound message, recorded and broadcast immediately.
    const outId = `EDI-${uid()}`;
    await query(`
      INSERT INTO edi_messages
        (id, shipment_id, carrier_code, direction, message_type, format, raw_payload,
         status, correlation_id, is_mock, created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    `, [outId, shipment.id, shipment.carrier_code, "out", "booking_request", "JSON",
           JSON.stringify(dcsaPayload), "sent", correlationId, false, now]);
    // The DCSA body above is what goes to the carrier; CargoDesk's own summary is kept beside it.
    await query("UPDATE edi_messages SET parsed_payload=$1 WHERE id=$2", [JSON.stringify({ ...requestPayload, requestFormat: REQUEST_FORMAT }), outId]);
    const [sentMsgRow] = await query("SELECT * FROM edi_messages WHERE id=$1", [outId]);
    const sentMsg = mapEdiMessage(sentMsgRow);
    broadcast(shipment.id, { type: "new_edi_message", message: sentMsg });

    const requestedBy = user?.name || user?.email || "";
    let booking = await upsertPendingBooking(shipment, correlationId, requestedBy);

    // Sent to the carrier (TKT-KG4E49) — or the simulator. Never a 500 on failure: the carrier
    // answers asynchronously anyway, and a failed send is marked on the booking and returned.
    let carrierError = null, carrierNotes = [], connectionError = null;
    {
      // Sent again after the wait, by the sender's choice: the earlier request's failure is settled.
      if (waiting) await query("UPDATE carrier_call_errors SET resolved_at=$1, resolved_how='sent again after the wait' WHERE ref=$2", [new Date().toISOString(), waiting.ref]);
      const result = await integ.adapter.createBooking(integ.config, dcsaPayload, hub || undefined);
      // Every outcome tells the connection's health; a failure is kept under a reference (story TKT-CDKTEN).
      const conn = { integ, carrierCode: shipment.carrier_code, operation: "booking-request", area: "booking", shipmentId: shipment.id,
        bookingId: booking.id, user: user?.name || user?.email || "" };
      if (result.ok || result.rejected) await ctx.carrierConnections.worked(conn);
      else connectionError = await ctx.carrierConnections.failed({ ...conn, result, request: result.carrierPayload ? `${result.carrierPayload.method || "POST"} ${result.carrierPayload.path || ""}` : "POST /v2/bookings" });
      // What a carrier with its own API actually received, beside the DCSA body (kept twice).
      if (result.carrierPayload) await query("UPDATE edi_messages SET carrier_payload=$1, carrier_format=$2 WHERE id=$3",
        [JSON.stringify(result.carrierPayload), result.carrierFormat || "", outId]);
      if (result.ok) {
        await query("UPDATE carrier_bookings SET carrier_booking_request_reference=$1, carrier_state_at=$2, is_mock=$3 WHERE id=$4",
          [result.carrierBookingRequestReference, new Date().toISOString(), !!integ.row.is_simulator, booking.id]);
        await ctx.spotOffers.markBooked(shipment);
        // The carrier's own first answer (CMA CGM: the allocation check and its WARN/INFO messages), for the screen.
        carrierNotes = [result.availability, ...(result.carrierMessages || [])].filter(Boolean);
      } else if (result.rejected) {
        // The carrier turned the booking down in its answer (CMA CGM's AC2/AC5/AC7: no routing, no space, too heavy): the same
        // path as a DCSA REJECTED notification, escalation included.
        carrierError = result.error;
        await applyCarrierState(shipment, booking, { bookingStatus: "REJECTED", carrierBookingRequestReference: null, carrierBookingReference: null,
          feedbacks: [{ severity: "ERROR", code: "PROPERTY_VALUE_MUST_CHANGE", message: result.error }] },
          { source: "answer", raw: { bookingStatus: "REJECTED", feedbacks: [{ severity: "ERROR", code: "PROPERTY_VALUE_MUST_CHANGE", message: result.error }] },
            simulated: !!integ.row.is_simulator, carrierRaw: result.raw || null, carrierFormat: result.carrierFormat || "" });
      } else if (result.failure?.received === "maybe") {
        // No answer in time (B5): the carrier may have it. Pending, waiting to hear from it: a DCSA carrier's notification is matched
        // by our reference (routes/carrier-webhooks.js), a connector that can search by our reference (CMA CGM) keeps it under that.
        carrierError = result.error;
        await query("UPDATE carrier_bookings SET last_response_status='send_unknown', carrier_booking_request_reference=$1, is_mock=$2, updated_at=$3 WHERE id=$4",
          [result.carrierBookingRequestReference || "", !!integ.row.is_simulator, new Date().toISOString(), booking.id]);
      } else {
        // The carrier never got it: say so on the booking and to the caller, instead of leaving a
        // Pending booking that will never be answered (2026-10-09).
        carrierError = result.error;
        await query("UPDATE carrier_bookings SET last_response_status='send_failed', updated_at=$1 WHERE id=$2", [new Date().toISOString(), booking.id]);
        if (!result.failure) console.error(`Carrier integration ${shipment.carrier_code}/${integ.row.adapter_key}: createBooking failed:`, result.error);
      }
      [booking] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [booking.id]);
    }
    // A space hold that ended unsent counts again once the request is with the carrier (TKT-K1RODK, lib/space-holds.js): after the
    // send, so a send that failed doesn't take the space back (the pre-release audit of 2026-12-03; retake checks it).
    await ctx.spaceHolds?.retake(shipment.id).catch(e => console.warn("Space hold retake failed:", e.message));

    broadcast(shipment.id, { type: "booking_status_changed", booking: mapCarrierBooking(booking) });

    // Capabilities cross-check (TKT-FQFE33) — surfaced here too, not just on the shipment's carrier offices
    // (GET .../carrier-offices), matching the credit-hold check's own dual client+server visibility: the
    // frontend already shows this before Send is even clicked, but the request itself carries it too so
    // nothing is lost if this route is ever called directly. Non-blocking either way.
    const capabilityGaps = ctx.carrierOffices ? await ctx.carrierOffices.capabilityGaps(shipment.id) : [];

    // Always pending — the carrier (a real one, or the built-in DCSA simulator) confirms
    // asynchronously, by notification (routes/carrier-webhooks.js) or when polled.
    // A connector's own carrier: the DCSA values it couldn't take (dropped, named) and its first answer's notes.
    const carrierWarnings = hub?.prepared?.warnings || [];
    const [sentNow] = await query("SELECT * FROM edi_messages WHERE id=$1", [outId]);
    return { status: 201, body: { sent: sentNow ? mapEdiMessage(sentNow) : sentMsg,
      booking: mapCarrierBooking(booking), pending: true, capabilityGaps,
      ...(carrierError ? { carrierError } : {}),
      ...(connectionError ? { connectionError } : {}),
      // One warning line for the screen's toast: the spot offer's, and what the carrier may hold against the request.
      ...((spotCheck.warning || extras.bookingWarnings.length || carrierWarnings.length) ? { warning: [spotCheck.warning,
        extras.bookingWarnings.length ? `Sent, but the carrier may ask about it: ${extras.bookingWarnings.join("; ")}.` : "",
        carrierWarnings.length ? `Not sent to ${integ.adapter.carrierName || shipment.carrier_code} (no field for it): ${carrierWarnings.length} item${carrierWarnings.length === 1 ? "" : "s"}.` : ""].filter(Boolean).join(" ") } : {}),
      bookingWarnings: extras.bookingWarnings,
      ...(hub ? { carrierWarnings, carrierNotes, carrierFormat: hub.prepared.extension ? Object.keys(hub.prepared.extension)[0] : "" } : {}) } };
  }
  ctx.sendBookingRequest = sendBookingRequest;

  app.post("/api/shipments/:id/edi-messages/booking-request", write, async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, shipment, 'export')) return;
    const r = await sendBookingRequest(shipment.id, { user: req.user, body: req.body });
    // A refusal with a code (WAITING_FOR_CARRIER, DUPLICATE_RISK: story TKT-CDKTEN) keeps it, for the screen.
    if (r.body.error) return r.body.code ? res.status(r.status).json(r.body) : err(res, r.body.error, r.status);
    ok(res, r.body, r.status);
  });

  // Shared by the explicit PATCH route below and, since 2026-09 (Space Configuration spec, gap
  // #4), by routes/shipments.js's own PUT handler when a shipment's status transitions to
  // Cancelled — cancelling a shipment should cancel its live carrier booking too, not leave it
  // silently still consuming allocation space. Returns the mapped booking, or null if there was
  // nothing to cancel (no existing row — the PATCH route below still creates a pure "we're not
  // booking this" record in that case, since that's a deliberate explicit user action; the
  // auto-cancel-on-shipment-cancel call site checks for an existing row itself and skips this
  // function entirely when there's nothing to cancel, rather than fabricating one).
  async function cancelCarrierBooking(shipment, reason, cancelledBy) {
    const [existing] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipment.id]);
    if (existing && existing.status === "Cancelled") return mapCarrierBooking(existing);
    const now = new Date().toISOString();

    // Booked by e-mail (§8.77): the agent is told by e-mail, to the address the request went to, on every path that cancels (the
    // Cancel Booking button, the shipment cancelled, an escalation's rebook, a split part put back; pre-release audit of 0.91.25,
    // A2). If the e-mail can't go, nothing changes. A request not yet confirmed is cancelled at once; a confirmed booking waits for
    // the carrier's answer, which a person records (applyCarrierState).
    if (existing && existing.channel === "email" && ["Pending", "Confirmed"].includes(existing.status)) {
      if (existing.last_response_status === "cancellation_requested") return mapCarrierBooking(existing);
      const confirmed = existing.status === "Confirmed";
      const words = await bookingMailText(shipment, existing, "cancel", { reason: String(reason || "").trim() });
      try { await sendBookingMail(shipment, { to: existing.emailed_to, cc: existing.emailed_cc, subject: words.subject, text: words.text }); }
      catch (e) { throw Object.assign(new Error(`The cancellation couldn't be e-mailed to ${existing.emailed_to}: ${e.message} Nothing was changed.`), { status: e.status || 502 }); }
      await closeCarrierTask(existing.id, `the booking's cancellation was e-mailed${cancelledBy ? ` by ${cancelledBy}` : ""}`);
      await query(`INSERT INTO edi_messages (id, shipment_id, carrier_code, direction, message_type, format, raw_payload, parsed_payload, status, correlation_id, is_mock, created_at)
        VALUES ($1,$2,$3,'out','booking_email','EMAIL',$4,$4,'sent',$5,FALSE,$6)`,
        [`EDI-${uid()}`, shipment.id, existing.carrier_code, JSON.stringify({ channel: "email", kind: "cancel", to: existing.emailed_to, cc: existing.emailed_cc, subject: words.subject, reason: reason || "" }), existing.correlation_id, now]);
      await logEvent(shipment.id, "BOOKING_CANCEL_EMAILED", "Booking", existing.status, confirmed ? "cancellation asked" : "Cancelled",
        JSON.stringify({ to: existing.emailed_to, reason: reason || "" }), cancelledBy || null);
      if (confirmed) {
        await query("UPDATE carrier_bookings SET last_response_status='cancellation_requested', cancel_reason=$1, updated_at=$2 WHERE id=$3", [reason || "", now, existing.id]);
        await logEntityEvent('carrier_booking', existing.id, 'CANCELLATION_REQUESTED', null, null, null, JSON.stringify({ reason: reason || "", cancelledBy, channel: "email" }));
        const [row] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [existing.id]);
        const mapped = mapCarrierBooking(row);
        broadcast(shipment.id, { type: "booking_status_changed", booking: mapped });
        return mapped;
      }
      // An unconfirmed request: cancelled here, below, as a booking with nothing to wait for (no fee: it was never confirmed).
    }

    // Sent through a carrier integration (TKT-KG4E49, decided by the user 2026-10-09): the carrier
    // is told first. If it doesn't accept the call, nothing changes here — CargoDesk never shows a
    // booking cancelled while the carrier still holds it. A booking not yet confirmed is simply
    // withdrawn (DCSA bookingStatus CANCELLED) and cancelled here. A CONFIRMED booking can only be
    // asked to cancel: it stays Confirmed, marked "cancellation_requested", until the carrier
    // answers (applyCarrierState: confirmed → Cancelled, declined → stays Confirmed) — so its
    // shipment can't be cancelled before the carrier has let the space go.
    if (existing && ["Pending", "Confirmed"].includes(existing.status) && existing.carrier_booking_request_reference) {
      const integ = await carrierIntegrationFor(existing.carrier_code, "booking");
      if (integ?.adapter.cancelBooking) {
        const confirmed = existing.status === "Confirmed";
        // A confirmed booking is asked to cancel under the carrier's booking number; a request not yet confirmed is withdrawn
        // under its request reference (DCSA Booking 2.0's CancelBookingRequest; the send audit's A10, 2026-11-24).
        const result = await integ.adapter.cancelBooking(integ.config, confirmed ? carrierRefOf(existing) : existing.carrier_booking_request_reference,
          { confirmed, reason, hub: integ.adapter.prepareBooking ? { status: await hubStatusFor(existing) } : undefined });
        // Every cancellation tells the connection's health; a failure is kept under a reference (story TKT-CDKTEN).
        const connCancel = { integ, carrierCode: existing.carrier_code, operation: "booking-cancel", area: "booking", shipmentId: shipment.id, bookingId: existing.id, user: cancelledBy || "" };
        if (!result.ok) {
          const connectionError = await ctx.carrierConnections.failed({ ...connCancel, result,
            request: result.carrierPayload ? `${result.carrierPayload.method || "PATCH"} ${result.carrierPayload.path || ""}` : `PATCH booking ${existing.carrier_booking_request_reference}` });
          throw Object.assign(new Error(connectionError ? `${connectionError.title}${connectionError.words ? ` (${connectionError.words})` : ""}. ${connectionError.fix} Reference ${connectionError.ref}.`
            : `${existing.carrier_code} did not accept the cancellation (${result.error}). Nothing was changed — try again.`), { status: 502, connectionError });
        }
        await ctx.carrierConnections.worked(connCancel);
        await closeCarrierTask(existing.id, `the booking's cancellation was ${confirmed ? "requested" : "sent"}${cancelledBy ? ` by ${cancelledBy}` : ""}`);
        await recordOutbound(shipment, existing, confirmed ? "booking_cancellation_request" : "booking_cancellation",
          { ...(confirmed ? { bookingCancellationStatus: "CANCELLATION_RECEIVED" } : { bookingStatus: "CANCELLED" }), ...(reason ? { reason } : {}) },
          null, result.carrierPayload ? { payload: result.carrierPayload, format: result.carrierFormat } : null);
        if (confirmed) {
          await query("UPDATE carrier_bookings SET last_response_status='cancellation_requested', cancel_reason=$1, updated_at=$2 WHERE id=$3",
            [reason || "", now, existing.id]);
          await logEntityEvent('carrier_booking', existing.id, 'CANCELLATION_REQUESTED', null, null, null, JSON.stringify({ reason: reason || "", cancelledBy }));
          const [row] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [existing.id]);
          const mapped = mapCarrierBooking(row);
          broadcast(shipment.id, { type: "booking_status_changed", booking: mapped });
          return mapped;
        }
      }
    }

    // A booking that never went through DCSA (made before 2026-10-11) is cancelled here only.
    let booking;
    if (existing?.status === "Confirmed")
      await ctx.spotOffers.accrueCancellationFee(shipment.id, { actor: cancelledBy || "CargoDesk" }).catch(e => console.error("Spot offer penalty:", e.message));
    if (existing) {
      await query(`
        UPDATE carrier_bookings SET status='Cancelled', cancelled_at=$1, cancelled_by=$2, cancel_reason=$3, updated_at=$4 WHERE id=$5
      `, [now, cancelledBy, reason || "", now, existing.id]);
      [booking] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [existing.id]);
    } else {
      // A pure "we're not booking this" record with no prior request.
      const bookingId = `BKG-${uid()}`;
      await query(`
        INSERT INTO carrier_bookings (id, shipment_id, carrier_code, status, cancelled_at, cancelled_by, cancel_reason, created_at, updated_at)
        VALUES ($1,$2,$3,'Cancelled',$4,$5,$6,$7,$8)
      `, [bookingId, shipment.id, shipment.carrier_code, now, cancelledBy, reason || "", now, now]);
      [booking] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [bookingId]);
    }

    // Deliberately does not clear shipments.booking_ref or un-complete the milestone —
    // matches autoCompleteMilestone's own "never silently overwritten" philosophy.
    await logEntityEvent('carrier_booking', booking.id, 'CANCELLED', null, null, null,
      JSON.stringify({ reason: reason || "", cancelledBy }));

    const mapped = mapCarrierBooking(booking);
    broadcast(shipment.id, { type: "booking_status_changed", booking: mapped });
    await recomputeSpacePool(shipment.id); // a cancelled booking frees its space (TKT-4JU8C8)
    return mapped;
  }
  // Exposed onto ctx (not defined in server.js, since this closure needs isEdiBookable/uid/query/
  // broadcast, all local to this file) so routes/shipments.js — required before this file in
  // server.js — can call it. Read via ctx.cancelCarrierBooking at request time there, never
  // destructured at module-load time, since this assignment hasn't happened yet when
  // routes/shipments.js's own module function first runs.
  ctx.cancelCarrierBooking = cancelCarrierBooking;

  // ─── Booking by e-mail (2026-12-23, ARCHITECTURE.md §8.77; the user's point 3) ─────────────────────────────────────────────
  // A carrier with no DCSA connection is booked by e-mail: the BR01 Carrier Booking Request (generated by the browser into the
  // shipment's documents) goes from the export office's mailbox to the booking agent's Bookings desk (General when that desk has no
  // e-mail), or to the address the person typed, which the booking keeps as the shipment's own from then on. The person sees the
  // address before sending and can change it. The carrier answers by e-mail, so a person records the answer, which then runs as a
  // DCSA answer does (applyCarrierState: space, milestones, the booking e-mails to our people, an escalation on a rejection). An
  // update and a cancellation go to the same address the same way. Same practice as SAP TM (e-mail with the document as a PDF to the
  // carrier's contact when no EDI is set up) and GoFreight (the carrier's booking number put on the booking record).
  const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
  const emailList = v => String(v || "").split(/[,;]/).map(s => s.trim()).filter(Boolean);
  const { deskFor } = require("../lib/line-agent-desks");
  const pathMod = require("path");
  // What the e-mail booking fills in: the shipment's booking agent, its Bookings desk, and the address kept on the booking.
  async function emailBookingView(shipment) {
    const integ = shipment.carrier_code ? await carrierIntegrationFor(shipment.carrier_code, "booking") : null;
    const [b] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipment.id]);
    const offices = await ctx.carrierOffices.view(shipment.id).catch(() => null);
    const agent = offices?.roles?.booking?.office || null;
    const desk = agent?.desks ? deskFor(agent.desks, "bookings") : null;
    const kept = b?.channel === "email" ? b.emailed_to || "" : "";
    const [mail] = shipment.emo_office_id ? await query("SELECT 1 FROM office_mail_settings WHERE office_id=$1 AND is_active=TRUE", [shipment.emo_office_id]) : [];
    return { connected: !!integ, to: kept || desk?.email || "", cc: (b?.channel === "email" ? b.emailed_cc : "") || desk?.cc || "",
      desk: desk ? { key: desk.key, label: desk.label, fallback: !!desk.fallback, email: desk.email, cc: desk.cc || "", person: desk.person || "", phone: desk.phone || "" } : null,
      agent: agent?.id ? { id: agent.id, name: agent.name, unlocode: agent.unlocode } : null, changed: !!kept && kept !== (desk?.email || ""),
      mailReady: !!mail, booking: b ? mapCarrierBooking(b) : null };
  }
  async function sendBookingMail(shipment, { to, cc, subject, text, documentId }) {
    const [mail] = await query("SELECT * FROM office_mail_settings WHERE office_id=$1 AND is_active=TRUE", [shipment.emo_office_id || ""]);
    if (!mail) throw Object.assign(new Error("Configure the e-mail settings of the shipment's export office first (Organization → Offices → Email Settings)"), { status: 400 });
    let doc = null;
    if (documentId) {
      [doc] = await query("SELECT * FROM shipment_documents WHERE id=$1 AND shipment_id=$2", [documentId, shipment.id]);
      if (!doc) throw Object.assign(new Error("The booking request document isn't on this shipment"), { status: 400 });
      // Only the BR01 Carrier Booking Request goes with a booking e-mail (pre-release audit of 0.91.25, A3).
      if (doc.doc_type !== "BR01") throw Object.assign(new Error(`${doc.filename} isn't a BR01 Carrier Booking Request: generate the BR01 and attach that`), { status: 400 });
    }
    const opts = ctx.buildMailOptions({ from: mail.from_address, fromName: mail.from_name, to, subject, message: text,
      ...(doc ? { attachmentPath: pathMod.join(ctx.UPLOADS_DIR, doc.stored_name), attachmentFilename: doc.filename } : {}) });
    if (cc) opts.cc = cc;
    await ctx.sendViaOffice(query, shipment.emo_office_id, opts);
    return { doc, from: mail.from_address };
  }
  const checkAddresses = (to, cc) => {
    if (!to) return "Say where the booking request goes: the booking agent's e-mail";
    if (!EMAIL_RE.test(to)) return `That isn't an e-mail address: ${to}`;
    const bad = emailList(cc).find(e => !EMAIL_RE.test(e));
    return bad ? `The Cc isn't an e-mail address: ${bad}` : "";
  };
  // The e-mail's words: who it's for, the shipment, the route, and what is asked.
  async function bookingMailText(shipment, booking, kind, { greeting, reason = "" } = {}) {
    const { pol, pod } = await seaPortsOf(shipment);
    const carrier = shipment.carrier_code || "the carrier";
    const ref = booking?.booking_ref || "";
    const route = [pol, pod].filter(Boolean).join(" → ");
    const what = kind === "cancel" ? `Please cancel ${ref ? `booking ${ref}` : `our booking request for shipment ${shipment.id}`}${reason ? ` (${reason})` : ""} and confirm the cancellation by e-mail.`
      : kind === "update" ? `Please find attached our updated booking request for shipment ${shipment.id}${ref ? `, booking ${ref}` : ""}. Please confirm the changes by e-mail.`
      : `Please find attached our booking request for shipment ${shipment.id}. Please confirm by e-mail with your booking number.`;
    const subject = kind === "cancel" ? `Cancellation: ${ref ? `booking ${ref}` : `booking request ${shipment.id}`} · ${carrier}`
      : `${kind === "update" ? "Booking update" : "Booking request"} ${ref || shipment.id} · ${carrier}${route ? ` · ${route}` : ""}${shipment.etd ? ` · ETD ${String(shipment.etd).slice(0, 10)}` : ""}`;
    return { subject, text: `${greeting ? `Dear ${greeting},` : "Hello,"}\n\n${what}\n\n${route ? `Route: ${route}\n` : ""}${shipment.etd ? `ETD: ${String(shipment.etd).slice(0, 10)}\n` : ""}Shipment: ${shipment.id}\n` };
  }

  app.get("/api/shipments/:id/booking-request/email", auth(), async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    ok(res, await emailBookingView(shipment));
  });

  // Send (or send again, or send an update of a confirmed booking): { documentId (the BR01), to, cc }.
  app.post("/api/shipments/:id/booking-request/email", write, async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, shipment, 'export')) return;
    if (shipment.imported_from) return err(res, ctx.importedSendError(shipment.id), 409);
    if (!shipment.carrier_code) return err(res, "Pick the carrier first");
    if (await carrierIntegrationFor(shipment.carrier_code, "booking"))
      return err(res, `${shipment.carrier_code} has a DCSA connection: the booking request goes to it (Send Booking Request)`, 409);
    const to = String(req.body?.to || "").trim(), cc = emailList(req.body?.cc).join(", ");
    const bad = checkAddresses(to, cc);
    if (bad) return err(res, bad);
    if (!req.body?.documentId) return err(res, "The BR01 Carrier Booking Request goes with the e-mail: generate it first");
    let [booking] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipment.id]);
    if (booking?.channel === "email" && booking.last_response_status === "cancellation_requested" && booking.status !== "Cancelled")
      return err(res, "A cancellation is waiting for the carrier's answer: record it on Booking & Review first", 409);
    const kind = booking?.channel === "email" && booking.status === "Confirmed" ? "update" : "request";
    if (booking && booking.status === "Confirmed" && booking.channel !== "email")
      return err(res, `${shipment.carrier_code} confirmed this booking through DCSA: change it from Booking & Review`, 409);
    const view = await emailBookingView(shipment);
    const actor = req.user?.name || req.user?.email || "";
    const words = await bookingMailText(shipment, booking, kind, { greeting: to === view.desk?.email ? view.desk?.person || `${view.desk?.label || "Bookings"} desk` : "" });
    let sent;
    try { sent = await sendBookingMail(shipment, { to, cc, subject: words.subject, text: words.text, documentId: req.body.documentId }); }
    catch (e) { return err(res, e.message, e.status || 502); }
    // A new request (or the same one again) is Pending; an update of a confirmed booking leaves it confirmed until the carrier answers.
    if (kind === "request") booking = await upsertPendingBooking(shipment, booking?.channel === "email" && booking.status === "Pending" ? booking.correlation_id : `EML-${uid()}`, actor);
    const now = new Date().toISOString();
    await query("UPDATE carrier_bookings SET channel='email', emailed_to=$1, emailed_cc=$2, last_response_status=$3, updated_at=$4 WHERE id=$5",
      [to, cc, kind === "update" ? "update_emailed" : "emailed", now, booking.id]);
    const outId = `EDI-${uid()}`;
    const payload = { channel: "email", kind, to, cc, subject: words.subject, documentId: req.body.documentId, filename: sent.doc?.filename || "", from: sent.from };
    await query(`INSERT INTO edi_messages (id, shipment_id, carrier_code, direction, message_type, format, raw_payload, parsed_payload, status, correlation_id, is_mock, created_at)
      VALUES ($1,$2,$3,'out','booking_email','EMAIL',$4,$4,'sent',$5,FALSE,$6)`, [outId, shipment.id, shipment.carrier_code, JSON.stringify(payload), booking.correlation_id, now]);
    const [msg] = await query("SELECT * FROM edi_messages WHERE id=$1", [outId]);
    broadcast(shipment.id, { type: "new_edi_message", message: mapEdiMessage(msg) });
    await logEvent(shipment.id, kind === "update" ? "BOOKING_UPDATE_EMAILED" : "BOOKING_REQUEST_EMAILED", "Booking request", null, to,
      JSON.stringify({ to, cc, documentId: req.body.documentId, agent: view.agent?.name || "", desk: to === view.desk?.email ? view.desk.key : "typed" }), actor || null);
    if (kind === "request" && ctx.spotOffers?.markBooked) await ctx.spotOffers.markBooked(shipment).catch(() => {});
    const [fresh] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [booking.id]);
    ok(res, { booking: mapCarrierBooking(fresh), message: mapEdiMessage(msg), kind }, 201);
  });

  // The carrier's answer, recorded by a person: { answer: confirmed | rejected | cancelled, carrierBookingReference, reason, note }.
  app.post("/api/shipments/:id/booking-request/email/answer", write, async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, shipment, 'export')) return;
    const [booking] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipment.id]);
    if (!booking || booking.channel !== "email") return err(res, "This booking wasn't sent by e-mail: the carrier's answer comes through its connection", 409);
    if (booking.status === "Cancelled") return err(res, "The booking is cancelled", 409);
    const answer = String(req.body?.answer || "");
    const ref = String(req.body?.carrierBookingReference || "").trim().slice(0, 36);
    const reason = String(req.body?.reason || "").trim().slice(0, 500), note = String(req.body?.note || "").trim().slice(0, 500);
    if (!["confirmed", "rejected", "cancelled"].includes(answer)) return err(res, "The answer is confirmed, rejected or cancelled");
    if (answer === "confirmed" && !ref) return err(res, "Type the carrier's booking number from its confirmation");
    if (answer === "confirmed" && ref.length > 35) return err(res, "A carrier booking number is at most 35 characters (DCSA)");
    if (answer === "rejected" && !reason) return err(res, "Say why the carrier turned it down, as its e-mail says");
    // The answers each state can take (pre-release audit of 0.91.25, A1): confirmed for a request or an e-mailed update, rejected for
    // a request, cancelled for a live booking (the fee only when we asked to cancel; a carrier cancelling on its own charges none).
    const cancelAsked = booking.last_response_status === "cancellation_requested";
    const updateSent = booking.status === "Confirmed" && booking.last_response_status === "update_emailed";
    if (answer === "confirmed" && !(booking.status === "Pending" || updateSent))
      return err(res, booking.status === "Confirmed" ? "The booking is confirmed already: e-mail an update first if something changed" : `The booking is ${booking.status}: send a new request`, 409);
    if (answer === "rejected" && booking.status !== "Pending") return err(res, booking.status === "Confirmed" ? "The booking is confirmed: to end it, cancel it" : `The booking is ${booking.status}`, 409);
    if (answer === "cancelled" && !["Pending", "Confirmed"].includes(booking.status)) return err(res, `The booking is ${booking.status}`, 409);
    const actor = req.user?.name || req.user?.email || "";
    // An e-mailed update of a booking the carrier had confirmed, accepted: the booking stays confirmed, under the number it gives.
    if (answer === "confirmed" && updateSent) {
      const now = new Date().toISOString();
      await query("UPDATE carrier_bookings SET booking_ref=$1, last_response_status='update_confirmed', responded_at=$2, updated_at=$2 WHERE id=$3", [ref, now, booking.id]);
      if (ref !== (booking.booking_ref || "")) await query("UPDATE shipments SET booking_ref=$1 WHERE id=$2", [ref, shipment.id]);
      await logEvent(shipment.id, "BOOKING_ANSWER_RECORDED", "Carrier's answer (e-mail)", booking.booking_ref || null, ref,
        JSON.stringify({ answer: "update confirmed", carrierBookingReference: ref, note: note || undefined }), actor || null);
      const [fresh] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [booking.id]);
      return ok(res, { booking: mapCarrierBooking(fresh) });
    }
    const state = answer === "confirmed" ? { bookingStatus: "CONFIRMED", carrierBookingReference: ref }
      : answer === "rejected" ? { bookingStatus: "REJECTED", feedbacks: [{ severity: "ERROR", code: "EMAIL_ANSWER", message: reason }] }
      : { bookingStatus: "CANCELLED", bookingCancellationStatus: booking.status === "Confirmed" && cancelAsked ? "CANCELLATION_CONFIRMED" : "" };
    const result = await applyCarrierState(shipment, booking, state, { source: "answer", raw: { channel: "email", answer, carrierBookingReference: ref || null, reason, note, recordedBy: actor } });
    await logEvent(shipment.id, "BOOKING_ANSWER_RECORDED", "Carrier's answer (e-mail)", booking.status, result?.booking?.status || null,
      JSON.stringify({ answer, carrierBookingReference: ref || undefined, reason: reason || undefined, note: note || undefined }), actor || null);
    const [fresh] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [booking.id]);
    ok(res, { booking: mapCarrierBooking(fresh) });
  });

  app.patch("/api/shipments/:id/carrier-booking/cancel", write, async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, shipment, 'export')) return;
    const { reason } = req.body || {};

    const [existing] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipment.id]);
    if (existing && existing.status === "Cancelled") return err(res, "Booking is already cancelled", 409);
    // A COMPLETED booking is closed (DCSA UC12; the PATCH's precondition doesn't list it).
    if (existing?.carrier_state && /"bookingStatus":"COMPLETED"/.test(existing.carrier_state))
      return err(res, `${existing.carrier_code} has completed this booking (its B/L was surrendered for delivery): it can't be cancelled`, 409);
    if (existing?.last_response_status === "cancellation_requested")
      return err(res, `Cancellation already requested — waiting for ${existing.carrier_code} to answer`, 409);

    const cancelledBy = req.user?.name || req.user?.email || "";
    try {
      const mapped = await cancelCarrierBooking(shipment, reason, cancelledBy);
      ok(res, mapped);
    } catch (e) {
      if (e.status) return e.connectionError ? res.status(e.status).json({ error: e.message, connectionError: e.connectionError }) : err(res, e.message, e.status);
      throw e;
    }
  });

  // ─── Booking update / amendment at the carrier (TKT-KG4E49, 2026-10-09) ─────────────────────
  // "Send update to carrier" on the Carrier Booking page: rebuilds the booking from the shipment as
  // it is now (the same payload Send Booking Request builds) and sends it to the carrier — a DCSA
  // update while the request is open, an amendment once the carrier has confirmed. The carrier
  // answers asynchronously, like a new request.
  app.post("/api/shipments/:id/carrier-booking/send-update", write, async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, shipment, 'export')) return;
    const [booking] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipment.id]);
    // A part being put back (C1): the put-back sends what the carrier gets, and the part's booking is about to go.
    const putBack = await ctx.shipmentSplit?.openPutBackOf(shipment.id);
    if (putBack) return res.status(409).json({ code: "PUT_BACK_OPEN", error: `${putBack.part_id} is being put back into ${putBack.into_id}: the carrier is told by that, wait until it is done` });
    const r = await sendBookingUpdate(shipment, booking, { body: req.body || {}, user: req.user });
    res.status(r.status).json(r.body);
  });

  // Sends the booking as the shipment is now (the route above, and putting a split part back, C1 §8.67): a DCSA update while
  // the request is open, an amendment once confirmed. → { status, body }: the route's answer ({ sent, booking } or { error }).
  async function sendBookingUpdate(shipment, booking, { body = {}, user = null } = {}) {
    const req = { body, user };
    if (!booking || !booking.carrier_booking_request_reference)
      return { status: 409, body: { error: "This booking wasn't sent through a carrier integration, so there's nothing to update at the carrier" } };
    if (!["Pending", "Confirmed"].includes(booking.status))
      return { status: 409, body: { error: `A ${booking.status.toLowerCase()} booking can't be updated — send a new booking request instead` } };
    if (booking.carrier_code !== shipment.carrier_code)
      return { status: 409, body: { error: `The shipment's carrier is now ${shipment.carrier_code}, not ${booking.carrier_code} — send a new booking request instead` } };
    // DCSA's state diagram (checked 2026-12-01): a COMPLETED booking is closed (UC12: its B/L was surrendered for delivery; the
    // PUT's precondition doesn't list it); once we asked to cancel (UC13) only the carrier acts (UC14); and an amendment through
    // the booking (UC7) can touch the transport document only while it is DRAFT, ISSUED or PENDING_SURRENDER_FOR_AMENDMENT
    // (the diagram's note *).
    const stateNow = (() => { try { return booking.carrier_state ? JSON.parse(booking.carrier_state) : {}; } catch { return {}; } })();
    if (stateNow.bookingStatus === "COMPLETED")
      return { status: 409, body: { error: `${booking.carrier_code} has completed this booking (its B/L was surrendered for delivery): it can't be updated any more` } };
    if (booking.last_response_status === "cancellation_requested" || stateNow.bookingCancellationStatus === "CANCELLATION_RECEIVED")
      return { status: 409, body: { error: `You asked ${booking.carrier_code} to cancel this booking: wait for its answer before sending an update` } };
    if (booking.status === "Confirmed") {
      const [td] = await query("SELECT status FROM transport_documents WHERE shipment_id=$1 AND role='MASTER' ORDER BY created_at DESC LIMIT 1", [shipment.id]);
      if (td && !AMENDABLE_TD.includes(td.status))
        return { status: 409, body: { error: `The carrier's Master B/L is ${String(td.status).toLowerCase().replace(/_/g, " ")}: DCSA allows an amendment through the booking only while the B/L is a draft, issued, or waiting to be surrendered for amendment` } };
    }
    const integ = await carrierIntegrationFor(booking.carrier_code, "booking");
    if (!integ?.adapter.updateBooking) return { status: 409, body: { error: `No active booking integration for ${booking.carrier_code}` } };
    // Only when the carrier would receive something new (story TKT-CDKTEN, the user's point 3 of 2026-12-01): the same check as
    // "Changed since sent". Two cases send it unchanged on purpose: the carrier asked for an update or amendment (sending the
    // booking answers it, L2), or the carrier changed the booking (asking it to amend back to what was requested, A vs B).
    const unchanged = await bookingDrift(shipment, booking).catch(() => null);
    if (unchanged && !unchanged.areas.length && !(await unchangedSendAllowed(shipment, booking, stateNow)))
      return { status: 409, body: { code: "NOTHING_CHANGED", sentAt: unchanged.sentAt,
        error: `Nothing ${integ.adapter.carrierName || booking.carrier_code} receives has changed since it was sent (${String(unchanged.sentAt || "").slice(0, 16).replace("T", " ")} UTC): there's nothing to update` } };

    const requestPayload = await bookingRequestPayload(shipment, req.body);
    const extras = await dcsaBookingExtras(shipment);
    const docConflict = requestOptions.documentTypeConflict(shipment.booking_request_options, shipment.master_bl_release_type);
    if (docConflict) return { status: 400, body: { error: `Can't send the update: ${docConflict}` } };
    if (extras.dgMissing.length) return { status: 400, body: { error: `Can't send the update: the carrier needs the dangerous goods declared — add ${extras.dgMissing.join("; ")}` } };
    if (extras.equipmentMissing.length) return { status: 400, body: { error: `Can't send the update: DCSA needs it for the equipment — ${extras.equipmentMissing.join("; ")}` } };
    if (extras.doorMissing.length) return { status: 400, body: { error: `Can't send the update: the carrier needs to know where to go and whom to call — ${extras.doorMissing.join("; ")}` } };
    const dcsaPayload = integ.adapter.buildBookingRequest(shipment, { ...requestPayload, ...extras });
    // A connector with its own carrier API checks and maps first (the CarrierBooking API Hub).
    let hub = null;
    if (integ.adapter.prepareBooking) {
      const input = await hubInputFor(shipment, integ.adapter, requestPayload);
      const prepared = await integ.adapter.prepareBooking(integ.config, dcsaPayload, input);
      if (!prepared.ok) return { status: 400, body: { error: `Can't send the update to ${integ.adapter.carrierName || booking.carrier_code}: ${prepared.problems.join("; ")}` } };
      hub = { input, prepared };
    }
    const result = await integ.adapter.updateBooking(integ.config, carrierRefOf(booking), dcsaPayload, hub || undefined);
    if (!result.ok && result.invalid) return { status: 400, body: { error: `Can't send the update: ${result.error.replace(/^Not sent: /, "")}` } };
    const connUpd = { integ, carrierCode: booking.carrier_code, operation: booking.status === "Confirmed" ? "booking-amendment" : "booking-update", area: "booking",
      shipmentId: shipment.id, bookingId: booking.id, user: req.user?.name || req.user?.email || "" };
    if (!result.ok) {
      // Kept under a reference (story TKT-CDKTEN); the user is told what didn't work, and who can fix it.
      const connectionError = await ctx.carrierConnections.failed({ ...connUpd, result,
        request: result.carrierPayload ? `${result.carrierPayload.method || "PUT"} ${result.carrierPayload.path || ""}` : `PUT booking ${carrierRefOf(booking)}` });
      return { status: 502, body: { connectionError, error: connectionError
        ? `${connectionError.title}${connectionError.words ? ` (${connectionError.words})` : ""}. ${connectionError.fix} Reference ${connectionError.ref}.`
        : `${booking.carrier_code} did not accept the update (${result.error}). Nothing was changed — try again.` } };
    }
    await ctx.carrierConnections.worked(connUpd);
    const amendment = booking.status === "Confirmed";
    const sent = await recordOutbound(shipment, booking, amendment ? "booking_amendment" : "booking_update", dcsaPayload, { ...requestPayload, requestFormat: REQUEST_FORMAT },
      result.carrierPayload ? { payload: result.carrierPayload, format: result.carrierFormat } : null);
    const now = new Date().toISOString();
    // An update the carrier asked for (PENDING_UPDATE) puts the decision back with it: the no-answer time runs again from
    // now (L2, TKT-EWWKTC; it used to stop for good, since asking for an update counted as the carrier's decision).
    let carrierState = {};
    try { carrierState = booking.carrier_state ? JSON.parse(booking.carrier_state) : {}; } catch { carrierState = {}; }
    const answersAsk = !amendment && carrierState.bookingStatus === "PENDING_UPDATE";
    await query(`UPDATE carrier_bookings SET last_response_status=$1, updated_at=$2,
        decided_at=CASE WHEN $4 THEN NULL ELSE decided_at END, requested_at=CASE WHEN $4 THEN $2 ELSE requested_at END WHERE id=$3`,
      [amendment ? "amendment_requested" : "update_sent", now, booking.id, answersAsk]);
    await query("UPDATE carrier_bookings SET drift='' WHERE id=$1", [booking.id]); // what was just sent is what the carrier holds (L3)
    await closeCarrierTask(booking.id, `${amendment ? "an amendment" : "an update"} was sent to ${booking.carrier_code}${req.user?.name || req.user?.email ? ` by ${req.user.name || req.user.email}` : ""}`);
    // A note goes to the History only: a DCSA booking has no free-text field to carry it to the carrier.
    const note = String(req.body?.note || "").trim().slice(0, 1000);
    await logEntityEvent('carrier_booking', booking.id, amendment ? 'AMENDMENT_SENT' : 'UPDATE_SENT', null, null, null,
      JSON.stringify({ by: req.user?.name || req.user?.email || "", ...(note ? { note } : {}) }));
    if (amendment) await logEvent(shipment.id, "CARRIER_AMENDMENT_REQUESTED", "carrier_booking", null, booking.carrier_code,
      JSON.stringify({ bookingRef: booking.booking_ref || "", ...(note ? { note } : {}) }), req.user?.name || req.user?.email || "");
    const [row] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [booking.id]);
    const mapped = mapCarrierBooking(row);
    broadcast(shipment.id, { type: "booking_status_changed", booking: mapped });
    return { status: 200, body: { sent, booking: mapped } };
  }
  ctx.sendBookingUpdate = sendBookingUpdate;

  // ─── Changed since sent (the gap review's L3, TKT-KZ33D6, 2026-11-24) ─────────────────────────────────────────────────
  // The DCSA booking request as it would be built now, against the one the carrier holds: the latest request, update or
  // amendment on this booking that wasn't withdrawn or declined (raw_payload = the body exactly as sent). Compared key by key
  // (key order ignored) and named by area. Customs filings have the same kind of check (cargo_snapshot). A fix in how
  // requests are built counts too: the 40RH reefers sent before B1 show their set point as changed. `blockedBy` = what Send
  // update would refuse for (dangerous goods or a door not ready). Stored on carrier_bookings.drift for the Shipments list.
  const DRIFT_AREAS = [
    ["Equipment and cargo", k => k === "requestedEquipments"],
    ["Places and ports", k => ["shipmentLocations", "receiptTypeAtOrigin", "deliveryTypeAtDestination", "cargoMovementTypeAtOrigin", "cargoMovementTypeAtDestination",
      "requestedPreCarriageModeOfTransport", "requestedOnCarriageModeOfTransport"].includes(k)],
    ["Sailing", k => ["vessel", "carrierExportVoyageNumber", "carrierServiceCode", "expectedDepartureDate", "routingReference",
      "expectedDepartureFromPlaceOfReceiptDate"].includes(k)],
    ["Carrier", k => ["carrierCode", "carrierCodeListProvider"].includes(k)],
    ["Parties", k => k === "documentParties"],
    ["Contract or quotation", k => ["serviceContractReference", "contractQuotationReference"].includes(k)],
    ["Payment terms", k => /PaymentTerm|invoicePayableAt/i.test(k)],
    ["Transport document", k => ["transportDocumentTypeCode", "requestedNumberOfTransportDocuments", "placeOfBLIssue", "isPartialLoadAllowed", "customsReferences"].includes(k)],
    ["Declared value", k => /^declaredValue/.test(k)],
    ["Export declaration", k => /ExportDeclaration|exportDeclaration/.test(k)],
    ["Incoterm", k => k === "incoTerms"],
  ];
  const canon = v => JSON.stringify(v ?? null, (k, x) => (x && typeof x === "object" && !Array.isArray(x)
    ? Object.fromEntries(Object.keys(x).sort().map(key => [key, x[key]])) : x));
  // The line's weight too (2026-11-25): a weight change used to show the same text on both sides.
  const equipmentText = b => (b?.requestedEquipments || []).map(e => `${e.units} × ${e.ISOEquipmentCode}${e.activeReeferSettings
    ? ` at ${e.activeReeferSettings.temperatureSetpoint} °C` : ""}${e.cargoGrossWeight?.value ? ` · ${Number(e.cargoGrossWeight.value).toLocaleString("en-US")} kg` : ""}${(e.commodities || []).some(c => c.outerPackaging?.dangerousGoods?.length) ? " (DG)" : ""}`).join(", ");
  const placesText = b => (b?.shipmentLocations || []).map(l => `${l.locationTypeCode} ${l.location?.UNLocationCode || l.location?.locationName || "?"}`).join(", ");
  const sailingText = b => [b?.vessel?.name, b?.carrierExportVoyageNumber, b?.expectedDepartureDate].filter(Boolean).join(" · ");
  async function bookingDrift(shipment, booking) {
    if (!booking?.carrier_booking_request_reference || !["Pending", "Confirmed"].includes(booking.status) || booking.last_response_status === "send_failed") return null;
    const [sent] = await query(`SELECT id, raw_payload, parsed_payload, carrier_payload, created_at, message_type FROM edi_messages WHERE shipment_id=$1 AND direction='out'
      AND message_type IN ('booking_request','booking_update','booking_amendment') AND correlation_id=$2 AND status NOT IN ('withdrawn','declined')
      ORDER BY created_at DESC LIMIT 1`, [shipment.id, booking.correlation_id]);
    let before = null;
    try { before = sent?.raw_payload ? JSON.parse(sent.raw_payload) : null; } catch { before = null; }
    // A request logged before 2026-10-27 kept CargoDesk's summary in raw_payload, not the DCSA body: nothing to compare with.
    if (!before || !Array.isArray(before.requestedEquipments)) return null;
    const integ = await carrierIntegrationFor(booking.carrier_code, "booking");
    if (!integ?.adapter.buildBookingRequest) return null;
    const extras = await dcsaBookingExtras(shipment);
    const now = integ.adapter.buildBookingRequest(shipment, { ...(await bookingRequestPayload(shipment, {})), ...extras });
    // A request built by an earlier version of the message (REQUEST_FORMAT, 2026-11-25) differs from today's build even when the
    // shipment didn't change: CargoDesk now sends more, or the same in another shape. Its first check keeps today's build as the
    // baseline, and the fields whose shape changed (FORMAT_KEYS) are compared with that from then on; the others with what was
    // sent. So only a change to the shipment counts, and an older real change to the sailing or the contract still shows.
    let format = 1;
    try { format = Number(JSON.parse(sent.parsed_payload || "{}").requestFormat) || 1; } catch { format = 1; }
    if (format < REQUEST_FORMAT) {
      let baseline = null;
      try { baseline = booking.drift_baseline ? JSON.parse(booking.drift_baseline) : null; } catch { baseline = null; }
      if (!baseline || baseline.messageId !== sent.id || baseline.format !== REQUEST_FORMAT) {
        baseline = { messageId: sent.id, format: REQUEST_FORMAT, at: new Date().toISOString(), body: now };
        await query("UPDATE carrier_bookings SET drift_baseline=$1 WHERE id=$2", [JSON.stringify(baseline), booking.id]);
      }
      const reshaped = formatKeysSince(format);
      before = { ...before };
      for (const k of reshaped) { if (k in baseline.body) before[k] = baseline.body[k]; else delete before[k]; }
    }
    const keys = [...new Set([...Object.keys(before), ...Object.keys(now)])].filter(k => canon(before[k]) !== canon(now[k]));
    const areas = [];
    for (const k of keys) {
      const label = (DRIFT_AREAS.find(([, test]) => test(k)) || [k])[0];
      if (!areas.some(a => a.area === label)) areas.push({ area: label });
    }
    // A carrier with its own API also receives its own fields (CMA CGM's partner code, vents, the empty's operator…): what it would
    // receive now against what it last received (story TKT-CDKTEN: Send update only when the carrier would receive something new).
    if (!areas.length && integ.adapter.prepareBooking && sent.carrier_payload) {
      let last = null;
      try { last = JSON.parse(sent.carrier_payload); } catch { last = null; }
      const prepared = last ? await integ.adapter.prepareBooking(integ.config, now, await hubInputFor(shipment, integ.adapter, await bookingRequestPayload(shipment, {}))).catch(() => null) : null;
      if (prepared?.ok && (canon(prepared.body) !== canon(last.body) || canon(prepared.query || {}) !== canon(last.query || {})))
        areas.push({ area: `${integ.adapter.carrierName || booking.carrier_code} details` });
    }
    for (const a of areas) {
      if (a.area === "Equipment and cargo") Object.assign(a, { sent: equipmentText(before), now: equipmentText(now) });
      if (a.area === "Places and ports") Object.assign(a, { sent: placesText(before), now: placesText(now) });
      if (a.area === "Sailing") Object.assign(a, { sent: sailingText(before), now: sailingText(now) });
    }
    return { checkedAt: new Date().toISOString(), sentAt: sent.created_at, sentAs: sent.message_type, areas,
      blockedBy: [...extras.dgMissing, ...extras.doorMissing, ...extras.equipmentMissing] };
  }
  async function refreshDrift(shipmentId) {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
    const [booking] = shipment ? await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipmentId]) : [];
    if (!booking) return null;
    const drift = await bookingDrift(shipment, booking).catch(e => { console.error(`Booking drift ${shipmentId}:`, e.message); return null; });
    await query("UPDATE carrier_bookings SET drift=$1 WHERE id=$2", [drift ? JSON.stringify(drift) : "", booking.id]);
    return drift;
  }
  ctx.refreshBookingDrift = refreshDrift;

  // GET: checks now and keeps the answer (Carrier Booking's pages). → { checked, areas, sentAt, sentAs, blockedBy } or { checked:false }.
  app.get("/api/shipments/:id/carrier-booking/drift", auth(), async (req, res) => {
    const drift = await refreshDrift(req.params.id);
    ok(res, drift ? { checked: true, ...drift } : { checked: false });
  });

  // Every open booking every 30 minutes, so the Shipments list knows which bookings no longer match their shipment; admin
  // trigger POST /api/carrier-bookings/drift-sweep (Test Tools, tests).
  async function runBookingDriftSweep() {
    const rows = await query(`SELECT cb.shipment_id FROM carrier_bookings cb JOIN shipments s ON s.id = cb.shipment_id
      WHERE cb.status IN ('Pending','Confirmed') AND COALESCE(cb.carrier_booking_request_reference,'') <> ''
        AND COALESCE(s.status,'') NOT IN ('Cancelled','Completed') AND COALESCE(s.imported_from,'') = '' LIMIT 500`);
    let changed = 0;
    for (const r of rows) { const d = await refreshDrift(r.shipment_id); if (d?.areas?.length) changed++; }
    return { checked: rows.length, changed };
  }
  const driftTimer = setInterval(() => { runBookingDriftSweep().catch(e => console.error("Booking drift sweep failed:", e.message)); }, 30 * 60000);
  driftTimer.unref?.();
  app.post("/api/carrier-bookings/drift-sweep", requireRole(["admin"]), async (req, res) => ok(res, await runBookingDriftSweep()));

  // ─── Withdraw an amendment the carrier hasn't answered (the gap review's L5, TKT-76QDJ9, 2026-11-24) ─────────────────
  // DCSA Booking 2.0 UseCase 9: PATCH amendedBookingStatus AMENDMENT_CANCELLED under the carrier's booking number, only while
  // the amendment is AMENDMENT_RECEIVED. The booking stays confirmed as it was; the withdrawn amendment's message is marked
  // `withdrawn`, so Requested vs Carrier and the change-since-sent check go back to the request before it. The carrier
  // answers AMENDMENT_CANCELLED (applyCarrierState: amendment_cancelled). Same people as Send update.
  app.post("/api/shipments/:id/carrier-booking/withdraw-amendment", write, async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, shipment, 'export')) return;
    const [booking] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipment.id]);
    let state = {};
    try { state = booking?.carrier_state ? JSON.parse(booking.carrier_state) : {}; } catch { state = {}; }
    if (!booking || booking.status !== "Confirmed" || state.amendedBookingStatus !== "AMENDMENT_RECEIVED")
      return err(res, "There's no amendment waiting at the carrier to withdraw", 409);
    const integ = await carrierIntegrationFor(booking.carrier_code, "booking");
    if (!integ?.adapter.cancelAmendment) return err(res, `No active booking integration for ${booking.carrier_code}`, 409);
    const reason = String(req.body?.reason || "").trim().slice(0, 1000);
    const result = await integ.adapter.cancelAmendment(integ.config, carrierRefOf(booking), { reason });
    if (!result.ok && result.unsupported) return err(res, result.error, 409);
    // Every carrier call tells the connection's health; a failure is kept under a reference (story TKT-CDKTEN; the pre-release
    // audit of 2026-12-03 found this one left out).
    const connWd = { integ, carrierCode: booking.carrier_code, operation: "amendment-withdrawal", area: "booking", shipmentId: shipment.id,
      bookingId: booking.id, user: req.user?.name || req.user?.email || "" };
    if (!result.ok) {
      const connectionError = await ctx.carrierConnections.failed({ ...connWd, result, request: `PATCH booking ${carrierRefOf(booking)} (amendment withdrawal)` });
      return res.status(502).json({ connectionError, error: connectionError
        ? `${connectionError.title}${connectionError.words ? ` (${connectionError.words})` : ""}. ${connectionError.fix} Reference ${connectionError.ref}.`
        : `${booking.carrier_code} did not accept the withdrawal (${result.error}). Nothing was changed — try again.` });
    }
    await ctx.carrierConnections.worked(connWd);
    const [amendmentMsg] = await query(`SELECT id FROM edi_messages WHERE shipment_id=$1 AND direction='out' AND message_type='booking_amendment'
      AND correlation_id=$2 AND status <> 'withdrawn' ORDER BY created_at DESC LIMIT 1`, [shipment.id, booking.correlation_id]);
    if (amendmentMsg) await query("UPDATE edi_messages SET status='withdrawn' WHERE id=$1", [amendmentMsg.id]);
    const sent = await recordOutbound(shipment, booking, "booking_amendment_cancellation", result.body || { amendedBookingStatus: "AMENDMENT_CANCELLED" });
    const now = new Date().toISOString();
    await query("UPDATE carrier_bookings SET last_response_status='amendment_withdrawn', drift='', updated_at=$1 WHERE id=$2", [now, booking.id]);
    const by = req.user?.name || req.user?.email || "";
    await logEntityEvent('carrier_booking', booking.id, 'AMENDMENT_WITHDRAWN', null, null, null, JSON.stringify({ by, ...(reason ? { reason } : {}) }));
    await logEvent(shipment.id, "CARRIER_AMENDMENT_WITHDRAWN", "carrier_booking", null, booking.carrier_code,
      JSON.stringify({ bookingRef: booking.booking_ref || "", ...(reason ? { reason } : {}) }), by);
    const [row] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [booking.id]);
    const mapped = mapCarrierBooking(row);
    broadcast(shipment.id, { type: "booking_status_changed", booking: mapped });
    ok(res, { sent, booking: mapped });
  });

  // ─── Requested (A) vs Carrier (B) (agreed 2026-10-21) ─────────────────────────────────────────
  // Column A is the request the carrier answered (the latest outbound request, update or amendment on
  // this booking), column B the carrier's DCSA confirmation; lib/carrier-confirmation.js builds the rows.
  app.get("/api/shipments/:id/carrier-booking/comparison", auth(), async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    const [booking] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipment.id]);
    let dcsa = null;
    try { dcsa = booking?.carrier_confirmation ? JSON.parse(booking.carrier_confirmation) : null; } catch { dcsa = null; }
    // Confirmed before the confirmation was kept (2026-10-21): ask the carrier once and keep it.
    if (!dcsa && booking?.status === "Confirmed" && booking.carrier_booking_request_reference) {
      const fetched = (await confirmationChanges(booking, null)).dcsa;
      if (fetched && Array.isArray(fetched.transportPlan)) {
        dcsa = fetched;
        await query("UPDATE carrier_bookings SET carrier_confirmation=$1, confirmed_teu=$3 WHERE id=$2", [JSON.stringify(dcsa), booking.id, confirmedTeuOf(dcsa)]);
        if (ctx.haulage) await ctx.haulage.fillCutOffs(shipment.id, dcsa, booking.carrier_code || "Carrier").catch(e => console.error("Cut-offs:", e.message));
      }
    }
    if (!dcsa) return ok(res, { available: false });
    // A withdrawn amendment (L5) is no longer what the carrier holds: the request before it is.
    const [out] = await query(`SELECT raw_payload, parsed_payload, created_at FROM edi_messages WHERE shipment_id=$1 AND direction='out'
      AND message_type IN ('booking_request','booking_update','booking_amendment') AND correlation_id=$2 AND status NOT IN ('withdrawn','declined')
      ORDER BY created_at DESC LIMIT 1`,
      [shipment.id, booking.correlation_id]);
    // CargoDesk's summary of the request: parsed_payload since 2026-10-27 (raw_payload is the DCSA body
    // as sent); before that, raw_payload held the summary.
    let request = {};
    try { request = JSON.parse(out?.parsed_payload || out?.raw_payload || "{}"); } catch { request = {}; }
    // The spot offer the shipment is priced on, for the carrier's charges (SPOT rates, 2026-10-21).
    const spot = shipment.spot_offer_id ? await ctx.spotOffers.get(shipment.spot_offer_id) : null;
    const rows = comparisonRows(request, dcsa, { requestedEta: booking.requested_eta || "", carrierCode: booking.carrier_code, bookingRef: booking.booking_ref,
      offerLines: spot?.carrierCode === booking.carrier_code ? spot.lines : null });
    ok(res, {
      available: true, status: booking.status, carrierCode: booking.carrier_code, bookingRef: dcsa.carrierBookingReference || booking.booking_ref || "",
      requestedAt: out?.created_at || booking.requested_at, confirmedAt: booking.confirmed_at || booking.decided_at,
      feedback: (dcsa.feedbacks || []).map(f => f.message).filter(Boolean),
      changeCount: rows.filter(r => r.kind === "changed").length, withChanges: !!(booking.changed_fields && booking.changed_fields !== "[]"),
      accepted: booking.changes_accepted_at ? { at: booking.changes_accepted_at, by: booking.changes_accepted_by || "" } : null,
      legs: planLegs(dcsa), rows,
    });
  });

  // Accept the carrier's version: its confirmed sailing (every leg), vessel, dates and cut-offs go on
  // the shipment (lib/booking-escalations.js acceptCarrierChanges). OCC/BK of the export side, admin, operator.
  app.post("/api/shipments/:id/carrier-booking/accept-changes", write, async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, shipment, 'export')) return;
    const [booking] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipment.id]);
    if (!booking) return err(res, "There's no carrier booking to accept", 409);
    const r = await ctx.bookingEscalations.acceptCarrierChanges(shipment, booking, req.user);
    if (r.error) return err(res, r.error, r.status || 400);
    const [row] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [booking.id]);
    const mapped = mapCarrierBooking(row);
    broadcast(shipment.id, { type: "booking_status_changed", booking: mapped });
    ok(res, { ...r, booking: mapped });
  });

  // ─── Polling the carrier (TKT-KG4E49, 2026-10-09) ────────────────────────────────────────────
  // DCSA answers by notification or by poll; a lost notification used to leave a booking Pending
  // for good. pollCarrierBooking asks the carrier (GET /v2/bookings/{ref}) and applies the answer
  // exactly as a notification would — "Check status now" on the Carrier Booking page, and a sweep
  // every CARRIER_POLL_MINUTES for bookings sent through an integration that haven't been heard
  // from for that long.
  async function pollCarrierBooking(shipment, booking) {
    const integ = await carrierIntegrationFor(booking.carrier_code, "booking");
    if (!integ?.adapter.getBookingStatus) return { ok: false, status: 409, error: `No active booking integration for ${booking.carrier_code}` };
    const result = await integ.adapter.getBookingStatus(integ.config, carrierRefOf(booking), { status: await hubStatusFor(booking) });
    // Every status check tells the connection's health; a failure is kept under a reference (story TKT-CDKTEN).
    const conn = { integ, carrierCode: booking.carrier_code, operation: "status-check", area: "booking", shipmentId: shipment.id, bookingId: booking.id };
    if (!result.ok) {
      const connectionError = await ctx.carrierConnections.failed({ ...conn, result, request: `GET booking ${carrierRefOf(booking)}` });
      return { ok: false, status: 502, error: `${booking.carrier_code} could not be asked (${result.error})`, connectionError };
    }
    const applied = await applyCarrierState(shipment, booking, result.state, { source: "poll", raw: result.raw, simulated: !!integ.row.is_simulator,
      carrierRaw: result.carrierRaw || null, carrierFormat: result.carrierFormat || "" });
    // A request that timed out, kept under our own reference while the carrier is searched for it (CMA CGM), stays unsettled
    // until its booking is found: the check worked, but the request's fate is still open.
    const [fresh] = await query("SELECT carrier_booking_request_reference, booking_ref FROM carrier_bookings WHERE id=$1", [booking.id]);
    const stillLooking = String(fresh?.carrier_booking_request_reference || "").startsWith("cma-ecr:") && !fresh?.booking_ref && !!(await timedOutRequest(shipment.id));
    await ctx.carrierConnections.worked(stillLooking ? { ...conn, shipmentId: null } : conn);
    return { ok: true, ...applied };
  }

  ctx.pollCarrierBooking = pollCarrierBooking; // the demo CMA CGM's Test Tools decisions poll at once (routes/cma-simulator.js)

  // ─── Before sending, for a carrier with its own API (the CarrierBooking API Hub, 2026-11-27) ─────────────────────────────
  // The booking request as it would go now, checked the way Send checks it, without sending: the DCSA side (what DCSA or
  // CargoDesk would refuse) and, for a connector with its own API, the carrier's (its look-ups and rules: `problems` refuse the
  // send; `warnings` name the DCSA values it can't take) and the request it would receive. The research document: "the
  // operator sees the list before sending". → { connector, dcsaProblems, problems, warnings, carrierRequest, extension }
  app.get("/api/shipments/:id/carrier-booking/preview", auth(), async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    const integ = shipment.carrier_code ? await carrierIntegrationFor(shipment.carrier_code, "booking") : null;
    if (!integ) return ok(res, { connector: null, dcsaProblems: [`No booking connection for ${shipment.carrier_code || "the shipment's carrier"}`], problems: [], warnings: [] });
    const requestPayload = await bookingRequestPayload(shipment, {});
    const extras = await dcsaBookingExtras(shipment);
    const dcsaProblems = [...extras.dgMissing.map(x => `dangerous goods: ${x}`), ...extras.equipmentMissing, ...extras.doorMissing];
    const dcsaPayload = integ.adapter.buildBookingRequest(shipment, { ...requestPayload, ...extras });
    const check = validateOutbound("bkg", "post", "/v2/bookings", dcsaPayload);
    if (!check.ok) dcsaProblems.push(`DCSA Booking ${specVersion("bkg")}: ${errorsText(check.errors, 3)}`);
    dcsaProblems.push(...(integ.adapter.bookingConditionProblems ? integ.adapter.bookingConditionProblems(dcsaPayload) : []));
    const connector = { adapterKey: integ.row.adapter_key, carrierName: integ.adapter.carrierName || "", demo: !!integ.row.is_simulator,
      ownApi: !!integ.adapter.prepareBooking };
    // dcsaRequest: the DCSA booking as it would go (H8: "Before you send" shows it beside what the carrier receives).
    if (!integ.adapter.prepareBooking || dcsaProblems.length) return ok(res, { connector, dcsaProblems, problems: [], warnings: [], bookingWarnings: extras.bookingWarnings, dcsaRequest: dcsaPayload });
    const prepared = await integ.adapter.prepareBooking(integ.config, dcsaPayload, await hubInputFor(shipment, integ.adapter, requestPayload));
    ok(res, { connector, dcsaProblems, problems: prepared.problems, warnings: prepared.warnings, bookingWarnings: extras.bookingWarnings,
      carrierRequest: prepared.ok ? { query: prepared.query, body: prepared.body } : null, extension: prepared.extension, dcsaRequest: dcsaPayload });
  });

  app.post("/api/shipments/:id/carrier-booking/check-status", write, async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    const [booking] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipment.id]);
    if (!booking || !booking.carrier_booking_request_reference)
      return err(res, "This booking wasn't sent through a carrier integration, so there's nothing to ask the carrier", 409);
    const r = await pollCarrierBooking(shipment, booking);
    if (!r.ok) return err(res, r.error, r.status);
    ok(res, { changed: r.changed, booking: r.booking, message: r.message });
  });

  const CARRIER_POLL_MINUTES = 15;
  async function runCarrierBookingPollSweep({ olderThanMinutes = CARRIER_POLL_MINUTES } = {}) {
    if ((await getSettings()).api_carrier_integrations_enabled === 'false') return { polled: 0, changed: 0, failed: 0 };
    const cutoff = new Date(Date.now() - olderThanMinutes * 60000).toISOString();
    const rows = await query(`
      SELECT cb.* FROM carrier_bookings cb
      JOIN carrier_integrations ci ON ci.carrier_code = cb.carrier_code AND ci.is_active = TRUE
      WHERE cb.status IN ('Pending','Confirmed') AND COALESCE(cb.carrier_booking_request_reference, '') <> ''
        AND COALESCE(cb.carrier_state, '') NOT LIKE '%"bookingStatus":"COMPLETED"%'
        AND (cb.carrier_state_at IS NULL OR cb.carrier_state_at <= $1)
        AND NOT EXISTS (SELECT 1 FROM shipments s WHERE s.id = cb.shipment_id AND COALESCE(s.imported_from,'') <> '')`, [cutoff]);
    const summary = { polled: 0, changed: 0, failed: 0 };
    for (const booking of rows) {
      const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [booking.shipment_id]);
      if (!shipment) continue;
      const r = await pollCarrierBooking(shipment, booking).catch(e => ({ ok: false, error: e.message }));
      if (!r.ok) { summary.failed++; if (r.status !== 409) console.warn(`Carrier booking poll ${booking.id}:`, r.error); continue; }
      summary.polled++;
      if (r.changed) summary.changed++;
    }
    return summary;
  }
  ctx.runCarrierBookingPollSweep = runCarrierBookingPollSweep;
  const pollTimer = setInterval(() => { runCarrierBookingPollSweep().catch(e => console.error("Carrier booking poll sweep failed:", e.message)); },
    CARRIER_POLL_MINUTES * 60000);
  pollTimer.unref?.();

  // Admin trigger for the same sweep (Test Tools / tests), every waiting booking regardless of age.
  app.post("/api/carrier-bookings/poll-sweep", requireRole(["admin"]), async (req, res) => {
    ok(res, await runCarrierBookingPollSweep({ olderThanMinutes: 0 }));
  });

  // TKT-LAK8P4 — booking-to-B/L traceability. Only ever touches the current live
  // carrier_bookings row (shipment_id is UNIQUE on that table) — an archived/superseded
  // row is read-only history, same convention CarrierBookingsTable.jsx already enforces
  // in its own UI. documentId: null clears the link.
  app.patch("/api/shipments/:id/carrier-booking/link-bl-document", write, async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, shipment, 'export')) return;
    const { documentId = null } = req.body || {};

    const [booking] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipment.id]);
    if (!booking) return err(res, "This shipment has no booking to link a B/L to", 404);

    if (documentId) {
      const [doc] = await query("SELECT * FROM shipment_documents WHERE id=$1", [documentId]);
      if (!doc || doc.shipment_id !== shipment.id) return err(res, "Document not found on this shipment", 404);
      // The booking is the carrier's, so its B/L is the carrier's own: the Master (TKT-C7EBU3 gap G22).
      // A House B/L linked before stays linked until it is changed.
      if (doc.doc_type !== "MB01" && !(doc.doc_type === "BL01" && doc.id === booking.bl_document_id))
        return err(res, "Link the carrier's Master Bill of Lading (MB01): the House B/L (BL01) is CargoDesk's own, not the carrier's", 400);
    }

    const now = new Date().toISOString();
    await query("UPDATE carrier_bookings SET bl_document_id=$1, updated_at=$2 WHERE id=$3",
      [documentId, now, booking.id]);
    const [updated] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [booking.id]);
    await logEntityEvent('carrier_booking', booking.id, documentId ? 'BL_LINKED' : 'BL_UNLINKED', null, null, null,
      JSON.stringify({ documentId }));

    const mapped = mapCarrierBooking(updated);
    broadcast(shipment.id, { type: "booking_status_changed", booking: mapped });
    ok(res, mapped);
  });
};
