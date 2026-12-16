"use strict";

// ─── Copying a shipment (C3, 2026-12-08, epic TKT-K7ICYT) ──────────────────────────────────────────────────────────────
// Mockup "Charge Codes, Retries, E-mails and Copy", https://claude.ai/artifact/XV6vQpWDHEjkmJbFRtSXZh (C3); the user's answers
// 2026-12-08: 11 A the containers come without weights (description, HS code, packages and type yes; numbers and seals
// never); 12 A 1 to 10 copies at once; 13 A from the shipment header's icon row and the Shipments list's row menu; and the
// space configuration is not copied (the copy has no ETD yet, weekly space counts in the ETD's week, and copying would start
// a space hold). A repeat order: a new shipment with its own SHP number, made from the shipment row column by column (C1's
// copyRow, every column except NOT_COPIED and COPY_SKIP), its parties (and the addresses told when the carrier answers, C2),
// side offices, route legs without vessel, voyage or dates, and, when ticked, its containers and services.
// Never: dates, the sailing, the booking, B/L numbers, documents, cost lines (the contract's come in again), events, messages,
// history, the space configuration, the spot offer. The shipment's rules (§8.64) require the parties, the route and carrier,
// the Incoterm and commodity, the offices and a Central shipment's contract, so those are always copied (locked in the
// dialog); an expired contract is copied too: Contracts & Schedules asks for another once the copy's sailing shows it no
// longer fits (§8.64 phase 2b). A Completed or Cancelled shipment can be copied ("copy" is open in shipmentStatusLock).

const shipmentRules = require("./validation/shipment");

// Besides the split's NOT_COPIED: the sailing and its dates, the space, the steering verdict (worked out again), the quote it
// came from, the per-load declared value, and a carrier's own booking fields.
const COPY_SKIP = ["etd", "eta", "cargo_ready_date", "vessel", "voyage", "vessel_imo", "allocation_id", "space_skip_reason", "space_overage_reason",
  "space_selection", "steering_line_id", "steering_verdict", "steering_rank", "steering_pick", "steering_reason",
  // How it was booked (§8.72): a copy is a new booking, never "unsteered" with the first one's reason (release audit A3, 2026-12-16).
  "steering_mode", "steering_reason_code", "source_quote_id",
  "declared_value", "carrier_extensions"];
// A container's own: its number and seals, the weights (11 A), VGM and cut-offs, the box's tare, a carrier's own fields.
const CONTAINER_SKIP = new Set(["id", "shipment_id", "container_number", "seal_number", "seals", "gross_weight_kg", "volume_cbm", "vgm_weight_kg",
  "vgm_status", "vgm_cutoff", "vgm_method", "vgm_rejection_reason", "cy_cutoff", "tare_weight_kg", "carrier_extensions", "dg_details"]);
const MAX_COPIES = 10;
const fail = (status, error, extra = {}) => ({ fail: { status, body: { error, ...extra } } });
const day = v => String(v || "").slice(0, 10);
const codeOf = c => c.iso_equipment_code || `${c.size || ""}${c.type || ""}`;
const today = () => new Date().toISOString().slice(0, 10);

// A DG container's facts without the per-load net weight (DCSA netWeight).
const dgWithoutWeight = raw => {
  if (!raw) return raw;
  try { const d = JSON.parse(raw); if (d && typeof d === "object") { delete d.netWeightKg; return JSON.stringify(d); } } catch { /* kept as it was */ }
  return raw;
};

module.exports = function createShipmentCopy(ctx) {
  const { query, transaction, uid, logEvent } = ctx;
  const split = () => ctx.shipmentSplit;

  // The contract as the copy will have it: copied whatever its state; the dialog says when it no longer covers today.
  async function contractOf(row) {
    if (row.contract_type !== "Central") return { type: row.contract_type || "", ref: "", note: row.contract_type === "SPOT"
      ? "SPOT: the copy gets its own spot offer (the offer belongs to one booking)" : `${row.contract_type || "No contract type"}: no contract` };
    const c = row.contract_id && ctx.loadContract ? await ctx.loadContract(row.contract_id).catch(() => null) : null;
    const ref = row.contract_ref || c?.contractNumber || row.contract_id || "";
    const ended = c?.validTo && day(c.validTo) < today();
    const inactive = c && c.status && c.status !== "Active";
    return { type: "Central", ref, status: c?.status || "", validTo: day(c?.validTo), fits: !!c && !ended && !inactive,
      note: !c ? `${ref}: not found any more; Contracts & Schedules asks for another`
        : ended ? `${ref} ended on ${day(c.validTo)}: Contracts & Schedules asks for another once the copy has a sailing`
        : inactive ? `${ref} is ${c.status}: Contracts & Schedules asks for another once the copy has a sailing`
        : `${ref} (Central), if it still covers the route on the new dates` };
  }

  // What the copy dialog shows (GET /api/shipments/:id/copy).
  async function options(shipmentId) {
    const [row] = await query(`SELECT s.*, emo.name AS emo_name, imo.name AS imo_name FROM shipments s
      LEFT JOIN offices emo ON emo.id = s.emo_office_id LEFT JOIN offices imo ON imo.id = s.imo_office_id WHERE s.id=$1`, [shipmentId]);
    if (!row) return fail(404, "Shipment not found");
    const parties = await query("SELECT role, customer_name FROM shipment_parties WHERE shipment_id=$1 ORDER BY role", [row.id]);
    const told = await query("SELECT email FROM shipment_notify_recipients WHERE shipment_id=$1", [row.id]);
    const legs = await query("SELECT * FROM shipment_legs WHERE shipment_id=$1 ORDER BY leg_order, created_at", [row.id]);
    const ctrs = await query("SELECT * FROM containers WHERE shipment_id=$1 ORDER BY container_number, id", [row.id]);
    const services = await query("SELECT service_type, side, vendor_name FROM shipment_services WHERE shipment_id=$1 ORDER BY side, service_type", [row.id]);
    const contract = await contractOf(row);
    const byCode = new Map();
    // As people say it (40HC), the ISO code (45G1) only when size and type are missing.
    const said = c => (c.size && c.type ? `${c.size}${c.type}` : codeOf(c));
    for (const c of ctrs) byCode.set(said(c), (byCode.get(said(c)) || 0) + 1);
    const cargo = [...new Set(ctrs.map(c => c.cargo_description).filter(Boolean))].slice(0, 2).join("; ");
    const hs = [...new Set(ctrs.map(c => c.hs_code).filter(Boolean))].slice(0, 3).join(", ");
    const route = `${row.pol || "?"} → ${row.pod || "?"} by ${row.carrier_code || "?"}`
      + `${row.movement_type ? `, ${row.movement_type}` : ""}${row.service_type ? `, ${row.service_type}` : ""}`;
    const groups = [
      { key: "parties", label: "Parties", locked: true, on: true, summary: `${row.shipper_name || "—"} → ${row.consignee_name || "—"}; principal ${row.principal_name || "—"}`
        + `${parties.length ? `; ${parties.map(p => `${p.role} ${p.customer_name}`).join(", ")}` : ""}`
        + `${told.length ? `; the ${told.length === 1 ? "address" : `${told.length} addresses`} told when the carrier answers` : ""}` },
      { key: "route", label: "Route and carrier", locked: true, on: true, summary: `${route} (${legs.length === 1 ? "the leg" : `the ${legs.length} legs`} without vessel, voyage or dates)` },
      { key: "contract", label: "Contract", locked: true, on: row.contract_type === "Central", warn: contract.type === "Central" && !contract.fits, summary: contract.note },
      { key: "containers", label: "Containers", locked: false, on: ctrs.length > 0, available: ctrs.length > 0,
        summary: ctrs.length ? `${[...byCode].map(([code, n]) => `${n} × ${code}`).join(", ")}${cargo ? `, ${cargo}` : ""}${hs ? `, HS ${hs}` : ""} (no container numbers, seals or weights)`
          : "None on this shipment" },
      { key: "terms", label: "Terms", locked: true, on: true, summary: [row.incoterm, row.commodity_code && `commodity ${row.commodity_code}`, row.freight_terms && `freight ${row.freight_terms}`]
        .filter(Boolean).join(", ") + (row.payment_terms ? ", the payment terms per charge" : "") },
      { key: "offices", label: "Offices", locked: true, on: true, summary: `Export ${row.emo_name || row.emo_office_id || "—"}, import ${row.imo_name || row.imo_office_id || "—"}` },
      { key: "services", label: "Services", locked: false, on: services.length > 0, available: services.length > 0,
        summary: services.length ? `${services.map(s => `${s.side} ${s.service_type}${s.vendor_name ? ` (${s.vendor_name})` : ""}`).join(", ")}: as Requested, with their stops` : "None on this shipment" },
    ];
    return { options: { shipmentId: row.id, status: row.status, maxCopies: MAX_COPIES, groups, contract,
      neverCopied: "ETD, ETA, cargo-ready date, the sailing, the booking, B/L numbers, documents, cost lines (the contract's rates come in again), the space configuration, events, messages, history" } };
  }

  // One copy, in one transaction. → the new id.
  async function copyOne(row, { containers, services }, actor) {
    const id = `SHP-${uid()}`, now = new Date().toISOString();
    const skip = new Set([...split().NOT_COPIED, ...COPY_SKIP]);
    await transaction(async tx => {
      const q = tx.query, copyRow = split().copyRow;
      await copyRow(q, "shipments", row, { id, created_at: now, status: "Active" }, skip);
      for (const p of await q("SELECT * FROM shipment_parties WHERE shipment_id=$1", [row.id]))
        await copyRow(q, "shipment_parties", p, { id: `SPT-${uid()}`, shipment_id: id, created_at: now });
      for (const o of await q("SELECT * FROM shipment_side_offices WHERE shipment_id=$1", [row.id]))
        await copyRow(q, "shipment_side_offices", o, { id: `SSO-${uid()}`, shipment_id: id, added_at: now, added_by: actor });
      for (const r of await q("SELECT * FROM shipment_notify_recipients WHERE shipment_id=$1", [row.id]))
        await copyRow(q, "shipment_notify_recipients", r, { id: `SNR-${uid()}`, shipment_id: id, added_by: actor, added_at: now });
      for (const l of await q("SELECT * FROM shipment_legs WHERE shipment_id=$1 ORDER BY leg_order, created_at", [row.id]))
        await copyRow(q, "shipment_legs", l, { id: `LEG-${uid()}`, shipment_id: id, created_at: now, etd: null, eta: null, atd: null, ata: null,
          etd_source: "", eta_source: "", atd_source: "", ata_source: "", vessel: "", vessel_imo: "", voyage: "" });
      if (containers) {
        for (const c of await q("SELECT * FROM containers WHERE shipment_id=$1 ORDER BY container_number, id", [row.id])) {
          const cid = `CTR-${uid()}`;
          await copyRow(q, "containers", c, { id: cid, shipment_id: id, container_number: "", dg_details: dgWithoutWeight(c.dg_details) }, CONTAINER_SKIP);
          // Its packing list, parents before their children.
          const packs = await q("SELECT * FROM container_packages WHERE container_id=$1 ORDER BY (parent_id IS NOT NULL), position, created_at", [c.id]);
          const ids = new Map();
          for (const pk of packs) {
            const pid = `PKG-${uid()}`;
            ids.set(pk.id, pid);
            await copyRow(q, "container_packages", pk, { id: pid, container_id: cid, parent_id: pk.parent_id ? ids.get(pk.parent_id) || null : null, created_at: now });
          }
        }
      }
      if (services) {
        for (const svc of await q("SELECT * FROM shipment_services WHERE shipment_id=$1", [row.id])) {
          const svcId = `SVC-${uid()}`;
          await copyRow(q, "shipment_services", svc, { id: svcId, shipment_id: id, status: "Requested", requested_date: "", confirmed_date: "", completed_date: "",
            created_at: now, created_by: actor });
          // The shared stops, without times (a container's own stops belong to that container).
          for (const st of await q("SELECT * FROM haulage_stops WHERE service_id=$1 AND container_id IS NULL", [svc.id]))
            await copyRow(q, "haulage_stops", st, { id: `HST-${uid()}`, service_id: svcId, created_at: now, updated_at: now });
        }
      }
    });
    return id;
  }

  // Copy (POST /api/shipments/:id/copy). body: { containers, services, copies }. → { ids, shipment (the first, enriched) }.
  async function copy(shipmentId, body = {}, user) {
    const actor = user?.name || user?.email || "";
    const [row] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
    if (!row) return fail(404, "Shipment not found");
    const copies = body.copies === undefined ? 1 : Number(body.copies);
    if (!Number.isInteger(copies) || copies < 1 || copies > MAX_COPIES) return fail(400, `copies must be a whole number from 1 to ${MAX_COPIES}`);
    const containers = body.containers !== false, services = body.services !== false;
    // A copy is a new shipment under the shipment's rules: what it takes must pass them (its dates are left behind).
    const record = { ...shipmentRules.fromRow(row), etd: "", eta: "", cargoReadyDate: "" };
    const problems = shipmentRules.shipmentProblems(record, { mode: "create", offices: await shipmentRules.officesOf(query, record) });
    if (problems.length) {
      const refusal = shipmentRules.refusal(row.id, shipmentRules.saveVerdict([], problems), { creating: true });
      return { fail: { status: 400, body: { ...refusal, error: `Fix ${row.id} first: a copy takes it as it is. ${problems.map(p => p.message).join("; ")}.` } } };
    }
    const ids = [];
    for (let i = 0; i < copies; i++) ids.push(await copyOne(row, { containers, services }, actor));

    const ctrCount = containers ? Number((await query("SELECT COUNT(*) AS n FROM containers WHERE shipment_id=$1", [row.id]))[0]?.n || 0) : 0;
    for (const id of ids) {
      await ctx.syncShipmentFromLegs(id, actor);
      await logEvent(id, "SHIPMENT_CREATED", null, null, null, JSON.stringify({ pol: row.pol, pod: row.pod, carrier: row.carrier_code, status: "Active",
        contractType: row.contract_type, source: "copy", copiedFrom: row.id, containers: ctrCount, services }), actor);
      // As a shipment created any other way: its carrier offices, the contract's lines, the steering verdict, screening.
      await ctx.carrierOffices.determine(id, { actor }).catch(e => console.error(`Copy ${id} carrier offices:`, e.message));
      if (row.contract_type === "Central" && row.contract_id) await ctx.importContractRates(id).catch(e => console.error(`Copy ${id} contract lines:`, e.message));
      try { await ctx.whereToBook?.recordVerdict(id, { actor }); } catch (e) { console.error(`Steering verdict ${id}:`, e.message); }
      if (ctx.sanctionsMap?.size > 0) await ctx.screenShipmentById(id).catch(() => {});
    }
    await logEvent(row.id, "SHIPMENT_COPIED", null, null, ids.join(", "), JSON.stringify({ copies: ids, containers, services }), actor);

    const [first] = await query(`SELECT s.*, p1.name AS pol_name, p2.name AS pod_name,
        emo.code AS emo_office_code, emo.name AS emo_office_name, imo.code AS imo_office_code, imo.name AS imo_office_name,
        ctrl.code AS controlling_office_code, ctrl.name AS controlling_office_name, ${ctx.SHIPMENT_ENRICHMENT_SELECT}
      FROM shipments s
      LEFT JOIN port_locations p1 ON p1.unlocode = s.pol LEFT JOIN port_locations p2 ON p2.unlocode = s.pod
      LEFT JOIN offices emo ON emo.id = s.emo_office_id LEFT JOIN offices imo ON imo.id = s.imo_office_id
      LEFT JOIN offices ctrl ON ctrl.id = s.controlling_office_id
      ${ctx.SHIPMENT_ENRICHMENT_JOINS}
      WHERE s.id = $1`, [ids[0]]);
    return { result: { ids, copiedFrom: row.id, containers, services, shipment: ctx.mapShipment(first) } };
  }

  return { COPY_SKIP, CONTAINER_SKIP, MAX_COPIES, options, copy };
};
module.exports.COPY_SKIP = COPY_SKIP;
module.exports.CONTAINER_SKIP = CONTAINER_SKIP;
