"use strict";
const { configOf } = require("../lib/carrier-integrations/auth");

// Inbound carrier webhook receiver (Epic TKT-KG4E49, story 4) — DCSA's Booking API is
// asynchronous by design (a 202 Accepted response, then a later callback to a notification
// endpoint, or a poll). This is the single shared entry point regardless of how many carrier
// integrations end up configured — a second or third carrier never needs a second or third
// webhook route, only a new carrier_integrations row.
//
// The built-in DCSA carrier simulator (lib/dcsa-simulator, DCSA-everywhere phase 1) notifies through
// here too, under its reserved integration id "dcsa-simulator", signed with its own secret — so a
// simulated booking takes exactly the path a real carrier's does.
//
// Every notification must be a valid DCSA Booking 2.0 BookingNotification (lib/dcsa/validate.js);
// anything else is refused with 400 before it can touch a booking.
//
// Requires the exact raw request bytes for signature verification — server.js registers
// express.raw({type:"*/*"}) scoped to this path ahead of the global express.json() parser, so
// req.body here is a Buffer, not an already-parsed object.

const { validateRequest, errorsText, specVersion } = require("../lib/dcsa/validate");

module.exports = function carrierWebhooksRoutes(app, ctx) {
  // One booking notification at a time per booking (2026-12-08, found by tests/shipment-put-back.test.js after C2 changed the
  // timing): two notifications applied at once could both pass the out-of-order check below (it reads the time the last one
  // stored, and that is stored after applying), so a late "amendment received" overwrote the "amendment confirmed" applied a
  // moment before, and the put-back waiting for it never heard. Each one now waits for the one before it on the same booking,
  // then checks and applies on a fresh read. In-process: enough for the monolith's single process.
  const lanes = new Map();
  const inLane = (key, fn) => {
    const run = (lanes.get(key) || Promise.resolve()).then(fn, fn);
    const tail = run.catch(() => {});
    lanes.set(key, tail);
    tail.then(() => { if (lanes.get(key) === tail) lanes.delete(key); });
    return run;
  };
  const { query, ok, err, getCarrierAdapter, getSettings, dcsaSimulator } = ctx;

  // A booking waiting to hear from the carrier after its request timed out, matched by our reference in the carrier's booking.
  async function adoptTimedOut(reqRef, carrierCode) {
    const waiting = await query(`SELECT cb.* FROM carrier_bookings cb WHERE cb.status='Pending' AND cb.last_response_status='send_unknown'
      AND COALESCE(cb.carrier_booking_request_reference, '') = '' ${carrierCode ? "AND cb.carrier_code=$1" : ""} ORDER BY cb.updated_at DESC LIMIT 20`,
      carrierCode ? [carrierCode] : []);
    for (const b of waiting) {
      const integ = await ctx.carrierIntegrationFor(b.carrier_code, "booking");
      if (!integ?.adapter?.getBookingStatus || integ.adapter.prepareBooking) continue;
      const got = await integ.adapter.getBookingStatus(integ.config, reqRef).catch(() => null);
      const refs = Array.isArray(got?.raw?.references) ? got.raw.references : [];
      if (!got?.ok || !refs.some(r => r.type === "CR" && r.value === b.shipment_id)) continue;
      const now = new Date().toISOString();
      await query("UPDATE carrier_bookings SET carrier_booking_request_reference=$1, last_response_status='received', carrier_state_at=$2, updated_at=$2 WHERE id=$3", [reqRef, now, b.id]);
      await query(`UPDATE carrier_call_errors SET resolved_at=$1, resolved_how='the carrier had it: matched by our reference' WHERE shipment_id=$2 AND area='booking'
        AND operation='booking-request' AND received='maybe' AND resolved_at IS NULL`, [now, b.shipment_id]);
      await ctx.logEvent?.(b.shipment_id, "CARRIER_REQUEST_FOUND", "carrier_booking", null, reqRef,
        JSON.stringify({ reason: `${b.carrier_code} had the request that timed out: matched by our reference` }), "CargoDesk").catch(() => null);
      return (await query("SELECT * FROM carrier_bookings WHERE id=$1", [b.id]))[0];
    }
    return null;
  }

  // ─── Pushes from a carrier's DCSA publisher (2026-10-28) ────────────────────────
  // Track & Trace 3.0 events, Arrival Notice 1.0 notices and notifications, Port Call 2.0 events: signed
  // like the notifications, checked against the standard's own request schema, answered 200 with the
  // spec's { feedbackElements } (errors too: `error` is kept for CargoDesk's own tools).
  //   spec, specPath — the standard and the spec's path for the request; capability — the simulator's;
  //   list — the property holding the items; handle(items, { carrierCode, simulated, integration, adapter, config })
  //   → { feedbackElements }.
  async function signedPush(req, res, { spec, specPath, capability, list, label, handle }) {
    res.setHeader("API-Version", specVersion(spec));
    const fail = (message, status) => res.status(status).json({ error: message, feedbackElements: [{ severity: "ERROR", message }] });
    const simulated = req.params.integrationId === dcsaSimulator.INTEGRATION_ID;
    let integration, config;
    if (simulated) {
      if (!(await dcsaSimulator.allowed())) return fail("Integration not found or inactive", 404);
      ({ row: integration, config } = dcsaSimulator.integration("", capability));
    } else {
      if ((await getSettings()).api_carrier_integrations_enabled === 'false') return fail("Carrier integrations are currently disabled", 503);
      [integration] = await query("SELECT * FROM carrier_integrations WHERE id=$1 AND is_active=TRUE", [req.params.integrationId]);
      if (!integration) return fail("Integration not found or inactive", 404);
      config = configOf(integration);
    }
    const adapter = getCarrierAdapter(integration.adapter_key);
    if (!adapter) return fail("No adapter registered for this integration", 500);
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
    if (!adapter.verifyCallback(rawBody, req.headers, config)) return fail("Invalid or missing webhook signature", 401);
    let body;
    try { body = JSON.parse(rawBody.toString("utf8")); } catch { return fail("Malformed body — expected valid JSON", 400); }
    const valid = validateRequest(spec, "post", specPath, body);
    if (!valid.ok || !Array.isArray(body?.[list])) return fail(`Not a valid DCSA ${label} ${specVersion(spec)}: ${valid.ok ? `no ${list}` : errorsText(valid.errors, 4)}`, 400);
    const r = await handle(body[list], { carrierCode: simulated ? "" : integration.carrier_code, simulated, integration, adapter, config });
    res.status(200).json({ feedbackElements: r.feedbackElements || [] });
  }

  // Track & Trace 3.0: each event goes to the shipments it is about (lib/track-trace.js shipmentsFor) and is
  // applied as a pulled one would be; one WARN per event that matched no shipment.
  app.post("/api/carrier-webhooks/:integrationId/events", (req, res) => signedPush(req, res, {
    spec: "tnt", specPath: "/events", capability: "tracking", list: "events", label: "Track & Trace event list",
    handle: (events, o) => ctx.trackTrace.receive(events, o) }));

  // Arrival Notice 1.0 (phase 8): the notices themselves, each to the shipment whose Master or House B/L it
  // names (lib/arrival-notices.js) …
  app.post("/api/carrier-webhooks/:integrationId/arrival-notices", (req, res) => signedPush(req, res, {
    spec: "an", specPath: "/arrival-notices", capability: "arrival-notice", list: "arrivalNotices", label: "Arrival Notice list",
    handle: (notices, o) => ctx.arrivalNotices.receive(notices, { ...o, source: "push" }) }));
  // … or lightweight notifications naming the B/L: CargoDesk asks the publisher for the notices.
  app.post("/api/carrier-webhooks/:integrationId/arrival-notice-notifications", (req, res) => signedPush(req, res, {
    spec: "an", specPath: "/arrival-notice-notifications", capability: "arrival-notice", list: "arrivalNoticeNotifications",
    label: "Arrival Notice notification list",
    handle: async (notifications, o) => {
      const refs = [...new Set(notifications.map(n => n.transportDocumentReference).filter(Boolean))];
      const got = o.adapter.getArrivalNotices ? await o.adapter.getArrivalNotices(o.config, { transportDocumentReferences: refs }) : null;
      if (!got?.ok) return { feedbackElements: [{ severity: "WARN", message: `CargoDesk couldn't read the arrival notices for ${refs.join(", ")} (${got?.error || "no Arrival Notice API"})` }] };
      return ctx.arrivalNotices.receive(got.arrivalNotices, { ...o, source: "notification" });
    } }));

  // Port Call 2.0 (phase 8): timestamps of the vessel's call (arrival, departure at berth), a vessel-time
  // source next to the carrier's schedule (lib/port-calls.js). Its own path: Port Call's POST /events is
  // not Track & Trace's.
  app.post("/api/carrier-webhooks/:integrationId/port-call/events", (req, res) => signedPush(req, res, {
    spec: "portCall", specPath: "/events", capability: "port-call", list: "events", label: "Port Call event list",
    handle: (events, o) => ctx.portCalls.receive(events, o) }));

  app.post("/api/carrier-webhooks/:integrationId", async (req, res) => {
    const simulated = req.params.integrationId === dcsaSimulator.INTEGRATION_ID;

    let integration, config;
    if (simulated) {
      if (!(await dcsaSimulator.allowed())) return err(res, "Integration not found or inactive", 404);
      ({ row: integration, config } = dcsaSimulator.integration("", "booking"));
    } else {
      // Master safety-net toggle (api_carrier_integrations_enabled) — a real kill switch means an
      // already-in-flight carrier callback stops being processed too, not just new outbound
      // requests; a carrier that retries its callback will resend it once the feature is re-enabled.
      if ((await getSettings()).api_carrier_integrations_enabled === 'false')
        return err(res, "Carrier integrations are currently disabled", 503);
      [integration] = await query("SELECT * FROM carrier_integrations WHERE id=$1 AND is_active=TRUE", [req.params.integrationId]);
      if (!integration) return err(res, "Integration not found or inactive", 404);
      config = configOf(integration);
    }

    const adapter = getCarrierAdapter(integration.adapter_key);
    if (!adapter) return err(res, "No adapter registered for this integration", 500);

    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
    if (!adapter.verifyCallback(rawBody, req.headers, config))
      return err(res, "Invalid or missing webhook signature", 401);

    let parsedBody;
    try { parsedBody = JSON.parse(rawBody.toString("utf8")); }
    catch { return err(res, "Malformed webhook body — expected valid JSON", 400); }

    // Shipping Instructions 3.0 notifications (2026-10-27) arrive at the same address; the CloudEvent
    // type tells them apart. DCSA answers them 204.
    if (parsedBody?.type === "org.dcsa.shipping-instructions.v3") {
      const validSi = validateRequest("ebl", "post", "/v3/shipping-instructions-notifications", parsedBody);
      if (!validSi.ok) return err(res, `Not a valid DCSA Shipping Instructions ${specVersion("ebl")} notification: ${errorsText(validSi.errors, 4)}`, 400);
      const state = adapter.parseShippingInstructionsNotification(parsedBody);
      // shippingInstructionsReference and/or transportDocumentReference (the spec requires one of them).
      const scope = simulated ? "is_mock=TRUE" : "carrier_code=$2", p = v => (simulated ? [v] : [v, integration.carrier_code]);
      let [si] = state.shippingInstructionsReference ? await query(`SELECT * FROM shipping_instructions WHERE si_reference=$1 AND ${scope}`, p(state.shippingInstructionsReference)) : [];
      if (!si && state.transportDocumentReference) [si] = await query(`SELECT * FROM shipping_instructions WHERE transport_document_reference=$1 AND ${scope}`, p(state.transportDocumentReference));
      if (!si && state.transportDocumentReference) [si] = await query(`SELECT si.* FROM shipping_instructions si JOIN transport_documents t ON t.shipment_id = si.shipment_id
        AND t.role='MASTER' AND t.reference=$1 WHERE si.${scope}`, p(state.transportDocumentReference));
      if (!si) return err(res, "No Shipping Instructions sent through this integration match this reference", 404);
      await ctx.applyShippingInstructionsState(si, state, { source: "callback", raw: parsedBody, simulated });
      return res.status(204).end();
    }
    // The carrier's transport document (the Master B/L, 2026-10-28): matched by the Shipping Instructions
    // it was drafted from, or by its own reference once CargoDesk holds it.
    if (parsedBody?.type === "org.dcsa.transport-document.v3") {
      const validTd = validateRequest("ebl", "post", "/v3/transport-document-notifications", parsedBody);
      if (!validTd.ok) return err(res, `Not a valid DCSA Transport Document ${specVersion("ebl")} notification: ${errorsText(validTd.errors, 4)}`, 400);
      const state = adapter.parseTransportDocumentNotification(parsedBody);
      const scope = simulated ? "si.is_mock=TRUE" : "si.carrier_code=$2";
      const params = ref => simulated ? [ref] : [ref, integration.carrier_code];
      const bySi = async ref => ref ? (await query(`SELECT si.* FROM shipping_instructions si WHERE si.si_reference=$1 AND ${scope}`, params(ref)))[0] : null;
      let document = state.document;
      // By the instructions it names; by the reference the carrier gave them for it; by the record CargoDesk
      // already holds; and, for a first notification that names only the document (as the spec's own examples
      // do), by reading the document from the carrier: it says which instructions it was drafted from.
      let si = await bySi(state.shippingInstructionsReference);
      if (!si && state.transportDocumentReference) [si] = await query(`SELECT si.* FROM shipping_instructions si WHERE si.transport_document_reference=$1 AND ${scope}`,
        params(state.transportDocumentReference));
      if (!si && state.transportDocumentReference) [si] = await query(`SELECT si.* FROM shipping_instructions si JOIN transport_documents t ON t.shipment_id = si.shipment_id
        AND t.role='MASTER' AND t.reference=$1 WHERE ${scope}`, params(state.transportDocumentReference));
      if (!si && state.transportDocumentReference && adapter.getTransportDocument) {
        const got = await adapter.getTransportDocument(config, state.transportDocumentReference);
        if (got.ok) { document = got.document; si = await bySi(got.state.shippingInstructionsReference); }
      }
      if (!si) return err(res, "No Shipping Instructions sent through this integration match this transport document", 404);
      const r = await ctx.applyTransportDocumentState(si, state, { document, source: "callback", raw: parsedBody, simulated });
      if (r.error) return err(res, r.error, 400);
      return res.status(204).end();
    }

    const valid = validateRequest("bkg", "post", "/v2/booking-notifications", parsedBody);
    if (!valid.ok) return err(res, `Not a valid DCSA Booking ${specVersion("bkg")} notification: ${errorsText(valid.errors, 4)}`, 400);

    // The state is under `data` (parseCallback). It names the booking by its request reference
    // and/or the carrier's booking number — after confirmation a carrier may send only the latter —
    // so either matches: within this integration's carrier, or for the simulator among the bookings
    // it issued (its request references start with SIM-, whatever the carrier).
    const response = adapter.parseCallback(parsedBody);
    const { carrierBookingRequestReference: reqRef, carrierBookingReference: carrierRef } = response.state;
    if (!reqRef && !carrierRef)
      return err(res, "Callback carries neither a carrierBookingRequestReference nor a carrierBookingReference to correlate against", 400);

    let [booking] = simulated
      ? await query(
          `SELECT * FROM carrier_bookings WHERE COALESCE(carrier_booking_request_reference, '') LIKE 'SIM-%'
             AND (carrier_booking_request_reference=$1 OR ($2 <> '' AND booking_ref=$2))
           ORDER BY updated_at DESC LIMIT 1`, [reqRef || "", carrierRef || ""])
      : await query(
          `SELECT * FROM carrier_bookings WHERE carrier_code=$1 AND COALESCE(carrier_booking_request_reference, '') <> ''
             AND (carrier_booking_request_reference=$2 OR ($3 <> '' AND booking_ref=$3))
           ORDER BY updated_at DESC LIMIT 1`, [integration.carrier_code, reqRef || "", carrierRef || ""]);
    // A request that timed out (B5, story TKT-CDKTEN): CargoDesk never got the carrier's reference, so this one is unknown. The
    // carrier's booking under it is read (DCSA GET /v2/bookings/{ref}); it carries our own reference (CR = the shipment), which
    // names the booking waiting to hear from the carrier. Nothing is adopted on a guess.
    if (!booking && reqRef) booking = await adoptTimedOut(reqRef, simulated ? null : integration.carrier_code);
    if (!booking) return err(res, "No booking sent through this integration matches this reference", 404);

    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [booking.shipment_id]);
    if (!shipment) return err(res, "Shipment not found for this booking", 404);

    // Notifications can arrive out of order: one older than the newest applied (by its CloudEvent `time`) is acknowledged and
    // ignored, so a late "cancellation received" never undoes a "cancellation confirmed" (2026-12-01). In turn per booking, on
    // the booking as it is now (see inLane).
    const eventTime = (() => { const t = Date.parse(parsedBody?.time || ""); return Number.isFinite(t) ? new Date(t).toISOString() : ""; })();
    await inLane(booking.id, async () => {
      const [now] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [booking.id]);
      if (!now) return err(res, "No booking sent through this integration matches this reference", 404);
      if (eventTime && now.carrier_event_time && eventTime < now.carrier_event_time)
        return ok(res, { received: "an older notification than the state already applied: ignored", stale: true }, 200);
      // routes/edi.js applyCarrierState — the same handling a poll gets; a repeated notification
      // records nothing new (changed: false).
      const { message, booking: updatedBooking, changed } = await ctx.applyCarrierState(shipment, now, response.state,
        { source: "callback", raw: parsedBody, simulated });
      if (eventTime) await query("UPDATE carrier_bookings SET carrier_event_time=$1 WHERE id=$2 AND (carrier_event_time='' OR carrier_event_time < $1)", [eventTime, booking.id]);
      ok(res, { received: message, booking: updatedBooking, changed }, 201);
    });
  });
};
