"use strict";
// The demo CMA CGM (the CarrierBooking API Hub, epic TKT-88BNTD story H7): its CMA-side API under /cma-sim (lib/cma-simulator)
// and the Test Tools routes that connect CargoDesk to it and play CMA's decisions. The screens wait for the mockup (H8).
//
//   GET    /api/test-tools/cma-sim/status           { available, connected, integrationId }
//   POST   /api/test-tools/cma-sim/connect          (admin) CMA CGM (CMDU) booked through the CMA connector against the demo
//   DELETE /api/test-tools/cma-sim/connect          (admin) that connection removed (only one that points at the demo)
//   GET    /api/test-tools/cma-sim/bookings         the demo's bookings, each with the CargoDesk shipment it belongs to
//   POST   /api/test-tools/cma-sim/bookings/:ref/confirm   { voyageReference?, vesselImo?, departureDate?, arrivalDate?, units? }
//   POST   /api/test-tools/cma-sim/bookings/:ref/cancel    { reason? }  CMA turns the booking down (or confirms our cancellation)
//   POST   /api/test-tools/cma-sim/next-answer      { answer: "AC2_ERR" | "AC5_ERR" | "AC7_ERR" | "202" | null }
// After a decision the CargoDesk booking is polled at once (CMA has no notifications; the 15-minute poll would get there).

const CARRIER = "CMDU";
const ADAPTER = "cmacgm-bookingrequest-v1";

module.exports = function cmaSimulatorRoutes(app, ctx) {
  const { query, ok, err, uid, requireRole, cmaSimulator, mapCarrierBooking } = ctx;
  const write = requireRole(["operator", "admin", "occ_bk"]);
  const admin = requireRole(["admin"]);
  // Test Tools lists show only the rows of shipments the user can see (audit R6, lib/test-tools-scope.js).
  const scope = require("../lib/test-tools-scope")(ctx);

  cmaSimulator.registerRoutes(app);

  const off = res => err(res, "The demo CMA CGM is off (App Settings → Demo carrier)", 409);
  async function demoRow() {
    const [row] = await query("SELECT * FROM carrier_integrations WHERE carrier_code=$1", [CARRIER]);
    return row && row.adapter_key === ADAPTER && String(row.base_url || "").startsWith(cmaSimulator.baseUrl()) ? row : null;
  }

  app.get("/api/test-tools/cma-sim/status", write, async (req, res) => {
    const row = await demoRow();
    ok(res, { available: await cmaSimulator.allowed(), connected: !!row?.is_active, integrationId: row?.id || null, carrierCode: CARRIER,
      nextAnswer: cmaSimulator.getNextAnswer ? cmaSimulator.getNextAnswer() : null,
      // Another connection of CMDU's own (not the demo's) blocks Connect (H8, 2026-12-01: the panel says why before it's pressed).
      otherConnection: !row ? ((await query("SELECT adapter_key FROM carrier_integrations WHERE carrier_code=$1", [CARRIER]))[0]?.adapter_key || null) : null });
  });

  app.post("/api/test-tools/cma-sim/connect", admin, async (req, res) => {
    if (!(await cmaSimulator.allowed())) return off(res);
    const [existing] = await query("SELECT * FROM carrier_integrations WHERE carrier_code=$1", [CARRIER]);
    if (existing && !(await demoRow())) return err(res, `${CARRIER} already has a connection of its own (${existing.adapter_key}); remove it in App Settings first`, 409);
    const c = await cmaSimulator.connection();
    const now = new Date().toISOString();
    const values = [ADAPTER, true, JSON.stringify(["booking"]), c.baseUrl, "", "", "", "Demo CMA CGM (Test Tools): CMA's own APIs played by this server",
      now, "oauth2", c.tokenUrl, c.clientId, c.clientSecret, c.scopes, "basic", c.apiKeyHeader, c.apiKey];
    if (existing) {
      await query(`UPDATE carrier_integrations SET adapter_key=$1, is_active=$2, capabilities=$3, base_url=$4, auth_header_name=$5, credential=$6, webhook_secret=$7,
        notes=$8, updated_at=$9, auth_type=$10, token_url=$11, client_id=$12, client_secret=$13, oauth_scopes=$14, oauth_client_auth=$15, api_key_header=$16, api_key=$17
        WHERE id=$18`, [...values, existing.id]);
      require("../lib/carrier-integrations/auth").forgetTokens(existing.id);
    } else {
      await query(`INSERT INTO carrier_integrations (adapter_key, is_active, capabilities, base_url, auth_header_name, credential, webhook_secret, notes, updated_at,
        auth_type, token_url, client_id, client_secret, oauth_scopes, oauth_client_auth, api_key_header, api_key, id, carrier_code, created_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$9)`, [...values, `CIN-${uid()}`, CARRIER]);
    }
    const row = await demoRow();
    ok(res, { connected: true, integrationId: row.id, carrierCode: CARRIER });
  });

  app.delete("/api/test-tools/cma-sim/connect", admin, async (req, res) => {
    const row = await demoRow();
    if (!row) return ok(res, { connected: false });
    await query("DELETE FROM carrier_integrations WHERE id=$1", [row.id]);
    require("../lib/carrier-integrations/auth").forgetTokens(row.id);
    ok(res, { connected: false });
  });

  app.get("/api/test-tools/cma-sim/bookings", write, async (req, res) => {
    if (!(await cmaSimulator.allowed())) return off(res);
    const sims = await cmaSimulator.list();
    if (!sims.length) return ok(res, []);
    const refs = sims.map(s => s.bookingReference);
    const ecrs = sims.map(s => `cma-ecr:${s.electronicCustomerReference}`);
    const all = [...refs, ...ecrs];
    const rows = await query(`SELECT * FROM carrier_bookings WHERE carrier_booking_request_reference IN (${all.map((_, i) => `$${i + 1}`).join(",")})
      OR booking_ref IN (${refs.map((_, i) => `$${all.length + i + 1}`).join(",")})`, [...all, ...refs]);
    ok(res, await scope.byShipment(req, sims.map(s => {
      const r = rows.find(b => [s.bookingReference, `cma-ecr:${s.electronicCustomerReference}`].includes(b.carrier_booking_request_reference) || b.booking_ref === s.bookingReference);
      return { ...s, shipmentId: r?.shipment_id || null, cargoDeskBooking: r ? mapCarrierBooking(r) : null };
    }), s => s.shipmentId));
  });

  // The decision, then CargoDesk's booking polled at once.
  async function decided(res, ref, r) {
    if (!r.ok) return err(res, r.error, 404);
    // Ours under CMA's reference, or under our own while CMA answered 202 with none ("cma-ecr:<our reference>").
    const ecr = r.shipment?.electronicCustomerReference ? `cma-ecr:${r.shipment.electronicCustomerReference}` : "";
    const [booking] = await query(`SELECT * FROM carrier_bookings WHERE carrier_booking_request_reference=$1 OR booking_ref=$1
      OR ($2 <> '' AND carrier_booking_request_reference=$2) ORDER BY updated_at DESC LIMIT 1`, [ref, ecr]);
    let polled = null;
    if (booking && ctx.pollCarrierBooking) {
      const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [booking.shipment_id]);
      if (shipment) polled = await ctx.pollCarrierBooking(shipment, booking).catch(e => ({ ok: false, error: e.message }));
    }
    ok(res, { shipment: r.shipment, polled: polled ? { ok: polled.ok, changed: !!polled.changed, error: polled.error || null } : null });
  }
  app.post("/api/test-tools/cma-sim/bookings/:ref/confirm", write, async (req, res) => {
    if (!(await cmaSimulator.allowed())) return off(res);
    const b = req.body || {};
    decided(res, req.params.ref, await cmaSimulator.confirm(req.params.ref, { voyageReference: String(b.voyageReference || ""), vesselImo: String(b.vesselImo || ""),
      departureDate: String(b.departureDate || ""), arrivalDate: String(b.arrivalDate || ""), units: b.units && typeof b.units === "object" ? b.units : null }));
  });
  app.post("/api/test-tools/cma-sim/bookings/:ref/cancel", write, async (req, res) => {
    if (!(await cmaSimulator.allowed())) return off(res);
    decided(res, req.params.ref, await cmaSimulator.cancel(req.params.ref, String(req.body?.reason || "No space on this sailing")));
  });
  app.post("/api/test-tools/cma-sim/next-answer", write, async (req, res) => {
    if (!(await cmaSimulator.allowed())) return off(res);
    ok(res, { nextAnswer: cmaSimulator.setNextAnswer(req.body?.answer || null) });
  });
};
