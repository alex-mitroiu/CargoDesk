"use strict";
// The demo CMA CGM (the CarrierBooking API Hub, 2026-11-27, epic TKT-88BNTD story H7): CMA CGM's own APIs, played by this server
// under /cma-sim, so the CMA connector (lib/carrier-integrations/cmacgm) can be built and tested before CargoDesk has CMA access
// (the user's question 1 is still open). It follows CMA's OpenAPI files as read 2026-11-25/27; it is not CMA's behaviour beyond
// what those files document. On only where the DCSA demo carrier is (outside production; in production with App Settings →
// Demo carrier).
//
//   POST /cma-sim/as/token.oauth2                                  OAuth2 client credentials (HTTP Basic or form body)
//   POST /cma-sim/shipping/bookingrequest/v1/bookingRequests        201 BookingRequestCreation | 202 | 400 Fault
//   PUT  /cma-sim/shipping/bookingrequest/v1/bookingRequests/:ref   201 BookingRequestModification
//   PUT  /cma-sim/shipping/bookingrequest/v1/bookingRequests/:ref/cancellation?reason=   201
//   GET  /cma-sim/shipping/shipment/v3/shipments/:ref               200 Shipment | 404 PRC_BKG | 400 SHP_ERR
//   GET  /cma-sim/shipping/shipment/v3/agreements/:agreement/shipments   booking references
//   GET  /cma-sim/referential/shipping/company/v1/shippingcompanies (KeyId)
//   GET  /cma-sim/referential/location/v3/points?unLoCode=           one point per UN/LOCODE (code = the UN/LOCODE)
//   GET  /cma-sim/commercial/customer/partner/v1/thirdParty/booking/customers   the CMA partner codes on CargoDesk's customers
// The carrier's decisions (no CMA API makes them): confirm (optionally on another voyage, or fewer containers), cancel (the
// carrier turns it down), and the next answer to a booking request (AC2_ERR / AC5_ERR / AC7_ERR, or 202 with no reference)
// through confirm() / cancel() / nextAnswer() here, used by Test Tools and tests.
//
// CMA's documented rules are checked here on their own (HZ1–HZ4, SOC_ERR, EPU_ERR, the reefer's ranges), not by calling the
// connector's mapper, so a connector bug can't hide behind the same code on both sides.

const crypto = require("crypto");
const { validateCmaBooking } = require("../carrier-integrations/cmacgm/schema");
const { callTimeoutMs } = require("../carrier-integrations/call-errors");

const SHIPPING_COMPANIES = [{ code: "0001", name: "CMA CGM", operator: "CMA", scac: "CMDU", smdgLinerCode: "CMA" }];

module.exports = function createCmaSimulator({ query, uid, allowed, port }) {
  const tokens = new Map(); // access token → expiry (ms)
  let nextAnswer = null;    // "AC2_ERR" | "AC5_ERR" | "AC7_ERR" | "202" | null
  const baseUrl = () => `http://127.0.0.1:${port()}/cma-sim`;

  // The demo's client credentials and API key, made once and kept (cma_sim_config), so a connection set up against it survives
  // a restart.
  async function credentials() {
    let [row] = await query("SELECT * FROM cma_sim_config WHERE id='demo'");
    if (!row) {
      const now = new Date().toISOString();
      await query(`INSERT INTO cma_sim_config (id, client_id, client_secret, api_key, created_at) VALUES ('demo',$1,$2,$3,$4) ON CONFLICT (id) DO NOTHING`,
        ["cargodesk-demo", crypto.randomBytes(24).toString("hex"), crypto.randomBytes(16).toString("hex"), now]);
      [row] = await query("SELECT * FROM cma_sim_config WHERE id='demo'");
    }
    return { clientId: row.client_id, clientSecret: row.client_secret, apiKey: row.api_key };
  }

  // The connection CargoDesk uses for the demo CMA CGM (routes/cma-simulator.js "connect").
  async function connection() {
    const c = await credentials();
    return { baseUrl: baseUrl(), tokenUrl: `${baseUrl()}/as/token.oauth2`, clientId: c.clientId, clientSecret: c.clientSecret,
      apiKeyHeader: "KeyId", apiKey: c.apiKey, scopes: "shipmentrequest:write:be" };
  }

  const fault = (res, status, reason, code, description) => res.status(status).json({ reason, ...(code ? { code } : {}), description });
  const digits = n => Array.from({ length: n }, () => crypto.randomInt(10)).join("");

  // ─── CMA's documented rules (its 400 list) ─────────────────────────────────
  function ruleFault(b) {
    const exportCarrier = b.exportTransport?.haulageMode === "Carrier";
    for (const c of b.cargos || []) {
      const dg = (c.cargoItems || []).flatMap(i => i.dangerousGoods || []);
      if (c.hazardous === true && !dg.length) return ["HZ1_ERR", "Booking not submitted, flag Hazardous is true and no Dangerous goods are filled"];
      if (c.hazardous !== true && dg.length) return ["HZ2_ERR", "Booking not submitted, flag Hazardous is false and a Dangerous goods is filled for a cargo item"];
      if (dg.length && (!c.imdgAmendment || dg.some(d => !d.unNumber || !d.properShippingName || !d.netWeight || !d.grossWeight)))
        return ["HZ3_ERR", "Imdg amendment, UN number, proper ShippingName, net weight, gross weight are mandatories if flag Hazardous is true"];
      if (dg.some(d => Number(d.netWeight?.value) > Number(d.grossWeight?.value))) return ["HZ4_ERR", "net weight MUST be less or equal to gross weight"];
      if ((c.equipmentReferences || []).length > (c.equipmentQuantity || 0)) return ["SOC_ERR", "Too many equipments references provided regarding declared equipment quantity"];
      if (exportCarrier && c.emptyPickupRequirements) return ["EPU_ERR", "When the export transport is carrier haulage, then the empty pickup requirements should not be provided"];
      const r = c.reeferRequirement;
      if (r) {
        const t = Number(r.carriageTemperature);
        const badT = r.temperatureUom === "F" ? (t < -40 || t > 86) : (t < -40 || t > 30);
        const badGas = Number(r.carbonDioxidePercentage) > 20 || Number(r.oxygenPercentage) > 20 || (r.dehumidityPercentage !== undefined && Number(r.dehumidityPercentage) < 55)
          || (Number(r.ventilatedOpenPercentage) > 0 && (r.carbonDioxidePercentage !== undefined || r.oxygenPercentage !== undefined));
        if (badT || badGas) return ["SHP_ERR", "The equipment cargos[].reeferRequirement is not compliant with carriageTemperature"];
      }
    }
    return null;
  }

  // ─── The shipment CMA would show for a booking ─────────────────────────────
  function shipmentOf(row) {
    let request = {}, decided = {};
    try { request = JSON.parse(row.request_json || "{}"); } catch { request = {}; }
    try { decided = row.decided_json ? JSON.parse(row.decided_json) : {}; } catch { decided = {}; }
    const dep = request.journeyDate?.departureDate || "";
    const arr = request.journeyDate?.arrivalDate || (dep ? new Date(new Date(dep).getTime() + 20 * 86400000).toISOString().slice(0, 10) : "");
    const leg = (request.journeyLegs || [])[0] || {};
    const voyage = decided.voyageReference || leg.transportation?.voyage?.voyageReference || "";
    const imo = decided.vesselImo || leg.transportation?.vehicule?.reference || "";
    const units = decided.units || {};
    const equipments = (request.cargos || []).flatMap(c => Array.from({ length: units[c.equipmentIsoCode] ?? c.equipmentQuantity ?? 0 }, () => ({
      equipmentIsoCode: c.equipmentIsoCode, hazardous: !!c.hazardous })));
    return {
      shipmentStatus: row.status === "Cancelled" ? "Cancelled" : "Confirmed",
      ...(row.status === "Cancelled" && row.cancellation_reason ? { cancellationReason: row.cancellation_reason } : {}),
      bookingReference: row.booking_reference,
      ...(request.electronicCustomerReference ? { electronicCustomerReference: request.electronicCustomerReference } : {}),
      bookingRequestReceivedDate: row.created_at, bookingCreationDate: row.created_at,
      ...(row.confirmed_at ? { bookingConfirmationDate: row.confirmed_at } : {}),
      shippingCompany: request.shippingCompany, agreementReference: request.agreementReference,
      portOfLoading: request.portOfLoading, portOfDischarge: request.portOfDischarge,
      exportTransport: request.exportTransport ? { haulageMode: request.exportTransport.haulageMode, movementType: request.exportTransport.movementType, shippingType: "FCL" } : undefined,
      importTransport: request.importTransport ? { haulageMode: request.importTransport.haulageMode, movementType: request.importTransport.movementType, shippingType: "FCL" } : undefined,
      freightPayableAt: request.freightPayableAt, freightPaymentMode: request.freightPaymentMode,
      parties: request.parties || [],
      journeyLegs: [{
        legSequence: 1,
        pointFrom: { location: request.portOfLoading, ...(dep ? { departureDateLocal: `${decided.departureDate || dep}T00:00:00Z` } : {}) },
        pointTo: { location: request.portOfDischarge, ...(arr ? { arrivalDateLocal: `${decided.arrivalDate || arr}T00:00:00Z` } : {}) },
        transportation: { meanOfTransport: "Vessel",
          ...(imo ? { vehicule: { vehiculeType: "Vessel", reference: imo, referenceType: "IMO" } } : {}),
          voyage: { ...(voyage ? { voyageReference: voyage } : {}), ...(leg.transportation?.voyage?.service ? { service: leg.transportation.voyage.service } : {}) } },
      }],
      equipments,
    };
  }

  const load = async ref => (await query("SELECT * FROM cma_sim_bookings WHERE booking_reference=$1", [ref]))[0] || null;

  // ─── The carrier's decisions ───────────────────────────────────────────────
  async function confirm(ref, { voyageReference = "", vesselImo = "", departureDate = "", arrivalDate = "", units = null } = {}) {
    const row = await load(ref);
    if (!row) return { ok: false, error: `The demo CMA CGM has no booking ${ref}` };
    if (row.status === "Cancelled") return { ok: false, error: `${ref} is cancelled` };
    const decided = Object.fromEntries(Object.entries({ voyageReference, vesselImo, departureDate, arrivalDate, units }).filter(([, v]) => v && (typeof v !== "object" || Object.keys(v).length)));
    const now = new Date().toISOString();
    await query("UPDATE cma_sim_bookings SET status='Confirmed', decided_json=$1, confirmed_at=COALESCE(confirmed_at,$2), updated_at=$2 WHERE booking_reference=$3",
      [Object.keys(decided).length ? JSON.stringify(decided) : row.decided_json || "", now, ref]);
    return { ok: true, shipment: shipmentOf(await load(ref)) };
  }
  async function cancel(ref, reason = "") {
    const row = await load(ref);
    if (!row) return { ok: false, error: `The demo CMA CGM has no booking ${ref}` };
    const now = new Date().toISOString();
    await query("UPDATE cma_sim_bookings SET status='Cancelled', cancellation_reason=$1, updated_at=$2 WHERE booking_reference=$3", [String(reason || "").slice(0, 500), now, ref]);
    return { ok: true, shipment: shipmentOf(await load(ref)) };
  }
  const setNextAnswer = a => { nextAnswer = ["AC2_ERR", "AC5_ERR", "AC7_ERR", "202", "TIMEOUT", "503"].includes(a) ? a : null; return nextAnswer; };
  async function list() {
    return (await query("SELECT * FROM cma_sim_bookings ORDER BY created_at DESC LIMIT 100")).map(r => {
      // The equipment asked for, per ISO code (Test Tools' "Fewer containers…", H8 2026-12-01).
      let cargos = [];
      try { cargos = (JSON.parse(r.request_json || "{}").cargos || []).map(c => ({ iso: c.equipmentIsoCode || "", quantity: Number(c.equipmentQuantity) || 0 })); } catch { cargos = []; }
      return { bookingReference: r.booking_reference, status: r.status, agreementReference: r.agreement_reference, electronicCustomerReference: r.ecr,
        behalfOf: r.behalf_of, createdAt: r.created_at, cargos };
    });
  }

  function registerRoutes(app) {
    app.use("/cma-sim", async (req, res, next) => {
      if (!(await allowed())) return res.status(404).json({ reason: "Not found", description: "The demo CMA CGM is off" });
      next();
    });

    // OAuth2 client credentials (RFC 6749 §4.4): HTTP Basic or the form body.
    app.post("/cma-sim/as/token.oauth2", require("express").urlencoded({ extended: false }), async (req, res) => {
      const c = await credentials();
      let id = req.body?.client_id, secret = req.body?.client_secret;
      const basic = /^Basic\s+(.+)$/i.exec(req.headers.authorization || "");
      if (basic) [id, secret] = Buffer.from(basic[1], "base64").toString("utf8").split(":").map(decodeURIComponent);
      if (req.body?.grant_type !== "client_credentials") return res.status(400).json({ error: "unsupported_grant_type" });
      if (id !== c.clientId || secret !== c.clientSecret) return res.status(401).json({ error: "invalid_client", error_description: "client authentication failed" });
      const token = crypto.randomBytes(24).toString("hex");
      tokens.set(token, Date.now() + 3600 * 1000);
      res.json({ access_token: token, token_type: "Bearer", expires_in: 3600, ...(req.body?.scope ? { scope: req.body.scope } : {}) });
    });

    const bearer = (req, res, next) => {
      const t = (/^Bearer\s+(.+)$/i.exec(req.headers.authorization || "") || [])[1];
      if (!t || !(tokens.get(t) > Date.now())) return fault(res, 401, "Invalid Credential", "", "A valid access token is required");
      next();
    };
    const keyId = async (req, res, next) => {
      const k = req.headers.keyid || req.headers["keyid"];
      if (!k || k !== (await credentials()).apiKey) return fault(res, 401, "Invalid Credential", "", "A valid KeyId header is required");
      next();
    };
    const bearerOrKey = async (req, res, next) => (req.headers.keyid ? keyId(req, res, next) : bearer(req, res, next));

    // ── Booking requests ──
    const B = "/cma-sim/shipping/bookingrequest/v1/bookingRequests";
    app.post(B, bearer, async (req, res) => {
      const v = validateCmaBooking(req.body);
      if (!v.ok) return fault(res, 400, "Invalid Format", "", v.errors.slice(0, 5).join("; "));
      const rule = ruleFault(req.body);
      if (rule) return fault(res, 400, "Bad request", rule[0], rule[1]);
      const answer = nextAnswer; nextAnswer = null;
      // Its system down (story TKT-CDKTEN): 503, nothing recorded.
      if (answer === "503") return fault(res, 503, "Service Unavailable", "", "The booking service is temporarily unavailable");
      if (answer && !["202", "TIMEOUT"].includes(answer)) {
        const text = { AC2_ERR: "Booking not submitted, please find other routing options", AC5_ERR: "Booking not submitted due to volume availability",
          AC7_ERR: "Booking not submitted, TEU and/or max weight per container exceeded" }[answer];
        return fault(res, 400, "Bad request", answer, text);
      }
      const ref = `DEM${digits(7)}`, now = new Date().toISOString();
      await query(`INSERT INTO cma_sim_bookings (booking_reference, ecr, agreement_reference, behalf_of, status, request_json, created_at, updated_at)
        VALUES ($1,$2,$3,$4,'Received',$5,$6,$6)`, [ref, req.body.electronicCustomerReference || "", req.body.agreementReference || "", String(req.query.behalfOf || ""), JSON.stringify(req.body), now]);
      if (answer === "202") return res.status(202).end();
      // No answer in time (B5): recorded, answered only after CargoDesk has given up waiting.
      if (answer === "TIMEOUT") await new Promise(r => setTimeout(r, callTimeoutMs() + 2000));
      if (answer === "TIMEOUT" && res.socket?.destroyed) return;
      res.status(201).json({ electronicCustomerReference: req.body.electronicCustomerReference, bookingReference: ref, technicalControlNumber: `BKI${digits(7)}`,
        availabilityBookingCode: 1, availabilityBookingDescription: "Route available", messages: [] });
    });
    app.put(`${B}/:ref`, bearer, async (req, res) => {
      const row = await load(req.params.ref);
      if (!row) return fault(res, 400, "Bad request", "BKG_ERR", `Unknown booking ${req.params.ref}`);
      const v = validateCmaBooking(req.body);
      if (!v.ok) return fault(res, 400, "Invalid Format", "", v.errors.slice(0, 5).join("; "));
      const rule = ruleFault(req.body);
      if (rule) return fault(res, 400, "Bad request", rule[0], rule[1]);
      await query("UPDATE cma_sim_bookings SET request_json=$1, decided_json='', updated_at=$2 WHERE booking_reference=$3", [JSON.stringify(req.body), new Date().toISOString(), row.booking_reference]);
      res.status(201).json({ electronicCustomerReference: req.body.electronicCustomerReference, bookingReference: row.booking_reference, technicalControlNumber: `BKI${digits(7)}`, messages: [] });
    });
    app.put(`${B}/:ref/cancellation`, bearer, async (req, res) => {
      const row = await load(req.params.ref);
      if (!row) return fault(res, 400, "Bad request", "BKG_ERR", `Unknown booking ${req.params.ref}`);
      await cancel(row.booking_reference, String(req.query.reason || "Cancelled at the customer's request"));
      res.status(201).json({ bookingReference: row.booking_reference, messages: [] });
    });

    // ── Shipments ──
    app.get("/cma-sim/shipping/shipment/v3/shipments/:ref", bearer, async (req, res) => {
      const row = await load(req.params.ref);
      if (!row) return fault(res, 400, "Bad request", "SHP_ERR", "Shipment unknown");
      if (row.status === "Received") return fault(res, 404, "Not found", "PRC_BKG", "Booking being processed");
      res.json(shipmentOf(row));
    });
    app.get("/cma-sim/shipping/shipment/v3/agreements/:agreement/shipments", bearer, async (req, res) => {
      const from = String(req.query.periodStartDate || "0000"), to = `${String(req.query.periodEndDate || "9999")}T99`;
      const rows = await query(`SELECT booking_reference FROM cma_sim_bookings WHERE agreement_reference=$1 AND status <> 'Received'
        AND created_at >= $2 AND created_at <= $3 ORDER BY created_at`, [req.params.agreement, from, to]);
      res.json(rows.map(r => r.booking_reference));
    });

    // ── Reference data ──
    app.get("/cma-sim/referential/shipping/company/v1/shippingcompanies", keyId, (req, res) => res.json(SHIPPING_COMPANIES));
    app.get("/cma-sim/referential/location/v3/points", bearerOrKey, async (req, res) => {
      const code = String(req.query.unLoCode || "").toUpperCase();
      if (!/^[A-Z]{2}[A-Z2-9]{3}$/.test(code)) return res.json([]);
      const [p] = await query("SELECT name, country_code FROM port_locations WHERE unlocode=$1", [code]).catch(() => []);
      if (!p) return res.json([]);
      res.json([{ point: { code, name: String(p.name || code).toUpperCase(), unCodification: code }, country: { code: p.country_code || code.slice(0, 2) }, pointType: "Sea" }]);
    });
    app.get("/cma-sim/commercial/customer/partner/v1/thirdParty/booking/customers", bearer, async (req, res) => {
      const rows = await query(`SELECT DISTINCT ci.id_code, c.company_name FROM customer_identifiers ci JOIN customers c ON c.id = ci.customer_id
        WHERE UPPER(TRIM(ci.id_type))='CMA CGM PARTNER CODE' AND TRIM(ci.id_code) <> ''`).catch(() => []);
      res.status(200).json(rows.map(r => ({ code: r.id_code.trim(), fullName: r.company_name || "", shippingCompanies: ["0001"] })));
    });
  }

  return { registerRoutes, connection, credentials, confirm, cancel, setNextAnswer, getNextAnswer: () => nextAnswer, list, shipmentOf, baseUrl, allowed };
};
