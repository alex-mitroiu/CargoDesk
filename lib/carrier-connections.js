"use strict";
// Carrier connection errors and health (story TKT-CDKTEN, 2026-12-01, mockup da469eb5; the user's decisions of 1 Dec, all "as
// recommended"). Built once in server.js as ctx.carrierConnections.
//
//   failed({ integ, carrierCode, operation, area, shipmentId, bookingId, user, result, request }) → the record's view | null
//       a failed carrier call (result.failure from the HTTP layer, lib/carrier-integrations/call-errors.js): a new reference,
//       or one more try on the same open failure (same shipment, area, operation and code); the server log line; the
//       connection's health (failing after two in a row: one alert to admins). null when the call didn't reach the carrier's side
//       at all for a reason of CargoDesk's own (no `failure`: a message refused before sending is not a connection error).
//   worked({ integ, carrierCode, operation, area, shipmentId }) — a call that went through: that area's open failures are
//       resolved, the connection is healthy again.
//   openFor(shipmentId, area) → the open failure, as the user sees it (brief), with the connection's known problem
//   lookup(ref) → the full record (admins), live or from the archive
//   recent({ limit }) → the latest failures (admins)
//   health() → every connection with its state; check(key, by) → the active check (sign in, ask for a booking that can't exist)
//   alerts() → the failing connections and the ones that recovered in the last 24 hours (admins' bell)
//   archiveOld({ olderThanDays }) → failures older than 90 days moved to the archive database, kept there for good
//   start() — the timers: the archive move daily, the idle check every 30 minutes.

const callErrors = require("./carrier-integrations/call-errors");
const archive = require("./archive");

const IDLE_MINUTES = 30;          // the user's decision 6
const FAIL_AFTER = 2;             // decision 4: two failures in a row
const TIMEOUT_WAIT_MINUTES = 30;  // decision 3
const OUTAGE_CODES = ["CARRIER-AUTH", "CARRIER-UNREACHABLE"]; // decision 5: actions off during these
const ARCHIVE_AFTER_DAYS = 90;    // the user's rule: archived after 90 days, kept for good
const KIND = "carrier_call_errors";

module.exports = function createCarrierConnections({ query, getCarrierAdapter, dcsaSimulator, configOf, notifyAdmins = null }) {
  const now = () => new Date().toISOString();
  const keyOf = (integ, carrierCode) => integ?.row?.id || `none:${carrierCode || ""}`;
  const labelOf = (integ, carrierCode) => integ?.row?.is_simulator ? "Demo carrier (DCSA, built in)"
    : integ?.adapter?.carrierName ? `${integ.adapter.carrierName} (own API)` : `${integ?.row?.carrier_code || carrierCode || "Carrier"} (DCSA)`;
  const carrierNameOf = (integ, carrierCode) => integ?.adapter?.carrierName || carrierCode || "The carrier";

  async function touchHealth(key, patch) {
    const [h] = await query("SELECT * FROM carrier_connection_health WHERE connection_key=$1", [key]);
    if (!h) {
      await query(`INSERT INTO carrier_connection_health (connection_key, label, carrier_code, adapter_key, state, updated_at) VALUES ($1,$2,$3,$4,'unknown',$5)
        ON CONFLICT (connection_key) DO NOTHING`, [key, patch.label || "", patch.carrierCode || "", patch.adapterKey || "", now()]);
    }
    const [row] = await query("SELECT * FROM carrier_connection_health WHERE connection_key=$1", [key]);
    return row;
  }

  async function failed({ integ, carrierCode, operation, area, shipmentId = null, bookingId = null, user = "", result, request = "" }) {
    const f = result?.failure;
    if (!f) return null;
    const at = now();
    const key = keyOf(integ, carrierCode);
    const adapterKey = integ?.row?.adapter_key || "";
    const answer = result.raw === undefined || result.raw === null ? "" : (typeof result.raw === "string" ? result.raw : JSON.stringify(result.raw)).slice(0, 4000);
    const waitUntil = operation === "booking-request" && f.received === "maybe" ? new Date(Date.now() + TIMEOUT_WAIT_MINUTES * 60000).toISOString() : null;
    // The same failure again on the same thing (a status check every 15 minutes): one more try on the same reference.
    const [same] = shipmentId ? await query(`SELECT * FROM carrier_call_errors WHERE shipment_id=$1 AND area=$2 AND operation=$3 AND code=$4 AND resolved_at IS NULL
      ORDER BY at DESC LIMIT 1`, [shipmentId, area, operation, f.code])
      : await query(`SELECT * FROM carrier_call_errors WHERE shipment_id IS NULL AND connection_key=$1 AND operation=$2 AND code=$3 AND resolved_at IS NULL
      ORDER BY at DESC LIMIT 1`, [key, operation, f.code]);
    let ref;
    if (same) {
      ref = same.ref;
      await query("UPDATE carrier_call_errors SET tries=tries+1, last_try_at=$1, words=$2, http_status=$3, ms=$4, answer=$5 WHERE ref=$6",
        [at, f.words || "", f.httpStatus, f.ms, answer, ref]);
    } else {
      for (let i = 0; i < 5; i++) {
        ref = callErrors.newReference();
        const ins = await query(`INSERT INTO carrier_call_errors (ref, at, code, received, carrier_code, connection_key, adapter_key, operation, area, shipment_id,
          booking_id, user_name, http_status, words, network_code, ms, stage, request, answer, last_try_at, wait_until)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$2,$20) ON CONFLICT (ref) DO NOTHING RETURNING ref`,
          [ref, at, f.code, f.received, carrierCode || "", key, adapterKey, operation, area, shipmentId, bookingId, user || "", f.httpStatus,
           f.words || "", f.networkCode || "", f.ms, f.stage || "", String(request || "").slice(0, 500), answer, waitUntil]);
        if (ins.length) break;
      }
    }
    console.error(callErrors.logLine({ ref, at, code: f.code, carrierCode, adapterKey, operation, shipmentId, httpStatus: f.httpStatus, ms: f.ms, words: f.words }));

    // The connection's health.
    const h = await touchHealth(key, { label: labelOf(integ, carrierCode), carrierCode, adapterKey });
    const failures = (h?.consecutive_failures || 0) + 1;
    const turnsFailing = failures >= FAIL_AFTER && h?.state !== "failing";
    await query(`UPDATE carrier_connection_health SET consecutive_failures=$1, last_failure_at=$2, last_failure_code=$3, last_failure_ref=$4,
      state=CASE WHEN $1::int >= $5::int THEN 'failing' ELSE state END, failing_since=CASE WHEN $1::int >= $5::int AND state <> 'failing' THEN $2 ELSE failing_since END,
      last_checked_at=$2, last_checked_by=$6, label=$7, carrier_code=COALESCE(NULLIF($8,''), carrier_code), adapter_key=COALESCE(NULLIF($9,''), adapter_key), updated_at=$2
      WHERE connection_key=$10`,
      [failures, at, f.code, ref, FAIL_AFTER, operation === "health-check" ? "check" : "call", labelOf(integ, carrierCode), carrierCode || "", adapterKey, key]);
    if (turnsFailing && notifyAdmins) await notifyAdmins({ key, label: labelOf(integ, carrierCode), code: f.code, ref, since: at }).catch(() => null);
    const [row] = await query("SELECT * FROM carrier_call_errors WHERE ref=$1", [ref]);
    return viewOf(row, { carrier: carrierNameOf(integ, carrierCode) });
  }

  async function worked({ integ, carrierCode, operation, area, shipmentId = null }) {
    const at = now();
    if (shipmentId) await query(`UPDATE carrier_call_errors SET resolved_at=$1, resolved_how=$2 WHERE shipment_id=$3 AND area=$4 AND resolved_at IS NULL`,
      [at, `${operation} worked`, shipmentId, area]);
    const key = keyOf(integ, carrierCode);
    if (operation === "health-check") await query(`UPDATE carrier_call_errors SET resolved_at=$1, resolved_how='the check worked' WHERE shipment_id IS NULL AND connection_key=$2 AND resolved_at IS NULL`, [at, key]);
    const h = await touchHealth(key, { label: labelOf(integ, carrierCode), carrierCode, adapterKey: integ?.row?.adapter_key || "" });
    await query(`UPDATE carrier_connection_health SET state='ok', consecutive_failures=0, last_success_at=$1, last_success_op=$2, last_checked_at=$1, last_checked_by=$3,
      recovered_at=CASE WHEN state='failing' THEN $1 ELSE recovered_at END, failing_since=CASE WHEN state='failing' THEN NULL ELSE failing_since END, updated_at=$1
      WHERE connection_key=$4`, [at, operation, operation === "health-check" ? "check" : "call", key]);
    return h;
  }

  // What the user sees (the brief): never the request or the carrier's whole answer; the carrier's own words only where they
  // tell the user what to correct (a refusal) or what was wrong with the answer.
  function viewOf(r, { carrier } = {}) {
    if (!r) return null;
    const d = callErrors.describe(r.code, { carrier: carrier || r.carrier_code || "The carrier", operation: r.operation });
    return { ref: r.ref, code: r.code, at: r.at, lastTryAt: r.last_try_at || r.at, tries: r.tries || 1, operation: r.operation, area: r.area,
      title: d.title, brief: d.brief, fix: d.fix, received: r.received || d.received, httpStatus: r.http_status || null,
      words: ["CARRIER-REFUSED", "CARRIER-BAD-ANSWER", "CARRIER-AUTH"].includes(r.code) ? r.words || "" : (r.code === "CARRIER-UNREACHABLE" ? r.network_code || r.words || "" : ""),
      waitUntil: r.wait_until || null, resolvedAt: r.resolved_at || null, connectionKey: r.connection_key };
  }

  async function knownProblem(key) {
    const [h] = await query("SELECT * FROM carrier_connection_health WHERE connection_key=$1", [key]);
    if (!h || h.state !== "failing") return null;
    const [n] = await query(`SELECT COUNT(DISTINCT shipment_id)::int AS n FROM carrier_call_errors WHERE connection_key=$1 AND resolved_at IS NULL AND shipment_id IS NOT NULL`, [key]);
    return { since: h.failing_since, code: h.last_failure_code, bookingsAffected: n?.n || 0, adminToldAt: h.failing_since, outage: OUTAGE_CODES.includes(h.last_failure_code) };
  }

  async function openFor(shipmentId, area, { carrierName = "" } = {}) {
    const [r] = await query(`SELECT * FROM carrier_call_errors WHERE shipment_id=$1 AND area=$2 AND resolved_at IS NULL ORDER BY COALESCE(last_try_at, at) DESC LIMIT 1`, [shipmentId, area]);
    if (!r) return null;
    return { ...viewOf(r, { carrier: carrierName }), known: await knownProblem(r.connection_key) };
  }

  const full = r => ({ ...viewOf(r), carrierCode: r.carrier_code, connectionKey: r.connection_key, adapterKey: r.adapter_key, shipmentId: r.shipment_id,
    bookingId: r.booking_id, userName: r.user_name, networkCode: r.network_code, ms: r.ms, stage: r.stage, request: r.request, answer: r.answer,
    carrierWords: r.words, resolvedHow: r.resolved_how,
    logLine: callErrors.logLine({ ref: r.ref, at: r.at, code: r.code, carrierCode: r.carrier_code, adapterKey: r.adapter_key, operation: r.operation,
      shipmentId: r.shipment_id, httpStatus: r.http_status, ms: r.ms, words: r.words }) });

  async function lookup(ref) {
    const id = String(ref || "").trim().toUpperCase();
    if (!/^CE-[A-Z0-9]{6}$/.test(id)) return null;
    const [r] = await query("SELECT * FROM carrier_call_errors WHERE ref=$1", [id]);
    if (r) return { ...full(r), archived: false };
    const a = await archive.get(KIND, id).catch(() => null);
    return a ? { ...full(a), archived: true, archivedAt: a.archivedAt } : null;
  }
  async function recent({ limit = 50 } = {}) {
    return (await query("SELECT * FROM carrier_call_errors ORDER BY COALESCE(last_try_at, at) DESC LIMIT $1", [Math.min(200, Math.max(1, Number(limit) || 50))])).map(full);
  }

  // Every connection: each carrier integration, and the built-in demo carrier while it's allowed.
  async function connections() {
    const rows = await query("SELECT * FROM carrier_integrations ORDER BY carrier_code");
    const out = rows.map(row => {
      const adapter = getCarrierAdapter(row.adapter_key);
      return { key: row.id, label: adapter?.carrierName ? `${adapter.carrierName} (own API)` : `${row.carrier_code} (DCSA)`, carrierCode: row.carrier_code,
        adapterKey: row.adapter_key, active: !!row.is_active, notes: row.notes || "", integ: adapter ? { row, adapter, config: configOf(row) } : null };
    });
    if (await dcsaSimulator.allowed()) {
      const sim = dcsaSimulator.integration("", "booking");
      const adapter = sim ? getCarrierAdapter(sim.row.adapter_key) : null;
      if (adapter) out.push({ key: sim.row.id, label: "Demo carrier (DCSA, built in)", carrierCode: "", adapterKey: sim.row.adapter_key, active: true, demo: true,
        integ: { ...sim, adapter } });
    }
    return out;
  }
  async function health() {
    const list = await connections();
    const hs = new Map((await query("SELECT * FROM carrier_connection_health")).map(h => [h.connection_key, h]));
    return list.map(c => {
      const h = hs.get(c.key) || {};
      return { key: c.key, label: c.label, carrierCode: c.carrierCode, adapterKey: c.adapterKey, active: c.active, demo: !!c.demo,
        state: c.active ? (h.state || "unknown") : "off", consecutiveFailures: h.consecutive_failures || 0, failingSince: h.failing_since || null,
        lastSuccessAt: h.last_success_at || null, lastSuccessOp: h.last_success_op || "", lastFailureAt: h.last_failure_at || null,
        lastFailureCode: h.last_failure_code || "", lastFailureRef: h.last_failure_ref || "", lastCheckedAt: h.last_checked_at || null,
        lastCheckedBy: h.last_checked_by || "", recoveredAt: h.recovered_at || null };
    });
  }
  // The active check: sign in, then ask for a booking that can't exist; "not found" proves CargoDesk reaches the carrier, signed in.
  async function check(key, by = "") {
    const c = (await connections()).find(x => x.key === key);
    if (!c) return { ok: false, error: "No such connection" };
    if (!c.integ?.adapter?.healthCheck) return { ok: false, error: "This connector has no check" };
    const result = await c.integ.adapter.healthCheck(c.integ.config);
    if (result.ok) { await worked({ integ: c.integ, carrierCode: c.carrierCode, operation: "health-check", area: "health" }); return { ok: true, message: "Signed in and reached: the carrier answered \"not found\" as expected." }; }
    const rec = await failed({ integ: c.integ, carrierCode: c.carrierCode, operation: "health-check", area: "health", user: by, result,
      request: result.request || "health check" });
    return { ok: false, error: result.error, record: rec };
  }
  async function alerts() {
    const since = new Date(Date.now() - 86400000).toISOString();
    return (await health()).filter(h => h.state === "failing" || (h.recoveredAt && h.recoveredAt >= since))
      .map(h => ({ ...h, kind: h.state === "failing" ? "failing" : "recovered" }));
  }

  async function archiveOld({ olderThanDays = ARCHIVE_AFTER_DAYS } = {}) {
    // Aged by the last try: a failure still coming back stays live under its reference.
    return archive.move({ kind: KIND, table: "carrier_call_errors", idColumn: "ref", createdColumn: "at", ageColumn: "last_try_at", olderThanDays, query });
  }

  let timers = [];
  function start() {
    const idle = async () => {
      const cutoff = new Date(Date.now() - IDLE_MINUTES * 60000).toISOString();
      for (const h of await health()) {
        if (!h.active) continue;
        const last = [h.lastSuccessAt, h.lastFailureAt].filter(Boolean).sort().pop();
        if (!last || last < cutoff) await check(h.key, "idle check").catch(e => console.error("Carrier connection check:", e.message));
      }
    };
    const arch = () => archiveOld().then(r => { if (r.moved) console.log(`Archive: ${r.moved} carrier connection errors moved (older than ${ARCHIVE_AFTER_DAYS} days)`); })
      .catch(e => console.error("Archive move failed:", e.message));
    timers.push(setTimeout(arch, 10 * 60000), setInterval(arch, 24 * 3600000), setInterval(() => idle().catch(() => null), IDLE_MINUTES * 60000));
    timers.forEach(t => t.unref?.());
  }

  return { failed, worked, openFor, lookup, recent, health, check, alerts, archiveOld, start, viewOf, knownProblem,
    OUTAGE_CODES, TIMEOUT_WAIT_MINUTES, CODES: callErrors.CODES };
};
