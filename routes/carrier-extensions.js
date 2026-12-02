"use strict";
// A carrier's own booking fields on a shipment (the CarrierBooking API Hub, 2026-11-27, epic TKT-88BNTD story H1;
// lib/carrier-integrations/extensions.js). Only when the shipment's carrier is booked through a connector that has an
// extension (today CMA CGM's, cmacgm.bookingrequest.v1); for a DCSA carrier the view says there is none.
//
//   GET /api/shipments/:id/carrier-extensions → { carrierCode, connector, extension: { name, title, carrierName, booking,
//        container, labels } | null, booking, containers: [{ id, containerNumber, iso, isReefer, isDg, unNumbers, value }],
//        lines: [{ index, iso, count, containerIds, containerNumbers, description, grossWeightKg, isReefer, setTemperatureC,
//        ventsOpen, isDg, unNumbers, outOfGauge, value, disagree }] (as the booking request groups them, H8 2026-12-01),
//        originCarrierHaulage, emptyPickupOperatorDefault: { name, from } | null, bookingFor: { name, role, customerId },
//        behalfOfDefault: { code, from } | null, canEdit }
//   PUT /api/shipments/:id/carrier-extensions { name, booking?, containers?: { <containerId>: <value> } } → the view.
//        Each part sent replaces what was stored for that extension (an empty object clears it); each is checked against the
//        extension's schema, and a field it doesn't define is refused. Who may: as for the booking's other fields
//        (ctx.officeSplit.mayEdit: the shipment's OCC/BK on the export side, an admin or an operator). Locked with the shipment.

const extensions = require("../lib/carrier-integrations/extensions");

module.exports = function carrierExtensionRoutes(app, ctx) {
  const { query, ok, err, auth, carrierIntegrationFor, logEvent } = ctx;
  const isReeferIso = iso => /^[0-9L][0-9A-Z]R/.test(String(iso || ""));

  async function partnerDefault(shipment, adapter) {
    if (!adapter?.partnerIdType) return null;
    const ids = async id => {
      if (((await ctx.getSettings()).customer_source || "local") === "remote") {
        try { return (await ctx.callCustomerService("GET", `/internal/customers/${id}/identifiers`)) || []; } catch { return []; }
      }
      return (await query("SELECT id_type, id_code FROM customer_identifiers WHERE customer_id=$1 ORDER BY is_primary DESC, created_at", [id]))
        .map(r => ({ idType: r.id_type, idCode: r.id_code }));
    };
    for (const [id, from] of [[shipment.principal_id, "principal"], [shipment.shipper_id, "shipper"]]) {
      if (!id) continue;
      const code = (await ids(id)).find(i => String(i.idType || "").trim().toUpperCase() === adapter.partnerIdType.toUpperCase())?.idCode;
      if (String(code || "").trim()) return { code: String(code).trim(), from };
    }
    return null;
  }

  async function view(shipment, user, req) {
    const integ = shipment.carrier_code ? await carrierIntegrationFor(shipment.carrier_code, "booking") : null;
    const adapter = integ?.adapter || null;
    const ext = adapter?.extension ? extensions.getExtension(adapter.extension) : null;
    const canEdit = ctx.officeSplit ? !!(await ctx.officeSplit.mayEdit(user, req, shipment)) : false;
    const base = { carrierCode: shipment.carrier_code || "", connector: adapter ? { adapterKey: integ.row.adapter_key, carrierName: adapter.carrierName || "" } : null, canEdit };
    if (!ext) return { ...base, extension: null, booking: {}, containers: [], lines: [], behalfOfDefault: null };
    const ctrs = await query(`SELECT id, container_number, size, type, iso_equipment_code, is_dg, dg_un_number, carrier_extensions, set_temperature_c,
      is_shipper_owned, is_non_operating_reefer, reefer_settings, cargo_description, gross_weight_kg FROM containers
      WHERE shipment_id=$1 ORDER BY container_number, id`, [shipment.id]);
    const containers = ctrs.map(c => {
      const iso = c.iso_equipment_code || `${c.size || ""}${c.type || ""}`;
      return { id: c.id, containerNumber: c.container_number || "", iso, isReefer: isReeferIso(iso), isDg: !!c.is_dg,
        unNumbers: c.dg_un_number ? [String(c.dg_un_number)] : [], value: extensions.parseStored(c.carrier_extensions)[ext.name] || {} };
    });
    // The lines as the booking request groups them (H8, the user's decision 1 of 2026-12-01: CMA CGM takes one value per cargo
    // line, so the screen edits a line and writes every container of it).
    const draft = ctx.bookingLinesFor ? await ctx.bookingLinesFor(shipment).catch(() => null) : null;
    const lines = [];
    if (draft) {
      const byIndex = new Map();
      ctrs.forEach((c, i) => {
        const index = draft.lineOf(c);
        if (!index) return;
        if (!byIndex.has(index)) byIndex.set(index, { index, rows: [] });
        byIndex.get(index).rows.push([c, containers[i]]);
      });
      for (const { index, rows } of [...byIndex.values()].sort((a, b) => a.index - b.index)) {
        const [first, firstView] = rows[0];
        const key = v => JSON.stringify(v || {});
        const set = r => { try { return JSON.parse(r.reefer_settings || "null") || {}; } catch { return {}; } };
        const temp = first.set_temperature_c === null || first.set_temperature_c === undefined || first.set_temperature_c === "" ? null : Number(first.set_temperature_c);
        lines.push({
          index, iso: firstView.iso, count: rows.length,
          containerIds: rows.map(([c]) => c.id), containerNumbers: rows.map(([c]) => c.container_number || ""),
          description: first.cargo_description || "",
          grossWeightKg: rows.reduce((s, [c]) => s + (Number(c.gross_weight_kg) || 0), 0),
          isReefer: firstView.isReefer && !first.is_non_operating_reefer && Number.isFinite(temp), setTemperatureC: Number.isFinite(temp) ? temp : null,
          ventsOpen: firstView.isReefer ? !!set(first).ventilationOpen : null,
          isDg: rows.some(([, v]) => v.isDg), unNumbers: [...new Set(rows.flatMap(([, v]) => v.unNumbers))],
          // Out of gauge: open-top (U) and platform / flat-rack (P) equipment, ISO 6346's type group.
          outOfGauge: /^[0-9L][0-9A-Z][UP]/.test(firstView.iso),
          value: firstView.value, disagree: new Set(rows.map(([, v]) => key(v.value))).size > 1,
        });
      }
    }
    return {
      ...base,
      extension: { name: ext.name, title: ext.title, carrierName: ext.carrierName, booking: ext.parts.booking, container: ext.parts.container, labels: ext.labels },
      booking: extensions.parseStored(shipment.carrier_extensions)[ext.name] || {},
      containers, lines,
      originCarrierHaulage: !!draft?.originCarrierHaulage,
      emptyPickupOperatorDefault: draft?.pickupTrucker ? { name: draft.pickupTrucker, from: "pickup" } : null,
      bookingFor: { name: shipment.principal_name || shipment.shipper_name || "", role: shipment.principal_id || shipment.principal_name ? "principal" : "shipper",
        customerId: shipment.principal_id || shipment.shipper_id || "" },
      behalfOfDefault: await partnerDefault(shipment, adapter),
    };
  }

  app.get("/api/shipments/:id/carrier-extensions", auth(), async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    ok(res, await view(shipment, req.user, req));
  });

  app.put("/api/shipments/:id/carrier-extensions", auth(), async (req, res) => {
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    if (!ctx.officeSplit || !(await ctx.officeSplit.mayEdit(req.user, req, shipment)))
      return err(res, "Only the shipment's OCC/BK (export side), an admin or an operator can change what the booking request states", 403);
    const body = req.body || {};
    const ext = extensions.getExtension(String(body.name || ""));
    if (!ext) return err(res, `${body.name || "(none)"} isn't a carrier extension`, 400);
    const problems = [];
    if (body.booking !== undefined) {
      const v = extensions.validatePart(ext.name, "booking", extensions.compact(body.booking) || {});
      if (!v.ok) problems.push(...v.problems);
    }
    const ctrRows = body.containers && typeof body.containers === "object"
      ? await query("SELECT id, container_number, carrier_extensions FROM containers WHERE shipment_id=$1", [shipment.id]) : [];
    const ctrById = new Map(ctrRows.map(c => [c.id, c]));
    for (const [cid, value] of Object.entries(body.containers || {})) {
      const c = ctrById.get(cid);
      if (!c) { problems.push(`${cid}: not a container of this shipment`); continue; }
      const v = extensions.validatePart(ext.name, "container", extensions.compact(value) || {});
      if (!v.ok) problems.push(...v.problems.map(p => `${c.container_number || cid}: ${p}`));
    }
    if (problems.length) return err(res, `Not saved: ${problems.join("; ")}`, 400);

    const by = req.user?.name || req.user?.email || "";
    if (body.booking !== undefined) {
      const next = extensions.withPart(shipment.carrier_extensions, ext.name, body.booking);
      if (next !== (shipment.carrier_extensions || "")) {
        await query("UPDATE shipments SET carrier_extensions=$1 WHERE id=$2", [next, shipment.id]);
        await logEvent(shipment.id, "FIELD_UPDATED", "carrier_extensions", JSON.stringify(extensions.parseStored(shipment.carrier_extensions)[ext.name] || {}),
          JSON.stringify(extensions.parseStored(next)[ext.name] || {}), JSON.stringify({ reason: `${ext.title}, for the booking request` }), by);
      }
    }
    for (const [cid, value] of Object.entries(body.containers || {})) {
      const c = ctrById.get(cid);
      const next = extensions.withPart(c.carrier_extensions, ext.name, value);
      if (next !== (c.carrier_extensions || "")) {
        await query("UPDATE containers SET carrier_extensions=$1 WHERE id=$2", [next, cid]);
        await logEvent(shipment.id, "FIELD_UPDATED", `container ${c.container_number || cid}: carrier_extensions`,
          JSON.stringify(extensions.parseStored(c.carrier_extensions)[ext.name] || {}), JSON.stringify(extensions.parseStored(next)[ext.name] || {}),
          JSON.stringify({ reason: `${ext.title}, for the booking request` }), by);
      }
    }
    const [fresh] = await query("SELECT * FROM shipments WHERE id=$1", [shipment.id]);
    ok(res, await view(fresh || shipment, req.user, req));
  });
};
