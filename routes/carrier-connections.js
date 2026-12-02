"use strict";
// Carrier connection errors and health (story TKT-CDKTEN, 2026-12-01, mockup da469eb5). Routes only: the rules are
// lib/carrier-connections.js (ctx.carrierConnections) and lib/carrier-integrations/call-errors.js.
//
//   GET  /api/shipments/:id/carrier-connection?area=booking|si|vgm  the open failure on that part of the shipment, as the user
//        sees it (what didn't work, briefly, the cause code and the reference), with the connection's known problem — or null
//   GET  /api/carrier-connection-health          every connection and its state (System Health → Carriers)
//   POST /api/carrier-connection-health/:key/check (admin) the active check: sign in, ask for a booking that can't exist
//   GET  /api/carrier-connection-health/alerts   (admin) failing connections, and those that recovered in the last 24 hours
//   (not under /api/carrier-connections/: GET /api/carrier-connections/:carrierCode is how a carrier is connected, routes/dcsa-simulator.js)
//   GET  /api/carrier-call-errors?ref=CE-…      (admin) one failure, live or archived, with everything (the log line too)
//   GET  /api/carrier-call-errors?limit=        (admin) the latest failures
//   GET  /api/carrier-call-errors/codes         the six cause codes
//   POST /api/archive/carrier-call-errors/run   (admin) the archive move now ({ olderThanDays }, 90 unless outside production)

const { CODES } = require("../lib/carrier-integrations/call-errors");
const AREAS = ["booking", "si", "vgm"];

module.exports = function carrierConnectionRoutes(app, ctx) {
  const { query, ok, err, auth, requireRole, carrierConnections, carrierIntegrationFor } = ctx;
  const admin = requireRole(["admin"]);

  app.get("/api/shipments/:id/carrier-connection", auth(), async (req, res) => {
    const area = AREAS.includes(req.query.area) ? req.query.area : "booking";
    const [shipment] = await query("SELECT id, carrier_code FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    const integ = shipment.carrier_code ? await carrierIntegrationFor(shipment.carrier_code, "booking").catch(() => null) : null;
    const carrierName = integ?.adapter?.carrierName || shipment.carrier_code || "";
    ok(res, { area, error: await carrierConnections.openFor(shipment.id, area, { carrierName }) });
  });

  app.get("/api/carrier-connection-health", auth(), async (req, res) => ok(res, await carrierConnections.health()));

  app.post("/api/carrier-connection-health/:key/check", admin, async (req, res) => {
    const r = await carrierConnections.check(req.params.key, req.user?.name || req.user?.email || "");
    if (!r.ok && r.error === "No such connection") return err(res, r.error, 404);
    ok(res, r);
  });

  app.get("/api/carrier-connection-health/alerts", admin, async (req, res) => ok(res, await carrierConnections.alerts()));

  app.get("/api/carrier-call-errors/codes", auth(), (req, res) => ok(res, Object.entries(CODES).map(([code, c]) => ({ code, ...c }))));

  app.get("/api/carrier-call-errors", admin, async (req, res) => {
    if (req.query.ref) {
      const r = await carrierConnections.lookup(req.query.ref);
      return r ? ok(res, r) : err(res, "No error with that reference, here or in the archive", 404);
    }
    ok(res, await carrierConnections.recent({ limit: req.query.limit }));
  });

  app.post("/api/archive/carrier-call-errors/run", admin, async (req, res) => {
    const asked = Number(req.body?.olderThanDays);
    const days = Number.isFinite(asked) && asked >= 0 ? asked : 90;
    if (process.env.NODE_ENV === "production" && days < 90) return err(res, "In production records are archived after 90 days", 400);
    ok(res, await carrierConnections.archiveOld({ olderThanDays: days }));
  });
};
