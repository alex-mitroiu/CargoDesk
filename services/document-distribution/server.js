"use strict";
const express = require("express");
// This service has no multi-statement write blocks (confirmed — no BEGIN/COMMIT anywhere in the
// original SQLite version), so only `query` is needed here; `transaction` is exported by
// lib/db.js for services that do need it.
const { query } = require("./lib/db");
const { registerChannel, distribute } = require("./lib/channels");
const { isUrlSafe, sendWebhook } = require("./lib/webhookSender");
const { readSecret } = require("./lib/dockerSecret");

const PORT = process.env.DISTRIBUTION_SERVICE_PORT || 3002;
const SERVICE_SECRET_DEV_DEFAULT = "cargoDesk-dev-distribution-secret-do-not-use-in-prod";
const SERVICE_SECRET = readSecret("DISTRIBUTION_SERVICE_SECRET", SERVICE_SECRET_DEV_DEFAULT);
if (SERVICE_SECRET === SERVICE_SECRET_DEV_DEFAULT)
  console.warn("⚠  DISTRIBUTION_SERVICE_SECRET not set (checked DISTRIBUTION_SERVICE_SECRET_FILE, then DISTRIBUTION_SERVICE_SECRET) — using insecure dev default. Set it (and the same value in the monolith's env) before deploying.");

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

// Postgres DDL (Phase 0 of the CargoDesk Postgres migration) — no PRAGMA needed, Postgres's own
// MVCC covers what journal_mode=WAL opted into under SQLite. is_active is a real BOOLEAN now
// instead of the 0/1 idiom SQLite required; every read/write of it below returns/accepts a plain
// JS boolean, no !!/? 1 : 0 conversion needed anymore. Dates stay TEXT (ISO-8601 strings) for this
// phase — the app already treats them as plain strings everywhere, and giving them a real
// TIMESTAMP type is a separate, later, non-blocking cleanup.
async function initSchema() {
  await query(`
    CREATE TABLE IF NOT EXISTS webhook_configs (
      id           TEXT PRIMARY KEY,
      scope_id     TEXT NOT NULL UNIQUE,
      webhook_url  TEXT NOT NULL DEFAULT '',
      secret       TEXT NOT NULL DEFAULT '',
      is_active    BOOLEAN NOT NULL DEFAULT TRUE,
      created_at   TEXT NOT NULL,
      updated_at   TEXT NOT NULL
    )
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS edi_transmittals (
      id              TEXT PRIMARY KEY,
      shipment_id     TEXT NOT NULL,
      document_id     TEXT NOT NULL,
      doc_type        TEXT DEFAULT '',
      filename        TEXT DEFAULT '',
      size_bytes      INTEGER DEFAULT 0,
      checksum        TEXT DEFAULT '',
      recipient_code  TEXT DEFAULT '',
      recipient_label TEXT DEFAULT '',
      status          TEXT NOT NULL DEFAULT 'sent',
      created_at      TEXT NOT NULL
    )
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id           TEXT PRIMARY KEY,
      shipment_id  TEXT NOT NULL,
      document_id  TEXT NOT NULL,
      scope_id     TEXT NOT NULL,
      webhook_url  TEXT NOT NULL,
      status       TEXT NOT NULL,
      http_status  INTEGER,
      error        TEXT DEFAULT '',
      payload      TEXT NOT NULL,
      created_at   TEXT NOT NULL
    )
  `);
}

// Public liveness check — no secret required, mirrors the monolith's own GET /api/health.
app.get("/health", (req, res) => ok(res, { status: "ok", service: "document-distribution", uptime: process.uptime() }));

// Everything else under /internal/* requires the shared service-to-service secret. This service
// is never called from the browser — only from the monolith's own route handlers.
app.use("/internal", (req, res, next) => {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (token !== SERVICE_SECRET) return err(res, "Unauthorized", 401);
  next();
});

// ─── Webhook config CRUD (per opaque scope id — the monolith's office id, never validated here) ──

app.get("/internal/webhook-configs/:scopeId", async (req, res) => {
  const [row] = await query("SELECT * FROM webhook_configs WHERE scope_id=$1", [req.params.scopeId]);
  // isActive defaults true for a never-configured scope, matching office_mail_settings'
  // own DEFAULT_SETTINGS convention (routes/office-mail.js) — found live via CDP verification:
  // the frontend form always sends an explicit isActive value seeded from this GET response, so
  // defaulting false here meant a brand-new webhook silently saved as inactive even though the
  // PUT route's own isActive=true default (line below) was never actually reachable in practice.
  if (!row) return ok(res, { scopeId: req.params.scopeId, webhookUrl: "", isActive: true, hasSecret: false });
  ok(res, { scopeId: row.scope_id, webhookUrl: row.webhook_url, isActive: row.is_active, hasSecret: !!row.secret });
});

app.put("/internal/webhook-configs/:scopeId", async (req, res) => {
  const { webhookUrl = "", secret, isActive = true } = req.body || {};
  if (webhookUrl && !isUrlSafe(webhookUrl)) return err(res, "Webhook URL must be https and not point at a private/internal address");
  const [existing] = await query("SELECT * FROM webhook_configs WHERE scope_id=$1", [req.params.scopeId]);
  const now = new Date().toISOString();
  const finalSecret = secret != null && secret !== "" ? secret : (existing?.secret || "");
  if (existing) {
    await query("UPDATE webhook_configs SET webhook_url=$1, secret=$2, is_active=$3, updated_at=$4 WHERE scope_id=$5",
      [webhookUrl, finalSecret, isActive, now, req.params.scopeId]);
  } else {
    await query("INSERT INTO webhook_configs (id, scope_id, webhook_url, secret, is_active, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [`WHC-${uid()}`, req.params.scopeId, webhookUrl, finalSecret, isActive, now, now]);
  }
  const [row] = await query("SELECT * FROM webhook_configs WHERE scope_id=$1", [req.params.scopeId]);
  ok(res, { scopeId: row.scope_id, webhookUrl: row.webhook_url, isActive: row.is_active, hasSecret: !!row.secret });
});

app.post("/internal/webhook-configs/:scopeId/test", async (req, res) => {
  const { webhookUrl, secret } = req.body || {};
  if (!webhookUrl) return err(res, "webhookUrl is required");
  if (!isUrlSafe(webhookUrl)) return err(res, "Webhook URL must be https and not point at a private/internal address");
  try {
    const result = await sendWebhook(webhookUrl, { event: "test", scopeId: req.params.scopeId, timestamp: new Date().toISOString() }, secret || "");
    if (!result.ok) return err(res, `Receiver responded with HTTP ${result.httpStatus}`, 502);
    ok(res, { sent: true, httpStatus: result.httpStatus });
  } catch (e) { err(res, e.message, 502); }
});

// ─── Channel handlers ──────────────────────────────────────────────────────────────────────────

registerChannel("edi", async ({ shipmentId, documentId, docType, filename, sizeBytes, checksum, recipientCode, recipientLabel }) => {
  const id = `EDIT-${uid()}`;
  const createdAt = new Date().toISOString();
  await query(`INSERT INTO edi_transmittals
    (id, shipment_id, document_id, doc_type, filename, size_bytes, checksum, recipient_code, recipient_label, status, created_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [id, shipmentId, documentId, docType || "", filename || "", sizeBytes || 0, checksum || "", recipientCode || "", recipientLabel || "", "sent", createdAt]);
  return { transmittalId: id, status: "sent", sentAt: createdAt };
});

registerChannel("webhook", async ({ shipmentId, documentId, docType, filename, scopeId, downloadUrl }) => {
  const [config] = await query("SELECT * FROM webhook_configs WHERE scope_id=$1 AND is_active=true", [scopeId]);
  if (!config || !config.webhook_url) {
    const e = new Error("No active webhook configured for this office");
    e.status = 400;
    throw e;
  }
  const payload = { event: "document.distributed", documentId, docType, filename, shipmentId, downloadUrl, timestamp: new Date().toISOString() };
  const id = `WHD-${uid()}`;
  const createdAt = new Date().toISOString();

  // Exactly one INSERT regardless of outcome — network-level failures (sendWebhook itself
  // throwing: DNS, timeout) and HTTP-level failures (a reachable receiver returning non-2xx)
  // both fall through to the same single write below, rather than each having their own INSERT
  // (the original version double-inserted the same id on an HTTP-level failure, since it wrote
  // once inside the try block and then again after re-throwing into the catch — a real bug
  // caught live via manual verification, surfacing as a UNIQUE constraint violation).
  let status, httpStatus = null, errorMsg = "";
  try {
    const result = await sendWebhook(config.webhook_url, payload, config.secret);
    status = result.ok ? "sent" : "failed";
    httpStatus = result.httpStatus;
    if (!result.ok) errorMsg = `Receiver responded with HTTP ${result.httpStatus}`;
  } catch (e) {
    status = "failed";
    errorMsg = e.message;
  }
  await query(`INSERT INTO webhook_deliveries
    (id, shipment_id, document_id, scope_id, webhook_url, status, http_status, error, payload, created_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [id, shipmentId, documentId, scopeId, config.webhook_url, status, httpStatus, errorMsg, JSON.stringify(payload), createdAt]);

  if (status === "failed") { const e = new Error(errorMsg || "Webhook delivery failed"); e.status = 502; throw e; }
  return { deliveryId: id, status: "sent", httpStatus };
});

app.post("/internal/distribute/edi", async (req, res) => {
  const { shipmentId, documentId, docType, filename, sizeBytes, checksum, recipientCode, recipientLabel } = req.body || {};
  if (!shipmentId || !documentId) return err(res, "shipmentId and documentId are required");
  if (!recipientCode) return err(res, "recipientCode is required");
  try {
    const result = await distribute("edi", { shipmentId, documentId, docType, filename, sizeBytes, checksum, recipientCode, recipientLabel });
    ok(res, result, 201);
  } catch (e) { err(res, e.message, e.status || 500); }
});

app.post("/internal/distribute/webhook", async (req, res) => {
  const { shipmentId, documentId, docType, filename, scopeId, downloadUrl } = req.body || {};
  if (!shipmentId || !documentId || !scopeId) return err(res, "shipmentId, documentId, and scopeId are required");
  try {
    const result = await distribute("webhook", { shipmentId, documentId, docType, filename, scopeId, downloadUrl });
    ok(res, result, 201);
  } catch (e) { err(res, e.message, e.status || 502); }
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
    .then(() => devStop.server = app.listen(PORT, () => console.log(`📦  Document Distribution Service running on http://localhost:${PORT}`)))
    .catch(e => { console.error("Failed to initialize database schema:", e); process.exit(1); });
}

module.exports = { app, initSchema };
