"use strict";

// ─── Splitting a shipment (C1, TKT-7ZSQ0F, epic TKT-K7ICYT) ────────────────────────────────────────────────────────────
// Mockup "Split and Combine", https://claude.ai/code/artifact/c5ba86a6-a6dd-4746-8528-51382ae85ad5; all seven
// recommendations approved by the user on 2026-12-06 ("Go with your recommendations").
//
// DCSA Booking 2.0.4 has no split message (one request, one booking; a carrier that can't take everything confirms fewer,
// our L4), and a B/L names one vessel and voyage, so a part is a shipment of its own (question 1 A): its own booking,
// sailing, Shipping Instructions, VGM and documents, as everything is built today. It gets a new SHP number (5 A), linked to
// the order's first shipment (shipments.split_from) with its part number (split_part).
//
// What a part takes: the shipment row column by column, every column except NOT_COPIED (a column added later is copied
// unless it is listed there); its additional parties, side offices, route legs, services with their shared stops (the stops a
// moving container has on its own go with it), and its sailing: the same one, the next one the carrier sails, or none yet.
// Never: documents, B/L numbers, the booking, Shipping Instructions, VGM, customs filings, messages, the space hold state, and
// cost lines: the contract's are worked out on both (3 A), lines entered by hand stay on the original (the dialog lists them).
// A container can't move once it has an event, its VGM went to the carrier, or the shipment's Shipping Instructions or House
// B/L are out (4 A). The original's booking is not sent from here: Carrier Booking shows it changed since sent (Send update,
// or an amendment of a confirmed booking). Putting a part back (6 A) comes next; combining different shipments is
// consolidation and stays out (7 A). C3 (copy a shipment) reuses copyRow and NOT_COPIED.

const shipmentRules = require("./validation/shipment");

const NOT_COPIED = new Set(["id", "created_at", "status", "booking_ref", "bl_number", "bl_number_source", "master_bl_number",
  "space_badge", "space_taken_at", "space_hold_allocation_id", "space_hold_outcome", "space_hold_ended_at", "steering_checked_at",
  "spot_offer_id", "carrier_offices_for", "contract_removed", "split_from", "split_part", "atd", "ata"]);
const HOUSE_BL_OUT = ["ISSUED", "PENDING_SURRENDER_FOR_DELIVERY", "SURRENDERED_FOR_DELIVERY", "PENDING_SURRENDER_FOR_AMENDMENT"];
const SAILINGS = ["same", "next", "later"];
const isSea = l => (l.leg_type ? l.leg_type === "SEA" : l.mot === "SEA");
const day = v => String(v || "").slice(0, 10);
const fail = (status, error, extra = {}) => ({ fail: { status, body: { error, ...extra } } });
const codeOf = c => c.iso_equipment_code || `${c.size || ""}${c.type || ""}`;

// A copy of one row: every column of `row` except `skip` (left to the table's default) and those given in `set`.
async function copyRow(q, table, row, set = {}, skip = new Set()) {
  const cols = Object.keys(row).filter(c => !skip.has(c) && !(c in set));
  const names = [...cols, ...Object.keys(set)];
  const values = [...cols.map(c => row[c]), ...Object.values(set)];
  await q(`INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map((_, i) => `$${i + 1}`).join(", ")})`, values);
}

module.exports = function createShipmentSplit(ctx) {
  const { query, transaction, uid, logEvent } = ctx;

  // Why containers can't move: the whole shipment (Shipping Instructions or House B/L out), or each container's own reason.
  async function locksOf(row) {
    const [si] = await query("SELECT status FROM shipping_instructions WHERE shipment_id=$1", [row.id]);
    const [hbl] = await query(`SELECT reference FROM transport_documents WHERE shipment_id=$1 AND role='HOUSE'
      AND status IN (${HOUSE_BL_OUT.map((_, i) => `$${i + 2}`).join(",")}) LIMIT 1`, [row.id, ...HOUSE_BL_OUT]);
    const whole = si && ["Submitted", "Confirmed"].includes(si.status)
      ? `${row.id}'s Shipping Instructions are with the carrier: its containers stay together under them`
      : hbl ? `${row.id}'s House B/L ${hbl.reference || ""} is issued: its containers stay on it`.replace("  ", " ") : null;
    const containers = await query("SELECT * FROM containers WHERE shipment_id=$1 ORDER BY container_number, id", [row.id]);
    const ids = containers.map(c => c.id);
    const events = ids.length ? await query(`SELECT container_id, event_type, occurred_at FROM container_events
      WHERE container_id IN (${ids.map((_, i) => `$${i + 1}`).join(",")}) ORDER BY occurred_at`, ids) : [];
    const [b] = await query("SELECT booking_ref, carrier_code FROM carrier_bookings WHERE shipment_id=$1", [row.id]);
    const firstEvent = new Map();
    for (const e of events) if (!firstEvent.has(e.container_id)) firstEvent.set(e.container_id, e);
    const list = containers.map(c => {
      const ev = firstEvent.get(c.id);
      const lockedReason = whole ? whole
        : ev ? `${ev.event_type} on ${day(ev.occurred_at)}${b?.booking_ref ? ` under booking ${b.booking_ref}` : ""}: it stays`
        : c.vgm_status === "Submitted" ? `Its VGM went to ${b?.carrier_code || row.carrier_code || "the carrier"}: it stays`
        : null;
      return { row: c, lockedReason };
    });
    return { whole, containers: list };
  }

  // The original's booking with the carrier, as the split dialog explains it.
  async function bookingOf(row) {
    const [b] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [row.id]);
    if (!b) return { state: "none" };
    const m = ctx.mapCarrierBooking(b);
    const base = { carrierCode: m.carrierCode || row.carrier_code || "", reference: m.bookingRef || "" };
    if (b.status === "Pending" && b.last_response_status !== "send_failed") return { ...base, state: "pending" };
    if (b.status === "Confirmed" && m.partial?.lines?.length) {
      const confirmed = m.partial.lines.reduce((n, l) => n + (Number(l.confirmed) || 0), 0);
      const asked = m.partial.lines.reduce((n, l) => n + (Number(l.asked) || 0), 0);
      return { ...base, state: "partial", confirmed, asked, lines: m.partial.lines };
    }
    if (b.status === "Confirmed") return { ...base, state: "confirmed" };
    return { ...base, state: "none" };
  }

  // The sailing a part can take: the original's own (the latest saved, else its sea legs), and the carrier's next one after it.
  async function sailingsOf(row) {
    const legs = await query("SELECT * FROM shipment_legs WHERE shipment_id=$1 ORDER BY leg_order, created_at", [row.id]);
    const sea = legs.filter(isSea);
    const [sched] = await query("SELECT * FROM shipment_schedules WHERE shipment_id=$1 ORDER BY saved_at DESC LIMIT 1", [row.id]);
    const first = sea[0], last = sea[sea.length - 1];
    const same = sched
      ? { vesselName: sched.vessel_name || "", voyageNumber: sched.voyage_number || "", etd: day(sched.etd), eta: day(sched.eta), service: sched.service || "", scheduleId: sched.id }
      : first?.vessel ? { vesselName: first.vessel, voyageNumber: first.voyage || "", etd: day(first.etd), eta: day(last.eta), service: "" } : null;
    const pol = first?.pol || row.pol, pod = last?.pod || row.pod;
    let next = null;
    if (row.carrier_code && pol && pod && ctx.carrierSailings) {
      const after = same?.etd || day(new Date().toISOString());
      const found = await ctx.carrierSailings({ pol, pod, carrierCode: row.carrier_code, weeks: 8, all: true }).catch(() => []);
      next = found.filter(s => day(s.etd) > after && !(same && s.vesselName === same.vesselName && s.voyageNumber === same.voyageNumber))
        .sort((a, b) => day(a.etd).localeCompare(day(b.etd)))[0] || null;
    }
    return { same, next, pol, pod };
  }

  // The parts of the order this shipment belongs to (none until it is split).
  async function partsOf(shipmentId) {
    const [row] = await query("SELECT id, split_from, split_part FROM shipments WHERE id=$1", [shipmentId]);
    if (!row) return null;
    if (!row.split_part) return { rootId: row.id, parts: [] };
    const rootId = row.split_from || row.id;
    const rows = await query(`SELECT s.id, s.split_part, s.status, s.vessel, s.voyage, s.etd, s.eta, cb.status AS booking_status,
        (SELECT COUNT(*) FROM containers c WHERE c.shipment_id = s.id) AS containers
      FROM shipments s LEFT JOIN carrier_bookings cb ON cb.shipment_id = s.id
      WHERE s.id=$1 OR s.split_from=$1 ORDER BY s.split_part, s.created_at`, [rootId]);
    const [open] = await query(`SELECT * FROM shipment_put_backs WHERE into_id=$1 AND status IN ('amending','cancelling') ORDER BY created_at DESC LIMIT 1`, [rootId]);
    return { rootId, parts: rows.map(r => ({ id: r.id, part: r.split_part, status: r.status, vessel: r.vessel || "", voyage: r.voyage || "",
      etd: day(r.etd), eta: day(r.eta), bookingStatus: r.booking_status || null, containers: Number(r.containers) || 0 })),
      putBack: open ? mapPutBack(open) : null };
  }
  const mapPutBack = r => ({ id: r.id, partId: r.part_id, intoId: r.into_id, status: r.status, intoBookingStatus: r.into_booking_status,
    containerIds: (() => { try { return JSON.parse(r.container_ids || "[]"); } catch { return []; } })(), note: r.note || "",
    createdBy: r.created_by || "", createdAt: r.created_at, closedAt: r.closed_at || null });
  const openPutBackOf = async shipmentId => (await query(`SELECT * FROM shipment_put_backs WHERE (part_id=$1 OR into_id=$1)
    AND status IN ('amending','cancelling') ORDER BY created_at DESC LIMIT 1`, [shipmentId]))[0] || null;

  // What the split dialog shows (GET /api/shipments/:id/split).
  async function options(shipmentId) {
    const [row] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
    if (!row) return fail(404, "Shipment not found");
    const locks = await locksOf(row);
    const handEntered = await query(`SELECT type, charge_code, amount, currency, COALESCE(NULLIF(source,''),'manual') AS source
      FROM shipment_cost_lines WHERE shipment_id=$1 AND COALESCE(source,'') <> 'contract' ORDER BY type, charge_code`, [row.id]);
    const sailings = await sailingsOf(row);
    const order = await partsOf(row.id);
    return { options: {
      shipmentId: row.id, status: row.status, carrierCode: row.carrier_code || "", contractType: row.contract_type || "",
      contractRef: row.contract_ref || "", allocationId: row.allocation_id || "", spotOfferId: row.spot_offer_id || "",
      shipper: row.shipper_name || "", consignee: row.consignee_name || "", pol: sailings.pol, pod: sailings.pod,
      whole: locks.whole,
      containers: locks.containers.map(({ row: c, lockedReason }) => ({ id: c.id, number: c.container_number || "", code: codeOf(c), size: c.size || "",
        grossWeightKg: c.gross_weight_kg ?? null, packages: c.number_of_packages ?? null, packageCode: c.package_code || "", lockedReason })),
      booking: await bookingOf(row),
      sailings: { same: sailings.same, next: sailings.next },
      handEntered: handEntered.map(l => ({ type: l.type, chargeCode: l.charge_code, amount: Number(l.amount) || 0, currency: l.currency || "USD", source: l.source })),
      order,
    } };
  }

  // Split: the containers move to a new part (POST /api/shipments/:id/split). body: { containerIds, sailing: same | next | later }.
  async function split(shipmentId, body = {}, user) {
    const actor = user?.name || user?.email || "";
    const [row] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
    if (!row) return fail(404, "Shipment not found");
    if (["Completed", "Cancelled"].includes(row.status)) return fail(409, `${row.id} is ${row.status}: it can't be split`, { code: "SHIPMENT_LOCKED" });
    const sailing = String(body.sailing || "later");
    if (!SAILINGS.includes(sailing)) return fail(400, `sailing must be one of: ${SAILINGS.join(", ")}`);
    const pending = await openPutBackOf(row.id);
    if (pending) return fail(409, `${pending.part_id} is being put back into ${pending.into_id}: wait until that is done`, { code: "PUT_BACK_OPEN" });
    const locks = await locksOf(row);
    if (locks.whole) return fail(409, locks.whole, { code: "SPLIT_LOCKED" });
    const ids = [...new Set((Array.isArray(body.containerIds) ? body.containerIds : []).map(String))];
    if (!ids.length) return fail(400, "Pick the containers that move to the new part");
    const byId = new Map(locks.containers.map(c => [c.row.id, c]));
    const unknown = ids.filter(id => !byId.has(id));
    if (unknown.length) return fail(400, `${unknown.join(", ")} ${unknown.length === 1 ? "isn't" : "aren't"} on ${row.id}`);
    const locked = ids.map(id => byId.get(id)).filter(c => c.lockedReason);
    if (ids.length >= locks.containers.length)
      return fail(400, `Leave at least one container on ${row.id}. To move them all, change its sailing instead.`);
    if (locked.length) return fail(409, locked.map(c => `${c.row.container_number || c.row.id}: ${c.lockedReason}`).join("; "), { code: "SPLIT_LOCKED" });
    // A part is a new shipment under the shipment's rules (validation phase 2a): what it copies must pass them.
    const record = shipmentRules.fromRow(row);
    const problems = shipmentRules.shipmentProblems(record, { mode: "create", offices: await shipmentRules.officesOf(query, record) });
    if (problems.length) {
      const refusal = shipmentRules.refusal(row.id, shipmentRules.saveVerdict([], problems), { creating: true });
      return { fail: { status: 400, body: { ...refusal, error: `Fix ${row.id} first: a part copies it. ${problems.map(p => p.message).join("; ")}.` } } };
    }
    const sailings = await sailingsOf(row);
    if (sailing === "same" && !sailings.same) return fail(400, `${row.id} has no sailing yet: pick it later on the new part`);
    if (sailing === "next" && !sailings.next) return fail(409, `${row.carrier_code || "The carrier"} has no later sailing from ${sailings.pol} to ${sailings.pod} in the next 8 weeks: pick it later on the new part`);

    const rootId = row.split_from || row.id;
    const partId = `SHP-${uid()}`;
    const now = new Date().toISOString();
    const moving = ids.map(id => byId.get(id).row);
    let part = 2;
    await transaction(async tx => {
      const q = tx.query;
      const [{ max_part: maxPart }] = await q("SELECT COALESCE(MAX(split_part), 1) AS max_part FROM shipments WHERE id=$1 OR split_from=$1", [rootId]);
      part = Number(maxPart) + 1;
      await q("UPDATE shipments SET split_part=1 WHERE id=$1 AND split_part IS NULL", [rootId]);
      await copyRow(q, "shipments", row, { id: partId, created_at: now, status: "Active", split_from: rootId, split_part: part }, NOT_COPIED);
      for (const p of await q("SELECT * FROM shipment_parties WHERE shipment_id=$1", [row.id]))
        await copyRow(q, "shipment_parties", p, { id: `SPT-${uid()}`, shipment_id: partId, created_at: now });
      for (const o of await q("SELECT * FROM shipment_side_offices WHERE shipment_id=$1", [row.id]))
        await copyRow(q, "shipment_side_offices", o, { id: `SSO-${uid()}`, shipment_id: partId, added_at: now, added_by: actor });
      // The route. Another sailing (or none yet) leaves the part's own times to be worked out again: its sea legs lose the
      // vessel and dates (the next sailing's replace them below), the pick-up and delivery legs their dates.
      for (const l of await q("SELECT * FROM shipment_legs WHERE shipment_id=$1 ORDER BY leg_order, created_at", [row.id])) {
        const keepTimes = sailing === "same";
        await copyRow(q, "shipment_legs", l, { id: `LEG-${uid()}`, shipment_id: partId, created_at: now,
          ...(keepTimes ? {} : { etd: null, eta: null, atd: null, ata: null, etd_source: "", eta_source: "", atd_source: "", ata_source: "" }),
          ...(keepTimes || !isSea(l) ? {} : { vessel: "", vessel_imo: "", voyage: "" }) });
      }
      if (sailing === "same" && sailings.same?.scheduleId) {
        const [sched] = await q("SELECT * FROM shipment_schedules WHERE id=$1", [sailings.same.scheduleId]);
        const schedId = `SCHED-${uid()}`;
        await copyRow(q, "shipment_schedules", sched, { id: schedId, shipment_id: partId, saved_at: now, saved_by: actor });
        for (const sl of await q("SELECT * FROM schedule_legs WHERE schedule_id=$1", [sched.id]))
          await copyRow(q, "schedule_legs", sl, { id: `SLEG-${uid()}`, schedule_id: schedId });
        for (const ref of await q("SELECT * FROM schedule_leg_refs WHERE schedule_id=$1", [sched.id]))
          await copyRow(q, "schedule_leg_refs", ref, { schedule_id: schedId });
      }
      // The services, as ordered for the new part: their vendor and shared stops; the stops a moving container has on its own
      // go with it. Times are per container and stay with the original's stops.
      const ph = ids.map((_, i) => `$${i + 2}`).join(",");
      for (const svc of await q("SELECT * FROM shipment_services WHERE shipment_id=$1", [row.id])) {
        const svcId = `SVC-${uid()}`;
        await copyRow(q, "shipment_services", svc, { id: svcId, shipment_id: partId, status: "Requested", confirmed_date: "", completed_date: "",
          created_at: now, created_by: actor });
        for (const st of await q("SELECT * FROM haulage_stops WHERE service_id=$1 AND container_id IS NULL", [svc.id]))
          await copyRow(q, "haulage_stops", st, { id: `HST-${uid()}`, service_id: svcId, created_at: now, updated_at: now });
        await q(`UPDATE haulage_stops SET service_id=$1 WHERE container_id IN (${ph}) AND service_id=$${ids.length + 2}`, [svcId, ...ids, svc.id]);
      }
      await q(`UPDATE containers SET shipment_id=$1 WHERE id IN (${ph})`, [partId, ...ids]);
    });

    // The next sailing: the carrier's legs replace the part's sea legs, and the sailing is saved as a pick on Contracts &
    // Schedules saves it (its row, legs, History, the carrier booking it opens).
    let sailingNote = null;
    if (sailing === "next") {
      const next = sailings.next;
      await ctx.bookingEscalations.replaceSeaLegs({ id: partId, pol: row.pol, pod: row.pod }, { carrierCode: row.carrier_code, sailing: next });
      await ctx.syncShipmentFromLegs(partId, actor);
      const saved = await ctx.saveSailingFor(partId, { ...next, carrier: next.carrier && next.carrier !== "—" ? next.carrier : row.carrier_code }, actor);
      if (saved.refusal) sailingNote = saved.refusal.error;
    } else {
      await ctx.syncShipmentFromLegs(partId, actor);
      if (sailing === "same") await ctx.ensureBookingCreated(partId);
    }

    const numbers = moving.map(c => c.container_number || c.id);
    const sailingText = sailing === "same" ? `${sailings.same.vesselName} ${sailings.same.voyageNumber}`.trim()
      : sailing === "next" ? `${sailings.next.vesselName} ${sailings.next.voyageNumber}`.trim() : "";
    await logEvent(partId, "SHIPMENT_CREATED", null, null, null, JSON.stringify({ pol: row.pol, pod: row.pod, carrier: row.carrier_code,
      status: "Active", contractType: row.contract_type, source: "split", splitFrom: row.id, rootId, part, containers: numbers,
      sailing, ...(sailingText ? { vessel: sailingText } : {}) }), actor);
    await logEvent(row.id, "SHIPMENT_SPLIT", null, null, partId, JSON.stringify({ partId, part, containers: numbers, sailing,
      ...(sailingText ? { vessel: sailingText } : {}) }), actor);

    // As a shipment created any other way: its carrier offices, the contract's lines, the steering verdict, the space, screening.
    await ctx.carrierOffices.determine(partId, { actor }).catch(e => console.error(`Split ${partId} carrier offices:`, e.message));
    if (row.contract_type === "Central" && row.contract_id) {
      await ctx.importContractRates(partId);
      // The original's contract lines for the containers it keeps: its charges whose amount changed, nothing entered by hand.
      const rec = await ctx.computeCostLineReconciliation(row.id, "import").catch(() => null);
      const take = (rec?.rows || []).filter(r => r.status === "changed").map(r => r.chargeCode);
      if (take.length) await ctx.applyReconciliation(row.id, "import", "selected", { take })
        .catch(e => console.error(`Split ${row.id} contract lines:`, e.message));
    }
    try { await ctx.whereToBook?.recordVerdict(partId, { actor }); } catch (e) { console.error(`Steering verdict ${partId}:`, e.message); }
    await ctx.recomputeSpacePool(row.id).catch(() => {});
    await ctx.recomputeSpacePool(partId).catch(() => {});
    if (ctx.sanctionsMap?.size > 0) await ctx.screenShipmentById(partId).catch(() => {});
    await ctx.refreshBookingDrift?.(row.id);

    const [partRow] = await query(`SELECT s.*, p1.name AS pol_name, p2.name AS pod_name,
        emo.code AS emo_office_code, emo.name AS emo_office_name, imo.code AS imo_office_code, imo.name AS imo_office_name,
        ctrl.code AS controlling_office_code, ctrl.name AS controlling_office_name, ${ctx.SHIPMENT_ENRICHMENT_SELECT}
      FROM shipments s
      LEFT JOIN port_locations p1 ON p1.unlocode = s.pol LEFT JOIN port_locations p2 ON p2.unlocode = s.pod
      LEFT JOIN offices emo ON emo.id = s.emo_office_id LEFT JOIN offices imo ON imo.id = s.imo_office_id
      LEFT JOIN offices ctrl ON ctrl.id = s.controlling_office_id
      ${ctx.SHIPMENT_ENRICHMENT_JOINS}
      WHERE s.id = $1`, [partId]);
    return { result: { partId, part, rootId, sailing, moved: numbers, movedIds: ids, sailingNote, shipment: ctx.mapShipment(partRow), order: await partsOf(row.id) } };
  }

  // ─── Putting a part back (question 6 A) ────────────────────────────────────────────────────────────────────────────────
  // Any time while the part's containers have no event, no VGM sent, no Shipping Instructions or House B/L out. The containers
  // go back to the order's first shipment at once (an update or an amendment carries them), and that shipment's booking is
  // sent to the carrier when the carrier holds it: the carrier is told first. Once it confirms, the part's booking is
  // cancelled (a request not yet confirmed is withdrawn at once; a confirmed booking waits for the carrier); then the part is
  // Cancelled, "Put back into …". The carrier declining = the containers go back to the part and both bookings stand.
  // onCarrierState (called last in routes/edi.js applyCarrierState) moves it on.
  const withCarrier = b => !!b && !!b.carrier_booking_request_reference && ["Pending", "Confirmed"].includes(b.status)
    && b.last_response_status !== "send_failed";
  const moveContainers = async (ids, from, to) => {
    if (!ids.length) return;
    await query(`UPDATE containers SET shipment_id=$1 WHERE shipment_id=$2 AND id IN (${ids.map((_, i) => `$${i + 3}`).join(",")})`, [to, from, ...ids]);
  };
  const putBackRow = async id => (await query("SELECT * FROM shipment_put_backs WHERE id=$1", [id]))[0];
  const setPutBack = (id, status, note = null, closed = false) => {
    const now = new Date().toISOString();
    return query(`UPDATE shipment_put_backs SET status=$1, note=COALESCE($2, note), updated_at=$3, closed_at=CASE WHEN $4 THEN $3 ELSE closed_at END WHERE id=$5`,
      [status, note, now, closed, id]);
  };
  const numbersOf = async ids => ids.length ? (await query(`SELECT id, container_number FROM containers WHERE id IN (${ids.map((_, i) => `$${i + 1}`).join(",")})`, ids))
    .map(c => c.container_number || c.id) : [];
  const afterMove = async (intoId, partId) => {
    await ctx.recomputeSpacePool(intoId).catch(() => {});
    await ctx.recomputeSpacePool(partId).catch(() => {});
    await ctx.refreshBookingDrift?.(intoId);
  };

  // What the put-back dialog shows (GET /api/shipments/:id/put-back).
  async function putBackOptions(partId) {
    const [part] = await query("SELECT * FROM shipments WHERE id=$1", [partId]);
    if (!part) return fail(404, "Shipment not found");
    if (!part.split_from) return fail(400, `${part.id} isn't a part of a split order: there's nothing to put it back into`);
    const [into] = await query("SELECT * FROM shipments WHERE id=$1", [part.split_from]);
    if (!into) return fail(404, `${part.split_from} no longer exists`);
    const locks = await locksOf(part);
    const [ib] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [into.id]);
    const [pb] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [part.id]);
    const open = await openPutBackOf(part.id);
    return { options: {
      partId: part.id, intoId: into.id, partStatus: part.status, intoStatus: into.status, carrierCode: into.carrier_code || "",
      intoVessel: [into.vessel, into.voyage].filter(Boolean).join(" "),
      intoContainers: Number((await query("SELECT COUNT(*) AS n FROM containers WHERE shipment_id=$1", [into.id]))[0].n) || 0,
      containers: locks.containers.map(({ row: c, lockedReason }) => ({ id: c.id, number: c.container_number || "", code: codeOf(c), lockedReason })),
      intoBooking: { state: withCarrier(ib) ? ib.status.toLowerCase() : "none", reference: ib?.booking_ref || "" },
      partBooking: { state: withCarrier(pb) ? pb.status.toLowerCase() : "none", reference: pb?.booking_ref || "" },
      open: open ? mapPutBack(open) : null,
    } };
  }

  // Start (POST /api/shipments/:id/put-back).
  async function putBack(partId, user) {
    const actor = user?.name || user?.email || "";
    const o = await putBackOptions(partId);
    if (o.fail) return o;
    const x = o.options;
    if (x.open) return fail(409, `${x.partId} is already being put back into ${x.intoId}`, { code: "PUT_BACK_OPEN" });
    for (const [s, id] of [[x.partStatus, x.partId], [x.intoStatus, x.intoId]])
      if (["Completed", "Cancelled"].includes(s)) return fail(409, `${id} is ${s}: nothing can be put back`, { code: "SHIPMENT_LOCKED" });
    if (!x.containers.length) return fail(409, `${x.partId} has no containers to put back`);
    const locked = x.containers.filter(c => c.lockedReason);
    if (locked.length) return fail(409, `${x.partId}'s containers can't go back now: ${locked.map(c => `${c.number || c.id}: ${c.lockedReason}`).join("; ")}`, { code: "PUT_BACK_LOCKED" });
    if (await openPutBackOf(x.intoId)) return fail(409, `Another part is being put back into ${x.intoId}: wait until that is done`, { code: "PUT_BACK_OPEN" });
    const [ib] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [x.intoId]);
    if (ib?.last_response_status === "cancellation_requested") return fail(409, `${x.intoId}'s booking is being cancelled at ${x.carrierCode}: nothing can go back into it`);
    const ids = x.containers.map(c => c.id), numbers = x.containers.map(c => c.number || c.id);
    await moveContainers(ids, x.partId, x.intoId);
    let tell = withCarrier(ib);
    if (tell) {
      // The carrier is told first: the first shipment's booking as it is now, with the containers back.
      const [into] = await query("SELECT * FROM shipments WHERE id=$1", [x.intoId]);
      const sent = await ctx.sendBookingUpdate(into, ib, { user, body: {} });
      // The carrier already holds them (the split's update or amendment was never sent): nothing to tell it.
      if (sent.status === 409 && sent.body?.code === "NOTHING_CHANGED") tell = false;
      else if (sent.status >= 300) {
        await moveContainers(ids, x.intoId, x.partId); // not sent: nothing moves
        await afterMove(x.intoId, x.partId);
        return { fail: { status: sent.status, body: { ...sent.body,
          error: `${x.intoId}'s ${ib.status === "Confirmed" ? "amendment" : "update"} wasn't sent to ${x.carrierCode}, so nothing moved: ${sent.body?.error || "the carrier didn't take it"}` } } };
      }
      // A new amendment is in flight: an earlier one's final answer is not this one's (onCarrierState waits for a fresh answer).
      if (tell) try {
        const [fresh] = await query("SELECT carrier_state FROM carrier_bookings WHERE id=$1", [ib.id]);
        const st = fresh?.carrier_state ? JSON.parse(fresh.carrier_state) : {};
        if (["AMENDMENT_CONFIRMED", "AMENDMENT_DECLINED"].includes(st.amendedBookingStatus))
          await query("UPDATE carrier_bookings SET carrier_state=$1 WHERE id=$2", [JSON.stringify({ ...st, amendedBookingStatus: "" }), ib.id]);
      } catch { /* an unreadable state stays as it is */ }
    }
    const id = `PB-${uid()}`, now = new Date().toISOString();
    await query(`INSERT INTO shipment_put_backs (id, part_id, into_id, container_ids, status, into_booking_status, created_by, created_at, updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)`, [id, x.partId, x.intoId, JSON.stringify(ids), tell ? "amending" : "cancelling", tell ? ib.status : "", actor, now]);
    await logEvent(x.partId, "PUT_BACK_STARTED", null, null, x.intoId, JSON.stringify({ putBackId: id, into: x.intoId, containers: numbers,
      ...(tell ? { waitingFor: x.carrierCode } : {}) }), actor);
    await logEvent(x.intoId, "PUT_BACK_STARTED", null, null, x.partId, JSON.stringify({ putBackId: id, from: x.partId, containers: numbers,
      ...(tell ? { sent: ib.status === "Confirmed" ? "amendment" : "update" } : {}) }), actor);
    await afterMove(x.intoId, x.partId);
    if (!tell) await cancelPartStep(id, actor);
    return { result: { putBack: mapPutBack(await putBackRow(id)) } };
  }

  // The part's booking goes: withdrawn at once when not confirmed, asked to cancel when confirmed (the carrier answers).
  async function cancelPartStep(pbId, actor) {
    const pb = await putBackRow(pbId);
    const [part] = await query("SELECT * FROM shipments WHERE id=$1", [pb.part_id]);
    const [b] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [pb.part_id]);
    if (b && !["Cancelled"].includes(b.status)) {
      const confirmed = withCarrier(b) && b.status === "Confirmed";
      if (confirmed) await setPutBack(pbId, "cancelling");
      try {
        const mapped = await ctx.cancelCarrierBooking(part, `Put back into ${pb.into_id}`, actor || "CargoDesk");
        if (mapped.status !== "Cancelled") return setPutBack(pbId, "cancelling"); // the carrier answers (onCarrierState)
      } catch (e) {
        await setPutBack(pbId, "stuck", `${part.id}'s booking couldn't be cancelled at the carrier: ${e.message}. Cancel it on its Carrier Booking.`, true);
        await logEvent(part.id, "PUT_BACK_STUCK", null, null, pb.into_id, JSON.stringify({ putBackId: pbId, why: e.message }), actor || "CargoDesk");
        return null;
      }
    }
    return finishPutBack(pbId, actor);
  }

  // Done: the part is Cancelled ("Put back into …"); the first shipment's contract lines are worked out again for its containers.
  async function finishPutBack(pbId, actor) {
    const pb = await putBackRow(pbId);
    const [part] = await query("SELECT status FROM shipments WHERE id=$1", [pb.part_id]);
    const containers = await numbersOf(JSON.parse(pb.container_ids || "[]"));
    await query("UPDATE shipments SET status='Cancelled' WHERE id=$1", [pb.part_id]);
    await logEvent(pb.part_id, "STATUS_CHANGED", "status", part?.status || "Active", "Cancelled", JSON.stringify({ reason: `Put back into ${pb.into_id}` }), actor || "CargoDesk");
    await logEvent(pb.part_id, "PUT_BACK_DONE", null, null, pb.into_id, JSON.stringify({ putBackId: pbId, into: pb.into_id, containers }), actor || "CargoDesk");
    await logEvent(pb.into_id, "PUT_BACK_DONE", null, null, pb.part_id, JSON.stringify({ putBackId: pbId, from: pb.part_id, containers }), actor || "CargoDesk");
    await setPutBack(pbId, "done", null, true);
    const [into] = await query("SELECT contract_type, contract_id FROM shipments WHERE id=$1", [pb.into_id]);
    if (into?.contract_type === "Central" && into.contract_id) {
      const rec = await ctx.computeCostLineReconciliation(pb.into_id, "import").catch(() => null);
      const take = (rec?.rows || []).filter(r => r.status === "changed").map(r => r.chargeCode);
      if (take.length) await ctx.applyReconciliation(pb.into_id, "import", "selected", { take }).catch(e => console.error(`Put back ${pb.into_id} contract lines:`, e.message));
    }
    await afterMove(pb.into_id, pb.part_id);
    return putBackRow(pbId);
  }

  // Declined: the containers go back to the part; both bookings stand.
  async function declinePutBack(pbId, why) {
    const pb = await putBackRow(pbId);
    const ids = JSON.parse(pb.container_ids || "[]");
    await moveContainers(ids, pb.into_id, pb.part_id);
    await setPutBack(pbId, "declined", why, true);
    const containers = await numbersOf(ids);
    await logEvent(pb.part_id, "PUT_BACK_DECLINED", null, null, pb.into_id, JSON.stringify({ putBackId: pbId, why, containers }), "CargoDesk");
    await logEvent(pb.into_id, "PUT_BACK_DECLINED", null, null, pb.part_id, JSON.stringify({ putBackId: pbId, why, containers }), "CargoDesk");
    await afterMove(pb.into_id, pb.part_id);
  }

  // The carrier answered on a shipment (routes/edi.js applyCarrierState, last): an open put-back waiting for it moves on.
  async function onCarrierState(shipmentId, b) {
    const [pb] = await query(`SELECT * FROM shipment_put_backs WHERE (status='amending' AND into_id=$1) OR (status='cancelling' AND part_id=$1)
      ORDER BY created_at DESC LIMIT 1`, [shipmentId]);
    if (!pb || !b) return;
    let st = {};
    try { st = b.carrier_state ? JSON.parse(b.carrier_state) : {}; } catch { st = {}; }
    const carrier = b.carrier_code || "The carrier";
    if (pb.status === "amending") {
      const amendment = pb.into_booking_status === "Confirmed";
      const declined = ["Rejected", "Cancelled"].includes(b.status) || (amendment && st.amendedBookingStatus === "AMENDMENT_DECLINED");
      const confirmed = amendment ? st.amendedBookingStatus === "AMENDMENT_CONFIRMED" : b.status === "Confirmed";
      if (declined) return declinePutBack(pb.id, `${carrier} ${amendment ? "declined the amendment" : `answered ${String(b.status).toLowerCase()}`}: both bookings stand`);
      if (confirmed) return cancelPartStep(pb.id, "CargoDesk");
      return null;
    }
    if (b.status === "Cancelled") return finishPutBack(pb.id, "CargoDesk");
    if (st.bookingCancellationStatus === "CANCELLATION_DECLINED") {
      await setPutBack(pb.id, "stuck", `${carrier} declined cancelling ${pb.part_id}'s booking: both bookings stand, and ${pb.into_id} already holds the containers. Ask ${carrier} again on ${pb.part_id}'s Carrier Booking.`, true);
      await logEvent(pb.part_id, "PUT_BACK_STUCK", null, null, pb.into_id, JSON.stringify({ putBackId: pb.id, why: "cancellation declined" }), "CargoDesk");
    }
    return null;
  }

  return { NOT_COPIED, copyRow, locksOf, bookingOf, sailingsOf, partsOf, options, split,
    openPutBackOf, putBackOptions, putBack, onCarrierState };
};
