// Space holds expire (TKT-K1RODK, Epic TKT-MPE4LK; plan board https://claude.ai/artifact/1NxW2Na8KtWLVbvLTSwMSq,
// agreed 2026-11-17). The one place that says what a space configuration counts.
//
//   - A shipment takes space when it is linked to a space configuration (shipments.allocation_id). Until its
//     booking request goes to the carrier it only HOLDS that space: the hold ends at the earlier of HOLD_DAYS
//     after taking it and CUTOFF_DAYS before its departure (ETD), but never before the day after it was taken
//     (space taken in the last week before departure still gets that day to send the request).
//   - When the hold ends the space goes back to the pool (outcome 'released'): the shipment keeps its link but
//     no longer counts. Sending the booking request takes the space again ('retaken'); when there isn't room
//     the shipment gets Space Exceeded, as before.
//   - A space configuration may switch on a rule of its own (allocations.hold_own_rule): its own days, and
//     'flag' instead of 'release' (the hold ends, the shipment is flagged, its space still counts).
//   - A booking the carrier has (Pending: sent, awaiting the answer; Confirmed) never loses its space.
//     Rejected and Cancelled bookings, and Cancelled shipments, don't count at all (unchanged).
//
// Pure rules first (exported for tests and the routes); then the database side, built once as ctx.spaceHolds.

const HOLD_DAYS = 5;
const CUTOFF_DAYS = 7;
const MAX_DAYS = 90;
const ACTIONS = ["release", "flag"];
// A booking in one of these states is with the carrier: its space never expires.
const SENT = ["Pending", "Confirmed"];
// Only a booking not sent yet (none, or Created) is a hold.
const holdable = bookingStatus => !bookingStatus || bookingStatus === "Created";
// A request whose send failed (carrier_bookings.last_response_status 'send_failed': it never reached the carrier) stays Pending
// on the booking, but the carrier doesn't have it: for a hold it is a booking not sent yet (the pre-release audit of 2026-12-03;
// it used to count as sent, so its space never expired). The status the hold rules read, in JavaScript and in SQL.
const holdStatus = (status, lastResponseStatus) => (status === "Pending" && lastResponseStatus === "send_failed" ? "Created" : status);
const holdStatusSql = (cb = "cb") =>
  `CASE WHEN ${cb}.status = 'Pending' AND COALESCE(${cb}.last_response_status, '') = 'send_failed' THEN 'Created' ELSE ${cb}.status END`;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = v => { const d = String(v || "").slice(0, 10); return ISO_DAY.test(d) ? d : ""; };
function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const todayIso = () => new Date().toISOString().slice(0, 10);

// The rule a configuration applies: CargoDesk's fixed one, or its own when switched on.
function ruleOf(alloc) {
  if (!alloc || !alloc.hold_own_rule) return { own: false, holdDays: HOLD_DAYS, cutoffDays: CUTOFF_DAYS, action: "release" };
  const n = (v, d) => (Number.isInteger(Number(v)) && v !== null && v !== "" ? Number(v) : d);
  return { own: true, holdDays: n(alloc.hold_days, HOLD_DAYS), cutoffDays: n(alloc.hold_cutoff_days, CUTOFF_DAYS),
    action: alloc.hold_action === "flag" ? "flag" : "release" };
}

// The last day a hold covers: it ends at the start of this day. '' when nothing was taken.
function holdUntil({ takenAt, etd }, rule) {
  const taken = dayOf(takenAt);
  if (!taken) return "";
  let until = addDays(taken, rule.holdDays);
  const departure = dayOf(etd);
  if (departure) {
    // The cut-off before departure never ends a hold before the day after it was taken.
    const cutoff = addDays(departure, -rule.cutoffDays);
    const floor = addDays(taken, 1);
    const capped = cutoff < floor ? floor : cutoff;
    if (capped < until) until = capped;
  }
  return until;
}

// A configuration form's hold fields → { value } or { error }. Off means the fixed rule; its own days are kept
// only while it is on.
function validateRule(body) {
  const b = body || {};
  const own = b.holdOwnRule === true || b.holdOwnRule === "true" || b.holdOwnRule === 1;
  if (!own) return { value: { own: false, holdDays: null, cutoffDays: null, action: "release" } };
  const int = (v, label) => {
    const n = Number(v);
    if (v === "" || v == null || !Number.isInteger(n) || n < 0 || n > MAX_DAYS) return { error: `${label} must be a whole number of days from 0 to ${MAX_DAYS}` };
    return { n };
  };
  const h = int(b.holdDays, "Hold for"); if (h.error) return h;
  const c = int(b.holdCutoffDays, "End before departure"); if (c.error) return c;
  const action = b.holdAction == null || b.holdAction === "" ? "release" : String(b.holdAction);
  if (!ACTIONS.includes(action)) return { error: "When a hold ends must be release or flag" };
  return { value: { own: true, holdDays: h.n, cutoffDays: c.n, action } };
}

// A shipment's hold, from its row (allocation_id, status, etd, space_taken_at, space_hold_outcome,
// space_hold_ended_at), its booking's status and its configuration's rule.
//   state: none | sent | held | released | flagged
function stateOf(s, bookingStatus, rule, today = todayIso()) {
  if (!s || !s.allocation_id || s.status === "Cancelled") return { state: "none" };
  if (SENT.includes(bookingStatus)) return { state: "sent" };
  if (!holdable(bookingStatus)) return { state: "none" }; // Rejected / Cancelled booking: counts nowhere
  const until = holdUntil({ takenAt: s.space_taken_at, etd: s.etd }, rule);
  const outcome = s.space_hold_outcome || "";
  if (outcome === "released" || outcome === "flagged")
    return { state: outcome, until, endedAt: s.space_hold_ended_at || "" };
  const daysLeft = until ? Math.round((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000) : null;
  return { state: "held", until, daysLeft, due: !!until && until <= today };
}

// SQL: the rows a space configuration counts. `s` = shipments, `cb` = carrier_bookings (LEFT JOINed).
// A released hold counts again the moment its booking request goes to the carrier, whatever the sweep did.
const countsSql = (s = "s", cb = "cb") =>
  `NOT (COALESCE(${s}.space_hold_outcome, '') = 'released' AND COALESCE(${holdStatusSql(cb)}, '') IN ('', 'Created'))`;
// The same in JavaScript (src/utils/spaceHolds.js is the browser's copy, for the dashboard's counts).
const releasedHold = (outcome, bookingStatus, lastResponseStatus = "") => outcome === "released" && holdable(holdStatus(bookingStatus, lastResponseStatus));

function createSpaceHolds({ query, logEvent, recomputeForAllocation, teuExpr }) {
  const now = () => new Date().toISOString();
  const fmtDay = day => (day ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "");

  async function shipmentTeu(id) {
    const [{ teu }] = await query(`SELECT COALESCE(SUM(${teuExpr("c")}), 0) AS teu FROM containers c WHERE c.shipment_id=$1`, [id]);
    return Number(teu) || 0;
  }
  async function load(id) {
    const [row] = await query(
      `SELECT s.*, ${holdStatusSql("cb")} AS booking_status, a.hold_own_rule, a.hold_days, a.hold_cutoff_days, a.hold_action,
              a.contract_number AS alloc_contract_number, a.space_basis AS alloc_space_basis
       FROM shipments s LEFT JOIN carrier_bookings cb ON cb.shipment_id=s.id
       LEFT JOIN allocations a ON a.id=s.allocation_id WHERE s.id=$1`, [id]);
    return row || null;
  }

  // Record when a shipment took its space: whenever its configuration differs from the one its hold was for
  // (any path that links, changes or clears it — the badge recompute calls this, and the sweep catches up).
  async function sync(id, row = null) {
    const s = row || (await load(id));
    if (!s) return false;
    const alloc = s.allocation_id || "";
    if (alloc === (s.space_hold_allocation_id || "")) return false;
    if (!alloc) {
      await query(`UPDATE shipments SET space_hold_allocation_id='', space_taken_at='', space_hold_outcome='', space_hold_ended_at='' WHERE id=$1`, [id]);
      return true;
    }
    const takenAt = now();
    await query(`UPDATE shipments SET space_hold_allocation_id=$1, space_taken_at=$2, space_hold_outcome='', space_hold_ended_at='' WHERE id=$3`,
      [alloc, takenAt, id]);
    if (holdable(s.booking_status) && s.status !== "Cancelled") {
      const until = holdUntil({ takenAt, etd: s.etd }, ruleOf(s));
      await logEvent(id, "SPACE_HOLD_SET", "allocation_id", null, alloc,
        JSON.stringify({ until, allocationId: alloc, contractNumber: s.alloc_contract_number || "",
          note: `Space taken on ${alloc}; held until ${fmtDay(until)} unless the booking request is sent first` }));
    }
    return true;
  }

  // The booking request went to the carrier: a hold that ended counts again.
  async function retake(id) {
    const s = await load(id);
    if (!s || !["released", "flagged"].includes(s.space_hold_outcome || "")) return false;
    if (!SENT.includes(s.booking_status)) return false; // the send failed: the carrier doesn't have it, the hold stays ended
    await query(`UPDATE shipments SET space_hold_outcome='', space_hold_ended_at='' WHERE id=$1`, [id]);
    const teu = await shipmentTeu(id);
    await logEvent(id, "SPACE_HOLD_RETAKEN", "allocation_id", s.space_hold_outcome, "sent",
      JSON.stringify({ teu, allocationId: s.allocation_id, note: `Booking request sent; ${teu} TEU count again on ${s.allocation_id}` }));
    if (s.allocation_id) await recomputeForAllocation(s.allocation_id);
    return true;
  }

  // The hourly sweep: record takes the screens missed, bring back holds whose request was sent, and end the holds
  // that are due. Leaves Completed, Cancelled and imported shipments alone. `shipmentIds` narrows it (tests).
  async function sweep({ today = todayIso(), shipmentIds = null } = {}) {
    const only = Array.isArray(shipmentIds) && shipmentIds.length ? shipmentIds : null;
    const rows = await query(
      `SELECT s.*, ${holdStatusSql("cb")} AS booking_status, a.hold_own_rule, a.hold_days, a.hold_cutoff_days, a.hold_action,
              a.contract_number AS alloc_contract_number
       FROM shipments s LEFT JOIN carrier_bookings cb ON cb.shipment_id=s.id
       LEFT JOIN allocations a ON a.id=s.allocation_id
       WHERE (COALESCE(s.allocation_id, '') <> '' OR COALESCE(s.space_hold_allocation_id, '') <> '')
         AND COALESCE(s.status, '') NOT IN ('Cancelled', 'Completed') AND COALESCE(s.imported_from, '') = ''
         ${only ? "AND s.id = ANY($1)" : ""}`, only ? [only] : []);
    const result = { synced: 0, retaken: 0, released: 0, flagged: 0 };
    const pools = new Set();
    for (const r of rows) {
      if (await sync(r.id, r)) { result.synced++; continue; } // a fresh take starts its own hold
      if (!r.allocation_id) continue;
      if (SENT.includes(r.booking_status) && ["released", "flagged"].includes(r.space_hold_outcome || "")) {
        if (await retake(r.id)) result.retaken++;
        continue;
      }
      const st = stateOf(r, r.booking_status, ruleOf(r), today);
      if (st.state !== "held" || !st.due) continue;
      const rule = ruleOf(r);
      const outcome = rule.action === "flag" ? "flagged" : "released";
      const endedAt = now();
      // Claim it (TKT-OBCQH7's rule): only the run that flips it from '' logs it.
      const claimed = await query(
        `UPDATE shipments SET space_hold_outcome=$1, space_hold_ended_at=$2 WHERE id=$3 AND COALESCE(space_hold_outcome, '')='' RETURNING id`,
        [outcome, endedAt, r.id]);
      if (!claimed.length) continue;
      const teu = await shipmentTeu(r.id);
      const reason = rule.own ? `this configuration's own rule (${rule.holdDays} days, ${rule.cutoffDays} before departure)`
        : `not sent in ${HOLD_DAYS} days, or ${CUTOFF_DAYS} days before departure`;
      await logEvent(r.id, "SPACE_HOLD_ENDED", "allocation_id", "held", outcome,
        JSON.stringify({ teu, until: st.until, outcome, allocationId: r.allocation_id, own: rule.own,
          note: outcome === "released"
            ? `${teu} TEU released from ${r.allocation_id}: the booking request wasn't sent by ${fmtDay(st.until)} (${reason})`
            : `Hold ended ${fmtDay(st.until)}; flagged only, ${teu} TEU still count on ${r.allocation_id} (${reason})` }));
      result[outcome]++;
      pools.add(r.allocation_id);
    }
    for (const id of pools) await recomputeForAllocation(id);
    return result;
  }

  // A shipment's hold for its screens (Contracts & Schedules' space panel).
  async function view(id) {
    const s = await load(id);
    if (!s) return null;
    const rule = ruleOf(s);
    const st = stateOf(s, s.booking_status, rule);
    return { ...st, takenAt: s.space_taken_at || "", allocationId: s.allocation_id || "", rule,
      teu: st.state === "none" ? 0 : await shipmentTeu(id) };
  }

  // Holds on these shipments that end within `withinDays` (today included), or ended in the last `recentDays`.
  async function upcoming(rows, { withinDays = 1, recentDays = 2, today = todayIso() } = {}) {
    const out = [];
    const recentFrom = addDays(today, -recentDays);
    for (const s of rows) {
      const st = stateOf(s, s.booking_status, ruleOf(s), today);
      if (st.state === "held" && st.until && st.until <= addDays(today, withinDays)) out.push({ s, ...st });
      else if ((st.state === "released" || st.state === "flagged") && dayOf(st.endedAt) >= recentFrom) out.push({ s, ...st });
    }
    return out;
  }

  // Per configuration: how many of its shipments hold space not sent yet, and the next hold to end.
  async function summaryByAllocation() {
    const rows = await query(
      `SELECT s.id, s.allocation_id, s.status, s.etd, s.space_taken_at, s.space_hold_outcome, s.space_hold_ended_at,
              ${holdStatusSql("cb")} AS booking_status, a.hold_own_rule, a.hold_days, a.hold_cutoff_days, a.hold_action
       FROM shipments s JOIN allocations a ON a.id=s.allocation_id LEFT JOIN carrier_bookings cb ON cb.shipment_id=s.id
       WHERE COALESCE(s.status, '') NOT IN ('Cancelled', 'Completed') AND COALESCE(${holdStatusSql("cb")}, '') IN ('', 'Created')`);
    const map = new Map();
    for (const r of rows) {
      const st = stateOf(r, r.booking_status, ruleOf(r));
      const e = map.get(r.allocation_id) || { held: 0, released: 0, flagged: 0, nextEnds: "" };
      if (st.state === "held") { e.held++; if (st.until && (!e.nextEnds || st.until < e.nextEnds)) e.nextEnds = st.until; }
      else if (st.state === "released") e.released++;
      else if (st.state === "flagged") e.flagged++;
      map.set(r.allocation_id, e);
    }
    return map;
  }

  return { sync, retake, sweep, view, upcoming, summaryByAllocation, load };
}

module.exports = {
  HOLD_DAYS, CUTOFF_DAYS, MAX_DAYS, ACTIONS, SENT,
  holdable, holdStatus, holdStatusSql, addDays, ruleOf, holdUntil, validateRule, stateOf, countsSql, releasedHold, createSpaceHolds,
};
