"use strict";

const { mondayOf, isoWeekNumber, mondaysBetween, spaceDateOf } = require("../lib/iso-week");
const { countsSql, holdStatusSql, validateRule } = require("../lib/space-holds");
const spacePlan = require("../lib/space-plan");

module.exports = function allocationsRoutes(app, ctx) {
  const { query, transaction, ok, err, uid, requireRole, mapAllocation, logEntityEvent, linkedPortCodes, findMatchingContractLegs,
          getSettings, callContractService, TEU_EXPR, FAK_COMMODITY, parseCommodityList } = ctx;
  const isRemoteContractSource = async () => ((await getSettings()).contract_source || "local") === "remote";

  // findMatchingContractLegs (server.js) expects raw contract_legs DB rows (snake_case) — the
  // Contract Management Service returns legs through its own mapLeg (camelCase, same field names
  // as lib/mappers.js's copy). Converts one back to the other so this route's matching logic
  // doesn't need two implementations.
  const legToRow = l => ({
    pol: l.pol, pod: l.pod, leg_order: l.legOrder, routing_id: l.routingId || "",
    pol_linked_allowed: !!l.polLinkedAllowed, pod_linked_allowed: !!l.podLinkedAllowed,
    pol_carrier_haulage: !!l.polCarrierHaulage, pod_carrier_haulage: !!l.podCarrierHaulage,
    pol_haulage_locations: l.polHaulageLocations || "", pod_haulage_locations: l.podHaulageLocations || "",
    pol_loc_type: l.polLocType || "Terminal", pod_loc_type: l.podLocType || "Terminal",
    vessel_service: l.vesselService || "", leg_type: l.legType || "", movement_by: l.movementBy || "",
  });

  // The contract fields /match hands the picker. A flat ocean-freight rate (no container type) is
  // the price for every type unless a type-specific rate overrides it.
  const OCEAN_FREIGHT_CODES = new Set(["OF", "OCF"]);
  const contractInfo = (c, rates) => {
    const oceanRates = {};
    for (const r of rates) {
      if (!OCEAN_FREIGHT_CODES.has(String(r.serviceCode || "").toUpperCase())) continue;
      for (const t of r.containerType ? [r.containerType] : ["20DC", "40DC", "40HC"])
        if (r.containerType || !oceanRates[t]) oceanRates[t] = { amount: Number(r.amount) || 0, currency: r.currency || "USD" };
    }
    return {
      contractNumber: c.contractNumber || "", contractRef: c.contractRef || "",
      namedAccountId: c.namedAccountId || "", namedAccount: c.namedAccount || "",
      containerTypes: Array.isArray(c.containerTypes) ? c.containerTypes : [],
      commodityTypes: c.commodityTypes || "", dgAllowed: !!c.dgAllowed, oceanRates,
    };
  };

  // A contract with its routing lines, as space configurations need it: each line's legs (DB-row
  // shape for findMatchingContractLegs), its loops (the service codes on its legs), its POL/POD
  // and a short label. null = no such contract; { unreachable: true } = the remote Contract
  // Management Service couldn't be asked (callers decide whether that blocks or passes through).
  async function loadContract(contractId) {
    if (!contractId) return null;
    let c, legs, rates, routings, types;
    if (await isRemoteContractSource()) {
      try { c = await callContractService("GET", `/internal/contracts/${contractId}`); }
      catch (e) { return e.status === 404 ? null : { unreachable: true }; }
      legs = (c.legs || []).map(legToRow); rates = c.rates || []; routings = c.routings || []; types = c.containerTypes || [];
    } else {
      const [row] = await query("SELECT * FROM contracts WHERE id=$1", [contractId]);
      if (!row) return null;
      c = { id: row.id, carrierCode: row.carrier_code, contractNumber: row.contract_number, contractRef: row.contract_ref,
            namedAccountId: row.named_account_id, namedAccount: row.named_account, commodityTypes: row.commodity_types,
            dgAllowed: row.dg_allowed, validFrom: row.valid_from, validTo: row.valid_to, status: row.status };
      types = (await query("SELECT container_type FROM contract_container_types WHERE contract_id=$1", [contractId])).map(r => r.container_type);
      rates = (await query(`SELECT service_code, description, amount, currency, unit, container_type, valid_from, valid_to, routing_id, applies_to
        FROM contract_rates WHERE contract_id=$1 ORDER BY sort_order`, [contractId]))
        .map(r => ({ serviceCode: r.service_code, description: r.description || "", amount: r.amount, currency: r.currency, unit: r.unit || "per_container",
          containerType: r.container_type || "", validFrom: r.valid_from || "", validTo: r.valid_to || "", routingId: r.routing_id || "", appliesTo: r.applies_to || "" }));
      legs = await query("SELECT * FROM contract_legs WHERE contract_id=$1 ORDER BY leg_order", [contractId]);
      routings = (await query("SELECT id, name FROM contract_routings WHERE contract_id=$1 ORDER BY sort_order", [contractId]));
    }
    const lines = routings.map(r => {
      const own = legs.filter(l => (l.routing_id || "") === r.id).sort((a, b) => (a.leg_order ?? 0) - (b.leg_order ?? 0));
      // The line's sea ports: its Pick-up / Delivery legs start or end at a place, not a port (typed legs, 2026-11-07).
      const sea = own.filter(l => l.leg_type !== "Pick-up" && l.leg_type !== "Delivery");
      const ports = sea.length ? [sea[0].pol, ...sea.map(l => l.pod)].map(p => String(p || "").toUpperCase()) : [];
      return {
        id: r.id, name: r.name || "", legs: own,
        loops: new Set(own.map(l => String(l.vessel_service || "").trim().toUpperCase()).filter(Boolean)),
        pol: ports[0] || "", pod: ports[ports.length - 1] || "",
        label: [...new Set(ports)].join(" → ") || r.name || r.id,
      };
    });
    const codes = parseCommodityList(c.commodityTypes);
    return {
      id: c.id || contractId, carrierCode: c.carrierCode || "", contractNumber: c.contractNumber || "",
      namedAccountId: c.namedAccountId || "", namedAccount: c.namedAccount || "",
      validFrom: c.validFrom || "", validTo: c.validTo || "", status: c.status || "",
      commodityCodes: codes.length ? codes : [FAK_COMMODITY],
      lines, legs,
      // Every rate row (camelCase, appliesTo included): the price for a shipment's containers (lib/contract-price.js, §8.72).
      rates: rates.map(r => ({ serviceCode: r.serviceCode || "", description: r.description || "", amount: r.amount, currency: r.currency || "USD",
        unit: r.unit || "per_container", containerType: r.containerType || "", validFrom: r.validFrom || "", validTo: r.validTo || "",
        routingId: r.routingId || "", appliesTo: r.appliesTo || "" })),
      info: contractInfo({ ...c, containerTypes: types }, rates),
    };
  }

  ctx.loadContract = loadContract;

  async function routingIdsByAllocation(ids) {
    const map = new Map();
    if (!ids.length) return map;
    const rows = await query(`SELECT allocation_id, routing_id FROM allocation_routings WHERE allocation_id IN (${ids.map((_, i) => `$${i + 1}`).join(",")})`, ids);
    for (const r of rows) { if (!map.has(r.allocation_id)) map.set(r.allocation_id, []); map.get(r.allocation_id).push(r.routing_id); }
    return map;
  }

  // The planner's weeks and the routings added to each configuration (TKT-PH7H6Y), batched: { plannedWeeks: { monday: teu },
  // ownRoutings: [{ id, pol, pod, label }] } per id.
  async function plansByAllocation(ids) {
    const map = new Map(ids.map(id => [id, { plannedWeeks: {}, ownRoutings: [] }]));
    if (!ids.length) return map;
    const ph = ids.map((_, i) => `$${i + 1}`).join(",");
    for (const w of await query(`SELECT allocation_id, week, teu FROM allocation_weeks WHERE allocation_id IN (${ph}) ORDER BY week`, ids))
      map.get(w.allocation_id).plannedWeeks[w.week] = Number(w.teu) || 0;
    for (const r of await query(`SELECT id, allocation_id, pol, pod FROM allocation_own_routings WHERE allocation_id IN (${ph}) ORDER BY created_at, id`, ids))
      map.get(r.allocation_id).ownRoutings.push({ id: r.id, pol: r.pol, pod: r.pod, label: `${r.pol} → ${r.pod}` });
    return map;
  }

  // Each contract's named account ({ id, name }), for the "not the contract's named account" note (answer 4).
  async function namedAccountsOf(contractIds) {
    const ids = [...new Set(contractIds.filter(Boolean))], map = new Map();
    if (!ids.length) return map;
    if (await isRemoteContractSource()) {
      for (const id of ids) { const c = await loadContract(id); if (c && !c.unreachable) map.set(id, { id: c.namedAccountId, name: c.namedAccount }); }
    } else {
      for (const r of await query(`SELECT id, named_account_id, named_account FROM contracts WHERE id IN (${ids.map((_, i) => `$${i + 1}`).join(",")})`, ids))
        map.set(r.id, { id: r.named_account_id || "", name: r.named_account || "" });
    }
    return map;
  }
  // A customer other than the contract's named account is allowed, with a note (answer 4). A contract that keeps the name only
  // is compared by name; no customer (any customer) is never "not the named account".
  const notNamedAccount = (customerId, customerName, acc) => {
    if (!acc || (!customerId && !customerName)) return false;
    if (acc.id) return customerId !== acc.id;
    return !!acc.name && String(customerName || "").trim().toLowerCase() !== acc.name.trim().toLowerCase();
  };

  // Configurations as the API shows them: the row, its planned weeks and own routings, its figures (for `onDate`'s week when
  // allocated by ISO week), its weeks, its ticked lines and the named-account note.
  async function rowsFor(rawRows, { onDate = "", buckets = null } = {}) {
    const ids = rawRows.map(r => r.id);
    const routingIds = await routingIdsByAllocation(ids);
    const plans = await plansByAllocation(ids);
    const accounts = await namedAccountsOf(rawRows.map(r => r.contract_id));
    const b = buckets || await loadTeuBuckets();
    return rawRows.map(r => {
      const base = { ...mapAllocation(r), ...plans.get(r.id) }, entry = b.get(r.id);
      return { ...withBuckets(base, entry, onDate), ...weeksOf(base, entry), routingIds: routingIds.get(r.id) || [],
        notNamedAccount: notNamedAccount(base.customerId, base.customerName, accounts.get(base.contractId)) };
    });
  }

  // A configuration's space for a date (a shipment's ETD, else its cargo-ready date): the planned TEU of that date's ISO week
  // (kept inside the period) when allocated by ISO week, else the Confirmed TEU. Raw `allocations` row. The space badge
  // (server.js) and the overage message (routes/shipments.js) read it.
  async function spaceForDate(allocRow, date) {
    if (!allocRow) return { week: "", space: 0 };
    if ((allocRow.space_basis || "period") !== "week") return { week: "", space: Number(allocRow.allocated_teu) || 0 };
    const week = weekFor({ effectiveDate: allocRow.effective_date, endDate: allocRow.end_date }, date);
    const [w] = await query("SELECT teu FROM allocation_weeks WHERE allocation_id=$1 AND week=$2", [allocRow.id, week]);
    return { week, space: Number(w?.teu) || 0 };
  }
  ctx.spaceForDate = spaceForDate;
  // One configuration as the API shows it, for a date's week (spaceTEU, confirmedTEU, pendingTEU, overbookTEU…): the overbooking
  // check of a booking from Where to book (lib/steering-booking.js) and the space check at Send. null = no such configuration.
  // exceptShipmentId: everyone else's figures, the shipment left out (release audit A1, 2026-12-16). The checks used to take the
  // shipment's whole TEU off the figures, which only hold it while its booking counts (not Rejected, not an ended hold, all of
  // it unless the carrier confirmed part) and in its own week: a rejected booking sent again looked as if it had room.
  ctx.allocationFigures = async (allocationId, date = "", { exceptShipmentId = "" } = {}) => {
    const [row] = await query("SELECT * FROM allocations WHERE id=$1", [allocationId]);
    return row ? (await rowsFor([row], { onDate: date, buckets: await loadTeuBuckets({ allocationId, exceptShipmentId }) }))[0] : null;
  };

  // Every configuration active over a date range, counted by the Dashboard's Contract Consumption rule (src/utils/
  // contractConsumption.js buildContractRows, TKT-8RC5E2): space held per period counts whole (its Confirmed TEU and every
  // booking on it, whatever its ETD); weekly space counts the range's weeks inside its period and the bookings sailing in them.
  // `trendMondays` (earlier weeks, a trend) widens the configurations read and adds each one's figures for those weeks:
  // weeks[monday] = { space, confirmedTEU, pendingTEU } (period space spread evenly over its weeks). inRange = active in from–to.
  // Dashboard → Steering's views read it (lib/steering-dashboard.js, phase 3 of TKT-DSWSBQ).
  ctx.spaceConfigsIn = async (from, to, { trendMondays = [] } = {}) => {
    const lo = [from, ...trendMondays].filter(Boolean).sort()[0] || from;
    const raw = await query("SELECT * FROM allocations WHERE COALESCE(effective_date, '') <= $1 AND COALESCE(end_date, '') >= $2 ORDER BY effective_date, id", [to, lo]);
    if (!raw.length) return [];
    const plans = await plansByAllocation(raw.map(r => r.id));
    const buckets = await loadTeuBuckets();
    return raw.map(r => {
      const base = { ...mapAllocation(r), ...plans.get(r.id) }, entry = buckets.get(r.id);
      const inRange = base.effectiveDate <= to && base.endDate >= from;
      const weekly = base.spaceBasis === "week";
      const lo2 = from > base.effectiveDate ? from : base.effectiveDate, hi2 = to < base.endDate ? to : base.endDate;
      const rangeWeeks = weekly && inRange && lo2 <= hi2 ? mondaysBetween(lo2, hi2) : [];
      let confirmedTEU = 0, pendingTEU = 0;
      if (inRange && !weekly) ({ confirmedTEU, pendingTEU } = entry?.total || emptyBuckets);
      for (const m of rangeWeeks) { const b = entry?.weeks.get(m); if (b) { confirmedTEU += b.confirmedTEU; pendingTEU += b.pendingTEU; } }
      const periodWeeks = base.effectiveDate && base.endDate && base.effectiveDate <= base.endDate ? mondaysBetween(base.effectiveDate, base.endDate) : [];
      const shares = weekly ? null : spacePlan.evenShares(spacePlan.periodSpaceOf(base), periodWeeks.length);
      const weeks = {};
      for (const m of trendMondays) {
        const i = periodWeeks.indexOf(m), b = entry?.weeks.get(m) || emptyBuckets;
        weeks[m] = { space: i < 0 ? 0 : weekly ? spacePlan.spaceOf(base, m) : shares[i], confirmedTEU: b.confirmedTEU, pendingTEU: b.pendingTEU };
      }
      return { ...base, inRange, rangeWeeks, space: inRange ? spacePlan.spaceOverRange(base, from, to) : 0, overbookTEU: spacePlan.overbookRoomOf(base),
        confirmedTEU, pendingTEU, weeks };
    });
  };

  // Space configurations are full-CRUD for trade_manager alongside admin/operator —
  // previously these write routes had no role gate at all.
  const write = requireRole(["admin", "operator", "trade_manager"]);

  // Space consumption is split three ways, driven entirely by carrier_bookings.status — the
  // OPERATOR's own action, not the carrier's raw EDI reply (last_response_status). Only a
  // Confirmed booking (the operator's explicit Confirm click) actively deducts from available
  // space; Pending (Created/Pending/no booking row yet) and Rejected are informational buckets,
  // shown but never subtracted. Cancelled is excluded outright — no live demand left. Same
  // authoritative, allocationId-scoped definition everywhere it's shown (this list, /match
  // below, SpaceConfigurationsPage's consumption bar/Linked Shipments modal, ShipmentSchedulesPage's
  // Space Configuration panel, ShipmentFormPage's Contract Picker card). One batched query
  // rather than one subquery per allocation.
  // Each configuration's buckets come as a whole-period total plus one set per ISO week (the
  // week of the shipment's ETD, else its cargo-ready date): weekly space reads its week's.
  // Optional filters (release audit A1): one configuration (allocationId), everyone but one shipment (exceptShipmentId), or one
  // shipment alone (onlyShipmentId: how much of it a configuration's figures hold).
  async function loadTeuBuckets({ allocationId = "", exceptShipmentId = "", onlyShipmentId = "" } = {}) {
    const params = [], filters = [];
    const onlyWhere = (sql, v) => { params.push(v); filters.push(`AND ${sql.replace("?", `$${params.length}`)}`); };
    if (allocationId) onlyWhere("s.allocation_id = ?", allocationId);
    if (exceptShipmentId) onlyWhere("s.id <> ?", exceptShipmentId);
    if (onlyShipmentId) onlyWhere("s.id = ?", onlyShipmentId);
    // Per shipment: a Confirmed booking the carrier confirmed only in part counts what it confirmed (carrier_bookings.confirmed_teu,
    // the gap review's L4, the user's option A, 2026-11-25); the containers it left out count nowhere until they're booked.
    const rows = await query(`
      SELECT s.allocation_id AS allocation_id, ${holdStatusSql("cb")} AS booking_status, s.etd AS etd, s.cargo_ready_date AS cargo_ready_date,
             CASE WHEN cb.status = 'Confirmed' AND cb.confirmed_teu IS NOT NULL
                  THEN LEAST(COALESCE(SUM(${TEU_EXPR("c")}), 0), cb.confirmed_teu) ELSE COALESCE(SUM(${TEU_EXPR("c")}), 0) END AS teu
      FROM containers c
      JOIN shipments s ON s.id = c.shipment_id
      LEFT JOIN carrier_bookings cb ON cb.shipment_id = s.id
      WHERE s.allocation_id IS NOT NULL AND s.allocation_id != ''
        AND COALESCE(s.status, '') <> 'Cancelled' -- no demand left, booked or not (a never-booked one used to stay "pending")
        AND ${countsSql("s", "cb")} -- a hold that ended unsent went back to the pool (lib/space-holds.js, TKT-K1RODK)
        ${filters.join(" ")}
      GROUP BY s.id, s.allocation_id, cb.status, cb.last_response_status, cb.confirmed_teu, s.etd, s.cargo_ready_date
    `, params);
    const map = new Map();
    const add = (bucket, status, teu) => {
      if (status === "Confirmed") bucket.confirmedTEU += teu;
      else if (status === "Rejected") bucket.rejectedTEU += teu;
      else if (status === "Cancelled") { /* excluded — no live demand left */ }
      else {
        bucket.pendingTEU += teu; // Created, Pending, or no carrier_bookings row yet
        // Pending split in two (2026-11-06, Contracts & Schedules' space panel): sent and waiting on the
        // carrier's answer (Pending), or not sent yet (Created, or no booking row). The two add up to pendingTEU.
        if (status === "Pending") bucket.awaitingCarrierTEU += teu; else bucket.notBookedTEU += teu;
      }
    };
    for (const r of rows) {
      const teu = Number(r.teu);
      const entry = map.get(r.allocation_id) || { total: { ...emptyBuckets }, weeks: new Map() };
      add(entry.total, r.booking_status, teu);
      const week = mondayOf(spaceDateOf(r.etd, r.cargo_ready_date));
      if (week) {
        if (!entry.weeks.has(week)) entry.weeks.set(week, { ...emptyBuckets });
        add(entry.weeks.get(week), r.booking_status, teu);
      }
      map.set(r.allocation_id, entry);
    }
    return map;
  }
  const emptyBuckets = { confirmedTEU: 0, pendingTEU: 0, rejectedTEU: 0, awaitingCarrierTEU: 0, notBookedTEU: 0 };
  const todayIso = () => new Date().toISOString().slice(0, 10);
  // The week whose space a weekly configuration shows for a date: the date's own week, kept inside
  // the configuration's period (today on the list, before or after it, shows its first or last week).
  const weekFor = (base, onDate) => {
    const d = onDate || todayIso();
    return mondayOf(d < base.effectiveDate ? base.effectiveDate : d > base.endDate ? base.endDate : d);
  };
  // A configuration's figures. Space held per period: its whole pool. Weekly space: the week of
  // `onDate` (the shipment's ETD on /match, today on the list), with `week` and `weekNumber` saying
  // which. `allocatedTEU` stays the typed Confirmed TEU; `spaceTEU` is the space for the week shown
  // (the planner's TEU, lib/space-plan.js) or for the period, and every reader of a configuration's
  // space uses it (TKT-PH7H6Y). `overbookTEU` is the room an overbooking adds above it (Period only;
  // by ISO week it is planned into the weeks).
  const withBuckets = (base, entry, onDate = "") => {
    const week = base.spaceBasis === "week" ? weekFor(base, onDate) : "";
    const b = (week ? entry?.weeks.get(week) : entry?.total) || emptyBuckets;
    const space = spacePlan.spaceOf(base, week);
    return { ...base, spaceTEU: space, overbookTEU: spacePlan.overbookRoomOf(base), periodSpaceTEU: spacePlan.periodSpaceOf(base),
      confirmedTEU: b.confirmedTEU, pendingTEU: b.pendingTEU, rejectedTEU: b.rejectedTEU,
      awaitingCarrierTEU: b.awaitingCarrierTEU, notBookedTEU: b.notBookedTEU,
      remainingTEU: Math.max(0, space - b.confirmedTEU),
      ...(week && { week, weekNumber: isoWeekNumber(week) }) };
  };
  // Every week of a weekly configuration's period with its planned TEU and buckets, and the whole-period total —
  // for the Space Configurations page's week breakdown.
  const weeksOf = (base, entry) => base.spaceBasis !== "week" ? {} : {
    weeks: mondaysBetween(base.effectiveDate, base.endDate).map(w => ({ week: w, weekNumber: isoWeekNumber(w), plannedTEU: spacePlan.spaceOf(base, w),
      ...(entry?.weeks.get(w) || emptyBuckets) })),
    periodTotals: { ...(entry?.total || emptyBuckets) },
  };

  app.get("/api/allocations", async (req, res) => {
    const rows = await query("SELECT * FROM allocations ORDER BY effective_date DESC");
    // Space holds (TKT-K1RODK): per configuration, shipments holding space not sent yet and the next hold to end.
    const holds = ctx.spaceHolds ? await ctx.spaceHolds.summaryByAllocation() : new Map();
    const onDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || "")) ? req.query.date : "";
    ok(res, (await rowsFor(rows, { onDate })).map(a => ({ ...a, holds: holds.get(a.id) || { held: 0, released: 0, flagged: 0, nextEnds: "" } })));
  });

  // ─── The rules a space configuration must meet (contract first, TKT-PH7H6Y, 2026-12-12; mockup
  // https://claude.ai/artifact/5HKaMydVHNEYuwn7ULqEJK, answers 1–11) ───────────────────────────────
  // It belongs to one contract record. Its scope is the contract's routing lines it ticks (they share
  // its TEU) and/or routings added to this configuration only (a POL/POD pair, the contract untouched,
  // answer 9); a contract with no routing lines and none added names its own POL and POD (answer 7).
  // Its service is one of the contract's loop codes, or '' = All when the contract has several (any
  // when it has none); one code on the contract fills it in. Its customer defaults to the contract's
  // named account on the form but may be another one (answer 4: a note, no refusal). Its commodity is
  // one of the contract's commodity codes (FAK 9999 covers all). Its period sits inside the contract's
  // validity. Allocated by ISO week, the planner's weeks may add up to at most the confirmed TEU plus
  // the overbooking (answer 11). Two configurations clash when they share scope (a ticked line, an
  // added pair, or an open contract's POL/POD), their services overlap (All overlaps every code), and
  // they have the same customer and commodity in overlapping periods. Older callers that send pol/pod
  // instead of routingIds get the one line covering that lane. Returns { value } or { error, status }.
  const UNLOCODE = /^[A-Z]{2}[A-Z0-9]{3}$/;
  const up = s => String(s || "").trim().toUpperCase();
  const portProblem = async (label, code) => {
    if (!UNLOCODE.test(code)) return `${label} ${code || "(empty)"} isn't a UN/LOCODE (two letters and three letters or digits, e.g. NLRTM)`;
    const [p] = await query("SELECT 1 FROM port_locations WHERE unlocode=$1", [code]);
    return p ? "" : `${label} ${code} isn't in Master Data → Port Locations`;
  };
  async function resolveConfig(body, excludeId = null) {
    const b = body || {};
    if (!b.contractId) return { error: "contractId required" };
    if (b.allocatedTEU == null || !(Number(b.allocatedTEU) > 0)) return { error: "allocatedTEU must be a positive number" };
    const eff = b.effectiveDate, end = b.endDate;
    if (!eff || !end) return { error: "effectiveDate and endDate are required" };
    if (end < eff) return { error: "end date must be on or after effective date" };
    const spaceBasis = b.spaceBasis == null || b.spaceBasis === "" ? "period" : String(b.spaceBasis);
    if (!["period", "week"].includes(spaceBasis)) return { error: "spaceBasis must be period or week" };
    const weekReading = b.weekReading == null || b.weekReading === "" ? "period" : String(b.weekReading);
    if (!spacePlan.WEEK_READINGS.includes(weekReading)) return { error: "weekReading must be period (the whole period, spread over its weeks) or week (every week)" };
    const overbookMode = b.overbookMode == null ? "" : String(b.overbookMode);
    if (!spacePlan.OVERBOOK_MODES.includes(overbookMode)) return { error: "overbookMode must be '' (off), pct or teu" };
    const overbookValue = overbookMode ? Number(b.overbookValue) : 0;
    if (overbookMode && !(Number.isInteger(overbookValue) && overbookValue > 0))
      return { error: overbookMode === "pct" ? "The overbooking must be a whole percentage above 0" : "The overbooking must be a whole number of TEU above 0" };

    // The ISO-week planner (answers 8 and 11): only the period's Mondays, whole TEU, at most confirmed + overbooking.
    let plan = null;
    if (spaceBasis === "week") {
      const weeks = b.plannedWeeks && typeof b.plannedWeeks === "object" && !Array.isArray(b.plannedWeeks) ? b.plannedWeeks : {};
      plan = spacePlan.weekPlan({ from: eff, to: end, teu: b.allocatedTEU, reading: weekReading, overbookMode, overbookValue, weeks });
      const stray = Object.keys(weeks).find(k => !plan.mondays.includes(k));
      if (stray) return { error: `${stray} isn't the Monday of an ISO week in the period` };
      const bad = Object.entries(weeks).find(([, v]) => v != null && String(v).trim() !== "" && !(Number.isInteger(Number(v)) && Number(v) >= 0));
      if (bad) return { error: `The week of ${bad[0]}: the TEU must be a whole number, 0 or more` };
      if (plan.over) return { error: `The weeks add up to ${plan.total} TEU, ${plan.total - plan.cap} more than the ${plan.confirmed} confirmed${plan.overbook ? ` + ${plan.overbook} overbooking` : ""}: take them off a week` };
    }
    const periodTeu = plan ? plan.confirmed : Number(b.allocatedTEU);
    if (b.minimumTEU != null && String(b.minimumTEU).trim() !== "" && Number(b.minimumTEU) > periodTeu)
      return { error: `Minimum commitment can't exceed the ${periodTeu} TEU confirmed for the period` };

    const c = await loadContract(b.contractId);
    if (!c) return { error: "contractId does not match any existing contract" };
    if (c.unreachable) return { error: "The Contract Management Service can't be reached, so the contract can't be checked — try again", status: 502 };
    if ((c.validFrom && eff < c.validFrom) || (c.validTo && end > c.validTo))
      return { error: `The period must sit inside the contract's validity (${c.validFrom || "…"} – ${c.validTo || "…"})` };

    // Routings added to this configuration only (answer 9): real UN/LOCODEs, POL ≠ POD, not already a line on the contract.
    if (b.ownRoutings != null && !Array.isArray(b.ownRoutings)) return { error: "ownRoutings must be a list of { pol, pod }" };
    const mine = excludeId ? new Set((await query("SELECT id FROM allocation_own_routings WHERE allocation_id=$1", [excludeId])).map(r => r.id)) : new Set();
    const own = [];
    for (const r of b.ownRoutings || []) {
      const pol = up(r?.pol), pod = up(r?.pod);
      const problem = (await portProblem("POL", pol)) || (await portProblem("POD", pod));
      if (problem) return { error: problem };
      if (pol === pod) return { error: `A routing needs two ports: POL and POD are both ${pol}` };
      if (c.lines.some(l => l.pol === pol && l.pod === pod)) return { error: `${pol} → ${pod} is already a routing line on this contract: tick it instead` };
      if (own.some(o => o.pol === pol && o.pod === pod)) return { error: `${pol} → ${pod} is added twice` };
      own.push({ id: r?.id && mine.has(r.id) ? r.id : "", pol, pod });
    }
    // A linked-port twin of a contract line is a warning, not a refusal.
    const warnings = [];
    for (const o of own) {
      const polL = [o.pol, ...(await linkedPortCodes(o.pol))], podL = [o.pod, ...(await linkedPortCodes(o.pod))];
      const twin = c.lines.find(l => polL.includes(l.pol) && podL.includes(l.pod));
      if (twin) warnings.push(`${o.pol} → ${o.pod} reaches the same ports as ${twin.label} on this contract through linked ports`);
    }

    let routingIds = Array.isArray(b.routingIds) ? [...new Set(b.routingIds.filter(Boolean))] : [];
    if (!routingIds.length && !own.length && b.pol && b.pod && c.lines.length) {
      const covering = [];
      for (const line of c.lines) {
        if ((await findMatchingContractLegs(line.legs, { pol: b.pol, pod: b.pod, needsPolHaulage: false, needsPodHaulage: false })).length) covering.push(line.id);
      }
      if (covering.length > 1) return { error: `${up(b.pol)} → ${up(b.pod)} is on ${covering.length} routing lines of this contract — tick the lines (routingIds)` };
      if (!covering.length) return { error: `${up(b.pol)} → ${up(b.pod)} isn't on this contract's routing lines` };
      routingIds = covering;
    }
    const lines = routingIds.map(id => c.lines.find(l => l.id === id));
    const unknown = routingIds.filter((id, i) => !lines[i]);
    if (unknown.length) return { error: `Routing ${unknown.join(", ")} isn't on this contract` };
    let pol, pod;
    if (lines.length) ({ pol, pod } = lines[0]);
    else if (own.length) ({ pol, pod } = own[0]);
    else if (c.lines.length) return { error: "Tick at least one routing line (routingIds), or add a routing" };
    else {
      // An open contract (no routing lines): the configuration names its own POL and POD (answer 7).
      pol = up(b.pol); pod = up(b.pod);
      if (!pol || !pod) return { error: "This contract has no routing lines: enter the POL and POD, or add a routing" };
      const problem = (await portProblem("POL", pol)) || (await portProblem("POD", pod));
      if (problem) return { error: problem };
      if (pol === pod) return { error: `POL and POD are both ${pol}` };
    }

    // The service: '' = All when the contract has several codes (answer 7), any when it has none; one code fills itself in.
    const contractLoops = [...new Set(c.lines.flatMap(l => [...l.loops]))];
    let loopCode = up(b.loopCode);
    if (contractLoops.length === 1 && !loopCode) loopCode = contractLoops[0];
    if (contractLoops.length && loopCode) {
      if (!contractLoops.includes(loopCode)) return { error: `Service ${loopCode} isn't on this contract (${contractLoops.join(", ")})` };
      const off = lines.filter(l => l.loops.size && !l.loops.has(loopCode));
      if (off.length) return { error: `${off.map(l => l.label).join(", ")} doesn't sail on service ${loopCode}` };
    }

    // The customer: any customer (empty), the contract's named account, or another one, noted (answers 4 and 5). Left out of
    // the request altogether, it defaults to the named account by its customer ID, as the form does (answer 5) and as the
    // API did before; sent empty, it is any customer.
    const omitted = b.customerId === undefined;
    const customerId = omitted ? String(c.namedAccountId || "") : String(b.customerId || "").trim();
    const customerName = !customerId ? "" : omitted ? String(c.namedAccount || "") : String(b.customerName || "").trim();

    let commodityCode = String(b.commodityCode || "").trim();
    if (!commodityCode && c.commodityCodes.length === 1) commodityCode = c.commodityCodes[0];
    if (!commodityCode) return { error: `Pick the commodity (${c.commodityCodes.join(", ")})` };
    if (!c.commodityCodes.includes(commodityCode))
      return { error: `Commodity ${commodityCode} isn't one of this contract's commodity types (${c.commodityCodes.join(", ")})` };

    // Duplicates: same scope, overlapping services, same customer and commodity, overlapping periods.
    const scope = new Set([...routingIds.map(id => `line:${id}`), ...own.map(o => `pair:${o.pol}>${o.pod}`),
      ...(!routingIds.length && !own.length ? [`pair:${pol}>${pod}`] : [])]);
    const candidates = await query(`SELECT id, effective_date, end_date, loop_code, pol, pod FROM allocations
      WHERE contract_id=$1 AND COALESCE(customer_id,'')=$2 AND COALESCE(commodity_code,'')=$3 AND effective_date <= $4 AND end_date >= $5
      ${excludeId ? "AND id <> $6" : ""} ORDER BY effective_date`, [c.id, customerId, commodityCode, end, eff, ...(excludeId ? [excludeId] : [])]);
    if (candidates.length) {
      const ids = candidates.map(x => x.id), theirLines = await routingIdsByAllocation(ids), theirPlans = await plansByAllocation(ids);
      for (const x of candidates) {
        if (x.loop_code && loopCode && x.loop_code !== loopCode) continue;
        const theirs = [...(theirLines.get(x.id) || []).map(id => `line:${id}`), ...theirPlans.get(x.id).ownRoutings.map(o => `pair:${o.pol}>${o.pod}`)];
        if (!theirs.length) theirs.push(`pair:${x.pol}>${x.pod}`);
        const shared = theirs.find(k => scope.has(k));
        if (!shared) continue;
        const what = shared.startsWith("line:") ? (c.lines.find(l => `line:${l.id}` === shared)?.label || "This routing line") : shared.slice(5).replace(">", " → ");
        return { error: `${what} already has a space configuration (${x.id}, ${x.effective_date} – ${x.end_date}) for the same service, customer and commodity` };
      }
    }
    return { value: { contract: c, routingIds, ownRoutings: own, loopCode, customerId, customerName, commodityCode, spaceBasis, weekReading,
      overbookMode, overbookValue, plan, warnings, carrierCode: c.carrierCode, contractNumber: c.contractNumber, pol, pod,
      notNamedAccount: notNamedAccount(customerId, customerName, { id: c.namedAccountId, name: c.namedAccount }) } };
  }

  async function saveRoutingLinks(tx, allocationId, routingIds) {
    await tx.query("DELETE FROM allocation_routings WHERE allocation_id=$1", [allocationId]);
    for (const rid of routingIds) await tx.query("INSERT INTO allocation_routings (allocation_id, routing_id) VALUES ($1,$2)", [allocationId, rid]);
  }
  // The routings added to this configuration: kept ones updated, new ones given an id, the rest removed.
  // New rows get increasing timestamps so they read back (ORDER BY created_at, id) in the order given: two rows inserted in the
  // same millisecond used to come back in the order of their random ids (found 2026-12-21, space-config-contract-first's /match).
  async function saveOwnRoutings(tx, allocationId, own, user) {
    const keep = own.filter(o => o.id).map(o => o.id);
    await tx.query(`DELETE FROM allocation_own_routings WHERE allocation_id=$1 ${keep.length ? `AND id NOT IN (${keep.map((_, i) => `$${i + 2}`).join(",")})` : ""}`,
      [allocationId, ...keep]);
    let at = Date.now();
    for (const o of own) {
      if (o.id) await tx.query("UPDATE allocation_own_routings SET pol=$1, pod=$2 WHERE id=$3 AND allocation_id=$4", [o.pol, o.pod, o.id, allocationId]);
      else {
        o.id = `ARTG-${uid()}`;
        await tx.query("INSERT INTO allocation_own_routings (id, allocation_id, pol, pod, created_by, created_at) VALUES ($1,$2,$3,$4,$5,$6)",
          [o.id, allocationId, o.pol, o.pod, user, new Date(at++).toISOString()]);
      }
    }
  }
  // The planner's weeks: every week of the period as planned (typed or its share); none for a configuration allocated by Period.
  async function saveWeeks(tx, allocationId, plan) {
    await tx.query("DELETE FROM allocation_weeks WHERE allocation_id=$1", [allocationId]);
    if (plan) for (const m of plan.mondays) await tx.query("INSERT INTO allocation_weeks (allocation_id, week, teu) VALUES ($1,$2,$3)", [allocationId, m, plan.planned[m]]);
  }
  const userName = req => req.user?.name || req.user?.email || "";
  const eventPayload = (v, extra) => JSON.stringify({ carrierCode: v.carrierCode, routingIds: v.routingIds, ownRoutings: v.ownRoutings.map(o => `${o.pol}-${o.pod}`),
    pol: v.pol, pod: v.pod, spaceBasis: v.spaceBasis, weekReading: v.weekReading, plannedWeeks: v.plan ? v.plan.planned : undefined,
    overbook: v.overbookMode ? `${v.overbookValue}${v.overbookMode === "pct" ? " %" : " TEU"}` : "", contractNumber: v.contractNumber,
    loopCode: v.loopCode, customerId: v.customerId, notNamedAccount: v.notNamedAccount, commodityCode: v.commodityCode, ...extra });

  app.post("/api/allocations", write, async (req, res) => {
    const r = await resolveConfig(req.body);
    if (r.error) return err(res, r.error, r.status || 400);
    const v = r.value;
    // Its hold rule (TKT-K1RODK): off = CargoDesk's fixed one.
    const hold = validateRule(req.body);
    if (hold.error) return err(res, hold.error);
    const { allocatedTEU, effectiveDate, endDate, tradeLane = '', notes = '', alertThreshold = 80,
            originLane = '', destLane = '', minimumTEU = null } = req.body;
    const id = `ALC-${uid()}`;
    const minTeuVal = minimumTEU != null && String(minimumTEU).trim() !== '' ? Number(minimumTEU) : null;
    await transaction(async tx => {
      await tx.query(`INSERT INTO allocations (id,carrier_code,allocated_teu,effective_date,end_date,trade_lane,notes,alert_threshold,pol,pod,origin_lane,dest_lane,contract_id,contract_number,minimum_teu,loop_code,customer_id,customer_name,commodity_code,space_basis,
          hold_own_rule,hold_days,hold_cutoff_days,hold_action,overbook_mode,overbook_value,week_reading)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27)`,
        [id, v.carrierCode, allocatedTEU, effectiveDate, endDate, tradeLane, notes, alertThreshold, v.pol, v.pod, originLane, destLane,
         v.contract.id, v.contractNumber, minTeuVal, v.loopCode, v.customerId, v.customerName, v.commodityCode, v.spaceBasis,
         hold.value.own, hold.value.holdDays, hold.value.cutoffDays, hold.value.action, v.overbookMode, v.overbookValue, v.weekReading]);
      await saveRoutingLinks(tx, id, v.routingIds);
      await saveOwnRoutings(tx, id, v.ownRoutings, userName(req));
      await saveWeeks(tx, id, v.plan);
    });
    await logEntityEvent('allocation', id, 'CREATED', null, null, null,
      eventPayload(v, { allocatedTEU, effectiveDate, endDate, minimumTEU: minTeuVal, holdRule: hold.value }));
    const [row] = await query("SELECT * FROM allocations WHERE id=$1", [id]);
    const [out] = await rowsFor([row]);
    ok(res, { ...out, warnings: v.warnings }, 201);
  });

  app.put("/api/allocations/:id", write, async (req, res) => {
    const [existing] = await query("SELECT * FROM allocations WHERE id=$1", [req.params.id]);
    if (!existing) return err(res, "Not found", 404);
    // Unticking a routing line (or taking off an added routing) that a linked shipment travels on would leave that shipment
    // on space that no longer covers its route — refuse, the same way a contract routing a shipment uses can't be removed.
    // Checked before the other rules: it's the more basic problem, and a duplicate or validity message would only hide it.
    const before = (await routingIdsByAllocation([req.params.id])).get(req.params.id) || [];
    const ownBefore = (await plansByAllocation([req.params.id])).get(req.params.id);
    const checkDropped = async (nextIds, contract) => {
      const dropped = before.filter(x => !nextIds.includes(x));
      if (!dropped.length) return null;
      const users = await query(`SELECT id FROM shipments WHERE allocation_id=$1 AND status <> 'Cancelled'
        AND contract_routing_id IN (${dropped.map((_, i) => `$${i + 2}`).join(",")}) LIMIT 5`, [req.params.id, ...dropped]);
      if (!users.length) return null;
      const labels = dropped.map(x => contract?.lines.find(l => l.id === x)?.label || x).join(", ");
      return `${labels} is used by shipment${users.length === 1 ? "" : "s"} ${users.map(u => u.id).join(", ")} on this space configuration — move ${users.length === 1 ? "it" : "them"} first`;
    };
    const checkDroppedOwn = async nextOwn => {
      const gone = ownBefore.ownRoutings.filter(p => !nextOwn.some(o => o.id === p.id && o.pol === p.pol && o.pod === p.pod));
      for (const g of gone) {
        const users = await query(`SELECT s.id FROM shipments s WHERE s.allocation_id=$1 AND s.status <> 'Cancelled'
          AND EXISTS (SELECT 1 FROM shipment_legs l WHERE l.shipment_id=s.id AND UPPER(l.pol)=$2)
          AND EXISTS (SELECT 1 FROM shipment_legs l WHERE l.shipment_id=s.id AND UPPER(l.pod)=$3) LIMIT 5`, [req.params.id, g.pol, g.pod]);
        if (users.length) return `${g.pol} → ${g.pod} is used by shipment${users.length === 1 ? "" : "s"} ${users.map(u => u.id).join(", ")} on this space configuration — move ${users.length === 1 ? "it" : "them"} first`;
      }
      return null;
    };
    if (Array.isArray(req.body?.routingIds) && req.body.routingIds.length) {
      const early = await checkDropped(req.body.routingIds, await loadContract(existing.contract_id));
      if (early) return err(res, early, 409);
    }
    const r = await resolveConfig(req.body, req.params.id);
    if (r.error) return err(res, r.error, r.status || 400);
    const v = r.value;
    // Its hold rule (TKT-K1RODK): a save that doesn't mention it keeps the stored one.
    const hold = req.body?.holdOwnRule === undefined
      ? { value: { own: !!existing.hold_own_rule, holdDays: existing.hold_days ?? null, cutoffDays: existing.hold_cutoff_days ?? null, action: existing.hold_action || "release" } }
      : validateRule(req.body);
    if (hold.error) return err(res, hold.error);
    const late = (await checkDropped(v.routingIds, v.contract)) || (await checkDroppedOwn(v.ownRoutings));
    if (late) return err(res, late, 409);
    const { allocatedTEU, effectiveDate, endDate, tradeLane = '', notes = '', alertThreshold = 80,
            originLane = '', destLane = '', minimumTEU = null } = req.body;
    const minTeuVal = minimumTEU != null && String(minimumTEU).trim() !== '' ? Number(minimumTEU) : null;
    await transaction(async tx => {
      await tx.query(`UPDATE allocations SET carrier_code=$1, allocated_teu=$2, effective_date=$3, end_date=$4, trade_lane=$5, notes=$6, alert_threshold=$7,
        pol=$8, pod=$9, origin_lane=$10, dest_lane=$11, contract_id=$12, contract_number=$13, minimum_teu=$14,
        loop_code=$15, customer_id=$16, customer_name=$17, commodity_code=$18, space_basis=$19,
        hold_own_rule=$21, hold_days=$22, hold_cutoff_days=$23, hold_action=$24, overbook_mode=$25, overbook_value=$26, week_reading=$27 WHERE id=$20`,
        [v.carrierCode, allocatedTEU, effectiveDate, endDate, tradeLane, notes, alertThreshold, v.pol, v.pod, originLane, destLane,
         v.contract.id, v.contractNumber, minTeuVal, v.loopCode, v.customerId, v.customerName, v.commodityCode, v.spaceBasis, req.params.id,
         hold.value.own, hold.value.holdDays, hold.value.cutoffDays, hold.value.action, v.overbookMode, v.overbookValue, v.weekReading]);
      await saveRoutingLinks(tx, req.params.id, v.routingIds);
      await saveOwnRoutings(tx, req.params.id, v.ownRoutings, userName(req));
      await saveWeeks(tx, req.params.id, v.plan);
    });
    await logEntityEvent('allocation', req.params.id, 'UPDATED', null, null, null,
      eventPayload(v, { allocatedTEU, effectiveDate, endDate, minimumTEU: minTeuVal, holdRule: hold.value }));
    // Switching between weekly and period space, changing the TEU, the planned weeks or the overbooking moves every linked
    // shipment's own over/under verdict (the badge reads the overbooking room since phase 2: release audit A2, 2026-12-16).
    const weeksBefore = JSON.stringify(ownBefore.plannedWeeks), weeksAfter = JSON.stringify(v.plan ? v.plan.planned : {});
    const overbookChanged = (existing.overbook_mode || "") !== v.overbookMode || (Number(existing.overbook_value) || 0) !== v.overbookValue;
    if ((existing.space_basis || "period") !== v.spaceBasis || Number(existing.allocated_teu) !== Number(allocatedTEU) || weeksBefore !== weeksAfter || overbookChanged)
      await ctx.recomputeSpaceBadgesForAllocation?.(req.params.id);
    const [row] = await query("SELECT * FROM allocations WHERE id=$1", [req.params.id]);
    const [out] = await rowsFor([row]);
    ok(res, { ...out, warnings: v.warnings });
  });

  app.delete("/api/allocations/:id", write, async (req, res) => {
    const [existing] = await query("SELECT * FROM allocations WHERE id=$1", [req.params.id]);
    // 2026-09-06 audit: shipments.allocation_id has no FK at all — verified live, this delete
    // previously succeeded silently (200) even while a real shipment was actively linked,
    // leaving that shipment's allocationId permanently dangling. Same guard idiom as offices.js.
    const [shipmentInUse] = await query("SELECT id FROM shipments WHERE allocation_id=$1 LIMIT 1", [req.params.id]);
    if (shipmentInUse) return err(res, "Allocation is referenced by a shipment — reassign or unlink it first");
    const deleted = await query("DELETE FROM allocations WHERE id=$1 RETURNING id", [req.params.id]);
    if (deleted.length === 0) return err(res, "Not found", 404);
    if (existing) await logEntityEvent('allocation', req.params.id, 'DELETED', null, null, null,
      JSON.stringify({ carrierCode: existing.carrier_code, pol: existing.pol, pod: existing.pod }));
    ok(res, { deleted: req.params.id });
  });

  // Space configurations that fit a shipment (placed before /conflicts so the static segment wins).
  // A configuration fits when one of its ticked routing lines covers the shipment's POL → POD
  // (linked ports and carrier haulage included, via the shared findMatchingContractLegs), the ETD
  // falls in its period, and — when set — its loop matches the shipment's sailing (checked only
  // once the shipment has one: loopCode), its customer is the shipment's principal, and its
  // commodity is FAK or the shipment's own commodity. Customer-specific space comes first, then
  // the general space that also fits. A configuration whose contract can't be checked (remote
  // service down, or an old configuration with no routing lines) falls back to its stored lane.
  app.get("/api/allocations/match", async (req, res) => ok(res, await matchAllocations(req.query)));

  // The match itself, shared: the escalation alternatives (lib/booking-escalations.js, Epic
  // TKT-ASIYFL) use exactly this search as their "general contract search" fallback, so the two
  // can never disagree about which space fits a shipment.
  // opts.allowLinked: a Lane Steering line that allows linked ports (lib/where-to-book.js) widens every
  // contract line's POL/POD to its linked ports; never taken from the request.
  async function matchAllocations(params = {}, opts = {}) {
    const { pol = "", pod = "", etd = "", needsPolHaulage = "", needsPodHaulage = "",
            pkuLocation = "", delLocation = "", pkuLocType = "", delLocType = "", pkuMode = "", delMode = "",
            principalId = "", commodityCode = "", loopCode = "" } = params;
    // No etd means "don't filter by validity window", not "return nothing" — during shipment
    // creation the sea leg's ETD is often still blank when Central is picked (real bug, fixed).
    if (!pol || !pod) return [];
    const polU = pol.toUpperCase(), podU = pod.toUpperCase(), loopU = String(loopCode).trim().toUpperCase();
    const needsPol = needsPolHaulage === "1" || needsPolHaulage === "true";
    const needsPod = needsPodHaulage === "1" || needsPodHaulage === "true";
    const allocs = etd
      ? await query("SELECT * FROM allocations WHERE effective_date <= $1 AND end_date >= $2 ORDER BY effective_date DESC", [etd, etd])
      : await query("SELECT * FROM allocations ORDER BY effective_date DESC");
    const routingMap = await routingIdsByAllocation(allocs.map(a => a.id));
    const plans = await plansByAllocation(allocs.map(a => a.id));
    const buckets = await loadTeuBuckets();
    // opts.shipmentId (Where to book for a saved shipment, release audit A1): how much of that shipment each configuration's
    // figures hold (ownConfirmedTEU, ownPendingTEU), so its own TEU isn't counted against it.
    const mine = opts.shipmentId ? await loadTeuBuckets({ onlyShipmentId: String(opts.shipmentId) }) : null;
    const cache = new Map();
    const contractFor = id => { if (!cache.has(id)) cache.set(id, loadContract(id)); return cache.get(id); };
    const polAll = [polU, ...(await linkedPortCodes(polU))], podAll = [podU, ...(await linkedPortCodes(podU))];

    const results = [];
    for (const a of allocs) {
      if (a.loop_code && loopU && a.loop_code !== loopU) continue;
      if (a.customer_id && a.customer_id !== principalId) continue;
      if (a.commodity_code && a.commodity_code !== FAK_COMMODITY && a.commodity_code !== commodityCode) continue;
      const ids = routingMap.get(a.id) || [], own = plans.get(a.id).ownRoutings;
      const c = a.contract_id ? await contractFor(a.contract_id) : null;
      let matched = null, routings = [];
      const pairMatch = (p, d, ownId = "") => polAll.includes(p) && podAll.includes(d)
        ? { routingId: "", ownRoutingId: ownId, kind: p === polU && d === podU ? "exact" : "linked", pol: p, pod: d } : null;
      if (c && !c.unreachable && ids.length) {
        const lines = ids.map(id => c.lines.find(l => l.id === id)).filter(Boolean);
        routings = lines.map(l => ({ id: l.id, label: l.label, pol: l.pol, pod: l.pod, loops: [...l.loops] }));
        for (const l of lines) {
          const m = await findMatchingContractLegs(l.legs, { pol: polU, pod: podU, needsPolHaulage: needsPol, needsPodHaulage: needsPod,
            pkuLocation, delLocation, pkuLocType, delLocType, pkuMode, delMode, allowLinked: !!opts.allowLinked });
          if (m.length) { matched = { routingId: l.id, ownRoutingId: "", kind: m[0].matchKind, pol: m[0].firstLeg.pol, pod: m[0].lastLeg.pod }; break; }
        }
      }
      // A routing added to this configuration only (TKT-PH7H6Y, answer 9): its POL/POD pair, linked ports included. It is no
      // contract routing, so matchedRoutingId stays empty and matchedOwnRoutingId names it.
      for (const o of own) { if (matched) break; matched = pairMatch(o.pol, o.pod, o.id); }
      routings = [...routings, ...own.map(o => ({ id: o.id, label: o.label, pol: o.pol, pod: o.pod, loops: [], own: true }))];
      // An open contract (no lines, nothing added) by the POL/POD the configuration names; a contract that can't be checked by
      // its stored lane, as before.
      if (!matched && ((!ids.length && !own.length) || !c || c.unreachable)) matched = pairMatch(a.pol, a.pod);
      if (!matched) continue;
      const base = { ...mapAllocation(a), ...plans.get(a.id) };
      // The contract's own details, for the picker's "another reference under the same contract
      // number has space" suggestion. contractNumber is read live from the contract: the
      // allocation's stored copy isn't kept in sync when a contract is renumbered.
      const contract = c && !c.unreachable ? c.info : null;
      const held = mine ? withBuckets(base, mine.get(a.id), etd) : null;
      results.push({ ...withBuckets(base, buckets.get(a.id), etd), contractNumber: contract?.contractNumber || base.contractNumber, contract,
        ...(held && { ownConfirmedTEU: held.confirmedTEU, ownPendingTEU: held.pendingTEU }),
        routingIds: ids, routings, matchedRoutingId: matched.routingId, matchedOwnRoutingId: matched.ownRoutingId || "",
        matchKind: matched.kind, linkedPolVia: matched.pol !== polU ? matched.pol : null, linkedPodVia: matched.pod !== podU ? matched.pod : null });
    }
    // Customer-specific space first; Array.prototype.sort is stable, so each group keeps the
    // newest-period-first order from the query.
    results.sort((x, y) => (y.customerId ? 1 : 0) - (x.customerId ? 1 : 0));
    return results;
  }
  ctx.matchAllocations = matchAllocations;

  // Conflict detection (lane-based, kept for older callers; the space configuration form now
  // checks duplicates per routing line itself — see resolveConfig).
  app.get("/api/allocations/conflicts", async (req, res) => {
    const { carrierCode, pol, pod, effectiveDate, endDate, excludeId = '' } = req.query;
    if (!carrierCode || !pol || !pod || !effectiveDate || !endDate) return ok(res, { exact: [], linked: [] });
    const polU = pol.toUpperCase(), podU = pod.toUpperCase();
    const isLinked = async (a, b) => (await linkedPortCodes(a)).includes(b);
    const exactRows = await query("SELECT * FROM allocations WHERE carrier_code=$1 AND pol=$2 AND pod=$3 AND effective_date<=$4 AND end_date>=$5 AND id!=$6",
      [carrierCode, polU, podU, endDate, effectiveDate, excludeId]);
    const exact = await Promise.all(exactRows.map(async r => {
      const [carrier] = await query("SELECT name FROM carriers WHERE code=$1", [r.carrier_code]);
      return { ...mapAllocation(r), carrierName: carrier?.name || '', conflictKind: 'exact', links: [] };
    }));
    const exactIds = exact.map(e => e.id);
    const linkedCodes = [...new Set([...(await linkedPortCodes(polU)), ...(await linkedPortCodes(podU))])]
      .filter(c => c !== polU && c !== podU);
    let linked = [];
    if (linkedCodes.length > 0) {
      const params = [carrierCode, ...linkedCodes, ...linkedCodes, endDate, effectiveDate, excludeId, ...exactIds];
      const polPh = linkedCodes.map((_, i) => `$${i + 2}`).join(',');
      const podPh = linkedCodes.map((_, i) => `$${linkedCodes.length + i + 2}`).join(',');
      const baseIdx = 1 + linkedCodes.length * 2;
      const excl = exactIds.length ? `AND id NOT IN (${exactIds.map((_, i) => `$${baseIdx + 4 + i}`).join(',')})` : '';
      const linkedRows = await query(`SELECT * FROM allocations WHERE carrier_code=$1 AND (pol IN (${polPh}) OR pod IN (${podPh})) AND effective_date<=$${baseIdx + 1} AND end_date>=$${baseIdx + 2} AND id!=$${baseIdx + 3} ${excl}`,
        params);
      linked = await Promise.all(linkedRows.map(async r => {
        const a = mapAllocation(r);
        const [carrier] = await query("SELECT name FROM carriers WHERE code=$1", [r.carrier_code]);
        const links = [];
        for (const [np, nl] of [[polU,'POL'],[podU,'POD']]) for (const [tp, tl] of [[a.pol,'POL'],[a.pod,'POD']]) if (tp && await isLinked(np, tp)) links.push({ newPort: np, newLabel: nl, theirPort: tp, theirLabel: tl });
        return { ...a, carrierName: carrier?.name || '', conflictKind: 'linked', links };
      }));
    }
    ok(res, { exact, linked });
  });

  // ─── The form's contract search and its finder (TKT-PH7H6Y, answers 1, 2 and 10) ─────────────────────────────────────────
  // GET /api/allocations/contracts — one endpoint for both:
  //   q        the type-ahead: every word in the contract number or reference (answer 1), nothing else
  //   carriers comma-separated carrier codes (the carrier typed first narrows the search; the finder's carrier chips)
  //   pol, pod the finder's ports: a line whose POL / pick-up place (POD / delivery place) is the port or a linked one
  //            (Rotterdam finds Amsterdam); a contract with no routing lines fits any port
  //   account  the finder's customer: contracts named for that account first, open contracts too (the mockup's rule)
  //   validOn  valid on that date; drafts=1 includes Draft contracts (the type-ahead and the finder leave them out)
  //   include  a contract id always listed (the configuration being edited)
  // Each contract comes with its legs and routings (the browser builds its lines, spaceConfigRules.contractLines), the
  // routing ids that fit the ports (`fits`), and the space configurations already on it (the form's timeline, the finder's
  // "Space on it"). Local and contract_source=remote alike.
  async function contractsFor({ statuses, carriers }) {
    if (await isRemoteContractSource()) {
      const out = [];
      for (const status of statuses) {
        for (let offset = 0; offset < 5000; offset += 200) {
          const qs = new URLSearchParams({ status, limit: "200", offset: String(offset), ...(carriers.length === 1 ? { carrier: carriers[0] } : {}) });
          const page = await callContractService("GET", `/internal/contracts?${qs}`);
          out.push(...(page.results || []));
          if (!page.results || page.results.length < 200) break;
        }
      }
      return out;
    }
    const params = [...statuses], clauses = [`status IN (${statuses.map((_, i) => `$${i + 1}`).join(",")})`];
    if (carriers.length) clauses.push(`carrier_code IN (${carriers.map((c, i) => { params.push(c); return `$${statuses.length + i + 1}`; }).join(",")})`);
    const rows = await query(`SELECT * FROM contracts WHERE ${clauses.join(" AND ")} ORDER BY carrier_code, contract_number`, params);
    return ctx.hydrateContractRows ? ctx.hydrateContractRows(rows) : rows;
  }
  // A contract's lines as the finder matches them: each routing's sea POL/POD and its pick-up / delivery places.
  const finderLines = c => (c.routings || []).map(r => {
    const own = (c.legs || []).filter(l => (l.routingId || "") === r.id).sort((x, y) => (x.legOrder ?? 0) - (y.legOrder ?? 0));
    const sea = own.filter(l => l.legType !== "Pick-up" && l.legType !== "Delivery");
    const places = (leg, side) => String(leg?.[`${side}HaulageLocations`] || "").split(/[\s,]+/).map(up).filter(Boolean);
    return { id: r.id, pol: up(sea[0]?.pol), pod: up(sea[sea.length - 1]?.pod),
      pku: places(own.find(l => l.legType === "Pick-up"), "pol"), del: places(own.find(l => l.legType === "Delivery"), "pod") };
  });
  app.get("/api/allocations/contracts", async (req, res) => {
    const q = String(req.query.q || "").trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean);
    const carriers = String(req.query.carriers || "").split(",").map(up).filter(Boolean);
    const pol = up(req.query.pol), pod = up(req.query.pod), account = String(req.query.account || "").trim();
    const validOn = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.validOn || "")) ? req.query.validOn : "";
    const include = String(req.query.include || "");
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 500);
    const statuses = req.query.drafts === "1" ? ["Active", "Draft"] : ["Active"];
    let all;
    try { all = await contractsFor({ statuses, carriers }); }
    catch (e) { return err(res, "The Contract Management Service can't be reached — try again", e.status || 502); }
    if (include && !all.some(c => c.id === include)) {
      const extra = await loadContract(include);
      if (extra && !extra.unreachable) {
        const [hydrated] = (await isRemoteContractSource()) ? [await callContractService("GET", `/internal/contracts/${include}`).catch(() => null)]
          : (ctx.hydrateContractRows ? await ctx.hydrateContractRows(await query("SELECT * FROM contracts WHERE id=$1", [include])) : []);
        if (hydrated) all.push(hydrated);
      }
    }
    const polAll = pol ? [pol, ...(await linkedPortCodes(pol))] : [], podAll = pod ? [pod, ...(await linkedPortCodes(pod))] : [];
    const hit = (want, main, extra) => !want.length || want.includes(main) || extra.some(p => want.includes(p));
    const today = new Date().toISOString().slice(0, 10);
    const validAt = (c, d) => !c.validFrom || !c.validTo || (c.validFrom <= d && c.validTo >= d);
    const accounts = [...new Set(all.map(c => c.namedAccount).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const carrierCodes = [...new Set(all.map(c => c.carrierCode).filter(Boolean))].sort();
    let found = all.filter(c => c.id === include || (
      (!carriers.length || carriers.includes(up(c.carrierCode)))
      && (!validOn || validAt(c, validOn))
      && words.every(w => `${c.contractNumber || ""} ${c.contractRef || ""}`.toLowerCase().includes(w))
      && (!account || !c.namedAccount || c.namedAccount === account)))
      .map(c => {
        const lines = finderLines(c);
        const fits = lines.filter(l => hit(polAll, l.pol, l.pku) && hit(podAll, l.pod, l.del)).map(l => l.id);
        return { c, lines, fits };
      })
      .filter(({ c, lines, fits }) => c.id === include || !lines.length || fits.length || (!pol && !pod));
    found.sort((x, y) => ((account && y.c.namedAccount === account) - (account && x.c.namedAccount === account))
      || (validAt(y.c, today) - validAt(x.c, today)) || String(x.c.carrierCode).localeCompare(String(y.c.carrierCode))
      || String(x.c.contractNumber).localeCompare(String(y.c.contractNumber)));
    const total = found.length;
    found = found.slice(0, limit);
    // The space configurations already on these contracts.
    const ids = found.map(f => f.c.id);
    const configs = ids.length ? await query(`SELECT * FROM allocations WHERE contract_id IN (${ids.map((_, i) => `$${i + 1}`).join(",")}) ORDER BY effective_date`, ids) : [];
    const lineMap = await routingIdsByAllocation(configs.map(a => a.id)), plans = await plansByAllocation(configs.map(a => a.id));
    const byContract = new Map();
    for (const a of configs) {
      const m = mapAllocation(a);
      (byContract.get(a.contract_id) || byContract.set(a.contract_id, []).get(a.contract_id)).push({ id: m.id, effectiveDate: m.effectiveDate, endDate: m.endDate,
        allocatedTEU: m.allocatedTEU, spaceBasis: m.spaceBasis, weekReading: m.weekReading, overbookMode: m.overbookMode, overbookValue: m.overbookValue,
        loopCode: m.loopCode, customerId: m.customerId, customerName: m.customerName, commodityCode: m.commodityCode, pol: m.pol, pod: m.pod,
        routingIds: lineMap.get(a.id) || [], ownRoutings: plans.get(a.id).ownRoutings });
    }
    ok(res, { results: found.map(({ c, fits }) => ({ ...c, fits, configs: byContract.get(c.id) || [] })), total, accounts, carriers: carrierCodes });
  });

  // The customer lookup's order (answer 6): the contract's named account and its group first. GET ?customerId= → { ids }.
  app.get("/api/allocations/customer-group", async (req, res) => {
    const id = String(req.query.customerId || "").trim();
    if (!id) return ok(res, { ids: [] });
    ok(res, { ids: ctx.resolveCustomerGroup ? await ctx.resolveCustomerGroup(id) : [id] });
  });

  // One space configuration, with its consumption — the same row GET /api/allocations returns for it
  // (no per-user scope, as on that list). Registered after /match and /conflicts, so ":id" never
  // swallows those literal paths. The AI Assistant's get_allocation reads it (Epic TKT-IYOYA5).
  app.get("/api/allocations/:id", async (req, res) => {
    const [r] = await query("SELECT * FROM allocations WHERE id = $1", [req.params.id]);
    if (!r) return err(res, "Space configuration not found", 404);
    const onDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || "")) ? req.query.date : "";
    const [out] = await rowsFor([r], { onDate });
    ok(res, out);
  });
};
