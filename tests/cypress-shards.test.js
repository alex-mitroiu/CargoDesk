/**
 * Sharing the Cypress specs between CI's parallel Cypress jobs (scripts/cypress-shards.cjs) — pure unit test, no server.
 *
 * The one thing that must never happen is a spec running in no job (it would silently stop being tested) or in two.
 * Also: the split is the same every time, roughly even, a new spec with no recorded time still runs, and the times are
 * read correctly from Cypress's "Run Finished" table, as GitHub's job log and a local run print it.
 *
 * Usage:
 *   node tests/cypress-shards.test.js
 */

const path = require("path");
const { execFileSync } = require("child_process");
const { listSpecs, shard, parseDuration, parseRunTable, median } = require("../scripts/cypress-shards.cjs");
const stored = require("../cypress/spec-timings.json").seconds;

let passed = 0, failed = 0;
function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}
const eq = (label, actual, expected) => assert(label, actual === expected, `got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);

console.log("\nDurations as Cypress prints them");
eq("881ms", parseDuration("881ms"), 0.881);
eq("00:52", parseDuration("00:52"), 52);
eq("01:12", parseDuration("01:12"), 72);
eq("1:02:03", parseDuration("1:02:03"), 3723);
eq("not a duration", parseDuration("-"), null);

console.log("\nThe Run Finished table");
const ESC = String.fromCharCode(27);
const ciLog = [
  "2026-12-11T19:28:12.5012450Z   Running:  A_login.cy.js                                                (1 of 3)",
  "2026-12-11T19:28:16.0386086Z   │ Spec Ran:     A_login.cy.js                                          │",
  `2026-12-11T19:44:24.1591126Z ${ESC}[0m  (${ESC}[4m${ESC}[1mRun Finished${ESC}[22m${ESC}[24m)${ESC}[0m`,
  `2026-12-11T19:44:24.1600000Z   │ ${ESC}[32m✔${ESC}[39m  A_login.cy.js                            00:52       31       31        -        -        - │`,
  "2026-12-11T19:44:24.1610000Z   │ ✔  A_smoke.cy.js                            881ms       20       20        -        -        - │",
  "2026-12-11T19:44:24.1620000Z   │ ✖  house-bl.cy.js                           01:15        6        5        1        -        - │",
  "2026-12-11T19:44:24.1630000Z     ✔  All specs passed!                        02:08       57       57        -        -        -  ",
].join("\r\n");
const ci = parseRunTable(ciLog);
eq("GitHub's job log: three specs", Object.keys(ci).length, 3);
eq("colour codes and timestamps stripped", ci["A_login.cy.js"], 52);
eq("milliseconds", ci["A_smoke.cy.js"], 0.881);
eq("a failed spec keeps its time", ci["house-bl.cy.js"], 75);
const rowsOnly = parseRunTable("  │ ✔  kanban.cy.js                             00:01       15       15        -        -        - │\n");
eq("a log of the rows only (no heading)", rowsOnly["kanban.cy.js"], 1);
eq("no table → nothing", Object.keys(parseRunTable("Running: x.cy.js")).length, 0);

console.log("\nThe split, on the repo's own specs and times");
const specs = listSpecs();
assert("cypress/e2e has specs", specs.length > 10, `${specs.length}`);
for (const jobs of [1, 2, 3, 4, 5]) {
  const { groups } = shard(specs, stored, jobs);
  const all = groups.flatMap(g => g.specs);
  assert(`${jobs} job(s): every spec in exactly one job`, all.length === specs.length && new Set(all).size === specs.length && specs.every(s => all.includes(s)),
    `${all.length} placed, ${new Set(all).size} distinct, ${specs.length} specs`);
}
const two = shard(specs, stored, 2).groups;
const again = shard(specs, stored, 2).groups;
assert("the same split every time", JSON.stringify(two) === JSON.stringify(again));
const longest = Math.max(...specs.map(s => stored[s] || 0));
const spread = Math.max(...two.map(g => g.seconds)) - Math.min(...two.map(g => g.seconds));
assert("the two jobs differ by less than the longest spec", spread <= longest, `spread ${spread}s, longest ${longest}s`);
assert("each job's specs in alphabetical order", two.every(g => g.specs.join() === [...g.specs].sort().join()));

console.log("\nNew specs and odd input");
const withNew = shard([...specs, "brand-new.cy.js"], stored, 2);
assert("a spec with no recorded time still runs", withNew.groups.some(g => g.specs.includes("brand-new.cy.js")));
eq("…and counts as the median", withNew.fallback, median(specs.filter(s => Number.isFinite(stored[s])).map(s => stored[s])));
eq("…and is listed as unknown", withNew.unknown.join(), "brand-new.cy.js");
const none = shard(["a.cy.js", "b.cy.js", "c.cy.js"], {}, 2);
eq("no times at all: still every spec placed", none.groups.flatMap(g => g.specs).length, 3);
let threw = false;
try { shard(specs, stored, 0); } catch { threw = true; }
assert("0 jobs is refused", threw);
eq("median of an even list", median([1, 2, 3, 10]), 2.5);

console.log("\nThe command CI runs");
const script = path.join(__dirname, "..", "scripts", "cypress-shards.cjs");
const fromCli = [1, 2].flatMap(job => execFileSync(process.execPath, [script, String(job), "2"], { encoding: "utf8" }).split(","));
assert("jobs 1 and 2 of 2 together list every spec once", fromCli.length === specs.length && specs.every(s => fromCli.includes(`cypress/e2e/${s}`)),
  `${fromCli.length} listed`);
let refused = false;
try { execFileSync(process.execPath, [script, "3", "2"], { stdio: "pipe" }); } catch { refused = true; }
assert("job 3 of 2 is refused", refused);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
