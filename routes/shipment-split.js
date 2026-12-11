// Splitting a shipment (C1, TKT-7ZSQ0F): the dialog's answer, the split itself, and the parts of an order. The rules are in
// lib/shipment-split.js (ctx.shipmentSplit). A split changes the booking, so it is the export side's to do; a Completed or
// Cancelled shipment is refused by server.js's shipmentStatusLock before it gets here ("split" isn't an open section).
module.exports = function shipmentSplitRoutes(app, ctx) {
  const { query, ok, err, requireRole, auth, blockIfWrongSide } = ctx;
  const shipmentWrite = requireRole(["admin", "operator", "occ_bk"]);
  const answer = (res, r, status = 200) => (r.fail ? res.status(r.fail.status).json(r.fail.body) : ok(res, r.options || r.result, status));

  // What the split dialog shows: the containers (and why one can't move), the booking, the sailings, the lines that stay.
  app.get("/api/shipments/:id/split", auth(), async (req, res) => {
    answer(res, await ctx.shipmentSplit.options(req.params.id));
  });

  app.post("/api/shipments/:id/split", shipmentWrite, async (req, res) => {
    const [row] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!row) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, row, "export")) return;
    answer(res, await ctx.shipmentSplit.split(req.params.id, req.body || {}, req.user), 201);
  });

  // Putting a part back into the order's first shipment (question 6 A): what the dialog shows, and the start. The carrier's
  // answers move it on (lib/shipment-split.js onCarrierState). Export side, like the split.
  app.get("/api/shipments/:id/put-back", auth(), async (req, res) => {
    answer(res, await ctx.shipmentSplit.putBackOptions(req.params.id));
  });
  app.post("/api/shipments/:id/put-back", shipmentWrite, async (req, res) => {
    const [row] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!row) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, row, "export")) return;
    answer(res, await ctx.shipmentSplit.putBack(req.params.id, req.user), 201);
  });

  // The parts of the order a shipment belongs to: { rootId, parts: [{ id, part, status, vessel, voyage, etd, eta, bookingStatus,
  // containers }], putBack (the open one, or null) }, empty until it is split.
  app.get("/api/shipments/:id/parts", auth(), async (req, res) => {
    const parts = await ctx.shipmentSplit.partsOf(req.params.id);
    if (!parts) return err(res, "Shipment not found", 404);
    ok(res, parts);
  });
};
