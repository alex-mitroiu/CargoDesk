"use strict";
// The archive database (2026-12-01, story TKT-CDKTEN). The user: "we archive the data after 90 days - this is in compliance with
// the US Data and Documents policy to store all the information forever. We could create a simple API that automatically handles
// this and stores things in an archive DB", then "if we have the archive DB we can also pull the historical information whenever
// we want, or when the users are in need to"; "forever it is". Decided as recommended: a database of its own beside the live
// one, in the same backups; only the carrier connection errors are archived for now (any other kind is its own decision, since
// archiving takes records away from the screens and reports that read them).
//
// Where: ARCHIVE_DATABASE_URL → a Postgres database (production); else an embedded pglite in pgdata-archive/ beside pgdata/ (the
// same one-process lock as lib/db.js). Opened on first use, closed with the server.
//
// One table, archived_records (kind, record_id, created_at, archived_at, data JSON), append-only: the API puts and reads, never
// changes or deletes. A record is removed from the live table only after its copy is read back here.
//
//   put(kind, records, { idOf, createdAtOf }) → { put }         idempotent (a record already archived is kept as it was)
//   get(kind, id) → record | null                                 the archived data, with archivedAt
//   find(kind, { where: { key: value }, limit }) → [record]       a few fields of the data (e.g. shipmentId), newest first
//   ids(kind, ids) → Set of the ids archived
//   move({ kind, table, idColumn, createdColumn, ageColumn?, olderThanDays, query }) → { moved, kept }   live → archive, in batches;
//       a record's age is its ageColumn (e.g. its last activity), else its createdColumn
//   close()

const fs = require("fs");
const path = require("path");

let backend = null;

function open() {
  if (backend) return backend;
  const url = process.env.ARCHIVE_DATABASE_URL;
  if (url) {
    const { Pool } = require("pg");
    const pool = new Pool({ connectionString: url });
    backend = { query: (sql, params) => pool.query(sql, params).then(r => r.rows), close: () => pool.end(), where: "ARCHIVE_DATABASE_URL" };
  } else {
    const { PGlite } = require("@electric-sql/pglite");
    const { acquirePgliteLock } = require("./db");
    const dataDir = process.env.ARCHIVE_DATA_DIR || path.join(__dirname, "..", "pgdata-archive");
    fs.mkdirSync(dataDir, { recursive: true });
    const lockPath = acquirePgliteLock(dataDir);
    const pglite = new PGlite(dataDir);
    backend = { query: (sql, params) => pglite.query(sql, params).then(r => r.rows),
      close: async () => { await pglite.close(); try { fs.unlinkSync(lockPath); } catch {} }, where: dataDir };
  }
  backend.ready = backend.query(`CREATE TABLE IF NOT EXISTS archived_records (
      kind        TEXT NOT NULL,
      record_id   TEXT NOT NULL,
      created_at  TEXT NOT NULL DEFAULT '',
      archived_at TEXT NOT NULL,
      data        TEXT NOT NULL,
      PRIMARY KEY (kind, record_id))`)
    .then(() => backend.query("CREATE INDEX IF NOT EXISTS idx_archived_records_created ON archived_records(kind, created_at)"));
  return backend;
}
async function q(sql, params = []) { const b = open(); await b.ready; return b.query(sql, params); }

async function put(kind, records, { idOf = r => r.id, createdAtOf = () => "" } = {}) {
  const now = new Date().toISOString();
  let n = 0;
  for (const r of records) {
    const rows = await q(`INSERT INTO archived_records (kind, record_id, created_at, archived_at, data) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (kind, record_id) DO NOTHING RETURNING record_id`, [kind, String(idOf(r)), String(createdAtOf(r) || ""), now, JSON.stringify(r)]);
    n += rows.length;
  }
  return { put: n };
}

const parse = row => { try { return { ...JSON.parse(row.data), archivedAt: row.archived_at }; } catch { return null; } };
async function get(kind, id) {
  const [row] = await q("SELECT data, archived_at FROM archived_records WHERE kind=$1 AND record_id=$2", [kind, String(id)]);
  return row ? parse(row) : null;
}
async function ids(kind, list) {
  if (!list.length) return new Set();
  const rows = await q(`SELECT record_id FROM archived_records WHERE kind=$1 AND record_id = ANY($2::text[])`, [kind, list.map(String)]);
  return new Set(rows.map(r => r.record_id));
}
// A field of the stored data equals a value; a small, explicit filter (the data is JSON text in both backends).
async function find(kind, { where = {}, limit = 50 } = {}) {
  const keys = Object.keys(where).filter(k => /^[a-z_]+$/i.test(k));
  const params = [kind];
  const cond = keys.map(k => { params.push(String(where[k])); return `(data::jsonb ->> '${k}') = $${params.length}`; });
  params.push(Math.min(500, Math.max(1, Number(limit) || 50)));
  const rows = await q(`SELECT data, archived_at FROM archived_records WHERE kind=$1 ${cond.length ? `AND ${cond.join(" AND ")}` : ""}
    ORDER BY created_at DESC LIMIT $${params.length}`, params);
  return rows.map(parse).filter(Boolean);
}

// Live → archive: the rows older than olderThanDays, copied, read back, then deleted from the live table. In batches of 200.
// A record's age runs from its ageColumn when given and set (a failure that keeps coming back is as old as its last try: the
// pre-release audit of 2026-12-03 found one archived while still recurring), else from its createdColumn.
async function move({ kind, table, idColumn, createdColumn, ageColumn = "", olderThanDays = 90, query }) {
  if (!/^[a-z_]+$/.test(table) || !/^[a-z_]+$/.test(idColumn) || !/^[a-z_]+$/.test(createdColumn) || (ageColumn && !/^[a-z_]+$/.test(ageColumn)))
    throw new Error("archive.move: bad table or column");
  const cutoff = new Date(Date.now() - Math.max(0, Number(olderThanDays)) * 86400000).toISOString();
  const age = ageColumn ? `COALESCE(NULLIF(${ageColumn}, ''), ${createdColumn})` : createdColumn;
  let moved = 0, kept = 0;
  for (let round = 0; round < 1000; round++) {
    const rows = await query(`SELECT * FROM ${table} WHERE ${age} <= $1 ORDER BY ${age} LIMIT 200`, [cutoff]);
    if (!rows.length) break;
    await put(kind, rows, { idOf: r => r[idColumn], createdAtOf: r => r[createdColumn] });
    const have = await ids(kind, rows.map(r => r[idColumn]));
    const done = rows.map(r => String(r[idColumn])).filter(id => have.has(id));
    kept += rows.length - done.length;
    if (done.length) await query(`DELETE FROM ${table} WHERE ${idColumn} = ANY($1::text[])`, [done]);
    moved += done.length;
    if (done.length < rows.length) break; // something wasn't archived: leave it live and stop
  }
  return { moved, kept, cutoff };
}

async function close() { if (backend) { const b = backend; backend = null; await b.close(); } }
const where = () => (backend ? backend.where : (process.env.ARCHIVE_DATABASE_URL ? "ARCHIVE_DATABASE_URL" : path.join(__dirname, "..", "pgdata-archive")));

module.exports = { put, get, ids, find, move, close, where };
