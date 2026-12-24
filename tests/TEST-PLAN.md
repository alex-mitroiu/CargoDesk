# CargoDesk — QA Test Plan
**Version:** v0.26.0 "Meridian II"
**Date:** 2026-07-09
**Author:** QA Engineering (Claude Code)
**Server Under Test:** http://localhost:3001 (Express + node:sqlite)
**Frontend Under Test:** http://localhost:5173 (React 18 + Vite)
**Last updated:** 2026-11-02. §0 describes the suite as it is today. §1–§9 are the original v0.26.0
plan, kept for history: it describes node:sqlite and 3 suites, long since replaced.

---

## 0. The test suite today (2026-12-21)

Three layers, all automated. Every feature ships with tests in each layer it touches; the new
behaviour of an epic is described in its ARCHITECTURE.md §8 section, with the test files named there.

| Layer | Where | How many | Run with |
|---|---|---|---|
| Backend API tests | `tests/*.test.js` (plain Node, `fetch` against the running monolith) | 176 files: 168 in the `npm test` chain (`sso-enforce-exclusive` last of the ones that use the server: it switches SSO-only sign-in on and off; `cypress-shards` after it needs none), 8 in the per-service `test:*` scripts. CI starts the monolith and all seven services and runs the chain, then every service's suite and its monolith-side toggle (since 2026-12-21, TKT-F13Z84). `screening-service-toggle` uses a synced sanctions entry when there is one, and on an empty list imports its own | `npm test`, or one file: `node tests/<name>.test.js` |
| Microservice tests | `services/*/tests/*.test.js` | 11 files (all run on CI) | `npm run test:contract-service`, `test:mdm-service`, `test:kanban-service`, `test:customer-service`, `test:screening-service`, `test:distribution-service` |
| Frontend unit tests | `src/**/*.test.js(x)` (Vitest + Testing Library) | 88 files, 872 tests | `npm run test:frontend` |
| Browser tests | `cypress/e2e/*.cy.js` | 50 specs, 352 tests | `npx cypress run` (from this VS Code shell: `env -u ELECTRON_RUN_AS_NODE npx cypress run`), one run over every spec (step 4). CI runs them in two parallel jobs, each on an empty database: `scripts/cypress-shards.cjs` shares them out (see "Cypress on CI" below) |

**How to run a full pass**
1. Start the stack (`npm run dev`), or restart only the monolith. Stop it with
   `POST /internal/dev/shutdown`, never a force-kill: that once corrupted pglite.
2. Start the monolith with CI's rate limits, or the login limiter runs out partway through:
   `LOGIN_RATE_MAX=1000 DOC_ACTION_RATE_MAX=500 EXPORT_RATE_MAX=200 AI_EXTRACT_RATE_MAX=200 AI_CHAT_RATE_MAX=200`.
3. Run the backend files one at a time and read each result. `npm test` is a `&&` chain that stops
   silently at the first failing file, so its final tally can hide every file after it.
4. Run Vitest, then Cypress against :5173, with a time limit on the run: a spec that hangs would otherwise go
   unnoticed. Chrome/Edge 158 need Cypress 15.21.2 or later: with 15.21.0 a run with several specs crashed when it
   moved to the second ("* is not a valid URL", cypress-io/cypress#35195), which is why runs from 2026-11-21 to
   2026-12-02 went one spec at a time.

**Cypress on CI (since 2026-12-21)**
- The specs run in two parallel jobs, each on its own runner with its own empty database. One job ran all 50 specs in about 15
  of its 20 minutes (CI #151), and each new spec took it closer to the limit. `scripts/cypress-shards.cjs <job> <jobs>` gives
  each job its specs: every spec in exactly one job, longest first into the lighter job, from the times in
  `cypress/spec-timings.json`. A new spec with no time yet runs too, counted as the median.
- A spec must pass on an empty database on its own; it may run in the other job from the specs it used to follow.
- `node scripts/cypress-shards.cjs --plan 2` shows the split. Refresh the times now and then from a run's logs (a CI job log saved
  from GitHub, or a local run): `node scripts/cypress-shards.cjs --update <log>…`. More jobs: add a number to the `shard` list in
  `ci.yml`.
- The jobs test the built app, not the dev server: `npm run build` with NODE_ENV=production (the job's NODE_ENV=test would give
  React's development build), served by `vite preview --port 5173`, which has the same `/api` pipe as the dev server
  (vite.config.js `configurePreviewServer`). Measured on the CI replica the same evening: all 50 specs, 352/352 either way,
  9 min 43 s against the build and 13 min 35 s against the dev server (A_login 13 s against 41 s; every test loads the page,
  and the dev server sends it as hundreds of separate modules). A spec must pass against both: locally it still runs against
  `npm run dev`, where React StrictMode fetches twice.
- The Run Cypress step has its own 17-minute limit under the job's 20, so a run that hangs fails there and still uploads its
  screenshots; the job's own limit would cancel the job and skip that step.
- `tests/cypress-shards.test.js` (in `npm test`) checks that every spec lands in exactly one job, for one to five jobs.

**Test data rules**
- Every test that creates a shipment provisions its own offices (`ensureOffices()`):
  `tests/helpers/offices.mjs` for backend tests, `cypress/support/offices.js` for Cypress.
- Payloads use realistic, complete shipments: parties, Incoterm, POL/POD, ETD/ETA, commodity and
  real containers.
- Rows that change what other records are offered must be removed after the test: Lane Steering
  lines, space configurations, margin rules and carrier office coverage (on a carrier code of the test's own). Date them clear of real data
  (the steering tests use 2028).
- A confirmed booking comes only from the carrier. Give the shipment containers, a SEA leg, an ETD
  and a contract number or carrier quote reference (`contractRef`; a DCSA booking names exactly one),
  send the request, then act as the built-in DCSA carrier (`tests/helpers/dcsa-sim.mjs`).
- Shipping Instructions and VGM go to the carrier too (since 2026-10-27): Shipping Instructions need a
  confirmed booking, sealed containers and a legal entity with an email or phone; VGM needs a weight and
  a Method.
- The carrier's Master B/L, Track & Trace events and vessel times (since 2026-10-28) come from the built-in
  carrier too, which persists vessel calls and events between runs: give each run its own voyage numbers,
  as `tests/dcsa-documents-events.test.js` does, or an earlier run's ACTUAL time outranks this run's estimate.
- A House B/L is issued only by a complete legal entity (since 2026-10-29: a SCAC and a street address).
  Provision one for the export office: `ensureIssuingEntity` in `tests/helpers/house-bl.mjs` (called by
  `readyHouseBlShipment`), and its twin in `cypress/e2e/house-bl.cy.js`. Voiding an issued House B/L needs an
  admin and no originals out.
- A dangerous goods booking needs every DG container's UN number, proper shipping name, class and weight, and
  a shipper with its own DG emergency contact (`dgEmergencyContact` on the customer); there is no fallback.
- A shipment holding an issued House B/L can't be deleted (cancel it): such a test leaves its shipment behind.
- A spec that clicks through the page's own `window.confirm` stubs it on the page:
  `cy.window().then(win => cy.stub(win, "confirm").returns(true))`. Since Edge 158, Cypress's `window:confirm` answer
  no longer reaches it, and the open dialog hangs the browser for good (`spot-offers.cy.js`, 2026-11-21).
- The demo carrier's own API (`/dcsa-sim/*`) needs its token: read `accessToken` from
  `GET /api/dcsa-simulator/status` as admin and send it as the Bearer token.
- **No fixed date may lie ahead of today (TKT-WZ9QM1, 2026-12-03).** A fixed date in the past stays past, so it is fine.
  A fixed future date rots once today passes it: a contract it ends is expired by the hourly sweep, can't be published
  and no longer matches. Work it out when the test runs instead: `inDays(n)` for a day near today; `VALID_TO` (the
  start or end of the year after next) for a validity end; and for a scenario written in a future year, `scenarioDay("2028-03-08")`,
  which moves it to the same ISO week and weekday of a year still ahead. That keeps weekly space and week numbers
  as written (`where-to-book.test.js`). Check a change by running the suite with the clock moved forward on a scratch
  database: `FAKE_CLOCK_OFFSET_DAYS=n NODE_OPTIONS="--require ./tests/helpers/fake-clock.cjs"` on both `npm run dev`
  and `npm test` moves `Date` for the server, the services and the tests alike (pglite's `now()` follows).

**2026-12-08, C1 phase 2, putting a part back (unreleased, no full run yet):** on the CI replica, `shipment-put-back` 27/27 (new, against the built-in DCSA carrier; it found that a put-back after a split whose amendment was never sent got "nothing changed" from Send update and failed), `shipment-split` 37/37, and every suite that sends a booking update or reads carrier answers after Send update moved into `ctx.sendBookingUpdate` and the put-back hook joined `applyCarrierState`: `carrier-booking-fixes` 83/83, `carrier-connection-errors` 28/28, `cmacgm-connector` 87/87, `dcsa-booking-states` 15/15, `dcsa-documents-events` 63/63, `dcsa-lifecycle` 35/35, `dcsa-simulator` 26/26, `main-vessel-carrier-changes` 41/41, `release-audit-0919` 25/25, `booking-carrier-answers` 23/23, `booking-escalations` 40/40, `booking-escalation-book` 23/23; Vitest `PutBackModal` 4/4 (new); Edge pass on the replica (TC-139; the dialog was portaled after it opened clipped under the header).

**2026-12-08, C2, e-mails when the carrier answers a booking (unreleased, no full run yet):** on the CI replica, `booking-notices` 50/50 (new; a fake SMTP server in the test process, the built-in DCSA carrier: confirm with the BC01 attached and the Cc, rejected, the office's answer filter, update asked, partly confirmed, cancellation confirmed, office off, no address, the mail server down), and every suite whose carrier answers now pass the new hook at the end of `applyCarrierState`: `booking-carrier-answers` 23/23, `booking-escalation-book` 23/23, `booking-escalations` 40/40, `carrier-booking-fixes` 83/83, `carrier-connection-errors` 28/28, `cmacgm-connector` 87/87, `dcsa-booking-states` 15/15, `dcsa-documents-events` 63/63, `dcsa-lifecycle` 35/35, `dcsa-simulator` 26/26, `main-vessel-carrier-changes` 41/41, `office-mail` 31/31, `release-audit-0919` 25/25, `shipment-put-back` 27/27, `shipment-split` 37/37; Vitest `BookingNoticesFold` 7/7 (new), `bookingConfirmation.parity` 3/3 (new: the server's BC01 copy prints what the browser prints).

**2026-12-08, C3, copying a shipment (unreleased, no full run yet):** on the CI replica, `shipment-copy` 61/61 (new: what a copy leaves behind, the dialog's groups, one copy in full, three without containers or services, the refusals, an ended contract, a Completed original, a split part, a shipment that breaks the rules), `shipment-split` 37/37, `shipment-status-lock` 53/53 ("copy" joined the open sections), `shipment-transfer` 41/41, `shipment-crud` 35/35; Vitest `CopyShipmentModal` 5/5 (new), `ShipmentHeaderBar` 19/19. Found on the way: `shipment-put-back` failed 25/27 every time once C2's hook changed the timing: two carrier notifications applied at once both passed the out-of-order check, and a late 'amendment received' overwrote the 'amendment confirmed' a put-back was waiting for. Fixed in routes/carrier-webhooks.js (one notification at a time per booking, the check on a fresh read); after it, shipment-put-back 27/27 (twice in one run, first and last) and every suite that applies carrier notifications unchanged: carrier-booking-fixes 83/83, dcsa-booking-states 15/15, dcsa-lifecycle 35/35, booking-carrier-answers 23/23, dcsa-simulator 26/26, booking-escalations 40/40, booking-escalation-book 23/23, main-vessel-carrier-changes 41/41, dcsa-documents-events 63/63, carrier-connection-errors 28/28, cmacgm-connector 87/87, release-audit-0919 25/25, booking-notices 50/50.

**2026-12-08, C2's seventh answer (the user: "only if the user opts for it"):** a carrier changing a confirmed booking e-mails only an office that ticked it. On the CI replica `booking-notices` 56/56 (a roll sends nothing with the six usual answers on, then "Booking changed by the carrier" once ticked), `carrier-booking-fixes` 83/83, `main-vessel-carrier-changes` 41/41, `booking-escalations` 40/40, `dcsa-simulator` 26/26, `shipment-put-back` 27/27; Vitest `BookingNoticesFold` 7/7; Edge pass (the seventh switch stays off when the office is switched on).

**2026-12-09/11, K1, the Charge Codes list (unreleased, no full run yet):** on the CI replica 63 of 64 files of the K1 set: `charge-codes` 58/58 (new: lines named before the list imported from a QA export, every block, one correction at a time, the GL hold, the carriers' codes; the check split per page, buy lines on Cost Entry and sell lines on Invoice Entry), and unchanged after the alias renames in their own data: billing-performance 82, carrier-booking 170, carrier-booking-fixes 83, charge-default-setups 33, cost-lines-lifecycle 39, customer-statements 73, freight-audit-payment 27, gl-export 33, invoice-reversal 20, office-side-permissions 52, office-split 48, quoting-rfq 66, rate-reconciliation 53, receivables-gross 29, shipment-copy 61, shipment-transfer 41, validation-check 13, vat-handling 43 and the rest of the list. The one failure, `customer-service-toggle`, needs the Customer Service on 3008, which the replica runner doesn't start ("Customer Service is unreachable"), as before K1. Vitest: all 81 files, 783 tests (new: `CostLineForm` 8, `MdmChargeCodeListPage` 5, `chargeCodes.parity` 4). Edge pass on the replica, no page errors or 404s: Cost Entry in Next flags THC and DOC (suggestion picked, no Post), Correct makes THC Origin THC; the picker refuses OFR with "Use Ocean Freight"; Invoice Entry flags OFR (on an FR01) and an unknown name; Charge Codes' Names to correct opens a row in place and its link lands on the shipment's Invoice Entry. Found on the way: the replica's `node_modules` junction had vanished (the first run stopped at "Cannot find module 'express'"); recreated.
**2026-12-08, splitting a shipment, C1 phase 1 (unreleased, no full run yet):** on the CI replica, `shipment-split` 37/37 (new; it found that the carrier sailing search answered from the catalog alone, which held the shipment's own sailing: `carrierSailings` all), and the files its changes touch: `schedules` 53/53 (the sailing save moved into `ctx.saveSailingFor`), `booking-escalations` 40/40, `booking-escalation-book` 23/23 (`replaceSeaLegs` exported), `lane-steering` 27/27, `where-to-book` 23/23, `shipment-transfer` 41/41 (the split columns cleared on import), `shipment-crud` 35/35, `validation-shipment` 32/32, `contract-removed` 21/21; Vitest `SplitShipmentModal` 4/4 (new), `bookingBanner` 10/10, `CarrierConnectionScreens` 9/9, `SchedulesParts` 31/31; Edge pass on the replica (TC-138).
**2026-12-06, validation phase 2b and the 0.91.12 audit's R6/R7 (unreleased, no full run yet):** on the CI replica (empty database), every file the change touches: `contract-removed` 21/21 (new), `quoting-rfq` 66/66, `office-resolution` 38/38, `incoterm-principal` 20/20, `opportunities` 69/69, `spot-offers` 53/53, `spot-offers-carrier` 41/41, `booking-escalation-book` 23/23 (it found the re-instruction bug, fixed), `booking-escalations` 40/40, `booking-escalation-roles` 18/18, `booking-carrier-answers` 23/23, `lane-steering` 27/27, `validation-shipment` 32/32, `validation-check` 13/13, `pending-revalidation` 19/19, `schedules` 53/53, `test-tools-scope` 8/8 (new, R6); Vitest `ConvertQuoteModal` 5/5 (new), `SchedulesParts` 31/31; Edge pass on the replica, dark and light (TC-136, TC-137).
**2026-12-24, the pre-release audit of 0.91.25 (TKT-MKZ0B4) and v0.91.25 "Husbandry":** six findings fixed; `release-audit-0925`
19/19 (new, in the chain), `bookingBanner` +1. The release run: backend 190/190 in CI's order, Vitest 945/945, Cypress 200/200 + 157/157
on the built app. Details: SYSTEM-TEST-RESULTS.md.
**2026-12-23/24, Line agents under Suppliers, desks and booking by e-mail (released in v0.91.25, ARCHITECTURE.md §8.77, TC-152):** one profile
per agency and carrier with six desks, coverage on the profile, the carrier's profile read-only; booking by e-mail when a carrier has no
DCSA connection; the dispute and release e-mails; 69 test agent customers deleted. Backend `line-agents` 27/27 and `booking-by-email`
31/31 (new), `carrier-offices` 70/70; Vitest 944/944 (+26); backend 189/189 in CI's order; Cypress 200/200 + 157/157 on the built app
(after fixing the coverage form's layout the rewritten `carrier-offices.cy.js` found). Details: SYSTEM-TEST-RESULTS.md.
**2026-12-21, Reason Codes and Charge Codes switched on and off (uncommitted, ARCHITECTURE.md §8.76, TC-151):** an Active switch on each
row instead of delete; the last active reason of a kind and Other on Charge Codes stay on (mockup 4G5XHgZj…, five points decided).
On the CI replica: `reason-codes` 26/26 (+11), `charge-codes` 65/65 (+7), and unchanged `validation-dependants` 23, `where-to-book-phase2`
32, `steering-dashboard` 33, `release-audit-0923` 15, `contract-removed` 21, `invoice-collections` 40, `release-audit-0913` 10.
Vitest `MdmReasonCodesPage` 8/8 and `MdmChargeCodeListPage` 8/8 (+3 each), all 918/918. Cypress in Edge on the built app:
`reason-codes-active` 2/2 (new), `where-to-book` 4/4, `where-to-book-dialog` 2/2, `contract-lookup` 3/3. Pre-push (2026-12-22): Vitest
918/918, backend 187/187 in CI's order, Cypress 200/200 + 157/157 on the built app. Details: SYSTEM-TEST-RESULTS.md.
**2026-12-21, the pre-push run, everything CI runs:** Vitest 912/912 in 91 files (after rebuilding the stale assistant knowledge
file); backend 186/187 in CI's order on one start, the failure a real ordering bug in a configuration's added routings (fixed,
then `space-config-contract-first` 82/82 five times); Cypress job 1 152/152 and job 2 203/203 in Edge on the built app. Details:
SYSTEM-TEST-RESULTS.md.
**2026-12-21, the contract lookup (uncommitted, ARCHITECTURE.md §8.75, TC-150):** the contract search on a lane without steering, and
after "Don't use the steering", as one table (mockup AEzqoSoE…, all seven points decided). On the CI replica with all services:
`contract-price` 24/24 (+8: the price's `types`, `oceanRates`), and the suites that call /api/contracts/match unchanged:
`contract-applies-to` 10, `contract-haulage-types` 20, `contract-routings` 55, `contract-service-toggle` 20 (remote too),
`contract-typed-legs` 30, `quoting-rfq` 66, `where-to-book-phase2` 32. Vitest `contractLookup` 16/16 and `ContractLookup` 10/10 (new),
all 912/912 in 91 files. Cypress in Edge, `contract-lookup` 3/3 (new) and `where-to-book-dialog` 2/2 (its search step reads the
lookup), on the built app (0:11 + 0:09) and the dev server (0:20 + 0:12). Details: SYSTEM-TEST-RESULTS.md.
**2026-12-21, idle sign-out ends the session at the timeout (uncommitted):** activity that came after the timeout but before the
15-second check used to keep the session open; now it signs out, and a tab that becomes visible or a window that gets the focus
back checks at once (`src/hooks/useIdleLogout.js`). Vitest `useIdleLogout` 14/14 (new; 4 fail on the old hook), all 886/886 in 89
files; Cypress `leave-page-registry` 10/10 in Edge on the built app (0:43, was 0:54) and on the dev server (0:58): its second idle
case now signs out by a mouse move within 5 s, the first still by the check (TC-132). Details: SYSTEM-TEST-RESULTS.md.
**2026-12-21, the board's bugs and CI running every suite (uncommitted):** TKT-YX752L (one carrier's sailings: stored and the
carrier's, `booking-escalations` +4, proven by putting the old shortcut back on the replica), TKT-57BVA1 (customer roles in one
order, `customers-table` +2), TKT-4PWPNA (Space Configurations fits 1500 px, measured in Edge), TKT-6ZIWPB (CLAUDE.md), and
TKT-F13Z84: CI starts all seven services and runs every service's suite and toggle; `npm test` gained the three unscripted files
(167); the screening toggle imports its own entry into an empty list, and the customer toggle and compliance test take whatever
entry the list has. On the CI replica in CI's order, one start: 186/186 files in 709 s; Vitest 872/872; Cypress 352/352 in Edge;
build OK. Details: SYSTEM-TEST-RESULTS.md.
**2026-12-20, the full system test after v0.91.24 (uncommitted):** the QA pass's six partial tickets got their tests:
`audit-fixes-coverage` 12/12 (new, unit level, in the chain: F2, F7's names, R3), `carrier-offices` 69/69 (F3, F5), Vitest
`ComplianceCarrierOffices` 3/3 (new, F7) and `SchedulesParts` 34/34 (F4). The flaky `mdm-service-toggle` now names its ports with
letters (a UN/LOCODE has no 0 or 1): 22/22 four times in one run. On the CI replica: the chain 164/164, CI's service suites 8/8, the
other services 14/14, the three unscripted files 3/3, Vitest 872/872 in 88 files, all 50 Cypress specs 352/352 in Edge, build OK.
`customer-service-toggle` had a stale check (the principal follows the Incoterm since v0.91.14), now fixed.
Details: SYSTEM-TEST-RESULTS.md.
**2026-12-19, dependants, validation phase 5 (TKT-YQA22N, epic TKT-H2C02L; unreleased), with phase 3 above:** `validation-dependants`
23/23 (new, in the chain after `validation-check`; its two export offices end inactive so the shared office helper never hands them on).
**The whole backend chain on the CI replica** (Node 22, TZ=UTC): 162/162 files, run as 88 + 37 + 37 (the first run, one server start,
stopped at file 88 when the session ended; the rest in two halves, each on a fresh start). Vitest 868/868 in 87 files (`ShipmentCheck` +3;
the assistant knowledge check found a DFS list that swallowed the next paragraph into a 588-word passage: fixed with blank lines, and
the manual's Steering views got their own headings). Cypress `validation-dependants.cy.js` 3/3 (new) and `recheck-on-open.cy.js` 5/5
in Edge; the bell and the Parties & Offices page looked at in the screenshots (TC-148). **All 50 Cypress specs in one run in Edge:
352/352** (16 min). Build OK.
**2026-12-19, Dashboard → Steering's views, phase 3 (TKT-9EH01S, epic TKT-DSWSBQ; unreleased):** `steering-dashboard` 33/33
(new, in the chain; its shipments sail 250 days out so no other file's data falls in its dates) with `where-to-book`, `where-to-book-phase2`,
`steering-verdict`, `allocations-crud`, `weekly-space` and `space-config-contract-first` all green on the CI replica (one start, Node 22,
TZ=UTC). Vitest 865/865 in 87 files (`SteeringViews.test.jsx` 9, new). Cypress `steering-dashboard.cy.js` 5/5 (new) and
`where-to-book.cy.js` 4/4 in Edge. Build OK. An Edge pass on the replica, dark and light, the four views and the hover card, no page
or console errors; it found the customer table too wide at 1500 px (headings now wrap) (TC-147).
**CI #149 (v0.91.23) checked the same day:** the released commit's whole `npm test` chain passes on Linux (docker node:22, Chromium for the
PDF service: 160/160 in 560 s), and its first 25 files pass with the clock at CI #149's time (2026-12-16 12:55 UTC); the red run is
not reproducible.
**2026-12-13, steering on the shipment, phase 2 (TKT-H1RG0U, epic TKT-DSWSBQ; unreleased):** the whole backend chain on the CI
replica (Node 22, TZ=UTC, one server start) 165/166, then 166/166: `booking-carrier-answers` created its steered contracts with no
rate rows, which the new price rule reads as pricing no container type, so the no-answer switch passed them by; the test's
contracts now carry an ocean freight rate (on a copy of the user's database every rate-less Active contract is an AUDIT test
contract, none steered). New: `contract-price` 16, `reason-codes` 15, `where-to-book-phase2` 32 (one check: an escalation keeps an
unpriced option usable, the S10c block being only Where to book and the contract search), `contract-applies-to` 10 (local and
through the Contract Management Service). Vitest 847/847 in 85 files. Cypress all 48 specs in one run in Edge, 343/344: the one
failure, `lane-steering`'s escalation, found the escalation treating an unpriced option as unusable; fixed, and with its
contracts priced, `lane-steering` 3/3 and `booking-escalation` 5/5. Build OK. An Edge pass on the replica, light and dark, on the
mockup's cases, no page errors or 404s (TC-145).
**2026-12-12, space configuration contract first, phase 1 (TKT-PH7H6Y, epic TKT-DSWSBQ; unreleased):** the whole backend chain
on the CI replica (Node 22, TZ=UTC, one server start) 161/162, then 162/162 after the one find: `incoterm-principal` relied on the
server copying a contract's named account onto a configuration sent without a customer, so a request that leaves the customer out
now takes it again (sent empty = any customer). `space-config-contract-first` 82/82 (new). The startup migration was proven on the
replica: weekly configurations put back to the old format came back read "every week", each week at its old TEU. Vitest 816/816
in 82 files; Cypress all 47 specs in Edge, one test skipped (space-holds' form test, until the fourth box is built); build OK; a
browser pass in Edge, light and dark (TC-144).
**Latest full run:** 2026-12-16, v0.91.23 "Allotment" (the space configuration form contract first, steering on the shipment, reason codes, the routing look-up; audit TKT-OUGJ89): backend 168/168 files on the CI replica (167/168 in the full run: where-to-book.test.js still expected a saved shipment counted against itself, audit A1, then 23/23); Vitest 856/856 in 86 files; Cypress 344/344 in one run of all 48 specs in Edge; vite build OK; the whole-stack stop live on the replica (TC-146).
**Before that:** 2026-12-11, v0.91.22 "Tariff" (phase 2b, C1–C3, K1, R6/R7, TKT-OM8V4W; audit TKT-T391WX): backend 161/161 files (159/161 in the full run: definitions-registries, not updated for K1, and the audit test's own check, both fixed, then 28/28 and 20/20) on the CI replica (and `office-side-permissions`, outside the chain, 52/52; the new `release-audit-0922` 20/20), Vitest 783/783 in 81 files, Cypress 339/340 in one run of all 46 specs (the one failure: every request answered 502 for a moment late in the run; leave-page-registry alone 10/10) in Edge, build OK (TC-136–TC-143).
**Before that:** 2026-12-04, v0.91.20 "Tally" (validation phases 2a and 2c–2e, the session check, the stale dates; audit TKT-90NLYC): backend 152/152 files on the CI replica (and `office-side-permissions`, outside the chain, 52/52), Vitest 708/708 in 70 files, Cypress 44/44 specs and 325/325 tests in ONE run in Edge, build OK from `c:` and `C:` (TC-129–TC-131).
**2026-12-03, after v0.91.19 (the sanity test's fixes TKT-NCBN8G and the stale-dated tests TKT-WZ9QM1, unreleased):** backend 150/150 files on the CI replica (149 in the full run; `document-signing` failed once on a real verifier bug, TKT-8OAN90, then 3/3), also at +400 and +1,600 days with the clock moved forward; Vitest 697/697; Cypress 44/44 specs in ONE run in Edge (324 of 325 tests, 1 pending by design); build OK (TC-129).
**2026-12-03, for v0.91.19 "Laytime":** backend 150/150 files (149 in the full run; tests/contract-improvements.test.js, its dates out of date, 39/39 after the fix) on the CI replica (empty database, no seed step; the new `release-audit-0919.test.js` 25/25), Vitest 686/686, Cypress space-holds.cy.js 4/4 and carrier-booking-fixes.cy.js 12/12 in Edge (the specs these changes reach; all 44 specs ran on 0b418a1 after the rebase) (TC-128).
**2026-12-02, the CMA CGM screens and carrier connection errors (released in v0.91.19):** backend 147/147 files on the CI replica (empty database; the new `carrier-connection-errors.test.js` 28/28), Vitest 661/661 (TC-126, TC-127).
**2026-11-27, the CarrierBooking API Hub and the CMA CGM connector, server side (unreleased): backend 145/145 files on the CI replica (empty database), the new `cmacgm-connector.test.js` 74/74 after the last changes, `cmacgm-spec-drift.test.js` against CMA's live OpenAPI file (1.12.0), Vitest 630/630 (TC-124). Cypress waits for the screens.
**2026-11-27, earlier, F1–F4’s screens of the carrier booking gap review (unreleased):** backend 143/143 files on the CI replica (142/143 in the full run; the one failure was the new `booking-request-equipment.test.js` leaving a saved sailing on NLRTM → USNYC, fixed, then 26/26 and 41/41 run in order), Vitest 630/630, Cypress `carrier-booking-fixes.cy.js` 12/12 in Edge (TC-123).
**2026-11-25, F1–F5 of the carrier booking gap review (unreleased):** backend 142/142 on the CI replica (the new `booking-request-fields.test.js` 18/18), the "changed since sent" baseline on a copy of the user's database (TC-122). Before it the same day, round 3: backend 141/141, Vitest 627/627, Cypress `carrier-booking-fixes.cy.js` 8/8 and 5 neighbouring specs 26/26 in Edge (TC-121).
**2026-11-24, the carrier booking fixes and the send audit:** backend 141/141 files on the CI replica,
Vitest 612/612; no Cypress (no screen changed yet); TC-118, TC-119.
**2026-11-24, for v0.91.18 "Notation":** the CI replica on an empty database with no seed step, backend 140/140 files (138 in the full run; its 2 freight-audit files, failing on a name clash in routes/carrier-invoices.js, pass 96/96 after the fix),
Vitest 610/610 in 58 files, Cypress 42/42 specs, 308 of 309 tests (1 pending by design), one spec per run in Edge; see SYSTEM-TEST-RESULTS.md. The manual test cases for
the booking request, D1, the House B/L screens and the audit are TC-114–TC-117 in TEST-CASES.md.
**2026-11-22, for v0.91.17 "Gazetteer":** the CI replica on an empty database with no seed step, backend 138/138 files (4,601 checks), Vitest
597/597, Cypress 4 reference-data specs 40/40 in Edge (TC-112, TC-113).
**2026-11-21, for v0.91.16 "Gatehouse" (full run):** the CI replica on an empty database, backend 137/137 files
(4,550 checks), Vitest 597/597, Cypress 307 of 308 tests in 42 specs (1 pending by design), one spec per run in Edge;
see SYSTEM-TEST-RESULTS.md. The manual test cases for carrier offices, the Carrier Booking's folds, the carrier's door
and the trucker's run are TC-106–TC-111 in TEST-CASES.md.
**2026-10-29**, for v0.91.12 (the DG contact form and the release audit's fixes). Backend 116/116
files, Vitest 383/383, Cypress 295/295 on the first run (see SYSTEM-TEST-RESULTS.md). The manual test cases for Where to
book are Area 11 of TEST-CASES.md; for the DCSA carrier messages, the Master B/L and its amendment, VGM
declarations, carrier events, equipment and seals, and the Arrival Notice Area 12; for the House B/L audit's fixes
and dangerous goods in the booking Area 13; for the » Advance bar on shipment pages Area 14.
**2026-11-02** (the » Advance bar, frontend only): Vitest 406/406 in 37 files, Cypress 298/298 in 39 specs, build OK;
the backend suite was not re-run (no backend change). The Vitest count includes the AI Assistant's
`assistantKnowledge` (5).

---

## 1. Objectives

1. Verify that all critical API endpoints respond with correct HTTP status codes, response shapes, and persisted data.
2. Confirm that authentication, authorisation, and security controls (lockout, token revocation, finance gating) behave as specified.
3. Validate the full lifecycle of the core domain objects: Shipments, Containers, Cost Lines, Kanban Tickets, MDM records, and Share Tokens.
4. Ensure export endpoints return well-formed binary or text outputs.
5. Detect regressions introduced by v0.26.0 changes (AI agent gating, per-user finance flag, data-testid attributes, share/tracking page).

---

## 2. Scope

### In Scope
| Area | Mechanism |
|---|---|
| Authentication | REST API — POST /api/auth/login, GET /api/auth/me, POST /api/auth/logout |
| User management | REST API — GET/POST/PATCH/DELETE /api/users, revoke-sessions |
| Security controls | Login lockout, token revocation via token_version, finance gating |
| Shipments CRUD | REST API — full lifecycle create → read → update → delete |
| Shipment legs | REST API — POST/GET/PUT/DELETE /api/shipments/:id/legs |
| Containers | REST API — POST /api/containers, DELETE /api/containers/:id |
| Cost lines | REST API — GET/POST/PUT/DELETE /api/shipments/:id/cost-lines |
| Share tokens | REST API — POST /api/shipments/:id/share-token, GET /api/share/:token |
| Kanban tickets | REST API — full CRUD + partial PUT body, ticket linking |
| MDM data | REST API — carriers, ports, vessels, contracts, trade lanes |
| Finance endpoint | REST API — GET /api/margin/summary |
| Export endpoints | REST API — CSV, XLSX programmatic, XLSX template |
| AI agent settings | REST API — GET /api/ai/settings |
| System health | REST API — GET /api/health |
| Schedules | REST API — GET/POST/DELETE /api/shipments/:id/schedules |

### Out of Scope
- Browser-level UI interaction (covered separately by Cypress E2E tests in `cypress/e2e/`)
- Third-party API integrations (OFAC SDN sync, FX rates, Maersk schedule API, OpenAI-compatible AI endpoints)
- Performance / load testing
- Mobile responsiveness

### Existing Cypress Test Coverage (Reference Only)
The following Cypress spec files exist and are **not** moved or modified by this test plan:
- `cypress/e2e/A_login.cy.js` — UI login flow
- `cypress/e2e/transit-suggestion.cy.js` — sailing picker modal
- `cypress/e2e/shipment-crud.cy.js` — full UI shipment CRUD
- `cypress/e2e/pending-revalidation.cy.js` — contract revalidation UI
- `cypress/e2e/schedules.cy.js` — schedules UI

These are complementary; this plan focuses on API-level system tests.

---

## 3. Test Approach

### 3.1 Primary Method — API-Level System Tests
All tests in this plan execute direct HTTP calls against the running Express server on port 3001. Tools used:
- **`node tests/*.test.js`** — zero-dependency Node test harness (existing pattern)
- **`curl`** — ad-hoc verification during manual execution
- **PowerShell `Invoke-WebRequest`** — Windows-native fallback

Tests are stateful (they create real DB rows) and clean up after themselves via DELETE calls in finally blocks.

### 3.2 Authentication Strategy
All protected-endpoint tests first obtain a JWT via `POST /api/auth/login` with the admin service account (`claudeagent@localhost` / `admin`). The token is passed as `Authorization: Bearer <token>`.

### 3.3 Test Isolation
- Each test creates its own fixtures (shipments, tickets, users) with unique IDs generated by the server.
- Cleanup (DELETE) runs unconditionally in finally blocks to avoid test pollution.
- Tests do not rely on pre-existing seed data except where noted (contracts revalidation test uses seeded CMDU-CH-EUN-NAM contract).

---

## 4. Feature Areas and Priority

| Priority | Feature Area | Risk | Notes |
|---|---|---|---|
| P1 | Authentication & Security | Critical | Lockout and token_version revocation are v0.24.0 security features |
| P1 | Shipments CRUD | Critical | Core business domain |
| P1 | Containers | Critical | Auto cost-line creation for Central contracts |
| P2 | Contracts: routing lines with typed legs | High | The Leg type, places, kind and mode on contract lines decide which contracts a shipment's carrier haulage is offered (TC-093–TC-094, TC-097) |
| P1 | The carrier booking fixes and the send audit (2026-11-24) | Critical | What the carrier is told: reefer set points per line, the sea ports, the nine DCSA DG facts (refused until stated), a rolled booking caught, the carrier's update request with a task; the SI, VGM, House B/L and printed documents' ports and vessel (TC-118, TC-119) |
| P1 | The 0.91.19 audit: carrier secrets, space holds, the amendment's withdrawal (2026-12-03) | High | A saved carrier secret goes only to the address it was saved for; a booking request whose send failed doesn't hold space for good; withdrawing an amendment reports a cause code and reference, and an imported copy refuses it (TC-128) |
| P1 | Space holds (2026-11-26) | High | A shipment's space is held only until its booking request reaches the carrier; the sweep releases or flags; every count leaves released holds out (tests/space-holds.test.js, space-holds.cy.js) |
| P1 | The 0.91.18 audit: Freight Terms and a refused booking request (2026-11-24) | High | Freight Terms follows the Incoterm until picked and takes only its three values; a booking request refused before it goes saves no payment terms; a locked shipment's cards are read-only (TC-117) |
| P1 | The DCSA booking request's parties, goods, reference and warnings (2026-11-23) | High | Every booking carries the shipper's and consignee's profile (address, contact, LEI/DUNS, tax numbers), a FAK shipment its cargo descriptions, our shipment number as CR; a missing account number or agent contact warns, never refuses; the transport document fields go only when stated (TC-114) |
| P1 | Carrier Booking → Details: the freight term's source and the transport document (2026-11-23) | High | Until the payment terms are saved, the freight follows Freight Terms and the rest the Incoterm, and sending saves them as shown; the Transport document and loading fold saves each field and previews the request (TC-115) |
| P1 | The House B/L panel's audit screens (2026-11-23) | High | Originals returned before a telex release, Void and surrender disabled with the reason, the on-board notation, House vs Master, the shipper's approval and clauses (TC-116) |
| P1 | The reference data audit and the spreadsheet's SMDG dates (2026-11-22) | Medium | Reset Demo Data keeps facilities, HS codes and the load record; one failing dataset doesn't stop the rest; an SMDG CSV re-saved in Excel keeps its dates (TC-113) |
| P1 | Reference data on a new installation (2026-11-22) | High | The server loads ports, carriers, countries and lanes, regions, commodities, HS codes (and, outside production, the mock vessels) on its first start, adds only a changed file's new rows later, downloads the SMDG list once; CI runs with no seed step (TC-112) |
| P1 | The trucker's run: the audit's fixes (2026-11-21) | High | A typed trucker clears the party, a cancelled or removed service releases it, the QA export carries the stops, a deleted shipment takes its services along, the way back from own stops, the service sides refused on the server (TC-111) |
| P1 | The trucker's run on Pickup / Delivery (2026-11-20) | High | Stops from Master Data → Facilities (SMDG terminals, depots) and customers, times per container, the carrier's cut-offs filling empty fields and checked as warnings, the trucker as the service's vendor, the Pickup / Delivery Plan, BR01's door (TC-110) |
| P1 | The carrier's haulage at a door in the DCSA booking (2026-11-20) | High | Store Door only for a Carrier's Haulage leg from or to a Door; the shipper's or consignee's address, contact and the Loading plan's time go to the carrier; a profile that can't say where is refused before sending (TC-109) |
| P2 | Carrier Booking in Trade Horizon Next (2026-11-18) | Medium | The Details page's foldable carrier offices and payment terms (open first, then remembered per user), the pill nav, the Next header and » pill on both tabs; payable at the carrier's billing office in the preview (TC-107) |
| P1 | Carrier offices (2026-11-16) | High | A carrier's offices per port or country and role (booking, import office, billing); a shipment's four offices, picked again only when its carrier or a port changes; the booking office at its own location, our account number, payable at the billing office; who issued a carrier invoice and its creditor code in GL Export; the Line Agents moved over (TC-106) |
| P1 | The office split (2026-11-14) | High | Each charge's office, issuer and billed party from the payment terms set on the Carrier Booking; one invoice per issuing entity and billed party; VAT, GL, statements, reminders and receivables per entity and party; the booking carries the terms; each line's Prepaid/Collect follows its category; credit notes follow their invoice (TC-105) |
| P1 | The principal follows the incoterm (2026-11-13) + pre-release audit TKT-E1GOI6 | High | Who a shipment is billed to: set from the incoterm on every path, kept when chosen, on the History with its reason; named contracts and space flagged; the invoice and its credit note name the right party (TC-104) |
| P1 | Shipment QA export / import (2026-11-13) | High | A production shipment reproduced on a test system: every record and file, a new id, IMPORTED, and nothing sent from it (TC-103) |
| P1 | Pre-release audit TKT-GC05AS: the terms and the carrier's Master B/L | High | Each side records and undoes only its own steps; the panel stays open on closed shipments; a replaced or removed PDF; an uploaded House B/L's terms; a language that stops being offered (TC-101–TC-102) |
| P1 | The carrier's Master B/L as sent to you (2026-11-10) | High | MB01 only ever the carrier's; its PDF checked against the shipment; paper originals and eBL tracked to the carrier's release; the House B/L's release notes it (TC-100) |
| P1 | House B/L terms and conditions (2026-11-10) | High | The terms printed after the B/L in the language picked, the starter text never issued, the issued version kept, the eBL's text (TC-099) |
| P1 | Release audit 0.91.13: the contract while the carrier has the booking; who sees a new shipment | High | A contract a carrier booked on can't be dropped by a route change; the creator keeps seeing what they create (TC-095–TC-096) |
| P1 | Share Token / Tracking Page | High | New in v0.23.0; public endpoint with no auth |
| P2 | Cost Lines | High | Finance calculations depend on correct data |
| P2 | Kanban (incl. partial PUT) | High | Partial-body PUT bug class is known risk area |
| P2 | Finance gating | High | New per-user flag in v0.26.0 |
| P2 | Export endpoints | Medium | Binary output harder to assert |
| P2 | Shipment pages: header, » bar, Contracts & Schedules route table | High | On every shipment page; the route table is the only place routing changes after entry (TC-083–TC-092) |
| P3 | MDM data | Medium | Read-heavy, low mutation risk |
| P3 | AI agent settings | Medium | Gated by feature flag |
| P3 | Health / system | Low | Regression catch-all |

---

## 5. Entry and Exit Criteria

### Entry Criteria
- Express server responds 200 to `GET /api/health`
- Admin account `claudeagent@localhost` / `admin` logs in successfully
- Database contains at least one seeded contract (`CMDU-CH-EUN-NAM`) for the revalidation tests

### Exit Criteria
- All P1 tests pass (0 failures)
- P2 failures ≤ 1 (no Critical severity bugs)
- All failures are documented with actual vs expected output and a severity rating

---

## 6. Pass / Fail Criteria

| Result | Definition |
|---|---|
| PASS | HTTP status matches expected AND response body has correct shape AND side-effects (DB persistence) are verified |
| FAIL | Any one of the above conditions is not met |
| SKIP | Server not reachable, or a dependency test failed that would make this test meaningless |
| BLOCKED | External dependency (e.g. OFAC sync) not available in test environment |

---

## 7. Risk Areas and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Token_version revocation race (auth middleware reads DB on every request) | Low | High | Test with a freshly revoked token to confirm 401 |
| Finance gating bypass (canViewFinance not propagated to JWT) | Medium | High | Test with a non-admin user whose flag is off |
| Partial PUT on tickets sending only `position` crashes if server does not default missing fields | Medium | High | Explicitly send PUT with only one field and check no 500 |
| Share token HMAC tampering detected | Low | Medium | Send a deliberately corrupted token and verify 400 |
| Export CSV/XLSX zero-byte file when no shipments match filter | Low | Medium | Verify Content-Type header and non-zero body length |
| AI endpoint leaks settings when ai_agent_enabled=0 | Low | Medium | Check GET /api/ai/settings returns appropriate gated response |

---

## 8. Test Environments

| Item | Value |
|---|---|
| OS | Windows 11 Home 10.0.26200 |
| Node | >=22.5.0 (per package.json engines) |
| Backend | Express on http://localhost:3001 |
| Frontend | Vite on http://localhost:5173 (not exercised in this plan) |
| Database | SQLite via node:sqlite (DatabaseSync) |
| DB file | cargodesk.db in project root |

---

## 9. References

- `CLAUDE.md` — full project context, DB schema, key patterns
- `routes/` — all backend route files
- `server.js` — schema, startup migrations, shared helpers
- `src/version.js` — version history and changelog
- Existing test files: `tests/shipment-crud.test.js`, `tests/pending-revalidation.test.js`, `tests/schedules.test.js`
