"use strict";
const express = require("express");
const { query, transaction } = require("./lib/db");
const { readSecret } = require("./lib/dockerSecret");
const { normalizeRoutingLines, droppedRoutingIds, lineProblemsError } = require("./lib/routingLines");

const PORT = process.env.CONTRACT_SERVICE_PORT || 3004;
const SERVICE_SECRET_DEV_DEFAULT = "cargoDesk-dev-contract-service-secret-do-not-use-in-prod";
const SERVICE_SECRET = readSecret("CONTRACT_SERVICE_SECRET", SERVICE_SECRET_DEV_DEFAULT);
if (SERVICE_SECRET === SERVICE_SECRET_DEV_DEFAULT)
  console.warn("⚠  CONTRACT_SERVICE_SECRET not set (checked CONTRACT_SERVICE_SECRET_FILE, then CONTRACT_SERVICE_SECRET) — using insecure dev default. Set it (and the same value in the monolith's own env) before deploying.");

const app = express();

// Crash-safety net — same fix applied to the monolith's server.js after a live stress-test found
// an unhandled route error (a bad enum value, `undefined` bound into a node:sqlite statement)
// kills this entire process, same as any other plain Express 4 app with no error handling. Every
// app.get/post/put/patch/delete handler registered from here on is wrapped so a thrown/rejected
// error reaches next(err) — and the error middleware near app.listen below — instead of crashing.
function wrapAsyncHandler(fn) {
  if (typeof fn !== "function") return fn;
  return (req, res, next) => {
    try {
      const result = fn(req, res, next);
      if (result && typeof result.catch === "function") result.catch(next);
    } catch (e) { next(e); }
  };
}
for (const method of ["get", "post", "put", "patch", "delete"]) {
  const original = app[method].bind(app);
  app[method] = (routePath, ...handlers) => original(routePath, ...handlers.map(wrapAsyncHandler));
}
process.on("unhandledRejection", (reason) => console.error("⚠ Unhandled promise rejection (process kept alive):", reason));
process.on("uncaughtException", (e) => console.error("⚠ Uncaught exception (process kept alive):", e));

app.use(express.json({ limit: "5mb" }));

// A clean stop (2026-12-16; the user: "we are ending up with stale instances again"): Ctrl+C, SIGTERM, or the monolith's
// Shutdown Dev Server (POST /internal/dev/shutdown here: loopback only, never in production; registered before the /internal
// token check, the loopback check is its guard) closes the HTTP server and this service's database before the process exits,
// so its pglite data is never left mid-write and `npm run dev` doesn't leave the service running.
const devStop = { server: null, stopping: false };
async function stopService(why) {
  if (devStop.stopping) return;
  devStop.stopping = true;
  console.log(`⚓  ${why}: closing the database and stopping`);
  await Promise.race([new Promise(r => (devStop.server ? devStop.server.close(r) : r())), new Promise(r => setTimeout(r, 3000))]);
  try { await require("./lib/db").close(); } catch (e) { console.error("Closing the database:", e.message); }
  process.exit(0);
}
if (require.main === module) {
  process.on("SIGINT", () => stopService("SIGINT"));
  process.on("SIGTERM", () => stopService("SIGTERM"));
}
if (process.env.NODE_ENV !== "production") {
  app.post("/internal/dev/shutdown", (req, res) => {
    const ip = req.socket.remoteAddress || "";
    if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(ip)) return res.status(403).end();
    res.json({ ok: true });
    stopService("HTTP /internal/dev/shutdown");
  });
}

const uid = () => Math.random().toString(36).slice(2, 8).toUpperCase();
const ok = (res, data, status = 200) => res.status(status).json(data);
const err = (res, msg, status = 400) => res.status(status).json({ error: msg });

// Straight port of the monolith's contracts/contract_legs/contract_rates/contract_routings
// schema (server.js) — same columns, same `TEXT DEFAULT ''` "unset means blank string, not
// NULL" convention throughout, including the multi-routing routing_id shape. This service does
// NOT own shipments/allocations/linked_ports/entity_events — see the route comments below for
// exactly how each of those three real cross-service dependencies is handled instead of
// silently assumed away.
//
// Migrated to Postgres (ARCHITECTURE.md §13, Phase 4) — no PRAGMA needed (Postgres's
// ON DELETE CASCADE on contract_legs/contract_rates/contract_routings/the two junction tables is
// always enforced natively). dg_allowed, pol_linked_allowed, pod_linked_allowed,
// pol_carrier_haulage, pod_carrier_haulage are now real BOOLEAN columns instead of INTEGER 0/1.
async function initSchema() {
  await query(`
    CREATE TABLE IF NOT EXISTS contracts (
      id               TEXT PRIMARY KEY,
      contract_number  TEXT DEFAULT '',
      contract_ref     TEXT DEFAULT '',
      carrier_code     TEXT DEFAULT '',
      named_account_id TEXT DEFAULT '',
      named_account    TEXT DEFAULT '',
      movement_type    TEXT DEFAULT 'FCL',
      container_types  TEXT DEFAULT '[]',
      dg_allowed       BOOLEAN NOT NULL DEFAULT FALSE,
      imdg_classes     TEXT DEFAULT '[]',
      valid_from       TEXT DEFAULT '',
      valid_to         TEXT DEFAULT '',
      currency         TEXT DEFAULT 'USD',
      status           TEXT DEFAULT 'Active',
      notes            TEXT DEFAULT '',
      created_at       TEXT NOT NULL,
      commodity_types  TEXT DEFAULT ''
    )
  `);
  // Incremental change, post-Postgres-migration — see the monolith's own lib/schema.js comment
  // on the same pattern (Postgres's ADD COLUMN IF NOT EXISTS is natively idempotent, safe on
  // every boot) for why this isn't folded into the CREATE TABLE above.
  await query(`ALTER TABLE contracts ADD COLUMN IF NOT EXISTS commodity_types TEXT DEFAULT ''`);
  // Who signed the contract with the carrier (F1, 2026-11-25; the monolith's lib/schema.js has the same pair): DCSA's
  // serviceContractOwner. The monolith checks the legal entity before passing it on.
  await query(`ALTER TABLE contracts ADD COLUMN IF NOT EXISTS signed_by_branch_id TEXT NOT NULL DEFAULT ''`);
  await query(`ALTER TABLE contracts ADD COLUMN IF NOT EXISTS signed_by_name TEXT NOT NULL DEFAULT ''`);
  await query(`
    CREATE TABLE IF NOT EXISTS contract_legs (
      id                     TEXT PRIMARY KEY,
      contract_id            TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
      leg_order              INTEGER DEFAULT 0,
      pol                    TEXT DEFAULT '',
      pol_name               TEXT DEFAULT '',
      pod                    TEXT DEFAULT '',
      pod_name               TEXT DEFAULT '',
      transit_days           INTEGER DEFAULT 0,
      vessel_service         TEXT DEFAULT '',
      pol_linked_allowed     BOOLEAN NOT NULL DEFAULT FALSE,
      pod_linked_allowed     BOOLEAN NOT NULL DEFAULT FALSE,
      pol_carrier_haulage    BOOLEAN NOT NULL DEFAULT FALSE,
      pod_carrier_haulage    BOOLEAN NOT NULL DEFAULT FALSE,
      pol_haulage_locations  TEXT DEFAULT '',
      pod_haulage_locations  TEXT DEFAULT '',
      pol_loc_type           TEXT DEFAULT 'Terminal',
      pod_loc_type           TEXT DEFAULT 'Terminal',
      routing_id             TEXT DEFAULT ''
    )
  `);
  await query(`CREATE INDEX IF NOT EXISTS idx_contract_legs_contract ON contract_legs(contract_id)`);
  // Typed contract legs (2026-11-07, lib/routingLines.js) — same columns and reasons as the monolith's
  // lib/schema.js: the type defaults to '' so a row stored before typed legs is converted on startup.
  await query(`ALTER TABLE contract_legs ADD COLUMN IF NOT EXISTS leg_type TEXT DEFAULT ''`);
  await query(`ALTER TABLE contract_legs ADD COLUMN IF NOT EXISTS movement_by TEXT DEFAULT ''`);

  await query(`
    CREATE TABLE IF NOT EXISTS contract_rates (
      id             TEXT PRIMARY KEY,
      contract_id    TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
      service_code   TEXT DEFAULT '',
      description    TEXT DEFAULT '',
      amount         REAL DEFAULT 0,
      currency       TEXT DEFAULT 'USD',
      amount_usd     REAL DEFAULT 0,
      unit           TEXT DEFAULT 'per_container',
      container_type TEXT DEFAULT '',
      sort_order     INTEGER DEFAULT 0,
      notes          TEXT DEFAULT '',
      valid_from     TEXT DEFAULT '',
      valid_to       TEXT DEFAULT '',
      routing_id     TEXT DEFAULT ''
    )
  `);
  await query(`ALTER TABLE contract_rates ADD COLUMN IF NOT EXISTS applies_to TEXT NOT NULL DEFAULT ''`);
  await query(`CREATE INDEX IF NOT EXISTS idx_contract_rates_contract ON contract_rates(contract_id)`);

  await query(`
    CREATE TABLE IF NOT EXISTS contract_routings (
      id           TEXT PRIMARY KEY,
      contract_id  TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
      name         TEXT DEFAULT '',
      sort_order   INTEGER DEFAULT 0,
      transit_days INTEGER DEFAULT 0,
      notes        TEXT DEFAULT '',
      created_at   TEXT NOT NULL
    )
  `);
  await query(`CREATE INDEX IF NOT EXISTS idx_contract_routings_contract ON contract_routings(contract_id)`);

  // container_types/imdg_classes junction tables (TKT-5YYLNT) — mirrors the monolith's own
  // server.js migration exactly. The contracts.container_types/imdg_classes columns above stay
  // in the schema (unused, frozen) rather than being dropped, same as the monolith side.
  await query(`
    CREATE TABLE IF NOT EXISTS contract_container_types (
      id             TEXT PRIMARY KEY,
      contract_id    TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
      container_type TEXT NOT NULL
    )
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS contract_imdg_classes (
      id             TEXT PRIMARY KEY,
      contract_id    TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
      imdg_class     TEXT NOT NULL
    )
  `);
  await query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_contract_container_types_uniq ON contract_container_types(contract_id, container_type)`);
  await query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_contract_imdg_classes_uniq ON contract_imdg_classes(contract_id, imdg_class)`);
}

// One-time backfill from the legacy JSON columns into the new junction tables — idempotent
// (ON CONFLICT DO NOTHING against the unique index), same shape as the monolith's own
// backfillContractArrayFields(). Called once after initSchema() resolves (require.main block
// below), not at module load — the tables must exist first, and schema creation is now async.
async function backfillContractArrayFields() {
  const rows = await query("SELECT id, container_types, imdg_classes FROM contracts");
  for (const r of rows) {
    let types = [], classes = [];
    try { types = JSON.parse(r.container_types || "[]"); } catch { /* malformed legacy value, skip */ }
    try { classes = JSON.parse(r.imdg_classes || "[]"); } catch { /* malformed legacy value, skip */ }
    for (const t of types) if (t) await query("INSERT INTO contract_container_types (id, contract_id, container_type) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [`CCT-${uid()}`, r.id, t]);
    for (const c of classes) if (c) await query("INSERT INTO contract_imdg_classes (id, contract_id, imdg_class) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [`CIC-${uid()}`, r.id, c]);
  }
}

// ─── Mappers (duplicated from lib/mappers.js — see dockerSecret.js's own comment on why) ───────

const mapContract = r => ({
  id: r.id, contractNumber: r.contract_number, contractRef: r.contract_ref || "",
  carrierCode: r.carrier_code, namedAccountId: r.named_account_id, namedAccount: r.named_account,
  movementType: r.movement_type, containerTypes: JSON.parse(r.container_types || "[]"),
  commodityTypes: r.commodity_types || "",
  dgAllowed: r.dg_allowed, imdgClasses: JSON.parse(r.imdg_classes || "[]"),
  validFrom: r.valid_from, validTo: r.valid_to, currency: r.currency, status: r.status,
  notes: r.notes, createdAt: r.created_at,
  signedByBranchId: r.signed_by_branch_id || "", signedByName: r.signed_by_name || "",
});
// polLinkedAllowed/podLinkedAllowed/polCarrierHaulage/podCarrierHaulage read via `!!` rather than
// `=== 1` — a real bug this migration would otherwise introduce silently: `true === 1` is
// `false`, so a straight port of the old SQLite-integer equality check would have made every one
// of these four fields always read as false once the underlying column became a real BOOLEAN.
const mapLeg = r => ({
  id: r.id, contractId: r.contract_id, routingId: r.routing_id || "", legOrder: r.leg_order,
  pol: r.pol, polName: r.pol_name, pod: r.pod, podName: r.pod_name,
  transitDays: r.transit_days, vesselService: r.vessel_service,
  polLinkedAllowed: !!r.pol_linked_allowed, podLinkedAllowed: !!r.pod_linked_allowed,
  polCarrierHaulage: !!r.pol_carrier_haulage, podCarrierHaulage: !!r.pod_carrier_haulage,
  polHaulageLocations: r.pol_haulage_locations || "", podHaulageLocations: r.pod_haulage_locations || "",
  polLocType: r.pol_loc_type || (r.pol_carrier_haulage ? "Door" : "Terminal"),
  podLocType: r.pod_loc_type || (r.pod_carrier_haulage ? "Door" : "Terminal"),
  legType: r.leg_type || "", movementBy: r.movement_by || "",
});
const mapRate = r => ({
  id: r.id, contractId: r.contract_id, routingId: r.routing_id || "", serviceCode: r.service_code,
  description: r.description, amount: r.amount, currency: r.currency, amountUsd: r.amount_usd,
  unit: r.unit, containerType: r.container_type, sortOrder: r.sort_order, notes: r.notes,
  validFrom: r.valid_from || "", validTo: r.valid_to || "",
  // Where the row applies (S10a, the monolith's ARCHITECTURE.md §8.72): '' every container, 'reefer', 'dg'.
  appliesTo: r.applies_to || "",
});
const mapContractRouting = r => ({
  id: r.id, contractId: r.contract_id, name: r.name || "", sortOrder: r.sort_order,
  transitDays: r.transit_days, notes: r.notes || "", createdAt: r.created_at,
});

// ─── FX rates (frankfurter.app) — self-contained copy of the monolith's own getFxRates/toUsd ──
// The monolith's version reads its refresh interval from app_settings (admin-configurable); this
// service has no such settings store, so it uses a fixed 24h cache — a reasonable first-pass
// simplification (see the plan's own "Explicitly out of scope" list), not a behavior this
// service's callers depend on matching the monolith's interval exactly.
let fxCache = { rates: {}, ts: 0 };
async function getFxRates() {
  if (Date.now() - fxCache.ts < 86400000 && Object.keys(fxCache.rates).length) return fxCache.rates;
  try {
    const r = await fetch("https://api.frankfurter.app/latest?from=USD");
    const d = await r.json();
    fxCache = { rates: d.rates || {}, ts: Date.now() };
  } catch (e) { console.warn("FX fetch failed:", e.message); }
  return fxCache.rates;
}
function roundCents(n) { return Number(Math.round(Number(n + "e2")) + "e-2"); }
// Pegged to the dollar, not in the ECB-based feed (the monolith's PEGGED_PER_USD, 2026-12-13): units per USD.
const PEGGED_PER_USD = { AED: 3.6725, SAR: 3.75, QAR: 3.64, OMR: 0.3845, BHD: 0.376, JOD: 0.709 };
async function toUsd(amount, currency) {
  if (!currency || currency === "USD") return roundCents(amount);
  const rates = await getFxRates();
  const rate = rates[currency] || PEGGED_PER_USD[currency];
  return rate ? roundCents(amount / rate) : roundCents(amount);
}

// ─── Leg matching — ported from server.js's findMatchingContractLegs ───────────────────────────
// One real difference from the monolith original: `linkedPortCodes(code)` there queries
// linked_ports directly (monolith MDM data this service does NOT own). Here it's passed in as a
// plain function built from whatever pairs the caller (routes/contracts.js's remote branch, which
// DOES own that table) supplies on the request — see the /internal/contracts/match route below.
// Defaults to "no linked ports" so a caller that omits it degrades to exact-match only, never a
// crash. Everything else is an unmodified port — critically, the lookup is still keyed off each
// LEG's own pol/pod (linkedPortCodes(leg.pol)/(leg.pod)), not the query's pol/pod, exactly like
// the original — a contract's legs can each have a different port needing its own expansion.
// Unchanged by the Postgres migration — every boolean field it reads is used as a plain truthy
// check, which works identically whether the underlying value is SQLite's 1/0 or a real boolean.
// Typed legs (2026-11-07): the run is walked over SEA legs only, and carrier haulage is judged on the line's
// Pick-up leg right before it and its Delivery leg right after it — place, kind of place and mode, and allowLinked
// (a Lane Steering line allowing linked ports) widens every SEA leg like its own flag. Same rule as the monolith's
// copy (server.js findMatchingContractLegs, agreed 2026-11-05 and 2026-11-07).
const HAULAGE_LEG_TYPES = new Set(["Pick-up", "Delivery"]);
const canonLocType = t => (t === "CY" ? "Container Yard" : t === "GPS Coordinates" ? "Door" : t || "Terminal");
const findMatchingContractLegs = (legs, { pol, pod, needsPolHaulage, needsPodHaulage, pkuLocation = "", delLocation = "",
                                          pkuLocType = "", delLocType = "", pkuMode = "", delMode = "", allowLinked = false, linkedPortCodes = () => [] }) => {
  if (legs.length === 0) return [];
  const polU = pol.toUpperCase(), podU = pod.toUpperCase();
  const isSea = leg => !HAULAGE_LEG_TYPES.has(leg.leg_type);
  const upper = s => String(s || "").trim().toUpperCase();

  const polMatches = leg => (allowLinked || leg.pol_linked_allowed ? [leg.pol, ...linkedPortCodes(leg.pol)] : [leg.pol]).includes(polU);
  const podMatches = leg => (allowLinked || leg.pod_linked_allowed ? [leg.pod, ...linkedPortCodes(leg.pod)] : [leg.pod]).includes(podU);

  // One carrier-haulage end: the typed leg, its outer side ("pol" for a Pick-up, "pod" for a Delivery), and the ask.
  const endFits = (leg, side, location, type, mode) => {
    if (!leg) return false;
    if (type && canonLocType(leg[`${side}_loc_type`]) !== canonLocType(type)) return false;
    const places = String(leg[`${side}_haulage_locations`] || "").split(/[\s,]+/).map(upper).filter(Boolean);
    if (places.length && location && !places.includes(upper(location))) return false;
    if (mode && leg.movement_by && upper(leg.movement_by) !== upper(mode)) return false;
    return true;
  };

  const groups = new Map();
  for (const leg of legs) {
    const key = leg.routing_id || "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(leg);
  }

  const matches = [];
  for (const [routingId, groupLegs] of groups) {
    const ordered = [...groupLegs].sort((a, b) => a.leg_order - b.leg_order);
    for (let i = 0; i < ordered.length; i++) {
      if (!isSea(ordered[i]) || !polMatches(ordered[i])) continue;
      let j = i;
      for (;;) {
        if (podMatches(ordered[j])) {
          const before = ordered[i - 1], after = ordered[j + 1];
          const pickupLeg = before && before.leg_type === "Pick-up" && upper(before.pod) === upper(ordered[i].pol) ? before : null;
          const deliveryLeg = after && after.leg_type === "Delivery" && upper(after.pol) === upper(ordered[j].pod) ? after : null;
          if ((!needsPolHaulage || endFits(pickupLeg, "pol", pkuLocation, pkuLocType, pkuMode))
            && (!needsPodHaulage || endFits(deliveryLeg, "pod", delLocation, delLocType, delMode))) {
            matches.push({ routingId, legs: ordered.slice(i, j + 1), firstLeg: ordered[i], lastLeg: ordered[j], pickupLeg, deliveryLeg,
              matchKind: (ordered[i].pol === polU && ordered[j].pod === podU) ? "exact" : "linked" });
          }
          break;
        }
        const next = ordered[j + 1];
        if (!next || !isSea(next) || ordered[j].pod !== next.pol) break;
        j++;
      }
    }
  }
  return matches;
};

// ─── Contract statuses (mirrors routes/contracts.js's own CONTRACT_STATUSES) ───────────────────
const CONTRACT_STATUSES = ["Active", "Draft", "Expired", "On Hold"];

// ─── Save helpers — ported from routes/contracts.js, same shape, now async and wrapped in the
// shared transaction() helper instead of raw BEGIN/COMMIT/ROLLBACK. ────────────────────────────

// A routing that comes back with its own id keeps it (updated in place); a new one is inserted;
// one left out of the payload is deleted — same as routes/contracts.js, which explains why the
// id has to survive a save (shipments and space configurations reference it).
async function saveRoutings(contractId, routings) {
  return transaction(async ({ query: q }) => {
    const existing = new Set((await q("SELECT id FROM contract_routings WHERE contract_id=$1", [contractId])).map(r => r.id));
    const now = new Date().toISOString();
    const ids = [];
    for (let i = 0; i < routings.length; i++) {
      const r = routings[i];
      const keep = typeof r.id === "string" && existing.has(r.id) && !ids.includes(r.id);
      const id = keep ? r.id : `CRTG-${uid()}`;
      if (keep) {
        await q("UPDATE contract_routings SET name=$1, sort_order=$2, transit_days=$3, notes=$4 WHERE id=$5",
          [r.name || "", i, r.transitDays || 0, r.notes || "", id]);
      } else {
        await q(`INSERT INTO contract_routings (id,contract_id,name,sort_order,transit_days,notes,created_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id, contractId, r.name || "", i, r.transitDays || 0, r.notes || "", now]);
      }
      ids.push(id);
    }
    const removed = [...existing].filter(id => !ids.includes(id));
    if (removed.length) {
      await q(`DELETE FROM contract_routings WHERE contract_id=$1 AND id IN (${removed.map((_, i) => `$${i + 2}`).join(",")})`,
        [contractId, ...removed]);
    }
    return ids;
  });
}

const resolveRoutingId = (item, routingIds, oldNameById = {}, newIndexByName = {}) => {
  if (Number.isInteger(item.routingIndex) && routingIds[item.routingIndex]) return routingIds[item.routingIndex];
  if (item.routingId && routingIds.includes(item.routingId)) return item.routingId;
  if (item.routingId && oldNameById[item.routingId] != null) {
    const idx = newIndexByName[oldNameById[item.routingId]];
    if (idx != null && routingIds[idx]) return routingIds[idx];
  }
  return "";
};

async function saveLegs(contractId, legs, routingIds = [], oldNameById = {}, newIndexByName = {}) {
  await transaction(async ({ query: q }) => {
    await q("DELETE FROM contract_legs WHERE contract_id=$1", [contractId]);
    for (let i = 0; i < legs.length; i++) {
      const l = legs[i];
      await q(`INSERT INTO contract_legs (id,contract_id,leg_order,pol,pol_name,pod,pod_name,transit_days,vessel_service,pol_linked_allowed,pod_linked_allowed,pol_carrier_haulage,pod_carrier_haulage,pol_haulage_locations,pod_haulage_locations,pol_loc_type,pod_loc_type,routing_id,leg_type,movement_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [`CLEG-${uid()}`, contractId, i, l.pol || "", l.polName || "", l.pod || "", l.podName || "", l.transitDays || 0, l.vesselService || "",
         !!l.polLinkedAllowed, !!l.podLinkedAllowed,
         !!l.polCarrierHaulage, !!l.podCarrierHaulage,
         l.polHaulageLocations || "", l.podHaulageLocations || "",
         l.polLocType || "Terminal", l.podLocType || "Terminal", resolveRoutingId(l, routingIds, oldNameById, newIndexByName),
         l.legType || "", l.movementBy || ""]);
    }
  });
}

async function saveRates(contractId, rates, routingIds = [], oldNameById = {}, newIndexByName = {}) {
  const resolved = [];
  for (const r of rates) resolved.push({ ...r, usd: await toUsd(r.amount || 0, r.currency || "USD") });
  await transaction(async ({ query: q }) => {
    await q("DELETE FROM contract_rates WHERE contract_id=$1", [contractId]);
    for (let i = 0; i < resolved.length; i++) {
      const r = resolved[i];
      await q(`INSERT INTO contract_rates (id,contract_id,service_code,description,amount,currency,amount_usd,unit,container_type,sort_order,notes,valid_from,valid_to,routing_id,applies_to)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [`RATE-${uid()}`, contractId, r.serviceCode || "", r.description || "", r.amount || 0, r.currency || "USD", r.usd,
         r.unit || "per_container", r.containerType || "", i, r.notes || "", r.validFrom || "", r.validTo || "", resolveRoutingId(r, routingIds, oldNameById, newIndexByName),
         ["reefer", "dg"].includes(r.appliesTo) ? r.appliesTo : ""]);
    }
  });
}

// ─── Routing lines — same rules as routes/contracts.js (see lib/routingLines.js). Every create/
// update payload is normalized before saving; a payload with no `routings` key keeps the stored
// routings. No shipment guard here: this service owns no shipments, the monolith checks first. ───
async function storedRoutingState(contractId) {
  const routings = (await query("SELECT * FROM contract_routings WHERE contract_id=$1 ORDER BY sort_order", [contractId])).map(mapContractRouting);
  const legs = (await query("SELECT * FROM contract_legs WHERE contract_id=$1 ORDER BY leg_order", [contractId])).map(mapLeg);
  return { routings, legs };
}
const normalizePayload = (body, stored) => normalizeRoutingLines({
  routings: body.routings === undefined ? stored.routings : body.routings,
  legs: body.legs || [], rates: body.rates || [], storedLegs: stored.legs,
});
const duplicateLineError = d =>
  `Two routing lines describe the same routing (${d.label}) — lines ${d.first + 1} and ${d.second + 1}. Remove one, or change a port, location or service code.`;

// Startup pass over this service's own contracts, same as the monolith's migrateRoutingLines.
// Commodity types move onto registry codes (same mapping as the monolith's migrateCommodityCodes;
// this service has no commodity list, so only the known values are rewritten).
async function migrateCommodityTypes() {
  const a = await query("UPDATE contracts SET commodity_types='9999' WHERE COALESCE(commodity_types,'') IN ('', 'FAK') RETURNING id");
  const b = await query("UPDATE contracts SET commodity_types='001404' WHERE UPPER(commodity_types) IN ('ELECRONICS', 'ELECTRONICS') RETURNING id");
  if (a.length + b.length) console.log(`  ✔ Commodity codes: ${a.length + b.length} contract(s) moved to registry codes`);
}

async function migrateRoutingLines() {
  let changed = 0, skipped = 0;
  for (const { id } of await query("SELECT id FROM contracts ORDER BY created_at")) {
    const stored = await storedRoutingState(id);
    if (!stored.legs.length && !stored.routings.length) continue;
    const rates = (await query("SELECT * FROM contract_rates WHERE contract_id=$1 ORDER BY sort_order", [id])).map(mapRate);
    const norm = normalizeRoutingLines({ routings: stored.routings, legs: stored.legs, rates, storedLegs: stored.legs });
    if (!norm.changed || norm.duplicate || norm.problems.length) continue;
    // This service owns no shipments, so it can't tell whether a routing it would remove is still
    // used by one (the monolith's copy of this migration checks, routingsInUse). Leave any contract
    // that would lose a stored routing as it is: the next save goes through the monolith's
    // PUT /api/contracts/:id, which runs that check (TKT-1QBVF9, TKT-SQVGJ2 audit).
    const dropped = droppedRoutingIds(stored.routings, norm.routings);
    if (dropped.length) { skipped++; console.warn(`  ⚠ Contract ${id}: routing ${dropped.join(", ")} would be removed — left as is`); continue; }
    const routingIds = await saveRoutings(id, norm.routings);
    await saveLegs(id, norm.legs, routingIds);
    await saveRates(id, norm.rates, routingIds);
    changed++;
  }
  if (changed || skipped) console.log(`  ✔ Contract routing lines: ${changed} contract(s) converted${skipped ? `, ${skipped} left as is` : ""}`);
}

// ─── container_types / imdg_classes (TKT-5YYLNT) — mirrors routes/contracts.js's own
// saveContractArray/withContractArrays exactly. No get-single-contract getters here (unlike the
// monolith side) — this service does no audit-diff logging (see the route section's own note on
// why entity_events is out of scope here), so nothing needs the OLD values before a save.
async function saveContractArray(table, column, contractId, values) {
  await transaction(async ({ query: q }) => {
    await q(`DELETE FROM ${table} WHERE contract_id=$1`, [contractId]);
    for (const v of new Set((values || []).filter(Boolean))) {
      await q(`INSERT INTO ${table} (id, contract_id, ${column}) VALUES ($1,$2,$3)`,
        [`${table === "contract_container_types" ? "CCT" : "CIC"}-${uid()}`, contractId, v]);
    }
  });
}
const saveContractContainerTypes = (contractId, types) => saveContractArray("contract_container_types", "container_type", contractId, types);
const saveContractImdgClasses    = (contractId, classes) => saveContractArray("contract_imdg_classes", "imdg_class", contractId, classes);

async function withContractArrays(mappedOrList) {
  const list = Array.isArray(mappedOrList) ? mappedOrList : [mappedOrList];
  if (list.length === 0) return mappedOrList;
  const ids = [...new Set(list.map(c => c.id))];
  const ph = ids.map((_, i) => `$${i + 1}`).join(',');
  const typesByContract = {}, classesByContract = {};
  const typeRows = await query(`SELECT contract_id, container_type FROM contract_container_types WHERE contract_id IN (${ph})`, ids);
  typeRows.forEach(r => { (typesByContract[r.contract_id] ||= []).push(r.container_type); });
  const classRows = await query(`SELECT contract_id, imdg_class FROM contract_imdg_classes WHERE contract_id IN (${ph})`, ids);
  classRows.forEach(r => { (classesByContract[r.contract_id] ||= []).push(r.imdg_class); });
  list.forEach(c => { c.containerTypes = typesByContract[c.id] || []; c.imdgClasses = classesByContract[c.id] || []; });
  return mappedOrList;
}

// ─── Auto-expire (mirrors routes/contracts.js's own expireStaleContracts) ──────────────────────
// Converted to async, "never rejects, safe to call without awaiting" contract preserved (whole
// body wrapped in try/catch). The initial call and its setInterval both moved from unconditional
// module-load-time execution into the require.main block below, after initSchema() resolves —
// the original synchronous version could safely run at module load since node:sqlite's schema
// creation was itself synchronous; now that it's async, calling this before the tables exist
// would throw on every fresh boot. Same relocation this migration series already used for
// screening's two auto-sync schedulers in Phase 1.
async function expireStaleContracts() {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const stale = await query("SELECT id FROM contracts WHERE status='Active' AND valid_to != '' AND valid_to < $1", [today]);
    for (const c of stale) await query("UPDATE contracts SET status='Expired' WHERE id=$1", [c.id]);
  } catch (e) { console.error("expireStaleContracts failed:", e); }
}

// Public liveness check — no secret required, mirrors the other two services' own GET /health.
app.get("/health", (req, res) => ok(res, { status: "ok", service: "contract-management", uptime: process.uptime() }));

// Everything else under /internal/* requires the shared service-to-service secret. This service
// is never called from the browser — only from the monolith's own route handlers.
app.use("/internal", (req, res, next) => {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (token !== SERVICE_SECRET) return err(res, "Unauthorized", 401);
  next();
});

// ─── Routes ─────────────────────────────────────────────────────────────────────────────────────

// NOTE on what's deliberately NOT enforced here, and why: this service owns contracts/legs/
// rates/routings only. It does not own shipments/allocations (so the "referenced by a shipment/
// allocation" delete and withdraw guards routes/contracts.js's local path already enforces are
// the CALLER's responsibility to replicate before calling this route — see routes/contracts.js's
// remote branch) or entity_events (so amendment/rate-diff audit logging is out of scope for this
// pass entirely, per the plan).

app.get("/internal/contracts/match", async (req, res) => {
  const { pol = "", pod = "", etd = "", crd = "", carrier = "",
          needsPolHaulage = "", needsPodHaulage = "", pkuLocation = "", delLocation = "",
          pkuLocType = "", delLocType = "", pkuMode = "", delMode = "", linkedPorts = "" } = req.query;
  if (!pol || !pod) return ok(res, []);

  const polU = pol.toUpperCase(), podU = pod.toUpperCase();
  const dateRef = crd || etd;
  const needsPol = needsPolHaulage === "1" || needsPolHaulage === "true";
  const needsPod = needsPodHaulage === "1" || needsPodHaulage === "true";
  // linkedPorts is a JSON-encoded array of [primaryCode, linkedCode] pairs — the monolith's own
  // linked_ports table content, resolved by the CALLER (it owns that table) and handed over
  // wholesale rather than this service reaching back into a database it has no business
  // touching. Small table (port equivalence pairs, not per-port-code data) so passing it
  // whole on every match call is cheap. Reconstructed into the same linkedPortCodes(code)
  // shape the ported matching function expects — see its own comment on why the lookup must
  // stay keyed by each LEG's own port, not the query's.
  let linkedPairs = [];
  try { linkedPairs = linkedPorts ? JSON.parse(linkedPorts) : []; } catch { linkedPairs = []; }
  const linkedPortCodes = code => linkedPairs
    .filter(([a, b]) => a === code || b === code)
    .map(([a, b]) => (a === code ? b : a));

  const clauses = ["c.status='Active'"];
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (dateRef) { clauses.push(`c.valid_from<=${p(dateRef)} AND c.valid_to>=${p(dateRef)}`); }
  if (carrier.trim()) { clauses.push(`c.carrier_code=${p(carrier.trim().toUpperCase())}`); }

  const candidates = await query(`SELECT c.* FROM contracts c WHERE ${clauses.join(" AND ")} ORDER BY c.valid_from DESC LIMIT 50`, params);

  const results = [];
  for (const c of candidates) {
    const legs = await query("SELECT * FROM contract_legs WHERE contract_id=$1 ORDER BY leg_order", [c.id]);
    const matches = findMatchingContractLegs(legs, { pol, pod, needsPolHaulage: needsPol, needsPodHaulage: needsPod, pkuLocation, delLocation,
      pkuLocType, delLocType, pkuMode, delMode, linkedPortCodes });
    if (matches.length === 0) continue;
    const routingRows = await query("SELECT * FROM contract_routings WHERE contract_id=$1", [c.id]);
    const routingsById = Object.fromEntries(routingRows.map(r => [r.id, mapContractRouting(r)]));
    for (const match of matches) {
      results.push({ ...mapContract(c), legs: legs.map(mapLeg), matchedLegs: match.legs.map(mapLeg), pickupLeg: match.pickupLeg ? mapLeg(match.pickupLeg) : null, deliveryLeg: match.deliveryLeg ? mapLeg(match.deliveryLeg) : null,
        matchKind: match.matchKind, routingId: match.routingId,
        routing: match.routingId ? (routingsById[match.routingId] || null) : null,
        linkedPolVia: match.firstLeg.pol !== polU ? match.firstLeg.pol : null,
        linkedPodVia: match.lastLeg.pod !== podU ? match.lastLeg.pod : null });
    }
  }

  // De-dupe: findMatchingContractLegs can surface more than one satisfying leg-chain for the
  // same contract (e.g. two different linked-port paths that both happen to resolve to the same
  // POL/POD), producing two result entries with the identical (contract id, routingId) pair —
  // mirrors the identical fix in routes/contracts.js's local (non-remote) copy of this route.
  const seenMatches = new Set();
  const deduped = results.filter(r => {
    const key = `${r.id}::${r.routingId || ""}`;
    if (seenMatches.has(key)) return false;
    seenMatches.add(key);
    return true;
  });
  results.length = 0;
  results.push(...deduped);

  if (results.length > 0) {
    const ids = [...new Set(results.map(r => r.id))];
    const ph = ids.map((_, i) => `$${i + 1}`).join(",");
    const allRates = await query(`SELECT * FROM contract_rates WHERE contract_id IN (${ph}) ORDER BY sort_order`, ids);
    const ratesByContract = {};
    for (const r of allRates) (ratesByContract[r.contract_id] = ratesByContract[r.contract_id] || []).push(r);
    for (const result of results) {
      const contractRates = ratesByContract[result.id] || [];
      result.rates = contractRates.filter(r => r.routing_id === result.routingId || !r.routing_id).map(mapRate);
    }
  }
  ok(res, await withContractArrays(results));
});

app.get("/internal/contracts", async (req, res) => {
  const { search = "", carrier = "", status = "", dg = "", asOf = "", containerType = "",
          pol = "", pod = "", polOrigin = "", podDestination = "", routingTerm = "",
          namedAccount = "", limit = "50", offset = "0" } = req.query;
  const lim = Math.min(parseInt(limit) || 50, 200), off = parseInt(offset) || 0;
  const clauses = [];
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (carrier.trim()) {
    const codes = carrier.split(",").map(c => c.trim().toUpperCase()).filter(Boolean);
    if (codes.length === 1) { clauses.push(`c.carrier_code ILIKE ${p(`%${codes[0]}%`)}`); }
    else { clauses.push(`c.carrier_code IN (${codes.map(c => p(c)).join(",")})`); }
  }
  if (status.trim()) { clauses.push(`c.status=${p(status.trim())}`); }
  if (dg !== "") { clauses.push(`c.dg_allowed=${p(dg === "1")}`); }
  if (asOf.trim()) { clauses.push(`c.valid_from<=${p(asOf)} AND c.valid_to>=${p(asOf)}`); }
  if (containerType.trim()) { clauses.push(`EXISTS(SELECT 1 FROM contract_container_types t WHERE t.contract_id=c.id AND t.container_type=${p(containerType.trim())})`); }
  if (namedAccount.trim()) { const n = `%${namedAccount.trim()}%`; clauses.push(`(c.named_account ILIKE ${p(n)} OR c.named_account_id ILIKE ${p(n)})`); }
  // POL/POD are the sea ports: a Pick-up leg starts at a place, not at a port of loading (typed legs, 2026-11-07).
  const SEA_LEG = "COALESCE(l.leg_type,'') NOT IN ('Pick-up','Delivery')";
  if (pol.trim()) { clauses.push(`EXISTS(SELECT 1 FROM contract_legs l WHERE l.contract_id=c.id AND ${SEA_LEG} AND UPPER(l.pol)=UPPER(${p(pol.trim())}))`); }
  if (pod.trim()) { clauses.push(`EXISTS(SELECT 1 FROM contract_legs l WHERE l.contract_id=c.id AND ${SEA_LEG} AND UPPER(l.pod)=UPPER(${p(pod.trim())}))`); }
  // Each end of the routing term (Schedule Search): a DR or CY end needs the line's Pick-up (Delivery) leg from
  // (to) that kind of place (agreed 2026-11-05; typed legs 2026-11-07) — at the Pick-up / Delivery location
  // typed in, if any; a PT end needs none. The location alone (no term) needs haulage of any type.
  const TERM_ENDS = { P2P: ["PT", "PT"], D2P: ["Door", "PT"], CY2P: ["Container Yard", "PT"], P2D: ["PT", "Door"], P2CY: ["PT", "Container Yard"],
    D2D: ["Door", "Door"], D2CY: ["Door", "Container Yard"], CY2D: ["Container Yard", "Door"], CY2CY: ["Container Yard", "Container Yard"] };
  const haulageAt = (side, type, location) => {
    const conds = [`l.leg_type=${p(side === "pol" ? "Pick-up" : "Delivery")}`];
    if (type) conds.push(`l.${side}_loc_type=${p(type)}`);
    if (location) conds.push(`(COALESCE(l.${side}_haulage_locations,'')='' OR UPPER(' '||l.${side}_haulage_locations||' ') LIKE UPPER('% '||${p(location)}||' %'))`);
    return `EXISTS(SELECT 1 FROM contract_legs l WHERE l.contract_id=c.id AND ${conds.join(" AND ")})`;
  };
  const ends = TERM_ENDS[routingTerm.trim()];
  for (const [i, side, location] of [[0, "pol", polOrigin.trim()], [1, "pod", podDestination.trim()]]) {
    const type = ends ? ends[i] : "";
    if (type === "PT") clauses.push(`NOT ${haulageAt(side, "", "")}`);
    else if (type || location) clauses.push(haulageAt(side, type, location));
  }
  if (search.trim()) {
    const s = `%${search.trim()}%`;
    clauses.push(`(c.contract_number ILIKE ${p(s)} OR c.contract_ref ILIKE ${p(s)} OR c.named_account ILIKE ${p(s)} OR c.carrier_code ILIKE ${p(s)} OR EXISTS(SELECT 1 FROM contract_legs l WHERE l.contract_id=c.id AND (l.pol ILIKE ${p(s)} OR l.pod ILIKE ${p(s)} OR l.pol_name ILIKE ${p(s)} OR l.pod_name ILIKE ${p(s)})))`);
  }
  const where = clauses.length ? "WHERE " + clauses.join(" AND ") : "";
  const [countRow] = await query(`SELECT COUNT(*) AS n FROM contracts c ${where}`, params);
  const total = Number(countRow.n);
  const limPh = p(lim), offPh = p(off);
  const rows = await query(`SELECT c.* FROM contracts c ${where} ORDER BY c.valid_from DESC, c.created_at DESC LIMIT ${limPh} OFFSET ${offPh}`, params);
  const ids = rows.map(r => r.id);
  let legsMap = {}, ratesMap = {}, routingsMap = {};
  if (ids.length > 0) {
    const ph = ids.map((_, i) => `$${i + 1}`).join(",");
    (await query(`SELECT * FROM contract_legs WHERE contract_id IN (${ph}) ORDER BY leg_order`, ids))
      .forEach(l => { (legsMap[l.contract_id] = legsMap[l.contract_id] || []).push(mapLeg(l)); });
    (await query(`SELECT * FROM contract_rates WHERE contract_id IN (${ph}) ORDER BY sort_order`, ids))
      .forEach(r => { (ratesMap[r.contract_id] = ratesMap[r.contract_id] || []).push(mapRate(r)); });
    (await query(`SELECT * FROM contract_routings WHERE contract_id IN (${ph}) ORDER BY sort_order`, ids))
      .forEach(rt => { (routingsMap[rt.contract_id] = routingsMap[rt.contract_id] || []).push(mapContractRouting(rt)); });
  }
  const mappedRows = await withContractArrays(rows.map(r => ({ ...mapContract(r), legs: legsMap[r.id] || [], rates: ratesMap[r.id] || [], routings: routingsMap[r.id] || [] })));
  ok(res, { results: mappedRows, total, limit: lim, offset: off });
});

app.get("/internal/contracts/search", async (req, res) => {
  const { q = "", carrier = "", asOf = "" } = req.query;
  const clauses = [], params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (q.trim()) { const s = `%${q.trim()}%`; clauses.push(`(c.contract_number ILIKE ${p(s)} OR c.contract_ref ILIKE ${p(s)} OR c.carrier_code ILIKE ${p(s)} OR c.named_account ILIKE ${p(s)})`); }
  if (carrier.trim()) { clauses.push(`c.carrier_code=${p(carrier.trim())}`); }
  if (asOf.trim()) { clauses.push(`c.valid_from<=${p(asOf)} AND c.valid_to>=${p(asOf)}`); }
  clauses.push("c.status='Active'");
  const where = "WHERE " + clauses.join(" AND ");
  const rows = await query(`SELECT c.* FROM contracts c ${where} ORDER BY c.contract_number LIMIT 10`, params);
  ok(res, await withContractArrays(rows.map(mapContract)));
});

app.get("/internal/contracts/expiring", async (req, res) => {
  const days = Math.max(1, parseInt(req.query.days, 10) || 14);
  const today = new Date().toISOString().slice(0, 10);
  const horizon = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  const rows = await query(`SELECT id, contract_number, carrier_code, valid_to FROM contracts
    WHERE status IN ('Active','Expired') AND valid_to != '' AND valid_to <= $1 ORDER BY valid_to ASC LIMIT 20`, [horizon]);
  ok(res, rows.map(r => ({ id: r.id, contractNumber: r.contract_number, carrierCode: r.carrier_code, validTo: r.valid_to, expired: r.valid_to < today })));
});

app.get("/internal/contracts/revalidate", async (req, res) => {
  const { ref = "" } = req.query;
  if (!ref.trim()) return ok(res, []);
  const rows = await query("SELECT * FROM contracts WHERE LOWER(contract_number) = LOWER($1) AND status = 'Active' ORDER BY valid_from DESC", [ref.trim()]);
  ok(res, await withContractArrays(rows.map(mapContract)));
});

app.get("/internal/contracts/:id", async (req, res) => {
  const [c] = await query("SELECT * FROM contracts WHERE id=$1", [req.params.id]);
  if (!c) return err(res, "Not found", 404);
  const legs = await query("SELECT * FROM contract_legs WHERE contract_id=$1 ORDER BY leg_order", [req.params.id]);
  const rates = await query("SELECT * FROM contract_rates WHERE contract_id=$1 ORDER BY sort_order", [req.params.id]);
  const routings = await query("SELECT * FROM contract_routings WHERE contract_id=$1 ORDER BY sort_order", [req.params.id]);
  ok(res, await withContractArrays({ ...mapContract(c), legs: legs.map(mapLeg), rates: rates.map(mapRate), routings: routings.map(mapContractRouting) }));
});

app.post("/internal/contracts", async (req, res) => {
  const { contractNumber = "", contractRef = "", carrierCode = "", namedAccountId = "", namedAccount = "",
          movementType = "FCL", containerTypes = [], commodityTypes = "", dgAllowed = false, imdgClasses = [],
          validFrom = "", validTo = "", currency = "USD", status = "Active", notes = "",
          } = req.body;
  const norm = normalizePayload(req.body, { routings: [], legs: [] });
  if (norm.duplicate) return err(res, duplicateLineError(norm.duplicate));
  if (norm.problems.length) return err(res, lineProblemsError(norm.problems));
  const { routings, legs, rates } = norm;
  const [dup] = await query("SELECT id FROM contracts WHERE contract_number=$1 AND contract_ref=$2 AND named_account_id=$3", [contractNumber, contractRef, namedAccountId]);
  if (dup) return err(res, `A contract with this number${contractRef ? ", reference" : ""}${namedAccountId ? ", and account" : ""} already exists (${dup.id})`);
  if (!CONTRACT_STATUSES.includes(status)) return err(res, `status must be one of: ${CONTRACT_STATUSES.join(", ")}`);
  const id = `CNTR-${uid()}`;
  const createdAt = new Date().toISOString();
  // Registry commodity codes, comma-separated (the monolith validates them before calling here);
  // none means FAK, the registry's own code 9999.
  const effCommodityTypes = String(commodityTypes || "").trim() || "9999";
  // container_types/imdg_classes no longer written here (TKT-5YYLNT) — saveContractContainerTypes/
  // saveContractImdgClasses below are the real write path now.
  await query(`INSERT INTO contracts (id,contract_number,contract_ref,carrier_code,named_account_id,named_account,movement_type,dg_allowed,valid_from,valid_to,currency,status,notes,created_at,commodity_types)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [id, contractNumber, contractRef, carrierCode, namedAccountId, namedAccount, movementType,
     !!dgAllowed, validFrom, validTo, currency, status, notes, createdAt, effCommodityTypes]);
  if ("signedByBranchId" in (req.body || {})) await query("UPDATE contracts SET signed_by_branch_id=$1, signed_by_name=$2 WHERE id=$3",
    [String(req.body.signedByBranchId || "").trim(), String(req.body.signedByName || "").trim().slice(0, 70), id]);
  await saveContractContainerTypes(id, containerTypes);
  await saveContractImdgClasses(id, imdgClasses);
  const routingIds = await saveRoutings(id, routings);
  await saveLegs(id, legs, routingIds);
  await saveRates(id, rates, routingIds);
  const [c] = await query("SELECT * FROM contracts WHERE id=$1", [id]);
  const lgs = await query("SELECT * FROM contract_legs WHERE contract_id=$1 ORDER BY leg_order", [id]);
  const rts = await query("SELECT * FROM contract_rates WHERE contract_id=$1 ORDER BY sort_order", [id]);
  const rtgs = await query("SELECT * FROM contract_routings WHERE contract_id=$1 ORDER BY sort_order", [id]);
  ok(res, await withContractArrays({ ...mapContract(c), legs: lgs.map(mapLeg), rates: rts.map(mapRate), routings: rtgs.map(mapContractRouting) }), 201);
});

app.put("/internal/contracts/:id", async (req, res) => {
  const { contractNumber = "", contractRef = "", carrierCode = "", namedAccountId = "", namedAccount = "",
          movementType = "FCL", containerTypes = [], commodityTypes = "", dgAllowed = false, imdgClasses = [],
          validFrom = "", validTo = "", currency = "USD", status = "Active", notes = "",
          } = req.body;
  const norm = normalizePayload(req.body, await storedRoutingState(req.params.id));
  if (norm.duplicate) return err(res, duplicateLineError(norm.duplicate));
  if (norm.problems.length) return err(res, lineProblemsError(norm.problems));
  const { routings, legs, rates } = norm;
  // Registry commodity codes, comma-separated (the monolith validates them before calling here);
  // none means FAK, the registry's own code 9999.
  const effCommodityTypes = String(commodityTypes || "").trim() || "9999";
  const [dup] = await query("SELECT id FROM contracts WHERE contract_number=$1 AND contract_ref=$2 AND named_account_id=$3 AND id!=$4", [contractNumber, contractRef, namedAccountId, req.params.id]);
  if (dup) return err(res, `A contract with this number${contractRef ? ", reference" : ""}${namedAccountId ? ", and account" : ""} already exists (${dup.id})`);
  if (!CONTRACT_STATUSES.includes(status)) return err(res, `status must be one of: ${CONTRACT_STATUSES.join(", ")}`);
  const oldRoutingRows = await query("SELECT id, name FROM contract_routings WHERE contract_id=$1", [req.params.id]);
  const oldRoutingsById = Object.fromEntries(oldRoutingRows.map(r => [r.id, r.name]));
  const result = await query(`UPDATE contracts SET contract_number=$1,contract_ref=$2,carrier_code=$3,named_account_id=$4,named_account=$5,
    movement_type=$6,dg_allowed=$7,valid_from=$8,valid_to=$9,currency=$10,status=$11,notes=$12,commodity_types=$13
    WHERE id=$14 RETURNING id`,
    [contractNumber, contractRef, carrierCode, namedAccountId, namedAccount, movementType,
     !!dgAllowed, validFrom, validTo, currency, status, notes, effCommodityTypes, req.params.id]);
  if (result.length === 0) return err(res, "Not found", 404);
  if ("signedByBranchId" in (req.body || {})) await query("UPDATE contracts SET signed_by_branch_id=$1, signed_by_name=$2 WHERE id=$3",
    [String(req.body.signedByBranchId || "").trim(), String(req.body.signedByName || "").trim().slice(0, 70), req.params.id]);
  await saveContractContainerTypes(req.params.id, containerTypes);
  await saveContractImdgClasses(req.params.id, imdgClasses);
  const routingIds = await saveRoutings(req.params.id, routings);
  const newIndexByName = {};
  routings.forEach((r, i) => { if (r.name && !(r.name in newIndexByName)) newIndexByName[r.name] = i; });
  await saveLegs(req.params.id, legs, routingIds, oldRoutingsById, newIndexByName);
  await saveRates(req.params.id, rates, routingIds, oldRoutingsById, newIndexByName);
  const [c] = await query("SELECT * FROM contracts WHERE id=$1", [req.params.id]);
  const lgs = await query("SELECT * FROM contract_legs WHERE contract_id=$1 ORDER BY leg_order", [req.params.id]);
  const rts = await query("SELECT * FROM contract_rates WHERE contract_id=$1 ORDER BY sort_order", [req.params.id]);
  const rtgs = await query("SELECT * FROM contract_routings WHERE contract_id=$1 ORDER BY sort_order", [req.params.id]);
  ok(res, await withContractArrays({ ...mapContract(c), legs: lgs.map(mapLeg), rates: rts.map(mapRate), routings: rtgs.map(mapContractRouting) }));
});

// No shipment/allocation reference guard here — this service doesn't own that data. The caller
// (routes/contracts.js's remote branch) is responsible for running that check against its own
// local shipments/allocations tables BEFORE calling this route, exactly mirroring what the
// monolith's local delete path already does today.
app.delete("/internal/contracts/:id", async (req, res) => {
  const [existing] = await query("SELECT * FROM contracts WHERE id=$1", [req.params.id]);
  if (!existing) return err(res, "Not found", 404);
  await query("DELETE FROM contracts WHERE id=$1", [req.params.id]);
  ok(res, { deleted: req.params.id });
});

app.post("/internal/contracts/:id/publish", async (req, res) => {
  const [c] = await query("SELECT * FROM contracts WHERE id=$1", [req.params.id]);
  if (!c) return err(res, "Not found", 404);
  if (c.status !== "Draft") return err(res, `Only a Draft contract can be published (this one is ${c.status})`);
  const [rateCountRow] = await query("SELECT COUNT(*) AS n FROM contract_rates WHERE contract_id=$1", [req.params.id]);
  const [legCountRow] = await query("SELECT COUNT(*) AS n FROM contract_legs WHERE contract_id=$1", [req.params.id]);
  const rateCount = Number(rateCountRow.n), legCount = Number(legCountRow.n);
  if (rateCount === 0) return err(res, "Add at least one rate before publishing");
  if (legCount === 0) return err(res, "Add at least one route leg before publishing");
  const [routingCountRow] = await query("SELECT COUNT(*) AS n FROM contract_routings WHERE contract_id=$1", [req.params.id]);
  const routingCount = Number(routingCountRow.n);
  if (routingCount > 0) {
    const [orphanLegsRow] = await query("SELECT COUNT(*) AS n FROM contract_legs WHERE contract_id=$1 AND (routing_id IS NULL OR routing_id='')", [req.params.id]);
    const orphanLegs = Number(orphanLegsRow.n);
    if (orphanLegs > 0) return err(res, "Every leg must belong to a named routing once this contract has named routings — assign or remove the ungrouped leg(s) first");
  }
  if (!c.valid_from || !c.valid_to) return err(res, "Set both Valid From and Valid To before publishing");
  const today = new Date().toISOString().slice(0, 10);
  if (c.valid_to < today) return err(res, "Valid To is already in the past — update the validity window before publishing");
  await query("UPDATE contracts SET status='Active' WHERE id=$1", [req.params.id]);
  ok(res, await withContractArrays(mapContract({ ...c, status: "Active" })));
});

// No shipment/allocation reference guard here either — same reasoning as DELETE above.
app.post("/internal/contracts/:id/withdraw", async (req, res) => {
  const [c] = await query("SELECT * FROM contracts WHERE id=$1", [req.params.id]);
  if (!c) return err(res, "Not found", 404);
  if (c.status !== "Active") return err(res, `Only an Active contract can be withdrawn to Draft (this one is ${c.status})`);
  await query("UPDATE contracts SET status='Draft' WHERE id=$1", [req.params.id]);
  ok(res, await withContractArrays(mapContract({ ...c, status: "Draft" })));
});

// Bulk import for the one-time migration script (scripts/migrate-contracts-to-service.js) — a
// thin loop over the same POST /internal/contracts logic, in one request instead of N, so a
// migration of the monolith's full contract set doesn't mean hundreds of round trips. Always
// generates a fresh id per row (never reuses the source's original id), so unlike the other
// services' bulk-import routes there's no natural-key collision to guard with ON CONFLICT here —
// this is a plain INSERT, same as the original.
app.post("/internal/contracts/bulk-import", async (req, res) => {
  const { contracts = [] } = req.body || {};
  const results = [];
  for (const c of contracts) {
    const id = `CNTR-${uid()}`;
    const createdAt = c.createdAt || new Date().toISOString();
    try {
      await query(`INSERT INTO contracts (id,contract_number,contract_ref,carrier_code,named_account_id,named_account,movement_type,dg_allowed,valid_from,valid_to,currency,status,notes,created_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [id, c.contractNumber || "", c.contractRef || "", c.carrierCode || "", c.namedAccountId || "", c.namedAccount || "",
         c.movementType || "FCL", !!c.dgAllowed,
         c.validFrom || "", c.validTo || "", c.currency || "USD", c.status || "Active", c.notes || "", createdAt]);
      await saveContractContainerTypes(id, c.containerTypes || []);
      await saveContractImdgClasses(id, c.imdgClasses || []);
      const norm = normalizePayload(c, { routings: [], legs: [] });
      const routingIds = await saveRoutings(id, norm.routings);
      await saveLegs(id, norm.legs, routingIds);
      await saveRates(id, norm.rates, routingIds);
      results.push({ sourceId: c.id || null, newId: id, ok: true });
    } catch (e) {
      results.push({ sourceId: c.id || null, ok: false, error: e.message });
    }
  }
  ok(res, { imported: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, results }, 201);
});

// Error-handling middleware — must be registered after every route above. Malformed JSON bodies
// get a clean 400 instead of body-parser's raw HTML/stack-trace page; anything else forwarded via
// wrapAsyncHandler is logged in full server-side and answered with a generic 500 (never the raw
// error/stack to the caller).
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error?.type === "entity.parse.failed" || error instanceof SyntaxError) {
    return res.status(400).json({ error: "Malformed request body — expected valid JSON" });
  }
  console.error(`Unhandled error on ${req.method} ${req.originalUrl}:`, error);
  res.status(error?.status || 500).json({ error: "Internal server error" });
});

if (require.main === module) {
  initSchema()
    .then(async () => {
      await backfillContractArrayFields();
      await migrateRoutingLines();
      await migrateCommodityTypes();
      await expireStaleContracts();
      const expireSweep = setInterval(expireStaleContracts, 60 * 60 * 1000);
      expireSweep.unref?.();
      devStop.server = app.listen(PORT, () => console.log(`📑  Contract Management Service running on http://localhost:${PORT}`));
    })
    .catch(e => { console.error("Failed to initialize database schema:", e); process.exit(1); });
}

module.exports = { app, initSchema };
