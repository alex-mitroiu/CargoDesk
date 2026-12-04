/**
 * Multi-Carrier Integration Framework — DCSA Standard (Epic TKT-KG4E49, stories 1-5)
 *
 * Exercises the real dcsa-bkg-v2 adapter's pure functions directly, then its actual fetch()
 * calls against a local mock HTTP server standing in for a carrier's real sandbox (no real
 * Hapag-Lloyd credentials needed — Story 6, the real sandbox signup, is a separate business/ops
 * action), plus the full booking-request -> carrier_integrations lookup -> webhook callback ->
 * applyBookingResponse plumbing, and the fallback-must-be-invisible guarantee for any carrier
 * with no active integration.
 *
 * Usage:
 *   node tests/carrier-integrations.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import http from "node:http";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureOffices } from "./helpers/offices.mjs";
import { addContainer } from "./helpers/dcsa-sim.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dcsaAdapter = (await import(pathToFileURL(path.join(__dirname, "..", "lib", "carrier-integrations", "dcsa-bkg-v2.js")).href)).default;
const doors = (await import(pathToFileURL(path.join(__dirname, "..", "lib", "booking-doors.js")).href)).default;

const BASE_HOST = "localhost";
const BASE_PORT = 3001;
let passed = 0;
let failed = 0;

function request(method, urlPath, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body ? (Buffer.isBuffer(body) ? body : JSON.stringify(body)) : null;
    const headers = {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(payload && { "Content-Length": Buffer.byteLength(payload) }),
    };
    if (payload && !Buffer.isBuffer(body)) headers["Content-Type"] = "application/json";
    const req = http.request({ method, hostname: BASE_HOST, port: BASE_PORT, path: urlPath, headers }, res => {
      let data = "";
      res.on("data", c => data += c);
      res.on("end", () => { try { resolve({ status: res.statusCode, body: JSON.parse(data) }); } catch { resolve({ status: res.statusCode, body: data }); } });
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}

async function login() {
  const { status, body } = await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" });
  if (status !== 200 || !body.token) throw new Error(`Login failed (${status}): ${JSON.stringify(body)}`);
  return body.token;
}

// ─── Pure functions, no network at all ─────────────────────────────────────────
function testPureFunctions() {
  console.log("\nDCSA adapter — pure functions (buildBookingRequest / verifyCallback / parseCallback)");

  const requestPayload = {
    pol: "NLRTM", pod: "USNYC", carrierCode: "HLCU", etd: "2026-10-01",
    vessel: "TEST VESSEL", voyage: "001W", vesselImo: "9999999",
    service: "AEX", incoTerms: "FOB", equipment: [{ type: "40HC", count: 2 }], commodityCode: "8471",
    commodityDescription: "Laptop computers", bookingAgentName: "CargoDesk Test Forwarding BV", serviceType: "Port-to-Port", movementType: "FCL",
  };
  const dcsaPayload = dcsaAdapter.buildBookingRequest({ id: "SHP-TEST" }, requestPayload);
  assert("buildBookingRequest sets vessel.vesselIMONumber", dcsaPayload.vessel?.vesselIMONumber === "9999999");
  assert("buildBookingRequest sets carrierServiceCode/carrierExportVoyageNumber", dcsaPayload.carrierServiceCode === "AEX" && dcsaPayload.carrierExportVoyageNumber === "001W");
  assert("shipmentLocations has POL/POD with correct UNLocationCode", dcsaPayload.shipmentLocations.some(l => l.locationTypeCode === "POL" && l.location.UNLocationCode === "NLRTM") && dcsaPayload.shipmentLocations.some(l => l.locationTypeCode === "POD" && l.location.UNLocationCode === "USNYC"));
  assert("requestedEquipments: ISO 6346 code for 40HC (45G1), units, isShipperOwned, commodity description", dcsaPayload.requestedEquipments[0]?.ISOEquipmentCode === "45G1" && dcsaPayload.requestedEquipments[0]?.units === 2 && dcsaPayload.requestedEquipments[0]?.isShipperOwned === false && dcsaPayload.requestedEquipments[0]?.commodities?.[0]?.commodityType === "Laptop computers", JSON.stringify(dcsaPayload.requestedEquipments));
  // CreateBooking's required set (BKG 2.0): the v0.91.0 builder sent only shipmentLocations + requestedEquipments.
  assert("every CreateBooking required field is present", ["receiptTypeAtOrigin", "deliveryTypeAtDestination", "cargoMovementTypeAtOrigin", "cargoMovementTypeAtDestination", "isEquipmentSubstitutionAllowed", "shipmentLocations", "requestedEquipments", "documentParties"].every(k => dcsaPayload[k] !== undefined) && dcsaPayload.documentParties.bookingAgent?.partyName === "CargoDesk Test Forwarding BV", JSON.stringify(dcsaPayload));

  const minimalPayload = dcsaAdapter.buildBookingRequest({ id: "SHP-TEST" }, { pol: "", pod: "", equipment: [] });
  assert("fields with no source data are omitted, never fabricated", minimalPayload.vessel === undefined && minimalPayload.expectedDepartureDate === undefined && minimalPayload.shipmentLocations.length === 0);

  // The carrier's haulage at a door (2026-11-20, lib/booking-doors.js): only a Carrier's Haulage leg from/to a Door counts.
  const leg = (leg_type, movement_type, pol_loc_type, pod_loc_type) => ({ leg_type, movement_type, pol_loc_type, pod_loc_type });
  const found = doors.doorLegs([leg("Pick-up", "Merchant's Haulage", "Door", "Container Yard"), leg("Pick-up", "Carrier's Haulage", "Container Yard", "Terminal"), leg("SEA", "SEA", "Terminal", "Terminal"),
    leg("Delivery", "Carrier's Haulage", "Terminal", "Door")]);
  assert("doorLegs: a merchant's door or a carrier's leg from a CY is no door pick-up; a carrier's leg to a Door is a door delivery", found.pickUp === null && found.delivery?.pod_loc_type === "Door");
  assert("doorLegs: DR-CY and DR-PT carrier's pick-ups count", !!doors.doorLegs([leg("Pick-up", "Carrier's Haulage", "Door", "Container Yard")]).pickUp && !!doors.doorLegs([leg("Pick-up", "Carrier's Haulage", "Door", "Terminal")]).pickUp);
  assert("doorLegs: a carrier's pick-up from GPS Coordinates is a door too (the user, 2026-11-20)", !!doors.doorLegs([leg("Pick-up", "Carrier's Haulage", "GPS Coordinates", "Container Yard")]).pickUp);
  const gpsPoint = doors.doorPoint({ pol_loc_type: "GPS Coordinates", pol: "", pol_latitude: 51.5555, pol_longitude: 5.0913 }, "origin");
  const gpsLoc = doors.doorLocation({ companyName: "Shipper BV", address1: "Ringbaan Oost 102", city: "Tilburg", countryIso2: "NL" }, gpsPoint);
  assert("doorLocation: a GPS leg is the leg's own point, without the profile's address", gpsLoc.geoCoordinate?.latitude === "51.555500" && !gpsLoc.address && gpsLoc.locationName === "Shipper BV", JSON.stringify(gpsLoc));
  assert("addressGaps: street, city and country, unless a classified location with coordinates", doors.addressGaps({ address1: "Rua A 1", countryIso2: "PT" }).join() === "city"
    && doors.addressGaps({ classifiedLocation: true, latitude: 38.7, longitude: -9.1 }).length === 0 && doors.addressGaps({ classifiedLocation: true }).length === 3);
  assert("localDateTime: the door's own offset that day, nothing without a time", doors.localDateTime("2026-07-01T09:00", "Europe/Madrid") === "2026-07-01T09:00:00+02:00"
    && doors.localDateTime("2026-12-01T09:00", "Europe/Madrid") === "2026-12-01T09:00:00+01:00" && doors.localDateTime("2026-12-01", "Europe/Madrid") === null
    && doors.localDateTime("2026-12-01T08:00", "America/New_York") === "2026-12-01T08:00:00-05:00");
  assert("doorContact: Operations first, then the primary contact, then the company's phone",
    doors.doorContact({ companyName: "X" }, [{ name: "Sales", email: "s@x.example", isPrimary: true, department: "Sales" }, { name: "Ops", phone: "+1 1", department: "Operations" }]).name === "Ops"
    && doors.doorContact({ companyName: "X" }, [{ name: "Sales", email: "s@x.example", isPrimary: true, department: "Sales" }]).name === "Sales"
    && doors.doorContact({ companyName: "X Co", phone: "+1 2" }, []).phone === "+1 2" && doors.doorContact({ companyName: "X" }, [{ name: "No way to reach" }]) === null);
  const profile = { companyName: "Shipper BV", address1: "Ringbaan Oost 102", postalCode: "5013 CD", city: "Tilburg", countryIso2: "NL" };
  const door = { location: doors.doorLocation(profile, { code: "NLTLB" }), partyAddress: doors.dcsaAddress(profile),
    contact: { name: "Ops", phone: "+31 13 555 0100" }, detailsOnParty: true, positioningByType: { "40HC": "2026-12-01T09:00:00+01:00" } };
  const withDoor = dcsaAdapter.buildBookingRequest({ id: "SHP-TEST" }, { ...requestPayload, shipperName: "Shipper BV", originDoor: door });
  assert("a carrier's door pick-up: SD, the door as PRE and as the equipment's positioning (with its time), the shipper's address and contact on its party",
    withDoor.receiptTypeAtOrigin === "SD" && withDoor.shipmentLocations[0].locationTypeCode === "PRE" && withDoor.shipmentLocations[0].location.address.city === "Tilburg"
    && withDoor.requestedEquipments[0].containerPositionings[0].dateTime === "2026-12-01T09:00:00+01:00"
    && withDoor.documentParties.shipper.partyContactDetails[0].name === "Ops" && withDoor.documentParties.shipper.address?.street === "Ringbaan Oost 102", JSON.stringify(withDoor).slice(0, 500));
  const asDoorToPort = dcsaAdapter.buildBookingRequest({ id: "SHP-TEST" }, { ...requestPayload, serviceType: "Door-to-Door", placeOfReceipt: "Tilburg warehouse" });
  assert("no carrier's door leg: CY both ends, whatever the Service Type says", asDoorToPort.receiptTypeAtOrigin === "CY" && asDoorToPort.deliveryTypeAtDestination === "CY"
    && !asDoorToPort.shipmentLocations.some(l => l.locationTypeCode === "PRE"));

  const secret = "unit-test-secret";
  const rawBody = Buffer.from(JSON.stringify({ bookingStatus: "CONFIRMED", carrierBookingReference: "HLCU-REF-1", carrierBookingRequestReference: "REQ-REF-1" }), "utf8");
  const goodSig = "sha256=" + crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  assert("verifyCallback accepts a correctly signed body", dcsaAdapter.verifyCallback(rawBody, { "x-dcsa-signature": goodSig }, { webhookSecret: secret }) === true);
  assert("verifyCallback rejects a wrong-secret signature", dcsaAdapter.verifyCallback(rawBody, { "x-dcsa-signature": goodSig }, { webhookSecret: "wrong-secret" }) === false);
  assert("verifyCallback rejects a missing signature header or no configured secret", dcsaAdapter.verifyCallback(rawBody, {}, { webhookSecret: secret }) === false && dcsaAdapter.verifyCallback(rawBody, { "x-dcsa-signature": goodSig }, { webhookSecret: "" }) === false);

  assert("parseCallback maps CONFIRMED -> confirmed", dcsaAdapter.parseCallback({ bookingStatus: "CONFIRMED", carrierBookingReference: "HLCU-REF-1" }).status === "confirmed");
  assert("parseCallback maps REJECTED -> rejected", dcsaAdapter.parseCallback({ bookingStatus: "REJECTED" }).status === "rejected");
  assert("parseCallback labels a carrier request for changes (PENDING_UPDATE) update_requested — never silently confirmed", dcsaAdapter.parseCallback({ bookingStatus: "PENDING_UPDATE" }).status === "update_requested");
  const cloudEvent = dcsaAdapter.parseCallback({ specversion: "1.0", id: "evt-1", source: "https://carrier.example", type: "org.dcsa.booking.v2", time: "2026-10-09T10:00:00Z", datacontenttype: "application/json", subscriptionReference: "sub-1", data: { bookingStatus: "CONFIRMED", carrierBookingRequestReference: "REQ-9", carrierBookingReference: "BKG-9" } });
  assert("parseCallback reads a DCSA notification's state from its CloudEvent data", cloudEvent.status === "confirmed" && cloudEvent.state.carrierBookingRequestReference === "REQ-9" && cloudEvent.bookingRef === "BKG-9" && cloudEvent.eventId === "evt-1");
}

// ─── A tiny local HTTP server stands in for the carrier's real sandbox ─────────
function startMockCarrier() {
  let lastBookingRequestBody = null;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", c => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      if (req.method === "POST" && req.url === "/v2/bookings") {
        lastBookingRequestBody = JSON.parse(raw.toString("utf8") || "{}");
        res.writeHead(202, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ carrierBookingRequestReference: "MOCK-REQ-REF-1" }));
      } else if (req.method === "GET" && req.url.startsWith("/v1/point-to-point-routes")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify([{ placeOfReceipt: { facilityTypeCode: "POTE", location: { UNLocationCode: "ZZTSA" }, dateTime: "2026-10-05T00:00:00Z" }, placeOfDelivery: { facilityTypeCode: "POTE", location: { UNLocationCode: "ZZTSB" }, dateTime: "2026-10-19T00:00:00Z" }, transitTime: 14, legs: [{ sequenceNumber: 1, transport: { modeOfTransport: "VESSEL", vessel: { name: "MOCK CARRIER VESSEL", vesselIMONumber: "9888888" }, servicePartners: [{ carrierServiceCode: "AEX", carrierExportVoyageNumber: "002E" }] }, departure: { facilityTypeCode: "POTE", location: { UNLocationCode: "ZZTSA" }, dateTime: "2026-10-05T00:00:00Z" }, arrival: { facilityTypeCode: "POTE", location: { UNLocationCode: "ZZTSB" }, dateTime: "2026-10-19T00:00:00Z" } }] }]));
      } else { res.writeHead(404); res.end("{}"); }
    });
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port, getLastBookingRequestBody: () => lastBookingRequestBody })));
}

function rawPost(urlPath, buf, extraHeaders) {
  return new Promise((resolve, reject) => {
    const r = http.request({ method: "POST", hostname: BASE_HOST, port: BASE_PORT, path: urlPath,
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(buf), ...extraHeaders } },
      res => { let d = ""; res.on("data", c => d += c); res.on("end", () => { try { resolve({ status: res.statusCode, body: JSON.parse(d) }); } catch { resolve({ status: res.statusCode, body: d }); } }); });
    r.on("error", reject); r.write(buf); r.end();
  });
}

async function scratchOffice(token, countryCode, name, stamp) {
  const rand = Math.random().toString(36).slice(2, 5).toUpperCase().padEnd(3, "X");
  const unlocode = `${countryCode}${rand}`.slice(0, 5).toUpperCase();
  const res = await request("POST", "/api/offices", { unlocode, countryCode, department: "SE", name: `${name} ${stamp}` }, token);
  return res.body;
}

async function main() {
  const stamp = Date.now();
  const carrierCode = "ZZDC" + Math.random().toString(36).slice(2, 4).toUpperCase();
  const webhookSecret = "verify-secret-" + stamp;
  let officeA = null, integrationId = null, shipmentId = null, unconfiguredShipmentId = null, mock = null;
  let exitCode = 0;

  try {
    testPureFunctions();

    console.log("\nReal HTTP flow — carrier_integrations lookup, adapter dispatch, webhook callback");
    const token = await login();
    mock = await startMockCarrier();

    officeA = await scratchOffice(token, "ZM", "DCSA Test Office", stamp);
    assert("scratch office created", !!officeA?.id);

    const { imoOfficeId: defaultImoOfficeId } = await ensureOffices(token);

    const integrationRes = await request("POST", "/api/carrier-integrations", {
      carrierCode, adapterKey: "dcsa-bkg-v2", isActive: true, capabilities: ["booking", "schedules"],
      baseUrl: `http://127.0.0.1:${mock.port}`, authHeaderName: "Authorization", credential: "mock-bearer-token", webhookSecret,
    }, token);
    assert("carrier_integrations row created", integrationRes.status === 201, JSON.stringify(integrationRes.body));
    integrationId = integrationRes.body?.id;
    assert("credential never comes back over the API, only hasCredential", integrationRes.body?.credential === undefined && integrationRes.body?.hasCredential === true);

    const adaptersRes = await request("GET", "/api/carrier-integrations/adapters", null, token);
    assert("registered adapters list includes dcsa-bkg-v2", adaptersRes.body?.includes("dcsa-bkg-v2"));

    const shipRes = await request("POST", "/api/shipments", { principalName: "Rijnmond Export BV", shipperName: "Rijnmond Export BV", consigneeName: "Hudson Import Inc", incoterm: "CIF", commodityCode: "9999", pol: "NLRTM", pod: "USNYC", carrierCode, status: "Active", contractType: "SPOT", contractRef: "SPOT-Q-2026-0418", etd: "2026-10-01", emoOfficeId: officeA.id, imoOfficeId: defaultImoOfficeId }, token);
    shipmentId = shipRes.body?.id;
    assert("scratch shipment created", !!shipmentId, JSON.stringify(shipRes.body));
    await addContainer(request, token, shipmentId); // a DCSA booking needs requested equipment

    const sendRes = await request("POST", `/api/shipments/${shipmentId}/edi-messages/booking-request`, {}, token);
    assert("booking-request returns 201 and stays pending (real carrier flow is async)", sendRes.status === 201 && sendRes.body?.pending === true);
    assert("carrier_booking_request_reference stored from the mock carrier's 202 response", sendRes.body?.booking?.carrierBookingRequestReference === "MOCK-REQ-REF-1");
    assert("the real adapter actually called the mock carrier with a DCSA-shaped body", mock.getLastBookingRequestBody()?.shipmentLocations?.some(l => l.locationTypeCode === "POL" && l.location.UNLocationCode === "NLRTM"));

    // A DCSA Booking 2.0 notification (a CloudEvent) — the receiver refuses anything else.
    const callbackBody = {
      specversion: "1.0", id: crypto.randomUUID(), source: "https://mock-carrier.invalid", type: "org.dcsa.booking.v2",
      time: new Date().toISOString(), datacontenttype: "application/json", subscriptionReference: "cargodesk-test",
      data: { bookingStatus: "CONFIRMED", carrierBookingReference: "HLCU-REAL-REF-1", carrierBookingRequestReference: "MOCK-REQ-REF-1" },
    };
    const rawCallback = Buffer.from(JSON.stringify(callbackBody), "utf8");
    const sig = "sha256=" + crypto.createHmac("sha256", webhookSecret).update(rawCallback).digest("hex");
    const goodWebhook = await rawPost(`/api/carrier-webhooks/${integrationId}`, rawCallback, { "x-dcsa-signature": sig });
    assert("correctly signed webhook accepted (201)", goodWebhook.status === 201, JSON.stringify(goodWebhook.body));
    assert("the carrier's CONFIRMED confirms the booking, with its booking number", goodWebhook.body?.booking?.bookingRef === "HLCU-REAL-REF-1"
      && goodWebhook.body?.booking?.lastResponseStatus === "confirmed" && goodWebhook.body?.booking?.status === "Confirmed", JSON.stringify(goodWebhook.body?.booking));
    const flat = Buffer.from(JSON.stringify(callbackBody.data), "utf8");
    const flatWebhook = await rawPost(`/api/carrier-webhooks/${integrationId}`, flat, { "x-dcsa-signature": "sha256=" + crypto.createHmac("sha256", webhookSecret).update(flat).digest("hex") });
    assert("a correctly signed body that isn't a DCSA notification is refused (400)", flatWebhook.status === 400, JSON.stringify(flatWebhook.body));

    // Shipping Instructions 3.0 notifications come to the same address (2026-10-27): one that isn't valid
    // DCSA is refused, and a valid one for Shipping Instructions nobody sent through this integration matches nothing.
    const signed = obj => { const raw = Buffer.from(JSON.stringify(obj), "utf8"); return [raw, { "x-dcsa-signature": "sha256=" + crypto.createHmac("sha256", webhookSecret).update(raw).digest("hex") }]; };
    const siEvent = data => ({ specversion: "1.0", id: crypto.randomUUID(), source: "https://mock-carrier.invalid", type: "org.dcsa.shipping-instructions.v3",
      time: new Date().toISOString(), datacontenttype: "application/json", subscriptionReference: "cargodesk-test", data });
    const siBad = await rawPost(`/api/carrier-webhooks/${integrationId}`, ...signed(siEvent({ shippingInstructionsReference: "SI-NOPE-1" })));
    assert("a signed Shipping Instructions notification without its status is refused (400)", siBad.status === 400 && /Shipping Instructions/.test(siBad.body?.error), JSON.stringify(siBad.body));
    const siUnknown = await rawPost(`/api/carrier-webhooks/${integrationId}`, ...signed(siEvent({ shippingInstructionsStatus: "COMPLETED", shippingInstructionsReference: "SI-NOPE-1" })));
    assert("a valid one for Shipping Instructions this integration never received matches nothing (404)", siUnknown.status === 404, JSON.stringify(siUnknown.body));

    // Track & Trace 3.0 pushed events (2026-10-28) come to …/events, signed like the notifications. An event
    // about nothing booked through this integration is answered 200 with a WARN feedback element (DCSA's
    // PostEventsResponse); a body that isn't a DCSA event list is refused, and so is a bad signature.
    const tntEvent = { eventID: "TNT-NOPE-1", eventDateTime: new Date().toISOString(),
      eventClassification: { eventType: "EQUIPMENT", eventClassifier: "ACTUAL", equipmentEventType: "GATED_IN" },
      eventLocation: { UNLocationCode: "NLRTM" }, equipmentDetails: { equipmentReference: "ZZZU0000000", emptyIndicator: "LADEN" } };
    const pushed = await rawPost(`/api/carrier-webhooks/${integrationId}/events`, ...signed({ events: [tntEvent] }));
    assert("a pushed Track & Trace event for nothing booked here is taken (200) with a WARN feedback element", pushed.status === 200
      && pushed.body?.feedbackElements?.[0]?.severity === "WARN" && /TNT-NOPE-1/.test(pushed.body.feedbackElements[0].message), JSON.stringify(pushed.body));
    const pushedBad = await rawPost(`/api/carrier-webhooks/${integrationId}/events`, ...signed({ events: "none" }));
    assert("a signed body that isn't a DCSA event list is refused (400)", pushedBad.status === 400, JSON.stringify(pushedBad.body));
    const pushedUnsigned = await rawPost(`/api/carrier-webhooks/${integrationId}/events`, Buffer.from(JSON.stringify({ events: [tntEvent] }), "utf8"), { "x-dcsa-signature": "sha256=deadbeef" });
    assert("pushed events with a bad signature are refused (401)", pushedUnsigned.status === 401, JSON.stringify(pushedUnsigned.body));

    const threadRes = await request("GET", `/api/shipments/${shipmentId}/edi-messages`, null, token);
    assert("a real (non-mock) inbound edi_messages row was written", threadRes.body?.some(m => m.direction === "in" && m.isMock === false));

    const badWebhook = await rawPost(`/api/carrier-webhooks/${integrationId}`, rawCallback, { "x-dcsa-signature": "sha256=deadbeef" });
    assert("incorrectly signed webhook rejected (401)", badWebhook.status === 401);

    const scheduleRes = await request("GET", `/api/schedules/search?pol=ZZTSA&pod=ZZTSB&carrierCode=${carrierCode}&weeks=4`, null, token);
    assert("schedule search uses the active 'schedules' integration ahead of mock fallback", scheduleRes.body?.sailings?.[0]?.vesselName === "MOCK CARRIER VESSEL" && scheduleRes.body?.sailings?.[0]?.source === "live" && scheduleRes.body?.isMock === false);

    const unconfiguredShip = await request("POST", "/api/shipments", { principalName: "Rijnmond Export BV", shipperName: "Rijnmond Export BV", consigneeName: "Hudson Import Inc", incoterm: "CIF", commodityCode: "9999", pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "SPOT", contractRef: "SPOT-Q-2026-0418", etd: "2026-10-01", emoOfficeId: officeA.id, imoOfficeId: defaultImoOfficeId }, token);
    unconfiguredShipmentId = unconfiguredShip.body?.id;
    await addContainer(request, token, unconfiguredShipmentId);
    const unconfiguredSend = await request("POST", `/api/shipments/${unconfiguredShipmentId}/edi-messages/booking-request`, {}, token);
    assert("a carrier with NO integration books through the built-in DCSA simulator (outside production)",
      unconfiguredSend.status === 201 && unconfiguredSend.body?.pending === true && /^SIM-/.test(unconfiguredSend.body?.booking?.carrierBookingRequestReference || "") && unconfiguredSend.body?.booking?.isMock === true,
      JSON.stringify(unconfiguredSend.body?.booking));

    // ── Master safety-net toggle: off means every active integration is ignored, no exceptions ──
    console.log("\nMaster toggle (api_carrier_integrations_enabled) — a single kill switch, independent of any integration's own Active flag");
    let toggleShipmentId = null;
    await request("PUT", "/api/settings", { api_carrier_integrations_enabled: "false" }, token);
    try {
      const toggleShip = await request("POST", "/api/shipments", { principalName: "Rijnmond Export BV", shipperName: "Rijnmond Export BV", consigneeName: "Hudson Import Inc", incoterm: "CIF", commodityCode: "9999", pol: "NLRTM", pod: "USNYC", carrierCode, status: "Active", contractType: "SPOT", contractRef: "SPOT-Q-2026-0418", etd: "2026-10-01", emoOfficeId: officeA.id, imoOfficeId: defaultImoOfficeId }, token);
      toggleShipmentId = toggleShip.body?.id;
      await addContainer(request, token, toggleShipmentId);
      const sendWhileOff = await request("POST", `/api/shipments/${toggleShipmentId}/edi-messages/booking-request`, {}, token);
      assert("booking-request still succeeds while toggle is off (falls back to the DCSA simulator, not blocked)", sendWhileOff.status === 201 && sendWhileOff.body?.pending === true);
      assert("the carrier's own (still Active) integration is bypassed: the simulator issued the reference",
        /^SIM-/.test(sendWhileOff.body?.booking?.carrierBookingRequestReference || "") && sendWhileOff.body?.booking?.carrierBookingRequestReference !== "MOCK-REQ-REF-1",
        JSON.stringify(sendWhileOff.body?.booking));

      const scheduleWhileOff = await request("GET", `/api/schedules/search?pol=ZZTSA&pod=ZZTSB&carrierCode=${carrierCode}&weeks=4`, null, token);
      assert("schedule search ignores the active integration while the toggle is off", scheduleWhileOff.body?.sailings?.[0]?.vesselName !== "MOCK CARRIER VESSEL");

      const webhookWhileOff = await rawPost(`/api/carrier-webhooks/${integrationId}`, rawCallback, { "x-dcsa-signature": sig });
      assert("webhook callback is rejected (503) while the toggle is off", webhookWhileOff.status === 503, JSON.stringify(webhookWhileOff.body));
    } finally {
      await request("PUT", "/api/settings", { api_carrier_integrations_enabled: "true" }, token);
      if (toggleShipmentId) await request("DELETE", `/api/shipments/${toggleShipmentId}`, null, token);
    }

    console.log(`\n${passed} passed, ${failed} failed`);
    exitCode = failed > 0 ? 1 : 0;
  } catch (e) {
    console.error("Fatal error:", e.message);
    exitCode = 1;
  } finally {
    try {
      const token = await login();
      if (shipmentId) await request("DELETE", `/api/shipments/${shipmentId}`, null, token);
      if (unconfiguredShipmentId) await request("DELETE", `/api/shipments/${unconfiguredShipmentId}`, null, token);
      if (integrationId) await request("DELETE", `/api/carrier-integrations/${integrationId}`, null, token);
      if (officeA?.id) await request("DELETE", `/api/offices/${officeA.id}`, null, token);
    } catch (e) { console.error("Cleanup error (non-fatal):", e.message); }
    if (mock?.server) mock.server.close();
  }
  process.exit(exitCode);
}

main();
