"use strict";

// Dashboard → Steering's views beyond the steering report (phase 3 of TKT-DSWSBQ, story TKT-9EH01S; ARCHITECTURE.md §8.73), as
// decided on the mockup "Space configuration, contract first" (https://claude.ai/artifact/5HKaMydVHNEYuwn7ULqEJK, D1–D6):
//   Unsteered bookings (D4)    the shipments booked from the contract search after "Don't use the steering", by contract: whether
//                              the contract is on the steering, its space configuration's steered use beside the unsteered TEU,
//                              the reasons, and the buy against the steering's pick for the same containers
//   Customer performance (D5)  per principal: the space held for them against what they used, their bookings, how they followed
//                              the steering, the weekly plan; amber under the low-use or over the cancelled threshold (D6, kept
//                              as app settings); bars, a 6-week trend and, per customer, the contracts their TEU went on
//   Carrier count (D2)         every booking on the carrier's contracts split steered / unsteered / spot / customer own, and per
//                              contract what the carrier counts against the allocation (steered + unsteered) beside its space
// Reasons are listed, never counted (S9). An unsteered booking counts against no space configuration (D1): it shows beside it.
// Shipments: ETD (else cargo-ready date) in the dates, scoped like the Shipments list, the Dashboard's carrier filter and the
// tab's lane. Space: ctx.spaceConfigsIn (routes/allocations.js), the Contract Consumption rule. Built once as
// ctx.steeringDashboard (server.js); the routes are in routes/where-to-book.js. The pure parts are exported for the tests.

const { mondayOf, isoWeekNumber, spaceDateOf } = require("./iso-week");
const { holdStatusSql } = require("./space-holds");

const FOLLOWED = ["steered", "rebooked"];
const NOT_FOLLOWED = ["out_of_order", "other_contract", "other_carrier", "spot", "other_loop", "unsteered"];
const KINDS = [["steered", "Steered"], ["unsteered", "Unsteered"], ["spot", "Spot"], ["own", "Customer own"]];
const DEFAULT_THRESHOLDS = { lowUsePct: 70, cancelPct: 10 };
const THRESHOLD_KEYS = { lowUsePct: "dashboard_low_use_pct", cancelPct: "dashboard_cancel_pct" };
const TREND_WEEKS = 6;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
const addDays = (day, n) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const byNumber = (a, b) => a - b;

// The kind of booking a shipment is on the carrier's contracts (D2). A Central contract booked the usual way (through the
// steering, or on a lane with no steering line) is "steered"; from the contract search after "Don't use the steering",
// "unsteered". No contract yet: none.
function kindOf(s) {
  if (s.contractType === "Customer Own") return "own";
  if (s.contractType === "SPOT") return "spot";
  if (s.contractType === "Central") return s.steeringMode === "unsteered" ? "unsteered" : "steered";
  return null;
}
// One line per contract: a Central contract by its record, SPOT per carrier, a customer's own contract by its number.
const contractKeyOf = s => (s.contractType === "SPOT" ? `SPOT|${s.carrierCode}` : `${s.carrierCode}|${s.contractId || s.contractRef || s.contractType}`);
const contractLabelOf = s => (s.contractType === "SPOT" ? "SPOT" : s.contractRef || (s.contractType === "Customer Own" ? "Customer own contract" : "(no contract number)"));
// The reason as given (the reason code's words, "Other: …" with its note); "" when none was given.
const reasonOf = s => String(s.steeringReason || "").trim();
const addReason = (list, why) => { if (why && !list.includes(why)) list.push(why); };
// Counted as booked with the carrier: not cancelled, not refused by it, not a hold that went back unsent.
const isBooked = s => s.status !== "Cancelled" && s.bookingStatus !== "Rejected" && s.bookingStatus !== "Cancelled" && !s.releasedHold;
// The 6 ISO weeks ending with the range's first week: the Dashboard's Contract Consumption trend anchors the same way.
function trendMondaysOf(from) {
  const last = mondayOf(from);
  return last ? Array.from({ length: TREND_WEEKS }, (_, i) => addDays(last, -7 * (TREND_WEEKS - 1 - i))) : [];
}
const weekTitle = m => ({ monday: m, week: `W${isoWeekNumber(m)}`, label: new Date(`${m}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) });
const thresholdsOf = settings => {
  const out = {};
  for (const [k, key] of Object.entries(THRESHOLD_KEYS)) {
    const v = Number(settings?.[key]);
    out[k] = Number.isFinite(v) && v >= 0 && v <= 100 && String(settings?.[key] ?? "").trim() !== "" ? v : DEFAULT_THRESHOLDS[k];
  }
  return out;
};

// ── Unsteered bookings (D4) ─────────────────────────────────────────────────────────────────────────────────────────────────
// shipments: the range's shipments, each with teu and, when both could be priced, buyUsd (the booked contract) and pickBuyUsd
// (the steering's pick) for its own containers. configs: ctx.spaceConfigsIn's, in the range.
function unsteeredView({ shipments = [], configs = [] }) {
  const live = shipments.filter(s => s.status !== "Cancelled");
  const unsteered = live.filter(s => s.steeringMode === "unsteered");
  const byContract = new Map();
  for (const a of configs) if (a.inRange && a.contractId) {
    if (!byContract.has(a.contractId)) byContract.set(a.contractId, []);
    byContract.get(a.contractId).push({ id: a.id, space: a.space, overbookTEU: a.overbookTEU, confirmedTEU: a.confirmedTEU, pendingTEU: a.pendingTEU, spaceBasis: a.spaceBasis });
  }
  const rows = new Map();
  for (const s of unsteered) {
    const key = contractKeyOf(s);
    const r = rows.get(key) || { key, carrierCode: s.carrierCode || "", contractId: s.contractId || "", contractNumber: contractLabelOf(s), contractType: s.contractType || "",
      rank: null, shipments: 0, teu: 0, reasons: [], vsUsd: 0, priced: 0, unpriced: 0, shipmentIds: [] };
    r.shipments++; r.teu += s.teu || 0; r.shipmentIds.push(s.id);
    if (s.steeringRank != null) r.rank = r.rank == null ? s.steeringRank : Math.min(r.rank, s.steeringRank);
    addReason(r.reasons, reasonOf(s));
    if (s.buyUsd != null && s.pickBuyUsd != null) { r.vsUsd += s.buyUsd - s.pickBuyUsd; r.priced++; } else r.unpriced++;
    rows.set(key, r);
  }
  const list = [...rows.values()].map(r => ({ ...r, reasons: [...r.reasons].sort(), vsUsd: Math.round(r.vsUsd), configs: byContract.get(r.contractId) || [] }))
    .sort((a, b) => (b.teu - a.teu) || (b.shipments - a.shipments) || a.key.localeCompare(b.key));
  const teu = unsteered.reduce((n, s) => n + (s.teu || 0), 0), allTeu = live.reduce((n, s) => n + (s.teu || 0), 0);
  return { shipments: unsteered.length, teu, allTeu, teuPct: pct(teu, allTeu), vsUsd: list.reduce((n, r) => n + r.vsUsd, 0),
    priced: list.reduce((n, r) => n + r.priced, 0), unpriced: list.reduce((n, r) => n + r.unpriced, 0), rows: list };
}

// ── Customer performance (D5, D6) ───────────────────────────────────────────────────────────────────────────────────────────
const customerKeyOf = (id, name) => (id ? `id:${id}` : `name:${String(name || "").trim().toLowerCase()}`);
function customerView({ shipments = [], configs = [], thresholds = DEFAULT_THRESHOLDS, trendMondays = [] }) {
  const rows = new Map();
  const rowFor = (id, name) => {
    const key = customerKeyOf(id, name);
    if (!rows.has(key)) rows.set(key, { key, customerId: id || "", name: name || id || "(no principal)", held: 0, used: 0, pending: 0, configs: [],
      planned: 0, planBooked: 0, weekly: false, shipments: 0, teu: 0, inRate: 0, followed: 0, unsteered: 0, unsteeredTeu: 0, reasons: [],
      cancelled: 0, rejected: 0, split: new Map(), ownConfigIds: new Set(), trendHeld: trendMondays.map(() => 0), trendUsed: trendMondays.map(() => 0) });
    const r = rows.get(key);
    if (name && (r.name === r.customerId || r.name === "(no principal)")) r.name = name;
    return r;
  };
  // The space held for a customer: their own space configurations (a configuration named for them).
  for (const a of configs) {
    if (!a.customerId && !a.customerName) continue;
    const r = rowFor(a.customerId, a.customerName);
    r.ownConfigIds.add(a.id);
    trendMondays.forEach((m, i) => { const w = a.weeks?.[m]; if (w) { r.trendHeld[i] += w.space || 0; r.trendUsed[i] += w.confirmedTEU || 0; } });
    if (!a.inRange) continue;
    r.held += a.space; r.used += a.confirmedTEU; r.pending += a.pendingTEU;
    r.configs.push({ id: a.id, spaceBasis: a.spaceBasis, space: a.space });
    if (a.spaceBasis === "week") { r.weekly = true; r.planned += a.space; r.planBooked += a.confirmedTEU + a.pendingTEU; }
  }
  for (const s of shipments) {
    if (!s.principalId && !s.principalName) continue;
    const r = rowFor(s.principalId, s.principalName);
    r.shipments++;
    if (s.status === "Cancelled") { r.cancelled++; continue; }
    r.teu += s.teu || 0;
    if (s.bookingStatus === "Rejected") r.rejected++;
    const v = s.steeringVerdict || "";
    if (FOLLOWED.includes(v) || NOT_FOLLOWED.includes(v)) { r.inRate++; if (FOLLOWED.includes(v)) r.followed++; }
    if (s.steeringMode === "unsteered") { r.unsteered++; r.unsteeredTeu += s.teu || 0; addReason(r.reasons, reasonOf(s)); }
    const kind = kindOf(s);
    if (kind && s.teu) {
      const key = `${kind}|${contractKeyOf(s)}`, part = r.split.get(key) || { carrierCode: s.carrierCode || "", contractNumber: contractLabelOf(s), kind, teu: 0, inTheirSpace: "" };
      part.teu += s.teu;
      if (s.allocationId && r.ownConfigIds.has(s.allocationId) && kind === "steered") part.inTheirSpace = s.allocationId;
      r.split.set(key, part);
    }
  }
  const list = [...rows.values()].map(r => {
    const use = r.held ? pct(r.used, r.held) : null, cancelledPct = pct(r.cancelled, r.shipments);
    const splitTotal = [...r.split.values()].reduce((n, p) => n + p.teu, 0);
    return { key: r.key, customerId: r.customerId, name: r.name, held: r.held, used: r.used, pending: r.pending, usePct: use, configs: r.configs,
      weeklyPlan: r.weekly ? { planned: r.planned, booked: r.planBooked } : null, shipments: r.shipments, teu: r.teu, inRate: r.inRate, followed: r.followed,
      unsteered: r.unsteered, unsteeredTeu: r.unsteeredTeu, reasons: [...r.reasons].sort(), cancelled: r.cancelled, cancelledPct, rejected: r.rejected,
      lowUse: use != null && use < thresholds.lowUsePct, manyCancelled: cancelledPct != null && cancelledPct > thresholds.cancelPct,
      split: [...r.split.values()].sort((a, b) => b.teu - a.teu).map(p => ({ ...p, pct: pct(p.teu, splitTotal) })),
      trend: trendMondays.map((m, i) => ({ monday: m, held: r.trendHeld[i], used: r.trendUsed[i] })) };
  }).sort((a, b) => (b.held - a.held) || (b.teu - a.teu) || a.name.localeCompare(b.name));
  return { thresholds, weeks: trendMondays.map(weekTitle), rows: list };
}

// ── Carrier count (D2) ──────────────────────────────────────────────────────────────────────────────────────────────────────
// shipments: the range's shipments (by carrier). configs: ctx.spaceConfigsIn's. onContracts: every live shipment on those
// configurations' contracts, whatever its date (what the carrier counts against an allocation over the allocation's own dates:
// period space its whole period, weekly space the range's weeks).
// By contract, one row per contract (the pre-release audit of 0.91.24, A1): every configuration on it in the dates added up (their
// space, overbooking and steered figures, confirmed + pending), and once for the contract the unsteered bookings and the Central
// ones on none of its configurations (a skipped space): the carrier counts them all. It used to be one row per configuration, which
// added the contract's unsteered TEU to each of them and left the skipped ones out.
function carrierView({ shipments = [], configs = [], onContracts = [] }) {
  const carriers = new Map();
  for (const s of shipments) {
    const kind = kindOf(s);
    if (!kind || !isBooked(s) || !s.teu) continue;
    const c = carriers.get(s.carrierCode) || { carrierCode: s.carrierCode || "", steered: 0, unsteered: 0, spot: 0, own: 0 };
    c[kind] += s.teu;
    carriers.set(s.carrierCode, c);
  }
  const byCarrier = [...carriers.values()].map(c => {
    const total = c.steered + c.unsteered + c.spot + c.own;
    return { ...c, total, pct: Object.fromEntries(KINDS.map(([k]) => [k, pct(c[k], total) ?? 0])) };
  }).sort((a, b) => (b.total - a.total) || a.carrierCode.localeCompare(b.carrierCode));

  const contracts = new Map();
  for (const a of configs) {
    if (!a.inRange || !a.contractId) continue;
    const r = contracts.get(a.contractId) || { contractId: a.contractId, contractNumber: a.contractNumber || "", carrierCode: a.carrierCode || "", configIds: [],
      weekly: false, space: 0, overbookTEU: 0, steered: 0, outside: 0, unsteered: 0, windows: [] };
    r.configIds.push(a.id);
    r.weekly = r.weekly || a.spaceBasis === "week";
    r.space += a.space; r.overbookTEU += a.overbookTEU; r.steered += a.confirmedTEU + a.pendingTEU;
    r.windows.push(a.spaceBasis === "week" ? { weeks: new Set(a.rangeWeeks) } : { from: a.effectiveDate, to: a.endDate });
    contracts.set(a.contractId, r);
  }
  const inWindows = (r, s) => {
    const day = spaceDateOf(s.etd, s.cargoReadyDate);
    return r.windows.some(w => (w.weeks ? w.weeks.has(mondayOf(day)) : day >= w.from && day <= w.to));
  };
  for (const s of onContracts) {
    const r = contracts.get(s.contractId);
    if (!r || !isBooked(s) || !s.teu || !inWindows(r, s)) continue;
    if (s.steeringMode === "unsteered") r.unsteered += s.teu;
    else if (s.contractType === "Central" && !r.configIds.includes(s.allocationId)) r.outside += s.teu;
  }
  const withConfig = new Set(contracts.keys());
  const byContract = [...contracts.values()].map(({ windows, ...r }) => {
    const counts = r.steered + r.outside + r.unsteered, over = counts - r.space, pastOverbooking = over - r.overbookTEU;
    return { ...r, configId: r.configIds[0], spaceBasis: r.weekly ? "week" : "period", counts, usedPct: pct(counts, r.space),
      state: over <= 0 ? "room" : pastOverbooking <= 0 ? "overbooking" : "past", left: Math.max(0, -over), intoOverbooking: Math.max(0, Math.min(over, r.overbookTEU)),
      pastBy: Math.max(0, pastOverbooking) };
  });
  // The range's Central contracts with bookings and no space configuration: nothing to compare against.
  const loose = new Map();
  for (const s of shipments) {
    const kind = kindOf(s);
    if ((kind !== "steered" && kind !== "unsteered") || !isBooked(s) || !s.teu || (s.contractId && withConfig.has(s.contractId))) continue;
    const key = contractKeyOf(s), r = loose.get(key) || { contractId: s.contractId || "", contractNumber: contractLabelOf(s), carrierCode: s.carrierCode || "", configId: "",
      configIds: [], space: null, overbookTEU: 0, steered: 0, outside: 0, unsteered: 0, counts: 0, usedPct: null, state: "none" };
    r[kind] += s.teu; r.counts += s.teu;
    loose.set(key, r);
  }
  const rows = [...byContract, ...[...loose.values()]].sort((a, b) => a.carrierCode.localeCompare(b.carrierCode) || (b.counts - a.counts) || a.contractNumber.localeCompare(b.contractNumber));
  return { kinds: KINDS.map(([key, label]) => ({ key, label })), byCarrier, byContract: rows };
}

module.exports = function createSteeringDashboard(ctx) {
  const { query, TEU_EXPR, mapShipment, applyShipmentAccessFilter } = ctx;

  // The dates, the Dashboard's carrier filter, the tab's lane and an office (either side's), as GET /api/reports/steering reads them.
  function rangeOf(q = {}) {
    const today = new Date().toISOString().slice(0, 10);
    const from = DAY.test(q.from || "") ? q.from : `${today.slice(0, 7)}-01`, to = DAY.test(q.to || "") ? q.to : today;
    return { from, to, carriers: String(q.carrier || "").split(",").map(c => c.trim().toUpperCase()).filter(Boolean), lane: String(q.lane || ""), office: String(q.office || "") };
  }

  // TEU, the booking's status (a failed send reads as not sent) and a hold that went back, per shipment id.
  async function factsOf(ids) {
    const map = new Map();
    for (let i = 0; i < ids.length; i += 500) {
      const part = ids.slice(i, i + 500);
      const rows = await query(`SELECT s.id, COALESCE((SELECT SUM(${TEU_EXPR("c")}) FROM containers c WHERE c.shipment_id = s.id), 0) AS teu,
          ${holdStatusSql("cb")} AS booking_status, COALESCE(s.space_hold_outcome, '') AS hold_outcome
        FROM shipments s LEFT JOIN carrier_bookings cb ON cb.shipment_id = s.id WHERE s.id IN (${part.map((_, j) => `$${j + 1}`).join(",")})`, part);
      for (const r of rows) map.set(r.id, { teu: Number(r.teu) || 0, bookingStatus: r.booking_status || null,
        releasedHold: r.hold_outcome === "released" && (!r.booking_status || r.booking_status === "Created") });
    }
    return map;
  }
  const withFacts = async list => {
    const facts = await factsOf(list.map(s => s.id));
    return list.map(s => ({ ...s, teu: 0, bookingStatus: null, releasedHold: false, ...facts.get(s.id) }));
  };

  // The range's shipments, cancelled ones included, scoped like the Shipments list.
  async function shipmentsIn(range, user, req) {
    const rows = await query(`SELECT * FROM shipments WHERE LEFT(COALESCE(NULLIF(etd, ''), cargo_ready_date, ''), 10) BETWEEN $1 AND $2`, [range.from, range.to]);
    let list = await applyShipmentAccessFilter(rows.map(mapShipment), user, req);
    if (range.carriers.length) list = list.filter(s => range.carriers.includes(s.carrierCode));
    // The lanes in these dates, for the tab's lane picker (before the lane is applied).
    const lanes = [...new Set(list.map(s => s.tradeLane).filter(Boolean))].sort();
    if (range.lane) list = list.filter(s => s.tradeLane === range.lane);
    if (range.office) list = list.filter(s => s.emoOfficeId === range.office || s.imoOfficeId === range.office);
    return { rows, lanes, list: await withFacts(list) };
  }
  // The configurations the view counts, kept to the carrier filter and, when both of a configuration's lanes are known, the lane.
  async function configsIn(range, opts) {
    const all = await ctx.spaceConfigsIn(range.from, range.to, opts);
    return all.filter(a => (!range.carriers.length || range.carriers.includes(a.carrierCode))
      && (!range.lane || !a.originLane || !a.destLane || `${a.originLane} → ${a.destLane}` === range.lane));
  }

  async function unsteered(q, user, req) {
    const range = rangeOf(q);
    const { rows, lanes, list } = await shipmentsIn(range, user, req);
    const rawById = new Map(rows.map(r => [r.id, r]));
    const priced = [];
    for (const s of list) {
      if (s.steeringMode !== "unsteered" || s.status === "Cancelled") { priced.push(s); continue; }
      const raw = rawById.get(s.id), pick = s.steeringPick;
      // The steering's pick when the booking was saved (shipments.steering_pick: its rank on the line).
      let pickContractId = "";
      if (s.steeringLineId && pick?.rank != null) {
        const [o] = await query("SELECT contract_id FROM lane_steering_options WHERE steering_id=$1 AND rank=$2", [s.steeringLineId, pick.rank]);
        pickContractId = o?.contract_id || "";
      }
      let buyUsd = null, pickBuyUsd = null;
      if (pickContractId && s.contractId) {
        const b = await ctx.whereToBook.priceForShipment(raw, s.contractId, s.contractRoutingId);
        const p = pickContractId === s.contractId ? b : await ctx.whereToBook.priceForShipment(raw, pickContractId);
        if (b?.complete && p?.complete) { buyUsd = b.totalUsd; pickBuyUsd = p.totalUsd; }
      }
      priced.push({ ...s, buyUsd, pickBuyUsd });
    }
    return { ...range, lanes, ...unsteeredView({ shipments: priced, configs: await configsIn(range) }) };
  }

  async function customers(q, user, req) {
    const range = rangeOf(q);
    const trendMondays = trendMondaysOf(range.from);
    const [{ lanes, list }, configs, settings] = await Promise.all([shipmentsIn(range, user, req), configsIn(range, { trendMondays }), ctx.getSettings()]);
    return { ...range, lanes, ...customerView({ shipments: list, configs, thresholds: thresholdsOf(settings), trendMondays }) };
  }

  async function carriers(q, user, req) {
    const range = rangeOf(q);
    const [{ lanes, list }, configs] = await Promise.all([shipmentsIn(range, user, req), configsIn(range)]);
    const ids = [...new Set(configs.filter(a => a.inRange && a.contractId).map(a => a.contractId))];
    let onContracts = [];
    if (ids.length) {
      const rows = await query(`SELECT * FROM shipments WHERE COALESCE(status, '') <> 'Cancelled'
        AND contract_id IN (${ids.map((_, i) => `$${i + 1}`).join(",")})`, ids);
      onContracts = await withFacts(rows.map(mapShipment));
    }
    return { ...range, lanes, ...carrierView({ shipments: list, configs, onContracts }) };
  }

  // D6: the thresholds, kept as app settings (admins and trade managers change them on the Customer performance view).
  async function saveThresholds(body = {}) {
    const next = {};
    for (const [k, key] of Object.entries(THRESHOLD_KEYS)) {
      if (body[k] === undefined) continue;
      const v = Number(body[k]);
      if (!Number.isFinite(v) || v < 0 || v > 100 || String(body[k]).trim() === "") return { error: `${k === "lowUsePct" ? "The low-use threshold" : "The cancelled threshold"} must be a number from 0 to 100` };
      next[key] = String(Math.round(v * 10) / 10);
    }
    for (const [key, value] of Object.entries(next))
      await query("INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [key, value]);
    if (ctx.invalidateSettings) ctx.invalidateSettings();
    return { thresholds: thresholdsOf(await ctx.getSettings()) };
  }

  return { unsteered, customers, carriers, saveThresholds, rangeOf };
};

Object.assign(module.exports, { FOLLOWED, NOT_FOLLOWED, KINDS, DEFAULT_THRESHOLDS, THRESHOLD_KEYS, kindOf, contractKeyOf, contractLabelOf, isBooked,
  trendMondaysOf, thresholdsOf, unsteeredView, customerView, carrierView });
