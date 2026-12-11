"use strict";

// The Charge Codes list (K1, 2026-12-08; Master Data → Finance → Charge Codes). Everyone reads it (every cost form picks from
// it); admins and trade managers edit it (answer 3 A). The Names to correct report lists the names on cost lines that aren't on
// it, and its expanded row the shipments under one name (those the user can see), each corrected line by line on Cost Entry.
// Not to be confused with routes/charge-codes.js (the automated charge definitions and the charge sides). Rules:
// lib/charge-codes.js (ctx.chargeCodes).
module.exports = function chargeCodeListRoutes(app, ctx) {
  const { ok, err, requireRole, auth, applyShipmentAccessFilter, mapShipment, query } = ctx;
  const editors = requireRole(["admin", "trade_manager"]);
  const reporters = requireRole(["admin", "trade_manager", "operator"]);
  const answer = (res, r, status = 200) => (r.fail ? res.status(r.fail.status).json(r.fail.body) : ok(res, r.result, status));
  const actorOf = req => req.user?.name || req.user?.email || "";

  app.get("/api/charge-codes", auth(), async (req, res) => ok(res, await ctx.chargeCodes.list()));
  // Literal paths before /:code.
  app.get("/api/charge-codes/names-to-correct", reporters, async (req, res) => {
    const names = await ctx.chargeCodes.namesToCorrect();
    ok(res, { names, lines: names.reduce((n, r) => n + r.lines, 0), shipments: names.reduce((n, r) => n + r.shipments, 0) });
  });
  app.get("/api/charge-codes/names-to-correct/shipments", reporters, async (req, res) => {
    const name = String(req.query.name || "");
    if (!name) return err(res, "name is required");
    const rows = await ctx.chargeCodes.shipmentsWith(name);
    const full = rows.length ? await query(`SELECT * FROM shipments WHERE id IN (${rows.map((_, i) => `$${i + 1}`).join(",")})`, rows.map(r => r.id)) : [];
    const seen = new Set((await applyShipmentAccessFilter(full.map(mapShipment), req.user, req)).map(s => s.id));
    ok(res, rows.filter(r => seen.has(r.id)).map(r => ({ id: r.id, pol: r.pol || "", pod: r.pod || "", carrierCode: r.carrier_code || "", status: r.status, lines: Number(r.lines),
      buyLines: Number(r.buy_lines || 0), sellLines: Number(r.sell_lines || 0) })));
  });
  app.post("/api/charge-codes", editors, async (req, res) => answer(res, await ctx.chargeCodes.create(req.body || {}, actorOf(req)), 201));
  app.put("/api/charge-codes/:code", editors, async (req, res) => answer(res, await ctx.chargeCodes.update(String(req.params.code).toUpperCase(), req.body || {}, actorOf(req))));
  app.delete("/api/charge-codes/:code", editors, async (req, res) => answer(res, await ctx.chargeCodes.remove(String(req.params.code).toUpperCase())));
};
