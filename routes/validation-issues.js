"use strict";

// Dependants (validation phase 5, TKT-YQA22N, ARCHITECTURE.md §8.74): what the bell and a shipment read of the kept problems,
// and the admins' re-check. Routes only: the rules are lib/validation/issues.js (ctx.validationIssues).
//   GET  /api/validation-issues/mine              the bell's "Needs a fix": shipments the user can see with problems a change
//                                                 elsewhere raised (or the hourly re-check), newest first
//   GET  /api/shipments/:id/validation-issues     the shipment's open problems as kept, with their causes
//   POST /api/validation-issues/sweep             admins: every open shipment checked again now (the hourly re-check)
module.exports = function validationIssuesRoutes(app, ctx) {
  const { ok, err, auth, requireRole, query, mapShipment, applyShipmentAccessFilter } = ctx;

  app.get("/api/validation-issues/mine", auth(), async (req, res) => {
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    ok(res, await ctx.validationIssues.forUser(req.user, req, { limit }));
  });

  app.get("/api/shipments/:id/validation-issues", auth(), async (req, res) => {
    const [row] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    const [seen] = row ? await applyShipmentAccessFilter([mapShipment(row)], req.user, req) : [];
    if (!seen) return err(res, "Shipment not found", 404);
    ok(res, { shipmentId: row.id, issues: await ctx.validationIssues.openFor(row.id) });
  });

  app.post("/api/validation-issues/sweep", auth(), requireRole(["admin"]), async (req, res) => {
    // On the background queue, never beside a queued re-check of the same shipment (the pre-release audit of 0.91.24, A2).
    ok(res, await ctx.validationIssues.sweepNow({ by: req.user?.name || req.user?.email || "" }));
  });
};
