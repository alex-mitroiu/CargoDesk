"use strict";

// E-mails when the carrier answers a booking (C2, 2026-12-08): the office's switch (Organization → Offices → Email Settings, admins, like
// the mail account it is sent from) and the shipment's recipients (Carrier Booking → Details, the export side, like the
// booking). The rules are in lib/booking-notices.js (ctx.bookingNotices); routes/edi.js applyCarrierState sends.
module.exports = function bookingNoticeRoutes(app, ctx) {
  const { query, ok, err, requireRole, auth, blockIfWrongSide } = ctx;
  const adminOnly = requireRole(["admin"]);
  const shipmentWrite = requireRole(["admin", "operator", "occ_bk"]);
  const answer = (res, r, status = 200) => (r.fail ? res.status(r.fail.status).json(r.fail.body) : ok(res, r.result, status));
  const actorOf = req => req.user?.name || req.user?.email || "";

  app.get("/api/offices/:id/booking-notices", adminOnly, async (req, res) => {
    const [office] = await query("SELECT id FROM offices WHERE id=$1", [req.params.id]);
    if (!office) return err(res, "Office not found", 404);
    ok(res, { ...(await ctx.bookingNotices.officeView(req.params.id)), choices: ctx.bookingNotices.EVENTS.map(([key, label]) => ({ key, label, optIn: ctx.bookingNotices.OPT_IN.includes(key) })) });
  });
  app.put("/api/offices/:id/booking-notices", adminOnly, async (req, res) => {
    const [office] = await query("SELECT id FROM offices WHERE id=$1", [req.params.id]);
    if (!office) return err(res, "Office not found", 404);
    answer(res, await ctx.bookingNotices.setOffice(req.params.id, req.body || {}));
  });

  // The shipment's list, its export office's switch and the last few e-mails sent.
  app.get("/api/shipments/:id/notify-recipients", auth(), async (req, res) => {
    const view = await ctx.bookingNotices.recipientsView(req.params.id);
    if (!view) return err(res, "Shipment not found", 404);
    ok(res, view);
  });
  app.post("/api/shipments/:id/notify-recipients", shipmentWrite, async (req, res) => {
    const [row] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!row) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, row, "export")) return;
    answer(res, await ctx.bookingNotices.addRecipient(req.params.id, req.body || {}, actorOf(req)), 201);
  });
  app.delete("/api/shipments/:id/notify-recipients/:recipientId", shipmentWrite, async (req, res) => {
    const [row] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!row) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, row, "export")) return;
    answer(res, await ctx.bookingNotices.removeRecipient(req.params.id, req.params.recipientId, actorOf(req)));
  });
};
