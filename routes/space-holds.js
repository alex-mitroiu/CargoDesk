"use strict";

// Space holds expire (TKT-K1RODK, 2026-11-17). Routes only: the rules are lib/space-holds.js (ctx.spaceHolds).
//   GET  /api/shipments/:id/space-hold   the shipment's hold, for Contracts & Schedules' space panel
//   GET  /api/space-holds/mine           the bell: holds ending within a day, or ended in the last two,
//                                        on shipments the caller may act on as OCC/BK (the export office)
//   POST /api/space-holds/sweep          run the hourly sweep now (admin, operator; tests narrow it by shipmentIds)

const { mondayOf, isoWeekNumber, spaceDateOf } = require("../lib/iso-week");
const { holdStatusSql } = require("../lib/space-holds");

module.exports = function spaceHoldsRoutes(app, ctx) {
  const { query, ok, err, auth, requireRole, mapShipment, applyShipmentAccessFilter, spaceHolds } = ctx;

  async function visibleRow(req, id) {
    const [row] = await query("SELECT * FROM shipments WHERE id=$1", [id]);
    if (!row) return null;
    const [seen] = await applyShipmentAccessFilter([mapShipment(row)], req.user, req);
    return seen ? row : null;
  }

  app.get("/api/shipments/:id/space-hold", auth(), async (req, res) => {
    if (!(await visibleRow(req, req.params.id))) return err(res, "Not found", 404);
    ok(res, await spaceHolds.view(req.params.id));
  });

  // Literal paths on /api/space-holds only (no :id route shares the base).
  app.get("/api/space-holds/mine", auth(), async (req, res) => {
    const rows = await query(
      `SELECT s.*, ${holdStatusSql("cb")} AS booking_status, a.hold_own_rule, a.hold_days, a.hold_cutoff_days, a.hold_action,
              a.contract_number AS alloc_contract_number, a.space_basis AS alloc_space_basis
       FROM shipments s JOIN allocations a ON a.id=s.allocation_id LEFT JOIN carrier_bookings cb ON cb.shipment_id=s.id
       WHERE COALESCE(s.status, '') NOT IN ('Cancelled', 'Completed') AND COALESCE(${holdStatusSql("cb")}, '') IN ('', 'Created')`);
    const due = await spaceHolds.upcoming(rows);
    if (!due.length) return ok(res, []);
    const seen = new Set((await applyShipmentAccessFilter(due.map(d => mapShipment(d.s)), req.user, req)).map(s => s.id));
    const out = [];
    for (const d of due) {
      if (!seen.has(d.s.id)) continue;
      const shipment = mapShipment(d.s);
      // The shipment's export office is told (the plan's "who is told"); admin and operator see every one.
      if (ctx.bookingEscalations && !(await ctx.bookingEscalations.canActAs(req.user, req, "occ_bk", shipment))) continue;
      const [{ teu }] = await query(`SELECT COALESCE(SUM(${ctx.TEU_EXPR("c")}), 0) AS teu FROM containers c WHERE c.shipment_id=$1`, [d.s.id]);
      const week = d.s.alloc_space_basis === "week" ? mondayOf(spaceDateOf(d.s.etd, d.s.cargo_ready_date)) : "";
      out.push({ shipmentId: d.s.id, state: d.state, until: d.until || "", endedAt: d.endedAt || "", daysLeft: d.daysLeft ?? null,
        teu: Number(teu) || 0, allocationId: d.s.allocation_id, contractNumber: d.s.alloc_contract_number || "",
        week, weekNumber: week ? isoWeekNumber(week) : null, pol: d.s.pol, pod: d.s.pod });
    }
    out.sort((a, b) => (a.until || "").localeCompare(b.until || ""));
    ok(res, out);
  });

  app.post("/api/space-holds/sweep", requireRole(["admin", "operator"]), async (req, res) => {
    const ids = Array.isArray(req.body?.shipmentIds) ? req.body.shipmentIds.map(String) : null;
    ok(res, await spaceHolds.sweep({ shipmentIds: ids }));
  });

  // Hourly: holds end on a day, so an hour is soon enough.
  const timer = setInterval(() => {
    spaceHolds.sweep().catch(e => console.error("Space hold sweep failed:", e.message));
  }, 60 * 60000);
  timer.unref?.();
};
