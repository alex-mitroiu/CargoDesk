"use strict";

// Copying a shipment (C3, 2026-12-08): what the dialog shows and the copy. The rules are in lib/shipment-copy.js
// (ctx.shipmentCopy). Anyone who may create a shipment may copy one they can see (the :id param's scope check); the copy
// only reads the original, so a Completed or Cancelled shipment can be copied too ("copy" is open in shipmentStatusLock).
module.exports = function shipmentCopyRoutes(app, ctx) {
  const { ok, requireRole, auth } = ctx;
  const shipmentWrite = requireRole(["admin", "operator", "occ_bk"]);
  const answer = (res, r, status = 200) => (r.fail ? res.status(r.fail.status).json(r.fail.body) : ok(res, r.options || r.result, status));

  app.get("/api/shipments/:id/copy", auth(), async (req, res) => {
    answer(res, await ctx.shipmentCopy.options(req.params.id));
  });
  app.post("/api/shipments/:id/copy", shipmentWrite, async (req, res) => {
    answer(res, await ctx.shipmentCopy.copy(req.params.id, req.body || {}, req.user), 201);
  });
};
