"use strict";
// Dependants (validation phase 5, TKT-YQA22N, epic TKT-H2C02L; plan ~/.claude/plans/cargodesk-validation-constant.md design 5;
// ARCHITECTURE.md §8.74). A shipment's problems under today's rules (ctx.shipmentProblems: the check on open, phase 4) are kept in
// validation_issues with what caused them, so a shipment nobody opens isn't left broken unseen:
//   - a change to something shipments rely on (lib/validation/dependencies.js: an office deactivated, a Charge Codes list change,
//     a carrier's times) re-checks them in the background and raises or clears their problems;
//   - opening a shipment (the check) and saving one that has open problems keep them current;
//   - an hourly re-check catches what no change reported. Its first run, and the first after the rules change (RULES_VERSION),
//     is the baseline: what it finds was already there, so the bell leaves it out.
// The fix happens on screen, at the field (design 3); the shipment header's count and the bell's "Needs a fix" only point there.
// Built once as ctx.validationIssues (server.js). One background queue: jobs run one at a time, a shipment queued twice once.

const { DEPENDENCIES, dependantsOf } = require("./dependencies");

// Change this when a rule is added or changed (lib/validation/*.js, lib/route-rules.js): the next hourly re-check is then a new
// baseline, so the problems a new rule finds on old shipments don't flood the bell.
const RULES_VERSION = "2026-12-19.1";
const VERSION_KEY = "validation_issues_rules";
const HOUR = 60 * 60 * 1000;

const keyOf = p => `${p.field || ""}:${p.rule || ""}:${p.legIndex ?? ""}`;
// The causes the bell shows: a change elsewhere, or the hourly re-check after the baseline. Not the baseline itself, nor a person
// opening or saving the shipment (they are on its page).
const BELL_KINDS = new Set([...Object.keys(DEPENDENCIES), "sweep"]);
const QUIET_KINDS = new Set(["baseline", "open", "save"]);
const parse = s => { try { return JSON.parse(s || "{}"); } catch { return {}; } };

module.exports = function createValidationIssues(ctx) {
  const { query } = ctx;
  const now = () => new Date().toISOString();
  const newId = () => `VI-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  // Raises the problems not kept yet and clears the kept ones no longer there (their rows stay, cleared). → { raised, cleared, open }
  // A problem first kept because someone opened or saved the shipment takes the cause of a dependency whose rules explain it when
  // that dependency's re-check gets to it (the pre-release audit of 0.91.24, A3: opening the shipment in the seconds between an
  // office being deactivated and the background re-check kept its problem as "opened", so it never reached the bell).
  async function sync(shipmentId, problems = [], cause = {}) {
    const at = now(), c = JSON.stringify({ ...cause, at }), kind = cause.kind || "";
    const explains = rule => !!DEPENDENCIES[kind]?.rules.includes(rule);
    const open = await query("SELECT id, issue_key, message, page, cause_kind FROM validation_issues WHERE record_type='shipment' AND record_id=$1 AND cleared_at IS NULL", [shipmentId]);
    const have = new Map(open.map(r => [r.issue_key, r]));
    const want = new Map(problems.map(p => [keyOf(p), p]));
    let raised = 0, cleared = 0;
    for (const [key, p] of want) {
      const had = have.get(key);
      if (had) {
        if (had.message !== (p.message || "") || had.page !== (p.page || ""))
          await query("UPDATE validation_issues SET message=$1, page=$2 WHERE id=$3", [p.message || "", p.page || "", had.id]);
        if (QUIET_KINDS.has(had.cause_kind) && had.cause_kind !== "baseline" && explains(p.rule))
          await query("UPDATE validation_issues SET cause=$1, cause_kind=$2 WHERE id=$3", [c, kind, had.id]);
        continue;
      }
      const r = await query(`INSERT INTO validation_issues (id, record_type, record_id, issue_key, field, rule, page, message, cause, cause_kind, raised_at)
        VALUES ($1, 'shipment', $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT DO NOTHING RETURNING id`,
        [newId(), shipmentId, key, p.field || "", p.rule || "", p.page || "", p.message || "", c, kind, at]);
      if (r.length) raised++;
    }
    for (const [key, had] of have) if (!want.has(key)) {
      await query("UPDATE validation_issues SET cleared_at=$1, cleared_cause=$2 WHERE id=$3 AND cleared_at IS NULL", [at, c, had.id]);
      cleared++;
    }
    return { raised, cleared, open: want.size };
  }

  // One shipment checked again and its problems synced. A deleted shipment clears everything it had; a locked one has none.
  async function recheck(shipmentId, cause = {}) {
    const found = ctx.shipmentProblems ? await ctx.shipmentProblems(shipmentId) : null;
    return sync(shipmentId, found ? found.problems : [], cause);
  }

  // ── The background queue ─────────────────────────────────────────────────────────────────────────────────────────────────
  // A shutdown stops it (stop + drain, server.js gracefulShutdown) before the database closes: jobs not started are dropped and the
  // re-check stops between two shipments (the pre-release audit of 0.91.24, A2: the database could close under it).
  let tail = Promise.resolve(), stopping = false;
  const queued = new Set();
  const enqueue = fn => { tail = tail.then(() => (stopping ? undefined : fn())).catch(e => console.error(`[validation-issues] ${e.message}`)); return tail; };
  function recheckLater(ids, cause = {}) {
    for (const id of ids) {
      if (!id || queued.has(id)) continue;
      queued.add(id);
      enqueue(async () => { queued.delete(id); await recheck(id, cause); });
    }
    return ids.length;
  }
  // The check on open already has the problems: kept without checking again.
  const syncLater = (shipmentId, problems, cause) => { enqueue(() => sync(shipmentId, problems, cause)); };
  // Something shipments rely on changed (DEPENDENCIES): its dependants re-checked. cause: { key, label, text, by }.
  const dependantsChanged = (kind, key, cause = {}) => {
    enqueue(async () => recheckLater(await dependantsOf(query, kind, key), { kind, ...cause }));
  };
  // After a save on the shipment (server.js, any successful write under /api/shipments/:id): only one with open problems can
  // change (a save can't add one, lib/validation/shipment.js saveVerdict), so only that one is checked again.
  const afterSave = (shipmentId, by = "") => {
    enqueue(async () => {
      const [o] = await query("SELECT 1 AS x FROM validation_issues WHERE record_type='shipment' AND record_id=$1 AND cleared_at IS NULL LIMIT 1", [shipmentId]);
      if (o) await recheck(shipmentId, { kind: "save", by });
    });
  };
  const idle = () => tail;

  // ── The hourly re-check ──────────────────────────────────────────────────────────────────────────────────────────────────
  // Every open shipment checked again, one at a time. The first run, and the first after RULES_VERSION changes, is the baseline.
  async function sweep({ by = "" } = {}) {
    const [v] = await query("SELECT value FROM app_settings WHERE key=$1", [VERSION_KEY]);
    const baseline = v?.value !== RULES_VERSION;
    const cause = baseline ? { kind: "baseline", text: "Already there when the re-check first ran", by } : { kind: "sweep", text: "Found by the hourly re-check", by };
    const ids = (await query("SELECT id FROM shipments WHERE COALESCE(status, '') NOT IN ('Completed', 'Cancelled') ORDER BY id")).map(r => r.id);
    // Shipments closed (or deleted) since keep no open problems.
    const stale = (await query(`SELECT DISTINCT v.record_id AS id FROM validation_issues v LEFT JOIN shipments s ON s.id = v.record_id
      WHERE v.record_type='shipment' AND v.cleared_at IS NULL AND (s.id IS NULL OR COALESCE(s.status, '') IN ('Completed', 'Cancelled'))`)).map(r => r.id);
    let raised = 0, cleared = 0;
    for (const id of [...ids, ...stale]) {
      if (stopping) return { baseline, checked: 0, raised, cleared, stopped: true };
      const r = await recheck(id, cause); raised += r.raised; cleared += r.cleared;
    }
    if (baseline) await query("INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [VERSION_KEY, RULES_VERSION]);
    return { baseline, checked: ids.length + stale.length, raised, cleared };
  }
  // The admins' "now": on the queue, so it never runs beside a queued job on the same shipment.
  const sweepNow = opts => enqueue(() => sweep(opts));
  const sweepLater = () => enqueue(() => sweep().then(r => { if (r.raised || r.cleared) console.log(`[validation-issues] ${r.baseline ? "baseline" : "re-check"}: ${r.checked} checked, ${r.raised} raised, ${r.cleared} cleared`); }));
  let timer = null;
  // Started with the server; not under NODE_ENV=test (the tests run a re-check through the admin route when they need one).
  function start() {
    if (process.env.NODE_ENV === "test" || timer) return;
    setTimeout(sweepLater, 60 * 1000).unref?.();
    timer = setInterval(sweepLater, HOUR);
    timer.unref?.();
  }
  const stop = () => { stopping = true; if (timer) clearInterval(timer); timer = null; };
  // Waits for the job running now, at most ms.
  const drain = (ms = 5000) => Promise.race([tail, new Promise(r => setTimeout(r, ms).unref?.())]);

  // ── What the screens read ────────────────────────────────────────────────────────────────────────────────────────────────
  const view = r => ({ field: r.field, rule: r.rule, page: r.page, message: r.message, raisedAt: r.raised_at, cause: parse(r.cause) });
  // A shipment's open problems as kept, with their causes.
  async function openFor(shipmentId) {
    return (await query("SELECT * FROM validation_issues WHERE record_type='shipment' AND record_id=$1 AND cleared_at IS NULL ORDER BY raised_at, issue_key", [shipmentId])).map(view);
  }
  // The bell's "Needs a fix": the shipments the user can see with problems a change elsewhere (or the hourly re-check) raised,
  // the newest first. → { total, shipments: [{ shipmentId, count, problems, cause, raisedAt }] } (at most `limit`).
  async function forUser(user, req, { limit = 20 } = {}) {
    // Only the causes the bell shows, read in SQL (A4: it used to read every kept problem, the baseline's hundreds included, on
    // each open browser's minute poll).
    const kinds = [...BELL_KINDS];
    const rows = await query(`SELECT v.* FROM validation_issues v JOIN shipments s ON s.id = v.record_id
      WHERE v.record_type='shipment' AND v.cleared_at IS NULL AND v.cause_kind IN (${kinds.map((_, i) => `$${i + 1}`).join(",")})
        AND COALESCE(s.status, '') NOT IN ('Completed', 'Cancelled') ORDER BY v.raised_at DESC`, kinds);
    if (!rows.length) return { total: 0, shipments: [] };
    const ids = [...new Set(rows.map(r => r.record_id))];
    const shipments = await query(`SELECT * FROM shipments WHERE id IN (${ids.map((_, i) => `$${i + 1}`).join(",")})`, ids);
    const seen = new Set((await ctx.applyShipmentAccessFilter(shipments.map(ctx.mapShipment), user, req)).map(s => s.id));
    const by = new Map();
    for (const r of rows) {
      if (!seen.has(r.record_id)) continue;
      const e = by.get(r.record_id) || { shipmentId: r.record_id, count: 0, problems: [], cause: parse(r.cause), raisedAt: r.raised_at };
      e.count++; e.problems.push(view(r));
      by.set(r.record_id, e);
    }
    const all = [...by.values()];
    return { total: all.length, shipments: all.slice(0, limit) };
  }

  return { sync, recheck, recheckLater, syncLater, dependantsChanged, afterSave, idle, sweep, sweepNow, start, stop, drain, openFor, forUser, RULES_VERSION };
};

Object.assign(module.exports, { keyOf, BELL_KINDS, QUIET_KINDS, RULES_VERSION });
