"use strict";
const express    = require("express");
const http       = require("http");
const https      = require("https");
const path       = require("path");
const fs         = require("fs");
// An imported shipment sends nothing (QA export, 2026-11-13): see shipmentImportGuard below.
const { importedShipmentContext, importedSendError } = require("./lib/imported-shipment-context");
const { WebSocketServer } = require("ws");
const bcrypt = require("bcryptjs");
const jwt    = require("jsonwebtoken");
const {
  renderHtmlToPdf,
  generateSelfSignedSigningCert, getActiveSigningCert, signPdfBuffer,
} = require("./lib/pdf-signing");
const {
  createTransporterFromSettings, getTransporterForOffice,
  invalidateTransporterCache, buildMailOptions, sendViaOffice,
} = require("./lib/mailer");
const { createAisListener } = require("./lib/ais-listener");
const { registerCarrierAdapter, getCarrierAdapter, listRegisteredAdapterKeys } = require("./lib/carrier-integrations/registry");
const { configOf } = require("./lib/carrier-integrations/auth");
const { mainLegIndex } = require("./lib/mainLeg");
const isoWeek = require("./lib/iso-week");
const spacePlan = require("./lib/space-plan");
const spaceHoldRules = require("./lib/space-holds");
// The generic DCSA adapter: Booking 2.0, Track & Trace 3.0 and Commercial Schedules (dcsa-bkg-v2), with
// Shipping Instructions and the transport document 3.0 (dcsa-ebl-v3), VGM 1.0 (dcsa-vgm-v1) and Operational
// Vessel Schedules 3.0 (dcsa-ovs-v3) and Arrival Notice 1.0 (dcsa-an-v1) under the same key, so one carrier
// integration row speaks every standard its capabilities name.
const dcsaBkgV2Adapter = { ...require("./lib/carrier-integrations/dcsa-bkg-v2"), ...require("./lib/carrier-integrations/dcsa-ebl-v3"),
  ...require("./lib/carrier-integrations/dcsa-vgm-v1"), ...require("./lib/carrier-integrations/dcsa-ovs-v3"),
  ...require("./lib/carrier-integrations/dcsa-an-v1") };
registerCarrierAdapter(dcsaBkgV2Adapter.adapterKey, dcsaBkgV2Adapter);
const demoSpotV1Adapter = require("./lib/carrier-integrations/demo-spot-v1");
registerCarrierAdapter(demoSpotV1Adapter.adapterKey, demoSpotV1Adapter);
// The CarrierBooking API Hub (2026-11-27, epic TKT-88BNTD): CMA CGM's own Booking Request API behind the same seam, the DCSA body
// mapped by its connector, with its extension (cmacgm.bookingrequest.v1) for what DCSA can't say.
const cmacgmAdapter = require("./lib/carrier-integrations/cmacgm");
registerCarrierAdapter(cmacgmAdapter.adapterKey, cmacgmAdapter);
require("./lib/carrier-integrations/extensions").registerExtension(require("./lib/carrier-integrations/cmacgm/extension").definition);
const { createMappers, ISSUED_BILLING_DOC_SQL } = require("./lib/mappers");
const { readSecret } = require("./lib/dockerSecret");
const { createRateLimiter } = require("./lib/rateLimit");
const { addBusinessDays, businessDaysBetween } = require("./lib/business-days");
const staticConfig = require("./lib/staticConfig");
const { timezoneFor, timezoneDataVersion } = require("./lib/timezones");

const JWT_DEV_DEFAULT = "cargoDesk-dev-secret-do-not-use-in-prod";
const JWT_SECRET = readSecret("JWT_SECRET", JWT_DEV_DEFAULT);
if (JWT_SECRET === JWT_DEV_DEFAULT)
  console.warn("⚠  JWT_SECRET not set (checked JWT_SECRET_FILE, then JWT_SECRET) — using insecure dev default. Set it before deploying.");

// Document Distribution Service (services/document-distribution/) — CargoDesk's first extracted
// microservice. This secret must match DISTRIBUTION_SERVICE_SECRET in that service's own env.
const DISTRIBUTION_SERVICE_URL = process.env.DISTRIBUTION_SERVICE_URL || "http://localhost:3002";

// PDF Render Service (services/pdf-render/) — stateless, no secret needed here: this constant is
// only used for the System Health check's own GET /health probe, not for calling its protected
// /internal/render route (that call lives in lib/pdf-signing.js with its own copy of this URL).
const PDF_RENDER_SERVICE_URL = process.env.PDF_RENDER_SERVICE_URL || "http://localhost:3003";
const DISTRIBUTION_SECRET_DEV_DEFAULT = "cargoDesk-dev-distribution-secret-do-not-use-in-prod";
const DISTRIBUTION_SERVICE_SECRET = readSecret("DISTRIBUTION_SERVICE_SECRET", DISTRIBUTION_SECRET_DEV_DEFAULT);
if (DISTRIBUTION_SERVICE_SECRET === DISTRIBUTION_SECRET_DEV_DEFAULT)
  console.warn("⚠  DISTRIBUTION_SERVICE_SECRET not set (checked DISTRIBUTION_SERVICE_SECRET_FILE, then DISTRIBUTION_SERVICE_SECRET) — using insecure dev default. Set it (matching the distribution service's own env) before deploying.");

// Contract Management Service (services/contract-management/) — CargoDesk's third extracted
// microservice, and its first that runs ALONGSIDE the monolith's own in-process implementation
// rather than replacing it — selected per-request via the app_settings.contract_source toggle
// ('local'|'remote', default 'local' — see getSettings()/callContractService below). This secret
// must match CONTRACT_SERVICE_SECRET in that service's own env.
const CONTRACT_SERVICE_URL = process.env.CONTRACT_SERVICE_URL || "http://localhost:3004";
const CONTRACT_SECRET_DEV_DEFAULT = "cargoDesk-dev-contract-service-secret-do-not-use-in-prod";
const CONTRACT_SERVICE_SECRET = readSecret("CONTRACT_SERVICE_SECRET", CONTRACT_SECRET_DEV_DEFAULT);
if (CONTRACT_SERVICE_SECRET === CONTRACT_SECRET_DEV_DEFAULT)
  console.warn("⚠  CONTRACT_SERVICE_SECRET not set (checked CONTRACT_SERVICE_SECRET_FILE, then CONTRACT_SERVICE_SECRET) — using insecure dev default. Set it (matching the contract service's own env) before deploying.");

// Unlike callDistributionService (routes/document-distribution.js, its only consumer), this is
// shared across routes/contracts.js, routes/allocations.js, and server.js's own
// createRateSnapshot/checkDgPolicy call sites — defined once here and handed out via ctx instead
// of being duplicated per file. Same clean-503-on-unreachable contract as its distribution-service
// counterpart.
async function callContractService(method, urlPath, body) {
  let r;
  try {
    r = await fetch(`${CONTRACT_SERVICE_URL}${urlPath}`, {
      method,
      headers: { Authorization: `Bearer ${CONTRACT_SERVICE_SECRET}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    const e = new Error("Contract Management Service is unreachable — try again shortly");
    e.status = 503;
    throw e;
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || `Contract service returned HTTP ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return data;
}

// MDM Service (services/mdm/) — carriers/vessels/port_locations/linked_ports/trade_lanes/
// country_trade_lanes/regions/countries/commodities/carrier_agents, selected per-request via the
// app_settings.mdm_source toggle, same shape as Contract Management. This secret must match
// MDM_SERVICE_SECRET in that service's own env.
const MDM_SERVICE_URL = process.env.MDM_SERVICE_URL || "http://localhost:3005";
const MDM_SECRET_DEV_DEFAULT = "cargoDesk-dev-mdm-service-secret-do-not-use-in-prod";
const MDM_SERVICE_SECRET = readSecret("MDM_SERVICE_SECRET", MDM_SECRET_DEV_DEFAULT);
if (MDM_SERVICE_SECRET === MDM_SECRET_DEV_DEFAULT)
  console.warn("⚠  MDM_SERVICE_SECRET not set (checked MDM_SERVICE_SECRET_FILE, then MDM_SERVICE_SECRET) — using insecure dev default. Set it (matching the MDM service's own env) before deploying.");

async function callMdmService(method, urlPath, body) {
  let r;
  try {
    r = await fetch(`${MDM_SERVICE_URL}${urlPath}`, {
      method,
      headers: { Authorization: `Bearer ${MDM_SERVICE_SECRET}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    const e = new Error("MDM Service is unreachable — try again shortly");
    e.status = 503;
    throw e;
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || `MDM service returned HTTP ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return data;
}

// Screening Service (services/screening/) — sanctions_entries/sanctions_syncs, selected
// per-request via the app_settings.screening_source toggle ('local'|'remote'), same shape as
// contract_source/mdm_source. This secret must match SCREENING_SERVICE_SECRET in that service's
// own env.
const SCREENING_SERVICE_URL = process.env.SCREENING_SERVICE_URL || "http://localhost:3006";
const SCREENING_SECRET_DEV_DEFAULT = "cargoDesk-dev-screening-service-secret-do-not-use-in-prod";
const SCREENING_SERVICE_SECRET = readSecret("SCREENING_SERVICE_SECRET", SCREENING_SECRET_DEV_DEFAULT);
if (SCREENING_SERVICE_SECRET === SCREENING_SECRET_DEV_DEFAULT)
  console.warn("⚠  SCREENING_SERVICE_SECRET not set (checked SCREENING_SERVICE_SECRET_FILE, then SCREENING_SERVICE_SECRET) — using insecure dev default. Set it (matching the screening service's own env) before deploying.");

async function callScreeningService(method, urlPath, body) {
  let r;
  try {
    r = await fetch(`${SCREENING_SERVICE_URL}${urlPath}`, {
      method,
      headers: { Authorization: `Bearer ${SCREENING_SERVICE_SECRET}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    const e = new Error("Screening Service is unreachable — try again shortly");
    e.status = 503;
    throw e;
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || `Screening service returned HTTP ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return data;
}

// Kanban/Testing Service (services/kanban/) — tickets/ticket_links/test_items/test_case_links/
// kb_projects/kb_versions/kb_columns, selected per-request via the app_settings.kanban_source
// toggle ('local'|'remote'), same shape as contract_source/mdm_source/screening_source. This
// secret must match KANBAN_SERVICE_SECRET in that service's own env.
const KANBAN_SERVICE_URL = process.env.KANBAN_SERVICE_URL || "http://localhost:3007";
const KANBAN_SECRET_DEV_DEFAULT = "cargoDesk-dev-kanban-service-secret-do-not-use-in-prod";
const KANBAN_SERVICE_SECRET = readSecret("KANBAN_SERVICE_SECRET", KANBAN_SECRET_DEV_DEFAULT);
if (KANBAN_SERVICE_SECRET === KANBAN_SECRET_DEV_DEFAULT)
  console.warn("⚠  KANBAN_SERVICE_SECRET not set (checked KANBAN_SERVICE_SECRET_FILE, then KANBAN_SERVICE_SECRET) — using insecure dev default. Set it (matching the kanban service's own env) before deploying.");

async function callKanbanService(method, urlPath, body) {
  let r;
  try {
    r = await fetch(`${KANBAN_SERVICE_URL}${urlPath}`, {
      method,
      headers: { Authorization: `Bearer ${KANBAN_SERVICE_SECRET}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    const e = new Error("Kanban Service is unreachable — try again shortly");
    e.status = 503;
    throw e;
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || `Kanban service returned HTTP ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return data;
}

// Customer Service (services/customers/) — customers/customer_identifiers/customer_screenings/
// customer_contacts, selected per-request via the app_settings.customer_source toggle
// ('local'|'remote'), same shape as contract_source/mdm_source/screening_source/kanban_source.
// The fifth and final "toggle" extraction (Epic 5 of the Organization Model roadmap, deliberately
// sequenced last). This secret must match CUSTOMER_SERVICE_SECRET in that service's own env.
const CUSTOMER_SERVICE_URL = process.env.CUSTOMER_SERVICE_URL || "http://localhost:3008";
const CUSTOMER_SECRET_DEV_DEFAULT = "cargoDesk-dev-customers-service-secret-do-not-use-in-prod";
const CUSTOMER_SERVICE_SECRET = readSecret("CUSTOMER_SERVICE_SECRET", CUSTOMER_SECRET_DEV_DEFAULT);
if (CUSTOMER_SERVICE_SECRET === CUSTOMER_SECRET_DEV_DEFAULT)
  console.warn("⚠  CUSTOMER_SERVICE_SECRET not set (checked CUSTOMER_SERVICE_SECRET_FILE, then CUSTOMER_SERVICE_SECRET) — using insecure dev default. Set it (matching the customers service's own env) before deploying.");

async function callCustomerService(method, urlPath, body) {
  let r;
  try {
    r = await fetch(`${CUSTOMER_SERVICE_URL}${urlPath}`, {
      method,
      headers: { Authorization: `Bearer ${CUSTOMER_SERVICE_SECRET}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    const e = new Error("Customer Service is unreachable — try again shortly");
    e.status = 503;
    throw e;
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || `Customer service returned HTTP ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return data;
}

// Postgres migration (ARCHITECTURE.md §13) — same dual-backend driver shape as every extracted
// microservice's own lib/db.js. Real `pg` when DATABASE_URL is set; an embedded @electric-sql/
// pglite instance otherwise (local dev/test), persisted to pgdata/ at the repo root. The old
// zero-script "copy db/cargodesk.sample.db on first boot" mechanism is retired along with
// node:sqlite — MDM reference-data seeding for a fresh Postgres install goes through the same
// `npm run seed` path as any subsequent reseed (scripts/import-mdm-data.js), not an automatic
// file copy that no longer makes sense once the file isn't a SQLite database.
const { query, transaction, close: closeDb, runReadOnly } = require("./lib/db");
const { initSchema } = require("./lib/schema");

const app = express();

// Crash-safety net, part 1: every route file in this codebase registers handlers as plain
// `app.get/post/put/patch/delete(path, ...middleware, async (req,res) => {...})` with no
// try/catch — a thrown error (a bad enum value hitting a CHECK constraint, `undefined` bound
// into a node:sqlite statement, a null-property access) becomes a rejected promise Express 4
// never catches, which by default terminates the whole process (confirmed live: a single
// malformed request killed the entire API for every user). Rather than touch ~40 route files,
// patch the registration methods once, here, before any route is registered — every handler
// passed to app.get/post/put/patch/delete from this point on is wrapped so a thrown/rejected
// error is forwarded to next(err) instead of crashing the process. Route files are completely
// unaware this exists and need no changes.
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

// Crash-safety net, part 2: a final backstop for errors thrown OUTSIDE an HTTP request entirely
// (the hourly ops-automation sweep, the AIS listener's message handlers, WS frame handlers,
// scheduled OFAC/CSL syncs) — wrapAsyncHandler above only covers Express route handlers. Node's
// own default for either event is to crash the process; logging and continuing trades a small
// risk of running past a corrupted in-memory state for the much larger, already-demonstrated risk
// of one bad event taking the whole API down for every user. Route-level errors should already be
// caught by wrapAsyncHandler + the error middleware below and never reach here.
process.on("unhandledRejection", (reason) => {
  console.error("⚠ Unhandled promise rejection (process kept alive):", reason);
});
process.on("uncaughtException", (e) => {
  console.error("⚠ Uncaught exception (process kept alive):", e);
});

// Graceful shutdown — closes the DB connection cleanly before exiting. Matters a great deal
// under the embedded pglite backend specifically: a forceful kill (SIGKILL, or Windows
// `taskkill /F` against a detached process — the only option it offers) can corrupt pglite's WAL
// beyond its own crash-recovery ability ("PANIC: could not locate a valid checkpoint record",
// confirmed directly — real Postgres's pg_resetwal can repair it after the fact, but there's no
// equivalent tool bundled with pglite). SIGTERM is also how real deployments (Docker, systemd,
// most orchestrators) actually stop this process, so this isn't just a local-dev nicety.
let shuttingDown = false;
async function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n⚓  ${signal} received, shutting down gracefully...`);
  // httpServer.close() stops accepting NEW connections immediately, but its own callback only
  // fires once every EXISTING connection ends — a WebSocket (or any open keep-alive) never ends on
  // its own, so one browser tab left open can hang this indefinitely (found live, 2026-09-04: had
  // to force-kill a hung shutdown for exactly this reason). Once shutdown has started, an already-
  // open connection can't accomplish anything anyway — there's no server left to talk to — so race
  // the close against a bounded timeout rather than let something that was never going to close
  // itself hold up releasing the database, which is the part that actually matters here.
  await Promise.race([
    new Promise((resolve) => httpServer.close(resolve)),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
  // The background re-check of kept problems (validation phase 5) stops between two shipments and is waited for, so the
  // database never closes under it (the pre-release audit of 0.91.24, A2). ctx doesn't exist yet during startup: then nothing runs.
  try { ctx.validationIssues.stop(); await ctx.validationIssues.drain(5000); } catch { /* not started */ }
  try { await closeDb(); } catch (e) { console.error("Error closing database:", e.message); }
  // The archive database, when it was opened (lib/archive.js): its pglite needs the same clean close.
  try { await require("./lib/archive").close(); } catch (e) { console.error("Error closing the archive database:", e.message); }
  process.exit(0);
}
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));

// Dev-only escape hatch for the same graceful shutdown above, reachable over HTTP instead of a
// process signal. Needed because Windows has no way to deliver a real, catchable signal to a
// detached/background process from another process — `taskkill` against one always reports
// "can only be terminated forcefully," and Node's own cross-process `process.kill(pid, 'SIGINT')`
// silently just force-kills on Windows too (confirmed directly) — so SIGINT/SIGTERM above can
// only ever be exercised by Ctrl+C on a process's own attached console, never scripted. This
// route gives local tooling a real way to stop the process cleanly either way. Inert outside
// development (checked first, before the loopback check, so it fails the same way regardless of
// which guard would have caught it) and only ever answers on the loopback interface.
// ?stack=1 stops the whole `npm run dev` stack first (the services and Vite, lib/dev-stack.js, 2026-12-16): without it, the
// monolith alone, as CI and the test runners need for a restart.
const devStack = require("./lib/dev-stack");
async function stopDevStackThenShutdown(why) {
  try { await devStack.stopStack(devStack.stackTargets()); } catch (e) { console.error("Stopping the dev stack:", e.message); }
  gracefulShutdown(why);
}
if (process.env.NODE_ENV !== "production") {
  app.post("/internal/dev/shutdown", (req, res) => {
    const ip = req.socket.remoteAddress || "";
    if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(ip)) return res.status(403).end();
    const stack = req.query.stack === "1";
    res.json({ ok: true, stack });
    if (stack) stopDevStackThenShutdown("HTTP /internal/dev/shutdown?stack=1");
    else gracefulShutdown("HTTP /internal/dev/shutdown");
  });
}

// ─── Security headers (ARCHITECTURE.md §11 L1) ─────────────────────────────
// Only meaningful in production — the dev workflow serves the frontend from Vite's own server
// on :5173 (untouched by anything set here), Express here only serves API JSON responses plus,
// in NODE_ENV=production, the built static bundle (app.use(express.static) below). style-src
// needs 'unsafe-inline' since every component here styles via a plain `style={{}}` attribute
// (no CSS files at all, see CLAUDE.md) rather than className/stylesheet rules. The three
// external domains below are real, live dependencies this app actually calls from the browser
// — found only by loading a real production build and watching the console, not by grepping
// source (App.jsx injects the Google Fonts <link> via document.createElement, which a plain
// text search missed the first time): fonts.googleapis.com (the stylesheet link itself),
// fonts.gstatic.com (the font FILES that stylesheet references), and both open-meteo.com
// subdomains (the Dashboard/Landing weather widget's geocoding + forecast calls). Nothing else
// is allowlisted — every other external call in this app (FX rates via frankfurter.app, AIS via
// aisstream.io) happens server-side, never from the browser, so CSP doesn't apply to them at all.
app.use((req, res, next) => {
  res.setHeader("Content-Security-Policy",
    "default-src 'self'; script-src 'self'; " +
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "img-src 'self' data:; font-src 'self' https://fonts.gstatic.com; " +
    "connect-src 'self' ws: wss: https://api.open-meteo.com https://geocoding-api.open-meteo.com; " +
    "object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});

// Carrier webhook signature verification (routes/carrier-webhooks.js, TKT-KG4E49 story 4) needs
// the exact raw request bytes an HMAC was computed over — the global express.json() below would
// otherwise parse and re-serialize the body first, and a re-stringified JSON.stringify(req.body)
// is not guaranteed byte-identical to what the carrier actually signed. Scoped to exactly this
// one path, registered ahead of the global json() parser — Express only applies path-scoped
// middleware to matching requests, so no other route is affected.
app.use("/api/carrier-webhooks", express.raw({ type: "*/*" }));
// A shipment's QA export carries its documents (base64), so an import can be far bigger than any other request
// (routes/shipment-transfer.js); parsed here, ahead of the global limit, for that path only.
app.use("/api/shipment-import", express.json({ limit: "300mb" }));
app.use(express.json({ limit: "25mb" }));
// The AI Assistant's lookups (lib/ai-tools.js) call this API as the user with X-CargoDesk-Agent: readonly;
// such a request runs in read-only mode, where lib/db.js refuses every statement that changes data.
// Anyone may send the header: it can only take rights away from the request that carries it.
app.use((req, res, next) => (req.get("X-CargoDesk-Agent") === "readonly" ? runReadOnly(next) : next()));

// ─── Helpers ─────────────────────────────────────────────────────────────────

const uid = () => Math.random().toString(36).slice(2,8).toUpperCase();
const ok  = (res, data, status = 200) => res.status(status).json(data);
const err = (res, msg, status = 400) => res.status(status).json({ error: msg });
const isUniqueViolation = e => e?.code === "23505";
const isForeignKeyViolation = e => e?.code === "23503";
// First place in the codebase validating a free-typed lat/lng pair — port_locations' own
// latitude/longitude is trusted/curated import data, never user-typed, so nothing like this
// existed before. Per-field, not both-or-neither: cell-level onBlur-flush editing can legitimately
// save one of the pair a moment before the other is typed.
const validCoord = (v, min, max) => v === null || v === undefined || v === ''
  ? true : Number.isFinite(Number(v)) && Number(v) >= min && Number(v) <= max;

const { applyChargeDefaults } = require("./lib/charge-defaults")({ query, uid });

// ─── Schema ───────────────────────────────────────────────────────────────────
// Full Postgres DDL lives in lib/schema.js's initSchema() (93 tables, translated from the live
// SQLite database's own sqlite_master as ground truth — see ARCHITECTURE.md §13). The ~1,600
// lines this used to be (a base CREATE TABLE block + a ~150-statement ADD-COLUMN migrations array
// + several guarded create-copy-swap rebuilds for constraints SQLite can't ALTER around) are gone
// entirely: Postgres's initSchema() already creates every table in its final shape directly, and
// every guarded rebuild (shipment_schedules' nullable owner, the carrier_agents restructure, the
// carrier_eadapter_configs per-office rescoping) is superseded the same way every prior phase's
// guarded rebuilds were — the final shape is just the schema now. A handful of one-time DATA
// backfills (contract_container_types/imdg_classes from contracts' old JSON columns, sailing_legs
// from schedule_legs) only ever mattered for rows already present in the legacy SQLite database
// and have nothing to act on in a fresh Postgres install — dropped rather than ported.
let schemaReadyPromise = initSchema(query).catch(e => {
  console.error("Failed to initialize database schema:", e);
  process.exit(1);
});

// Always empty now — initSchema() either fully succeeds or crashes the boot via the catch
// above, unlike the old migrations array's per-statement try/catch loop (which tolerated the
// expected "duplicate column" case on every restart and collected only genuine failures here
// for GET /api/health to surface). Kept so that route's response shape is unchanged.
const migrationFailures = [];


const UPLOADS_DIR = path.join(__dirname, "uploads", "documents");
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// ─── Port → trade lane index (for access-scope filtering + tradeLane display) ─
// Read synchronously on every shipment mapped (mapShipment, matchesScopeItem) — this MUST stay
// an in-memory cache, never a live per-call fetch, in either mdm_source mode. 'remote' mode
// rebuilds it from the MDM Service's one bulk GET /internal/port-lanes-index instead of the local
// 4-table JOIN; the trigger points (after a country_trade_lanes-mutating route) are unchanged.
const portLanesMap = {};
const PORT_LANES_SQL = `
  SELECT DISTINCT pl.unlocode, tl.code AS lane_code
  FROM port_locations pl
  JOIN countries c ON c.iso2 = pl.country_code
  JOIN country_trade_lanes ctl ON ctl.iso2 = c.iso2
  JOIN trade_lanes tl ON tl.code = ctl.lane_code
`;
async function rebuildPortLanesMap() {
  try {
    const plRows = ((await getSettings()).mdm_source || "local") === "remote"
      ? await callMdmService("GET", "/internal/port-lanes-index")
      : await query(PORT_LANES_SQL);
    for (const key of Object.keys(portLanesMap)) delete portLanesMap[key];
    for (const r of plRows) {
      if (!portLanesMap[r.unlocode]) portLanesMap[r.unlocode] = new Set();
      portLanesMap[r.unlocode].add(r.lane_code);
    }
    console.log(`  ✔ Port→lane index rebuilt for ${Object.keys(portLanesMap).length} ports`);
  } catch (e) {
    console.warn("  ⚠ Port→lane index failed:", e.message);
  }
}

// ─── Port → country index (for country-code access filtering) ─────────────────
// Deliberately built ONCE at boot and never refreshed thereafter, in both modes — a pre-existing
// staleness characteristic (a port's country_code changing via PUT doesn't reach this map until
// restart) that this cut preserves rather than fixes. 'remote' mode does one bulk GET
// /internal/port-country-map instead of the local read.
const portCountryMap = {};
async function rebuildPortCountryMap() {
  try {
    const pcRows = ((await getSettings()).mdm_source || "local") === "remote"
      ? await callMdmService("GET", "/internal/port-country-map")
      : await query("SELECT unlocode, country_code FROM port_locations WHERE country_code IS NOT NULL AND country_code != ''");
    for (const r of pcRows) portCountryMap[r.unlocode] = r.country_code;
    console.log(`  ✔ Port→country map built for ${Object.keys(portCountryMap).length} ports`);
  } catch (e) {
    console.warn("  ⚠ Port→country map failed:", e.message);
  }
}

// Pre-declared here so broadcastMessage / recomputeSpaceBadge (defined below) can close over it;
// the WebSocket handler in this same file populates it after the server starts.
const shipmentSubs = new Map();

// ─── Backfill user roles array ────────────────────────────────────────────────
// Not purely historical: seedAdmin/seedTestFixtureAdmin below only ever set the singular `role`
// column, never `roles` — every freshly-seeded account needs this to run right after, every boot.
async function backfillUserRoles() {
  try {
    const toUpdate = await query("SELECT id, role FROM users WHERE roles IS NULL OR roles = ''");
    for (const u of toUpdate) {
      await query("UPDATE users SET roles = $1 WHERE id = $2", [JSON.stringify([u.role || 'viewer']), u.id]);
    }
    if (toUpdate.length) console.log(`  ✔ Backfilled roles[] for ${toUpdate.length} user(s)`);
  } catch (e) { console.warn("  ⚠ User roles backfill:", e.message); }
}

// ─── Seed admin user ──────────────────────────────────────────────────────────

// Was hardcoded to the maintainer's own personal email/name — harmless for a single-operator
// local dev DB, but wrong for anyone else's fresh clone (a stranger self-hosting this repo has
// no way to know or use that login) and stale against what README.md/CLAUDE.md already
// documented as "the" default. Now reads ADMIN_EMAIL/ADMIN_PASSWORD if set (e.g. in .env),
// falling back to the generic default the docs describe — same disclosed-insecure-default
// tradeoff as JWT_SECRET etc., logged loudly so it's never mistaken for a real credential.
// Named (not an anonymous IIFE) so the admin "Reset Demo Data" panel can re-invoke this exact
// same bootstrap after wiping the users table — the database ends up in exactly the state a
// truly fresh boot would produce, not a bespoke new one.
async function seedAdmin() {
  const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@cargodesk.com";
  const TEMP_PW    = process.env.ADMIN_PASSWORD || "admin123";
  const [exists] = await query("SELECT id FROM users WHERE email = $1", [ADMIN_EMAIL]);
  if (!exists) {
    await query(
      "INSERT INTO users (id, email, name, password_hash, role, is_active, created_at) VALUES ($1, $2, $3, $4, 'admin', TRUE, now()::text)",
      [`USR-${uid()}`, ADMIN_EMAIL, "Admin", bcrypt.hashSync(TEMP_PW, 10)]
    );
    console.log(`\n⚓  Admin user created: ${ADMIN_EMAIL}`);
    console.log(`   Temporary password : ${TEMP_PW}`);
    console.log(`   Change it via the User Management panel.\n`);
  }
}

// Test-fixture admin — every one of the ~30 backend test files, both Cypress suites, and this
// session's own CDP verification scripts all hardcode this exact account as a documented
// prerequisite ("Admin account: claudeagent@localhost / TestFixture!2026Zq", see any
// tests/*.test.js file header) — but nothing ever actually created it. It only ever existed
// because this project's own long-lived local cargodesk.db had it created manually at some
// point; a genuinely fresh database (every CI run, always) had no way to reproduce it. This is
// why `npm test`/Cypress have never actually passed in CI even after `npm ci` itself started
// working again — confirmed directly: CI's first real failure past the dependency fix was
// `Fatal: Login failed (401)` on the very first test file. Idempotent and unconditional, same
// as seedAdmin() above — same disclosed-insecure-default tradeoff, since it's a fixed, publicly
// documented password purely for automated verification, never meant to gate anything real.
//
// NEVER in production. That password is published in this repo, and there is no environment override for
// it (unlike seedAdmin's ADMIN_EMAIL/ADMIN_PASSWORD), so a production deployment — the Docker image sets
// NODE_ENV=production, as does every real deployment (see routes/auth.js) — would otherwise ship an ADMIN
// login anyone could read off GitHub. CI runs with NODE_ENV=test and local dev leaves it unset, so tests are
// unaffected. The guard lives inside the function so both callers are covered: the boot chain below and the
// Reset Demo Data panel (routes/admin-reset.js). BREAK_GLASS_EMAILS' production default moves off this
// account for the same reason.
async function seedTestFixtureAdmin() {
  if (process.env.NODE_ENV === "production") return;
  const EMAIL = "claudeagent@localhost";
  const PW    = "TestFixture!2026Zq";
  const [exists] = await query("SELECT id FROM users WHERE email = $1", [EMAIL]);
  if (!exists) {
    await query(
      "INSERT INTO users (id, email, name, password_hash, role, is_active, created_at) VALUES ($1, $2, $3, $4, 'admin', TRUE, now()::text)",
      [`USR-${uid()}`, EMAIL, "Test Fixture Admin", bcrypt.hashSync(PW, 10)]
    );
    console.log(`⚓  Test-fixture admin created: ${EMAIL} (used by the automated test suite)`);
  }
}

// ─── Seed document-signing certificate ────────────────────────────────────────
// Pure JS (node-forge) — safe to run unconditionally every boot, unlike the browser this
// cert will eventually be used alongside for rendering, which only needs to resolve lazily
// at render time so a machine with no browser installed yet still starts up fine.

async function seedSigningCert() {
  try {
    const [exists] = await query("SELECT id FROM org_signing_certs WHERE status = 'active'");
    if (exists) return;
    const cert = generateSelfSignedSigningCert();
    await query(`INSERT INTO org_signing_certs
      (id, cert_pem, private_key_pem, p12_base64, p12_passphrase, fingerprint_sha256, subject, not_before, not_after, status, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active', now()::text)`,
      [`CERT-${uid()}`, cert.certPem, cert.privateKeyPem, cert.p12Base64, cert.p12Passphrase,
        cert.fingerprintSha256, cert.subject, cert.notBefore, cert.notAfter]);
    console.log(`  ✔ Document-signing certificate generated (fingerprint ${cert.fingerprintSha256.slice(0, 16)}...)`);
  } catch (e) { console.warn("  ⚠ Document-signing cert bootstrap:", e.message); }
}

// ─── Boot sequence ──────────────────────────────────────────────────────────
// Every seed/bootstrap step above needs the schema to exist first, and each other needs to run
// in this order (roles backfill after the two account seeds create rows that need it); chained
// onto schemaReadyPromise itself so a later `await schemaReadyPromise` (nothing currently needs
// to) would see every one of these settle too. rebuildPortLanesMap/rebuildPortCountryMap don't
// gate anything else, so they're fired off after but not folded into the chain — a failure there
// already just warns (see their own try/catch), same as before this migration.
schemaReadyPromise = schemaReadyPromise
  .then(() => seedAdmin())
  .then(() => seedTestFixtureAdmin())
  .then(() => backfillUserRoles())
  .then(() => seedSigningCert());
schemaReadyPromise.then(() => { rebuildPortLanesMap(); rebuildPortCountryMap(); }).catch(() => {});

// ─── App Settings ─────────────────────────────────────────────────────────────

// Async-ified ahead of the eventual Postgres driver swap (ARCHITECTURE.md §13) — same standalone
// prerequisite as logEntityEvent above. Every one of its 58 real call sites (excluding
// services/screening/server.js's own unrelated, already-async, same-named local function) was
// converted to `await` it and its enclosing function made `async`.
async function getSettings() {
  // idleTimeoutMinutes comes from config/app-settings.yaml (lib/staticConfig.js), not the
  // app_settings table — deliberately static/code-deploy config, not a runtime Settings toggle.
  // Merged into the same flat response so the frontend needs no second fetch for it.
  try {
    const rows = await query("SELECT key, value FROM app_settings");
    const dbSettings = Object.fromEntries(rows.map(r => [r.key, r.value]));
    return { ...dbSettings, idleTimeoutMinutes: String(staticConfig.session.idleTimeoutMinutes) };
  } catch { return { idleTimeoutMinutes: String(staticConfig.session.idleTimeoutMinutes) }; }
}

// Seed defaults (INSERT OR IGNORE — never overwrite saved user choices)
const SETTING_DEFAULTS = {
  api_fx_enabled:             'true',
  api_fx_interval_value:      '1',
  api_fx_interval_unit:       'days',
  api_weather_enabled:        'true',
  api_weather_interval_value: '1',
  api_weather_interval_unit:  'days',
  api_ofac_enabled:           'true',
  api_ofac_interval_value:    '1',
  api_ofac_interval_unit:     'weeks',
  // Multi-list denied-party screening beyond OFAC SDN — BIS Denied Persons/Entity/Unverified/
  // Military End User Lists, State Dept ITAR Debarred + Nonproliferation Sanctions, and 5 more
  // OFAC-family lists. Defaults on, same posture as OFAC itself (see api_ofac_enabled above) —
  // narrower screening is never the safer default for a compliance feature.
  api_csl_enabled:            'true',
  api_csl_interval_value:     '1',
  api_csl_interval_unit:      'weeks',
  finance_view_enabled:       'true',
  api_ws_enabled:             'true',
  api_shipments_enabled:      'true',
  api_contracts_enabled:      'true',
  api_customers_enabled:      'true',
  api_carriers_enabled:       'true',
  api_vessels_enabled:        'true',
  api_ports_enabled:          'true',
  api_sysmsg_enabled:         'true',
  ai_agent_enabled:           '0',
  ai_endpoint:                '',
  ai_model:                   'claude-haiku-5-5',
  ai_api_key:                 '',
  ai_system_prompt:           '',
  // The AI Assistant's manual search (lib/assistant-knowledge.js): an OpenAI-compatible
  // /v1/embeddings endpoint, e.g. a local Ollama's. Blank = full-text search only.
  ai_embedding_endpoint:      '',
  ai_embedding_model:         'embeddinggemma',
  // Document extraction (POST /api/ai/extract-document) on its own model when set, so the chat can run
  // on a local text-only model while invoices are still read by Claude. Blank = the chat settings.
  ai_extract_endpoint:        '',
  ai_extract_model:           '',
  ai_extract_api_key:         '',
  // 'local' (default) = the monolith's own in-process contracts/contract_legs/contract_rates/
  // contract_routings tables, exactly as today. 'remote' = the standalone Contract Management
  // Service (services/contract-management/, see CONTRACT_SERVICE_URL above). A one-way cutover
  // lever, not a live bidirectional sync — see routes/contracts.js's callContractService callers.
  contract_source:            'local',
  // 'local' (default) = the monolith's own in-process carriers/vessels/port_locations/
  // linked_ports/trade_lanes/country_trade_lanes/regions/countries/commodities/carrier_agents
  // tables, exactly as today. 'remote' = the standalone MDM Service (services/mdm/, see
  // MDM_SERVICE_URL above). Same one-way-cutover-lever shape as contract_source.
  mdm_source:                 'local',
  // Same one-way cutover lever as contract_source/mdm_source above, for the Screening Service
  // (services/screening/) — sanctions_entries/sanctions_syncs.
  screening_source:           'local',
  // Same one-way cutover lever as the three above, for the Kanban/Testing Service
  // (services/kanban/) — tickets/ticket_links/test_items/test_case_links/kb_projects/
  // kb_versions/kb_columns.
  kanban_source:              'local',
  // Same one-way cutover lever as the four above, for the Customer Service (services/customers/)
  // — customers/customer_identifiers/customer_screenings/customer_contacts. customer_documents
  // and customer_roles are deliberately NOT part of this toggle — see ARCHITECTURE.md §8.1's
  // "Customer-specific notes" for why.
  customer_source:            'local',
  // Freight Audit & Payment — a carrier invoice line whose |variance| exceeds this percentage of
  // the expected (contracted/accrued) amount is flagged 'variance' instead of auto-'matched'.
  // One flat global tolerance, not per-carrier/per-charge-type rules — the configurable-rule-
  // library depth real FAP vendors build is deliberately out of scope for this pass.
  fap_variance_tolerance_pct: '2',
  // Reports (routes/reports.js) — a region/country/carrier whose GP% falls below this is
  // flagged and sorted to the top of the list, so "where are we losing money" is a glance, not
  // a scan. '' (not '0') means unset/no target — a real 0% target is a legitimate (if unusual)
  // choice and must stay distinguishable from "nobody's configured this yet". One flat global
  // number, not per-lane/per-region targets — same simplification fap_variance_tolerance_pct
  // above already makes for the identical reason; a real per-region target scheme is a
  // meaningfully bigger feature (needs its own table + management UI), not a v1 default.
  gp_target_pct: '',
  // The following 21 keys existed in the old SQLite migrations array's own INSERT OR IGNORE
  // defaults but were missed when SETTING_DEFAULTS was first ported over during the server.js
  // core conversion — caught live via the full test-suite pass (container-packages.test.js's own
  // "dg_compliance_* keys are seeded" assertion has nothing to find on a genuinely fresh
  // database). Restored verbatim from that array rather than re-guessed. The four dg_compliance_*
  // keys among them went on 2026-10-29: the DG emergency contact is now the shipper's own, on its
  // customer profile (the user's call), and nothing reads them any more.
  login_max_attempts:     '5',
  login_lockout_minutes:  '30',
  jwt_lifetime_hours:     '8',
  password_expiry_days:   '90',
  sso_enabled:            '0',
  sso_tenant_id:          '',
  sso_client_id:          '',
  sso_client_secret:      '',
  sso_redirect_uri:       '',
  sso_default_role:       'operator',
  sso_frontend_url:       'http://localhost:5173',
  // Off by default — see BREAK_GLASS_EMAILS above. When on alongside sso_enabled, POST
  // /api/auth/login rejects every account except the break-glass set, so Entra's own
  // MFA/Conditional Access/group-assignment policy is the only real door in.
  sso_enforce_exclusive:  '0',
  shipment_sidebar_order: '[]',
  demo_schedules_enabled: 'true',
  api_ais_enabled:        'false',
  ais_provider:           'aisstream',
  ais_api_key:            '',
  // The built-in DCSA carrier simulator in production (lib/dcsa-simulator; always on elsewhere).
  dcsa_demo_carrier_enabled: 'false',
  // Shipment imports (QA export, 2026-11-13, §8.50): outside production always allowed; in production only while an
  // admin has this on (a staging server running in production mode).
  shipment_import_enabled: 'false',
  // Booking escalations (Epic TKT-ASIYFL, App Settings → Bookings): the group OCC/BK's Escalate
  // pop-up pre-selects and automatic escalations go to; hours without a carrier decision before a
  // booking counts as unanswered; whether Trade/AY may escalate further to the Trade Managers;
  // what makes a confirmation "with changes" (JSON: vessel, dates + toleranceDays, equipment, ports).
  booking_escalation_default_group: 'occ_ay',
  booking_no_answer_hours:          '2',
  booking_escalation_trade_level:   'true',
  booking_change_rules:             '{"vessel":true,"dates":true,"toleranceDays":1,"equipment":true,"ports":true}',
  // GL Export's 3 standing control accounts — a charge code with no gl_account_mappings row
  // falls into gl_control_account_unmapped instead of silently dropping. 3 fixed keys don't earn
  // a whole dedicated table; they ride the existing generic settings GET/PUT.
  gl_control_account_ar:        '',
  gl_control_account_ap:        '',
  gl_control_account_unmapped:  '',
  // VAT control accounts (TKT-AEPGWA) — output VAT payable on sales, input VAT receivable on purchases.
  gl_control_account_vat_output: '',
  gl_control_account_vat_input:  '',
};
async function seedSettingDefaults() {
  await transaction(async (tx) => {
    for (const [k, v] of Object.entries(SETTING_DEFAULTS))
      await tx.query("INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING", [k, v]);
  });
}
schemaReadyPromise = schemaReadyPromise.then(() => seedSettingDefaults());

// The settings whose values are credentials: masked by GET /api/settings, admin-only to change, and
// never written to the admin log (routes/system.js). One list for all three.
const SECRET_SETTING_KEYS = ["sso_client_secret", "ai_api_key", "ais_api_key", "ai_extract_api_key"];
// Until 2026-11-01 the admin log's SETTINGS_UPDATED entries skipped only keys named "secret" or
// "password", so ai_api_key and ais_api_key values were stored there in plain text (a real AIS key
// among them). Blanked on every start; idempotent, and only rows still holding a value are rewritten.
async function redactSecretsInAdminLog() {
  const rows = await query(
    "SELECT id, details FROM admin_events WHERE action = 'SETTINGS_UPDATED' AND (" +
    SECRET_SETTING_KEYS.map((_, i) => `details LIKE $${i + 1}`).join(" OR ") + ")",
    SECRET_SETTING_KEYS.map(k => `%"${k}"%`));
  let redacted = 0;
  for (const row of rows) {
    let details;
    try { details = JSON.parse(row.details || "{}"); } catch { continue; }
    let changed = false;
    for (const k of SECRET_SETTING_KEYS) {
      if (k in details && details[k] !== "[redacted]") { details[k] = "[redacted]"; changed = true; }
    }
    if (!changed) continue;
    await query("UPDATE admin_events SET details = $1 WHERE id = $2", [JSON.stringify(details), row.id]);
    redacted++;
  }
  if (redacted) console.log(`Admin log: blanked stored credential values in ${redacted} settings entries`);
}
schemaReadyPromise = schemaReadyPromise.then(() => redactSecretsInAdminLog().catch(e => console.error("redactSecretsInAdminLog:", e.message)));

// Default rows for four admin-maintained registries — carried over from the old SQLite
// migrations array's own hardcoded INSERT OR IGNORE statements (pack/container type defs,
// duty-rate chapters, invoice status reason codes), which initSchema() deliberately doesn't
// reproduce (it only ever creates table STRUCTURE, never seed DATA). Missed during the
// server.js core conversion — caught live via the full test-suite pass, since
// tests/container-packages.test.js's "seeded defaults present" assertion has nothing to find on
// a genuinely fresh database. ON CONFLICT DO NOTHING — never overwrites an admin's own edits to
// these same rows (id-conflict, matching the original's INSERT OR IGNORE semantics exactly).
async function seedRegistryDefaults() {
  await transaction(async (tx) => {
    const packTypes = [
      ['ptd-pallet', 'PALLET', 'Pallet', '🟫', 10],
      ['ptd-carton', 'CARTON', 'Carton', '📦', 20],
      ['ptd-case', 'CASE', 'Case', '🗄️', 30],
      ['ptd-crate', 'CRATE', 'Crate', '🪵', 40],
      ['ptd-drum', 'DRUM', 'Drum', '🛢️', 50],
      ['ptd-box', 'BOX', 'Box', '📦', 60],
      ['ptd-bag', 'BAG', 'Bag', '🛍️', 70],
      ['ptd-bundle', 'BUNDLE', 'Bundle', '🎋', 80],
      ['ptd-other', 'OTHER', 'Other', '📄', 90],
    ];
    const now = new Date().toISOString();
    for (const [id, code, label, icon, sortOrder] of packTypes) {
      await tx.query(
        "INSERT INTO pack_type_definitions (id,code,label,icon,sort_order,is_active,created_at) VALUES ($1,$2,$3,$4,$5,TRUE,$6) ON CONFLICT (id) DO NOTHING",
        [id, code, label, icon, sortOrder, now]
      );
    }

    const containerTypes = [
      ['ctd-20dc', '20DC', '20', 'DC', 1, '20ft Dry Container', 'Standard dry cargo — general goods, non-temperature-sensitive', 10],
      ['ctd-40dc', '40DC', '40', 'DC', 2, '40ft Dry Container', 'Standard dry cargo — general goods, non-temperature-sensitive', 20],
      ['ctd-40hc', '40HC', '40', 'HC', 2, '40ft High Cube', 'Extra interior height (9\'6") for voluminous or tall cargo', 30],
      ['ctd-20rf', '20RF', '20', 'RF', 1, '20ft Reefer', 'Temperature-controlled — food, pharma, cold-chain cargo', 40],
      ['ctd-40rf', '40RF', '40', 'RF', 2, '40ft Reefer', 'Temperature-controlled — food, pharma, cold-chain cargo', 50],
      ['ctd-20ot', '20OT', '20', 'OT', 1, '20ft Open Top', 'Removable roof — machinery, lumber, crane-loaded cargo', 60],
      ['ctd-40ot', '40OT', '40', 'OT', 2, '40ft Open Top', 'Removable roof — machinery, lumber, crane-loaded cargo', 70],
      ['ctd-20fr', '20FR', '20', 'FR', 1, '20ft Flat Rack', 'Collapsible ends — heavy machinery, vehicles, oversized loads', 80],
      ['ctd-40fr', '40FR', '40', 'FR', 2, '40ft Flat Rack', 'Collapsible ends — heavy machinery, vehicles, oversized loads', 90],
      ['ctd-20tk', '20TK', '20', 'TK', 1, '20ft Tank', 'Liquid bulk — chemicals, food-grade liquids, petroleum products', 100],
      ['ctd-40tk', '40TK', '40', 'TK', 2, '40ft Tank', 'Liquid bulk — chemicals, food-grade liquids, petroleum products', 110],
      // 45' High Cube (DCSA phase 3, 2026-10-28): 2 TEU, as a 40' against allocations.
      ['ctd-45hc', '45HC', '45', 'HC', 2, '45ft High Cube', 'Extra length and height (45ft × 9ft 6in) — high-volume, light cargo', 120],
    ];
    const { isoEquipmentCode } = require("./lib/dcsa/codes");
    for (const [id, code, size, type, teu, label, description, sortOrder] of containerTypes) {
      await tx.query(
        "INSERT INTO container_type_definitions (id,code,size,type,teu,label,description,sort_order,is_active,created_at,iso_code) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,TRUE,$9,$10) ON CONFLICT (id) DO NOTHING",
        [id, code, size, type, teu, label, description, sortOrder, now, isoEquipmentCode(code) || ""]
      );
    }

    const dutyChapters = [
      ['84', 'Machinery & mechanical appliances', 2.5],
      ['85', 'Electrical machinery & electronics', 2.6],
      ['61', 'Apparel, knitted or crocheted', 16.0],
      ['62', 'Apparel, not knitted or crocheted', 16.0],
      ['64', 'Footwear', 11.0],
      ['94', 'Furniture & lighting', 0.0],
      ['39', 'Plastics & articles thereof', 5.0],
      ['73', 'Articles of iron or steel', 3.0],
      ['87', 'Vehicles & parts', 2.5],
      ['95', 'Toys, games & sports equipment', 0.0],
      ['22', 'Beverages & spirits', 3.0],
      ['09', 'Coffee, tea, spices', 0.0],
      ['42', 'Leather goods, bags & luggage', 8.0],
    ];
    for (const [hsChapter, label, ratePct] of dutyChapters) {
      await tx.query(
        "INSERT INTO duty_rate_chapters (hs_chapter,label,rate_pct,created_at) VALUES ($1,$2,$3,$4) ON CONFLICT (hs_chapter) DO NOTHING",
        [hsChapter, label, ratePct, now]
      );
    }

    const reasonCodes = [
      ['IRC-END-OF-MONTH', 'END_OF_MONTH_TERMS', 'Customer pays on a fixed end-of-month cycle — expected once their cycle closes, not within standard terms'],
      ['IRC-DISPUTE', 'DISPUTE', 'Customer disputes the invoice amount or line items'],
      ['IRC-PENDING-DOCS', 'PENDING_DOCS', 'Awaiting supporting documentation before the customer will process payment'],
      ['IRC-INTERNAL-DELAY', 'INTERNAL_DELAY', 'Payment confirmed by the customer, not yet reconciled internally'],
      ['IRC-OTHER', 'OTHER', 'Other — see description'],
    ];
    for (const [id, code, label] of reasonCodes) {
      await tx.query(
        "INSERT INTO invoice_status_reason_codes (id,code,label,is_active,created_at) VALUES ($1,$2,$3,TRUE,$4) ON CONFLICT (id) DO NOTHING",
        [id, code, label, now]
      );
    }
  });
}
schemaReadyPromise = schemaReadyPromise.then(() => seedRegistryDefaults());

// ─── Sanctions helpers ────────────────────────────────────────────────────────

// OFAC-embargoed country codes (2-letter ISO, extracted from port UNLOCODE prefix)
const EMBARGOED_COUNTRIES = new Set([
  'CU', // Cuba
  'IR', // Iran
  'KP', // North Korea (DPRK)
  'SY', // Syria
  'RU', // Russia
  'BY', // Belarus
  'MM', // Myanmar
  'ZW', // Zimbabwe
  'SS', // South Sudan
  'CF', // Central African Republic
  'LY', // Libya
  'SO', // Somalia
  'YE', // Yemen
  'VE', // Venezuela
  'SD', // Sudan
  'ER', // Eritrea
]);

const normSanctionName = s =>
  (s || '').toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();

// In-memory index: normalized name/alias → entry metadata
const sanctionsMap = new Map();

// Bug fix (found auditing this for the Screening Service extraction): this used to do
// `sanctionsMap = new Map()` — a REASSIGNMENT of the module-level variable, not an in-place
// mutation. ctx.sanctionsMap is captured once, by value, when the ctx object literal is built;
// routes/customers.js destructures it once at route-registration time. Any reload after boot (a
// manual sync, a CSL sync, a CSV import, either scheduled timer) reassigned this variable to a
// brand-new Map — screenShipmentById (defined here, closes over the variable directly) always
// saw the fresh one, but routes/customers.js's own captured reference stayed frozen at whatever
// the map was at ctx-build time forever, silently never seeing a later reload. screenCustomer()/
// GET /api/customers/:id/sanctions-check were affected; screenShipmentById was not. Fixed by
// mutating the existing Map in place (.clear() + refill) so every already-captured reference,
// however it was obtained, stays valid across every future reload — a prerequisite for the new
// remote-mode poll-refresh below, which would otherwise "work" for screenShipmentById and
// silently never reach screenCustomer, worse than today's already-rare bug.
async function loadSanctionsIndex() {
  let rows;
  if (((await getSettings()).screening_source || 'local') === 'remote') {
    try { rows = await callScreeningService("GET", "/internal/sanctions/entries/export"); }
    catch (e) { console.warn("  ⚠ Sanctions index reload from Screening Service failed:", e.message); return; }
  } else {
    rows = await query("SELECT source, entity_name, entity_type, program, aliases_norm FROM sanctions_entries");
  }
  sanctionsMap.clear();
  for (const r of rows) {
    const meta = { entityName: r.entity_name, entityType: r.entity_type, program: r.program, source: r.source };
    sanctionsMap.set(normSanctionName(r.entity_name), meta);
    try {
      for (const alias of JSON.parse(r.aliases_norm || '[]')) {
        if (!sanctionsMap.has(alias)) sanctionsMap.set(alias, meta);
      }
    } catch {}
  }
}
schemaReadyPromise.then(() => loadSanctionsIndex()).catch(() => {}); // internal try/catch already logs, this just guards the unhandled-rejection case

// ─── OFAC SDN sync (extracted so route and scheduler both call it) ─────────────

function httpsGetFollowRedirects(url, depth = 0, reqHeaders = {}) {
  return new Promise((resolve, reject) => {
    if (depth > 5) return reject(new Error("Too many redirects"));
    const opts = { rejectUnauthorized: false, headers: reqHeaders };
    https.get(url, opts, r => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        r.resume();
        const next = r.headers.location.startsWith("http")
          ? r.headers.location
          : new URL(r.headers.location, url).href;
        return resolve(httpsGetFollowRedirects(next, depth + 1, reqHeaders));
      }
      if (r.statusCode !== 200) { r.resume(); return reject(new Error(`OFAC returned HTTP ${r.statusCode}`)); }
      resolve(r);
    }).on("error", reject);
  });
}

async function syncOfacSdn() {
  if (((await getSettings()).screening_source || 'local') === 'remote') {
    const r = await callScreeningService("POST", "/internal/sanctions/sync");
    await loadSanctionsIndex();
    await rescreenActiveShipments();
    await rescreenAllCustomers();
    return r;
  }
  // Treasury.gov's own WAF rejects a bare Node https.get with no User-Agent/Accept headers
  // (`https.get` sends neither by default) as bot traffic — a real 403, not a CargoDesk
  // permission gate (this route has none, see routes/sanctions.js's own comment). A plain
  // browser-shaped header set is enough to pass.
  const resp = await httpsGetFollowRedirects("https://www.treasury.gov/ofac/downloads/sdn.xml", 0, {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    "Accept": "application/xml,text/xml,*/*",
  });
  const xml = await new Promise((resolve, reject) => {
    const bufs = [];
    resp.on("data", c => bufs.push(c));
    resp.on("end", () => resolve(Buffer.concat(bufs).toString("utf8")));
    resp.on("error", reject);
  });

  const entries = [];
  for (const block of xml.split("<sdnEntry>").slice(1)) {
    const end = block.indexOf("</sdnEntry>");
    if (end === -1) continue;
    const e      = block.substring(0, end);
    const get    = tag => { const m = e.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)); return m ? m[1].trim() : ""; };
    const getAll = tag => [...e.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, "g"))].map(m => m[1].trim());
    const last   = get("lastName");
    if (!last) continue;
    const first      = get("firstName");
    const name       = first ? `${first} ${last}` : last;
    const aliasNorms = [];
    for (const ab of [...e.matchAll(/<aka>([\s\S]*?)<\/aka>/g)]) {
      const al = (ab[1].match(/<lastName>([^<]*)<\/lastName>/) || [])[1] || "";
      const af = (ab[1].match(/<firstName>([^<]*)<\/firstName>/) || [])[1] || "";
      const a  = af ? `${af} ${al}`.trim() : al.trim();
      if (a) aliasNorms.push(normSanctionName(a));
    }
    entries.push({ refId: get("uid"), name, sdnType: get("sdnType"), programs: getAll("program").join("; "), aliasNorms });
  }

  await transaction(async (tx) => {
    await tx.query("DELETE FROM sanctions_entries WHERE source='OFAC-SDN'");
    for (const e of entries)
      await tx.query(
        `INSERT INTO sanctions_entries (id,source,ref_id,entity_name,entity_name_norm,entity_type,program,aliases_norm)
         VALUES ($1,'OFAC-SDN',$2,$3,$4,$5,$6,$7)
         ON CONFLICT (id) DO UPDATE SET source='OFAC-SDN', ref_id=$2, entity_name=$3, entity_name_norm=$4, entity_type=$5, program=$6, aliases_norm=$7`,
        [`OFAC-${e.refId}`, e.refId, e.name, normSanctionName(e.name), e.sdnType, e.programs, JSON.stringify(e.aliasNorms)]);
  });

  const now = new Date().toISOString();
  await query(
    `INSERT INTO sanctions_syncs (source,synced_at,entry_count) VALUES ('OFAC-SDN',$1,$2)
     ON CONFLICT (source) DO UPDATE SET synced_at=$1, entry_count=$2`,
    [now, entries.length]);
  await loadSanctionsIndex();
  await rescreenActiveShipments();
  await rescreenAllCustomers();
  return { source: "OFAC-SDN", syncedAt: now, entries: entries.length };
}

// ─── Consolidated Screening List sync (multi-list denied-party screening) ─────
// The US government's own Consolidated Screening List (developer.trade.gov, free, no API key)
// bundles 11 lists beyond OFAC's own SDN list into one feed — BIS's Denied Persons/Entity/
// Unverified/Military End User Lists, State Dept's ITAR Debarred (AECA) and Nonproliferation
// Sanctions lists, and 5 more OFAC-family lists beyond SDN (SSI, CAPTA, Non-SDN Menu-Based,
// Non-SDN Chinese Military-Industrial Complex, Palestinian Legislative Council). Screening OFAC
// SDN alone (this app's previous scope) misses all of these — a real compliance program checks
// the full set, not one list. The bulk feed also includes the SDN list itself; those rows are
// filtered out here since syncOfacSdn() above already owns that list under its own 'OFAC-SDN'
// source and sync cadence — this sync is additive to it, not a replacement.
//
// sanctions_entries.source/sanctions_syncs.source were already fully generic columns before this
// (confirmed: only ever written as the literal 'OFAC-SDN' until now) — no schema change needed.
// Every CSL-sourced row's `id` is prefixed 'CSL-' specifically so the delete-then-reinsert below
// can safely scope to "every row this sync owns" without having to enumerate the list names
// themselves, which the government feed could rename or add to over time.
async function syncConsolidatedScreeningList() {
  if (((await getSettings()).screening_source || 'local') === 'remote') {
    const result = await callScreeningService("POST", "/internal/sanctions/sync-csl");
    await loadSanctionsIndex();
    await rescreenActiveShipments();
    await rescreenAllCustomers();
    return result;
  }
  const r = await fetch("https://data.trade.gov/downloadable_consolidated_screening_list/v1/consolidated.json");
  if (!r.ok) throw new Error(`Consolidated Screening List returned HTTP ${r.status}`);
  const data = await r.json();
  const results = Array.isArray(data.results) ? data.results : [];
  const entries = results.filter(e => e.id && e.name && !/^Specially Designated Nationals/i.test(e.source || ""));

  await transaction(async (tx) => {
    await tx.query("DELETE FROM sanctions_entries WHERE id LIKE 'CSL-%'");
    for (const e of entries)
      await tx.query(
        `INSERT INTO sanctions_entries (id,source,ref_id,entity_name,entity_name_norm,entity_type,program,aliases_norm)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO UPDATE SET source=$2, ref_id=$3, entity_name=$4, entity_name_norm=$5, entity_type=$6, program=$7, aliases_norm=$8`,
        [`CSL-${e.id}`, e.source || "Consolidated Screening List", String(e.id), e.name,
         normSanctionName(e.name), e.type || "", (e.programs || []).join("; "),
         JSON.stringify((e.alt_names || []).map(normSanctionName))]);
  });

  const now = new Date().toISOString();
  await query(
    `INSERT INTO sanctions_syncs (source,synced_at,entry_count) VALUES ('CSL',$1,$2)
     ON CONFLICT (source) DO UPDATE SET synced_at=$1, entry_count=$2`,
    [now, entries.length]);
  await loadSanctionsIndex();
  await rescreenActiveShipments();
  await rescreenAllCustomers();
  return { source: "CSL", syncedAt: now, entries: entries.length };
}

// Organization Model Enhancement Epic 3 — after any sanctions list update (OFAC XML sync, the
// scheduled auto-sync, or a manual CSV import), re-screen every still-relevant shipment so a
// newly-added SDN entry is caught immediately instead of waiting for that shipment to be
// independently edited. Bounded to shipments that aren't Completed/Cancelled — mirrors
// CargoWise's own "rescan on list update" behavior without a full-table sweep of every
// shipment ever created, most of which are no longer operationally relevant. Same
// don't-overwrite-a-compliance-officer's-override guard every other re-screen trigger uses.
async function rescreenActiveShipments() {
  const idRows = await query("SELECT id FROM shipments WHERE status NOT IN ('Completed','Cancelled')");
  for (const { id: shipmentId } of idRows) {
    const [prev] = await query("SELECT result, overridden_at FROM shipment_screenings WHERE shipment_id=$1", [shipmentId]);
    const isOverridden = prev?.result === 'CLEAR' && prev?.overridden_at;
    if (!isOverridden) await screenShipmentById(shipmentId);
  }
}

// Organization Model Enhancement Epic 4 — the shared read-side helper the plan called for:
// given ANY customer id in a parent/child hierarchy, returns every customer id belonging to
// that same tree (root ancestor + all descendants), so a "roll up by parent" report can sum
// figures across a whole group regardless of which member's id the caller started from.
// Deliberately read-side only — the three independent customer-pointer mechanisms (shipment
// fixed FKs, shipment_parties, contracts.named_account_id) keep writing plain denormalized
// customer_id/customer_name pairs exactly as they already do everywhere else in this codebase;
// this doesn't unify or change that convention, it just reads across it for reporting.
// A caller can't know the mode in advance, so this is async unconditionally — the local branch's
// own walk-to-root-then-BFS-down logic is byte-for-byte unchanged from before this function had a
// remote branch at all. Remote does the identical walk server-side via the Customer Service's own
// GET /internal/customers/:id/group (mirrors Kanban's co-located-table-JOIN precedent) — both
// branches return the same root-first array; routes/finance.js's rootOf() depends on that order.
async function resolveCustomerGroup(customerId) {
  if (((await getSettings()).customer_source || "local") === "remote") {
    try {
      const { ids } = await callCustomerService("GET", `/internal/customers/${customerId}/group`);
      return ids;
    } catch { return [customerId]; }
  }
  let root = customerId;
  let current = customerId;
  const walked = new Set();
  while (current) {
    if (walked.has(current)) break; // safety net against a pre-existing cycle in old data
    walked.add(current);
    root = current;
    const [row] = await query("SELECT parent_customer_id FROM customers WHERE id=$1", [current]);
    current = row?.parent_customer_id || null;
  }
  const group = new Set([root]);
  const queue = [root];
  while (queue.length) {
    const id = queue.shift();
    for (const child of await query("SELECT id FROM customers WHERE parent_customer_id=$1", [id])) {
      if (!group.has(child.id)) { group.add(child.id); queue.push(child.id); }
    }
  }
  return [...group];
}

// One shared read helper for the 4 independent credit-hold/over-limit sites (routes/customers.js
// {credit-hold/release, credit-override/approve, credit-overrides/queue, invoice-deadlines/
// overdue}, routes/shipments.js's create-time warning, routes/edi.js's booking-request block,
// routes/shipment-ops.js's findCreditHold/findOverLimitBlock) — one remote shape, not four.
// Both branches return the exact same mapCustomer camelCase shape. References mapCustomer
// (assigned later in this same module, via createMappers) — safe: this function is only ever
// invoked from a request handler, long after the whole module has finished loading.
async function getCustomerRow(id) {
  if (!id) return null;
  if (((await getSettings()).customer_source || "local") === "remote") {
    try { return await callCustomerService("GET", `/internal/customers/${id}`); }
    catch { return null; }
  }
  const [r] = await query("SELECT * FROM customers WHERE id=$1", [id]);
  return r ? mapCustomer(r) : null;
}

// screenShipmentById's own read of a party's customer-level screening result — the match DECISION
// (screenCustomer, below) can never move into the Customer Service, since it depends on the
// monolith-owned sanctionsMap cache; only the already-decided result's WRITE and this READ of it
// can. Local: direct query, unchanged. Remote: the service's own write-only screening record.
async function getCustomerScreeningResult(id) {
  if (!id) return null;
  if (((await getSettings()).customer_source || "local") === "remote") {
    try { return (await callCustomerService("GET", `/internal/customers/${id}/screening`))?.result || null; }
    catch { return null; }
  }
  const [row] = await query("SELECT result FROM customer_screenings WHERE customer_id=$1", [id]);
  return row?.result || null;
}

// Organization Model Enhancement Epic 3 — customer-level and shipment-level screening previously
// never cross-referenced: a customer flagged HIT here stayed invisible on any shipment
// referencing it until that shipment was independently edited (which re-derives by name-match
// anyway, just lazily). Now screenCustomer() immediately re-screens every shipment that
// references this customer via any of its 13 possible party slots — the 4 fixed FK columns plus
// shipment_parties — so a HIT propagates the moment it's discovered, not later. shipments/
// shipment_parties are permanently monolith-owned regardless of customer_source, so this lookup
// never needs a toggle branch of its own — only the screenShipmentById it drives.
async function rescreenShipmentsForCustomer(customerId) {
  const ids = new Set([
    ...(await query("SELECT id FROM shipments WHERE shipper_id=$1 OR consignee_id=$1 OR principal_id=$1 OR notify_id=$1", [customerId])).map(r => r.id),
    ...(await query("SELECT DISTINCT shipment_id AS id FROM shipment_parties WHERE customer_id=$1", [customerId])).map(r => r.id),
  ]);
  for (const shipmentId of ids) {
    const [prev] = await query("SELECT result, overridden_at FROM shipment_screenings WHERE shipment_id=$1", [shipmentId]);
    const isOverridden = prev?.result === 'CLEAR' && prev?.overridden_at;
    if (!isOverridden) await screenShipmentById(shipmentId);
  }
}

// Screen a customer against the loaded sanctions map and persist the result. The MATCH decision
// itself can never move into the Customer Service (it depends on sanctionsMap, monolith-owned) —
// but the customer row being matched against must come through getCustomerRow, same as every
// other customer read in this cut, or a customer created after a remote cutover would never be
// found here at all. Only the already-decided result's WRITE branches on customer_source.
// Moved here from routes/customers.js (2026-09-03 audit) so rescreenAllCustomers() below — and
// the sanctions-sync functions further down that need to call it — can reach it directly, the
// same reason screenShipmentById already lives here rather than in routes/shipments.js.
// routes/customers.js's own call sites are unaffected, now reached via ctx instead of a local
// closure.
//
// Override preservation (2026-09-03 audit fix): every call here used to unconditionally clear
// overridden_at/override_reason regardless of whether a compliance officer's override already
// existed — unlike rescreenShipmentsForCustomer above and rescreenActiveShipments below, which
// both explicitly skip an overridden record. A routine edit to an unrelated field (phone number,
// address) silently discarded a real compliance judgment call, from every call site: create,
// any profile update, and even the manual "re-check" button. Fixed by comparing the freshly
// computed `hits` against what's already stored — an override route only ever sets
// result/overridden_at/override_reason, it never touches `hits`, so the stored value stays a
// frozen snapshot of the match that was actually overridden. If a fresh computation produces the
// identical hits, nothing about the real-world basis for that override has changed (same name,
// same sanctions list) and it's preserved; the moment either genuinely changes — the name now
// matches something different (or nothing), or the sanctions list itself moved — hits differs and
// this correctly re-evaluates fresh, override included. Deliberately uniform across every call
// site rather than special-casing the manual button: even an explicit re-check has no real
// justification for discarding a still-valid judgment call when nothing it was judging changed.
async function screenCustomer(customerId) {
  const c = await getCustomerRow(customerId);
  if (!c) return null;
  const match  = sanctionsMap.get(normSanctionName(c.companyName || ''));
  const result = match ? "HIT" : "CLEAR";
  const hits   = match ? [{ entityName: match.entityName, program: match.program, source: match.source }] : [];
  const now    = new Date().toISOString();
  let screening;
  if (((await getSettings()).customer_source || "local") === "remote") {
    screening = await callCustomerService("PUT", `/internal/customers/${customerId}/screening`, { result, hits, screenedAt: now });
  } else {
    const [existing] = await query("SELECT * FROM customer_screenings WHERE customer_id=$1", [customerId]);
    const isOverridden = existing?.result === 'CLEAR' && existing?.overridden_at;
    if (isOverridden && JSON.stringify(hits) === (existing.hits || '[]')) {
      screening = mapCustomerScreening(existing);
    } else {
      const id = `CSC-${uid()}`;
      await query(`INSERT INTO customer_screenings (id,customer_id,screened_at,result,hits)
        VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT(customer_id) DO UPDATE SET
          screened_at=excluded.screened_at, result=excluded.result,
          hits=excluded.hits, overridden_at=NULL, override_reason=NULL`,
        [id, customerId, now, result, JSON.stringify(hits)]);
      const [row] = await query("SELECT * FROM customer_screenings WHERE customer_id=$1", [customerId]);
      screening = mapCustomerScreening(row);
    }
  }
  await rescreenShipmentsForCustomer(customerId);
  return screening;
}

// After any sanctions list update, shipment-level screening was already correctly re-swept
// (rescreenActiveShipments below) — but a customer's own persisted customer_screenings record
// had no equivalent sweep at all, so it could sit stale (still 'CLEAR') until that specific
// customer was next individually touched (2026-09-03 audit). The primary shipment-blocking
// mechanism was never actually at risk — screenShipmentById's direct name-match against the
// fresh sanctionsMap always ran regardless — but a customer's own profile display could show a
// stale, wrong badge. Mirrors rescreenActiveShipments's own override-respecting shape; the
// customer-id list itself is customer_source-aware (paginates the remote service when needed)
// since, unlike shipments, customers genuinely can live in the standalone Customer Service.
async function rescreenAllCustomers() {
  let ids;
  if (((await getSettings()).customer_source || "local") === "remote") {
    ids = [];
    let offset = 0;
    for (;;) {
      const page = await callCustomerService("GET", `/internal/customers?limit=200&offset=${offset}`);
      const rows = page?.results || [];
      ids.push(...rows.map(r => r.id));
      if (rows.length < 200) break;
      offset += 200;
    }
  } else {
    ids = (await query("SELECT id FROM customers")).map(r => r.id);
  }
  for (const customerId of ids) {
    let overridden = false;
    if (((await getSettings()).customer_source || "local") === "remote") {
      try {
        const s = await callCustomerService("GET", `/internal/customers/${customerId}/screening`);
        overridden = s?.result === 'CLEAR' && !!s?.overriddenAt;
      } catch { /* no screening record yet — not overridden */ }
    } else {
      const [prev] = await query("SELECT result, overridden_at FROM customer_screenings WHERE customer_id=$1", [customerId]);
      overridden = prev?.result === 'CLEAR' && !!prev?.overridden_at;
    }
    if (!overridden) await screenCustomer(customerId);
  }
}

// ─── OFAC auto-sync scheduler ─────────────────────────────────────────────────

let ofacAutoSyncTimer = null;

// setTimeout is backed by a 32-bit int; anything above ~24.8 days wraps to 1ms.
const MAX_TIMER_MS = 2_000_000_000; // ~23.1 days — safe upper bound

// How often the screening_source='remote' cache-refresh poll below fires — decoupled from the
// actual sync cadence (the Screening Service now owns firing the sync on ITS OWN schedule);
// this just keeps the monolith's own sanctionsMap from lagging too far behind whatever the
// service last synced. Cheap (one bulk GET), so a short interval is fine.
const SCREENING_POLL_MS = 15 * 60 * 1000;

async function scheduleNextOfacSync(retryDelayMs = null) {
  clearTimeout(ofacAutoSyncTimer);
  // 'remote' mode: the Screening Service owns the actual sync schedule now — this timer's only
  // job is to keep the local sanctionsMap cache from drifting, via a plain fixed-interval poll
  // instead of the elaborate "is a sync due" math below, which only makes sense for deciding
  // when to FIRE a sync (a decision this side no longer makes).
  if (((await getSettings()).screening_source || 'local') === 'remote') {
    ofacAutoSyncTimer = setTimeout(() => { loadSanctionsIndex().catch(() => {}); scheduleNextOfacSync(); }, SCREENING_POLL_MS);
    return;
  }
  try {
    const s = await getSettings();
    if (s.api_ofac_enabled !== 'true') return;
    const [lastSync] = await query("SELECT synced_at FROM sanctions_syncs WHERE source='OFAC-SDN'");
    if (!lastSync) return; // Never synced — user must trigger the first one manually

    let delay;
    if (retryDelayMs != null) {
      // After a failed sync: wait the requested retry interval, then try again
      delay = Math.min(MAX_TIMER_MS, retryDelayMs);
    } else {
      const val        = Math.max(1, parseInt(s.api_ofac_interval_value) || 1);
      const unit       = s.api_ofac_interval_unit || 'weeks';
      const msMap      = { days: 86400000, weeks: 7 * 86400000, months: 30 * 86400000 };
      const intervalMs = val * (msMap[unit] || msMap.weeks);
      const nextDue    = new Date(lastSync.synced_at).getTime() + intervalMs;
      // Cap so we never exceed 32-bit int; fire early if still waiting, check again then
      delay = Math.min(MAX_TIMER_MS, Math.max(60000, nextDue - Date.now()));
    }

    ofacAutoSyncTimer = setTimeout(async () => {
      // Re-check whether the sync is actually due (handles the >24-day cap case)
      const [ls] = await query("SELECT synced_at FROM sanctions_syncs WHERE source='OFAC-SDN'");
      const freshSettings = await getSettings();
      const sv        = Math.max(1, parseInt(freshSettings.api_ofac_interval_value) || 1);
      const su        = freshSettings.api_ofac_interval_unit || 'weeks';
      const msMap     = { days: 86400000, weeks: 7 * 86400000, months: 30 * 86400000 };
      const due       = ls ? new Date(ls.synced_at).getTime() + sv * (msMap[su] || msMap.weeks) : 0;
      if (Date.now() < due) { scheduleNextOfacSync(); return; } // not due yet, reschedule

      console.log("⚓ Auto-syncing OFAC SDN…");
      try {
        const r = await syncOfacSdn();
        console.log(`  ✔ OFAC auto-sync complete: ${r.entries.toLocaleString()} entries`);
        scheduleNextOfacSync();
      } catch (e) {
        console.error("  ✗ OFAC auto-sync failed:", e.message);
        scheduleNextOfacSync(3_600_000); // retry in 1 hour, don't hammer on failure
      }
    }, delay);

    console.log(`  ⏱ OFAC auto-sync scheduled in ${Math.round(delay / 3600000 * 10) / 10}h`);
  } catch {}
}
schemaReadyPromise.then(() => { try { scheduleNextOfacSync(); } catch {} }).catch(() => {});

// Structurally identical to scheduleNextOfacSync above, just for the 'CSL' sync source and its
// own settings keys — kept as an independent copy rather than generalizing the OFAC scheduler
// into a shared multi-source one, since that would mean touching already-working, tested
// scheduling logic for a second call site; same "duplicate rather than risk the working original"
// precedent this codebase already applies elsewhere (dockerSecret.js, per-service mappers, etc.).
let cslAutoSyncTimer = null;

async function scheduleNextCslSync(retryDelayMs = null) {
  clearTimeout(cslAutoSyncTimer);
  // 'remote' mode: same reasoning as scheduleNextOfacSync's own remote branch above — the
  // Screening Service owns the actual sync schedule, this is just a cache-refresh poll.
  if (((await getSettings()).screening_source || 'local') === 'remote') {
    cslAutoSyncTimer = setTimeout(() => { loadSanctionsIndex().catch(() => {}); scheduleNextCslSync(); }, SCREENING_POLL_MS);
    return;
  }
  try {
    const s = await getSettings();
    if (s.api_csl_enabled !== 'true') return;
    const [lastSync] = await query("SELECT synced_at FROM sanctions_syncs WHERE source='CSL'");
    if (!lastSync) return; // Never synced — user must trigger the first one manually

    let delay;
    if (retryDelayMs != null) {
      delay = Math.min(MAX_TIMER_MS, retryDelayMs);
    } else {
      const val        = Math.max(1, parseInt(s.api_csl_interval_value) || 1);
      const unit       = s.api_csl_interval_unit || 'weeks';
      const msMap      = { days: 86400000, weeks: 7 * 86400000, months: 30 * 86400000 };
      const intervalMs = val * (msMap[unit] || msMap.weeks);
      const nextDue    = new Date(lastSync.synced_at).getTime() + intervalMs;
      delay = Math.min(MAX_TIMER_MS, Math.max(60000, nextDue - Date.now()));
    }

    cslAutoSyncTimer = setTimeout(async () => {
      const [ls] = await query("SELECT synced_at FROM sanctions_syncs WHERE source='CSL'");
      const freshSettings = await getSettings();
      const sv  = Math.max(1, parseInt(freshSettings.api_csl_interval_value) || 1);
      const su  = freshSettings.api_csl_interval_unit || 'weeks';
      const msMap = { days: 86400000, weeks: 7 * 86400000, months: 30 * 86400000 };
      const due = ls ? new Date(ls.synced_at).getTime() + sv * (msMap[su] || msMap.weeks) : 0;
      if (Date.now() < due) { scheduleNextCslSync(); return; }

      console.log("⚓ Auto-syncing Consolidated Screening List…");
      try {
        const r = await syncConsolidatedScreeningList();
        console.log(`  ✔ CSL auto-sync complete: ${r.entries.toLocaleString()} entries`);
        scheduleNextCslSync();
      } catch (e) {
        console.error("  ✗ CSL auto-sync failed:", e.message);
        scheduleNextCslSync(3_600_000);
      }
    }, delay);

    console.log(`  ⏱ CSL auto-sync scheduled in ${Math.round(delay / 3600000 * 10) / 10}h`);
  } catch {}
}
schemaReadyPromise.then(() => { try { scheduleNextCslSync(); } catch {} }).catch(() => {});

// Dunning sweep (Story TKT-4TEYT1) — deliberately simpler than the OFAC/CSL schedulers above:
// no "catch up to a due date" logic needed, since runDunningSweep itself already re-evaluates
// what's actually due (per-invoice last_reminder_sent_at + each customer's own cadence) on
// every single run — a plain daily interval is sufficient. Does NOT fire once at boot (unlike
// syncing a sanctions list, sending real customer-facing email on every dev restart would be
// a real surprise) — the first real run is 24h after this process started.
setInterval(() => { runDunningSweep().catch(e => console.error("Dunning sweep failed:", e.message)); }, 24 * 60 * 60 * 1000);
// Scheduled reports (TKT-IXAR9G) — same deliberate choice as the dunning sweep above: no fire-
// at-boot, so a dev restart never sends real report email; the first real run is 24h out.
setInterval(() => { runScheduledReportsSweep().catch(e => console.error("Scheduled reports sweep failed:", e.message)); }, 24 * 60 * 60 * 1000);

async function screenShipmentById(shipmentId) {
  const [s] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
  if (!s) return null;

  const hits = [];

  // Party name screening — Organization Model Enhancement Epic 3 broadened this from just
  // Shipper/Consignee/Principal to all 13 possible party-role slots on a shipment: the 4 fixed
  // columns (adding Notify Party, previously invisible to screening entirely) plus every
  // shipment_parties row (Forwarder, Customs Broker Export/Import, Trucker Pre/On-carriage,
  // Also Notify Party, Bank, Insurance Provider, Agent — 9 more roles that were also previously
  // invisible). `field` uses the exact role strings from FIXED_SHIPMENT_ROLES/
  // ADDITIONAL_PARTY_ROLES so the unified Compliance panel can match a hit back to its slot.
  //
  // Each party also carries a customer_id (where set) — corroborated against customer_screenings
  // ALONGSIDE the direct name-vs-sanctionsMap match, not instead of it. This matters because
  // shipper_name/consignee_name/shipment_parties.customer_name etc. are all denormalized name
  // SNAPSHOTS (this codebase's standing convention — see shipment_parties' own schema comment),
  // frozen at whichever moment that party was assigned. Renaming a customer updates
  // customers.company_name (and re-screens that customer immediately) but does NOT touch any
  // shipment's already-stored copy of the old name — a pure name-match re-screen would stay
  // blind to that rename forever. The customer_id corroboration catches it: customer-level
  // screening always reflects the customer's CURRENT name, independent of what any shipment's
  // own stale copy says.
  const fixedParties = [
    ['Shipper', s.shipper_name, s.shipper_id], ['Consignee', s.consignee_name, s.consignee_id],
    ['Principal', s.principal_name, s.principal_id], ['Notify Party', s.notify_name, s.notify_id],
  ];
  const additionalParties = (await query("SELECT role, customer_name, customer_id FROM shipment_parties WHERE shipment_id=$1", [shipmentId]))
    .map(r => [r.role, r.customer_name, r.customer_id]);
  // Service vendors (truckers, CFS/warehousing operators, ... assigned via "Request Service"
  // on Export/Import Services) were never screened at all — only the 13 party-role slots were.
  // A sanctioned vendor picked as a Loading/Pickup/Delivery/etc. provider was invisible to
  // compliance screening even though it's a real counterparty on the shipment. Cancelled
  // services are excluded (nothing to declare against a withdrawn order).
  const serviceVendors = (await query(
    "SELECT side, service_type, vendor_name, vendor_id FROM shipment_services WHERE shipment_id=$1 AND status != 'Cancelled'", [shipmentId]
  )).map(r => [`${r.side} ${r.service_type} Vendor`, r.vendor_name, r.vendor_id]);
  // The carrier's offices on the shipment (booking, import, billing; §8.53), by name: they were screened as the Line
  // Agent parties before and must stay screened (the user, 2026-08-31).
  const carrierOffices = ctx.carrierOffices ? await ctx.carrierOffices.screeningNames(shipmentId) : [];
  for (const [field, name, customerId] of [...fixedParties, ...additionalParties, ...serviceVendors, ...carrierOffices]) {
    if (!name || !name.trim()) continue;
    const nameMatch = sanctionsMap.get(normSanctionName(name));
    if (nameMatch) {
      hits.push({ field, value: name, matchedEntry: nameMatch.entityName, program: nameMatch.program, source: nameMatch.source });
      continue;
    }
    const custResult = customerId ? await getCustomerScreeningResult(customerId) : null;
    if (custResult === 'HIT') {
      hits.push({ field, value: name, matchedEntry: `${name} — flagged at the customer level (name on this shipment may be outdated)`, program: 'OFAC-SDN', source: 'customer_screenings' });
    }
  }

  // Country embargo via UNLOCODE prefix (first 2 chars)
  for (const [field, code] of [['POL', s.pol], ['POD', s.pod]]) {
    const cc = (code || '').substring(0, 2).toUpperCase();
    if (cc && EMBARGOED_COUNTRIES.has(cc))
      hits.push({ field, value: code, matchedEntry: `Embargoed country (${cc})`, program: 'Country Embargo', source: 'OFAC' });
  }

  const [prevRow] = await query("SELECT result FROM shipment_screenings WHERE shipment_id=$1", [shipmentId]);
  const result  = hits.length > 0 ? 'HIT' : 'CLEAR';
  const now     = new Date().toISOString();
  // A shipment's screening row keeps its id for life (2026-10-15). It used to be rewritten with a
  // fresh random SCR- id on every re-screen, and a sanctions import re-screens every active
  // shipment, so a new id now and then hit an existing row's id and failed the whole sweep
  // ("duplicate key … shipment_screenings_pkey", seen in the screening toggle suite).
  const [{ id }] = await query(
    `INSERT INTO shipment_screenings (id, shipment_id, screened_at, result, hits) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (shipment_id) DO UPDATE SET screened_at=$3, result=$4, hits=$5
     RETURNING id`,
    [`SCR-${uid()}`, shipmentId, now, result, JSON.stringify(hits)]);

  if (result === 'HIT' && prevRow?.result !== 'HIT') {
    logEvent(shipmentId, 'COMPLIANCE_HIT', null, null, null, JSON.stringify({ hits }));
  }

  return { id, result, hits, screenedAt: now, overriddenAt: null, overrideReason: null };
}

// ─── FX Rate Cache (frankfurter.app, ECB rates, refreshed every 24 h) ─────────
let fxCache = { rates: {}, ts: 0 };
async function getFxRates() {
  const s        = await getSettings();
  const val      = Math.max(1, parseInt(s.api_fx_interval_value) || 1);
  const unit     = s.api_fx_interval_unit || 'days';
  const msMap    = { days: 86400000, weeks: 7 * 86400000, months: 30 * 86400000 };
  const ttl      = val * (msMap[unit] || msMap.days);
  if (Date.now() - fxCache.ts < ttl && Object.keys(fxCache.rates).length) return fxCache.rates;
  try {
    const r = await fetch("https://api.frankfurter.app/latest?from=USD");
    const d = await r.json();
    fxCache = { rates: d.rates || {}, ts: Date.now() };
  } catch (e) { console.warn("FX fetch failed:", e.message); }
  return fxCache.rates;
}
// Currencies pegged to the dollar that the ECB-based feed doesn't carry (2026-12-13, phase 2 S10: a contract's "AED 180" was
// read as $180 because the feed has no AED rate and the amount went through unconverted). Units of the currency per USD.
const PEGGED_PER_USD = { AED: 3.6725, SAR: 3.75, QAR: 3.64, OMR: 0.3845, BHD: 0.376, JOD: 0.709 };
const fxRateOf = (rates, currency) => (rates && rates[currency]) || PEGGED_PER_USD[currency] || null;
async function toUsd(amount, currency) {
  if (!currency || currency === "USD") return roundCents(amount);
  const rates = await getFxRates();
  const rate = fxRateOf(rates, currency);
  return rate ? roundCents(amount / rate) : roundCents(amount);
}
// A synchronous converter for many amounts at once (the contract price, lib/contract-price.js): USD, or null when no rate is
// known for the currency (shown as "not converted" there, never counted 1:1).
async function usdConverter() {
  const rates = await getFxRates();
  return (amount, currency) => {
    if (!currency || currency === "USD") return Number(amount) || 0;
    const rate = fxRateOf(rates, currency);
    return rate ? (Number(amount) || 0) / rate : null;
  };
}

// A SELL line's VAT factor: 1 + its rate for a standard-rated line, 1 for zero-rated / reverse
// charge / exempt. A receivable is what the customer owes — the gross, VAT included (2026-09-30:
// AR, credit exposure and every "outstanding" figure used to be net, so a customer's VAT never
// counted against their credit limit). FX Revaluation values documents the same way.
const vatFactor = l => 1 + (((l.vat_treatment || "standard") === "standard" ? Number(l.vat_rate) || 0 : 0) / 100);

// Credit Control's own AR/exposure computation (v0.73.0, TKT-O4DNFX/TKT-AJAEDO) — moved here
// from routes/customers.js (v0.73.1, TKT-GLWMFP) so routes/shipment-ops.js's invoice-generation
// gate can reuse the exact same figures the credit-status endpoint and the trade-lane override
// queue both already show, rather than a second, drifting computation. outstandingAr/
// committedExposure are already USD-equivalent (each line's own amount * exchange_rate at
// posting time), same convention as every other cost-line USD figure in this codebase.
async function computeArExposure(customerId, creditTermsDays) {
  // Shipments where it is a party, and their documents that bill it: one issued after the office split names whom it
  // bills (bill_to_customer_id, §8.52); one from before bills the shipment's principal or consignee, as before.
  const shipmentRows = await query(
    "SELECT * FROM shipments WHERE principal_id=$1 OR consignee_id=$1 OR shipper_id=$1", [customerId]);
  const legacyShipmentIds = new Set(shipmentRows.filter(s => s.principal_id === customerId || s.consignee_id === customerId).map(s => s.id));
  const shipmentIds = shipmentRows.filter(s => legacyShipmentIds.has(s.id) || s.payment_terms).map(r => r.id);

  let outstandingAr = 0;
  const coveredLineIds = new Set();
  const aging = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
  const todayMs = Date.now();

  if (shipmentIds.length) {
    const placeholders = shipmentIds.map((_, i) => `$${i + 1}`).join(',');
    const docs = await query(
      `SELECT * FROM shipment_documents WHERE shipment_id IN (${placeholders}) AND doc_type IN ('FR01','FR02') AND status='confirmed'`,
      shipmentIds);
    const billsIt = d => (d.bill_to_customer_id ? d.bill_to_customer_id === customerId : legacyShipmentIds.has(d.shipment_id));
    for (const doc of docs.filter(billsIt)) {
      const sourceIds = doc.source_cost_line_ids ? JSON.parse(doc.source_cost_line_ids) : null;
      const lines = sourceIds && sourceIds.length
        ? await query(`SELECT id, amount, exchange_rate, vat_rate, vat_treatment FROM shipment_cost_lines WHERE id IN (${sourceIds.map((_, i) => `$${i + 1}`).join(',')})`, sourceIds)
        : await query("SELECT id, amount, exchange_rate, vat_rate, vat_treatment FROM shipment_cost_lines WHERE shipment_id=$1 AND type='SELL' AND container_id=$2", [doc.shipment_id, doc.container_id || '']);
      const docTotal = lines.reduce((s, l) => s + l.amount * l.exchange_rate * vatFactor(l), 0);
      for (const l of lines) coveredLineIds.add(l.id);
      // Mark as Paid (TKT-NQ87D3) — paid_amount is recorded in the same USD-equivalent unit as
      // docTotal itself (never the invoice's own display currency, which can differ per line —
      // see buildFreightInvoiceHtml's multi-currency handling). A partial payment reduces this
      // invoice's own contribution to both outstandingAr and its aging bucket, floored at 0
      // (never negative even if somehow overpaid) — it does NOT reset the aging clock to the
      // payment date; the remainder still ages from the original confirmed_at, matching standard
      // AR treatment (a partial payment shrinks the balance, it doesn't make the debt younger).
      const netOutstanding = Math.max(0, docTotal - (doc.paid_amount || 0));
      outstandingAr += netOutstanding;

      const refDate = doc.confirmed_at || doc.created_at;
      const dueMs = new Date(refDate).getTime() + (creditTermsDays || 0) * 86400000;
      const daysOverdue = Math.floor((todayMs - dueMs) / 86400000);
      if      (daysOverdue <= 0)  aging.current  += netOutstanding;
      else if (daysOverdue <= 30) aging.d1_30    += netOutstanding;
      else if (daysOverdue <= 60) aging.d31_60   += netOutstanding;
      else if (daysOverdue <= 90) aging.d61_90   += netOutstanding;
      else                        aging.d90_plus += netOutstanding;
    }
  }

  // A confirmed consolidated statement is a receivable too (2026-09-30) — it used to be missing
  // from AR entirely, and its lines stayed in committedExposure below even after it was paid.
  // Same treatment as an invoice: gross less what's been paid, aged from its confirmation, and its
  // lines count as billed. A DRAFT statement bills nothing yet, so its lines stay committed.
  const statements = await query("SELECT * FROM customer_statements WHERE customer_id=$1 AND status='confirmed'", [customerId]);
  for (const st of statements) {
    const lines = await query(
      `SELECT scl.id, scl.amount, scl.exchange_rate, scl.vat_rate, scl.vat_treatment
       FROM customer_statement_lines csl JOIN shipment_cost_lines scl ON scl.id = csl.cost_line_id WHERE csl.statement_id=$1`, [st.id]);
    for (const l of lines) coveredLineIds.add(l.id);
    const total = lines.reduce((s, l) => s + l.amount * l.exchange_rate * vatFactor(l), 0);
    const netOutstanding = Math.max(0, total - (st.paid_amount || 0));
    outstandingAr += netOutstanding;
    const dueMs = new Date(st.confirmed_at || st.created_at).getTime() + (creditTermsDays || 0) * 86400000;
    const daysOverdue = Math.floor((todayMs - dueMs) / 86400000);
    if      (daysOverdue <= 0)  aging.current  += netOutstanding;
    else if (daysOverdue <= 30) aging.d1_30    += netOutstanding;
    else if (daysOverdue <= 60) aging.d31_60   += netOutstanding;
    else if (daysOverdue <= 90) aging.d61_90   += netOutstanding;
    else                        aging.d90_plus += netOutstanding;
  }

  let committedExposure = 0;
  if (shipmentIds.length) {
    const placeholders = shipmentIds.map((_, i) => `$${i + 1}`).join(',');
    const sellLines = await query(
      `SELECT id, shipment_id, type, charge_code, charge_side, responsible_office, source, amount, exchange_rate, actual_amount, actual_exchange_rate, vat_rate, vat_treatment FROM shipment_cost_lines WHERE shipment_id IN (${placeholders}) AND type='SELL'`,
      shipmentIds);
    // Unlike docTotal above (correctly frozen at whatever a line's amount was when an invoice
    // already captured it), a still-uninvoiced SELL line has no reason to stay pinned to a stale
    // accrual estimate — if it's since been actualized to a more accurate real figure, THAT's
    // what's actually about to be billed, and the over-limit credit gate (findOverLimitBlock)
    // should see it, not an outdated guess (2026-09-03 audit: this fed a real understated-
    // exposure gap — an $8,500 actualization correction never reached committedExposure).
    // Gross: the VAT is about to be billed along with the charge.
    // A split shipment's unbilled charge counts only for the party it will bill (the office split, §8.52).
    const splits = ctx.officeSplit ? await ctx.officeSplit.splitOfLineRows(sellLines) : new Map();
    for (const l of sellLines) {
      if (coveredLineIds.has(l.id)) continue;
      const sp = splits.get(l.id);
      if (sp ? sp.billTo.customerId !== customerId : !legacyShipmentIds.has(l.shipment_id)) continue;
      committedExposure += costLineEffectiveUsd(l) * vatFactor(l);
    }
  }

  return {
    outstandingAr: roundCents(outstandingAr),
    committedExposure: roundCents(committedExposure),
    aging: Object.fromEntries(Object.entries(aging).map(([k, v]) => [k, roundCents(v)])),
  };
}

// Row-level amount resolution for one FR01/FR02 doc — same source_cost_line_ids-first, live-
// container-scoped-fallback logic computeArExposure above already uses for AR, factored out so
// both the Billing Performance report (routes/reports.js) and the dunning sweep below share one
// implementation instead of drifting apart. Gross — what the customer owes, VAT included.
async function docAmountUsd(doc) {
  const sourceIds = doc.source_cost_line_ids ? JSON.parse(doc.source_cost_line_ids) : null;
  const lines = sourceIds && sourceIds.length
    ? await query(`SELECT amount, exchange_rate, vat_rate, vat_treatment FROM shipment_cost_lines WHERE id IN (${sourceIds.map((_, i) => `$${i + 1}`).join(',')})`, sourceIds)
    : await query("SELECT amount, exchange_rate, vat_rate, vat_treatment FROM shipment_cost_lines WHERE shipment_id=$1 AND type='SELL' AND container_id=$2", [doc.shipment_id, doc.container_id || '']);
  return roundCents(lines.reduce((s, l) => s + l.amount * l.exchange_rate * vatFactor(l), 0));
}
// A consolidated statement's amount: the gross of the cost lines it bills, the same figure
// computeArExposure counts as its receivable.
async function statementAmountUsd(st) {
  const lines = await query(`SELECT scl.amount, scl.exchange_rate, scl.vat_rate, scl.vat_treatment
    FROM customer_statement_lines csl JOIN shipment_cost_lines scl ON scl.id = csl.cost_line_id WHERE csl.statement_id=$1`, [st.id]);
  return roundCents(lines.reduce((s, l) => s + l.amount * l.exchange_rate * vatFactor(l), 0));
}
// The office that handles a statement's collections (decided 2026-10-09, TKT-IRH7WX): the export
// office of its shipments, or the one carrying the largest share of its value when they differ.
// Its mail account sends the reminder, its thresholds apply, its manager gets the escalation —
// what the shipment's own export office does for an invoice.
async function statementMainOffice(statementId) {
  // A shipment's billing office issues its statements too (the office split, §8.52, decision D), else its export office.
  const [row] = await query(`SELECT COALESCE(s.billing_office_id, s.emo_office_id) AS office_id, SUM(scl.amount * scl.exchange_rate) AS value
    FROM customer_statement_lines csl
    JOIN shipment_cost_lines scl ON scl.id = csl.cost_line_id
    JOIN shipments s ON s.id = csl.shipment_id
    WHERE csl.statement_id=$1 AND COALESCE(s.billing_office_id, s.emo_office_id, '') <> ''
    GROUP BY COALESCE(s.billing_office_id, s.emo_office_id) ORDER BY value DESC, office_id LIMIT 1`, [statementId]);
  return row?.office_id || null;
}

// ─── Overdue-invoice reminder sweep (Story TKT-4TEYT1, Epic TKT-KR6ZBT) ───────
// Configurable per-customer, not one fixed schedule — a same-day payer and an end-of-month
// consolidator should never get the same cadence, per direct request. "Is this invoice overdue"
// is already fully answered by the existing credit_terms_days-anchored due-date math (same
// formula computeArExposure's aging and the Billing Performance report's daysOverdue already
// use) — this sweep only adds the separate opt-in/cadence layer: reminder_enabled gates whether
// a customer gets reminders at all (default off), reminder_interval_days controls repeats
// (null/0 = a single reminder, never repeated). Reuses the exact EMO-office-mail machinery the
// manual send-email route already uses — same clean-failure-per-recipient behavior, a customer
// with no configured office mail settings or no email on file is skipped, not a hard error that
// aborts the whole sweep.
// Confirmed statements that reminders and collections chase: never one with a line from an imported shipment (QA export,
// audit Q2 2026-11-13: a statement made in a test system from an imported shipment's charges would email the real customer).
const STATEMENTS_TO_CHASE_SQL = `SELECT * FROM customer_statements cs WHERE cs.status='confirmed'
  AND NOT EXISTS (SELECT 1 FROM customer_statement_lines l JOIN shipments s ON s.id = l.shipment_id
                  WHERE l.statement_id = cs.id AND COALESCE(s.imported_from,'') <> '')`;

async function runDunningSweep() {
  const sent = [];
  const rows = await query(`
    SELECT d.*, s.principal_id, s.principal_name, s.consignee_id, s.consignee_name,
           -- The office that issued it (the office split, §8.52), else the export office as before.
           COALESCE(d.issuing_office_id, s.emo_office_id) AS emo_office_id
    FROM shipment_documents d
    JOIN shipments s ON s.id = d.shipment_id
    WHERE d.doc_type IN ('FR01','FR02') AND d.status='confirmed'
      AND COALESCE(s.imported_from,'') = ''   -- an imported shipment (QA export) never reminds anyone
  `);

  const nowMs = Date.now();
  for (const r of rows) {
    // Whom the invoice bills (the office split, §8.52), else the principal, else the consignee as before.
    const respId = r.bill_to_customer_id || r.principal_id || r.consignee_id || null;
    if (!respId) continue;
    const [cust] = await query("SELECT * FROM customers WHERE id=$1", [respId]);
    if (!cust || !cust.reminder_enabled) continue;

    const amountUsd = await docAmountUsd(r);
    const outstandingUsd = Math.max(0, roundCents(amountUsd - (r.paid_amount || 0)));
    if (outstandingUsd <= 0) continue;

    const refDate = r.confirmed_at || r.created_at;
    const dueMs = new Date(refDate).getTime() + (cust.credit_terms_days || 0) * 86400000;
    const daysOverdue = Math.floor((nowMs - dueMs) / 86400000);
    if (daysOverdue <= 0) continue;

    if (r.last_reminder_sent_at) {
      if (!cust.reminder_interval_days) continue; // no repeat configured — already reminded once
      const daysSinceLast = Math.floor((nowMs - new Date(r.last_reminder_sent_at).getTime()) / 86400000);
      if (daysSinceLast < cust.reminder_interval_days) continue;
    }

    if (!r.emo_office_id) continue; // same EMO-only resolution the manual send-email route uses
    const [mailSettings] = await query("SELECT * FROM office_mail_settings WHERE office_id=$1 AND is_active=TRUE", [r.emo_office_id]);
    if (!mailSettings) continue; // no configured SMTP for this office — skip, don't error the whole sweep
    const [primaryContact] = await query("SELECT email FROM customer_contacts WHERE customer_id=$1 AND is_primary=TRUE", [cust.id]);
    const to = (primaryContact?.email || cust.email || '').trim();
    if (!to) continue;

    try {
      const filePath = path.join(UPLOADS_DIR, r.stored_name);
      const mailOptions = buildMailOptions({
        from: mailSettings.from_address, fromName: mailSettings.from_name,
        to,
        subject: `Payment reminder — invoice ${r.filename} (${daysOverdue}d overdue)`,
        message: `This is an automated reminder that invoice ${r.filename} for ${cust.company_name}, `
          + `totaling $${outstandingUsd.toFixed(2)} outstanding, is ${daysOverdue} day${daysOverdue === 1 ? '' : 's'} past its due date. `
          + `Please arrange payment at your earliest convenience, or contact us if this has already been settled.`,
        ...(fs.existsSync(filePath) ? { attachmentPath: filePath, attachmentFilename: r.filename } : {}),
      });
      await sendViaOffice(query, r.emo_office_id, mailOptions);
      await query("UPDATE shipment_documents SET last_reminder_sent_at=$1 WHERE id=$2", [new Date().toISOString(), r.id]);
      await logEntityEvent('document', r.id, 'REMINDER_SENT', null, null, null,
        JSON.stringify({ shipmentId: r.shipment_id, customerId: cust.id, to, daysOverdue, outstandingUsd }));
      sent.push({ docId: r.id, shipmentId: r.shipment_id, customerId: cust.id, companyName: cust.company_name, daysOverdue, outstandingUsd });
    } catch (e) {
      console.warn(`Dunning reminder failed for ${r.id}:`, e.message);
    }
  }

  // Confirmed consolidated statements are chased like invoices (decided 2026-10-09, TKT-IRH7WX):
  // the same customer opt-in and cadence and the same terms-based due date, sent through the
  // statement's main export office (statementMainOffice).
  for (const st of await query(STATEMENTS_TO_CHASE_SQL)) {
    const [cust] = await query("SELECT * FROM customers WHERE id=$1", [st.customer_id]);
    if (!cust || !cust.reminder_enabled) continue;
    const outstandingUsd = Math.max(0, roundCents((await statementAmountUsd(st)) - (st.paid_amount || 0)));
    if (outstandingUsd <= 0) continue;
    const dueMs = new Date(st.confirmed_at || st.created_at).getTime() + (cust.credit_terms_days || 0) * 86400000;
    const daysOverdue = Math.floor((nowMs - dueMs) / 86400000);
    if (daysOverdue <= 0) continue;
    if (st.last_reminder_sent_at) {
      if (!cust.reminder_interval_days) continue;
      if (Math.floor((nowMs - new Date(st.last_reminder_sent_at).getTime()) / 86400000) < cust.reminder_interval_days) continue;
    }
    const officeId = await statementMainOffice(st.id);
    if (!officeId) continue;
    const [mailSettings] = await query("SELECT * FROM office_mail_settings WHERE office_id=$1 AND is_active=TRUE", [officeId]);
    if (!mailSettings) continue;
    const [primaryContact] = await query("SELECT email FROM customer_contacts WHERE customer_id=$1 AND is_primary=TRUE", [cust.id]);
    const to = (primaryContact?.email || cust.email || '').trim();
    if (!to) continue;
    const label = st.filename || st.id;
    try {
      const filePath = st.stored_name ? path.join(UPLOADS_DIR, st.stored_name) : null;
      await sendViaOffice(query, officeId, buildMailOptions({
        from: mailSettings.from_address, fromName: mailSettings.from_name, to,
        subject: `Payment reminder — statement ${label} (${daysOverdue}d overdue)`,
        message: `This is an automated reminder that statement ${label} for ${cust.company_name}, `
          + `totaling $${outstandingUsd.toFixed(2)} outstanding, is ${daysOverdue} day${daysOverdue === 1 ? '' : 's'} past its due date. `
          + `Please arrange payment at your earliest convenience, or contact us if this has already been settled.`,
        ...(filePath && fs.existsSync(filePath) ? { attachmentPath: filePath, attachmentFilename: label } : {}),
      }));
      await query("UPDATE customer_statements SET last_reminder_sent_at=$1 WHERE id=$2", [new Date().toISOString(), st.id]);
      await logEntityEvent('customer_statement', st.id, 'REMINDER_SENT', null, null, null,
        JSON.stringify({ customerId: cust.id, to, daysOverdue, outstandingUsd, officeId }));
      sent.push({ statementId: st.id, customerId: cust.id, companyName: cust.company_name, daysOverdue, outstandingUsd });
    } catch (e) {
      console.warn(`Dunning reminder failed for ${st.id}:`, e.message);
    }
  }
  return sent;
}

// Scheduled / emailed reports (TKT-IXAR9G) — same daily-tick-re-evaluate-everything shape as
// runDunningSweep just above, for the same reason: last_run_at + each report's own frequency
// already tells us exactly what's due on every run, so there's no need for OFAC/CSL's more
// complex precise-single-timer machinery. report_type is a small dispatch key, deliberately
// narrow this pass (only 'shipments-csv' — the ticket's own cheapest, most representative
// case); ctx.buildShipmentsCsvReport is handed back from routes/export.js at boot, since the
// actual CSV-building logic lives in that file's closure, not here.
async function runScheduledReportsSweep() {
  const sent = [];
  const DUE_DAYS = { daily: 1, weekly: 7, monthly: 30 };
  const reports = await query("SELECT * FROM scheduled_reports WHERE is_active=TRUE");
  const nowMs = Date.now();

  for (const r of reports) {
    const thresholdDays = DUE_DAYS[r.frequency] ?? 7;
    const lastRunMs = r.last_run_at ? new Date(r.last_run_at).getTime() : 0; // never run -> due now
    if ((nowMs - lastRunMs) / 86400000 < thresholdDays) continue;

    const recipients = r.recipients.split(",").map(s => s.trim()).filter(Boolean);
    if (recipients.length === 0) continue;
    const [mailSettings] = await query("SELECT * FROM office_mail_settings WHERE office_id=$1 AND is_active=TRUE", [r.office_id]);
    if (!mailSettings) continue;

    let report;
    if (r.report_type === 'shipments-csv') report = await ctx.buildShipmentsCsvReport();
    else { console.warn(`Unknown scheduled report type: ${r.report_type}`); continue; }

    try {
      const mailOptions = buildMailOptions({
        from: mailSettings.from_address, fromName: mailSettings.from_name,
        to: recipients.join(","),
        subject: `Scheduled Report — ${report.filename}`,
        message: `Attached is your ${r.frequency} scheduled report, generated automatically by CargoDesk.`,
        attachmentContent: report.csv, attachmentFilename: report.filename, attachmentContentType: "text/csv",
      });
      await sendViaOffice(query, r.office_id, mailOptions);
      await query("UPDATE scheduled_reports SET last_run_at=$1 WHERE id=$2", [new Date().toISOString(), r.id]);
      await logEntityEvent('scheduled_report', r.id, 'REPORT_SENT', null, null, null,
        JSON.stringify({ reportType: r.report_type, recipients, frequency: r.frequency }));
      sent.push({ id: r.id, reportType: r.report_type, recipients, filename: report.filename });
    } catch (e) {
      console.warn(`Scheduled report ${r.id} failed:`, e.message);
    }
  }
  return sent;
}

// ─── Invoice Collections thresholds + sweep (Epic TKT-G11AHW) ─────────────────
const DEFAULT_ALERT_DAYS = 5;
const DEFAULT_ESCALATION_DAYS = 8;

// Resolution order, most specific wins — same "specific override beats general default" shape
// this codebase already uses elsewhere (a pack item's own HS code override falling back to its
// container's, a customer's own currency default vs. the country default): the shipment's own
// EMO office's thresholds, then that office's own country, then the hardcoded default. Both the
// report and the sweep call this so they can never disagree on what "overdue" means for a given
// shipment.
async function resolveInvoiceThresholds(emoOfficeId) {
  const office = emoOfficeId ? (await query("SELECT * FROM offices WHERE id=$1", [emoOfficeId]))[0] : null;
  if (office?.invoice_alert_business_days != null && office?.invoice_escalation_business_days != null) {
    return { alertBusinessDays: office.invoice_alert_business_days, escalationBusinessDays: office.invoice_escalation_business_days };
  }
  // mdm_source branch added 2026-09-03 (audit-found bypass — this used to always read the local
  // countries table regardless of the toggle). ids= (not search=) since a substring search on a
  // 2-letter code risks false-positive-matching an unrelated country's NAME (e.g. "US" inside
  // "Mauritius") — the exact-set filter both MDM endpoints below were extended with this pass.
  let country = null;
  if (office?.country_code) {
    if (((await getSettings()).mdm_source || "local") === "remote") {
      try {
        const [c] = await callMdmService("GET", `/internal/countries?ids=${encodeURIComponent(office.country_code)}`);
        country = c ? { invoice_alert_business_days: c.invoiceAlertBusinessDays, invoice_escalation_business_days: c.invoiceEscalationBusinessDays } : null;
      } catch { country = null; }
    } else {
      country = (await query("SELECT * FROM countries WHERE iso2=$1", [office.country_code]))[0];
    }
  }
  return {
    alertBusinessDays: office?.invoice_alert_business_days ?? country?.invoice_alert_business_days ?? DEFAULT_ALERT_DAYS,
    escalationBusinessDays: office?.invoice_escalation_business_days ?? country?.invoice_escalation_business_days ?? DEFAULT_ESCALATION_DAYS,
  };
}

// Mirrors runDunningSweep()'s exact daily-interval, re-evaluate-everything shape — a resolved
// threshold + each document's own collections_alerted_at/collections_escalated_at timestamp
// already tells us what's due on every run, no need for more complex single-timer machinery.
// An active override (invoice_status_overrides, most recent row per document) suppresses BOTH
// the alert and the escalation entirely — the whole reason Trade Manager override authority
// exists (an explained end-of-month payment cycle isn't a collections problem to keep escalating).
async function runInvoiceCollectionsSweep() {
  const sent = [];
  const rows = await query(`
    SELECT d.*, COALESCE(d.issuing_office_id, s.emo_office_id) AS emo_office_id   -- the issuing office (§8.52), else the export office
    FROM shipment_documents d
    JOIN shipments s ON s.id = d.shipment_id
    WHERE d.doc_type IN ('FR01','FR02') AND d.status='confirmed'
      AND COALESCE(s.imported_from,'') = ''   -- an imported shipment (QA export) is never chased
  `);

  const todayIso = new Date().toISOString();
  for (const r of rows) {
    const amountUsd = await docAmountUsd(r);
    const outstandingUsd = Math.max(0, roundCents(amountUsd - (r.paid_amount || 0)));
    if (outstandingUsd <= 0) continue;

    const [activeOverride] = await query(
      "SELECT * FROM invoice_status_overrides WHERE document_id=$1 ORDER BY overridden_at DESC LIMIT 1", [r.id]
    );
    if (activeOverride) continue;

    const { alertBusinessDays, escalationBusinessDays } = await resolveInvoiceThresholds(r.emo_office_id);
    const refDate = r.confirmed_at || r.created_at;
    const elapsed = businessDaysBetween(refDate, todayIso);

    if (elapsed >= alertBusinessDays && !r.collections_alerted_at) {
      const ownerId = r.invoice_owner_id;
      const [owner] = ownerId ? await query("SELECT * FROM users WHERE id=$1", [ownerId]) : [null];
      const [mailSettings] = r.emo_office_id ? await query("SELECT * FROM office_mail_settings WHERE office_id=$1 AND is_active=TRUE", [r.emo_office_id]) : [null];
      if (owner?.email && mailSettings) {
        try {
          const mailOptions = buildMailOptions({
            from: mailSettings.from_address, fromName: mailSettings.from_name,
            to: owner.email,
            subject: `Invoice ${r.filename} is now overdue — Shipment ${r.shipment_id}`,
            message: `This invoice has passed its ${alertBusinessDays}-business-day collections threshold with no payment recorded. Please follow up with the customer or record an override with a reason if there's a known cause (e.g. end-of-month payment terms).`,
          });
          await sendViaOffice(query, r.emo_office_id, mailOptions);
          sent.push({ id: r.id, shipmentId: r.shipment_id, stage: 'alert', to: owner.email });
        } catch (e) { console.warn(`Invoice collections alert ${r.id} failed:`, e.message); }
      }
      await query("UPDATE shipment_documents SET collections_alerted_at=$1 WHERE id=$2", [todayIso, r.id]);
    }

    if (elapsed >= escalationBusinessDays && !r.collections_escalated_at) {
      const [office] = r.emo_office_id ? await query("SELECT * FROM offices WHERE id=$1", [r.emo_office_id]) : [null];
      const [manager] = office?.manager_user_id ? await query("SELECT * FROM users WHERE id=$1", [office.manager_user_id]) : [null];
      const [mailSettings] = r.emo_office_id ? await query("SELECT * FROM office_mail_settings WHERE office_id=$1 AND is_active=TRUE", [r.emo_office_id]) : [null];
      if (manager?.email && mailSettings) {
        try {
          const mailOptions = buildMailOptions({
            from: mailSettings.from_address, fromName: mailSettings.from_name,
            to: manager.email,
            subject: `Escalation — invoice ${r.filename} still unpaid — Shipment ${r.shipment_id}`,
            message: `This invoice has now passed its ${escalationBusinessDays}-business-day escalation threshold with no payment recorded and no override on file.`,
          });
          await sendViaOffice(query, r.emo_office_id, mailOptions);
          sent.push({ id: r.id, shipmentId: r.shipment_id, stage: 'escalation', to: manager.email });
        } catch (e) { console.warn(`Invoice collections escalation ${r.id} failed:`, e.message); }
      } else {
        console.warn(`Invoice collections escalation ${r.id} skipped — no branch manager configured for office ${r.emo_office_id || '(none)'}`);
      }
      await query("UPDATE shipment_documents SET collections_escalated_at=$1 WHERE id=$2", [todayIso, r.id]);
    }
  }

  // Confirmed consolidated statements are chased like invoices (decided 2026-10-09, TKT-IRH7WX):
  // the alert goes to the statement's owner (whoever confirmed it), the escalation to the manager
  // of its main export office, with that office's thresholds and mail account. An override
  // (keyed by the statement id in invoice_status_overrides) suppresses both, as for an invoice.
  for (const st of await query(STATEMENTS_TO_CHASE_SQL)) {
    const outstandingUsd = Math.max(0, roundCents((await statementAmountUsd(st)) - (st.paid_amount || 0)));
    if (outstandingUsd <= 0) continue;
    const [activeOverride] = await query(
      "SELECT * FROM invoice_status_overrides WHERE document_id=$1 ORDER BY overridden_at DESC LIMIT 1", [st.id]);
    if (activeOverride) continue;
    const officeId = await statementMainOffice(st.id);
    const { alertBusinessDays, escalationBusinessDays } = await resolveInvoiceThresholds(officeId);
    const elapsed = businessDaysBetween(st.confirmed_at || st.created_at, todayIso);
    const [mailSettings] = officeId ? await query("SELECT * FROM office_mail_settings WHERE office_id=$1 AND is_active=TRUE", [officeId]) : [null];
    const label = st.filename || st.id;

    if (elapsed >= alertBusinessDays && !st.collections_alerted_at) {
      const [owner] = st.owner_id ? await query("SELECT * FROM users WHERE id=$1", [st.owner_id]) : [null];
      if (owner?.email && mailSettings) {
        try {
          await sendViaOffice(query, officeId, buildMailOptions({
            from: mailSettings.from_address, fromName: mailSettings.from_name, to: owner.email,
            subject: `Statement ${label} is now overdue — ${st.customer_name || st.customer_id}`,
            message: `This statement has passed its ${alertBusinessDays}-business-day collections threshold with no payment recorded. Please follow up with the customer or record an override with a reason.`,
          }));
          sent.push({ id: st.id, statementId: st.id, stage: 'alert', to: owner.email });
        } catch (e) { console.warn(`Statement collections alert ${st.id} failed:`, e.message); }
      }
      await query("UPDATE customer_statements SET collections_alerted_at=$1 WHERE id=$2", [todayIso, st.id]);
    }

    if (elapsed >= escalationBusinessDays && !st.collections_escalated_at) {
      const [office] = officeId ? await query("SELECT * FROM offices WHERE id=$1", [officeId]) : [null];
      const [manager] = office?.manager_user_id ? await query("SELECT * FROM users WHERE id=$1", [office.manager_user_id]) : [null];
      if (manager?.email && mailSettings) {
        try {
          await sendViaOffice(query, officeId, buildMailOptions({
            from: mailSettings.from_address, fromName: mailSettings.from_name, to: manager.email,
            subject: `Escalation — statement ${label} still unpaid — ${st.customer_name || st.customer_id}`,
            message: `This statement has now passed its ${escalationBusinessDays}-business-day escalation threshold with no payment recorded and no override on file.`,
          }));
          sent.push({ id: st.id, statementId: st.id, stage: 'escalation', to: manager.email });
        } catch (e) { console.warn(`Statement collections escalation ${st.id} failed:`, e.message); }
      } else {
        console.warn(`Statement collections escalation ${st.id} skipped — no branch manager configured for office ${officeId || '(none)'}`);
      }
      await query("UPDATE customer_statements SET collections_escalated_at=$1 WHERE id=$2", [todayIso, st.id]);
    }
  }
  return sent;
}
setInterval(() => { runInvoiceCollectionsSweep().catch(e => console.error("Invoice collections sweep failed:", e.message)); }, 24 * 60 * 60 * 1000);

// Both backfillGeneratedScheduleTransitDays and backfillGarbledVesselNames (historical
// cleanups for rows produced by since-patched bugs) are dropped — nothing in a fresh Postgres
// install can have either legacy shape.
// ─── Backfill port country_code from unlocode ─────────────────────────────────
// Derives country from first 2 chars of UN/LOCODE (e.g. NLRTM → NL).
// Safe to run on every startup — only touches rows where country_code is missing.
async function backfillPortCountryCodes() {
  const rows = await query(`
    UPDATE port_locations
    SET country_code = UPPER(SUBSTR(unlocode, 1, 2))
    WHERE country_code IS NULL OR country_code = ''
    RETURNING unlocode
  `);
  if (rows.length > 0)
    console.log(`  ✔ Backfilled country_code on ${rows.length.toLocaleString()} port rows`);
}

// ─── Backfill / correct timezone on port_locations ───────────────────────────
// Every location's zone comes from lib/timezones.js (the committed data/port-timezones.json,
// else a coordinate lookup kept to the location's own country). Fills empty zones on every
// startup; re-checks ALL locations once whenever that data changes (its hash is kept in
// app_settings.port_timezones_version), which is also what corrected the older guesses — a
// one-zone-per-country table plus longitude bands that put Chicago on New York time, the
// Canaries on Madrid time and left India, Chile and Argentina blank. Locations can't have their
// zone set by hand yet; once they can, that override must be skipped here.
async function backfillPortTimezones() {
  const version = timezoneDataVersion();
  const [stored] = await query("SELECT value FROM app_settings WHERE key='port_timezones_version'");
  const recheckAll = stored?.value !== version;
  const rows = await query(`SELECT unlocode, country_code, latitude, longitude, timezone FROM port_locations
    ${recheckAll ? "" : "WHERE timezone IS NULL OR timezone=''"}`);
  const changes = {};
  for (const r of rows) {
    const tz = timezoneFor({ unlocode: r.unlocode, countryCode: r.country_code, latitude: r.latitude, longitude: r.longitude });
    if (tz && tz !== r.timezone) changes[r.unlocode] = tz;
  }
  const n = Object.keys(changes).length;
  if (n) {
    await query(`UPDATE port_locations p SET timezone = c.value
      FROM json_each_text($1::json) AS c WHERE p.unlocode = c.key`, [JSON.stringify(changes)]);
    console.log(`  ✔ Set timezone on ${n.toLocaleString()} port rows`);
  }
  if (recheckAll) {
    await query(`INSERT INTO app_settings (key, value) VALUES ('port_timezones_version', $1)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [version]);
  }
}

// ─── Startup cleanup ──────────────────────────────────────────────────────────
// migrateContainersColumns (column renames) and the vessel-name cleanup UPDATE are both dropped —
// schema-shape and legacy-data fixups with nothing to act on in a fresh Postgres install.

// Seeds the default FCL milestone template if none exists. Deterministic ids (not a random
// uid() guarded only by a COUNT(*) check) — a real bug found this session: merging in an
// independently-seeded historical copy of these same 9 rows (each with its own random id from
// whenever IT was first seeded) produced 18 rows instead of 9, since ON CONFLICT DO NOTHING only
// guards against an exact id collision, not a logical duplicate of the same milestone_key. Every
// shipment created afterward got two shipment_milestones rows per key — autoCompleteMilestone()
// only ever updates one of the two (SELECT with no ORDER BY, first match wins), so a real booking
// confirmation could complete the "wrong" duplicate and leave the other looking permanently open.
async function seedDefaultMilestoneTemplate() {
  try {
    const [existing] = await query("SELECT 1 AS x FROM milestone_templates WHERE template_key='FCL' AND carrier_code='' AND trade_lane='' LIMIT 1");
    if (existing) return;
    const now = new Date().toISOString();
    const defaults = [
      { key: 'booking_confirmed', label: 'Booking Confirmed', seq: 1 },
      { key: 'si_submitted',      label: 'SI Submitted',       seq: 2 },
      { key: 'cargo_gated_in',    label: 'Cargo Gated In',     seq: 3 },
      { key: 'vessel_departed',   label: 'Vessel Departed',    seq: 4 },
      { key: 'bl_issued',         label: 'B/L Issued',         seq: 5 },
      { key: 'vessel_arrived',    label: 'Vessel Arrived',     seq: 6 },
      { key: 'customs_cleared',   label: 'Customs Cleared',    seq: 7 },
      { key: 'cargo_released',    label: 'Cargo Released',     seq: 8 },
      { key: 'delivered',         label: 'Delivered',          seq: 9 },
    ];
    for (const d of defaults) {
      await query(
        "INSERT INTO milestone_templates (id,template_key,carrier_code,trade_lane,milestone_key,label,sequence_order,created_at) VALUES ($1,'FCL','','',$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING",
        [`mt-fcl-${d.key}`, d.key, d.label, d.seq, now]);
    }
  } catch (e) { console.warn('  ⚠ Could not seed milestone template:', e.message); }
}

// Office-Side Permissions Epic (TKT-Z0LB0W), Phase 1 (TKT-AYX4N0) — seeds a sensible default
// Export/Import classification for the real, currently-known charge_code vocabulary: every
// distinct label SERVICE_CODE_MAP (below) can resolve to. ON CONFLICT (charge_code) DO NOTHING
// makes this safe to re-run on every boot without ever clobbering a reclassification an admin
// has since made via PUT /api/charge-code-sides/:chargeCode — same "seed once, never overwrite a
// human's later edit" discipline this file's other default-seeding functions already use.
//
// Several of these are genuinely debatable without real operational input (Customs/Inland/
// Detention/Demurrage lack an Origin/Destination-qualified name the way THC already has) —
// classified here with the more common real-world case, explicitly flagged so a wrong default
// is a one-line PUT away, not a design flaw to relitigate before Phase 2 can even start.
async function seedChargeCodeSides() {
  try {
    const now = new Date().toISOString();
    const defaults = [
      // Freight and its own surcharges — booked and paid by the export/forwarding side.
      ['Ocean Freight', 'Export'], ['Bunker Adjustment Factor', 'Export'],
      ['Currency Adjustment Factor', 'Export'], ['Emergency Bunker Surcharge', 'Export'],
      ['Peak Season Surcharge', 'Export'], ['Carrier Uplift Charge', 'Export'],
      ['War Risk Surcharge', 'Export'], ['Suez Canal Surcharge', 'Export'],
      // Explicitly Origin/Destination-qualified already — unambiguous.
      ['Origin THC', 'Export'], ['Destination THC', 'Import'],
      // Export-side filings/fees.
      ['B/L Fee', 'Export'], ['Documentation Fee', 'Export'],
      ['Advance Manifest Surcharge', 'Export'], ['IMO/DG Surcharge', 'Export'],
      ['ISPS Security Surcharge', 'Export'],
      // Import-side filings/fees.
      ['Entry Summary Declaration', 'Import'],
      // Debatable without an Origin/Destination qualifier — defaulted to the more common
      // destination-side real-world case (see comment above).
      ['Customs', 'Import'], ['Inland', 'Import'], ['Detention', 'Import'], ['Demurrage', 'Import'],
    ];
    for (const [chargeCode, side] of defaults) {
      await query(
        "INSERT INTO charge_code_sides (charge_code, side, created_at) VALUES ($1,$2,$3) ON CONFLICT (charge_code) DO NOTHING",
        [chargeCode, side, now]);
    }
  } catch (e) { console.warn('  ⚠ Could not seed charge code sides:', e.message); }
}

// Deterministic ids for the same reason as seedDefaultMilestoneTemplate() above — a
// COUNT(*)-guarded random uid() let a merged-in historical "Main Board" produce a second,
// duplicate default project (and a duplicate set of 7 columns) the instant it existed alongside
// a freshly-seeded one, confirmed live this session (two PRJ- rows, both key='MAIN').
async function seedDefaultProject() {
  try {
    const [existing] = await query("SELECT 1 AS x FROM kb_projects WHERE key='MAIN' LIMIT 1");
    if (existing) return;
    const projectId = 'prj-main-default';
    const now = new Date().toISOString();
    await query(
      "INSERT INTO kb_projects (id,name,key,color,description,created_at) VALUES ($1,'Main Board','MAIN','#6366f1','Default project board',$2) ON CONFLICT (id) DO NOTHING",
      [projectId, now]);
    const DEFAULT_COLUMNS = [
      { name: 'Ready',           color: '#6366f1' },
      { name: 'In Progress',     color: '#f59e0b' },
      { name: 'In Testing',      color: '#06b6d4' },
      { name: 'Testing Failed',  color: '#ef4444' },
      { name: 'Ready to Deploy', color: '#f97316' },
      { name: 'Done',            color: '#22c55e' },
      { name: 'Released',        color: '#8b5cf6' },
    ];
    for (let i = 0; i < DEFAULT_COLUMNS.length; i++) {
      await query(
        "INSERT INTO kb_columns (id,project_id,name,position,color,created_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING",
        [`col-main-default-${i}`, projectId, DEFAULT_COLUMNS[i].name, i, DEFAULT_COLUMNS[i].color, now]);
    }
  } catch (e) { console.warn('  ⚠ Could not seed default project:', e.message); }
}

// Reference data (2026-11-22, lib/reference-data.js): ports, carriers, countries and their trade lanes, regions,
// commodities, HS codes and, outside production, the mock vessels, loaded from data/ by the server itself — on a fresh
// install everything, after a release with a changed file only its new rows. No npm run setup / seed needed any more.
const referenceData = require("./lib/reference-data")({ query, transaction, timezoneFor });
async function loadReferenceData() {
  try {
    const summary = await referenceData.load();
    const added = summary.filter(s => s.added > 0);
    if (added.length) {
      console.log(`  ✔ Reference data added: ${added.map(s => `${s.dataset} ${s.added.toLocaleString()}`).join(", ")}`);
      await rebuildPortLanesMap(); await rebuildPortCountryMap(); // built from these tables at startup
    }
  } catch (e) { console.error("  ⚠ Reference data not loaded:", e.message); }
}

schemaReadyPromise = schemaReadyPromise
  .then(() => loadReferenceData())
  .then(() => backfillPortCountryCodes())
  .then(() => backfillPortTimezones())
  .then(() => seedDefaultMilestoneTemplate())
  .then(() => seedDefaultProject())
  .then(() => seedChargeCodeSides());

// backfillTicketProjects and backfillTestItems (both historical one-time migrations of
// pre-existing legacy ticket rows into the newer project/test_items shape) are dropped — nothing
// in a fresh Postgres install can have either legacy shape.
// ─── Map functions ────────────────────────────────────────────────────────────

// Carrier connectivity is DCSA only (DCSA-everywhere program, Epic TKT-G2J60Z; decided by the user
// 2026-10-11). A carrier is reached through its active Carrier Integration (a real DCSA API), or —
// when it has none, and outside production or with App Settings → "Demo carrier" on — through the
// built-in DCSA carrier simulator (lib/dcsa-simulator), which CargoDesk talks to exactly like a real
// carrier. Otherwise it can't be booked from CargoDesk: there is no manual confirmation, no eAdapter
// and no hard-coded list of bookable carriers any more (all retired 2026-10-11).
const createDcsaSimulator = require("./lib/dcsa-simulator");
const dcsaSimulator = createDcsaSimulator({ query, uid, getSettings, port: () => PORT,
  expectedArrival: async ref => (await query("SELECT requested_eta FROM carrier_bookings WHERE carrier_booking_request_reference=$1", [ref]))[0]?.requested_eta || "",
  // The spot desk prices the departures schedule search shows (routes/system.js carrierSailings).
  sailingsFor: q => (ctx.carrierSailings ? ctx.carrierSailings(q) : []) });
// The demo CMA CGM (the CarrierBooking API Hub, epic TKT-88BNTD story H7): CMA's own APIs for the CMA connector, on wherever the
// DCSA demo carrier is.
const cmaSimulator = require("./lib/cma-simulator")({ query, uid, allowed: () => dcsaSimulator.allowed(), port: () => PORT });
// Carrier connection errors and health (story TKT-CDKTEN, 2026-12-01): every failed carrier call under a reference (CE-…), each
// connection's health, the admins' alert, and the archive move after 90 days (lib/archive.js). Timers start with the server.
const carrierConnections = require("./lib/carrier-connections")({ query, getCarrierAdapter, dcsaSimulator, configOf });
carrierConnections.start();

// The connection for a carrier that offers `capability` ('booking' | 'tracking' | 'schedules' | …),
// with its adapter and call config — or null. A real integration needs to be active, have the
// capability ticked and an adapter registered, and the api_carrier_integrations_enabled master switch
// on; failing that, the simulator stands in for the capabilities it implements. The one lookup every
// carrier path uses (booking request, update, cancel, polling, Track & Trace, schedule search).
// `row.is_simulator` tells the two apart.
async function carrierIntegrationFor(carrierCode, capability) {
  if (!carrierCode) return null;
  // No carrier connection for a request about an imported shipment (lib/imported-shipment-context.js).
  if (importedShipmentContext.getStore()) return null;
  if ((await getSettings()).api_carrier_integrations_enabled !== 'false') {
    const [row] = await query("SELECT * FROM carrier_integrations WHERE carrier_code=$1 AND is_active=TRUE", [carrierCode]);
    let caps = [];
    try { caps = JSON.parse(row?.capabilities || "[]"); } catch { /* malformed → no capabilities */ }
    const adapter = row && caps.includes(capability) ? getCarrierAdapter(row.adapter_key) : null;
    if (adapter) return { row, adapter, config: configOf(row) };
  }
  if (!(await dcsaSimulator.allowed())) return null;
  // "Book by e-mail" on the carrier's profile (2026-12-23, §8.77): the demo carrier doesn't stand in for this carrier, so with no
  // connection of its own it is booked by e-mail (outside production too, where the demo carrier answers every other carrier).
  const [byEmail] = await query("SELECT value FROM carrier_profile_settings WHERE carrier_code=$1 AND key='book_by_email'", [carrierCode]).catch(() => []);
  if (byEmail?.value === "1") return null;
  const sim = dcsaSimulator.integration(carrierCode, capability);
  const adapter = sim ? getCarrierAdapter(sim.row.adapter_key) : null;
  return adapter ? { ...sim, adapter } : null;
}

// Can a booking request be sent for this carrier? (officeId is no longer used: eAdapter's per-office
// configs are gone; kept in the signature for its callers.)
async function isEdiBookable(carrierCode, officeId) { // eslint-disable-line no-unused-vars
  return !!(await carrierIntegrationFor(carrierCode, "booking"));
}
// Fixed, curated additional party roles (Epic TKT-5XFCAP) — alongside the 4 hardcoded
// shipper/consignee/notify/principal roles on shipments. Frontend keeps its own copy in
// src/tokens.js (frontend/backend don't share a module).
// Customs Broker is split Export/Import (not a single role) since each shipment can only
// hold one party per role and the two are routinely handled by different brokers — also a
// deliberate setup for the later Customs & Regulatory Filing epic (TKT-XW6TQK). "Agent" (bare)
// is a generic, manually-picked catch-all with no carrier/port linkage. The carrier's own local
// offices (once "Line Agent (Export/Import)" here) are carrier offices since 2026-11-16, kept on
// the carrier's profile and the shipment's own copy (lib/carrier-offices.js), not party roles.
const ADDITIONAL_PARTY_ROLES = [
  "Forwarder", "Customs Broker (Export)", "Customs Broker (Import)",
  "Trucker (Pre-carriage)", "Trucker (On-carriage)",
  "Also Notify Party", "Bank", "Insurance Provider", "Agent",
  "NVOCC", "Co-Loading NVOCC",
];
// Customs & Regulatory Filing (Epic TKT-XW6TQK) — the two filing types a shipment can
// independently need, AES/EEI (export) and ISF/AMS (import). Simulated/mock only.
const CUSTOMS_FILING_TYPES = ["AES_EEI", "ISF_AMS"];

const LEG_LOC_ABBR = { 'Door': 'DR', 'Terminal': 'PT', 'Container Yard': 'CY', 'CFS': 'CFS', 'GPS Coordinates': 'GPS' };
const GPS_LOC_TYPE = 'GPS Coordinates';

// Routing term (DR-CY, PT-PT, ...) of shipment_legs rows in leg order: from where the first
// carrier-arranged leg starts to where the last one ends. Merchant's Haulage and Customer Arranged
// legs are the customer's own, so they don't count; a SEA leg's ends are always Terminal.
const routingTermOf = legs => {
  const cLegs = legs.filter(l => !["Merchant's Haulage", "Customer Arranged"].includes(l.movement_type || l.mot));
  if (!cLegs.length) return null;
  const isSea = l => l.leg_type ? l.leg_type === 'SEA' : l.mot === 'SEA'; // same test as syncShipmentFromLegs
  const endType = (leg, side) => isSea(leg) ? 'Terminal' : (leg[`${side}_loc_type`] || 'Terminal');
  const a = endType(cLegs[0], 'pol'), b = endType(cLegs[cLegs.length - 1], 'pod');
  return (LEG_LOC_ABBR[a] || a) + '-' + (LEG_LOC_ABBR[b] || b);
};

const syncShipmentFromLegs = async (shipmentId, actorId = null) => {
  const legs = await query("SELECT * FROM shipment_legs WHERE shipment_id=$1 ORDER BY leg_order ASC", [shipmentId]);
  if (!legs.length) {
    // Every leg was just removed (e.g. unlinking a schedule) — the schedule-derived fields
    // this function writes are now stale and must be cleared, not left showing the last-known
    // sailing forever. pol/pod were previously left untouched here on the theory that they're
    // shipment-level fields set independently at creation, not purely leg-derived — reversed
    // per direct request (found live: SHP-8C7JZW) once a shipment has zero legs there is no
    // real routing left to describe, and pol/pod showing the old ports as if still valid is
    // actively misleading everywhere they're read (the header, the routing pill, exports).
    // carrier_code is left untouched — the user's own report only asked for POL/POD to reset.
    await query(`UPDATE shipments SET pol='', pod='', etd='', eta='', vessel='', vessel_imo='', voyage='', routing_term=NULL WHERE id=$1`, [shipmentId]);
    if (ctx.carrierOffices) await ctx.carrierOffices.refresh(shipmentId, actorId || "").catch(e => console.warn("carrier offices refresh:", e.message));
    return;
  }
  const first = legs[0], last = legs[legs.length - 1];
  // leg_type is the authoritative field for this distinction; mot is the older, legacy column
  // (still written alongside it, per LEG_TO_MOT) — only trust mot when leg_type is genuinely
  // blank (pre-leg_type-era legacy data). Checking mot as an unconditional OR-alternative, as
  // this used to, breaks the moment the two disagree: found live on SHP-WKX04E, whose Delivery
  // leg has leg_type='Delivery' but a stale mot='SEA' — the OR-check matched it as a "sea leg"
  // ahead of the real ones, and the fields resolved off it (a Delivery leg has no real etd/eta of
  // its own) came out blank instead of raising the actual sailing's dates.
  const isSeaLeg = l => l.leg_type ? l.leg_type === 'SEA' : l.mot === 'SEA';
  const seaLeg = legs.find(isSeaLeg) || first;
  // `last` is just the array's final row by leg_order — normally the journey's real endpoint,
  // but a trailing Carrier's Haulage Delivery leg's own eta is essentially never filled in (the
  // vessel's arrival at the discharge port, not the final-mile truck run, is what "ETA" means to
  // an operator), so `last.eta` silently evaluates to blank the moment a Delivery leg exists.
  // Falls back to the LAST sea leg's own eta — for a TSP journey that's the final segment's
  // arrival, not the first one `seaLeg` above already resolves to for departure fields. Falls
  // back to `last` (not `seaLeg`/`first`), same as the pre-fix code did, for the degenerate
  // no-SEA-leg-at-all case (pure trucking, no ocean movement) — that edge case's behavior is
  // deliberately left exactly as it was.
  const lastSeaLeg = [...legs].reverse().find(isSeaLeg) || last;
  // The shipment's vessel, voyage and IMO are the MAIN sea leg's — the one with the longest transit
  // (lib/mainLeg.js; agreed 2026-10-21) — not the first one's, which on a transshipment is the
  // feeder (found on SHP-8C7JZW: ATHENA 2 days to Antwerp, then ZEUS 7 days across; the header said
  // ATHENA). ETD stays the first sea leg's and ETA the last's.
  const seaLegs = legs.filter(isSeaLeg);
  const mainSeaLeg = seaLegs[mainLegIndex(seaLegs)] || seaLeg;
  const routingTerm = routingTermOf(legs);
  // Real bug found on a live shipment (SHP-L46XMM): this used to unconditionally roll the SEA
  // leg's own carrier up onto the shipment via COALESCE(NULLIF(?,''), carrier_code) — correct
  // for the "carrier decided leg-by-leg" case (blank shipment carrier, or no contract driving
  // it), but it silently clobbered a Central contract's own carrier the moment ANY leg carried
  // a different one, with no audit trail (this function writes via a bare UPDATE, never
  // logEvent) — the sailing search then read that now-wrong shipment.carrierCode and searched
  // the wrong carrier's schedules entirely, with no record anywhere of how it got that way.
  // A Central contract's carrier is the authoritative one once a contract is attached — a
  // leg's own carrier should never silently override it. Every other shipment (no Central
  // contract yet, or Central with the SAME carrier) keeps the exact prior roll-up behavior.
  const [shipmentRow] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
  const contractLocksCarrier = shipmentRow?.contract_type === 'Central' && !!shipmentRow?.contract_id;
  const legCarrier = seaLeg.carrier_code || '';

  // Real bug found live (SHP-PZ9IJI): the carrier-lock above stops a leg from silently
  // overriding a Central contract's carrier, but nothing ever stopped Add Sailing/Schedule
  // Generator from applying a genuinely DIFFERENT carrier's sailing on top of an already-locked
  // contract in the first place — the contract (CMDU) and the actual schedule/legs (HLCU) just
  // silently disagreed forever, with no warning anywhere and no cascade. Once the leg's own
  // carrier genuinely diverges from a locked Central contract, that contract no longer describes
  // what's actually being shipped — drop it (same field-reset shape the CRD-vs-ETD guard already
  // uses in PUT /api/shipments/:id: contract_id/contract_ref/allocation_id/contract_routing_id
  // cleared, contract_type deliberately left as-is so the UI lands on its existing "Central
  // selected, no contract picked yet" state, status forced to Requires Review) rather than either
  // silently ignoring the new carrier forever or silently keeping a contract that's no longer valid.
  const contractDropped = contractLocksCarrier && !!legCarrier && legCarrier !== shipmentRow.carrier_code;
  const newCarrierCode = (contractLocksCarrier && !contractDropped)
    ? (shipmentRow.carrier_code || '')
    : (legCarrier || shipmentRow?.carrier_code || '');
  // first.pol/last.pod fall back to the SEA leg's own port when the bookending Pick-up/Delivery
  // leg is a classified GPS site (pol/pod blanked there by design) — the shipment's overall
  // pol/pod must still resolve to a real UN/LOCODE, since it feeds B/L generation, exports, and
  // every list/header surface that expects a real port.
  // etd/eta are strictly a sea-schedule concept — the first and last SEA leg's own dates, never
  // whatever legs[0]/legs[-1] happen to be array-position-wise. `first.etd` used to feed etd
  // directly, which only looked right on a plain shipment where the Pick-up leg's own etd
  // happened to be set to the same date; `last.eta` used to feed eta directly, which broke the
  // moment a Delivery leg existed (its own eta is essentially never filled in — the vessel's
  // arrival at the discharge port is what "ETA" means, not the final-mile truck run). Found live
  // on SHP-WKX04E. etd/eta already double as the "confirmed once known" fields (AIS TKT-ZFO2OM)
  // — when the AIS listener updates a SEA leg's etd/eta in place after a confirmed departure/
  // arrival, this existing rollup carries it up to the shipment the same way it always has, no
  // separate atd/ata bookend needed.
  await query(`UPDATE shipments SET pol=$1, pod=$2, etd=$3, eta=$4, carrier_code=$5, vessel=$6, vessel_imo=$7, voyage=$8, routing_term=$9,
    contract_id=$10, contract_ref=$11, allocation_id=$12, contract_routing_id=$13, status=$14 WHERE id=$15`,
    [first.pol || seaLeg.pol || '', last.pod || seaLeg.pod || '', seaLeg.etd || null, lastSeaLeg.eta || null,
     newCarrierCode, mainSeaLeg.vessel || '', mainSeaLeg.vessel_imo || '', mainSeaLeg.voyage || '', routingTerm,
     contractDropped ? '' : (shipmentRow.contract_id || ''), contractDropped ? '' : (shipmentRow.contract_ref || ''),
     // allocation_id carries a real FK now (2026-09 Space Configuration spec, gap #3) — must
     // stay/become NULL, never '', or this read-back-and-rewrite violates the constraint on
     // every shipment with no allocation (the previously-silent '' sentinel is no longer valid).
     contractDropped ? null : (shipmentRow.allocation_id || null), contractDropped ? '' : (shipmentRow.contract_routing_id || ''),
     contractDropped ? 'Requires Review' : shipmentRow.status, shipmentId]);
  // Weekly space counts a shipment in its ETD's week, so a new ETD (a roll) can move it into
  // another week: refresh its pool's badges (Epic TKT-KFGL81).
  if (!contractDropped && shipmentRow.allocation_id && String(shipmentRow.etd || '') !== String(seaLeg.etd || ''))
    await recomputeSpaceBadgesForAllocation(shipmentRow.allocation_id);
  if (contractDropped) {
    await logEvent(shipmentId, 'CONTRACT_DROPPED', 'contract_id', shipmentRow.contract_id, null,
      JSON.stringify({ reason: 'Schedule carrier no longer matches the attached Central contract',
        contractCarrier: shipmentRow.carrier_code, scheduleCarrier: legCarrier, seaLegId: seaLeg.id }), actorId);
  }
  // Closes the "no audit trail" half of the bug above — any future roll-up that actually
  // changes carrier_code (the legitimate blank-carrier/no-contract case, or the contract-drop
  // case above) is now traceable the same way a manual edit already is, instead of only ever
  // showing up as an unexplained diff.
  if (shipmentRow && newCarrierCode !== (shipmentRow.carrier_code || '')) {
    await logEvent(shipmentId, 'FIELD_UPDATED', 'carrier_code', shipmentRow.carrier_code || null, newCarrierCode || null,
      JSON.stringify({ source: 'syncShipmentFromLegs', legCarrier, seaLegId: seaLeg.id }), actorId);
    // ensureBookingCreated (the usual trigger for supersedeIfCarrierChanged) no-ops the instant
    // there's no contract — which is exactly the state the drop above just created — so a
    // pending booking under the OLD carrier needs this called directly, or it would never get
    // cancelled/archived at all once the contract that would have gated it is gone.
    const [existingBooking] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipmentId]);
    if (existingBooking) {
      const [freshShipment] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
      await supersedeIfCarrierChanged(freshShipment, existingBooking);
    }
  }
  // A new carrier, port of loading or port of discharge picks those carrier offices again (§8.53).
  if (ctx.carrierOffices) await ctx.carrierOffices.refresh(shipmentId, actorId || "").catch(e => console.warn("carrier offices refresh:", e.message));
};

// Row-mapper functions (mapShipment, mapContainer, mapCustomer, etc.) live in lib/mappers.js —
// extracted since they're pure functions of a DB row, needing only portLanesMap (for
// mapShipment's tradeLane) and CUTOFF_WARNING_DAYS (for mapContainer's cutoff badges) threaded
// in, matching the createAisListener({ query, ... }) factory pattern already used in this codebase.
const CUTOFF_WARNING_DAYS = 3;
const {
  SVC_ABBR, longestLane, cutoffState, roundCents, costLineEffectiveUsd, COST_LINE_EFFECTIVE_USD_SQL,
  mapShipment, mapShipmentLeg, mapCostLine, mapService, mapRateSnapshot, mapRateSnapshotLine,
  mapChargeCodeDefinition, mapContainer, mapContainerEvent, mapContainerPackage, mapShipmentParty, mapSideOffice,
  mapPackTypeDefinition, mapDutyRateChapter, mapHsCode, mapScheduledReport, mapContainerTypeDefinition, mapDocumentTemplate, mapAllocation, mapCarrier, mapVessel, mapPortLocation, mapLinkedPort,
  mapTradeLane, mapScopeItem, mapOffice, mapOfficeMailSettings,
  mapSystemEmailSettings,
  mapBranch, mapOrgCountry, mapRegion, mapCountry, mapTicketLink, mapTicket, mapTestItem,
  mapTestCaseLink, mapEdiMessage, mapCarrierBooking, mapCarrierIntegration, mapCustomsFiling, mapShippingInstructions, mapKbProject, mapKbVersion,
  mapKbColumn, mapCustomer, mapCustomerIdentifier, mapCustomerScreening, mapCustomerDoc,
  mapCustomerContact, mapCommodity, mapSystemMessage, mapMilestone, mapMilestoneTemplate,
  mapContract, mapLeg, mapRate, mapContractRouting, mapCarrierInvoice, mapCarrierInvoiceLine,
  mapChargeDefaultSetup, mapChargeDefaultLine,
  mapGlAccountMapping, mapGlExportBatch, mapCustomerStatement, mapCustomerStatementLine,
  mapQuote, mapQuoteLine, mapOpportunity,
  mapInvoiceReasonCode, mapInvoiceStatusOverride,
  mapLoopCode, mapLoopCodePort,
} = createMappers({ portLanesMap, CUTOFF_WARNING_DAYS });

// Needs costLineEffectiveUsd (just destructured above from createMappers) and getSettings (a
// hoisted function declaration, safe to reference from anywhere in this module) — so this can't
// sit up near applyChargeDefaults' own instantiation, which only needed query/uid.
const { runGlExport } = require("./lib/gl-export")({ query, transaction, uid, costLineEffectiveUsd, getSettings,
  entityByShipment: (...a) => entityByShipment(...a), entityOfLines: (...a) => ctx.officeSplit.entityOfLines(...a),
  // K1: what isn't on the Charge Codes list waits (built later than this line, so read at run time).
  offList: lines => (ctx.chargeCodes ? ctx.chargeCodes.offList(lines) : Promise.resolve([])) });
// One SELL line, one live billing document (TKT-2F19XD) — see lib/billing-holds.js.
const { billingHolds, describeHolds } = require("./lib/billing-holds")({ query });
// A shipment's legal entity (branch) — see lib/legal-entities.js.
const { entityByShipment } = require("./lib/legal-entities")({ query });

function matchesScopeItem(s, item) {
  if (item.item_type === 'trade_lane') {
    try {
      const { origin, dest } = JSON.parse(item.value);
      const polLanes = portLanesMap[s.pol] || new Set();
      const podLanes = portLanesMap[s.pod] || new Set();
      return polLanes.has(origin) && podLanes.has(dest);
    } catch { return false; }
  }
  if (item.item_type === 'pol')     return item.value === s.pol;
  // A country scope means "shipments touching this country" — checking only the POL side
  // (TKT-M7XHLA) let a shipment whose POD is in the scoped country slip through unseen, the
  // exact gap 'trade_lane' above already avoids by checking both ends of the lane.
  if (item.item_type === 'country') return portCountryMap[s.pol] === item.value || portCountryMap[s.pod] === item.value;
  return false;
}

// Credit Control Depth, third pass (TKT-GLWMFP) — "only the trade manager working that trade
// lane may ever override a credit block" is a direct, explicit business rule, not inferred: no
// fallback to admin/operator, and no fallback to a trade_manager whose own scope doesn't cover
// this shipment's lane. Plain role-membership check (req.user.roles.includes(...), matching
// requireRole's own convention exactly) rather than primaryRoleSV's effective-role/rank logic —
// trade_manager isn't the top of a hierarchy here, it's a specific, narrow grant that should
// hold even for a user who also carries a higher-ranked role.
// A credit_overrides row for an over-limit generation stays valid for this long after approval
// — a grace window, not strict single-use (see routes/shipment-ops.js's findOverLimitBlock for
// why: one logical "generate invoices" action can fire this route several times in a row for a
// per-container split, and single-use-on-first-call would silently re-block containers 2..N).
const OVERRIDE_GRACE_MS = 60 * 60 * 1000;

async function userOwnsLaneForShipment(user, shipment) {
  if (!user?.roles?.includes('trade_manager') || !shipment) return false;
  const scopeItems = await query(
    "SELECT * FROM user_scope_items WHERE user_id=$1 AND item_type='trade_lane'", [user.id]
  );
  return scopeItems.some(item => matchesScopeItem(shipment, item));
}

// Same authority, scoped to a customer rather than one shipment — true when ANY shipment where
// this customer is Shipper/Consignee/Principal falls in one of the user's own trade lanes.
// Deliberately broader than userOwnsLaneForShipment (credit_hold lives on the customer, not one
// shipment) but never broader than the user's own actual lane grants.
async function userOwnsLaneForCustomer(user, customerId) {
  if (!user?.roles?.includes('trade_manager')) return false;
  const scopeItems = await query(
    "SELECT * FROM user_scope_items WHERE user_id=$1 AND item_type='trade_lane'", [user.id]
  );
  if (!scopeItems.length) return false;
  const shipments = await query(
    "SELECT pol, pod FROM shipments WHERE shipper_id=$1 OR consignee_id=$1 OR principal_id=$1", [customerId]
  );
  return shipments.some(s => scopeItems.some(item => matchesScopeItem(s, item)));
}

// Involved Offices — per-side edit permission (Nested Office Groups follow-up, disaster-recovery
// reassignment). Who's allowed to CHANGE a shipment's Export or Import office assignment is a
// company-wide department fact, not tied to whichever specific office happens to hold it today —
// an Export-department (SE) office user can reassign ANY visible shipment's Export side to their
// own office, which is the whole point of the disaster-recovery scenario (a DIFFERENT office
// steps in, not just the one already assigned). admin/operator and any user with `allOffices`
// (the existing office-based-visibility opt-out, `users.all_offices`) bypass entirely — this only
// bites a user an admin has deliberately scoped to specific offices. `side` is 'Export'/'Import'/
// 'Controlling' — Controlling isn't tied to a department, so either side's own office user (or
// the same bypasses) may reassign it. Mirrors applyShipmentAccessFilter's own admin/operator
// bypass and the X-Office-Id "active office" header ShipmentFormPage.jsx already reads department
// off of for its own EMO/IMO auto-default.
// Verifies the caller is actually assigned (via user_offices) to the office named in the
// x-office-id header — never just trusts the client-supplied value at face value, the same
// discipline applyShipmentAccessFilter's own inline check below already used. admin/operator/
// allOffices bypass this (checked here too, defense-in-depth, even though every current caller
// already checks it first). Returns the office row when genuinely valid, else null.
//
// 2026-09-03 audit: canEditOfficeSide and routes/finance.js's callerEntityScope both used to
// trust the raw header with ZERO validation against user_offices — a real, live-confirmed
// authorization bypass. Verified with a real scratch user (occ_bk role, allOffices:false,
// assigned to exactly one Export office): setting x-office-id to a completely different Import
// office they had no assignment to — trivially discoverable via the already-authenticated
// GET /api/offices — let them successfully perform an Import-side-gated write (assigning a Line
// Agent (Import) party, 201 Created) they should never have been able to reach. This helper
// factors out applyShipmentAccessFilter's own already-correct validation so canEditOfficeSide and
// callerEntityScope can reuse it instead of each trusting the header independently.
async function resolveActiveOffice(req) {
  const user = req?.user;
  if (!user) return null;
  const activeOfficeId = req.headers?.['x-office-id'];
  if (!activeOfficeId) return null;
  const jwtRoles = Array.isArray(user.roles) ? user.roles : (user.role ? [user.role] : ['viewer']);
  const [office] = await query("SELECT * FROM offices WHERE id=$1", [activeOfficeId]);
  if (!office) return null;
  if (jwtRoles.includes('admin') || jwtRoles.includes('operator') || user.allOffices) return office;
  const [assignment] = await query("SELECT 1 FROM user_offices WHERE user_id=$1 AND office_id=$2", [user.id, activeOfficeId]);
  return assignment ? office : null;
}

async function canEditOfficeSide(req, side) {
  const user = req?.user;
  if (!user) return false;
  const jwtRoles = Array.isArray(user.roles) ? user.roles : (user.role ? [user.role] : ['viewer']);
  if (jwtRoles.includes('admin') || jwtRoles.includes('operator')) return true;
  if (user.allOffices) return true;
  if (side === 'Controlling') return (await canEditOfficeSide(req, 'Export')) || (await canEditOfficeSide(req, 'Import'));
  const dept = side === 'Export' ? 'SE' : side === 'Import' ? 'SI' : null;
  if (!dept) return false;
  const office = await resolveActiveOffice(req);
  return !!office && office.department === dept;
}

// User-Management/Access-Scoping Redesign (2026-09-12) — Region/Branch/Country office grants +
// Quotes/Opportunities scoping. Centralizes "what offices can this user see" into one place so
// applyShipmentAccessFilter and the new quote/opportunity filter can't independently drift into
// disagreement — this project has hit that "disagreeing engines" bug class repeatedly (carrierTrends
// vs consumedMap, recomputeSpaceBadge vs loadTeuBuckets, MatchedShipmentsTable's own heuristic, ...).

// Legitimate role downgrade: X-Active-Role names a role the caller actually holds. Membership-
// based, NOT rank-based — matches App.jsx's own availableRoles/effectiveRoles exactly (a prior
// fix there restricted the impersonation switcher to strictly the roles an account actually has,
// nothing rank-inferred: `effectiveRoles = activeRole ? [activeRole] : userRoles`, App.jsx:398).
// A rank-based comparison (`< `, this function's original shape) silently failed to treat
// switching between two CO-EQUAL roles as a real downgrade — sales/occ_bk/trade_manager are all
// rank 1 by design (non-hierarchical specialty roles), so a sales+occ_bk user activating "sales"
// was never ranked strictly below their tied "primary" and the switch was silently ignored.
// Found live (2026-09-12 QA pass) as the reason the requireRole fix below didn't work on its
// first pass: a sales+occ_bk user with X-Active-Role:sales still got 201 creating a shipment,
// because the rank check treated occ_bk-vs-sales as "not a downgrade" and left the full JWT
// roles array (including occ_bk) in effect. Membership can never be a privilege escalation
// beyond what the token already allows, so no rank check is needed at all.
function activeRoleDowngrade(user, req) {
  const jwtRoles = Array.isArray(user?.roles) ? user.roles : (user?.role ? [user.role] : ['viewer']);
  const requestedRole = req?.headers?.['x-active-role'] || null;
  return (requestedRole && jwtRoles.includes(requestedRole)) ? requestedRole : null;
}

function deriveEffectiveRole(user, req) {
  const jwtRoles = Array.isArray(user?.roles) ? user.roles : (user?.role ? [user.role] : ['viewer']);
  const primaryRole = jwtRoles.reduce(
    (best, r) => (ROLE_RANK_SV[r] ?? 0) > (ROLE_RANK_SV[best] ?? 0) ? r : best,
    'viewer'
  );
  return activeRoleDowngrade(user, req) || primaryRole;
}

// Direct user_offices ∪ cascaded Branch/Country grants (user_scope_items item_type
// 'branch_office'/'country_office') − exclusions. Role-blind by design (matches user_offices'
// own role-blind nature — a grant configured under one of a user's roles applies no matter which
// role is active, keeping the two office-visibility mechanisms consistent with each other).
// Country matching is dual-path (an office's own country_code OR its branch's) — confirmed live
// during design that 9 of 12 real offices have no branch_id set, so a branch-mediated-only join
// would leave most current offices structurally unreachable by any Country grant.
// Exclusions only ever remove a CASCADED grant's offices, never a direct user_offices row — a
// direct, explicit per-office assignment is the strongest signal an admin can give and isn't
// silently defeated by an unrelated exclusion rule (see the final `direct.forEach` re-add below).
async function resolveEffectiveOfficeIds(userId) {
  const direct = await query("SELECT office_id FROM user_offices WHERE user_id=$1", [userId]);
  const included = new Set(direct.map(r => r.office_id));

  const items = await query(
    "SELECT * FROM user_scope_items WHERE user_id=$1 AND item_type IN ('branch_office','country_office')",
    [userId]
  );
  const officesFor = item => item.item_type === 'branch_office'
    ? query("SELECT id FROM offices WHERE branch_id=$1", [item.value])
    : query(
        "SELECT id FROM offices WHERE country_code=$1 OR branch_id IN (SELECT id FROM branches WHERE country_code=$1)",
        [item.value]
      );

  for (const item of items.filter(i => !i.excluded)) (await officesFor(item)).forEach(r => included.add(r.id));
  for (const item of items.filter(i => i.excluded))  (await officesFor(item)).forEach(r => included.delete(r.id));
  direct.forEach(r => included.add(r.office_id));
  return included;
}

// Orchestrates "am I unrestricted / what offices do I have / is my active office valid" into one
// contract both applyShipmentAccessFilter and applyOfficeScopedAccessFilter consume, so neither
// re-derives (and risks disagreeing about) the unrestricted/office-membership decision.
async function resolveOfficeAccess(user, req) {
  if (!user) return { unrestricted: true };
  const effectiveRole = deriveEffectiveRole(user, req);
  if (['admin', 'operator'].includes(effectiveRole)) return { unrestricted: true };
  if (user.allOffices) return { unrestricted: true };
  if ((await getSettings()).offices_allow_all === "1") return { unrestricted: true };

  const officeIds = await resolveEffectiveOfficeIds(user.id);
  const activeOfficeId = req?.headers?.['x-office-id'] || null;
  if (!activeOfficeId) return { unrestricted: false, officeIds, activeOfficeId: null, denied: false };
  return { unrestricted: false, officeIds, activeOfficeId, denied: !officeIds.has(activeOfficeId) };
}

async function applyShipmentAccessFilter(shipments, user, req) {
  if (!user) return shipments;

  const effectiveRole = deriveEffectiveRole(user, req);
  if (['admin', 'operator'].includes(effectiveRole)) return shipments;

  const access = await resolveOfficeAccess(user, req);
  // activeOfficeId null means the client sent no X-Office-Id header at all — never picked one, a
  // stale/cleared header, or (the UI's own "Global Access" choice is gated to allOffices users
  // only, so a restricted account can't reach it deliberately) a client bug. This used to fall
  // through with NO office filtering applied at all whenever that happened — "no header" silently
  // meant "unrestricted," so a user who WAS assigned to a real office, but simply hadn't picked it
  // as active, saw every shipment company-wide instead of just their own office's (2026-09-23
  // finding). Fixed by restricting to the union of every office the account is actually assigned
  // to (resolveEffectiveOfficeIds may return more than one) whenever it has any.
  //
  // Deliberately NOT extended to a user with ZERO offices assigned: that's not a misconfiguration
  // to fail closed on, it's the real, already-relied-on shape of a user scoped ONLY by scope_items
  // (trade_lane/pol/country, the block below) and never by office at all — confirmed by
  // tests/ai-agent-tool-scope.test.js's own trade_manager fixture, assigned no office on purpose.
  // For that user the office dimension imposes no restriction (same as before this fix); the
  // scope_items block immediately below is what actually scopes them.
  if (!access.unrestricted && (access.activeOfficeId || access.officeIds.size > 0)) {
    const officeIds = access.activeOfficeId ? new Set([access.activeOfficeId]) : access.officeIds;
    if (access.activeOfficeId && access.denied) return [];
    const idList = [...officeIds];
    const ph = idList.map((_, i) => `$${i + 1}`).join(",");
    // Additional (backup) offices — a shipment a disaster-recovery office was added to via
    // shipment_side_offices should be visible to that office's staff too, not just the
    // shipment's original EMO/IMO/Controlling.
    const sideOfficeShipmentIds = new Set(
      (await query(`SELECT shipment_id FROM shipment_side_offices WHERE office_id IN (${ph})`, idList))
        .map(r => r.shipment_id)
    );
    shipments = shipments.filter(s =>
      officeIds.has(s.emoOfficeId) ||
      officeIds.has(s.imoOfficeId) ||
      officeIds.has(s.controllingOfficeId) ||
      sideOfficeShipmentIds.has(s.id)
    );
  }

  // Scoped to trade_lane/pol/country only — branch_office/country_office rows are resolved via
  // resolveEffectiveOfficeIds above, not this loop. matchesScopeItem returns false for any
  // unrecognized item_type, so leaving those rows in this query would silently make every
  // shipment invisible to a user who's ever received a Branch/Country grant.
  const scopeItems = await query(
    "SELECT * FROM user_scope_items WHERE user_id=$1 AND item_type IN ('trade_lane','pol','country')", [user.id]
  );

  if (!scopeItems.length) return shipments;

  // Group scope items by type.
  // Within each type: OR (any of the configured values may match).
  // Across types: AND (every configured section must be satisfied).
  // e.g. trade_lane EU-N→NAM AND pol=NLRTM → only NLRTM→NAM shipments.
  const byType = {};
  for (const item of scopeItems) {
    (byType[item.item_type] = byType[item.item_type] || []).push(item);
  }
  const typeGroups = Object.values(byType);

  return shipments.filter(s =>
    typeGroups.length > 0 && typeGroups.every(group => group.some(item => matchesScopeItem(s, item)))
  );
}

// Office-Side Permissions Epic (TKT-Z0LB0W), Phase 1 (TKT-AYX4N0) — the office-SIDE counterpart
// to resolveOfficeAccess/applyShipmentAccessFilter above. Those decide WHICH shipments a user can
// see at all; this decides, for one shipment the caller can already see, which side of its own
// EMO/IMO pair they're acting from — 'export' | 'import' | 'unrestricted'. 'unrestricted' means
// the office-side rule imposes no restriction on this call at all: admin/operator, allOffices,
// offices_allow_all, a user with no office context on THIS shipment (either no office assigned,
// or their office is neither this record's own emoOfficeId nor imoOfficeId), or the edge case
// where the same office holds both roles on one shipment. Deliberately NOT the same question
// canEditOfficeSide (above, 2226) answers — that helper is a company-wide department fact ("is my
// active office's department SE/SI, so I may reassign ANY visible shipment's Export/Import
// office to it") used for disaster-recovery reassignment; this one is per-record and relative
// ("is my office literally the one already recorded as THIS shipment's own export or import
// side"), which is the "per-shipment, relative" scope basis the design review settled on — the
// same person can be export-side on one job and import-side on another.
//
// Reuses resolveOfficeAccess's already-validated resolution (TKT-9YBHNT) rather than reading
// req.headers['x-office-id'] directly — canEditOfficeSide's own sibling callerEntityScope had a
// real, live-confirmed authorization bypass (2026-09-03 audit, see the comment above
// resolveActiveOffice) from trusting that header at face value; access.denied here means the
// header named an office the caller isn't actually assigned to, so it's never trusted — same
// "fall back to the caller's own real offices" behavior as no header being sent at all.
// Split in two for Phase 3 (TKT-5W24J7) — the frontend renders myOfficeSide on every row of
// GET /api/shipments (its actual data source for a shipment's detail sub-pages, per App.jsx's
// own load-everything-once-into-state model), not just one shipment at a time the way every
// Phase 2 call site used this. Re-resolving office access from scratch per row would be a real
// N+1 (a settings read + office-membership query per shipment in the list) — resolveOfficeSideAccess
// does that resolution exactly ONCE per request; sideFromAccess is the cheap, synchronous,
// per-row EMO/IMO comparison. officeSideOf (below) composes both, unchanged for every existing
// single-shipment caller.
async function resolveOfficeSideAccess(user, req) {
  // resolveOfficeAccess already covers the !user / admin-operator / allOffices / offices_allow_all
  // bypasses (returning { unrestricted: true }) — this used to re-check every one of them itself
  // first, which just meant deriveEffectiveRole and getSettings() (a real DB read) both ran twice
  // per call for no behavioral difference (2026-09-25 audit finding).
  const access = await resolveOfficeAccess(user, req);
  if (access.unrestricted) return { unrestricted: true };
  const officeIds = (access.activeOfficeId && !access.denied) ? new Set([access.activeOfficeId]) : access.officeIds;
  return officeIds.size === 0 ? { unrestricted: true } : { unrestricted: false, officeIds };
}

function sideFromAccess(access, shipment) {
  if (!shipment || access.unrestricted) return 'unrestricted';
  const isExport = access.officeIds.has(shipment.emoOfficeId);
  const isImport = access.officeIds.has(shipment.imoOfficeId);
  if (isExport && !isImport) return 'export';
  if (isImport && !isExport) return 'import';
  return 'unrestricted'; // neither office is involved, or one office holds both roles on this shipment
}

async function officeSideOf(user, shipment, req) {
  if (!user || !shipment) return 'unrestricted';
  return sideFromAccess(await resolveOfficeSideAccess(user, req), shipment);
}

// Office-Side Permissions Epic (TKT-Z0LB0W), Phase 1 (TKT-AYX4N0) — looks up a charge_code's own
// Export/Import classification (charge_code_sides, lib/schema.js — see that table's own comment
// for why it's keyed by the charge_code STRING rather than any one FK). Returns null for a
// charge_code with no row yet, which Phase 2's own policy treats as "shared" (visible to both
// sides), never an accidental hide.
async function chargeCodeSide(chargeCode) {
  if (!chargeCode) return null;
  const [row] = await query("SELECT side FROM charge_code_sides WHERE charge_code=$1", [chargeCode]);
  // The only two values the write path (POST /api/charge-code-sides) ever accepts — normalized
  // here, once, so a row with any other value (a raw DB edit, a bad seed) is treated the same
  // as "unclassified" by every caller, instead of some callers' truthy-only checks (`!side`)
  // silently letting corrupted text through as "not gated" while others hide it as a mismatch
  // (2026-09-25 audit finding).
  const side = row?.side;
  return side === "Export" || side === "Import" ? side : null;
}

// Office-Side Permissions Epic (TKT-Z0LB0W), Phase 2 (TKT-NXXVFN) — the write-side guard every
// gated route below calls right after its own shipment lookup (this codebase's established
// pattern: shipmentWrite/postGate are plain role checks, the handler itself does the
// shipment-specific validation — this slots into that same spot rather than adding a second,
// duplicate shipment query via a wrapping middleware). Pass the RAW shipment row exactly as
// queried (mapShipment is applied here, once) and the side this specific action requires
// ('export' | 'import'). Sends the 403 itself and returns true when blocked, so call sites read
// `if (await blockIfWrongSide(req, res, shipment, 'export')) return;`.
async function blockIfWrongSide(req, res, shipmentRow, requiredSide) {
  const side = await officeSideOf(req.user, mapShipment(shipmentRow), req);
  if (side !== 'unrestricted' && side !== requiredSide) {
    err(res, `This is an ${requiredSide}-side action on this shipment — your office is on the ${side} side`, 403);
    return true;
  }
  return false;
}

// Office-Side Permissions Epic (TKT-Z0LB0W), Phase 2 (TKT-NXXVFN) — which of ADDITIONAL_PARTY_ROLES
// (above) are actually one side's job, for the shared POST/PUT/DELETE /api/shipments/:id/parties
// routes. Everything NOT listed here (Forwarder, Also Notify Party, Bank, Insurance Provider,
// Agent, NVOCC, Co-Loading NVOCC) has no side of its own and stays open to whoever could already
// write it — gating the whole shared endpoint by one blanket side would have wrongly blocked an
// import-side user from setting their own Customs Broker (Import) or Trucker (On-carriage).
//
// (The Line Agent (Export)/(Import) roles this once excluded are carrier offices since 2026-11-16, §8.53.)
// Deliberately does NOT include Line Agent (Export)/(Import) — routes/shipments.js already gates
// that pair via its own LINE_AGENT_SIDE + canEditOfficeSide, a different, pre-existing mechanism
// (a company-wide department fact — "is my active office's department SE/SI" — built for the
// disaster-recovery scenario where a DIFFERENT office than the one already assigned steps in,
// deliberately not restricted to whichever office already sits on THIS shipment). Layering this
// epic's per-shipment-relative officeSideOf on top would fight that already-shipped, intentional
// design rather than extend it. Customs Broker/Trucker are new to this epic and have no such
// history, so they use officeSideOf directly, matching every other section here.
const PARTY_ROLE_SIDE = {
  "Customs Broker (Export)": "export", "Customs Broker (Import)": "import",
  "Trucker (Pre-carriage)": "export", "Trucker (On-carriage)": "import",
};

// Quotes/Opportunities analog of applyShipmentAccessFilter — same office-access contract
// (resolveOfficeAccess) applied to a single officeId column instead of the EMO/IMO/Controlling
// triad + shipment_side_offices, plus the SAME trade_lane/pol/country scope-item loop (Regional
// Trade Management's existing reach now also gates quotes/opportunities, not just the credit-hold
// override action) — matchesScopeItem is reused unchanged since it only ever reads .pol/.pod off
// whatever row it's given, and mapQuote/mapOpportunity already carry those fields.
async function applyOfficeScopedAccessFilter(rows, user, req) {
  if (!user) return rows;
  const access = await resolveOfficeAccess(user, req);
  if (!access.unrestricted) {
    if (access.denied || !access.activeOfficeId) return [];
    rows = rows.filter(r => r.officeId === access.activeOfficeId);
  }
  const scopeItems = await query(
    "SELECT * FROM user_scope_items WHERE user_id=$1 AND item_type IN ('trade_lane','pol','country')", [user.id]
  );
  if (!scopeItems.length) return rows;
  const byType = {};
  for (const item of scopeItems) (byType[item.item_type] = byType[item.item_type] || []).push(item);
  const typeGroups = Object.values(byType);
  return rows.filter(r => typeGroups.every(group => group.some(item => matchesScopeItem(r, item))));
}

// Shipment-scope param guard (2026-09-03 shipment-domain audit) — GET /api/shipments/:id has
// always correctly gated a single shipment through applyShipmentAccessFilter, but that check was
// never replicated on the 70+ per-shipment SUB-RESOURCE routes across routes/shipments.js,
// shipment-ops.js, edi.js, customs-filing.js, customers.js, document-distribution.js, and share.js
// (cost-lines, documents, milestones, services, customs-filings, EDI messages, legs, parties,
// schedules, ...) — each would have needed its own author to remember to add the same check by
// hand, and essentially none did. Verified live before this fix: a scoped occ_bk user correctly
// blocked (404) from a shipment's own record could still read its full BUY cost-line data
// (a planted amount) via GET /api/shipments/:id/cost-lines.
//
// A single app.param() callback closes this in one place instead of 70+ individual call sites,
// so a future new route with a :id/:shipmentId param is covered automatically rather than
// re-opening this exact gap by omission. It fires for EVERY :id/:shipmentId param app-wide
// (offices, contracts, customers, allocations, ...), not just shipment ones, since app.param() is
// always global in Express and this codebase has no per-file sub-routers to scope it to — the
// leading "SHP-" check makes it an immediate no-op for any id that isn't a shipment's, so it's
// safe to register once, globally, rather than needing per-router wiring. Applies to every HTTP
// method (GET/POST/PUT/PATCH/DELETE), not just reads — a write to an out-of-scope shipment's
// sub-resource is exactly as much a gap as a read of one.
//
// Deliberately a lightweight query (no port_locations/offices JOINs) — applyShipmentAccessFilter's
// actual filtering logic only ever reads pol/pod/carrierCode and the 3 office-id columns
// (confirmed by reading matchesScopeItem/shipmentMatchesAccessConfig above); every other field
// mapShipment produces defaults safely to '' / null via its own `r.field || ...` guards, and this
// mapped object is never returned to the client — it exists only to run through the same filter
// GET /api/shipments/:id already trusts, on every shipment-scoped request instead of one route.
// One answer for a shipment that isn't there (2026-11-17): it was deleted, or the caller can't see it. Both say the same,
// so a hidden shipment can't be told from a missing one; the code lets the screens step back to the Shipments list.
function shipmentNotFound(res, id) {
  return res.status(404).json({
    error: id ? `Shipment ${id} wasn't found. It may have been deleted, or it isn't visible to your office.`
      : "This shipment wasn't found. It may have been deleted, or it isn't visible to your office.",
    code: "SHIPMENT_NOT_FOUND", ...(id && { shipmentId: id }),
  });
}
async function shipmentScopeParamCheck(req, res, next, id) {
  if (typeof id !== "string" || !id.startsWith("SHP-")) return next();
  try {
    const [row] = await query(
      "SELECT id, pol, pod, carrier_code, emo_office_id, imo_office_id, controlling_office_id FROM shipments WHERE id=$1",
      [id]
    );
    if (!row) return shipmentNotFound(res, id);
    const allowed = await applyShipmentAccessFilter([mapShipment(row)], req.user, req);
    if (!allowed.length) return shipmentNotFound(res, id);
    next();
  } catch (e) { next(e); }
}
app.param("id", shipmentScopeParamCheck);
app.param("shipmentId", shipmentScopeParamCheck);

// Completed and Cancelled shipments are locked (TKT-SPXTGR, decided by the user 2026-10-09): nothing
// about the shipment itself can change any more — header, parties, offices, legs, containers,
// schedules, carrier booking, shipping instructions, services, customs filings — and neither status
// can be left (Cancelled is final; Completed is locked the same way). What stays open, by the same
// decision: finance (cost lines, billing documents, credit overrides — a cancellation fee, or a
// CN01 reversing an invoice already issued), documents, messages, milestones and container events.
// The concurrent-editing lock, share links and compliance screening aren't shipment fields, so they
// stay open too. PUT /api/shipments/:id enforces the lock itself (it also checks what a cancellation
// needs, see routes/shipments.js); this guard covers every /api/shipments/:id/<section> write, so a
// new locked section is covered without touching its route. Registered after the scope check, so an
// out-of-scope shipment still 404s rather than revealing its status.
const LOCKED_SHIPMENT_STATUSES = ["Completed", "Cancelled"];
const LOCK_OPEN_SECTIONS = new Set(["cost-lines", "credit-override", "documents", "messages", "milestones", "container-events", "carrier-events",
  "edit-lock", "share-token", "screen", "screening",
  // The QA export only reads the shipment (2026-11-13): a closed shipment is exported like any other.
  "qa-export",
  // A copy only reads the original (C3, 2026-12-08): a Completed shipment is the usual one to repeat.
  "copy"]);
const lockedShipmentMessage = (id, status) =>
  `${id} is ${status}, so its details are locked. Finance, documents, messages and milestones stay open.`;
function isOpenOnLockedShipment(path) {
  const m = path.match(/^\/api\/shipments\/[^/]+\/([^/]+)(\/.*)?$/);
  if (!m) return true; // /api/shipments/:id itself: PUT checks the lock in its own route; DELETE keeps its own rules
  const [, section, rest = ""] = m;
  if (LOCK_OPEN_SECTIONS.has(section)) return true;
  // The carrier's Master B/L as sent to you (routes/carrier-mbl.js): its PDF, the printed copy and the custody steps stay
  // open, so a closed shipment's file can still be completed for the record (the user, 2026-11-12: "for historical
  // purposes… especially in the US where all the documents need to be accessed"). The form (PUT …/custody) and the
  // carrier's draft review (routes/master-bl.js) stay locked.
  if (section === "master-bl" && /^\/(custody\/(steps|undo)|pdf(\/check)?|print)$/.test(rest)) return true;
  return section === "containers" && /^\/[^/]+\/events$/.test(rest); // container events, recorded per container
}
async function shipmentStatusLock(req, res, next, id) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method) || typeof id !== "string" || !id.startsWith("SHP-")) return next();
  if (isOpenOnLockedShipment(req.path)) return next();
  try {
    const [row] = await query("SELECT status FROM shipments WHERE id=$1", [id]);
    if (row && LOCKED_SHIPMENT_STATUSES.includes(row.status))
      return res.status(409).json({ error: lockedShipmentMessage(id, row.status), code: "SHIPMENT_LOCKED" });
    next();
  } catch (e) { next(e); }
}
// For routes that name the shipment in the body or reach it through a child id, not the URL.
async function lockedShipmentError(shipmentId) {
  if (!shipmentId) return null;
  const [row] = await query("SELECT status FROM shipments WHERE id=$1", [shipmentId]);
  return row && LOCKED_SHIPMENT_STATUSES.includes(row.status) ? lockedShipmentMessage(shipmentId, row.status) : null;
}
app.param("id", shipmentStatusLock);
app.param("shipmentId", shipmentStatusLock);

// An imported shipment sends nothing (QA export, 2026-11-13, lib/shipment-transfer.js, ARCHITECTURE.md §8.50): its
// contacts and carrier references are production's. The actions that send answer 409 IMPORTED_SHIPMENT with a plain
// reason; every other request about it runs inside importedShipmentContext, where carrierIntegrationFor finds no
// carrier connection and office mail refuses, so a send buried in a helper still goes nowhere. Sweeps leave imported
// shipments out in their own queries.
const IMPORTED_SENDING_PATHS = [
  /^\/documents\/[^/]+\/send-(email|edi|webhook)$/,
  /^\/edi-messages\/booking-request$/,
  /^\/carrier-booking\/(send-update|accept-changes|check-status|cancel|withdraw-amendment)$/,
  /^\/shipping-instructions\/(submit|send-update|cancel|reset)$/,
  /^\/master-bl\/(approve|refresh|amend|amendment\/cancel)$/,
  /^\/house-bl\/(issue-ebl|approval\/send)$/,
  /^\/arrival-notice\/refresh$/,
  // The e-mails to a line agent (§8.77; pre-release audit of 0.91.25, A4): the booking request by e-mail and the release request.
  /^\/booking-request\/email$/,
  /^\/arrival-notice\/release-request$/,
  /^\/vessel-times\/sync$/,
  /^\/carrier-events\/sync$/,
  // Putting a split part back sends the first shipment's booking update (C1; pre-release audit TKT-T391WX, A1).
  /^\/put-back$/,
];
async function shipmentImportGuard(req, res, next, id) {
  if (typeof id !== "string" || !id.startsWith("SHP-")) return next();
  try {
    const [row] = await query("SELECT imported_from FROM shipments WHERE id=$1", [id]);
    if (!row?.imported_from) return next();
    const rest = (req.path.match(/^\/api\/shipments\/[^/]+(\/.*)?$/) || [])[1] || "";
    if (req.method !== "GET" && IMPORTED_SENDING_PATHS.some(re => re.test(rest)))
      return res.status(409).json({ error: importedSendError(id), code: "IMPORTED_SHIPMENT" });
    importedShipmentContext.run({ shipmentId: id }, () => next());
  } catch (e) { next(e); }
}
app.param("id", shipmentImportGuard);
app.param("shipmentId", shipmentImportGuard);
const isImportedShipment = async id => !!id && !!(await query("SELECT imported_from FROM shipments WHERE id=$1", [id]))[0]?.imported_from;

const INVERSE_LINK_LABEL = { "Blocks": "Is blocked by", "Duplicates": "Is duplicated by", "Implements": "Is implemented by", "Relates to": "Relates to" };
const inverseLinkLabel = t => INVERSE_LINK_LABEL[t] || t;
// ─── Entity event logger (generic: allocations, contracts, carriers) ─────────
// Async-ified ahead of the eventual Postgres driver swap (ARCHITECTURE.md §13) — a standalone,
// zero-behavior-change prerequisite while still on node:sqlite (awaiting an already-synchronous
// call is a no-op). Every one of its 106 call sites was converted to `await` it, not left
// fire-and-forget — this logger's write must still complete before the caller's response is
// sent, exactly as it does today, since some callers (audit/history reads) depend on that
// ordering within the same request.
const logEntityEvent = async (entityType, entityId, eventType, field = null, oldVal = null, newVal = null, meta = null) => {
  try {
    await query(
      "INSERT INTO entity_events (id,entity_type,entity_id,event_type,field,old_value,new_value,meta,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [`EEV-${uid()}`, entityType, entityId, eventType,
      field   ?? null,
      oldVal  != null ? String(oldVal) : null,
      newVal  != null ? String(newVal) : null,
      meta    ?? null,
      new Date().toISOString()]);
  } catch(e) { console.warn('logEntityEvent failed:', e.message); }
};

// ─── Admin event logger ───────────────────────────────────────────────────────
const logAdminEvent = async (actor, action, targetType = '', targetId = '', details = {}) => {
  try {
    await query(
      "INSERT INTO admin_events (id,actor_id,actor_email,action,target_type,target_id,details,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [`AEV-${uid()}`,
      actor?.id    ?? '', actor?.email ?? '',
      action, targetType, targetId,
      JSON.stringify(details), new Date().toISOString()]);
  } catch(e) { console.warn('logAdminEvent failed:', e.message); }
};

// ─── Shipment event logger ────────────────────────────────────────────────────
// `actorId` is the real acting user's id (req.user?.id) — previously this always wrote the
// literal string 'user' regardless of who actually made the change, making the History tab's
// "actor" column permanently useless (every row read "user"). A call site with no live request
// context (a background sweep, the AIS listener) passes nothing and the row is attributed to
// 'system', which is accurate for those triggers.
const logEvent = async (shipmentId, type, field, oldVal, newVal, meta = '', actorId = null) => {
  try {
    await query(
      "INSERT INTO shipment_events (id,shipment_id,event_type,field,old_value,new_value,actor,occurred_at,meta) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [`EVT-${uid()}`, shipmentId, type,
      field   ?? null,
      oldVal  != null ? String(oldVal) : null,
      newVal  != null ? String(newVal) : null,
      actorId || 'system', new Date().toISOString(), meta]);
  } catch(e) { console.warn('logEvent failed:', e.message); }
};

// Fields to track on shipments (db column → human label)
const TRACKED_FIELDS = {
  pol:            'Port of Loading',
  pod:            'Port of Discharge',
  status:         'Status',
  etd:            'Estimated Departure',
  eta:            'Estimated Arrival',
  carrier_code:   'Carrier',
  vessel:         'Vessel',
  vessel_imo:     'Vessel IMO',
  voyage:         'Voyage',
  incoterm:       'Incoterm',
  commodity_code: 'Commodity',
  booking_ref:    'Booking Reference',
  bl_number:      'B/L Number',
  master_bl_number: 'Master B/L Number',
  bl_release_type: 'B/L Release Type',
  master_bl_release_type: 'Master B/L Release Type',
  coload_tariff_reference: 'Co-Load Tariff Reference',
  contract_type:  'Contract Type',
  contract_id:    'Contract ID',
  contract_ref:   'Contract Reference',
  allocation_id:  'Space Configuration',
  // The parties (2026-11-13): the principal can now move with the incoterm (lib/incoterm-principal.js), so who changed
  // a party, and why, is on the History.
  shipper_name:   'Shipper',
  consignee_name: 'Consignee',
  notify_name:    'Notify Party',
  principal_name: 'Principal',
};

const TRACKED_CTR_FIELDS = {
  container_number:  'Container Number',
  size:              'Size',
  type:              'Equipment Type',
  iso_equipment_code: 'ISO Equipment Code',
  seals:             'Seals',
  hs_code:           'HS Code',
  cargo_description: 'Cargo Description',
  gross_weight_kg:   'Gross Weight (kg)',
  volume_cbm:        'Volume (CBM)',
  is_dg:             'Dangerous Goods',
  dg_class:          'DG Class',
  vgm_weight_kg:        'VGM Weight (kg)',
  vgm_status:            'VGM Status',
  vgm_cutoff:            'VGM Cutoff',
  vgm_method:            'VGM Method',
  cy_cutoff:             'CY Cutoff',
  origin_free_time_days: 'Origin Demurrage Free Time (days)',
  dest_free_time_days:   'Destination Demurrage Free Time (days)',
  origin_detention_free_days: 'Origin Detention Free Time (days)',
  dest_detention_free_days:   'Destination Detention Free Time (days)',
  set_temperature_c: 'Reefer Set Temperature (°C)',
  dg_details: 'Dangerous Goods Details',
  is_shipper_owned: 'Shipper-Owned (SOC)',
  tare_weight_kg: 'Tare Weight (kg)',
  is_non_operating_reefer: 'Non-Operating Reefer (as a dry box)',
  reefer_settings: 'Reefer Settings',
};

// Compliance-badge thresholds: how many days out a fixed cutoff (VGM/CY) or a
// container-events-derived free-time window (demurrage/detention) turns amber
// before it's overdue. Free time windows are themselves usually only 3-7 days,
// so they get a tighter warning window than a fixed planning-deadline cutoff.
// (CUTOFF_WARNING_DAYS itself is declared earlier, alongside the createMappers() call —
// mapContainer's cutoffState needs it threaded in at factory-creation time.)
const FREE_TIME_WARNING_DAYS = 2;

// ─── Milestone auto-completion (TKT-OZD4V8) ────────────────────────────────────
// Wires external events (EDI booking confirmation, container Gate In/Out, VGM
// submission) into the existing shipment_milestones lifecycle instead of requiring a
// manual completion for things the system already knows happened. No-ops if the
// milestone row doesn't exist yet (init hasn't run) or is already completed — a manual
// completion (with its own note/date) is never silently overwritten by an auto one.
const autoCompleteMilestone = async (shipmentId, milestoneKey, note) => {
  const [row] = await query("SELECT * FROM shipment_milestones WHERE shipment_id=$1 AND milestone_key=$2", [shipmentId, milestoneKey]);
  if (!row || row.completed_at) return;
  const now = new Date().toISOString();
  await query("UPDATE shipment_milestones SET completed_at=$1, completed_by=$2, note=$3 WHERE id=$4",
    [now, 'System (Auto)', note, row.id]);
  await onMilestoneCompleted({ ...row, completed_at: now });
};

// ─── Carrier booking auto-creation ─────────────────────────────────────────────
// Once a shipment has both a contract (contract_id for Central, or a manual contract_ref
// for SPOT/Pending/Customer Own) and a schedule, it's ready to book: a carrier_bookings
// row is created automatically in a new 'Created' status, giving it a real BKG- surrogate
// key before anyone has to explicitly send anything.
//
// "Has a schedule" deliberately covers TWO cases, not just one — found via a real bug
// report (SHP-VSB0Z2): a shipment_schedules row (from a sailing search-and-save or a
// Schedule Generator link) is the formal case, but a shipment can just as legitimately
// have its Route Legs filled in by hand (real POL/POD/ETD per SEA leg) without ever going
// through Add Sailing — that's still a real schedule from the operator's point of view,
// it just never produced an audit-trail row. Requiring etd specifically (not just "a SEA
// leg exists") matters: ShipmentFormPage defaults every new leg to legType SEA, so nearly
// every shipment has an empty one from the moment it's created — checking bare existence
// would fire the moment a contract is added to ANY shipment, regardless of whether real
// routing info exists yet.
//
// Called from every route that can newly satisfy either precondition (contract
// assignment, schedule save, Schedule Generator create/link) — idempotent (no-ops once a
// booking row already exists, same "never silently overwritten" rule autoCompleteMilestone
// above already follows) and safe to call unconditionally even when nothing changed.
// Copies a booking row into carrier_booking_archive AS-IS (keeps its own BKG- id — the
// surrogate key it already had) then deletes it from the live table. Called only from
// ensureBookingCreated's supersede branch below.
const archiveBooking = async (booking, reason) => {
  const now = new Date().toISOString();
  await query(`INSERT INTO carrier_booking_archive
    (id, shipment_id, carrier_code, status, last_response_status, booking_ref, correlation_id,
     is_mock, requested_at, requested_by, responded_at, confirmed_at, confirmed_by,
     cancelled_at, cancelled_by, cancel_reason, created_at, updated_at, archived_at, archived_reason)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
    [booking.id, booking.shipment_id, booking.carrier_code, booking.status,
     booking.last_response_status, booking.booking_ref, booking.correlation_id,
     booking.is_mock, booking.requested_at, booking.requested_by, booking.responded_at,
     booking.confirmed_at, booking.confirmed_by, booking.cancelled_at, booking.cancelled_by,
     booking.cancel_reason, booking.created_at, booking.updated_at, now, reason || '']);
  await query("DELETE FROM carrier_bookings WHERE id=$1", [booking.id]);
  await logEntityEvent('carrier_booking', booking.id, 'ARCHIVED', null, null, null,
    JSON.stringify({ shipmentId: booking.shipment_id, reason: reason || '' }));
};

// Supersede: ANY not-yet-Confirmed booking (Created, Pending, Rejected, or already Cancelled)
// whose carrier no longer matches the shipment's current one is stale — the arrangement moved
// on. Changing the carrier IS the cancellation trigger now, not a precondition of it — the
// operator doesn't have to have manually cancelled (or had it rejected) first; even a booking
// still Pending (a real request already sent, awaiting the carrier's response) gets auto-
// cancelled the moment the carrier changes. A Confirmed booking is never touched here — that's
// a real commitment, not something to silently supersede. A same-carrier edit (a contract/date
// correction that doesn't actually change who's carrying it) leaves the existing booking and
// its id completely alone — this is what makes the surrogate key persist across an edit.
//
// The old booking is transitioned to Cancelled first (if it wasn't already) — including
// sending the exact same cancellation EDI message the manual Cancel action already sends
// (only when something was actually transmitted: a bare Created booking with no
// correlation_id never had a request sent, so there's no carrier to notify) — then archived
// under its own original BKG- id (reason recorded), and the caller creates a fresh booking
// under the new carrier in its place.
//
// Shared by every place that reads "the current carrier_bookings row for this shipment" and
// then decides whether to keep building on it — not just ensureBookingCreated. Send Booking
// Request (upsertPendingBooking, routes/edi.js) and the manual Confirm route both used to read
// `existing` and unconditionally UPDATE it in place regardless of status, which is exactly what
// let a stale booking's own id/carrier/history quietly get overwritten by a completely
// different carrier's attempt the moment Send or Confirm was clicked again — the actual
// still-reproducible shape of the original SHP-Y9E98X bug, since neither of those call sites
// went through ensureBookingCreated at all.
const supersedeIfCarrierChanged = async (shipment, existing) => {
  if (!existing || existing.status === "Confirmed" || shipment.carrier_code === existing.carrier_code) return existing;
  const now = new Date().toISOString();
  const reason = `Carrier changed to ${shipment.carrier_code || '(none)'}`;
  if (existing.status !== "Cancelled") {
    // Sent through a carrier integration: withdraw it at that carrier too (best effort — the
    // carrier change itself goes ahead; a failure is logged and kept on the booking's reason).
    // The cancellation is recorded on the thread only when it actually reached the old carrier
    // (DCSA bookingStatus CANCELLED) — its own carrier_code, who the request went to, not the
    // shipment's new one. A booking that never went through DCSA is only cancelled here.
    let carrierNote = "", sentBody = null;
    if (existing.status === "Pending" && existing.carrier_booking_request_reference) {
      const integ = await carrierIntegrationFor(existing.carrier_code, "booking");
      if (integ?.adapter.cancelBooking) {
        const r = await integ.adapter.cancelBooking(integ.config, existing.carrier_booking_request_reference, { reason });
        if (r.ok) sentBody = { bookingStatus: "CANCELLED", reason };
        else {
          carrierNote = ` — ${existing.carrier_code} was not told: ${r.error}`;
          console.warn(`Carrier integration ${existing.carrier_code}: cancelling superseded booking ${existing.id} failed:`, r.error);
        }
      }
    }
    if (sentBody) {
      const cancelId = `EDI-${uid()}`;
      await query(`
        INSERT INTO edi_messages (id, shipment_id, carrier_code, direction, message_type, format, raw_payload, status, correlation_id, is_mock, created_at)
        VALUES ($1,$2,$3,'out','booking_cancellation','JSON',$4,'sent',$5,$6,$7)
      `, [cancelId, shipment.id, existing.carrier_code, JSON.stringify(sentBody), existing.correlation_id, !!existing.is_mock, now]);
      const subs = shipmentSubs.get(shipment.id);
      if (subs) {
        const [cancelRow] = await query("SELECT * FROM edi_messages WHERE id=$1", [cancelId]);
        const frame = JSON.stringify({
          type: "new_edi_message",
          message: mapEdiMessage(cancelRow),
        });
        for (const ws of subs) if (ws.readyState === ws.OPEN) ws.send(frame);
      }
    }
    await query(`UPDATE carrier_bookings SET status='Cancelled', cancelled_at=$1, cancelled_by=$2, cancel_reason=$3, updated_at=$4 WHERE id=$5`,
      [now, 'System (Auto)', reason + carrierNote, now, existing.id]);
    [existing] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [existing.id]);
  }
  await archiveBooking(existing, `Superseded — ${reason}`);
  return null;
};

const ensureBookingCreated = async (shipmentId) => {
  const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
  if (!shipment) return;
  if (!(shipment.contract_id || shipment.contract_ref)) return;
  const [hasScheduleRow] = await query(`
    SELECT 1 FROM shipment_schedules WHERE shipment_id=$1
    UNION
    SELECT 1 FROM shipment_legs WHERE shipment_id=$1 AND leg_type='SEA' AND etd IS NOT NULL AND etd != ''
  `, [shipmentId]);
  if (!hasScheduleRow) return;
  let [existing] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [shipmentId]);
  existing = await supersedeIfCarrierChanged(shipment, existing);
  if (existing) return;
  const now = new Date().toISOString();
  const id = `BKG-${uid()}`;
  await query(`INSERT INTO carrier_bookings (id, shipment_id, carrier_code, status, created_at, updated_at)
    VALUES ($1,$2,$3,'Created',$4,$5)`, [id, shipmentId, shipment.carrier_code || '', now, now]);
  await logEntityEvent('carrier_booking', id, 'CREATED', null, null, null,
    JSON.stringify({ shipmentId, actor: 'System (Auto)' }));
  // Live-push the new booking — matters much more now than when this was write-only-at-
  // creation: a booking can be auto-superseded (and its own id swapped) at any time a not-yet-
  // Confirmed booking's carrier changes, including while a Details/Review tab for it is
  // already open. Same broadcast shape Send/Confirm/Cancel already use.
  const subs = shipmentSubs.get(shipmentId);
  if (subs) {
    const [newBooking] = await query("SELECT * FROM carrier_bookings WHERE id=$1", [id]);
    const frame = JSON.stringify({
      type: "booking_status_changed",
      booking: mapCarrierBooking(newBooking),
    });
    for (const ws of subs) if (ws.readyState === ws.OPEN) ws.send(frame);
  }
};

// One-time startup backfill — the auto-creation trigger above only fires from write
// routes going forward; shipments that already satisfied both conditions before this
// feature existed (or via a code path that doesn't call it, like SHP-VSB0Z2's hand-entered
// legs) need a one-time sweep. Safe to re-run on every startup: ensureBookingCreated
// itself no-ops for anything that already has a booking or doesn't qualify.
async function backfillCarrierBookings() {
  const candidates = await query(`
    SELECT id FROM shipments
    WHERE (contract_id IS NOT NULL AND contract_id != '') OR (contract_ref IS NOT NULL AND contract_ref != '')
  `);
  let created = 0;
  for (const { id } of candidates) {
    const [before] = await query("SELECT id FROM carrier_bookings WHERE shipment_id=$1", [id]);
    await ensureBookingCreated(id);
    const [after] = await query("SELECT id FROM carrier_bookings WHERE shipment_id=$1", [id]);
    if (!before && after) created++;
  }
  if (created > 0) console.log(`  ✔ Backfilled ${created} carrier booking(s) for already-qualifying shipments`);
}
schemaReadyPromise = schemaReadyPromise.then(() => backfillCarrierBookings());

// The shipment's vessel is its main sea leg's (syncShipmentFromLegs, 2026-10-21). Open shipments with a
// transshipment saved before that still name the first leg's (the feeder): correct their vessel, IMO
// and voyage once. Idempotent — a shipment already showing its main leg is left alone. Completed and
// Cancelled shipments keep what their documents were issued with.
async function backfillMainVessel() {
  const legs = await query(`SELECT l.shipment_id, l.vessel, l.vessel_imo, l.voyage, l.etd, l.eta, l.leg_order, l.leg_type, l.mot
    FROM shipment_legs l JOIN shipments s ON s.id = l.shipment_id
    WHERE COALESCE(s.status, '') NOT IN ('Completed', 'Cancelled') ORDER BY l.shipment_id, l.leg_order`);
  const bySea = new Map();
  for (const l of legs) {
    if (!(l.leg_type ? l.leg_type === 'SEA' : l.mot === 'SEA')) continue;
    if (!bySea.has(l.shipment_id)) bySea.set(l.shipment_id, []);
    bySea.get(l.shipment_id).push(l);
  }
  let fixed = 0;
  for (const [shipmentId, sea] of bySea) {
    if (sea.length < 2) continue;
    const main = sea[mainLegIndex(sea)];
    if (!main?.vessel) continue;
    const r = await query(`UPDATE shipments SET vessel=$1, vessel_imo=$2, voyage=$3
      WHERE id=$4 AND (COALESCE(vessel,'') <> $1 OR COALESCE(voyage,'') <> $3) RETURNING id`,
      [main.vessel, main.vessel_imo || '', main.voyage || '', shipmentId]);
    fixed += r.length;
  }
  if (fixed > 0) console.log(`  ✔ ${fixed} open shipment(s) with a transshipment now name their main vessel`);
}
schemaReadyPromise = schemaReadyPromise.then(() => backfillMainVessel());

// A SEA leg runs terminal to terminal (2026-11-03; routes/shipments.js seaLegLocType). The leg screen
// used to offer Door / Container Yard / CFS on a SEA leg too, so an open shipment can hold one: set its
// ends to Terminal and its routing term again (routingTermOf — not syncShipmentFromLegs, which can drop
// a contract or supersede a booking). Completed and Cancelled shipments keep what they were closed
// with, like backfillMainVessel. Idempotent — nothing to do once every open SEA leg is Terminal.
async function backfillSeaLegTerminals() {
  const fixed = await query(`UPDATE shipment_legs l SET pol_loc_type='Terminal', pod_loc_type='Terminal'
    FROM shipments s WHERE s.id = l.shipment_id AND (l.leg_type = 'SEA' OR (COALESCE(l.leg_type, '') = '' AND l.mot = 'SEA'))
      AND COALESCE(s.status, '') NOT IN ('Completed', 'Cancelled')
      AND (COALESCE(l.pol_loc_type, '') <> 'Terminal' OR COALESCE(l.pod_loc_type, '') <> 'Terminal')
    RETURNING l.shipment_id`);
  const shipmentIds = [...new Set(fixed.map(r => r.shipment_id))];
  for (const id of shipmentIds) {
    const legs = await query("SELECT * FROM shipment_legs WHERE shipment_id=$1 ORDER BY leg_order ASC", [id]);
    await query("UPDATE shipments SET routing_term=$1 WHERE id=$2", [routingTermOf(legs), id]);
  }
  if (fixed.length) console.log(`  ✔ ${fixed.length} SEA leg(s) on ${shipmentIds.length} open shipment(s) set to Terminal at both ends`);
}
schemaReadyPromise = schemaReadyPromise.then(() => backfillSeaLegTerminals());

// ─── Ops-automation sweep: auto-create Kanban tickets from stuck process signals ──────────────
// Previously the app had zero automatic ticket creation anywhere — a stuck carrier booking, an
// overdue milestone, or an unresolved compliance HIT were only ever visible as a transient
// notification-bell badge (App.jsx's Header) or a page-level badge, nothing that persisted,
// could be assigned, or survived the badge being dismissed. This sweep turns those same three
// conditions into real, trackable Kanban tickets — same "detect a condition, act once, never
// re-fire" idiom as autoCompleteMilestone/ensureBookingCreated above, just running on a timer
// instead of off a write-path call, since "stuck"/"overdue" are inherently time-based conditions
// with no single write event that would ever trigger them.
//
// Mirrors App.jsx's own STALE_BOOKING_HOURS=48 (frontend/backend don't share a module, same
// split as CONTRACT_TYPES elsewhere in this app) — a Pending booking with no
// carrier response past this age is exactly what the notification bell already flags.
const STALE_BOOKING_HOURS = 48;

// Batch-resolves rows' assigneeId -> assigneeName/assigneeInitial for whatever the Kanban Service
// returns in remote mode (it owns no `users` table of its own) — same batch-IN pattern
// routes/shipments.js's own resolveSeaPorts() already established for sea-port names. Mutates and
// returns the same array; a cheap no-op when nothing has an assignee.
async function resolveAssigneeNames(rows) {
  const ids = [...new Set(rows.map(r => r.assigneeId).filter(Boolean))];
  if (!ids.length) return rows;
  const names = {};
  (await query(`SELECT id, name FROM users WHERE id IN (${ids.map((_, i) => `$${i + 1}`).join(',')})`, ids))
    .forEach(u => { names[u.id] = u.name; });
  for (const r of rows) {
    const name = r.assigneeId ? names[r.assigneeId] : null;
    r.assigneeName = name || null;
    r.assigneeInitial = name ? name.trim()[0].toUpperCase() : null;
  }
  return rows;
}

// Dedupes on (sourceType, sourceId) via the tickets.source_type/source_id columns — once a
// ticket exists for a given source it's never recreated, even if a human later closes it and the
// underlying condition still holds (closing it is treated as "handled", same as this codebase's
// other one-shot auto-triggers never re-firing once their target is in a settled state). Returns
// the new ticket id, or null if one already existed.
//
// Remote branch (kanban_source='remote') calls the Kanban Service's own atomic
// POST /internal/tickets/ensure — an INSERT OR IGNORE against a real UNIQUE(source_type,
// source_id) constraint that table only has in that service's schema. The local path below keeps
// its original check-then-insert (a narrow, low-probability race under concurrent sweeps,
// unchanged) rather than retrofitting the same constraint onto the monolith's own long-lived
// tickets table — the remote path closes the race outright instead of porting it.
const ensureOpsTicket = async (sourceType, sourceId, { shipmentId, title, description, priority = 'Medium', assigneeId = null }) => {
  if (((await getSettings()).kanban_source || 'local') === 'remote') {
    try {
      const r = await callKanbanService('POST', '/internal/tickets/ensure',
        { sourceType, sourceId, shipmentId: shipmentId || null, title, description, priority, assigneeId: assigneeId || null });
      return r.created ? r.id : null;
    } catch (e) {
      console.error('ensureOpsTicket (remote) failed:', e.message);
      return null;
    }
  }
  const [existing] = await query("SELECT id FROM tickets WHERE source_type=$1 AND source_id=$2", [sourceType, sourceId]);
  if (existing) return null;
  const id = `TKT-${uid()}`;
  const now = new Date().toISOString();
  const [maxRow] = await query("SELECT MAX(position) AS m FROM tickets WHERE status='Ready'");
  const pos = (maxRow?.m ?? -1) + 1;
  // assigneeId (added for the Office-Side Permissions Epic's vessel_arrived_import_handoff
  // trigger below) — every earlier ops-automation ticket left this null/unassigned; optional and
  // additive, so those three callers are unaffected.
  await query(`INSERT INTO tickets
    (id, title, description, priority, status, position, created_at, shipment_id, type, source_type, source_id, assignee_id)
    VALUES ($1,$2,$3,$4,'Ready',$5,$6,$7,'Task',$8,$9,$10)`,
    [id, title, description, priority, pos, now, shipmentId || null, sourceType, sourceId, assigneeId || null]);
  return id;
};

// The other half of ensureOpsTicket (TKT-C7EBU3 gap G21): a ticket whose condition no longer holds
// moves to Done with a closing line, so the board only shows what still needs a person. Only a ticket
// still on Ready or In Progress: one someone has already moved stays where they put it.
// `rows` = [{ sourceId, shipmentId, note }]. Returns how many it closed.
const OPEN_OPS_TICKET_STATUSES = ['Ready', 'In Progress'];
const resolveOpsTickets = async (sourceType, rows) => {
  if (!rows.length) return 0;
  const notes = new Map(rows.map(r => [r.sourceId, r.note]));
  const closing = (t, note) => `${t.description || ''}\n\nClosed automatically: ${note}`.trim();
  let closed = 0;
  if (((await getSettings()).kanban_source || 'local') === 'remote') {
    try {
      const shipmentIds = [...new Set(rows.map(r => r.shipmentId).filter(Boolean))];
      const tickets = shipmentIds.length === 1
        ? await callKanbanService('GET', `/internal/tickets?shipmentId=${encodeURIComponent(shipmentIds[0])}`)
        : await callKanbanService('GET', '/internal/tickets');
      for (const t of (Array.isArray(tickets) ? tickets : tickets?.results || [])) {
        if (t.sourceType !== sourceType || !notes.has(t.sourceId) || !OPEN_OPS_TICKET_STATUSES.includes(t.status)) continue;
        await callKanbanService('PUT', `/internal/tickets/${t.id}`, { status: 'Done', description: closing(t, notes.get(t.sourceId)) });
        closed++;
      }
    } catch (e) { console.error('resolveOpsTickets (remote) failed:', e.message); }
    return closed;
  }
  const ids = [...notes.keys()];
  const open = await query(`SELECT id, source_id, description FROM tickets WHERE source_type=$1
    AND source_id IN (${ids.map((_, i) => `$${i + 2}`).join(',')}) AND status IN ('Ready','In Progress')`, [sourceType, ...ids]);
  for (const t of open) {
    await query("UPDATE tickets SET status='Done', description=$1 WHERE id=$2", [closing(t, notes.get(t.source_id)), t.id]);
    closed++;
  }
  return closed;
};
// An overdue-milestone ticket closes once its milestone is completed (manually or automatically).
const onMilestoneCompleted = async milestone =>
  resolveOpsTickets('milestone_overdue', [{ sourceId: milestone.id, shipmentId: milestone.shipment_id,
    note: `"${milestone.label}" was completed on ${String(milestone.completed_at || new Date().toISOString()).slice(0, 10)}.` }])
    .catch(e => console.error('onMilestoneCompleted failed:', e.message));

const runOpsAutomationSweep = async () => {
  const now = Date.now();
  const staleBookings = await query(`
    SELECT id, shipment_id, carrier_code, requested_at FROM carrier_bookings
    WHERE status='Pending' AND requested_at IS NOT NULL AND requested_at != ''
      AND NOT EXISTS (SELECT 1 FROM shipments s WHERE s.id = carrier_bookings.shipment_id AND COALESCE(s.imported_from,'') <> '')
  `);
  for (const b of staleBookings) {
    const ageHours = (now - new Date(b.requested_at).getTime()) / 36e5;
    if (ageHours < STALE_BOOKING_HOURS) continue;
    await ensureOpsTicket('carrier_booking_stale', b.id, {
      shipmentId: b.shipment_id, priority: 'High',
      title: `Carrier booking stuck — no response in ${Math.floor(ageHours)}h (${b.shipment_id})`,
      description: `Carrier booking ${b.id} on ${b.shipment_id} (${b.carrier_code || 'unknown carrier'}) has had no carrier response for over ${STALE_BOOKING_HOURS}h. Auto-created by the ops automation sweep.`,
    });
  }

  const today = new Date().toISOString().slice(0, 10);
  const overdueMilestones = await query(`
    SELECT m.id, m.shipment_id, m.label, m.estimated_date FROM shipment_milestones m
    JOIN shipments s ON s.id = m.shipment_id
    WHERE (m.completed_at IS NULL OR m.completed_at='') AND m.estimated_date != '' AND m.estimated_date < $1
      AND s.status NOT IN ('Completed', 'Cancelled') AND COALESCE(s.imported_from,'') = ''
  `, [today]);
  // …and the other way (gap G21): close the ones whose milestone is done since, or whose shipment is
  // closed. Catches a completion made while the server was down, or before this existed.
  const settledMilestones = await query(`
    SELECT m.id, m.shipment_id, m.label, m.completed_at, s.status AS shipment_status FROM shipment_milestones m
    JOIN shipments s ON s.id = m.shipment_id
    WHERE (m.completed_at IS NOT NULL AND m.completed_at<>'') OR s.status IN ('Completed', 'Cancelled')
  `);
  if (settledMilestones.length) {
    const open = ((await getSettings()).kanban_source || 'local') === 'remote' ? null
      : new Set((await query("SELECT source_id FROM tickets WHERE source_type='milestone_overdue' AND status IN ('Ready','In Progress')")).map(r => r.source_id));
    await resolveOpsTickets('milestone_overdue', settledMilestones.filter(m => !open || open.has(m.id)).map(m => ({
      sourceId: m.id, shipmentId: m.shipment_id,
      note: m.completed_at ? `"${m.label}" was completed on ${String(m.completed_at).slice(0, 10)}.` : `the shipment is ${m.shipment_status}.` })));
  }
  for (const m of overdueMilestones) {
    await ensureOpsTicket('milestone_overdue', m.id, {
      shipmentId: m.shipment_id, priority: 'Medium',
      title: `Overdue milestone: ${m.label} (${m.shipment_id})`,
      description: `Milestone "${m.label}" on ${m.shipment_id} was estimated for ${m.estimated_date} and is still incomplete. Auto-created by the ops automation sweep.`,
    });
  }

  const complianceHits = await query(`
    SELECT sc.id, sc.shipment_id FROM shipment_screenings sc
    JOIN shipments s ON s.id = sc.shipment_id
    WHERE sc.result='HIT' AND sc.overridden_at IS NULL AND s.status NOT IN ('Completed', 'Cancelled') AND COALESCE(s.imported_from,'') = ''
  `);
  for (const sc of complianceHits) {
    // Dedupe on shipment_id, not sc.id — shipment_screenings has UNIQUE(shipment_id), so a
    // re-screen (party change, customer rename, sanctions sync, this very sweep's own
    // rescreenActiveShipments call) does an INSERT OR REPLACE that regenerates sc.id even
    // though it's the same still-unresolved HIT. Deduping on the regenerating id let every
    // re-screen of an already-ticketed shipment create a fresh duplicate Critical ticket —
    // confirmed live (SHP-0YZJJ8 and SHP-W6K9NO each had two). carrier_booking_stale (above)
    // doesn't have this bug since carrier_bookings.id is genuinely stable.
    await ensureOpsTicket('compliance_hit', sc.shipment_id, {
      shipmentId: sc.shipment_id, priority: 'Critical',
      title: `Compliance HIT requires review — ${sc.shipment_id}`,
      description: `Sanctions screening on ${sc.shipment_id} returned a HIT with no override on record. Auto-created by the ops automation sweep.`,
    });
  }

  // Office-Side Permissions Epic (TKT-Z0LB0W), Phase 4 (TKT-S0VLK4) — the one confirmed trigger
  // from the design review: vessel_arrived is the seam between the export-owned first 5
  // milestones and the import-owned last 4 (server.js's own seedDefaultMilestoneTemplate), so
  // its completion is the real-world moment responsibility hands off to the shipment's own
  // Import Office. Not time-windowed (same as overdueMilestones/complianceHits above) — every
  // sweep re-scans every currently-completed vessel_arrived milestone; ensureOpsTicket's own
  // dedup on (sourceType, sourceId=m.id, stable/non-regenerating) is what stops it from ever
  // firing twice for the same milestone. "Notify + a real Kanban ticket," confirmed direction —
  // not a new notification channel, not silent. Assigned to the IMO office's own manager_user_id
  // when set, the same "office -> manager -> user" resolution routes/offices.js's own invoice-
  // collections escalation already uses (server.js) — left unassigned, not skipped, when the
  // office has none (a real handoff still happened; nobody named to route it to yet).
  const vesselArrivedHandoffs = await query(`
    SELECT m.id, m.shipment_id, s.imo_office_id, o.name AS imo_name, o.manager_user_id AS imo_manager_id
    FROM shipment_milestones m
    JOIN shipments s ON s.id = m.shipment_id
    LEFT JOIN offices o ON o.id = s.imo_office_id
    WHERE m.milestone_key='vessel_arrived' AND m.completed_at != '' AND s.status NOT IN ('Completed', 'Cancelled') AND COALESCE(s.imported_from,'') = ''
  `);
  for (const h of vesselArrivedHandoffs) {
    const officeLabel = h.imo_name || 'the Import Office';
    await ensureOpsTicket('vessel_arrived_import_handoff', h.id, {
      shipmentId: h.shipment_id, priority: 'Medium', assigneeId: h.imo_manager_id || null,
      title: `Vessel arrived — import handoff (${h.shipment_id})`,
      description: `Vessel Arrived completed on ${h.shipment_id} — hands off to ${officeLabel} for customs clearance, cargo release, and delivery. Auto-created by the ops automation sweep.`,
    });
  }
};
schemaReadyPromise.then(() => runOpsAutomationSweep()).catch(e => console.error('runOpsAutomationSweep failed:', e.message));
setInterval(() => runOpsAutomationSweep().catch(e => console.error('runOpsAutomationSweep failed:', e.message)),
  60 * 60 * 1000); // hourly, same cadence as expireStaleContracts

// ─── Allocation conflict helpers ──────────────────────────────────────────────

// ─── Commodity codes (Master Data → Commodities) ────────────────────────────────
// Contracts, opportunities, quotes and shipments all name a commodity by its registry code, so
// matching them is an exact comparison (decided 2026-09-30 — contracts used to hold free text,
// and shipments had picked up HS headings such as "8471"). FAK is the registry's own code 9999
// and covers every commodity. mdm_source-aware, like every other master-data read.
const FAK_COMMODITY = "9999";
const parseCommodityList = s => [...new Set(String(s || "").split(/[\s,]+/).map(x => x.trim()).filter(Boolean))];
async function commodityCodeSet() {
  if (((await getSettings()).mdm_source || "local") === "remote") {
    const data = await callMdmService("GET", "/internal/commodities?limit=300");
    return new Set((Array.isArray(data) ? data : data.results || []).map(c => c.code));
  }
  return new Set((await query("SELECT code FROM commodities")).map(r => r.code));
}
async function unknownCommodityCodes(codes) {
  const list = (codes || []).filter(Boolean);
  if (!list.length) return [];
  const known = await commodityCodeSet();
  return list.filter(c => !known.has(c));
}
// A shipment/quote/opportunity commodity code is checked only when it is set and differs from the
// stored one, so a record still carrying an unmapped legacy value can be edited without first
// fixing that field. Returns an error message or null.
async function commodityCodeError(code, storedCode = "") {
  const c = String(code || "").trim();
  if (!c || c === String(storedCode || "").trim()) return null;
  const bad = await unknownCommodityCodes([c]);
  return bad.length ? unknownCommodityError(bad) : null;
}
const unknownCommodityError = bad =>
  `Unknown commodity code${bad.length === 1 ? "" : "s"} ${bad.join(", ")} — pick from Master Data → Commodities (FAK is 9999)`;

// One-off (idempotent) move of stored commodity values onto registry codes, with the mapping the
// user approved on 2026-09-30. Values already on the registry are left alone; anything unmapped
// is left too and only counted, never guessed.
const COMMODITY_REMAP = { "FAK": "9999", "ELECRONICS": "001404", "ELECTRONICS": "001404", "8471": "001404", "8517": "001404", "9403": "002001", "M001": "" };
async function migrateCommodityCodes() {
  let known;
  try { known = await commodityCodeSet(); } catch (e) { console.warn("  ⚠ Commodity code migration skipped (commodity list unavailable):", e.message); return; }
  if (!known.size) return;
  const remap = v => (known.has(v) ? v : (Object.prototype.hasOwnProperty.call(COMMODITY_REMAP, v.toUpperCase()) ? COMMODITY_REMAP[v.toUpperCase()] : null));
  let contracts = 0, rows = 0, leftAlone = 0;
  for (const c of await query("SELECT id, commodity_types FROM contracts")) {
    const parts = parseCommodityList(c.commodity_types);
    const mapped = parts.length ? parts.map(remap) : [FAK_COMMODITY];
    if (mapped.some(v => v === null)) { leftAlone++; continue; }
    const next = [...new Set(mapped.filter(Boolean))].join(",") || FAK_COMMODITY;
    if (next !== (c.commodity_types || "")) { await query("UPDATE contracts SET commodity_types=$1 WHERE id=$2", [next, c.id]); contracts++; }
  }
  for (const table of ["shipments", "quotes", "opportunities"]) {
    for (const r of await query(`SELECT id, commodity_code FROM ${table} WHERE COALESCE(commodity_code,'') <> ''`)) {
      const next = remap(r.commodity_code);
      if (next === null) { leftAlone++; continue; }
      if (next !== r.commodity_code) { await query(`UPDATE ${table} SET commodity_code=$1 WHERE id=$2`, [next, r.id]); rows++; }
    }
  }
  if (contracts || rows || leftAlone)
    console.log(`  ✔ Commodity codes: ${contracts} contract(s) and ${rows} shipment/quote/opportunity row(s) moved to registry codes, ${leftAlone} unmapped value(s) left as they were`);
}
schemaReadyPromise.then(() => migrateCommodityCodes()).catch(e => console.error("migrateCommodityCodes failed:", e));

// ─── Shared route/haulage matching (contracts + allocations) ──────────────────
// One codepath for "does this leg actually cover the requested route + haulage",
// shared by /api/contracts/match and /api/allocations/match so a Central contract
// and its own space-config allocations are judged by the identical rule — not two
// endpoints quietly disagreeing. Deliberately separate from GET /api/contracts
// (the #schedules search page), which has its own independent-EXISTS-clause
// logic and is left untouched.
// mdm_source branch added 2026-09-03 (audit-found bypass — this used to always read the local
// linked_ports table regardless of the toggle, unlike resolveCarrierAgentCandidates() above,
// which already correctly branches for the exact same table). The MDM Service already exposes
// exactly this per-code lookup (built for its own UI), so no service-side change was needed here.
const linkedPortCodes = async code => {
  if (((await getSettings()).mdm_source || "local") === "remote") {
    try { return (await callMdmService("GET", `/internal/port-locations/${encodeURIComponent(code)}/links`)).map(r => r.unlocode); }
    catch { return []; }
  }
  return (await query(`
    SELECT CASE WHEN primary_unlocode=$1 THEN linked_unlocode ELSE primary_unlocode END AS code
    FROM linked_ports WHERE primary_unlocode=$1 OR linked_unlocode=$1
  `, [code])).map(r => r.code);
};

// The carrier's offices at a shipment's ports (booking, import office, billing per side) are lib/carrier-offices.js
// (ctx.carrierOffices, §8.53): they replaced the Line Agents (resolveCarrierAgentCandidates, checkLineAgentCapabilityGaps)
// on 2026-11-16.

// Finds every distinct run of legs covering pol->pod as one connected journey, one match per
// contract_routings group. Legs are grouped by routing_id FIRST — '' (the column default) is one
// implicit group, which is every leg on every contract that predates the multi-routing feature —
// so genuinely alternative routings for the same lane are never confused with each other, and a
// legacy contract's legs are never split across groups they were never assigned to.
//
// Within one group, contracts in this app store legs in two different shapes: sequential TSP hops
// of ONE journey (leg[i].pod === leg[i+1].pol, e.g. NLRTM->BEANR->USNYC) and independent ALTERNATE
// LANES bundled under the same group (unrelated pol/pod pairs, e.g. an Asia-Europe lane and a
// separate Europe-US lane sharing the implicit '' routing on a contract created before named
// routings existed) — a fixed "whole array is one chain" assumption breaks the second shape. So:
// try every possible starting leg whose pol matches the query, walk forward only while consecutive
// legs actually connect, and stop as soon as that walked run's pod reaches the query pod — that's
// the natural boundary of one lane. Unlike the old single-match version, scanning continues past a
// successful match to find every other independent run in the SAME group too (this only changes
// behavior for the rare legacy contract bundling two unrelated lanes that both happen to satisfy
// the same pol/pod query — previously only the leg-order-earliest one was ever visible). Haulage
// only attaches at the outer edges of a matched run: the first leg's POL haulage (pre-carriage into
// the run's own first port) and the last leg's POD haulage (on-carriage out of its own last port)
// — never the legs in between. A single-leg run is the simple case.
//
// Typed legs (the user's pick 2026-11-07, lib/routingLines.js): the run is walked over SEA legs only (POL/POD
// are the sea ports), and carrier haulage is judged on the line's typed legs next to it: its Pick-up leg (the
// leg right before the run's first SEA leg, ending where it loads) and its Delivery leg (right after the last,
// starting where it discharges). A shipment that asks for the carrier's pick-up (its Carrier's Haulage Pick-up
// leg, wherever it sits in its route: deriveHaulageNeeds) needs that Pick-up leg, and each end is judged on the
// place, the kind of place and the mode (agreed 2026-11-05 for place and kind, 2026-11-07 for the mode): the
// leg's places must include the shipment's (blank = anywhere), its location type must be the shipment's (the
// shipment's location types; "CY" and GPS read as Container Yard and Door), and when the leg names a mode
// (movement_by: Barge, Rail, Truck, Vessel) the shipment's leg must use it. A blank on the shipment's side means
// don't judge that part. allowLinked lets a Lane Steering line that allows linked ports widen every SEA leg's
// POL/POD to its linked ports, as the leg's own flag does. Kept identical to services/contract-management.
const HAULAGE_LEG_TYPES = new Set(['Pick-up', 'Delivery']);
const canonLocType = t => (t === 'CY' ? 'Container Yard' : t === 'GPS Coordinates' ? 'Door' : t || 'Terminal');
const findMatchingContractLegs = async (legs, { pol, pod, needsPolHaulage, needsPodHaulage, pkuLocation = '', delLocation = '',
                                                pkuLocType = '', delLocType = '', pkuMode = '', delMode = '', allowLinked = false }) => {
  if (legs.length === 0) return [];
  const polU = pol.toUpperCase(), podU = pod.toUpperCase();
  const isSea = leg => !HAULAGE_LEG_TYPES.has(leg.leg_type);
  const upper = s => String(s || '').trim().toUpperCase();

  // linkedPortCodes is async (a real query) — pre-resolve every distinct linked-allowed leg
  // port up front so the actual matching walk below can stay synchronous.
  const linkedCache = new Map();
  const distinctPorts = new Set();
  const polLinked = leg => allowLinked || !!leg.pol_linked_allowed;
  const podLinked = leg => allowLinked || !!leg.pod_linked_allowed;
  for (const leg of legs.filter(isSea)) {
    if (polLinked(leg)) distinctPorts.add(leg.pol);
    if (podLinked(leg)) distinctPorts.add(leg.pod);
  }
  await Promise.all([...distinctPorts].map(async p => linkedCache.set(p, await linkedPortCodes(p))));

  const polMatches = leg => (polLinked(leg) ? [leg.pol, ...(linkedCache.get(leg.pol) || [])] : [leg.pol]).includes(polU);
  const podMatches = leg => (podLinked(leg) ? [leg.pod, ...(linkedCache.get(leg.pod) || [])] : [leg.pod]).includes(podU);

  // One carrier-haulage end: the typed leg, its outer side ('pol' for a Pick-up, 'pod' for a Delivery), and the ask.
  const endFits = (leg, side, location, type, mode) => {
    if (!leg) return false;
    if (type && canonLocType(leg[`${side}_loc_type`]) !== canonLocType(type)) return false;
    const places = String(leg[`${side}_haulage_locations`] || '').split(/[\s,]+/).map(upper).filter(Boolean);
    if (places.length && location && !places.includes(upper(location))) return false;
    if (mode && leg.movement_by && upper(leg.movement_by) !== upper(mode)) return false;
    return true;
  };

  const groups = new Map();
  for (const leg of legs) {
    const key = leg.routing_id || '';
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
          const pickupLeg = before && before.leg_type === 'Pick-up' && upper(before.pod) === upper(ordered[i].pol) ? before : null;
          const deliveryLeg = after && after.leg_type === 'Delivery' && upper(after.pol) === upper(ordered[j].pod) ? after : null;
          if ((!needsPolHaulage || endFits(pickupLeg, 'pol', pkuLocation, pkuLocType, pkuMode))
            && (!needsPodHaulage || endFits(deliveryLeg, 'pod', delLocation, delLocType, delMode))) {
            matches.push({ routingId, legs: ordered.slice(i, j + 1), firstLeg: ordered[i], lastLeg: ordered[j], pickupLeg, deliveryLeg,
              matchKind: (ordered[i].pol === polU && ordered[j].pod === podU) ? "exact" : "linked" });
          }
          break; // reached the query pod (haulage ok or not) — this lane is done, try the next start
        }
        const next = ordered[j + 1];
        if (!next || !isSea(next) || ordered[j].pod !== next.pol) break; // the sea legs don't continue — dead end
        j++;
      }
    }
  }
  return matches;
};

// ─── Role helpers (hoisted from inline routes so ctx can include them) ────────

const VALID_ROLES  = ["admin", "operator", "occ_bk", "occ_ay", "ccl_co", "trade_ay", "trade_manager", "sales", "viewer"];
// sales ranks alongside occ_bk/trade_manager — a non-hierarchical specialty role (pipeline
// ownership, no booking authority), not a rung above/below either of them. So do the booking-
// escalation roles (Epic TKT-ASIYFL, 2026-10-20): OCC/AY (export-office side, the default
// escalation group), CCL/CO (import-office side) and Trade/AY (by trade lane). They read the
// shipments their offices/lanes cover and act on escalations; they never edit a shipment or send
// a booking (every write route names its roles, and these aren't among them).
const ROLE_RANK_SV = { viewer: 0, occ_bk: 1, occ_ay: 1, ccl_co: 1, trade_ay: 1, trade_manager: 1, sales: 1, operator: 2, admin: 3 };
const primaryRoleSV  = (roles) => [...roles].sort((a, b) => ROLE_RANK_SV[b] - ROLE_RANK_SV[a])[0] || 'viewer';
const parseUserRoles = (u) => JSON.parse(u.roles || JSON.stringify([u.role || 'viewer']));

// ─── WebSocket broadcast helpers (hoisted; shipmentSubs pre-declared above) ───

const broadcastMessage = (shipmentId, payload) => {
  const subs = shipmentSubs.get(shipmentId);
  if (!subs) return;
  const frame = JSON.stringify({ type: "new_message", message: payload });
  for (const ws of subs) {
    if (ws.readyState === ws.OPEN) ws.send(frame);
  }
};

const broadcastEditLockChange = (shipmentId, payload) => {
  const subs = shipmentSubs.get(shipmentId);
  if (!subs) return;
  const frame = JSON.stringify({ type: "edit_lock_changed", shipmentId, ...payload });
  for (const ws of subs) {
    if (ws.readyState === ws.OPEN) ws.send(frame);
  }
};

// Per-container TEU, admin-configurable (Master Data → Equipment) via container_type_definitions
// keyed on (size, type) — falls back to the standard 20ft=1/40ft=2 rule for any type an admin
// hasn't configured an override for (2026-09 Space Configuration spec, gap #8: this column
// existed and was editable but nothing ever read it before this).
// containersAlias defaults to the real table name "containers", never "" — the correlated
// subquery's own FROM (container_type_definitions ctd) has its own size/type columns, so an
// unqualified `size`/`type` on the right-hand side of `ctd.size=size` resolves to the subquery's
// OWN ctd.size (innermost scope wins), not the outer container's row — always qualifying with
// the real table name/alias is what actually correlates it correctly. (Found live: an unaliased
// call silently always matched some arbitrary active definition row instead of the real
// container, verified before this fix via the badge never firing on an intentionally-overcommitted
// scratch shipment.)
const TEU_EXPR = (containersAlias = "containers") => {
  const c = `${containersAlias}.`;
  return `COALESCE(
    (SELECT ctd.teu FROM container_type_definitions ctd WHERE ctd.size=${c}size AND ctd.type=${c}type AND ctd.is_active=TRUE LIMIT 1),
    CASE WHEN ${c}size='20' THEN 1 WHEN ${c}size IN ('40','45') THEN 2 ELSE 0 END
  )`;
};

// Space holds expire (TKT-K1RODK): when a shipment took its space, its hold ending, and taking it again
// (lib/space-holds.js). Built here, before the badge that reads it; ctx.spaceHolds is the same object.
const spaceHolds = spaceHoldRules.createSpaceHolds({
  query, logEvent: (...a) => logEvent(...a), teuExpr: alias => TEU_EXPR(alias),
  recomputeForAllocation: id => recomputeSpaceBadgesForAllocation(id),
});

const recomputeSpaceBadge = async shipmentId => {
  try {
    // Every link, change or clear of a shipment's space comes through here: record when it took the space.
    await spaceHolds.sync(shipmentId).catch(e => console.warn("Space hold sync failed:", e.message));
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
    if (!shipment) return;
    let badge = '';
    // 2026-09-11 audit (post space-config gap-fix pass): a Cancelled shipment has no live demand
    // left — same principle loadTeuBuckets() already applies to a Cancelled booking — so it never
    // gets a badge of its own, regardless of what its (still-present) containers add up to.
    if (shipment.allocation_id && shipment.status !== "Cancelled") {
      const [alloc] = await query("SELECT * FROM allocations WHERE id=$1", [shipment.allocation_id]);
      if (alloc) {
        // A Confirmed booking the carrier confirmed only in part counts what it confirmed (L4, confirmed_teu).
        const [{ shipment_teu }] = await query(
          `SELECT CASE WHEN cb.status = 'Confirmed' AND cb.confirmed_teu IS NOT NULL THEN LEAST(COALESCE(SUM(${TEU_EXPR("c")}),0), cb.confirmed_teu)
                  ELSE COALESCE(SUM(${TEU_EXPR("c")}),0) END AS shipment_teu
           FROM containers c LEFT JOIN carrier_bookings cb ON cb.shipment_id = c.shipment_id WHERE c.shipment_id=$1 GROUP BY cb.status, cb.confirmed_teu`, [shipmentId]
        ).then(r => (r.length ? r : [{ shipment_teu: 0 }]));
        // other_teu previously summed EVERY sibling shipment's containers regardless of its own
        // booking status — disagreeing with loadTeuBuckets() (routes/allocations.js), the
        // documented "authoritative, allocationId-scoped definition ... used everywhere it's
        // shown," which only lets a Confirmed booking actually deduct from capacity. A sibling
        // still Pending/Rejected/never-booked (or Cancelled) was incorrectly counted as consuming
        // real space, capable of flagging this shipment 'exceeded' against capacity nothing had
        // actually confirmed yet. Fixed to the same Confirmed-only rule.
        //
        // 2026-10-09 (TKT-4JU8C8, the user's decision): pending bookings count against space here
        // too, as in the contract picker and the dashboard (allocated − confirmed − pending). A
        // shipment that isn't confirmed yet is measured against everything else in the pool,
        // confirmed or pending — the picker's rule when it was booked. One the carrier has
        // confirmed is measured against the other confirmed bookings only, so a pending booking
        // added later flags itself, not the shipment that already holds confirmed space.
        const [ownBooking] = await query("SELECT status, last_response_status FROM carrier_bookings WHERE shipment_id=$1", [shipmentId]);
        // A released hold (TKT-K1RODK) holds no space, so it can't exceed any: no badge until its request reaches the carrier.
        const ownReleased = spaceHoldRules.releasedHold(shipment.space_hold_outcome, ownBooking?.status, ownBooking?.last_response_status);
        const othersStatus = ownBooking?.status === "Confirmed"
          ? "cb.status = 'Confirmed'"
          : "COALESCE(cb.status, '') NOT IN ('Rejected', 'Cancelled')"; // confirmed + pending (incl. not booked yet)
        // Weekly space (Epic TKT-KFGL81) holds its TEU per ISO week: only the other shipments in this
        // one's week (its ETD's, else its cargo-ready date's) share it.
        const others = await query(
          `SELECT s.etd, s.cargo_ready_date,
                  CASE WHEN cb.status = 'Confirmed' AND cb.confirmed_teu IS NOT NULL THEN LEAST(COALESCE(SUM(${TEU_EXPR("c")}),0), cb.confirmed_teu)
                       ELSE COALESCE(SUM(${TEU_EXPR("c")}),0) END AS teu FROM containers c
           JOIN shipments s ON s.id=c.shipment_id
           LEFT JOIN carrier_bookings cb ON cb.shipment_id=s.id
           WHERE s.allocation_id=$1 AND s.id!=$2 AND ${othersStatus} AND s.status <> 'Cancelled' AND ${spaceHoldRules.countsSql("s", "cb")}
           GROUP BY s.id, s.etd, s.cargo_ready_date, cb.status, cb.confirmed_teu`,
          [shipment.allocation_id, shipmentId]
        );
        const week = alloc.space_basis === "week" ? isoWeek.mondayOf(isoWeek.spaceDateOf(shipment.etd, shipment.cargo_ready_date)) : null;
        const other_teu = others
          .filter(o => week === null || isoWeek.mondayOf(isoWeek.spaceDateOf(o.etd, o.cargo_ready_date)) === week)
          .reduce((sum, o) => sum + Number(o.teu), 0);
        // The space: the Confirmed TEU, or by ISO week the planner's TEU for this shipment's week (TKT-PH7H6Y; a week outside
        // the plan has none). Same reading as lib/space-plan.js spaceOf, from the stored weeks.
        const space = week === null ? Number(alloc.allocated_teu) || 0
          : Number((await query("SELECT teu FROM allocation_weeks WHERE allocation_id=$1 AND week=$2", [alloc.id, week]))[0]?.teu) || 0;
        // Phase 2 (§8.72): past the space but inside the configuration's overbooking room (Period; by ISO week it is planned into
        // the weeks) is 'overbooking'; past that too, 'exceeded'. The old 'warning' (an overage reason on file) went with the
        // overage reasons: a booking past the space is only warned now, never asked why.
        // Unclamped: when the others already use more than the space, the overbooking room left shrinks by that much too.
        const room = week === null ? spacePlan.overbookRoomOf({ spaceBasis: "period", allocatedTEU: alloc.allocated_teu, overbookMode: alloc.overbook_mode, overbookValue: alloc.overbook_value }) : 0;
        const left = space - Number(other_teu);
        if (ownReleased) badge = '';
        else if (Number(shipment_teu) > left + room) badge = 'exceeded';
        else if (Number(shipment_teu) > Math.max(0, left)) badge = 'overbooking';
      }
    }
    if (badge !== (shipment.space_badge || '')) {
      await query("UPDATE shipments SET space_badge=$1 WHERE id=$2", [badge, shipmentId]);
      const subs = shipmentSubs.get(shipmentId);
      if (subs) {
        const frame = JSON.stringify({ type: "space_badge_update", badge });
        for (const ws of subs) if (ws.readyState === ws.OPEN) ws.send(frame);
      }
    }
  } catch { /* non-fatal */ }
};

// Recomputes every shipment sharing one allocation — a single container/allocation-link change
// on shipment A can push shipment B's own "am I over" verdict either way, but recomputeSpaceBadge
// only ever updates the one shipment it's called for. Used wherever a whole allocation's pool of
// linked shipments needs to be refreshed at once: a shipment being deleted/unlinked/retyped away
// (its former allocation-mates just gained capacity back), or a booking being cancelled (2026-09
// Space Configuration spec, gap #9 — recomputeSpaceBadge's own trigger coverage was incomplete).
// ─── Space configuration loop check (decided 2026-09-30) ──────────────────────────
// A shipment's loop is its latest saved sailing's vessel service — the same rule as
// src/utils/scheduleLoop.js deriveLoopCode (one leg: its service; several: the shared one, or the
// longest leg's when they differ). When a shipment on a loop-specific space configuration ends up
// sailing on a different loop (the sailing was swapped), the SPACE link is dropped — not the
// contract, whose rates can still cover the route — and the change is logged. Called after every
// sailing save/change/removal.
async function shipmentLoopCode(shipmentId) {
  const [sch] = await query("SELECT id, service FROM shipment_schedules WHERE shipment_id=$1 ORDER BY saved_at DESC LIMIT 1", [shipmentId]);
  if (!sch) return "";
  const legs = await query("SELECT service, etd, eta FROM schedule_legs WHERE schedule_id=$1 ORDER BY leg_order", [sch.id]);
  if (legs.length < 2) return String(sch.service || "").trim().toUpperCase();
  const named = legs.filter(l => l.service);
  if (!named.length) return "";
  const days = l => { const d = (new Date(l.eta) - new Date(l.etd)) / 86400000; return Number.isFinite(d) ? d : 0; };
  const pick = new Set(named.map(l => l.service)).size === 1 ? named[0] : named.reduce((a, b) => days(b) > days(a) ? b : a);
  return String(pick.service || "").trim().toUpperCase();
}
async function revalidateSpaceLoop(shipmentId, actorId = null) {
  const [s] = await query("SELECT id, allocation_id FROM shipments WHERE id=$1", [shipmentId]);
  if (!s?.allocation_id) return null;
  const [a] = await query("SELECT id, loop_code FROM allocations WHERE id=$1", [s.allocation_id]);
  if (!a?.loop_code) return null;
  const loop = await shipmentLoopCode(shipmentId);
  if (!loop || loop === a.loop_code) return null;
  await query("UPDATE shipments SET allocation_id=NULL, space_selection='', space_overage_reason='' WHERE id=$1", [shipmentId]);
  await logEvent(shipmentId, "SPACE_UNLINKED", "allocation_id", a.id, null,
    JSON.stringify({ reason: `Sailing is on loop ${loop}; space configuration ${a.id} is for loop ${a.loop_code}` }), actorId);
  // The steering verdict: off its space's loop (Epic TKT-KFGL81, Story 3).
  try { await ctx.whereToBook?.recordVerdict(shipmentId, { verdict: "other_loop", actor: actorId || "" }); }
  catch (e) { console.error(`Steering verdict ${shipmentId}:`, e.message); }
  await recomputeSpaceBadge(shipmentId);
  await recomputeSpaceBadgesForAllocation(a.id); // its former pool-mates got the space back
  return { allocationId: a.id, loop, configLoop: a.loop_code };
}

const recomputeSpaceBadgesForAllocation = async allocationId => {
  if (!allocationId) return;
  try {
    // …and any shipment that just left it, so its space hold is cleared too (TKT-K1RODK).
    const rows = await query("SELECT id FROM shipments WHERE allocation_id=$1 OR space_hold_allocation_id=$1", [allocationId]);
    for (const r of rows) await recomputeSpaceBadge(r.id);
  } catch { /* non-fatal */ }
};
// The whole pool of a shipment's space configuration, or just the shipment when it has none. Since
// pending bookings count against space (TKT-4JU8C8), a container or booking change on one shipment
// moves its pool-mates' badges too, so those triggers refresh the pool, not one shipment.
const recomputeSpacePool = async shipmentId => {
  try {
    const [s] = await query("SELECT allocation_id FROM shipments WHERE id=$1", [shipmentId]);
    if (s?.allocation_id) await recomputeSpaceBadgesForAllocation(s.allocation_id);
    else await recomputeSpaceBadge(shipmentId);
  } catch { /* non-fatal */ }
};

// ─── Contract rate → charge code mapping (hoisted so importContractRates + ctx are together) ─
// charge_code is plain TEXT (no backend enum) — CHARGE_CODES in ShipmentDetailPage.jsx is only
// a client-side suggestion list for a manually-typed NEW cost line, it doesn't constrain what a
// contract-generated line can carry. This previously only recognized 6 of the 17 service codes
// MdmContractsPage.jsx's own rate-entry UI offers (SERVICE_CODES) — every surcharge code (BAF,
// CAF, EBS, PSS, ISPS, WRS, SCS, AMS, ENS, IMO) fell through to the generic literal 'Other',
// losing its specific identity on the resulting cost line's structured charge_code field (the
// original code/description survived only in the line's free-text notes) — meaning the GP
// Overview's "by charge code" breakdown could never distinguish a bunker surcharge from a peak-
// season surcharge from a war-risk surcharge, they all just landed in one 'Other' bucket.
const SERVICE_CODE_MAP = {
  OF: 'Ocean Freight', OCF: 'Ocean Freight',
  BAF: 'Bunker Adjustment Factor',
  CAF: 'Currency Adjustment Factor',
  EBS: 'Emergency Bunker Surcharge',
  'THC-O': 'Origin THC', THC: 'Origin THC', OTHC: 'Origin THC', ORI: 'Origin THC',
  'THC-D': 'Destination THC', DTHC: 'Destination THC', DEST: 'Destination THC',
  BL: 'B/L Fee', BLF: 'B/L Fee',
  // DOC (Documentation Fee) used to alias to the same 'B/L Fee' label as BL/BLF above — a real,
  // distinct charge type silently collapsed into the wrong name (2026-09-06 audit, SHP-WKX04E:
  // a contract with both a DOC and a BL rate produced two cost lines both reading "B/L Fee" with
  // different amounts, reading as duplication rather than two legitimately different charges).
  DOC: 'Documentation Fee',
  AMS: 'Advance Manifest Surcharge',
  ENS: 'Entry Summary Declaration',
  IMO: 'IMO/DG Surcharge',
  PSS: 'Peak Season Surcharge',
  ISPS: 'ISPS Security Surcharge',
  CUC: 'Carrier Uplift Charge',
  WRS: 'War Risk Surcharge',
  SCS: 'Suez Canal Surcharge',
  CUS: 'Customs', CUST: 'Customs',
  INL: 'Inland', INLAND: 'Inland',
  DET: 'Detention', DEM: 'Demurrage',
};

// The Contract Management Service returns rates through its own mapRate (camelCase, same field
// names as lib/mappers.js's copy) — converts one back to the snake_case row shape the insert
// loop below (and the valid_from/valid_to filter above it) already expects, so that loop doesn't
// need two implementations depending on contract_source.
const rateToRow = r => ({
  routing_id: r.routingId || '', service_code: r.serviceCode || '', description: r.description || '',
  amount: r.amount, currency: r.currency || 'USD', amount_usd: r.amountUsd, unit: r.unit || 'per_container',
  container_type: r.containerType || '', notes: r.notes || '', valid_from: r.validFrom || '', valid_to: r.validTo || '',
});

// Freezes a copy of contract_rates at the point they're committed to a shipment. Later edits to
// contract_rates in MDM never rewrite what was already quoted — "Reset to Contract" replays this
// frozen snapshot, and "Update Carrier Costs" is the only action that generates a new one. See TKT-6QT30S.
// The snapshot itself is always a local write regardless of contract_source — it's a monolith-
// owned freeze of whatever the live rates said at commit time, not a mirror of the source's own
// storage. async because 'remote' mode resolves the live rates via a network call to the Contract
// Management Service first — callers must await this (see e.g. routes/shipment-ops.js's
// import-contract route, which resolves the snapshot BEFORE opening its own write transaction,
// same reasoning as saveRates in routes/contracts.js: never hold a transaction open across a
// network call).
// Extracted from createRateSnapshot (2026-09-06, Rate Reconciliation feature) so the reconcile
// preview can compare against the SAME live-rate resolution "Update Carrier Costs" is about to
// freeze, without actually freezing anything — the preview must be a pure read (Discard has to be
// a true no-op), so this can never itself write a snapshot.
async function resolveLiveContractRates(shipmentId, contractId) {
  const today = new Date().toISOString().slice(0, 10);
  // Scoped to the shipment's own stored contract_routing_id (which named routing was actually
  // assigned) plus contract-wide routing_id='' rows (e.g. a flat documentation fee that applies
  // regardless of routing) — never every rate on the whole contract. A shipment that predates
  // multi-routing contracts has contract_routing_id='', and every rate on a contract that
  // predates named routings also has routing_id='' by column default, so this condition selects
  // every rate on the contract for that combination — identical to this function's pre-routing
  // behavior.
  const [routingRow] = await query("SELECT contract_routing_id FROM shipments WHERE id=$1", [shipmentId]);
  const routingId = routingRow?.contract_routing_id || '';
  // A rate line's own valid_from/valid_to (blank on both ends = inherits the parent contract's
  // already-enforced window) — a mid-contract surcharge that hasn't started yet, or one that's
  // already lapsed, is excluded. Already-frozen snapshots on other shipments are unaffected —
  // this only ever gates what a NEW snapshot (or a live preview) would include.
  let allRates;
  if (((await getSettings()).contract_source || 'local') === 'remote') {
    try { allRates = (await callContractService("GET", `/internal/contracts/${contractId}`)).rates.map(rateToRow); }
    catch { allRates = []; } // an unreachable/vanished remote contract yields no rates to snapshot, not a hard failure
  } else {
    allRates = await query("SELECT * FROM contract_rates WHERE contract_id=$1 AND (routing_id=$2 OR routing_id='') ORDER BY sort_order", [contractId, routingId]);
  }
  return allRates
    .filter(r => r.routing_id === routingId || !r.routing_id)
    .filter(r => (!r.valid_from || r.valid_from <= today) && (!r.valid_to || r.valid_to >= today));
}

async function createRateSnapshot(shipmentId, contractId, reason, generatedBy = '') {
  const rates = await resolveLiveContractRates(shipmentId, contractId);
  if (!rates.length) return null;
  const snapshotId = `RATE-${uid()}`;
  const now = new Date().toISOString();
  await query("INSERT INTO shipment_rate_snapshots (id,shipment_id,contract_id,generated_at,generated_by,reason) VALUES ($1,$2,$3,$4,$5,$6)",
    [snapshotId, shipmentId, contractId, now, generatedBy, reason]);
  for (const r of rates) {
    await query(`INSERT INTO shipment_rate_snapshot_lines
      (id,snapshot_id,service_code,description,amount,currency,amount_usd,unit,container_type,notes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [`RSL-${uid()}`, snapshotId, r.service_code || '', r.description || '', r.amount,
       r.currency || 'USD', r.amount_usd, r.unit || 'per_container', r.container_type || '', r.notes || '']);
  }
  await logEntityEvent('rate_snapshot', snapshotId, 'GENERATED', null, null, null,
    JSON.stringify({ shipmentId, contractId, reason, lineCount: rates.length }));
  return snapshotId;
}

// Generates shipment_cost_lines from a frozen rate snapshot (not live contract_rates). Same
// line-generation logic importContractRates always used — container matching, per-container
// split, SERVICE_CODE_MAP lookup — just sourced from shipment_rate_snapshot_lines.
async function generateCostLinesFromSnapshot(shipmentId, snapshotId, { splitPerContainer = false, includeSell = false, onlyChargeCodes = null } = {}) {
  const lines = await query("SELECT * FROM shipment_rate_snapshot_lines WHERE snapshot_id=$1", [snapshotId]);
  if (!lines.length) return 0;
  const ctrs = await query("SELECT id, container_number, size, type FROM containers WHERE shipment_id=$1", [shipmentId]);
  const now = new Date().toISOString();
  let created = 0;
  for (const r of lines) {
    const chargeCode   = SERVICE_CODE_MAP[r.service_code?.toUpperCase()] || 'Other';
    // onlyChargeCodes (Rate Reconciliation "Ignore & Add Missing Only", 2026-09-06) restricts a
    // regeneration pass to specific charge codes instead of the whole snapshot — reuses this exact
    // per-line/per-container math rather than a second, parallel insert implementation.
    if (onlyChargeCodes && !onlyChargeCodes.has(chargeCode)) continue;
    const exchangeRate = (r.amount > 0 && r.amount_usd > 0) ? Math.round((r.amount_usd / r.amount) * 100000) / 100000 : 1;
    const baseNotes    = [r.service_code, r.description].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' — ');
    const applicableCtrs = r.container_type
      ? ctrs.filter(c => `${c.size || ''}${c.type || ''}`.toUpperCase() === r.container_type.toUpperCase())
      : ctrs;
    if (r.unit === 'per_container' && r.container_type && applicableCtrs.length === 0) continue;
    const insertLine = async (type, amount, notes, containerId) => {
      const lineId = `CL-${uid()}`;
      await query("INSERT INTO shipment_cost_lines (id,shipment_id,type,charge_code,currency,amount,exchange_rate,notes,container_id,created_at,source,rate_snapshot_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
        [lineId, shipmentId, type, chargeCode, r.currency || 'USD', amount, exchangeRate, notes, containerId, now, 'contract', snapshotId]);
      await logEntityEvent('cost_line', lineId, 'IMPORTED', null, null, null,
        JSON.stringify({ shipmentId, chargeCode, currency: r.currency || 'USD', amount, exchangeRate, containerId, snapshotId }));
      created++;
    };
    if (r.unit === 'per_container' && splitPerContainer && applicableCtrs.length > 0) {
      for (const c of applicableCtrs) {
        const cLabel = c.container_number
          ? `${c.container_number}${c.size || c.type ? ` (${c.size}${c.type})` : ''}`
          : `(${c.size || ''}${c.type || ''})`;
        const notes = [cLabel, baseNotes].filter(Boolean).join(' — ');
        await insertLine('BUY', r.amount, notes, c.id);
        if (includeSell) await insertLine('SELL', r.amount, notes, c.id);
      }
    } else {
      const containerCount = r.unit === 'per_container' ? (applicableCtrs.length || 1) : 1;
      const amount = r.unit === 'per_container' ? r.amount * containerCount : r.amount;
      await insertLine('BUY', amount, baseNotes, '');
      if (includeSell) await insertLine('SELL', amount, baseNotes, '');
    }
  }
  // On a split shipment the new lines take their category's Prepaid/Collect (§8.52).
  if (created && ctx.officeSplit) await ctx.officeSplit.syncLineMarks(shipmentId);
  return created;
}

// Thin wrapper for the "first import" case — if the shipment has no rate snapshot yet, creates
// an 'initial' one, then generates cost lines from it. Existing callers (shipment creation with a
// Central contract, the one-time import-contract endpoint) go through this unchanged; they don't
// need to know about snapshots. Reset/Update Carrier Costs (routes/shipment-ops.js) call
// createRateSnapshot/generateCostLinesFromSnapshot directly since they need explicit control over
// which snapshot is used.
async function importContractRates(shipmentId, opts = {}) {
  const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
  if (!shipment || shipment.contract_type !== 'Central' || !shipment.contract_id) return 0;
  const [existing] = await query("SELECT id FROM shipment_rate_snapshots WHERE shipment_id=$1 AND contract_id=$2 ORDER BY generated_at DESC LIMIT 1", [shipmentId, shipment.contract_id]);
  const snapshotId = existing ? existing.id : await createRateSnapshot(shipmentId, shipment.contract_id, 'initial');
  if (!snapshotId) return 0;
  return await generateCostLinesFromSnapshot(shipmentId, snapshotId, opts);
}

// ─── Rate Reconciliation (2026-09-06, direct request off a real live finding on SHP-WKX04E)  ──
// "Import from Contract" and "Update Carrier Costs" both used to delete-then-regenerate every
// source='contract' BUY/SELL cost line unconditionally — silently destroying a dispatcher's own
// manual correction the next time either ran (a real, confirmed gap: PUT .../cost-lines/:id never
// changed a line's `source`, so a manually-corrected contract line stayed forever indistinguishable
// from an untouched one). Both actions now open a shared reconcile preview/apply pair instead of
// acting immediately — see the two routes in routes/shipment-ops.js for the "Import from Contract"
// (compares against the shipment's own already-issued snapshot) vs. "Update Carrier Costs"
// (compares against freshly-resolved live contract rates, freezing a NEW snapshot on apply)
// distinction, a deliberate design decision, not an oversight — they pull from genuinely different
// rate sources and stay two separate actions.

// Same per-line/per-container total-amount math generateCostLinesFromSnapshot already uses when
// NOT splitting per container — reused here so the diff table's "contract says" figure is exactly
// what a real regeneration would produce, not a separate approximation that could silently drift
// from it. rateRows accepts either raw contract_rates rows or shipment_rate_snapshot_lines rows —
// both share the same service_code/amount/currency/unit/container_type shape.
function aggregateRatesByChargeCode(rateRows, containers) {
  const byCode = new Map(); // chargeCode label -> { amount, currency }
  for (const r of rateRows) {
    const chargeCode = SERVICE_CODE_MAP[(r.service_code || '').toUpperCase()] || 'Other';
    const applicableCtrs = r.container_type
      ? containers.filter(c => `${c.size || ''}${c.type || ''}`.toUpperCase() === r.container_type.toUpperCase())
      : containers;
    if (r.unit === 'per_container' && r.container_type && applicableCtrs.length === 0) continue;
    const containerCount = r.unit === 'per_container' ? (applicableCtrs.length || 1) : 1;
    const amount = r.unit === 'per_container' ? r.amount * containerCount : r.amount;
    const existing = byCode.get(chargeCode);
    // Two service codes intentionally collapsing to one real-world charge (e.g. THC/OTHC/ORI all
    // meaning "Origin THC") sum together here, same as they would if generated as separate lines.
    if (existing) existing.amount += amount;
    else byCode.set(chargeCode, { amount, currency: r.currency || 'USD' });
  }
  return byCode;
}

// Only an accrued contract/manual BUY line is the contract's to replace. Anything posted or
// actualized is a financial record (correct it with Adjust), and a line from another source
// (Charge Defaults, Merchant's Haulage, an approved carrier invoice, an adjustment) was never the
// contract's in the first place. Overwrite used to delete all of these by charge code alone.
const RECONCILE_SOURCE_LABEL = {
  principal_default: "CCD", merchant_haulage: "Merchant's Haulage",
  carrier_invoice: "carrier invoice", adjustment: "adjustment", reversal: "reversal", spot_offer: "spot offer",
};
const isReplaceableBuy = l => (l.status || 'accrued') === 'accrued' && (l.source === 'contract' || l.source === 'manual');
const protectedReason = l => {
  const status = l.status || 'accrued';
  if (status === 'posted') return 'posted';
  if (status === 'actualized') return 'actualized';
  return `from ${RECONCILE_SOURCE_LABEL[l.source] || l.source || 'another source'}`;
};
// A contract-generated line keeps its rate_snapshot_id when edited (its source flips to 'manual'),
// which is what separates "the contract dropped this charge" from "someone added a charge the
// contract never had" — only the former can be 'removed'.
const cameFromContract = l => l.source === 'contract' || !!l.rate_snapshot_id;

async function buildCostLineReconciliation(shipmentId, mode) {
  const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
  if (!shipment) return { error: "Shipment not found", notFound: true };
  if (shipment.contract_type !== 'Central' || !shipment.contract_id)
    return { error: "Shipment is not linked to a Central contract" };
  const containers = await query("SELECT id, size, type FROM containers WHERE shipment_id=$1", [shipmentId]);

  let contractRateRows;
  if (mode === 'update') {
    contractRateRows = await resolveLiveContractRates(shipmentId, shipment.contract_id);
  } else {
    const [snap] = await query("SELECT id FROM shipment_rate_snapshots WHERE shipment_id=$1 AND contract_id=$2 ORDER BY generated_at DESC LIMIT 1", [shipmentId, shipment.contract_id]);
    contractRateRows = snap
      ? await query("SELECT * FROM shipment_rate_snapshot_lines WHERE snapshot_id=$1", [snap.id])
      : await resolveLiveContractRates(shipmentId, shipment.contract_id); // no snapshot yet — same as a fresh initial import
  }
  const contractByCode = aggregateRatesByChargeCode(contractRateRows, containers);

  const buyLines = await query("SELECT id, charge_code, amount, currency, source, status, rate_snapshot_id FROM shipment_cost_lines WHERE shipment_id=$1 AND type='BUY'", [shipmentId]);
  const sellLines = await query("SELECT id, charge_code, status FROM shipment_cost_lines WHERE shipment_id=$1 AND type='SELL' AND source='contract'", [shipmentId]);
  // A contract SELL line already billed (issued invoice/credit note, or a live statement) must
  // survive a regeneration just like a posted one — deleting it would orphan the document.
  const billedSellIds = new Set();
  if (sellLines.length) {
    const docs = await query(`SELECT source_cost_line_ids FROM shipment_documents WHERE shipment_id=$1 AND ${ISSUED_BILLING_DOC_SQL}`, [shipmentId]);
    docs.forEach(d => (d.source_cost_line_ids ? JSON.parse(d.source_cost_line_ids) : []).forEach(id => billedSellIds.add(id)));
    const stmt = await query(`SELECT l.cost_line_id FROM customer_statement_lines l JOIN customer_statements s ON s.id=l.statement_id
      WHERE l.shipment_id=$1 AND s.status <> 'voided'`, [shipmentId]);
    stmt.forEach(r => billedSellIds.add(r.cost_line_id));
  }

  const groups = new Map();
  const groupFor = code => {
    if (!groups.has(code)) groups.set(code, { amount: 0, currency: null, hasLines: false, hasManual: false,
      fromContract: false, lockReason: null, replaceableIds: [], removableIds: [], sellIds: [], sources: new Set() });
    return groups.get(code);
  };
  for (const l of buyLines) {
    const g = groupFor(l.charge_code);
    g.amount += l.amount;
    g.currency = g.currency || l.currency;
    g.hasLines = true;
    g.sources.add(l.source || 'manual');
    if (l.status === 'posted' || l.status === 'actualized') g.sources.add(l.status);
    if (cameFromContract(l)) g.fromContract = true;
    if (isReplaceableBuy(l)) {
      g.replaceableIds.push(l.id);
      if (l.source === 'manual') g.hasManual = true;
      if (cameFromContract(l)) g.removableIds.push(l.id);
    } else if (!g.lockReason) g.lockReason = protectedReason(l);
  }
  for (const l of sellLines) {
    const g = groupFor(l.charge_code);
    if (l.status === 'posted' || billedSellIds.has(l.id)) { if (!g.lockReason) g.lockReason = 'already invoiced'; }
    else g.sellIds.push(l.id);
  }

  const rows = [];
  const plan = new Map(); // chargeCode -> { deleteIds, regenerate }
  for (const chargeCode of new Set([...contractByCode.keys(), ...groups.keys()])) {
    const contract = contractByCode.get(chargeCode) || null;
    const g = groups.get(chargeCode) || groupFor(chargeCode);
    let status, reason = null;
    if (!contract && !g.fromContract) {
      if (!g.hasLines) continue; // only an unbilled contract SELL line with no BUY side — nothing to show
      status = 'kept';
    } else if (g.lockReason) { status = 'locked'; reason = g.lockReason; }
    else if (!g.hasLines && contract) status = 'new';
    else if (!contract) status = 'removed';
    else if (g.hasManual) status = 'manual';
    // Cents-rounded comparison (same reasoning as lib/mappers.js's roundCents) — avoids a false
    // 'changed' flag from plain float drift on two numbers that are really equal.
    else if (Math.round(g.amount * 100) !== Math.round(contract.amount * 100)) status = 'changed';
    else status = 'match';

    if (status === 'removed') plan.set(chargeCode, { deleteIds: [...g.removableIds, ...g.sellIds], regenerate: false });
    else if (['match', 'changed', 'manual', 'new'].includes(status))
      plan.set(chargeCode, { deleteIds: [...g.replaceableIds, ...g.sellIds], regenerate: true });

    rows.push({
      chargeCode,
      currentAmount: g.hasLines ? g.amount : null, currentCurrency: g.hasLines ? g.currency : null,
      currentSource: g.hasLines ? (g.hasManual ? 'manual' : 'contract') : null,
      currentSources: [...g.sources],
      contractAmount: contract ? contract.amount : null, contractCurrency: contract ? contract.currency : null,
      status, reason,
    });
  }
  rows.sort((a, b) => a.chargeCode.localeCompare(b.chargeCode));
  return { rows, plan };
}

// Pure read — the diff between the shipment's cost lines and what the comparison source (mode
// 'update' = live contract rates; mode 'import' = the shipment's own already-issued rate snapshot,
// or live rates if none exists yet) would generate. Never writes, so Discard in the frontend
// modal is a genuine no-op. Per charge code, not per line: a charge with any manual line among
// its replaceable ones is 'manual' for the whole group. 'locked' = the contract covers it but a
// protected line (see isReplaceableBuy) is there; 'kept' = not on the contract and never was.
async function computeCostLineReconciliation(shipmentId, mode) {
  const result = await buildCostLineReconciliation(shipmentId, mode);
  return result.error ? result : { rows: result.rows };
}

// Applies the user's reconcile decision. Taking the contract for a charge deletes its replaceable
// lines and regenerates it from the snapshot ('removed' only deletes, and only lines that came from
// the contract); locked and kept charges can never be taken — regenerating a locked charge would
// duplicate the posted/billed line still there. 'selected' takes exactly the charge codes in
// `take` (the per-charge choices in the Reconcile modal — a code whose status has since become
// locked or matching is skipped); 'overwrite' takes every charge, manual overrides included;
// 'ignore' only adds charges the diff called 'new'. Every action records a snapshot for the
// contract, which is also what marks it as applied (see autoImportContractCosts).
const RECONCILE_TAKEABLE = ['changed', 'manual', 'new', 'removed'];
async function applyReconciliation(shipmentId, mode, action, { splitPerContainer = false, take = [] } = {}) {
  const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
  if (!shipment) throw new Error("Shipment not found");
  if (shipment.contract_type !== 'Central' || !shipment.contract_id)
    throw new Error("Shipment is not linked to a Central contract");

  let snapshotId;
  if (mode === 'update') {
    snapshotId = await createRateSnapshot(shipmentId, shipment.contract_id, 'carrier_update');
  } else {
    const [existing] = await query("SELECT id FROM shipment_rate_snapshots WHERE shipment_id=$1 AND contract_id=$2 ORDER BY generated_at DESC LIMIT 1", [shipmentId, shipment.contract_id]);
    snapshotId = existing ? existing.id : await createRateSnapshot(shipmentId, shipment.contract_id, 'initial');
  }
  if (!snapshotId) throw new Error("Contract has no rates to snapshot");

  const { rows, plan } = await buildCostLineReconciliation(shipmentId, mode);
  const existingSell = await query("SELECT id FROM shipment_cost_lines WHERE shipment_id=$1 AND type='SELL' AND source='contract'", [shipmentId]);
  const includeSell = existingSell.length > 0;

  const statusOf = new Map(rows.map(r => [r.chargeCode, r.status]));
  const takeSet = new Set(take);
  const taken = [...plan.keys()].filter(code =>
    action === 'overwrite' ? true
    : action === 'ignore' ? statusOf.get(code) === 'new'
    : takeSet.has(code) && RECONCILE_TAKEABLE.includes(statusOf.get(code)));

  const deleteIds = taken.flatMap(code => plan.get(code).deleteIds);
  if (deleteIds.length) {
    const ph = deleteIds.map((_, i) => `$${i + 2}`).join(',');
    await query(`DELETE FROM shipment_cost_lines WHERE shipment_id=$1 AND id IN (${ph})`, [shipmentId, ...deleteIds]);
  }
  const onlyChargeCodes = new Set(taken.filter(code => plan.get(code).regenerate));
  const count = onlyChargeCodes.size
    ? await generateCostLinesFromSnapshot(shipmentId, snapshotId, { splitPerContainer, includeSell, onlyChargeCodes })
    : 0;
  return { snapshotId, imported: count, deleted: deleteIds.length };
}

// Fills a Central shipment's cost lines from its contract without the user clicking Import — but
// only ONCE per contract (a rate snapshot for the current contract marks it done, so a deliberate
// delete stays deleted) and only when it can't clash with anything: if any contract charge already
// has a line (a CCD, a hand-added line, the previous contract's lines after a switch), nothing is
// written and Cost Entry opens the Reconcile modal for the user to decide. In-flight calls per
// shipment share one promise — the page's own concurrent cost-line reads (StrictMode double-mount,
// Invoice Entry + GP Overview) would otherwise both see "no snapshot" and import twice.
const contractAutoImports = new Map();
function autoImportContractCosts(shipmentId) {
  if (contractAutoImports.has(shipmentId)) return contractAutoImports.get(shipmentId);
  const run = (async () => {
    const [s] = await query("SELECT contract_type, contract_id FROM shipments WHERE id=$1", [shipmentId]);
    if (!s || s.contract_type !== 'Central' || !s.contract_id) return { imported: 0 };
    const [done] = await query("SELECT id FROM shipment_rate_snapshots WHERE shipment_id=$1 AND contract_id=$2 LIMIT 1", [shipmentId, s.contract_id]);
    if (done) return { imported: 0 };
    const { rows, error } = await buildCostLineReconciliation(shipmentId, 'import');
    if (error) return { imported: 0 };
    if (rows.some(r => !['new', 'kept'].includes(r.status))) return { imported: 0, needsReview: true };
    if (!rows.some(r => r.status === 'new')) return { imported: 0 };
    return applyReconciliation(shipmentId, 'import', 'ignore');
  })()
    .catch(e => { console.error(`[contract auto-import] ${shipmentId}:`, e.message); return { imported: 0 }; })
    .finally(() => contractAutoImports.delete(shipmentId));
  contractAutoImports.set(shipmentId, run);
  return run;
}

// ─── Auth middleware ──────────────────────────────────────────────────────────

// In-memory nonce store for SSO OAuth2 state parameter (TTL = 5 min)
const ssoNonces = new Map();
setInterval(() => {
  const cutoff = Date.now() - 5 * 60 * 1000;
  for (const [k, v] of ssoNonces) if (v.ts < cutoff) ssoNonces.delete(k);
}, 60_000);

// The exact set of accounts allowed to use POST /api/auth/login when sso_enforce_exclusive is
// on (TKT-8P35S0) — every other account must sign in through Entra, where the org's own MFA/
// Conditional Access/group-assignment policy actually applies. Same disclosed-default-with-env-
// override tradeoff as ADMIN_EMAIL/JWT_SECRET: the two names below are this project's own
// already-documented standing recovery accounts (fallback-admin@cargodesk.local,
// claudeagent@localhost — see CLAUDE.md), not something meant to gate a real deployment's real
// break-glass list, which is exactly what the env var override is for.
// In production the test fixture is neither created (see seedTestFixtureAdmin) nor trusted here: the
// default names the account that IS seeded there (ADMIN_EMAIL, else admin@cargodesk.com). Without that,
// turning on sso_enforce_exclusive with BREAK_GLASS_EMAILS unset would leave a break-glass list naming only
// accounts that don't exist, and everyone would be locked out of local login if SSO failed.
const DEFAULT_BREAK_GLASS = process.env.NODE_ENV === "production"
  ? `fallback-admin@cargodesk.local,${process.env.ADMIN_EMAIL || "admin@cargodesk.com"}`
  : "fallback-admin@cargodesk.local,claudeagent@localhost";
const BREAK_GLASS_EMAILS = new Set(
  (process.env.BREAK_GLASS_EMAILS || DEFAULT_BREAK_GLASS)
    .split(",").map(e => e.trim().toLowerCase()).filter(Boolean)
);

const auth = (allowed = []) => async (req, res, next) => {
  const header = req.headers["authorization"];
  if (!header?.startsWith("Bearer ")) return err(res, "Unauthorized", 401);
  let payload;
  try { payload = jwt.verify(header.slice(7), JWT_SECRET); }
  catch { return err(res, "Invalid or expired token", 401); }
  // support old single-role tokens and new multi-role tokens
  payload.roles = Array.isArray(payload.roles) ? payload.roles
    : (payload.role ? [payload.role] : ['viewer']);
  if (allowed.length && !allowed.some(r => payload.roles.includes(r)))
    return err(res, "Forbidden", 403);
  // token_version check — invalidates tokens issued before a revoke
  if (payload.tv != null) {
    // A failed lookup says nothing about the token: 503, never 401 (which the app takes as "sign in again" — the
    // 2026-12-03 sanity test; this used to share the token's catch and signed the user out on a database hiccup).
    let row;
    try { [row] = await query("SELECT token_version, is_active FROM users WHERE id=$1", [payload.id]); }
    catch (e) { console.error("[auth] session check failed:", e.message); return err(res, "Could not check the session — try again", 503); }
    if (!row || !row.is_active) return err(res, "Account inactive", 401);
    if (row.token_version !== payload.tv) return err(res, "Session revoked — please sign in again", 401);
  }
  req.user = payload;
  next();
};

// Role check only (token already verified by global middleware). Collapses to just the active
// role when the caller has deliberately downgraded via X-Active-Role — mirrors
// deriveEffectiveRole's read-side collapse (server.js, the office/scope-access engine) and
// matches how the frontend's own effectiveRoles already treats a downgrade
// (App.jsx: `activeRole ? [activeRole] : userRoles`). Before this fix, requireRole always
// trusted the FULL JWT roles array regardless of any downgrade signal — a user who explicitly
// switched to a lower role in the UI kept full write authority from every role they hold,
// silently defeating the entire point of switching. Found live during the User Management
// redesign's QA pass (2026-09-12): a sales+occ_bk user with X-Active-Role: sales could still
// POST /api/shipments and get 201 — the sales role's whole "no booking authority" premise only
// held for sales-ONLY accounts. This only ever NARROWS existing authority (a valid downgrade
// restricts the roles checked to just the one requested; no downgrade, or an invalid/higher one,
// falls through to the full JWT array exactly as before) — it can never grant more than before.
function effectiveRolesFor(user, req) {
  const jwtRoles = Array.isArray(user?.roles) ? user.roles : (user?.role ? [user.role] : ['viewer']);
  const downgrade = activeRoleDowngrade(user, req);
  return downgrade ? [downgrade] : jwtRoles;
}

const requireRole = (allowed) => (req, res, next) =>
  effectiveRolesFor(req.user, req).some(r => allowed.includes(r)) ? next() : err(res, "Forbidden", 403);

// Require valid token on all /api/* except /api/auth/*, /api/health, /api/share/* (public), and
// /api/carrier-webhooks/* — an inbound carrier callback carries no CargoDesk JWT; it's
// authenticated by its own HMAC signature instead (routes/carrier-webhooks.js's verifyCallback).
// /api/ebl/v3/* likewise: an eBL platform's DCSA callbacks carry the platform credential (lib/ebl.js).
app.use("/api", (req, res, next) =>
  req.path.startsWith("/auth/") || req.path === "/health" || req.path.startsWith("/share/") ||
  req.path.startsWith("/carrier-webhooks/") || req.path.startsWith("/ebl/v3/") ? next() : auth()(req, res, next)
);

// ─── Shared context passed to every route module ───────────────────────────────

const aisListener = createAisListener({
  query, transaction, getSettings, broadcastMessage, logEntityEvent, uid, syncShipmentFromLegs, callMdmService,
  autoCompleteMilestone, schemaReady: schemaReadyPromise,
});

// Milestones completed by DCSA events (DCSA-everywhere phase 6, lib/milestone-events.js).
const milestoneEvents = require("./lib/milestone-events")({ query, autoCompleteMilestone });

const ctx = {
  milestoneEvents,
  // Captured here (not re-read later) so a route file's own one-time startup sweep — anything
  // that fires an un-awaited query the moment `require('./routes/x')(app, ctx)` runs, before
  // httpServer.listen()'s own schemaReadyPromise gate — can defer its first run until the base
  // schema actually exists, the same real ordering bug the AIS listener's initial cache load hit.
  // Later schemaReadyPromise reassignments (chained seed/bootstrap steps further down this file)
  // aren't needed for this — every route-level sweep only depends on tables existing, which this
  // already guarantees.
  schemaReady: schemaReadyPromise,
  referenceData,
  query, transaction, uid, ok, err, isUniqueViolation, isForeignKeyViolation, validCoord,
  gracefulShutdown, stopDevStackThenShutdown,
  auth, requireRole, effectiveRolesFor,
  // This server's own address, for calls it makes to its own API (the AI Assistant's lookups). Fixed to
  // the loopback interface and PORT, never built from a request's Host header.
  selfBaseUrl: () => `http://127.0.0.1:${PORT}`,
  portLanesMap, portCountryMap, rebuildPortLanesMap, longestLane,
  applyShipmentAccessFilter, applyOfficeScopedAccessFilter, resolveOfficeAccess, resolveEffectiveOfficeIds, deriveEffectiveRole,
  officeSideOf, chargeCodeSide, blockIfWrongSide, PARTY_ROLE_SIDE,
  resolveOfficeSideAccess, sideFromAccess,
  LOCKED_SHIPMENT_STATUSES, lockedShipmentMessage, lockedShipmentError, shipmentNotFound,
  fxCache, getFxRates, toUsd, usdConverter, roundCents, costLineEffectiveUsd, COST_LINE_EFFECTIVE_USD_SQL,
  sanctionsMap, loadSanctionsIndex, syncOfacSdn, scheduleNextOfacSync,
  syncConsolidatedScreeningList, scheduleNextCslSync,
  normSanctionName, EMBARGOED_COUNTRIES,
  getSettings, SECRET_SETTING_KEYS,
  shipmentSubs, broadcastMessage, broadcastEditLockChange, recomputeSpaceBadge, shipmentLoopCode, revalidateSpaceLoop,
  recomputeSpaceBadgesForAllocation, recomputeSpacePool, TEU_EXPR, spaceHolds,
  UPLOADS_DIR,
  renderHtmlToPdf, getActiveSigningCert, signPdfBuffer,
  createTransporterFromSettings, getTransporterForOffice, invalidateTransporterCache,
  buildMailOptions, sendViaOffice, mapOfficeMailSettings, mapSystemEmailSettings,
  SVC_ABBR, LEG_LOC_ABBR, GPS_LOC_TYPE,
  VALID_ROLES, ROLE_RANK_SV, primaryRoleSV, parseUserRoles,
  SERVICE_CODE_MAP, importContractRates, createRateSnapshot, generateCostLinesFromSnapshot,
  computeCostLineReconciliation, applyReconciliation, autoImportContractCosts,
  mapShipment, mapShipmentLeg, mapCostLine, mapService, mapContainer, mapContainerEvent, mapContainerPackage, mapAllocation,
  mapShipmentParty, ADDITIONAL_PARTY_ROLES, mapSideOffice,
  mapRateSnapshot, mapRateSnapshotLine, mapChargeCodeDefinition, mapPackTypeDefinition, mapDutyRateChapter, mapHsCode, mapScheduledReport, mapContainerTypeDefinition, mapDocumentTemplate,
  mapCarrier, mapVessel, mapPortLocation, mapLinkedPort, mapTradeLane,
  mapScopeItem, mapOffice, mapBranch, mapOrgCountry, mapRegion, mapCountry, mapTicketLink, mapTicket,
  mapTestItem, mapTestCaseLink,
  mapEdiMessage,
  mapCarrierBooking, isEdiBookable, dcsaSimulator, cmaSimulator, carrierConnections,
  mapCarrierIntegration, getCarrierAdapter, listRegisteredAdapterKeys, carrierIntegrationFor,
  mapCustomsFiling, CUSTOMS_FILING_TYPES,
  mapShippingInstructions,
  mapKbProject, mapKbVersion, mapKbColumn,
  mapCustomer, mapCustomerIdentifier, mapCustomerScreening, mapCustomerDoc, mapCustomerContact,
  mapCommodity, mapSystemMessage, mapMilestone, mapMilestoneTemplate,
  mapContract, mapLeg, mapRate, mapContractRouting, mapCarrierInvoice, mapCarrierInvoiceLine,
  mapChargeDefaultSetup, mapChargeDefaultLine, applyChargeDefaults,
  mapGlAccountMapping, mapGlExportBatch, runGlExport, billingHolds, describeHolds, entityByShipment,
  mapCustomerStatement, mapCustomerStatementLine,
  mapQuote, mapQuoteLine, mapOpportunity,
  mapInvoiceReasonCode, mapInvoiceStatusOverride,
  mapLoopCode, mapLoopCodePort,
  resolveInvoiceThresholds, runInvoiceCollectionsSweep, addBusinessDays, businessDaysBetween,
  logEvent, logEntityEvent, logAdminEvent, TRACKED_FIELDS, TRACKED_CTR_FIELDS,
  seedAdmin, seedTestFixtureAdmin, seedSigningCert,
  CUTOFF_WARNING_DAYS, FREE_TIME_WARNING_DAYS,
  ssoNonces, BREAK_GLASS_EMAILS,
  syncShipmentFromLegs,
  restartAisListener: aisListener.applySettings,
  ingestAisMessage: aisListener.ingestMessage,
  getAisListenerStatus: aisListener.getStatus,
  forceRefreshAisTrackedLegs: aisListener.forceRefreshTrackedLegs,
  FAK_COMMODITY, parseCommodityList, unknownCommodityCodes, unknownCommodityError, commodityCodeError,
  autoCompleteMilestone,
  ensureBookingCreated, supersedeIfCarrierChanged,
  runOpsAutomationSweep, ensureOpsTicket, resolveOpsTickets, onMilestoneCompleted,
  linkedPortCodes, findMatchingContractLegs,
  screenShipmentById, rescreenActiveShipments, screenCustomer, rescreenShipmentsForCustomer, rescreenAllCustomers, resolveCustomerGroup,
  computeArExposure, docAmountUsd, statementAmountUsd, statementMainOffice, vatFactor, runDunningSweep, runScheduledReportsSweep, matchesScopeItem, userOwnsLaneForShipment, userOwnsLaneForCustomer,
  canEditOfficeSide, resolveActiveOffice,
  OVERRIDE_GRACE_MS,
  bcrypt, jwt, JWT_SECRET,
  DISTRIBUTION_SERVICE_URL, DISTRIBUTION_SERVICE_SECRET,
  PDF_RENDER_SERVICE_URL,
  CONTRACT_SERVICE_URL, CONTRACT_SERVICE_SECRET, callContractService,
  MDM_SERVICE_URL, MDM_SERVICE_SECRET, callMdmService,
  SCREENING_SERVICE_URL, SCREENING_SERVICE_SECRET, callScreeningService,
  KANBAN_SERVICE_URL, KANBAN_SERVICE_SECRET, callKanbanService, resolveAssigneeNames,
  CUSTOMER_SERVICE_URL, CUSTOMER_SERVICE_SECRET, callCustomerService, getCustomerRow,
  inverseLinkLabel,
  fs, path,
  migrationFailures,
  createRateLimiter,
};
// Booking escalations (Epic TKT-ASIYFL): the rules, shared by their routes, the carrier-answer hook in
// routes/edi.js, the Shipments list's Booking column and the no-answer sweep.
ctx.bookingEscalations = require('./lib/booking-escalations')(ctx);
// Carrier offices (2026-11-16, §8.53): the carrier's profile (offices, coverage per role, our account numbers) and the
// offices a shipment was given; the Carrier Agents (Line Agents) move over once.
ctx.carrierOffices = require('./lib/carrier-offices')(ctx);
schemaReadyPromise = schemaReadyPromise.then(() => ctx.carrierOffices.migrateFromCarrierAgents())
  .catch(e => console.error("Carrier offices migration failed:", e.message));
// SPOT rates (agreed 2026-10-21): spot offers, shared by their routes, quote conversion and the booking request.
ctx.spotOffers = require('./lib/spot-offers')(ctx);
// Where to book (Epic TKT-KFGL81): the steered option with space for a shipment, shared by contract
// assignment, the escalation alternatives and the out-of-order check.
ctx.whereToBook = require('./lib/where-to-book')(ctx);
// A booking through Where to book or the contract search (phase 2, §8.72): its checks before the shipment's save.
ctx.steeringBooking = require('./lib/steering-booking')(ctx);
// Dashboard → Steering's views (phase 3 of TKT-DSWSBQ, §8.73): unsteered bookings, customer performance, carrier count.
ctx.steeringDashboard = require('./lib/steering-dashboard')(ctx);
// Validation phase 5, dependants (TKT-YQA22N, §8.74): a shipment's problems kept with their cause, re-checked in the background
// when something it relies on changes (lib/validation/dependencies.js), after a save, on open and hourly.
ctx.validationIssues = require('./lib/validation/issues')(ctx);
ctx.validationIssues.start();
// Any successful write on a shipment (a PUT, a leg, a cost line, an office…) re-checks it when it has open problems: a fix clears
// them in the bell and the header without anyone opening the check again. Never delays the answer.
app.use("/api/shipments/:id", (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS")
    res.on("finish", () => { if (res.statusCode < 400) ctx.validationIssues.afterSave(req.params.id, req.user?.name || req.user?.email || ""); });
  next();
});
// House B/L as a DCSA transport document (Epic TKT-C7EBU3, ARCHITECTURE.md §8.40): the record, readiness,
// the release checks and the DCSA document, shared by the document routes and the House B/L routes.
ctx.houseBl = require('./lib/house-bl')(ctx);
// Track & Trace 3.0 events, pulled or pushed (DCSA-everywhere phase 6): lib/track-trace.js.
ctx.trackTrace = require('./lib/track-trace')(ctx);
ctx.arrivalNotices = require('./lib/arrival-notices')(ctx);
ctx.portCalls = require('./lib/port-calls')(ctx);
// Haulage stops and facilities (2026-11-20, §8.56): terminals from the SMDG list and depots; a Pickup or Delivery service's
// stops, times per container and checks; the old free-text waypoints become stops once.
ctx.facilities = require('./lib/facilities')(ctx);
ctx.haulage = require('./lib/haulage-stops')(ctx);
schemaReadyPromise = schemaReadyPromise.then(() => ctx.haulage.migrateLegacyWaypoints())
  .catch(e => console.error("Haulage stops migration failed:", e.message));
// The AI Assistant's knowledge of the manuals (Epic TKT-IYOYA5): data/assistant-knowledge.json loaded at
// startup when it changed; its embeddings are filled after listen() (below), never holding up startup.
ctx.assistantKnowledge = require('./lib/assistant-knowledge')(ctx);
schemaReadyPromise = schemaReadyPromise.then(() => ctx.assistantKnowledge.syncFromFile()
  .then(r => { if (r.written || r.removed) console.log(`Assistant knowledge: ${r.passages} passages (${r.written} written, ${r.removed} removed)`); })
  .catch(e => console.error("Assistant knowledge sync failed:", e.message)));
// …and its live-data lookups: a closed allowlist of GETs to this API, made as the user and read-only.
ctx.aiTools = require('./lib/ai-tools')(ctx);
schemaReadyPromise = schemaReadyPromise.then(() => ctx.houseBl.migrateLegacyHouseBls());
// The House B/L's terms and conditions (2026-11-10, §8.48): per legal entity and language, with the organisation's
// English starter text seeded once (never issued on).
ctx.blTerms = require('./lib/bl-terms')(ctx);
schemaReadyPromise = schemaReadyPromise.then(() => ctx.blTerms.ensureStarter()).catch(e => console.error("B/L terms starter:", e.message));
// …and as an eBL (gap G24): CargoDesk as issuer, and the built-in eBL platform it talks to.
ctx.ebl = require('./lib/ebl')(ctx);
ctx.eblPlatform = require('./lib/ebl-platform-simulator')({ query, uid, getActiveSigningCert,
  allowed: () => dcsaSimulator.allowed(), secret: () => ctx.ebl.secret() });

require('./routes/auth')(app, ctx);
require('./routes/shipments')(app, ctx);
require('./routes/allocations')(app, ctx);
require('./routes/mdm')(app, ctx);
require('./routes/carrier-offices')(app, ctx);
require('./routes/sanctions')(app, ctx);
require('./routes/kanban')(app, ctx);
require('./routes/testcases')(app, ctx);
require('./routes/edi')(app, ctx);
require('./routes/carrier-webhooks')(app, ctx);
require('./routes/dcsa-simulator')(app, ctx);
require('./routes/booking-escalations')(app, ctx);
// Space holds expire (TKT-K1RODK): the shipment's hold, the bell and the hourly sweep.
require('./routes/space-holds')(app, ctx);
schemaReadyPromise = schemaReadyPromise.then(() => spaceHolds.sweep())
  .then(r => { if (r.synced || r.released || r.flagged || r.retaken) console.log(`Space holds: ${JSON.stringify(r)}`); })
  .catch(e => console.error("Space hold sweep failed:", e.message));
require('./routes/lane-steering')(app, ctx);
require('./routes/where-to-book')(app, ctx);
require('./routes/house-bl')(app, ctx);
require('./routes/bl-terms')(app, ctx);
require('./routes/ebl')(app, ctx);
require('./routes/carrier-tracking')(app, ctx);
require('./routes/vessel-schedules')(app, ctx);
require('./routes/customs-filing')(app, ctx);
require('./routes/shipping-instructions')(app, ctx);
require('./routes/master-bl')(app, ctx);
// The carrier's Master B/L as sent to the forwarder (2026-11-10, §8.49): its print, its PDF, its originals or eBL.
ctx.carrierMbl = require('./lib/carrier-mbl')(ctx);
require('./routes/carrier-mbl')(app, ctx);
// A shipment as a JSON file for QA, and imported into a test system (2026-11-13, §8.50); an imported shipment sends nothing.
ctx.isImportedShipment = isImportedShipment;
ctx.importedSendError = importedSendError;
ctx.shipmentTransfer = require('./lib/shipment-transfer')(ctx);
require('./routes/shipment-transfer')(app, ctx);
// Splitting a shipment (C1, TKT-7ZSQ0F): a part is a shipment of its own, linked to the order's first one.
ctx.shipmentSplit = require('./lib/shipment-split')(ctx);
require('./routes/shipment-split')(app, ctx);
// Copying a shipment (C3): a repeat order as a new shipment, from C1's column-by-column copy.
ctx.shipmentCopy = require('./lib/shipment-copy')(ctx);
require('./routes/shipment-copy')(app, ctx);
// E-mails when the carrier answers a booking (C2): the office's switch, the shipment's recipients, sent from applyCarrierState.
ctx.bookingNotices = require('./lib/booking-notices')(ctx);
require('./routes/booking-notices')(app, ctx);
// The office split: payment terms (CPI) per charge category and each line's responsible office (§8.52).
ctx.officeSplit = require('./lib/office-split')(ctx);
require('./routes/payment-terms')(app, ctx);
require('./routes/arrival-notices')(app, ctx);
require('./routes/customers')(app, ctx);
require('./routes/contracts')(app, ctx);
require('./routes/charge-default-setups')(app, ctx);
require('./routes/gl-account-mappings')(app, ctx);
require('./routes/gl-export')(app, ctx);
require('./routes/fx-revaluation')(app, ctx);
require('./routes/customer-statements')(app, ctx);
require('./routes/shipment-ops')(app, ctx);
require('./routes/validation-issues')(app, ctx);
require('./routes/haulage-stops')(app, ctx);
require('./routes/facilities')(app, ctx);
require('./routes/carrier-invoices')(app, ctx);
require('./routes/quotes')(app, ctx);
require('./routes/spot-offers')(app, ctx);
require('./routes/margin-rules')(app, ctx);
require('./routes/opportunities')(app, ctx);
require('./routes/admin-reset')(app, ctx);
require('./routes/finance')(app, ctx);
require('./routes/reports')(app, ctx);
require('./routes/command-center')(app, ctx);
require('./routes/invoice-reason-codes')(app, ctx);
require('./routes/system')(app, ctx);
require('./routes/export')(app, ctx);
require('./routes/ai')(app, ctx);
require('./routes/share')(app, ctx);
require('./routes/offices')(app, ctx);
require('./routes/office-mail')(app, ctx);
require('./routes/carrier-integrations')(app, ctx);
require('./routes/carrier-extensions')(app, ctx);
require('./routes/cma-simulator')(app, ctx);
require('./routes/carrier-connections')(app, ctx);
require('./routes/document-distribution')(app, ctx);
require('./routes/organization')(app, ctx);
require('./routes/charge-codes')(app, ctx);
// The Charge Codes list (K1): seeded once on an empty table, then loaded, which refills SERVICE_CODE_MAP from it.
ctx.chargeCodes = require('./lib/charge-codes')(ctx);
schemaReadyPromise = schemaReadyPromise.then(() => ctx.chargeCodes.seed()).then(() => ctx.chargeCodes.reload())
  .catch(e => console.error("Charge Codes list:", e.message));
require('./routes/charge-code-list')(app, ctx);
// Whether a contract rate's service code is ocean freight (the contract price, lib/contract-price.js): OF / OCF, or any code the
// Charge Codes list names "Ocean Freight" (its aliases included, through SERVICE_CODE_MAP).
ctx.isOceanFreight = code => {
  const c = String(code || "").trim();
  return ["OF", "OCF"].includes(c.toUpperCase()) || c.toLowerCase() === "ocean freight" || (ctx.SERVICE_CODE_MAP?.[c] || ctx.SERVICE_CODE_MAP?.[c.toUpperCase()]) === "Ocean Freight";
};
// Reason codes (TKT-JD3KC8, §8.72): seeded once on an empty table.
ctx.reasonCodes = require('./lib/reason-codes')(ctx);
schemaReadyPromise = schemaReadyPromise.then(() => ctx.reasonCodes.seed()).catch(e => console.error("Reason codes:", e.message));
require('./routes/reason-codes')(app, ctx);
require('./routes/pack-types')(app, ctx);
require('./routes/document-templates')(app, ctx);
require('./routes/loop-codes')(app, ctx);
require('./routes/container-types')(app, ctx);
require('./routes/duty-rates')(app, ctx);
require('./routes/hs-codes')(app, ctx);
require('./routes/scheduled-reports')(app, ctx);
require('./routes/ais')(app, ctx);

// ─── Static frontend (production only) ─────────────────────────────────────────
// Local dev never hits this — Vite's own dev server (npm run client) serves the frontend and
// proxies /api + /ws to this process instead (vite.config.js). In production there's no Vite
// dev server running at all, so this process needs to serve the already-built dist/ itself.
// Registered after every /api/* route above, so an unmatched /api/* path still 404s normally
// instead of falling through to index.html.
if (process.env.NODE_ENV === "production") {
  const distDir = path.join(__dirname, "dist");
  app.use(express.static(distDir));
  // SPA fallback: any non-API, non-WS path (including a hard refresh on a hash route, or a
  // path Express's own router didn't match) gets index.html — the app's own client-side hash
  // routing takes it from there. Must be registered last.
  app.get(/^(?!\/api|\/ws).*/, (req, res) => res.sendFile(path.join(distDir, "index.html")));
}

// Crash-safety net, part 3: the actual Express error-handling middleware (4-arg signature is
// what tells Express this is one) — must be registered after every other app.use/get/post/etc.
// call to catch errors from all of them. Two cases:
//  - A malformed JSON body (e.g. a literal `null`, or truncated JSON) previously reached the
//    client as body-parser's raw HTML stack trace — full internal file paths, before auth was
//    even checked, on any route. Now a clean, consistent JSON 400.
//  - Anything forwarded here via wrapAsyncHandler (part 1) or a background job (part 2 handles
//    those instead) — an unexpected error the specific route didn't already turn into a clean
//    `err(res, ...)` response itself. Logged in full server-side; the client gets a generic
//    message, never the raw error/stack (which could leak internal file paths or query detail).
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error?.type === "entity.parse.failed" || error instanceof SyntaxError) {
    return res.status(400).json({ error: "Malformed request body — expected valid JSON" });
  }
  console.error(`Unhandled error on ${req.method} ${req.originalUrl}:`, error);
  res.status(error?.status || 500).json({ error: "Internal server error" });
});

// ─── WebSocket server ─────────────────────────────────────────────────────────

const httpServer = http.createServer(app);
const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

// shipmentSubs is pre-declared near portLanesMap above so route modules can receive it via ctx.

// The /ws endpoint has no auth at all (by design — it's a plain shipment-update fanout, not a
// place secrets flow through) and previously had no cap of any kind — a single client could open
// unlimited connections or flood "subscribe" frames with zero pushback. Two independent, cheap
// guards: a per-IP concurrent-connection cap (protects against a connection-exhaustion flood) and
// a per-connection message-rate cap (protects against a single open socket spamming frames).
const WS_MAX_CONN_PER_IP = Number(process.env.WS_MAX_CONN_PER_IP) || 20;
const WS_MSG_WINDOW_MS = 10_000;
const WS_MSG_RATE_MAX = Number(process.env.WS_MSG_RATE_MAX) || 30;
const wsConnCountByIp = new Map(); // ip -> open connection count

wss.on("connection", (ws, req) => {
  const ip = req.socket.remoteAddress || "unknown";
  if ((wsConnCountByIp.get(ip) || 0) >= WS_MAX_CONN_PER_IP) {
    ws.close(1013, "Too many connections from this address");
    return;
  }
  wsConnCountByIp.set(ip, (wsConnCountByIp.get(ip) || 0) + 1);

  let subscribedId = null;
  let msgCount = 0;
  let msgWindowStart = Date.now();

  ws.on("message", raw => {
    const now = Date.now();
    if (now - msgWindowStart > WS_MSG_WINDOW_MS) { msgWindowStart = now; msgCount = 0; }
    msgCount++;
    if (msgCount > WS_MSG_RATE_MAX) { ws.close(1013, "Message rate exceeded"); return; }
    try {
      const msg = JSON.parse(raw);
      if (msg.type === "subscribe" && msg.shipmentId) {
        subscribedId = msg.shipmentId;
        if (!shipmentSubs.has(subscribedId)) shipmentSubs.set(subscribedId, new Set());
        shipmentSubs.get(subscribedId).add(ws);
      }
    } catch { /* ignore malformed frames */ }
  });

  ws.on("close", () => {
    const remaining = (wsConnCountByIp.get(ip) || 1) - 1;
    if (remaining <= 0) wsConnCountByIp.delete(ip); else wsConnCountByIp.set(ip, remaining);
    if (subscribedId && shipmentSubs.has(subscribedId)) {
      const subs = shipmentSubs.get(subscribedId);
      subs.delete(ws);
      if (subs.size === 0) shipmentSubs.delete(subscribedId);
    }
  });
});

// Outbound AIS listener (TKT-ZFO2OM) — settings-gated (api_ais_enabled + a key), no-ops
// cleanly if unconfigured. Wrapped defensively so a bad config can never take the HTTP
// server down with it, same "fail soft" contract external integrations follow elsewhere.
schemaReadyPromise
  .then(() => ctx.restartAisListener())
  .catch(e => console.error("AIS listener bootstrap failed:", e.message));

// ─── Start ────────────────────────────────────────────────────────────────────
// Every schema/seed/bootstrap step chained onto schemaReadyPromise throughout this file (initial
// schema creation, account seeding, settings defaults, MDM backfills, carrier-booking backfill)
// must complete before the server starts accepting traffic — a request landing mid-bootstrap
// against a still-empty or partially-seeded database is worse than a slightly slower cold start.

const PORT = 3001;
schemaReadyPromise
  .then(() => httpServer.listen(PORT, () => {
    console.log(`⚓  CargoDesk API + WS running on http://localhost:${PORT}`);
    // In the background: an embedding endpoint can be slow or down, and the assistant's search falls back
    // to full-text meanwhile.
    ctx.assistantKnowledge.embedMissing()
      .then(r => { if (r.embedded) console.log(`Assistant knowledge: embedded ${r.embedded} passages with ${r.model}`); })
      .catch(e => console.warn("Assistant knowledge embeddings not filled:", e.message));
    // The SMDG terminal list, downloaded once on a fresh install (lib/facilities.js firstStartImport; never committed).
    ctx.facilities.firstStartImport().catch(e => console.warn("SMDG first-start download:", e.message));
  }))
  .catch(e => { console.error("Failed to initialize database:", e); process.exit(1); });
