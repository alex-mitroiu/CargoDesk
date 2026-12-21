/**
 * Shares the Cypress specs between CI's parallel Cypress jobs (2026-12-21).
 *
 * One Cypress job ran every spec in about 15 of its 20 minutes, so each new spec brought it closer to the limit.
 * The specs now run in parallel jobs, each on its own runner with its own empty database. This script decides which
 * specs each job runs: every spec under cypress/e2e lands in exactly one job, the longest first into whichever job has
 * the least so far, using the times in cypress/spec-timings.json. A spec with no recorded time (a new one) counts as the
 * median, so it still runs; refresh the times now and then so the jobs stay even.
 *
 * Usage:
 *   node scripts/cypress-shards.cjs <job> <jobs>        this job's specs (job counts from 1), comma-separated for
 *                                                       `cypress run --spec`
 *   node scripts/cypress-shards.cjs --plan <jobs>       every job's specs and its estimated time
 *   node scripts/cypress-shards.cjs --update <log> ...  refresh cypress/spec-timings.json from the "Run Finished" table of
 *                                                       one or more Cypress logs (a CI job log saved from GitHub, or a
 *                                                       local run); a spec in no log keeps its time, a deleted spec is dropped
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const E2E = path.join(ROOT, "cypress", "e2e");
const TIMINGS = path.join(ROOT, "cypress", "spec-timings.json");

/** Every spec Cypress would run (cypress.config.js's specPattern: every .cy.js under cypress/e2e), relative to cypress/e2e. */
function listSpecs(dir = E2E, prefix = "") {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listSpecs(path.join(dir, entry.name), rel));
    else if (entry.name.endsWith(".cy.js")) out.push(rel);
  }
  return out.sort();
}

function readTimings(file = TIMINGS) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")).seconds || {}; } catch { return {}; }
}

function median(values) {
  if (!values.length) return 1;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Splits specs into `jobs` groups: longest first, each into the group with the least time so far (the first such group
 * on a tie). Deterministic: the same specs and times always give the same groups. Each group's specs are returned in
 * alphabetical order, the order Cypress runs them in, so A_login and A_smoke still come first where they land.
 */
function shard(specs, seconds, jobs) {
  if (!Number.isInteger(jobs) || jobs < 1) throw new Error(`jobs must be a whole number from 1, got ${jobs}`);
  const known = specs.filter(s => Number.isFinite(seconds[s])).map(s => seconds[s]);
  const fallback = median(known);
  const timeOf = s => (Number.isFinite(seconds[s]) ? seconds[s] : fallback);
  const groups = Array.from({ length: jobs }, () => ({ specs: [], seconds: 0 }));
  const order = [...specs].sort((a, b) => timeOf(b) - timeOf(a) || a.localeCompare(b));
  for (const spec of order) {
    let target = groups[0];
    for (const g of groups) if (g.seconds < target.seconds) target = g;
    target.specs.push(spec);
    target.seconds += timeOf(spec);
  }
  for (const g of groups) g.specs.sort();
  return { groups, fallback, unknown: specs.filter(s => !Number.isFinite(seconds[s])) };
}

/** "881ms" → 0.881, "00:52" → 52, "1:02:03" → 3723; anything else → null. */
function parseDuration(text) {
  const ms = /^(\d+)ms$/.exec(text);
  if (ms) return Number(ms[1]) / 1000;
  if (!/^\d+(:\d{2}){1,2}$/.test(text)) return null;
  return text.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

/**
 * The spec times in a Cypress log's last "Run Finished" table: { "A_login.cy.js": 52, ... }. A log holding only the
 * table's rows (no heading) is read whole: a row (│ ✔ name.cy.js 00:52 …) appears nowhere else in Cypress's output.
 */
function parseRunTable(text) {
  const plain = text.replace(/\x1b\[[0-9;]*m/g, "");
  const at = Math.max(plain.lastIndexOf("(Run Finished)"), 0);
  const out = {};
  for (const line of plain.slice(at).split(/\r?\n/)) {
    const m = /│\s*[✔✖]\s+(\S+\.cy\.js)\s+(\S+)/.exec(line);
    if (!m) continue;
    const seconds = parseDuration(m[2]);
    if (seconds !== null) out[m[1]] = seconds;
  }
  return out;
}

function update(logs) {
  const stored = readTimings();
  const specs = listSpecs();
  const seconds = {};
  for (const s of specs) if (Number.isFinite(stored[s])) seconds[s] = stored[s];
  let read = 0;
  const strangers = new Set();
  for (const log of logs) {
    const found = parseRunTable(fs.readFileSync(log, "utf8"));
    for (const [spec, s] of Object.entries(found)) {
      if (!specs.includes(spec)) { strangers.add(spec); continue; }
      seconds[spec] = Math.round(s * 10) / 10;
      read++;
    }
  }
  const sorted = Object.fromEntries(Object.keys(seconds).sort().map(k => [k, seconds[k]]));
  const body = {
    note: "Seconds per Cypress spec, read by scripts/cypress-shards.cjs to share the specs evenly between CI's parallel Cypress jobs. Refresh with: node scripts/cypress-shards.cjs --update <Cypress log> ...",
    updated: new Date().toISOString().slice(0, 10),
    seconds: sorted,
  };
  fs.writeFileSync(TIMINGS, JSON.stringify(body, null, 2) + "\n");
  const missing = specs.filter(s => !(s in sorted));
  console.log(`${read} times read from ${logs.length} log(s); ${Object.keys(sorted).length} of ${specs.length} specs have a time`);
  if (missing.length) console.log(`no time yet (counted as the median): ${missing.join(", ")}`);
  if (strangers.size) console.log(`in a log but not in cypress/e2e (ignored): ${[...strangers].join(", ")}`);
}

function main(argv) {
  const fmt = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
  if (argv[0] === "--update") {
    if (argv.length < 2) throw new Error("--update needs at least one Cypress log");
    return update(argv.slice(1));
  }
  if (argv[0] === "--plan") {
    const jobs = Number(argv[1] || 2);
    const { groups, fallback, unknown } = shard(listSpecs(), readTimings(), jobs);
    groups.forEach((g, i) => console.log(`job ${i + 1} of ${jobs}: ${g.specs.length} specs, about ${fmt(g.seconds)}\n  ${g.specs.join("\n  ")}`));
    if (unknown.length) console.log(`no recorded time, counted as ${fmt(fallback)}: ${unknown.join(", ")}`);
    return;
  }
  const job = Number(argv[0]), jobs = Number(argv[1]);
  if (!Number.isInteger(job) || job < 1 || job > jobs) throw new Error(`usage: cypress-shards.cjs <job 1..jobs> <jobs> (got ${argv.join(" ")})`);
  const { groups } = shard(listSpecs(), readTimings(), jobs);
  process.stdout.write(groups[job - 1].specs.map(s => `cypress/e2e/${s}`).join(","));
}

if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(1); }
}

module.exports = { listSpecs, shard, parseDuration, parseRunTable, median };
