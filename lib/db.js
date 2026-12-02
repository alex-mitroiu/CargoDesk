"use strict";
// Dual-backend Postgres driver for the monolith itself — same shape as every extracted
// microservice's own lib/db.js (Postgres migration, see ARCHITECTURE.md §13). Real `pg` when
// DATABASE_URL is set (staging/production); an embedded @electric-sql/pglite instance otherwise,
// for local dev/test with no Postgres server available. Unlike a microservice, the monolith lives
// at the repo root, so pgdata/ sits at the root too rather than under services/<name>/.
const path = require("path");
const fs   = require("fs");
const { AsyncLocalStorage } = require("async_hooks");

let backend = null;

// Read-only requests (Epic TKT-IYOYA5): the AI Assistant reads CargoDesk's own API as the user, and those
// requests run inside runReadOnly() (server.js middleware, header X-CargoDesk-Agent: readonly). Every
// statement passes through query()/transaction() below, so this is the one place a write can be refused:
// a GET that writes as a side effect (cost lines do) fails instead of changing data. A plain SELECT, or
// a WITH … SELECT with no data-changing clause, passes. The header can only restrict whoever sends it.
const readOnlyContext = new AsyncLocalStorage();
const CHANGES_DATA = /\b(insert\s+into|update\s+[\w".]+\s+set|delete\s+from|merge\s+into|truncate|drop|alter|create|grant|revoke|copy)\b/i;
function assertReadable(sql) {
  if (!readOnlyContext.getStore()) return;
  const s = String(sql);
  const readOnly = (/^\s*(select|with)\b/i.test(s) && !CHANGES_DATA.test(s)) || /^\s*(begin|commit|rollback)\b/i.test(s);
  if (!readOnly) {
    const e = new Error("This request can only read data: a change was refused");
    e.status = 403;
    e.code = "READ_ONLY";
    throw e;
  }
}
const runReadOnly = fn => readOnlyContext.run(true, fn);
const isReadOnly = () => !!readOnlyContext.getStore();

// pglite tolerates exactly ONE process holding pgdata/ open at a time — a second process (a
// stray script, a second `npm run server`, anything) opening its own PGlite instance against the
// same directory silently corrupts the WAL, with no error at the time; the corruption only
// surfaces later, on the NEXT restart, as an opaque WASM RuntimeError: Aborted() with no clue
// pointing back to the actual cause (confirmed via a live repro — this is the real bug behind a
// customer-reported crash, 2026-09-04). Real Postgres (DATABASE_URL set) needs none of this — it
// already handles concurrent connections itself — so this lock only exists on the pglite path.
function acquirePgliteLock(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const lockPath = path.join(dataDir, ".cargodesk.lock");
  try {
    const fd = fs.openSync(lockPath, "wx");
    fs.writeSync(fd, String(process.pid));
    fs.closeSync(fd);
    return lockPath;
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    // A lock file already exists — check whether the process that created it is actually still
    // alive. `process.kill(pid, 0)` sends no signal, it's a pure liveness probe (works the same
    // on Windows via Node's own polyfill): throws ESRCH if that process is gone, meaning this is
    // just a stale lock a crashed process never cleaned up, not a real live conflict.
    const heldByPid = Number(fs.readFileSync(lockPath, "utf8").trim());
    // A lock that names OUR OWN pid can only be a leftover: this function runs once, at startup, before
    // this process has taken anything, so it cannot already be the holder. That is not a corner case in a
    // container, where the server is always PID 1 — a hard stop (`docker kill`, an OOM kill, a crash
    // followed by `restart: unless-stopped`, which reuses the same writable layer) leaves a lock that
    // says "1", and the probe below would then find PID 1 alive (itself) and refuse to start, forever.
    let stillAlive = heldByPid !== process.pid;
    if (stillAlive) { try { process.kill(heldByPid, 0); } catch { stillAlive = false; } }
    if (stillAlive) {
      throw new Error(
        `Another process (pid ${heldByPid}) already has this database open at ${dataDir} — ` +
        `pglite only tolerates one connection at a time. Stop that process first (the server's ` +
        `own graceful-shutdown route, not a force-kill, if it's the server), then try again. ` +
        `Running two processes against this data directory at once WILL silently corrupt it.`
      );
    }
    // Stale — reclaim it and retry once.
    fs.unlinkSync(lockPath);
    return acquirePgliteLock(dataDir);
  }
}

function createBackend() {
  const connectionString = process.env.DATABASE_URL;
  if (connectionString) {
    const { Pool } = require("pg");
    const pool = new Pool({ connectionString });
    return {
      query: (sql, params) => pool.query(sql, params),
      connect: () => pool.connect(),
      close: () => pool.end(),
    };
  }
  const { PGlite } = require("@electric-sql/pglite");
  const dataDir = path.join(__dirname, "..", "pgdata");
  const lockPath = acquirePgliteLock(dataDir);
  const pglite = new PGlite(dataDir);
  return {
    query: (sql, params) => pglite.query(sql, params),
    connect: async () => ({
      query: (sql, params) => pglite.query(sql, params),
      release: () => {},
    }),
    // pglite's on-disk WAL is only safe to reopen after a clean close() — a force-killed process
    // (SIGKILL, or Windows `taskkill /F` against a detached process, which has no gentler option)
    // can leave it in a "PANIC: could not locate a valid checkpoint record" state that pglite
    // itself cannot recover from (confirmed directly; real Postgres's pg_resetwal can repair it,
    // pglite has no equivalent tool). Always route shutdown through here — see the SIGINT/SIGTERM
    // handlers in server.js — rather than ever relying on a forceful kill.
    close: async () => {
      await pglite.close();
      try { fs.unlinkSync(lockPath); } catch {}
    },
  };
}

function getBackend() {
  if (!backend) backend = createBackend();
  return backend;
}

async function query(sql, params = []) {
  assertReadable(sql);
  const { rows } = await getBackend().query(sql, params);
  return rows;
}

async function transaction(fn) {
  const client = await getBackend().connect();
  try {
    await client.query("BEGIN");
    const result = await fn({ query: (sql, params = []) => { assertReadable(sql); return client.query(sql, params).then(r => r.rows); } });
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// Graceful shutdown — see createBackend()'s pglite branch for why this matters: an unclean stop
// can corrupt pglite's WAL beyond its own ability to recover. No-op if the backend was never
// actually initialized (e.g. the process is exiting before its first query).
async function close() {
  if (backend?.close) await backend.close();
}

// acquirePgliteLock: lib/archive.js takes the same lock on its own pgdata-archive/ (2026-12-01).
module.exports = { query, transaction, close, runReadOnly, isReadOnly, acquirePgliteLock };
