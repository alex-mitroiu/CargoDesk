# CargoDesk — System Test Results
**Version:** v0.26.0 "Meridian II"
**Date:** 2026-07-09
**Executed By:** QA Engineering (Claude Code)
**Server:** http://localhost:3001 (Express + node:sqlite — live run)
**Test Account:** claudeagent@localhost / admin (admin role)

---

## Executive Summary

| Metric | Value |
|---|---|
| Total test cases executed | 50 |
| PASSED | 46 |
| FAILED | 2 |
| SKIPPED | 0 |
| BLOCKED | 2 |
| Bugs found | 1 |
| Existing test suite results | 98/98 passing (3 suites) |

### Bugs Found

| ID | Severity | Title | Component |
|---|---|---|---|
| BUG-001 | **Critical** | Public share/tracking endpoint `GET /api/share/:token` returns 401 (blocked by global auth middleware) | `server.js:1440` |

---

## Existing Test Suite Results

These suites were run as-is using `node tests/*.test.js`.

| Suite | Tests | Passed | Failed | Outcome |
|---|---|---|---|---|
| `tests/shipment-crud.test.js` | 35 | 35 | 0 | ALL PASS |
| `tests/pending-revalidation.test.js` | 19 | 19 | 0 | ALL PASS |
| `tests/schedules.test.js` | 44 | 44 | 0 | ALL PASS |
| **Total** | **98** | **98** | **0** | **ALL PASS** |

---

## TC-001 — Valid Login Returns JWT

**Status:** PASS

**Actual Result:**
- HTTP 200
- Response contained `token` (300-char JWT) and `user` object
- `user.email` = `claudeagent@localhost` confirmed

---

## TC-002 — Invalid Password Returns 401

**Status:** PASS

**Actual Result:**
- HTTP 401 received on wrong password

---

## TC-003 — Non-Existent User Returns 401

**Status:** PASS

**Actual Result:**
- HTTP 401 for `nobody@example.com`

---

## TC-004 — Missing Credentials Returns 400

**Status:** PASS

**Actual Result:**
- HTTP 400 on empty body `{}`

---

## TC-005 — Protected Endpoint Rejected Without Token

**Status:** PASS

**Actual Result:**
- `GET /api/shipments` without Authorization header → HTTP 401

---

## TC-006 — Revoke Sessions Invalidates Old Token

**Status:** PASS

**Actual Result:**
- Login → token1 obtained (300 chars)
- `POST /api/users/USR-TGMEU2/revoke-sessions` → HTTP 200
- `GET /api/auth/me` using token1 → HTTP 401 (token_version mismatch confirmed)
- Re-login successfully obtained new token

**Note:** token_version revocation (v0.24.0 security feature) works correctly.

---

## TC-007 — GET /api/auth/me Returns Current User

**Status:** PASS

**Actual Result:**
- HTTP 200
- `id: USR-TGMEU2`, `email: claudeagent@localhost`

---

## TC-008 — Create Shipment — Valid Payload

**Status:** PASS

**Actual Result:**
- HTTP 201
- `id: SHP-CWCMGQ` (format correct)
- `pol: CNSHA`, `status: Active` confirmed

---

## TC-009 — Create Shipment — Missing Required Fields Returns 400

**Status:** PASS

**Actual Result:**
- HTTP 400 on `{"status":"Active"}` with no pol/pod/carrierCode

---

## TC-010 — Get Shipment By ID

**Status:** PASS

**Actual Result:**
- HTTP 200
- `id` matched requested ID, `pol: CNSHA` confirmed

---

## TC-011 — Get Non-Existent Shipment Returns 404

**Status:** PASS

**Actual Result:**
- HTTP 404 for `SHP-DOESNOTEXIST-999`

---

## TC-012 — Update Shipment Status

**Status:** PASS

**Actual Result:**
- PUT returned HTTP 200, `status: In Transit`
- Subsequent GET confirmed persistence

---

## TC-013 — Update Booking Reference

**Status:** PASS

**Actual Result:**
- PUT returned `bookingRef: BKG-QA-001`

---

## TC-014 — Update Non-Existent Shipment Returns 404

**Status:** PASS

**Actual Result:**
- HTTP 404 for `SHP-DOESNOTEXIST-999`

---

## TC-015 — Delete Shipment

**Status:** PASS

**Actual Result:**
- DELETE → HTTP 200
- GET after DELETE → HTTP 404

---

## TC-016 — Delete Non-Existent Shipment Returns 404

**Status:** PASS

**Actual Result:**
- HTTP 404 for `SHP-DOESNOTEXIST-999`

---

## TC-017 — Shipment Audit Log Contains STATUS_CHANGED Event

**Status:** PASS

**Actual Result:**
- HTTP 200, array of 3 events
- `STATUS_CHANGED` event present: `oldValue: Active`, `newValue: In Transit`
- `shipmentId` on event matches the shipment ID
- All required shape fields present: `id`, `shipmentId`, `eventType`, `field`, `oldValue`, `newValue`, `actor`, `occurredAt`, `meta`
- Events ordered ascending by `occurredAt` confirmed

---

## TC-018 — Add Container to Shipment

**Status:** PASS

**Actual Result:**
- HTTP 201
- `id: CTR-4TU86S`, `size: 40`, `type: GP`

---

## TC-019 — Add Container — Missing Size/Type Returns 400

**Status:** PASS

**Actual Result:**
- HTTP 400 on `{"shipmentId":"..."}` with no size or type

---

## TC-020 — Delete Container

**Status:** PASS

**Actual Result:**
- DELETE → HTTP 200

---

## TC-021 — Create Kanban Ticket

**Status:** PASS

**Actual Result:**
- HTTP 201
- `id: TKT-WBRBMP`, `title: QA Test Ticket`, `priority: High`

---

## TC-022 — Create Ticket — Missing Title Returns 400

**Status:** PASS

**Actual Result:**
- HTTP 400 for missing title

---

## TC-023 — Update Ticket Status (Full Body PUT)

**Status:** PASS

**Actual Result:**
- HTTP 200, `status: In Progress`

---

## TC-024 — Partial Body PUT — Only Position Field (Regression)

**Status:** PASS

**Actual Result:**
- PUT with body `{"position":5}` → HTTP 200
- `position: 5` confirmed
- All other fields preserved from existing record:
  - `title: QA Test Ticket` (not null/empty)
  - `type: Task` (not null/empty)
  - `priority: High` (not null/empty)
  - `status: In Progress` (not null/empty)
- The server correctly defaults omitted fields from the existing DB record

**Verdict:** Partial-body PUT is safe. No regression on this pattern.

---

## TC-025 — Ticket Linking — Create and Retrieve Link

**Status:** PASS

**Actual Result:**
- POST `/api/tickets/TKT-WBRBMP/links` → HTTP 201
- `fromId: TKT-WBRBMP`, `toId: TKT-ZMHQJ0`, `linkType: blocks`
- `id: LNK-YPNV95`
- GET `/api/tickets/TKT-WBRBMP/links` → 1 link with `direction: out`, `displayType: blocks`, `otherTicketId: TKT-ZMHQJ0`

---

## TC-026 — Delete Ticket Link

**Status:** PASS

**Actual Result:**
- DELETE `/api/ticket-links/LNK-YPNV95` → HTTP 200
- GET links after delete → empty array (0 links)

---

## TC-027 — Filter Tickets by ShipmentId

**Status:** PASS

**Actual Result:**
- Linked ticket `TKT-39JSWF` created with `shipmentId: SHP-0GZ9TR`
- GET `?shipmentId=SHP-0GZ9TR` → 1 ticket returned, all with matching shipmentId
- GET `?shipmentId=SHP-DOESNOTEXIST` → empty array

---

## TC-028 — Generate Share Token for Shipment

**Status:** PASS

**Actual Result:**
- HTTP 200
- `has_token: True` (non-empty, 40+ chars)
- `has_url: True`, `url` contains the token
- `has_expiresAt: True` (ISO datetime ~30 days out)

---

## TC-029 — Public Tracking Endpoint — Valid Token

**Status:** FAIL

**Expected:** HTTP 200 with shipment tracking data (no auth required)

**Actual:**
- HTTP 401 — `{"error":"Unauthorized"}`
- No tracking data returned

**Root Cause (BUG-001):** The global auth middleware at `server.js` line 1440 applies to all `/api/*` routes and only exempts `/auth/*` and `/health`. The path `/api/share/:token` is intercepted before the route handler executes, returning 401 despite the route being intentionally public (no `auth()` call in `routes/share.js` for the GET handler).

**Fix Required:** Exempt `/share/` from the global auth middleware:
```js
// server.js line 1440 — current
app.use("/api", (req, res, next) =>
  req.path.startsWith("/auth/") || req.path === "/health" ? next() : auth()(req, res, next)
);

// server.js line 1440 — fix
app.use("/api", (req, res, next) =>
  req.path.startsWith("/auth/") || req.path === "/health" || req.path.startsWith("/share/") ? next() : auth()(req, res, next)
);
```

---

## TC-030 — Public Tracking Endpoint — Tampered Token Returns 400

**Status:** FAIL (cascading failure from BUG-001)

**Expected:** HTTP 400 with message "Invalid or tampered link"

**Actual:**
- HTTP 401 — `{"error":"Unauthorized"}`

**Root Cause:** Same as TC-029 (BUG-001). The global auth middleware intercepts before the share route's HMAC validation logic can run. Once BUG-001 is fixed, this test should return HTTP 400.

---

## TC-031 — Share Token for Non-Existent Shipment Returns 404

**Status:** PASS

**Actual Result:**
- POST `/api/shipments/SHP-DOESNOTEXIST-999/share-token` → HTTP 404
- The POST endpoint uses `auth()` explicitly so it is not affected by BUG-001

---

## TC-032 — Add Manual Cost Line

**Status:** PASS

**Actual Result:**
- HTTP 201
- `id: CL-WORO8G` (format correct)
- `type: BUY`, `chargeCode: OFR`, `amount: 1500`, `source: manual`

---

## TC-033 — Cost Line — Missing Required Fields Returns 400

**Status:** PASS

**Actual Result:**
- HTTP 400 on `{"type":"BUY"}` with no chargeCode or amount

---

## TC-034 — Cost Line — Invalid Type Returns 400

**Status:** PASS

**Actual Result:**
- HTTP 400, `error: type must be BUY or SELL`

---

## TC-035 — List Cost Lines for Shipment

**Status:** PASS

**Actual Result:**
- HTTP 200
- Array of 1 cost line
- All required fields present: `id`, `shipmentId`, `type`, `chargeCode`, `currency`, `amount`, `source`

---

## TC-036 — Finance Endpoint Accessible by Admin

**Status:** PASS

**Actual Result:**
- HTTP 200
- `has_totalBuyUsd: True`, `has_totalSellUsd: True`, `has_grossProfitUsd: True`
- `byCarrier` and `byLane` are arrays

---

## TC-037 — User canViewFinance Flag Can Be Set via PATCH

**Status:** PASS

**Actual Result:**
- POST `/api/users` created operator user (`USR-5U4XCN`) → `{"ok":true}`
- PATCH `/api/users/USR-5U4XCN` with `{"canViewFinance":true}` → HTTP 200
- GET `/api/users` → `canViewFinance: True` confirmed on the user record
- v0.26.0 per-user finance flag works correctly

---

## TC-038 — List Carriers

**Status:** PASS

**Actual Result:**
- HTTP 200
- Array of 69 carriers
- First carrier: `code: AKMR`, `name: Alaska Marine Lines`

---

## TC-039 — List Port Locations (Paginated)

**Status:** PASS

**Note:** Initial test used incorrect endpoint `/api/ports` (404). Correct endpoint is `/api/port-locations`. Test was re-executed with the correct path.

**Actual Result (correct endpoint):**
- `GET /api/port-locations?limit=10&offset=0` → HTTP 200
- `results_count: 10`, `total: 14269`
- `has_unlocode: True`, `has_name: True`

**Test Case Correction Needed:** TC-039 definition in TEST-CASES.md uses `/api/ports` — should be updated to `/api/port-locations`.

---

## TC-040 — Get Trade Lanes with Transit Days

**Status:** PASS

**Actual Result:**
- HTTP 200, array of 14 trade lanes
- `FE transitDays: 28` ✓
- `NAM transitDays: 21` ✓

---

## TC-041 — CSV Export Returns Valid CSV

**Status:** PASS

**Actual Result:**
- HTTP 200
- `Content-Type: text/csv; charset=utf-8`
- Body: 9,842 bytes (non-empty)
- First line: `id,Status,POL,POL Name,POD,POD Name,Carrier,Contract Type,Contract Ref,Trade Lan...` (CSV header confirmed)

---

## TC-042 — XLSX Programmatic Export Returns Binary

**Status:** PASS

**Actual Result:**
- HTTP 200
- `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`
- Body: 16,910 bytes (well above 5 KB minimum)

---

## TC-043 — Health Endpoint Returns Correct Version

**Status:** PASS

**Actual Result:**
- `status: ok`
- `version: 0.26.0` (matches package.json)
- `counts.ports: 14269` ✓
- `counts.vessels: 349` ✓

---

## TC-044 — Schedules — Save and List Sailing

**Status:** PASS

**Actual Result:**
- POST `/api/shipments/SHP-IEOM98/schedules` → HTTP 201
- `id: SCHED-CG7N62`, `vesselName: EVER GIVEN`, `transitDays: 21`, `isMock: True`
- GET schedules → array of 1 entry confirmed

---

## TC-045 — AI Agent Settings Endpoint

**Status:** PASS

**Actual Result:**
- HTTP 200
- `enabled: False` (ai_agent_enabled app setting is off by default)
- No 500 error; endpoint is stable

---

## TC-046 — Contract Revalidation — Known Ref Returns Active Contract

**Status:** PASS

**Actual Result:**
- HTTP 200
- Array of 1 contract
- `contractNumber: CMDU-CH-EUN-NAM`, `status: Active`, `id` present

---

## TC-047 — Contract Revalidation — Unknown Ref Returns Empty Array

**Status:** PASS

**Actual Result:**
- HTTP 200, `[]` empty array

---

## TC-048 — Milestone Init for Shipment

**Status:** PASS

**Actual Result:**
- POST `milestones/init` → HTTP 201
- 9 milestones created (default FCL template)
- Labels: Booking Confirmed → SI Submitted → Cargo Gated In → Vessel Departed → B/L Issued → Vessel Arrived → Customs Cleared → Cargo Released → Delivered
- All have `label`, `sequenceOrder`, `shipmentId`, `completedAt`, `estimatedDate`

---

## TC-049 — Schedule Search (Mock Data)

**Status:** PASS

**Actual Result:**
- HTTP 200
- 3 sailings returned (mock data since no Maersk API key configured)
- First vessel: `DEMO ALLEGRO`, `transitDays: 16` (numeric confirmed)
- `isMock` field present

---

## TC-050 — Unauthenticated Access to Protected Endpoints

**Status:** PASS

**Actual Result:**
- `GET /api/users` (no token) → HTTP 401 Unauthorized
- `GET /api/shipments` (no token) → HTTP 401 Unauthorized
- `GET /api/tickets` (no token) → HTTP 401 Unauthorized

---

## Bug Report

### BUG-001 — Public Tracking Endpoint Returns 401 (Blocked by Global Auth Middleware)

| Field | Value |
|---|---|
| **ID** | BUG-001 |
| **Severity** | Critical |
| **Priority** | P1 |
| **Component** | `server.js` (global auth middleware, line 1440); `routes/share.js` |
| **Affects** | TC-029, TC-030 |
| **Introduced** | v0.23.0 (when share.js was extracted to a route file) |

**Description:**

`GET /api/share/:token` is the public customer tracking endpoint — it is intentionally designed with no auth requirement (no `auth()` call in `routes/share.js`). However, the global auth middleware at `server.js:1440` applies to all `/api/*` routes:

```js
app.use("/api", (req, res, next) =>
  req.path.startsWith("/auth/") || req.path === "/health" ? next() : auth()(req, res, next)
);
```

The path `/share/:token` is not exempted, so the middleware calls `auth()` which rejects unauthenticated requests with HTTP 401 before the route handler executes.

**Impact:**
- Customers and consignees cannot use the shared tracking link to view shipment status without a CargoDesk account
- `POST /api/shipments/:id/share-token` correctly generates tokens (not affected — requires auth)
- The tracking page feature (`/#track/:token`) is completely non-functional for external users

**Steps to Reproduce:**
1. `POST /api/shipments/:id/share-token` (with auth) → obtain `token`
2. `GET /api/share/:token` (no auth header) → HTTP 401

**Expected:** HTTP 200 with public shipment data

**Actual:** HTTP 401 `{"error":"Unauthorized"}`

**Fix (one-line change at server.js:1440):**
```js
app.use("/api", (req, res, next) =>
  req.path.startsWith("/auth/") || req.path === "/health" || req.path.startsWith("/share/")
    ? next()
    : auth()(req, res, next)
);
```

**Verification after fix:** TC-029 and TC-030 should both pass. TC-029 should return HTTP 200 with shipment tracking JSON. TC-030 should return HTTP 400 with `"Invalid or tampered link"` once the HMAC validation in the route handler can execute.

---

## Test Observations and Notes

### 1. Package.json Missing `"type":"module"` Warning
All three Node test files use ES module syntax (`import http from "node:http"`), but `package.json` lacks `"type": "module"`. Node emits a performance warning on each run. This does not affect test results but adds noise. Recommend adding `"type": "module"` to `package.json`.

### 2. TC-039 Endpoint Name Mismatch
The test case definition in `TEST-CASES.md` uses `/api/ports` (returns 404). The correct endpoint is `/api/port-locations` (as documented in `CLAUDE.md`). The application endpoint is correct; the test case has a typo. Corrected during execution.

### 3. AI Agent Disabled by Default
`GET /api/ai/settings` returns `{"enabled":false}`. The AI chat UI (✦ button) and `POST /api/ai/chat` are gated by the `ai_agent_enabled` app_setting, which defaults to `0`. This is correct behaviour per the v0.26.0 spec.

### 4. Schedule Search Returns Mock Data
`GET /api/schedules/search` returns mock sailing data (`isMock: true`) because no Maersk API key is configured in `app_settings`. This is correct behaviour — the endpoint degrades gracefully to mock data with a visual indicator in the UI.

### 5. Finance Endpoint Has No Role Check
`GET /api/margin/summary` has no explicit `requireRole` guard in `routes/finance.js`. The global auth middleware ensures only authenticated users can access it, but any authenticated role (viewer, operator, admin) can retrieve margin data. The per-user `can_view_finance` flag is only enforced client-side in `App.jsx`. A server-side enforcement check is recommended.

### 6. `savedBy` Field Requires Auth Context
The `savedBy` field on schedule records correctly records the user ID/name of the saving user. This was verified in the schedules test suite (`savedBy is present` assertion passes).

---

## Test Coverage Matrix

| Feature Area | TC IDs | Pass | Fail | Coverage |
|---|---|---|---|---|
| Authentication | TC-001 to TC-007 | 7 | 0 | Full |
| Shipments CRUD | TC-008 to TC-017 | 10 | 0 | Full |
| Containers | TC-018 to TC-020 | 3 | 0 | Full |
| Kanban Tickets | TC-021 to TC-027 | 7 | 0 | Full |
| Share / Tracking | TC-028 to TC-031 | 2 | 2 | Partial (blocked by BUG-001) |
| Cost Lines | TC-032 to TC-035 | 4 | 0 | Full |
| Finance Gating | TC-036 to TC-037 | 2 | 0 | Full |
| MDM Data | TC-038 to TC-040 | 3 | 0 | Full |
| Exports | TC-041 to TC-042 | 2 | 0 | Full |
| System / Health | TC-043 to TC-050 | 6 | 0 | Full |
| **Total** | | **46** | **2** | |

---

## Resolution Log (2026-07-10)

All bugs and observations identified in this report have been resolved. Full Cypress test run on 2026-07-10 shows **74 passing / 1 pending (expected) / 0 failing** across 5 suites.

### BUG-001 — RESOLVED
**Fix:** `server.js:1440` — added `/share/` to auth middleware whitelist:
```js
app.use("/api", (req, res, next) =>
  req.path.startsWith("/auth/") || req.path === "/health" || req.path.startsWith("/share/")
    ? next() : auth()(req, res, next)
);
```
**Also fixed:** `routes/share.js` container query used incorrect column names (`count`, `weight_kg`). Corrected to `size, type, container_number AS containerNumber, gross_weight_kg AS grossWeightKg`.
**TC-029 and TC-030:** Now PASS (sharing.cy.js 13/13 ✅).

### Observation 5 — RESOLVED
**Fix:** `routes/finance.js` — added `auth()` middleware and `canViewFinance` backend check:
```js
app.get("/api/margin/summary", auth(), (req, res) => {
  const u = req.user;
  const roles = Array.isArray(u.roles) ? u.roles : [u.role || 'viewer'];
  if (!roles.includes('admin') && !u.canViewFinance)
    return err(res, "Finance access not enabled for your account", 403);
  // ...
```
**TC-036 updated:** Finance endpoint now correctly requires auth and checks `canViewFinance` per user.

### Additional Bugs Fixed (found during Cypress test implementation)

| Bug | Component | Fix |
|---|---|---|
| Kanban `PUT /api/tickets/:id` crash on partial body (undefined title → SQLite error) | `routes/kanban.js` | Fetch existing record first; use DB values as defaults for all omitted fields |
| Kanban ticket link test mismatch — test called `POST /api/ticket-links` (wrong route) | `cypress/e2e/kanban.cy.js` | Updated test to use `POST /api/tickets/:id/links` with `{ toId, linkType: "Blocks" }` |
| Container list test checked `res.body.containers` on shipment detail (not embedded) | `cypress/e2e/containers.cy.js` | Updated test to use `GET /api/containers?shipmentId=...` |

### Final Cypress Suite Results

| Suite | Tests | Passing | Failing | Pending |
|---|---|---|---|---|
| smoke.cy.js | 20 | 20 | 0 | 0 |
| kanban.cy.js | 15 | 15 | 0 | 0 |
| containers.cy.js | 13 | 12 | 0 | 1 (skipped — no Central contract seeded) |
| users-finance.cy.js | 14 | 14 | 0 | 0 |
| sharing.cy.js | 13 | 13 | 0 | 0 |
| **Total** | **75** | **74** | **0** | **1** |

---

## Test Run — 2026-10-21 (Where to book, Epic TKT-KFGL81)

**Build:** the working tree after Epic TKT-KFGL81 (weekly space, Where to book, the out-of-order
verdict, the steering report), uncommitted. pglite database, the full dev stack, CI's rate limits.

| Layer | Result |
|---|---|
| Backend tests (`npm test` chain, run file by file) | **107/107 files passed** |
| Frontend unit tests (Vitest) | **336/336** in 28 files |
| Browser tests (Cypress, Electron) | **280/280** in 34 specs, none skipped, 10 min 4 s |

**New test files**

| File | Tests | Result |
|---|---|---|
| tests/weekly-space.test.js | 30 | PASS |
| tests/where-to-book.test.js | 23 | PASS |
| tests/steering-verdict.test.js (verdicts + the steering report) | 21 | PASS |
| src/utils/isoWeek.test.js | 8 | PASS |
| src/components/shared/WhereToBook.test.jsx | 10 | PASS |
| src/components/dashboard/SteeringReport.test.jsx | 4 | PASS |
| cypress/e2e/where-to-book.cy.js | 4 | PASS |

Tests extended: `contractConsumption.test.js` (weekly space per week of the range),
`spaceConfigTable.test.js` (the weekly row and its MQC on the period total), and
`SpaceConfigurationsPage.test.jsx` (the Per week choice is saved).

**Cypress, per spec (all passed):** A_login 31 · A_smoke 20 · booking-carrier-answers 3 · booking-escalation 5 · booking-settings-report 2 ·
carrier-agents 2 · carrier-booking-lifecycle 3 · carrier-booking-negative 5 · containers 21 ·
customs-filing-lifecycle 2 · customs-filing-negative 8 · dcsa-demo-carrier 5 · document-generation 2 ·
invoice-reversal 8 · kanban 15 · lane-steering 3 · main-vessel-carrier-changes 5 · pending-revalidation 10 ·
schedule-catalog-search 5 · schedule-generator 8 · schedule-leg-cascade 2 · schedules-happy-path 2 ·
schedules 12 · sharing 13 · shipment-crud 21 · shipment-detail-walkthrough 4 · shipment-edit-delete 4 ·
shipment-form 3 · shipment-reorg 5 · spot-offers 8 · trade-manager-role 11 · transit-suggestion 14 ·
users-finance 14 · where-to-book 4.

**Manual cases:** TC-051 – TC-062 (TEST-CASES.md Area 11), all PASS through the automated tests
named in each.

**Problems found while building and testing**

| # | What happened | Outcome |
|---|---|---|
| 1 | Reading only a customer's own space on their own steering line made an option with no own space uncapped. It also stopped the no-answer switch moving a booking to #2 (booking-carrier-answers.test.js, 6 failures) | Rule refined: a customer's own line uses their own space when they have some on the contract, else the contract's general space. Recorded in the scope doc and ARCHITECTURE.md §8.39 |
| 2 | Sending a reason alone re-judged the verdict against the space available at that moment, so an out-of-order verdict could flip to steered | Fixed: a reason alone updates only the reason (`reasonOnly`) |
| 3 | The per-week explanation on the space configuration form was hidden behind a hover hint | Shown as a visible note |

Leftover data after the runs: no Lane Steering lines and no weekly space configurations (checked
through the API).

### Follow-up, 2026-10-21: the SI Cutoff calendar opened in the wrong place

Reported from the Shipping Instructions page: the SI Cutoff calendar opened at the bottom-right of
the screen instead of under the field. The page's glass cards set `backdrop-filter`, which makes a
card the reference box for `position: fixed`, so the calendar's screen coordinates were applied
from the card's corner. `DatePicker` now renders its calendar on `<body>` (as `ColumnFilter` and
`HsCodeCombobox` already do), and its outside-click check also accepts clicks inside the calendar.

| Check | Result |
|---|---|
| New `src/components/primitives/DatePicker.test.jsx` | **3/3**. Each of the two halves of the fix was removed in turn, and the matching test failed |
| Frontend unit tests (Vitest) | **339/339** in 29 files |
| Real browser, SHP-K0D3U6's Shipping Instructions page | The calendar opens 6px under SI Cutoff, on its left edge; clicking the 15th sets "15 Oct 2026 · 09:00"; a click outside closes it. Nothing was saved |
| Cypress | Not re-run, on a wrong claim that no spec opens a calendar: `lane-steering.cy.js` does (`#ls-to`). See the CI #126 follow-up below |

### Follow-up, 2026-10-21: CI #126 (v0.91.11, 0d4aa12) failed in Cypress

CI's Cypress job exited with code 3: three failures, all in `lane-steering.cy.js`. Reproduced on a
local CI replica (a clean clone, empty database, `npm run seed`, `LOGIN_RATE_MAX=200`).

- **Cause.** The date picker fix above moved the calendar to `<body>`. The spec opened the Lane
  Steering pop-up's Valid To calendar and looked for its buttons inside the field (`#ls-to`), so it
  found nothing. Tests 2 and 3 build on the lane test 1 creates, so they failed with it. The empty
  database played no part. The earlier spec search had matched `#ls-to` and wrongly set it aside.
- **Fix.** The calendar carries `id="<field id>-calendar"`, and the spec finds `#ls-to-calendar` with
  `withinSubject: null`, since the calendar sits outside the pop-up's `within()` scope.
  `DatePicker.test.jsx` checks the id.
- **Search redone properly.** All 44 `<DatePicker>` uses were parsed (multi-line), and every id was
  matched against every spec, along with the calendar's own button texts. Only `lane-steering.cy.js`
  opens a calendar.

### 2026-10-21: House B/L Story 1, the issue rules (Epic TKT-C7EBU3, TKT-E8R1UF)

| Check | Result |
|---|---|
| New `tests/house-bl-issue-rules.test.js` | **25/25**, including two issues racing (one 200, one 409) |
| Related backend files | `house-bl-lifecycle` 23/23, `carrier-booking` 159/159, `document-templates` 16/16, `office-mail` 31/31, `receivables-gross` 29/29, `document-signing` 16/16, `shipment-crud` 35/35, `invoice-reversal` 20/20 |
| Vitest | **339/339** |
| Cypress | `carrier-booking-lifecycle` 3/3, `document-generation` 2/2 |
| Real browser, scratch shipment SHP-EGVHEL | The issued House B/L shows Void and no ✕; Void asks for a reason and leaves it voided |

Found on the way and fixed: any voided document (invoices too) showed a Draft badge, and a type whose only
document was voided counted as a draft. Voided rows now say Voided, and such a type counts as missing.

### 2026-10-21: House B/L high-importance gaps, server side (Epic TKT-C7EBU3)

| Check | Result |
|---|---|
| New `tests/house-bl-record.test.js` | **40/40** (packages, record, readiness, on board vs received, release) |
| New `tests/house-bl-ebl.test.js` | **23/23** (issuance, ISSU/BREQ, endorse, SREQ → SURR/SREJ, AREQ, credential) |
| `house-bl-issue-rules`, `house-bl-lifecycle` (moved onto the ready-shipment helper) | **25/25**, **23/23** |
| Full backend suite, file by file | **110/110 files** |
| Vitest | **339/339** |
| Cypress | `document-generation`, `carrier-booking-lifecycle`, `containers`, `lane-steering`, `shipment-crud`: **50/50** |
| Startup migration on the dev database | 14 House B/L records from the existing BL01s; a restart adds none |

Found on the way and fixed: deleting a BL01 that the carrier booking linked failed with a 500 (foreign key).

### 2026-10-21: House B/L screens (Epic TKT-C7EBU3, from the approved mockup)

| Check | Result |
|---|---|
| New Vitest `HouseBlPanel.test.jsx`, `houseBlPrint.test.js` (+ the package codes mirror in `dcsaCodes.test.js`) | **10/10**, **5/5** |
| Vitest | **355/355** in 31 files |
| New Cypress `house-bl.cy.js` | **3/3** (issue → originals → release; packages fix via Cargo; eBL via Test Tools) |
| Full Cypress suite | **282/283**; the one failure (`spot-offers`, first test) was a burst of HTTP 502s from the Vite proxy, and the spec passed 8/8 on its own straight after |
| Backend: the four House B/L files, `organization`, `multi-entity-accounting`, `customer-statements`, `gl-export`, `document-signing`, `carrier-booking` | all green (25, 23, 40, 23, 64, 29, 73, 33, 16, 159) |
| Real browser (demo shipment SHP-S4NC8S, kept) | ready → issued; the release dialog with its checks and override; the container form's Packages and Kind; the Cargo row "1,200 CT" |

Found in the browser and fixed: moving from one shipment to another by hash kept the panel's "what the B/L says"
choice from the first shipment (SHP-NLWJFQ, not loaded → Received for shipment) on the second. The panel is now keyed
by shipment.

### 2026-10-24: House B/L, the remaining gaps (Epic TKT-C7EBU3, mockup CnuymDL2eUEnxnD8oDtj57)

| Check | Result |
|---|---|
| New `tests/house-bl-series.test.js` (G5 number series, G6 amendments, G21 overdue tasks) | **44/44** |
| New `tests/house-bl-content.test.js` (G11, G12, G14, G16, G17, G18; every DCSA document checked against the spec) | **38/38** |
| Full backend suite, file by file (CI rate-limit settings) | **112/112** files |
| Vitest | **367/367** in 31 files (`HouseBlPanel` 16, `houseBlPrint` 11) |
| Full Cypress suite | **286/286** in 35 specs (`house-bl` 6, `carrier-booking-lifecycle` links an MB01) |
| Build | OK |
| Real browser (demo shipment SHP-LL4EZI, kept: NLRTM → ESALG → USNYC + truck, two selling charges) | ready with the series number; issued 3 originals, 2 copies with charges; the printed BL01 (number, transshipment, on-carriage, charges table); originals log; changed since issue; surrender for amendment → version 2 pending; Conditions "Consignee on the B/L"; container UN number check; office prefix preview |

Found and fixed on the way: the Copies box turned an emptied value into 0 at once, so typing "1" gave 10 (Cypress
caught it); the amending view showed no history and reset originals, copies and charges instead of keeping version
1's; a page holding the shipment from before the number was taken would have saved a blank B/L number over the series
number (a blank now keeps an issued or series number); "changed since issue" flagged the vessels on B/Ls issued before
the vessel role was added (the role is now ignored there).

### 2026-10-27: The DCSA message review (TKT-6SOX30, ARCHITECTURE.md §8.41)

| Check | Result |
|---|---|
| New `tests/dcsa-messages.test.js` (booking body, conditions and booking office; VGM 1.0; Shipping Instructions 3.0, through the built-in carrier) | **39/39** |
| `carrier-integrations` (+ SI notifications: signed but invalid → 400, unknown reference → 404) | **34/34** |
| `booking-escalations` (+ instructions for another carrier naming no contract → 400) | **40/40** |
| Full backend suite, file by file (CI rate-limit settings) | **113/113** files (first pass 109/113, see below) |
| Vitest | **367/367** in 31 files |
| Full Cypress suite | **286/286** in 35 specs |
| Build | OK |

Found and fixed on the way:
- A rebook to another carrier kept the old carrier's contract or quote and would have sent it to the new carrier.
  The first full pass caught three escalation tests that still expected that, and one test shipment
  (`shipment-detail-consistency`) with no contract reference.
- The rebook now drops the old contract and books on the contract the instructions name.
- Instructions for another carrier that name no contract are refused when they are sent. Before, they half-applied
  the rebook: the shipment moved to the new carrier and no booking went out.

### 2026-10-28: DCSA phases 4–6 (Master B/L, VGM declarations, carrier events; ARCHITECTURE.md §8.42)

| Check | Result |
|---|---|
| New `tests/dcsa-documents-events.test.js` (Master B/L draft, compare, approve, issue, surrender, void; SI update and cancel; House B/Ls in the SI; VGM declarations with evidence and VG01; T&T pull and push, corrections, retractions; OVS vessel times; AIS as fallback; the sweeps; milestone template matchers) | **63/63** |
| `dcsa-messages` (consignee identifying code; a draft Master B/L is the carrier's acceptance) | **39/39** |
| `carrier-integrations` (+ the T&T push receiver: signed, `API-Version`, `feedbackElements`) | **37/37** |
| `dcsa-lifecycle` (events pulled as SHIPMENT, TRANSPORT and EQUIPMENT; a re-pull adds nothing) | **33/33** |
| Full backend suite, file by file (CI rate-limit settings) | **114/114** files |
| Vitest | **371/371** in 32 files (new `MasterBlPanel` 4) |
| Full Cypress suite | **290/290** in 36 specs (new `dcsa-documents-events` 4); see below |
| Build | OK |
| Real browser (demo shipment SHP-AQ1FIM, kept) | Shipping Instructions with the carrier's state and the Master B/L card (folded, critical facts, differences on top, all fields, approve); VGM service page with evidence, declarations history, attach and Generate VG01; Milestones with the sea-leg times, the carrier's events and the DCSA tags; Test Tools DCSA Carrier tabs |

The full Cypress run first ended 286/290: `shipment-detail-walkthrough` (the Parties page still loading after 8 s)
and `shipment-edit-delete` (the License Agreement modal over the Edit form, the startup-gate race
`cy.dismissStartupGates` describes). Neither touches the new screens and the server log shows no error; both
specs passed 8/8 on their own straight after.

A read-only review (spec conformance, correctness, data and migrations, tests) ran before the screens were built.
Its findings were fixed, among them: transport-document notifications that carry only the document's reference
(they were answered 404), the notification spellings VOID and SURRENDER_FOR_*, an SI update the carrier hasn't
worked in yet (PENDING_UPDATE) shown as Submitted, events applied out of order (now by `eventUpdatedDateTime`), a
retraction that left its leg time and container event behind, a redraft that kept the old approval, Cargo Released
completed by a release document as well as the B/L, a boot crash when old BL01 rows break the new unique index, and
the VGM history lost when a container was removed.

### 2026-10-29: The remaining DCSA phases (Master B/L amendment, equipment and seals, Arrival Notice, Port Call; ARCHITECTURE.md §8.43)

| Check | Result |
|---|---|
| New `tests/dcsa-amend-equip-arrival.test.js` (the amendment round trip; ISO codes, 45' units, seals with their source, the booking by ISO code with its reefer set point, the SI with no reefer settings; the Arrival Notice pushed and announced, versions, ETA, free time filled and settled, accruals; Port Call berth times) | **53/53** |
| `dcsa-standards` (+ the seal sources against eBL 3.0's Seal.source) | **55/55** |
| `carrier-booking` (the booking's equipment and DG lines now keyed by ISO code: 45G1, 22G1) | **161/161** (first pass 157/161, the old keys) |
| Full backend suite, file by file (CI rate-limit settings, all services up) | **115/115** files |
| Vitest | **378/378** in 33 files (`MasterBlPanel` 7, new `ShipmentArrivalNoticePage` 4) |
| Full Cypress suite | **293/293** in 37 specs (new `dcsa-amend-equip-arrival` 3); see below |
| Build | OK |

The full Cypress run first ended 291/293: `carrier-booking-negative` hit the License Agreement startup-gate race (the
modal covering the page). It touches none of the new screens and passed 5/5 on its own straight after.

Found and fixed on the way:
- The Shipping Instructions sent reefer settings, which SI 3.0 doesn't define, so a reefer with a set temperature
  could never be submitted. They stay on the booking.
- The booking's reefer set points and DG summary had to follow the equipment lines' new key (the ISO code); the
  reefer one would otherwise have dropped every set point.
- A client re-sending a container with its old seal list and a changed `sealNumber` kept the old seal; the changed
  number now replaces the first seal.
- Port Call ids are UUIDs (the spec says so).
- CLAUDE.md had lost the §8.42 routes entries and patterns paragraph (a slip in that day's update): restored with §8.43's.

### 2026-10-29: The House B/L audit's fixes, dangerous goods in the DCSA booking, the shipper's DG emergency contact (ARCHITECTURE.md §8.44)

| Check | Result |
|---|---|
| New `tests/house-bl-audit-fixes.test.js` (originals out and back and what they block; void admin only and its refusals; a live eBL; shipped on board by every container and the local day; the issuer's SCAC; the on-board notation; the shipper's approval and STALE; clauses; House vs Master) | **36/36** |
| `carrier-booking` (DG declared per ISO line, refusals naming what's missing, the shipper's contact with all four fields, a valid Booking 2.0 request) | **168/168** |
| `container-packages` (the customer's DG contact round trip: kept, refused, cleared) | **46/46** |
| `customer-service-toggle` (the same through the customer service, remote mode) | **54/54** |
| Full backend suite, file by file (CI rate-limit settings, all services up) | **116/116** files |
| Vitest | **383/383** in 34 files (new `dgDeclaration` 3; `houseBlPrint` 13) |
| `house-bl.cy.js` with the default export office's SCAC blanked first (as on CI's empty database) | **6/6**; the spec's own setup put the SCAC back |
| Full Cypress suite | **293/293** in 37 specs, first run |
| Build | OK |

Found and fixed on the way:
- The readiness rule for the issuer's SCAC would have failed `house-bl.cy.js` on CI: it passed locally only because a
  backend test had already given the dev database's Rotterdam Branch a SCAC. The spec now provisions a complete legal
  entity itself, like `ensureIssuingEntity`.
- The User Manual said any user could void an issued House B/L, that the first loaded container dates it, and that a
  telex release needs no originals back; corrected to the new rules.
- `customer-hierarchy` failed 2 checks once in a batch run and passed 17/17 on its own straight after and in the full run;
  it doesn't touch the changed code.

Not covered yet: the new controls (originals returned, the on-board notation, House vs Master, the shipper's approval,
clauses, Void disabled with its reason, the customer's DG contact form, App Settings without its Compliance tab) wait for
mockup 12f412e9; until then their rules are tested through the API only.

### 2026-10-29, later: the shipper's DG contact form, the 0.91.12 release audit's fixes (ARCHITECTURE.md §8.44), the release run

| Check | Result |
|---|---|
| New `cypress/e2e/customer-dg-contact.cy.js` (Profile → Dangerous goods: the name-and-phone and phone rules hold Save, all four fields saved, unticking clears; App Settings has no Compliance tab) | **2/2** |
| `house-bl-audit-fixes` (+ R1: no delete of a shipment with an issued House B/L or a live eBL) | **38/38** |
| `dcsa-simulator` (+ R2: the demo carrier's API refuses no token and the wrong one) | **26/26** |
| `dcsa-amend-equip-arrival` (+ R3: a notice reaches only the demo carrier's own booking; R4: a Completed shipment takes no notice and no berth time) | **56/56** |
| `dcsa-messages` (+ R5: the retired VGM Simulator is gone) | **40/40** |
| Full backend suite, file by file (CI rate-limit settings, all services up) | **116/116** files (see below) |
| Vitest | **383/383** in 34 files |
| Full Cypress suite | **295/295** in 38 specs, first run |
| Build | OK |

The backend run first ended 102/116: 14 consecutive files failed with `ECONNRESET` or a 90-second timeout, then every
later file passed. The helper services had been started from a shell that had exited, and those 14 files go through
them. With every service restarted, the 14 passed (customer credit control 83, compliance screening 26, hierarchy 17,
carrier agents 41, classified locations 32, password reset 30, rate limiting 6, contract improvements 39, carrier
mismatch 33, export fields 19, workflow 26, contract routings 55, commodity codes 12, space config lines 30).

Still open: R6 (Test Tools' demo lists aren't filtered by the user's shipment access) and R7 (two unused exports). The
House B/L panel's new controls wait for screens 1–4 of mockup 12f412e9.

### 2026-11-02: The » Advance bar on shipment pages (TKT-ACI6J1, ARCHITECTURE.md §8.45)

| Check | Result |
|---|---|
| New `src/shipmentNavSequence.test.js` (the admin-saved order, a group's rows one by one, cancelled and "Other" services left out, Delivery under Booking & Routing, no Accounting for a trade manager, Review steps, the last row, stale saved orders) | **9/9** |
| New `src/components/shared/ShipmentAdvanceBar.test.jsx` (against the real `api.js` shape: names and opens the next row, the side on a service row, flashes on a failed save check, gone on the last row with its width, the viewer's own tree, a service ordered without a page switch, Alt+→ only when the bar isn't covered) | **7/7** |
| `Modal` (+2: `keepAdvanceBar` lifts the bar over a prerequisite lock only) | **14/14** |
| New `cypress/e2e/shipment-advance-bar.cy.js` (» from the first row visits every sidebar row in order through the Carrier Booking and Customs Filing locks, no bar on the last; a half-filled container form keeps the page with the guard's error; Alt+→, not under a dialog) | **3/3** |
| Real-browser pass on SHP-AQ1FIM (16 rows; layout against header, footer and scroll area; Alt+→; the Request Service dialog; the Cargo save check with nothing saved; the Customs Filing lock; dark and light) | **19/19**, no console errors |
| Vitest | **406/406** in 37 files (includes the AI Assistant's `assistantKnowledge`, 5) |
| Full Cypress suite | **298/298** in 39 specs, after the `lane-steering` fix below (first run 295/298) |
| Build | OK |

Found and fixed on the way:
- **» was trapped on locked pages.** The Carrier Booking and Customs Filing prerequisite locks are dialogs with no
  close button; they covered the bar, so » stopped on them (seen live: Customs Filing on SHP-AQ1FIM; the first browser
  pass only got through because the lock rendered after the click). They now lift the bar above their backdrop
  (`Modal keepAdvanceBar`); every other dialog still covers it.
- **The scroll area's scrollbar sat under the bar** with the mockup's padding approach; the bar's width is a right
  margin on `main#app-scroll-main` instead.
- **`lane-steering.cy.js` failed 3/3 from November**, unrelated to the bar: it clicked › twice from the current month
  and expected December, which only held in October. It now pages forward until December (its fixture is 2026-12-31).
- The first full Cypress run hit the login limiter (429) from spec 6 on: the monolith had been started without CI's
  rate-limit settings. Restarted with them (TEST-PLAN.md §0), the suite ran clean apart from `lane-steering`.

Seen, not caused by this change: one `GET /api/shipments/:id/schedules` answered 502 "API proxy error: socket hang up"
through the Vite dev proxy during the browser pass (a dropped keep-alive connection); the request isn't one the bar
makes, and it didn't recur.

### 2026-11-06: Trade Horizon next: Contracts & Schedules, the shipment header, the » pill (ARCHITECTURE.md §8.47)

Run on the CI test copy (an empty database seeded the CI way, the monolith on :3001 with CI's settings, the services on
4002–4008, Vite on :5273); the developer's own stack was not running. Includes the EMO/IMO work of the same day (§8.46).

| Check | Result |
|---|---|
| New `src/pages/shipments/schedules/SchedulesParts.test.jsx` (the space panel's figures and this shipment's bucket, an older response with only `pendingTEU`, the charges fold, the live Save checks, no checks row on the classic table) | **14/14** |
| `ShipmentHeaderBar` (+6: the folded order, a dash for an empty party, the containers block and DG flag, ETD/ETA, ATD/ATA) | **15/15** |
| `tests/allocations-crud.test.js` (+1: `awaitingCarrierTEU` + `notBookedTEU` = `pendingTEU`) | **53/53** |
| Vitest | **449/449** in 40 files |
| Full Cypress suite in Edge | **298/298** in 39 specs, after the reruns below (first run 285 passed, 10 failed, 3 skipped) |
| Real-browser pass in Edge (Contracts & Schedules on a transshipment on weekly space, a sailed direct shipment, a shipment with no legs and a DG container; Overview, Cargo, Milestones & Events; the header expanded; dark and light) | as expected, no console errors (the only 404 is the favicon the test server doesn't serve) |
| Build | OK |

Found and fixed on the way:
- **The header cut its own dates.** The port name and its ETD/ETA shared one ellipsised line, so "Rotterdam · ETD 04…"
  lost the date. The date now has a line of its own.
- **"No legs yet" three times** on a shipment with no legs (the card note, the table's empty row and the checks row).
  In the pill look the empty row says what to do and the checks row waits for a leg.
- **`schedule-leg-cascade.cy.js` 0/2**: it selected a leg by clicking the middle of its row, which the pill look's wider
  columns put past the table's visible edge at Cypress's 1280px window. It now clicks the row's left edge.
- **The assistant's knowledge file**: the DFS §5.3 passage grew past the 420-word limit; the new space paragraph got its
  own bold label, so the builder splits there.

Not caused by the change: `booking-escalation`, `lane-steering` and `where-to-book` failed on the first run because the
demo data made for the screenshots (an "EU-N → NAM for everyone" Lane Steering line and a weekly MAEU space
configuration on NLRTM → USNYC) overlapped the lanes their own fixtures create. With those two rows removed from the test
copy, all three pass.

### 2026-11-06, evening: mockup v5–v9 built; route problems in one dialog; a contract that no longer fits comes off on Save

Run on the developer's own stack (`npm run dev`, CI's rate limits), restarted for the run and stopped after.

| Check | Result |
|---|---|
| 20 backend files against the restarted server (route-rules, where-to-book, steering-verdict, lane-steering, weekly-space, allocations-crud, schedules, shipment-crud, main-vessel-carrier-changes, …) | all pass |
| Vitest (+ `src/utils/applySailingToLegs.test.js`, 3) | **491/491** in 42 files |
| New `cypress/e2e/schedules-route-dialogs.cy.js` (TC-091, TC-092) | **3/3** |
| The 14 Contracts & Schedules-related Cypress specs in Edge | **73/73** |
| Real-browser pass in Edge, read-only (SHP-IOJNTD with a route; SHP-98N3LZ with no legs) | as expected, no console errors |
| Build | OK |

Found and fixed on the way:
- **A two-leg sailing on the blank leg** (`schedule-catalog-search.cy.js` 4/5): the transshipment branch of applying a
  sailing kept the existing sea leg's own port of loading, empty on the new blank leg, so Save refused "Port of Loading
  (POL) is required (leg 1)". Fixed in all three copies (this page, the New Shipment form, applySailingToLegs.js).
- **Save's contract check compared the routing line strictly**, so a shipment with no routing line recorded read as off
  its contract (before: Save refused; with the drop, it would have taken a fitting contract off). It now shares the
  header's rule (`stillOnContract`).
- **"1 days"** on the cargo-ready line and the days-to-ETA figure.
- **The route table's horizontal scrollbar was white in dark mode**: the box now takes the theme's color-scheme
  (`T.scheme`, and `HZ_LEGACY_THEME.scheme` for this page's table).

### 2026-11-07: Typed contract legs (option D: Pick-up / SEA / Delivery on contract lines; ARCHITECTURE.md §8.33)

Run on the developer's own data (pgdata and the contract service's database backed up first), the monolith alone
(contract, MDM and customer sources all local), the Contract Management Service from a scratchpad copy of its database,
Vite started and stopped by the test runner.

| Check | Result |
|---|---|
| Startup migration on the developer's data | 8 of 40 contracts typed, 0 skipped, the other 32 untouched; rates and routing ids kept (read back through the API) |
| New `tests/contract-typed-legs.test.js` (TC-094) | **29/29** |
| `tests/routing-lines.test.js` (the stored shapes, the barge line, the refusals) | **43/43** |
| `contract-haulage-types` 20, `contract-routings` 55, `where-to-book` 23, `allocations-crud` 53, `lane-steering` 27, `steering-verdict` 21, `weekly-space` 30, `route-rules` 22, `contract-improvements` 39 | all pass |
| 17 more files that create or match contracts (quotes, cost lines, rate reconciliation, space, freight audit, booking answers/escalation, pending revalidation, …) | all pass |
| Contract service: `contracts-crud` 24, `contracts-match` 10; monolith remote mode: `contract-service-toggle` 20, `contracts-remote-put-delete` 4 | all pass |
| Vitest (+ `haulageNeeds.test.js` 4; `routingLines.test.js` and `RoutingLinesEditor.test.jsx` rewritten, 43) | **511/511** in 43 files |
| New `cypress/e2e/contract-typed-legs.cy.js` (TC-093) + 15 specs on contracts, steering, the route table and shipments, in Edge | **128/128** |
| Build | OK |

Found on the way:
- **A container-yard carrier pick-up never matched a contract.** Shipment legs say "Container Yard", contract legs said
  "CY", and the matcher compared the strings; Schedule Search's CY routing terms found nothing either. Contract legs
  now use the shipment's names (the migration renames CY) and the matcher compares canonical names.
- **Old tests pinned "several places = one line each"** (routing-lines, contract-routings) and a remote-mode test
  counted legs in the old shape; updated to the typed shape (decision 1: several places on one leg).
- The editor's new By column made the line wider than the contract modal; columns tightened, the modal widened
  (820 → 900 px), and the table's horizontal scrollbar follows dark mode.

### 2026-11-07: v0.91.13 "Drayage" release — pre-release audit TKT-YZ2EON and the full regression

The pre-release audit of everything since v0.91.12 (ARCHITECTURE.md §11) found 2 medium and 2 low; all four were fixed
before the release (TC-095–TC-097). Then the full regression, run CI-style: the monolith on the developer's data, the
document-distribution and contract-management services from scratchpad copies of their databases, pdf-render, CI's
rate-limit settings, Vite started and stopped by the runner.

| Check | Result |
|---|---|
| New `tests/release-audit-0913.test.js` (A1, A2) | **9/9** |
| Full backend: every file in `npm test` plus the distribution and contract-service suites, each on its own | **130/130** files (first run 128: two fixed, below) |
| Vitest | **514/514** in 43 files |
| Full Cypress suite in Edge | **303/303** in 41 specs, first run |
| Build | OK |

Found on the way:
- `tests/ais-integration.test.js` sent a manual correction whose ETA (15 Sep) came before its ETD (three days ago): the
  server now refuses a leg that arrives before it departs (the route rules). The test's dates now run forward.
- `tests/main-vessel-carrier-changes.test.js` found no demo transshipments: the new audit test had saved a real HLCU
  NLRTM → USNYC sailing, and a real (catalog) sailing on a lane hides the demo ones. The test no longer saves a sailing
  (the sea leg is enough for the booking), and the three fixture sailing rows left on that lane were removed.

### Runs between 2026-11-07 and 2026-11-21, recorded late

These runs were reported in the commits and ARCHITECTURE.md but not here.
- **2026-11-14, v0.91.15 "Collect" (88af8e8):** the CI replica on an empty database 136/136 backend files, Vitest 576/576,
  Cypress 302 passed + 1 skipped by design.
- **2026-11-17, carrier offices (885e6c5):** CI #137 failed in the Cypress job only: `lane-steering.cy.js` sailed on a
  fixed date (2026-11-16) while the steering line it makes starts today. Fixed in 04c53d1 (the ETD is now relative to today).
- **2026-11-18, the Carrier Booking's folds (§8.54):** backend 135/135 on the replica, Vitest 590,
  `carrier-booking-folds.cy.js` 4/4 and seven related specs 38/38 in Edge.
- **2026-11-20, the trucker's run (§8.56):** `tests/haulage-stops.test.js` 58/58 and 14 related files on the replica,
  Vitest 592, an Edge pass on Pickup and Delivery.

### 2026-11-21: v0.91.16 "Gatehouse" — the full regression after the audit of the trucker's run

Run on fddbec4 (carrier offices, the Carrier Booking in Trade Horizon Next, the carrier's door in the booking, haulage
stops and Facilities, and the fixes of the audit TKT-YQQWJR), CI-style on the scratchpad replica: empty databases, the
seed, CI's rate-limit settings, the distribution, pdf-render and contract services, Vite started by the runner.

| Check | Result |
|---|---|
| Full backend: every file in `npm test` plus the distribution and contract-service suites, each on its own | **137/137** files, 4,550 checks |
| Vitest | **597/597** in 57 files |
| Cypress in Edge, one spec per run | **42/42** specs, **307** of 308 tests passed, 1 pending by design (`containers.cy.js`) |

Found on the way:
- **Edge 158 (updated 2026-11-18) and Cypress 15.21.0 no longer work together as before.** One `cypress run` with
  several specs crashes when it moves to the second spec ("* is not a valid URL"), so every spec now runs on its own,
  with a 15-minute limit each.
- **`spot-offers.cy.js` hung for eight hours.** Removing a spot offer asks "Remove spot offer …? Its BUY lines go with
  it." through the browser's `window.confirm`. Cypress's own `window:confirm` answer no longer reaches a confirm the page
  raises, and the open dialog froze the headless browser: no CPU, no answer over the debugging protocol. A two-line probe
  spec that only raises a confirm hung the same way, and the same steps replayed in plain Edge removed the offer, so the
  app was not at fault. The spec now stubs the page's confirm and checks it was asked once with that message: 8/8.
- **`trade-manager-role.cy.js` failed once** (the Carriers heading was not seen within 8 s), right after the hung spec was
  stopped; on its own it passed 11/11.

### 2026-11-22: reference data loaded by the server itself (ARCHITECTURE.md §8.57, unreleased)

Run on 1f1d85a plus the uncommitted change, CI-style on the scratchpad replica: empty databases and, for the first time,
**no seed step**. The reference data in the database is what the monolith's first start loaded. CI's rate-limit settings
were used, with `REFERENCE_DOWNLOADS=off`, as the workflow now sets it.

| Check | Result |
|---|---|
| First start on an empty database | up in 5.3–8.5 s; all nine datasets loaded (14,270 ports, 211 countries, 185 lane assignments, 33 regions, 68 carriers, 294 commodities, 48 HS codes, 14 trade lanes, 350 vessels) |
| Second start | up in 1.4–1.6 s, nothing loaded |
| Full backend: every file in `npm test` plus the distribution and contract-service suites, each on its own | **138/138** files, 4,592 checks (the new `reference-data.test.js`: 37) |
| Vitest | **597/597** in 57 files |
| Production build | OK |

Checked by hand on the same empty databases:
- Loaded as production, the vessels were skipped and everything else loaded in 0.4 s.
- A renamed port, a deleted country and a deleted carrier stayed as they were on the next start; `npm run seed` brought
  them back and refreshed the port.
- With downloads on, the SMDG list arrived after the first start (1,259 terminals at 735 ports, 20 at NLRTM) and was not
  fetched again on the second.
- On a copy of the user's database from 2026-11-20 (seeded the old way), the first load added nothing (every file row was
  already there) and took 0.3 s.

Cypress in Edge, one spec per run on the same seed-less setup (the workflow's Cypress job no longer seeds either): the
specs that lean hardest on the reference data, `A_smoke`, `lane-steering`, `shipment-form` and `transit-suggestion`
(country lanes and transit days): **4/4** specs, **40/40** tests. The full 42-spec run was not repeated (no screen changed
beyond wording). Not run: a start with no internet access (covered by the retry-wait unit check only).

### 2026-11-22: v0.91.17 "Gazetteer" — after the audit (TKT-QXISZ8) and the spreadsheet-dates fix

The same CI-style setup (empty databases, no seed step, `REFERENCE_DOWNLOADS=off`), with the audit's fixes R1–R3 and the
SMDG date reader.

| Check | Result |
|---|---|
| Full backend, each file on its own | **138/138 files (4,601 checks)** |
| Vitest | **597/597** in 57 files |
| Production build | OK |

By hand on the replica: a real Reset Demo Data (118 tables cleared) kept 1,259 terminals, 48 HS codes and the load
records; a carrier deleted before it stayed deleted after a restart, and the list wasn't downloaded again. The user's own
SMDG upload (re-saved with US dates) now reads all 1,259 Valid from and 546 Last change dates.

### 2026-11-23: the spreadsheet's leading zeros (unreleased)

The SMDG import warns about a spreadsheet re-save's digit-only codes and keeps an existing terminal instead of adding a
copy whose code lost its zeros (ARCHITECTURE.md §8.57). On the CI replica's empty databases with no seed step:
`tests/haulage-stops.test.js` **81/81**, `tests/reference-data.test.js` 38/38, `tests/admin-reset.test.js` 14/14. By hand
on the replica: the first start downloaded the list (1,259 terminals); uploading the user's own Excel copy then updated
1,258, added none, read its dates as month/day/year and kept CNWEI 00001 for the file's CNWEI 1, still 1,259 terminals.
The user's database: Update from SMDG filled the dates; the bad duplicate FAC-SMDG-CNWEI-1 was deleted (1,259 terminals,
no port and name twice).

### 2026-11-24: v0.91.18 "Notation" — the booking request, D1, the House B/L screens and the audit (TKT-T3QZ6Z)

The same CI-style setup (empty databases, no seed step, `REFERENCE_DOWNLOADS=off`), with everything in ARCHITECTURE.md §8.58
and the audit's fixes A–E.

| Check | Result |
|---|---|
| Full backend, each file on its own | **140/140 files (138 in the full run; its 2 freight-audit files, failing on a name clash in routes/carrier-invoices.js, pass 96/96 after the fix)** |
| Vitest | **610/610 in 58 files** |
| Cypress, every spec, one per run in Edge | **42/42 specs, 308 of 309 tests (1 pending by design)** |
| Production build | OK |

A first full run (2026-11-23) read Cypress 8/42 for nothing: the replica's clone lacked 68 tracked files (the manual's
screenshots among them, so Vite failed on every page). The clone is now synced by content (scratchpad `replica-sync.cjs`)
and the run repeated. The audit's live checks (an untouched FOB shipment booked, a dangerous goods send refused, a Completed
shipment, an off-list Freight Terms) ran on the replica before and after the fixes (`tests/release-audit-0918.test.js`).

### 2026-11-24: the carrier booking fixes and the send audit (TKT-K7ICYT, unreleased)

The gap review's High bugs B1, B2, B3, L1, L2 (B4 with B1) and the send audit's findings A1–A9 (TKT-4AZSZA), server side;
ARCHITECTURE.md §8.59. The screens wait for mockup 4623b3c4. Same CI-style setup (empty databases, no seed step,
`REFERENCE_DOWNLOADS=off`).

| Check | Result |
|---|---|
| Full backend, each file on its own | **141/141 files** (with the new `tests/carrier-booking-fixes.test.js`, 59 checks) |
| Vitest | **612/612 in 58 files** (2 new: the printed ports, `houseBlPrint.test.js`) |
| Cypress | not run: no screen changed yet |

The first run of the new test found a regression in the fix itself, kept: with every DG container short of a fact, the refusal
stopped naming the shipper's missing emergency contact; fixed. It also showed that DCSA SI 3.0.3 has no dangerous goods on
the shipper's side, so the SI builder's own DG block had been getting complete DG shipments' instructions refused (A2).

### 2026-11-25: round 2 of the carrier booking fixes (unreleased)

The approved screens (DG facts, the Booking & Review banners, Test Tools "What the carrier received", DG01), the carrier's
pick-up place for inland terminals (P1), the door-place warning (P2), changed since sent (L3, server), withdrawing an amendment
(L5, server), confirmed bookings addressed by their booking number (A10), the form's reefer fix (A11). TC-120.

| Check | Result |
|---|---|
| Full backend, each file on its own | **141/141 files** (`carrier-booking-fixes.test.js` 72 checks) |
| Vitest | **624/624 in 61 files** |
| Cypress, one spec per run in Edge | **7/7 specs, 29/29 tests**: the new `carrier-booking-fixes.cy.js` 4/4, and `booking-carrier-answers`, `carrier-booking-lifecycle`, `carrier-booking-negative`, `dcsa-amend-equip-arrival`, `dcsa-demo-carrier`, `house-bl` 25/25 |
| Production build | OK |

`dcsa-lifecycle.test.js` needed one change: its fake carrier and its PUT check now expect the booking number once confirmed (A10).

### 2026-11-25: round 3 of the carrier booking fixes (unreleased)

Mockup 4623b3c4 version 2 approved: the changed-since-sent card (L3), Withdraw the amendment (L5), a partial confirmation
counted in space (L4, option A, with the demo carrier's Confirm in part), "Pick up at" / "Deliver at" on a carrier's door leg
with a country mismatch refused (P2, option A). TC-121.

| Check | Result |
|---|---|
| Full backend, each file on its own | **141/141 files** (`carrier-booking-fixes.test.js` 83 checks) |
| Vitest | **627/627 in 61 files** |
| Cypress, one spec per run in Edge | `carrier-booking-fixes.cy.js` **8/8**; `carrier-booking-folds`, `schedules`, `schedules-route-dialogs`, `schedules-happy-path`, `shipment-form` **26/26** |
| Production build | OK |

Found while testing: after Send update to carrier, the banner kept asking for the update until the carrier's acknowledgement
arrived, so a fast click could send it twice. It now says "Update sent" as soon as it goes (`bookingBanner.js`). The L3 card's
equipment text now carries the line's weight; a weight change used to read the same on both sides.

### 2026-11-25: F1–F5, the booking's DCSA fields from what CargoDesk holds (unreleased)

Other parties (N1, N2, NAC), volumes, extended HS codes, Schedule B, export licences, the carrier's carriage modes, the date at
an inland place of receipt, the routing reference; the request's format version for "changed since sent". TC-122.

| Check | Result |
|---|---|
| Full backend, each file on its own | **142/142 files** (the new `booking-request-fields.test.js` 18 checks) |
| A built request with every new field | valid DCSA Booking 2.0.4 (`validateOutbound`) |
| "Changed since sent" on a copy of the user's database, two sweeps | 199 open bookings checked: **0** flagged for CargoDesk's own format change (193 would have been without the baseline), the **12** whose sailing or contract really changed still flagged, the same on both sweeps |

Found while checking: the request sent HS codes only in the field Booking 2.0.4 deprecates (`HSCodes`); it now sends
`extendedHSCodes` too. The gap review's F1 named the contract's named account as the service contract owner; DCSA's owner is
the party that signed the contract, so the named account goes as NAC and the owner waits for the user.

### 2026-11-25/27: F1–F4's screens (fifth round, unreleased)

Shipper-owned and non-operating containers, a reefer's settings, substitution, the arrival window, purchase orders, the eBL
platform, the empty pick-up from the Pickup plan, the contract's "Signed by". TC-123.

| Check | Result |
|---|---|
| Full backend on the CI replica (empty database, no seed step), each file on its own, 2026-11-27 | **142/143 files**; the one failure (`main-vessel-carrier-changes.test.js`, 40/41) came from the new test, fixed below |
| After the fix, on a fresh replica database: `booking-request-equipment.test.js` then `main-vessel-carrier-changes.test.js` | **26/26** and **41/41** |
| Vitest | **630/630** in 62 files |
| Cypress `carrier-booking-fixes.cy.js` in Edge, with the F1–F4 screens (2026-11-25) | **12/12** |
| Every booking, SI and VGM body the new test builds | valid DCSA Booking 2.0.4, eBL 3.0.3 and VGM 1.0 (`validateOutbound`), the written Conditions included |

Found while testing: the new `booking-request-equipment.test.js` (9th in `npm test`) saved a real MAEU sailing NLRTM → USNYC
16 days out and left it. A saved sailing comes before the demo schedules in Schedule Search, so the 93rd file's search on that
lane found no demo transshipments. The application works as designed; the test now removes its sailing when it ends, like its
contract and depot. The 2026-11-25 full run had passed only because the new test didn't exist yet.

### 2026-11-27: the CarrierBooking API Hub and the CMA CGM connector, server side (unreleased)

CMA CGM booked through its own API (Booking Request 1.12.0) beside the canonical DCSA booking, against a demo CMA CGM; OAuth2 and
API-key sign-in for every carrier; the dangerous goods' net weight. TC-124.

| Check | Result |
|---|---|
| Full backend on the CI replica (empty database, no seed step), each file on its own | **145/145 files** (the two new ones included) |
| `cmacgm-connector.test.js` after the last changes (behalfOf required, the preview, LEI named), with 4 neighbouring booking files | **74/74**; the four **83/83, 26/26, 170/170, 40/40** |
| `cmacgm-spec-drift.test.js` against CMA's live OpenAPI file | CMA still publishes **1.12.0**; every field CargoDesk sends is there with its type, nothing new required |
| Vitest | **630/630** in 62 files (one unhandled error on the first run only, not seen in two reruns; its text wasn't captured) |
| The research document's example: DCSA 2.0.4 + the extension through the mapper | CMA's example field for field, valid against CargoDesk's schema of CMA's request |

Found while building: CMA's packaging list has no UN/ECE Rec 21 field (goodsPackaging left out; optional at CMA); CMA requires
the DG net weight, which CargoDesk didn't record (added as DCSA netWeight for every carrier); a party's other identifying codes
(an LEI) were dropped without a word (now named); without a partner code the booking would have gone as our own (now refused,
question 4).

### 2026-12-01: the booking against DCSA Booking 2.0.4's state diagram (unreleased)

Every use case of the diagram (UC1–UC14) checked; five gaps fixed (UC2/UC6 repeated asks, UC10 with an amendment waiting, UC12
COMPLETED, UC13 updates while a cancellation waits, the note on amendments and the Master B/L). TC-125.

| Check | Result |
|---|---|
| Full backend on the CI replica (empty database, no seed step), each file on its own | **146/146 files** (the new `dcsa-booking-states.test.js` 15 checks) |
| Vitest | **630/630** in 62 files; one unhandled error, not a failure (see below) |

Found while testing: the CI replica's `node_modules` had been deleted (a temp-folder cleanup), so the first run hung at the
first start; the replica now links the repo's `node_modules` (and `services/mdm`'s). The Vitest unhandled error, also seen
once on 2026-11-27, comes from `App.test.jsx`: the landing page's weather widget (`LandingPage.jsx` fetchWeather) calls
open-meteo over the network, and a reply that lands after the test environment is torn down sets state with no `window`. It
depends on network timing; no test fails from it. Not fixed (outside this check).

### 2026-12-02: the CMA CGM screens and carrier connection errors (unreleased)

The CMA CGM booking screens as the user answered on 2026-12-01 (H8, TC-126), and carrier connection errors with the carrier health
check, Send update only when something changed, the timeout's wait (B5) and the archive (TKT-CDKTEN, TC-127; ARCHITECTURE.md §8.62).

| Check | Result |
|---|---|
| Full backend on the CI replica (empty database, no seed step), each file on its own | **147/147 files** (the new `carrier-connection-errors.test.js` 28 checks; `cmacgm-connector.test.js` 87 checks with the H8 reads and the CMA timeout) |
| Vitest | **661/661** in 65 files (new: `CarrierExtensionFold.test.jsx`, `CarrierApiScreens.test.jsx`, `CarrierConnectionScreens.test.jsx`; banner, Details page and DG facts cases); no unhandled error |
| Edge, CI replica, dark and light | Carrier Integrations (sign-in, Test sign-in), the CMA details fold, Before you send, a booking sent to the demo CMA CGM and confirmed from Test Tools; the connection line (down, not reached, timeout), Review with nothing changed (Send update off, saying why), the known outage, System Health → Carriers, the admins' bell, the reference lookup, Test Tools' next answers; no page errors |

Found while testing:
- **Out-of-order carrier notifications (pre-existing, fixed).** Notifications are sent in order but can arrive out of order. A late
  "cancellation received" put a cancelled booking's carrier state back to CONFIRMED / CANCELLATION_RECEIVED (seen in
  `dcsa-booking-states.test.js` once Send update stopped going unchanged and the timing shifted). The webhook now ignores a
  notification older than the newest applied (CloudEvent `time`, `carrier_bookings.carrier_event_time`).
- Node's `fetch` reports a blocked port (e.g. 9) as "bad port" with no network code: the test's closed port is 59999.
- Older tests sent unchanged updates (now refused, NOTHING_CHANGED): `dcsa-lifecycle`, `dcsa-simulator` and `dcsa-booking-states`
  weigh a container again first.
- The demo carrier's own timeout resolves itself: its late notification is matched by our reference, as designed. The waiting state was
  photographed against a local port that accepts and never answers.
- The suite's PDF render service left its headless Edge running after the run; stopped by its profile.

### 2026-12-21: Reason Codes and Charge Codes switched on and off instead of deleted (uncommitted)

The user: "allow the user to activate or deactivate them, this way any company that uses specific codes can customize the reasons
without having to delete them". A "Retired" checkbox already existed, hidden in each code's dialog; the mockup
(https://claude.ai/artifact/4G5XHgZjz6m9hqnaP4c5tS, the real lists) drew five points, all decided as drawn. ARCHITECTURE.md §8.76,
TC-151.

| Change | What |
|---|---|
| The switch | `ActiveSwitch.jsx`: on each row and in the dialog in place of Retired; All · Active · Inactive; "Inactive since"; both lists' rows carry `active`, PUT takes `active` or `retired` |
| The guard | lib/reason-codes.js `lastOfKind`: switching off, taking a kind off, or removing the last active code of a function: 409, the page shows why |
| Other | lib/charge-codes.js: Other can't be switched off or removed (409); its switch is locked |
| Words | "switch it off instead" for a code in use; a charge typed while off: "… is inactive on the Charge Codes list" (the browser's copy in src/utils/chargeCodes.js too, parity test 4/4) |

| Run | Result |
|---|---|
| `tests/reason-codes.test.js` on the CI replica | **26/26** (+11: active both ways, an edit keeping it off, the guard on switching off, on taking the kind away and on removing, everything put back) |
| `tests/charge-codes.test.js` | **65/65** (+7: active both ways, Other refused by `active` and `retired`, not removed, still active) |
| Unchanged suites that retire codes or pick reasons | `validation-dependants` 23, `where-to-book-phase2` 32, `steering-dashboard` 33, `release-audit-0923` 15, `contract-removed` 21, `invoice-collections` 40, `release-audit-0913` 10 |
| Vitest `MdmReasonCodesPage` + `MdmChargeCodeListPage` | **8/8 + 8/8** (+3 each); all **918/918 in 91 files** |
| Cypress in Edge, built app | `reason-codes-active` **2/2** (new), `where-to-book` 4/4, `where-to-book-dialog` 2/2, `contract-lookup` 3/3 |

The guard isn't exercised in Cypress: it needs the seeded codes switched off, and specs share one database per job. The backend test
covers it and puts every code back in a `finally`.

The pre-push run (2026-12-22), everything CI runs on the replica: Vitest **918/918 in 91 files**; backend **187/187 files** in CI's
order on one start; Cypress job 1 **200/200 in 5:30** and job 2 **157/157 in 4:50** on the built app in Edge (the production
bundle, 4,079 KiB; `/api` through :5173).

### 2026-12-23/24: Line agents under Suppliers, their desks, and booking by e-mail (uncommitted)

The user: "let's think the best way on how to handle the line agents and their profiles", then four answers, then "take a look at
other TMS apps and use your best judgement. most important is to remove the agents from the customers list and have the proper
configs". Mockup https://claude.ai/artifact/KaaUFMeFtLp7X5X9E1vZ9Y (edition 2, every point decided). ARCHITECTURE.md §8.77, TC-152.

| Change | What |
|---|---|
| Line Agents | Master Data → Suppliers (hub) → Line Agents: one profile per agency and carrier (a carrier office), tax number (Same company), six desks, coverage edited on the profile; the carrier's profile read-only |
| Desks used | the DCSA booking office's contact; Send by e-mail by document with the desk's Cc; Freight Audit's dispute e-mail; the Arrival Notice's release request |
| Booking by e-mail | no DCSA connection: the BR01 to the booking agent's Bookings desk (shown, changeable, kept on the booking), the carrier's answer recorded on Booking & Review, updates and cancellations by e-mail; "Book by e-mail" on the carrier stops the demo carrier standing in |
| Customers | the 69 test agent records deleted from the user's database (backup first); 7 filtered out of the committed sample data |

| Run | Result |
|---|---|
| `tests/line-agents.test.js` (new) | **27/27** |
| `tests/booking-by-email.test.js` (new, a fake SMTP server) | **31/31** |
| `tests/carrier-offices.test.js` | **70/70** (+1: the booking office's contact is the Bookings desk) |
| Vitest `lineAgentDesks.parity` 7, `MdmLineAgentsPage` 8, `BookingByEmail` 11 (new) | all **944/944 in 94 files** |
| Backend, every file in CI's order on one start (replica) | **189/189 files** |
| Cypress job 1 (built app, Edge) | **200/200** |
| Cypress job 2 | first run **155/157**: `carrier-offices.cy.js` found the profile's "Add a port or country" row too wide for its half-page frame at 1,250 px (the country list sat under Side; the second failure followed from it). Fixed (two rows of two); re-run **157/157** |
| Edge pass on the replica, dark and light | Suppliers, Line Agents, a profile (desks, Same company, coverage), the edit dialog, the carrier's profile (read-only coverage, Connection with Book by e-mail), Carrier Booking → Details' e-mail panel (the Bookings desk and its Cc filled in): no page errors, no 404s, no sideways scroll |

Outside production the demo carrier stands in for every carrier without a connection, so the e-mail path is reachable locally and in
tests only with the carrier's "Book by e-mail" ticked (the backend test does that).

### 2026-12-24: the pre-release audit of 0.91.25 (TKT-MKZ0B4) and the release run

Everything since v0.91.24, read path by path (ARCHITECTURE.md §11). Six findings, all fixed: A2 (high) the e-mail cancellation in
the shared cancel helper, so every path that cancels an e-mailed booking tells the agent; A1 an e-mailed answer must fit the
booking's state; A3 only a BR01 attached; A4 the imported-shipment guard for the new e-mails; A5 the banner for an e-mailed booking
(there was none); A6 the no-connection refusal names the e-mail path.

| Run | Result |
|---|---|
| `tests/release-audit-0925.test.js` (new) | **19/19** (first run 17/19: two expectations of the test were wrong, the code right) |
| Suites through the cancel helper | `booking-escalation-book` 23/23, `shipment-split` 37/37, `booking-by-email` 31/31, `carrier-offices` 70/70 |
| Vitest `bookingBanner` | +1 |
| The release run, everything CI runs (replica) | backend **190/190 files** in CI's order on one start; Vitest **945/945 in 94 files**; Cypress job 1 **200/200 in 5:13** and job 2 **157/157 in 4:26** on the built app in Edge (production bundle 4,128 KiB) |

### 2026-12-21: the pre-push run of everything CI runs (the Cypress split, the idle fix and the contract lookup together)

The user: "run the tests first, then create the commit and push … better than having additional failures on github". On the CI
replica, the way the three CI jobs run, with all three changes in place:

| Job | Result |
|---|---|
| Frontend: Vitest, all files | **912/912 in 91 files** (the first run: 911/912, `assistantKnowledge.test.js`: data/assistant-knowledge.json was stale after the User Manual and DFS edits; rebuilt with `npm run build:assistant-knowledge`, 216 passages) |
| Backend: the monolith and all seven services, one start, the 187 files in CI's order (`npm test`'s 168, then every service suite and toggle) | **186/187**; `space-config-contract-first.test.js` 81/82 (below), then **5 runs of it, 82/82 each**, with `allocations-crud` 53/53, `space-config-lines` 32/32, `where-to-book` 23/23 |
| Cypress job 1 of 2 (all 8 processes, `vite build` with NODE_ENV=production, `vite preview`, Edge) | **152/152 in 5:10** (build 13.2 s; the production bundle, 4,073 KiB; `/api` through :5173 200) |
| Cypress job 2 of 2 | **203/203 in 4:28** (build 13.4 s) |

The backend failure was a real bug, older than this work: routes/allocations.js reads a space configuration's added routings back
`ORDER BY created_at, id`, and two routings added in one save usually got the same millisecond, so they came back in the order of
their random ids. The /match check expected the first one sent; it passed in earlier runs (and CI #151) by chance. Rows saved
together now get increasing timestamps and keep the order given.

### 2026-12-21: the contract lookup, the contract search as one table (uncommitted)

The user asked to redesign the contract lookup for lanes without steering on Option A of the September Contract Consumption mockup,
with three changes (Best Buy Rate for Consumption, the reference for Routing, the routing count under the contract number). The
mockup (https://claude.ai/artifact/AEzqoSoEjAgKE1q61kfmWp, real rows of the user's Shanghai → Jebel Ali lane) drew those and seven
points; all seven were decided as drawn. ARCHITECTURE.md §8.75, TC-150.

| Change | What |
|---|---|
| The table | `src/components/shared/ContractLookup.jsx` + `src/utils/contractLookup.js` (pure): contract numbers → references → route lines, Use this routing, Confirm selection; rendered by `ContractPickerModal` where no steering covers the lane and after "Don't use the steering" |
| Best buy rate, Rates USD | the server's price for the shipment's containers; each type's ocean freight from the price's new `types`; before there are containers, `oceanRates` now on every `/api/contracts/match` result (lib/contract-price.js) |
| Space in the rows | Remaining per reference; booking a routing books into its configuration (the warning past it); the skip reason only when the routing picked has no configuration while another row has room |
| Marks | "2 of 3 routings fit"; "Not this shipment's principal"; Suggested on the reference a full one points to, with the buy difference |

| Run | Result |
|---|---|
| `tests/contract-price.test.js` | **24/24** (+8: types, oceanRates) |
| The suites that call /api/contracts/match, on the CI replica with all services | **8/8 files**: contract-applies-to 10, contract-haulage-types 20, contract-routings 55, contract-service-toggle 20 (local and remote), contract-typed-legs 30, quoting-rfq 66, where-to-book-phase2 32 |
| Vitest `contractLookup.test.js` + `ContractLookup.test.jsx` (new) | **16/16 + 10/10** |
| Vitest, all files | **912/912 in 91 files** |
| Cypress in Edge, built app (`vite preview`, as CI) | `contract-lookup` **3/3** (new) in 0:11, `where-to-book-dialog` **2/2** in 0:09 |
| The same on the dev server (StrictMode) | **3/3** in 0:20, **2/2** in 0:12 |

Found by the real-browser screenshots, fixed before the second run: at Cypress's 1,280 px window the table was wider than the
pop-up and the Remaining column was cut. The validity takes two lines across two years and the space figures wrap; the table now
fits. Every process the runs started is stopped (the services through their shutdown routes, the PDF service's Edge by its
profile).

### 2026-12-21: idle sign-out ends the session at the timeout (uncommitted)

Found while reviewing the slow Cypress specs. The idle check runs every 15 seconds, and less often in a background tab or after
the computer slept. Activity wrote a fresh time without looking at the old one, so someone who came back after the timeout and
moved the mouse or typed before the next check kept the session open. Fixed in `src/hooks/useIdleLogout.js`:

| Change | What |
|---|---|
| Activity after the timeout | reads the shared last-activity time first; once the timeout has passed it signs out (the usual idle sign-out: edits that pass are saved, the rest discarded) instead of writing a fresh time |
| Coming back to the tab | a tab that becomes visible again, or a window that gets the focus back, checks at once instead of waiting for its slowed timer |
| Once per sign-in | activity and the check share one guard, so the sign-out runs once |

| Run | Result |
|---|---|
| `src/hooks/useIdleLogout.test.jsx` (new, fake clock) | **14/14**; the same file against the old hook: 4 fail (activity after the timeout, the repeat guard, visible again, focus back) |
| Vitest, all files | **886/886 in 89 files** |
| `leave-page-registry.cy.js` in Edge on the CI replica, built app (`vite preview`, as CI) | **10/10 in 0:43** (0:54 in the earlier full built-app run) |
| The same on the dev server (StrictMode) | **10/10 in 0:58** (78 s in `cypress/spec-timings.json`) |

The spec's first idle case still signs out through the 15-second check; the second now moves the mouse after setting the
last-activity time far back and expects the sign-out within 5 seconds, so both ways in are covered (TC-132, step 10). Every
process the runs started is stopped, the PDF service's Edge included.

### 2026-12-21: CI's Cypress job split in two and run against the built app (uncommitted)

CI #151's Cypress job took 15.6 of its 20 minutes, and every new spec took it closer. Before the change, every test file was
backed up to `Git-CargoDesk/backups/tests-2026-12-21-5451205.zip` (343 files: `tests/`, `cypress/`, the services' tests, the
Vitest files, the test configs, `package.json` and the workflow).

| Change | What |
|---|---|
| Two parallel Cypress jobs | `scripts/cypress-shards.cjs` shares the specs out from `cypress/spec-timings.json` (every spec in exactly one job, longest first into the lighter job; a spec with no time counts as the median); each job has its own runner and empty database |
| The built app | The jobs run `npm run build` (NODE_ENV=production) and `vite preview` on :5173 instead of the dev server; `vite.config.js` gives the preview server the same `/api` pipe |
| A limit on the step | Run Cypress stops at 17 minutes, under the job's 20, so a run that hangs still uploads its screenshots |
| A test for the split | `tests/cypress-shards.test.js`, 28 checks (every spec in exactly one job for one to five jobs; the same split every time; the times read from GitHub's and a local log), last in `npm test` |

Reviewed and left alone: the five slowest specs (house-bl, leave-page-registry, A_login, carrier-booking-fixes, spot-offers)
already build their data through the API, and their time goes on the screens they test. Fixed waits in all specs come to 6 s.

On the CI replica (Edge, NODE_ENV=test, each run on emptied databases):

| Run | Result |
|---|---|
| Job 1 of 2 alone, dev server (27 specs) | **204/204 in 6:48** |
| Job 2 of 2 alone, dev server (23 specs) | **148/148 in 6:47** |
| All 50 specs in one run, built app (`vite preview`) | **352/352 in 9:43** (the two runs above: 13:35); A_login 13 s against 41 s |
| CI's new job step for step, job 1 of 2: all 8 processes, `vite build`, `vite preview` from the repo's config, Cypress | **204/204 in 5:46** (build 16.5 s) |
| The same, job 2 of 2 | **148/148 in 5:23** (build 22.3 s) |
| `vite build` with NODE_ENV=test against production | test: React's development build (its warnings in the bundle, 7.8 MB); production: none, 4.1 MB. Hence NODE_ENV=production on the build step |
| `/api` through the dev and the preview server (new `vite.config.js`) | both piped (502 from the pipe with no monolith), the page 200 |
| `tests/cypress-shards.test.js` | **28/28** |

Also seen: the preview server logged one WebSocket reset ("ws proxy socket error: ECONNRESET") during A_login, which reloads the
page between short tests; no test failed. The times file comes from dev-server runs; under the built app's times the split is
292 s against 270 s. Refresh it from the first CI run's two job logs (`--update`).

### 2026-12-21: the board's bugs fixed, and CI made to run every suite (5451205, CI #151 green)

The user: "let's fix all bugs first then do the CI run".

| Ticket | Fix | Test |
|---|---|---|
| TKT-YX752L (bug) | One carrier's sailings (`ctx.carrierSailings`: an escalation's Book as instructed, the no-answer switch, a split part, the demo spot desk) are the stored ones AND the carrier's, the same voyage once; the stored ones alone used to answer when there were any, so the shipment's own saved sailing hid the carrier's others | `booking-escalations` +4: a saved sailing on the lane and the carrier's beside it. With the old shortcut put back (on the replica only) the check fails, offering only the stored sailing |
| TKT-57BVA1 (bug) | A customer's derived roles come in one order (Shipper, Consignee, Notify Party, Principal, then the party roles) in all four places they are built | `customers-table` (+2: the table, the older list, GET …/roles) and `customer-service-toggle` (remote) check the exact order |
| TKT-4PWPNA (bug) | Space Configurations' columns trimmed from 1,242 px to 1,152 px | In Edge on the replica: at 1500 px, and 1500 px less a scrollbar, no sideways scroll, the Actions column visible, every header on one line, contract numbers unbroken, light and dark |
| TKT-6ZIWPB (task) | CLAUDE.md no longer calls server.js's routes dead code: two are left, both live (the dev shutdown, the page fallback) | — |
| TKT-F13Z84 (CI) | CI starts all seven services and runs every service's suite and toggle; the three files no script ran joined `npm test` (`sso-enforce-exclusive` last); `screening-service-toggle` brings its own sanctions entry to an empty list (never over a real one); the backend job's limit 15 → 25 min (measured) | Below |

Found by the first full run (185/186): with the screening test's own entry on the list, `customer-service-toggle` ran its screening
section for the first time on an empty database and looked for a real OFAC name that wasn't there. It and
`customer-compliance-screening` now take the real entry when the list has it, else the list's first entry. In CI's order on a reset
database: the compliance test skips (no list), the screening toggle 15/15 (its own entry), the customer toggle 54/54 (its
screening section now runs on CI), the compliance test again 26/26.

On the CI replica's emptied databases (Node 22, TZ=UTC, no seed step), as the new CI job runs:

| Check | Result |
|---|---|
| The monolith and all seven services started once; `npm test` (167 files), then every service suite and toggle (19), in CI's order | **186/186 files in 709 s** (the first run 722 s, 185/186, above) |
| Vitest | **872/872 in 88 files** |
| Cypress, all 50 specs in Edge (three runs) | **352/352** |
| Production build | OK |

Also found: one run's data setup lost a request to "other side closed" (Node's fetch reusing a closed connection); it did not
come back in three more runs, and no server error was logged.

### 2026-12-20: the full system test after v0.91.24, with the QA pass's missing tests written (5451205, CI #151 green)

The QA pass over Ready for Testing and In Testing (2026-12-20) left six tickets partial for want of a test: the carrier
offices audit's F2–F5 and F7 (TKT-IFZANU) and the first-start audit's R3 (TKT-QXISZ8). The tests now written:

| Ticket | Test |
|---|---|
| F2 TKT-R6GRMW, the office named after the Line Agent party when its customer can't be read | `tests/audit-fixes-coverage.test.js` (new, unit level, no server; in the chain after `release-audit-0924`) |
| F3 TKT-AX74CD, History only on a change ("X → X", "null → null") | `tests/carrier-offices.test.js`: a hand-picked office kept by the coverage pass with no new event; an office left empty by hand stays empty after a port change, with no "null → null" line. A copy with the old unguarded line fails both |
| F4 TKT-MNEV5C, an office since set inactive kept in the tile | `SchedulesParts.test.jsx`: listed, selected and marked "(inactive)", so Save keeps it |
| F5 TKT-FEYDOZ, "Not recorded" picked as the issuer kept | `tests/carrier-offices.test.js`: a carrier invoice saved with `issuingOfficeId: null` stays empty |
| F7 TKT-FZCDNN, a carrier office's screening hit shown | `ComplianceCarrierOffices.test.jsx` (new, 3: the phase lists the offices, a hit marks its row and the phase header, none without offices) and `audit-fixes-coverage` (the names screened per role) |
| R3 TKT-39M0YA, a History line that fails doesn't fail the import | `audit-fixes-coverage`: the SMDG first-start import with the History write failing is counted as done, no retry, the warning logged |

The flaky test: `tests/mdm-service-toggle.test.js` named its scratch ports `TG` + the last five digits of the time, and a UN/LOCODE
has no 0 or 1, so a time with either digit was refused. The codes are now letters worked out from the time.

On the CI replica's emptied databases (Node 22, TZ=UTC, no seed step):

| Check | Result |
|---|---|
| The `npm test` chain, each file read on its own | **164/164 files** (55 + 55 + 54, a server start each) |
| CI's service suites (distribution, document distribution, contract service and its toggle) | **8/8 files** |
| The other services (MDM, Screening, Kanban, Customers; CI doesn't run them) | **14/14 files**. `mdm-service-toggle` 22/22 four times in one run. `screening-service-toggle` 14/14 once the replica had synced the OFAC list (it needs one real entry; on an empty database it fails that precondition). `customer-service-toggle` 47/47 twice, after its stale check was fixed (below) |
| The three files no script runs (`office-side-permissions`, `sso-enforce-exclusive`, `ai-assistant`) | **3/3 files** (52, 12, 82) |
| Vitest | **872/872 in 88 files** |
| Cypress, all 50 specs in Edge (three runs) | **352/352** |
| Production build | OK |

Found by the run: `tests/customer-service-toggle.test.js` expected a CIF shipment's shipper to hold the Shipper role alone. Since
v0.91.14 the principal follows the Incoterm (§8.51), so that customer is the principal too; the roles also come back in no fixed
order. The check now expects both, in any order. CI never runs this file, which is why it went unnoticed.

### 2026-12-11: CI #147 after the v0.91.22 push: the backend job red, a test race

Frontend tests and Cypress were green. The backend job stopped at chain file #60, `tests/booking-notices.test.js` (51 passed, 5
failed), so the 101 files after it never ran. The cause was in the test, not the product: the cancellation and roll checks waited
only for the shipment's notice count, then read the newest notice at once. A notice is claimed (status `sending`, no subject yet)
before its e-mail goes out, and on CI the check read it 15 ms after the claim. The other three failures followed from that: the
late mail landed inside the next section's count, and the roll check read the previous mail. Locally the mail was always out first.

The fix: those checks wait until the notice has left `sending` (`nthSentFor`), the roll's mail is read by its own position, and the
cleanup puts the office's answers back to the six usual ones (a rerun's first check had failed on them).

| Check | Result |
|---|---|
| The fixed test on an emptied database (Node 22, TZ=UTC, one server start, as on CI) | **56/56** |
| Proof: a copy whose fake SMTP server answers 400 ms late | **the committed test fails CI's three checks; the fixed one 54/54** (a rerun: the two "no mail account yet" checks are skipped by design) |
| The rerun on the same database | **54/54** |
| Every chain file from booking-notices to the end, then the service suites (Node 22, TZ=UTC, one start) | **101/101 files** |

### 2026-12-11: v0.91.22 "Tariff" release run (phase 2b, C1–C3, K1, R6/R7, TKT-OM8V4W, audit TKT-T391WX)

On the CI replica's emptied databases (no seed step, CI's environment), after the audit's six fixes. Everything built since
v0.91.21 had run on the replica file by file while it was built (TEST-PLAN.md, each feature's line); this is the first full run.

| Check | Result |
|---|---|
| Backend, every file on its own | **161/161 files (159/161 in the full run: definitions-registries, not updated for K1, and the audit test's own check, both fixed, then 28/28 and 20/20)**; `tests/office-side-permissions.test.js` (outside the npm chain) **52/52** |
| The audit's own checks | **`tests/release-audit-0922.test.js` 20/20** (A2 runs lib/booking-notices.js with a PDF renderer that fails, no server needed) |
| Vitest | **783/783 in 81 files** |
| Cypress in Edge | **339/340 in one run of all 46 specs (the one failure: every request answered 502 for a moment late in the run; leave-page-registry alone 10/10)** |
| Production build | OK |

The audit (TKT-T391WX, ARCHITECTURE.md §11): A1 a put-back on an imported shipment answered "No active booking integration" (nothing
was sent: the request runs in the imported-shipment context), now 409 IMPORTED_SHIPMENT; A2 a BC01 that couldn't be rendered stopped
the carrier-answer e-mail; A3 two GL Export runs at once reported each other's held-back lines; A4 a charge name only a Charge Default
line or a GL mapping used could be renamed; A5 an office save without the switch switched the e-mails off; A6 a recipient's name went
into the To header with angle brackets or line breaks. The PDF render service's headless Edge processes stopped by their profile after
each run.

Found by the full run (159/161 the first time): `tests/definitions-registries.test.js`, outside K1's file-by-file set, created automated
charge definitions labelled "Test Handling Fee" and others the Charge Codes list doesn't have, which K1 refuses on purpose (a
definition's label is the charge on the line it adds). The test now adds its labels to the list first (`ensureChargeNames`) and checks
that a label off the list is refused: 28/28. The other failure was the audit test's own check of GET …/put-back, which expected 200 or
409 where the answer is 400 "isn't a part of a split order" (correct for a shipment that isn't a split part); the check was fixed.

### 2026-12-04: v0.91.21 "Survey" release run (phases 3 and 4, the Next restyle, audit TKT-T9YOX9)

On the CI replica's emptied databases, after the audit's fix (A1, the refused-save list).

| Check | Result |
|---|---|
| Backend, every file on its own | **153/153 files**; `tests/office-side-permissions.test.js` (outside the npm chain) **52/52** |
| Vitest | **736/736 in 73 files** |
| Cypress in Edge, every spec in one run | **45/46 specs, 339/340 tests** (15:14). The one failure: `recheck-on-open` "a save the rules refuse…": the save was still answering after the spec's 10 s (the app's "Processing…" over it, other requests waiting), late in the run. Alone, on a reset database: `recheck-on-open` 5/5 (21 s), `shipment-detail-walkthrough` 4/4, `house-bl` 6/6. The spec's three waits on a save's answer are 30 s now; rerun 5/5 |
| Production build | OK |

The PDF render service's headless Edge processes stopped by their profile after each run.

### 2026-12-04: Parties & Offices and Conditions in Trade Horizon Next (ARCHITECTURE.md §8.65, TC-134)

The two pages redrawn from the approved mockup 2DgaCBJh: a section nav with the page's one glowing action, framed sections,
facts in a grid; every field and action kept with its id and test id.

| Check | Result |
|---|---|
| Vitest | **`src/pages/shipments/PartiesConditionsNext.test.jsx` 7/7** (new: both navs and their actions, every Conditions field with "—" when empty, the re-check's marks on the new facts and tiles, a locked shipment without Edit, the party places, the Offices frame, the add-office pick by department, the additional parties); the full suite in the release run above |
| Unbound identifiers in the 7 changed files (Babel scope scan) | none |
| Production build | OK |
| Edge on the CI replica, dark and light | a complete FCL export (Central MAEU, FOB, two 40HC, a VGM service, a customs broker) and its QA copy with no shipper and no Incoterm: both pages render with no page error, no 404, nothing wider than the window; the copy's shipper tile and Incoterm fact marked, the summary linking across; Edit parties / Edit conditions open and cancel; Reassign opens, fills and cancels (nothing reassigned); the inactive offices fold opens |
| The user's database (read only) | the pass stopped at the change-password gate: the test account's password has expired there and is never changed |

Found on the way: the controlling office's name sat in the middle of its tile (the tile stretches to the billing tile's height):
fixed, it sits at the top. The User Manual's three Parties & Offices screenshots retaken on a fresh replica database; its tip
about line agents (replaced by carrier offices on 2026-11-16) now describes the carrier's offices.

### 2026-12-04: validation phase 4, re-check on open (uncommitted)

`GET /api/shipments/:id/check`, the summary under the header, the marks on the fields, a refused save's list (§8.64, TC-133).

| Check | Result |
|---|---|
| Backend on the CI replica | **`validation-check` 13/13** (new), `validation-shipment` 32/32, `validation-routes` 40/40 |
| Vitest | **727/727 in 72 files** (new: `src/components/shared/ShipmentCheck.test.jsx` 8/8) |
| Cypress on the CI replica in Edge, every spec | **46/46 specs, 340/340 tests** (12:12; new: `recheck-on-open.cy.js` 5/5) |
| Production build | OK |

The PDF render service's headless Edge processes (8) stopped by their profile after the run.

### 2026-12-04: validation phase 3, the rest (TKT-A5T5YD, uncommitted)

Every remaining shipment-page editor on the registry (the Master B/L's step form and by-eye ticks, the transport document card, the
Pickup/Delivery stops and times, the Loading plan, Cost Entry and Invoice Entry's line form, the House B/L draft's settings, the
service request dialog, the carrier extensions); fields that save when they're left covered by the registry itself (it blurs the
focused field and waits for `trackSave`); the New/Edit Shipment form on it (its discard confirm gone); idle sign-out saves what
passes and discards the rest, nothing kept on the computer (the user's decision); the single-slot shim removed.

| Check | Result |
|---|---|
| Vitest | **719/719 in 71 files** (`src/navigationGuard.test.jsx` 11/11: new, a field that saves when it's left is blurred and its save waited for, a refused one keeps the page, a save already on its way is waited for, idle sign-out tries every editor and writes nothing to storage) |
| Cypress on the CI replica in Edge, every spec | **44/45 specs, 332/333 tests** (12:04). The one failure was this change's: `A_login.cy.js` "email field is focused on load": the address check (now run on every change of address) took the focus off the sign-in form when the app moved a signed-out user to #login. Fixed: it runs only while signed in. Rerun: **`A_login` 31/31, `leave-page-registry` 10/10** (new: Back saves a Loading plan note still in focus, Back saves the service request dialog, the New Shipment form untouched / half filled / Cancel, idle sign-out saves what passes, idle sign-out discards the rest and says which, the number found in neither storage) |
| Unbound identifiers in the changed files (Babel scope scan) | none |
| Production build | OK |

### 2026-12-04: validation phase 3, leaving a page saves first (TKT-A5T5YD, in progress, uncommitted)

The editor registry and every way out of a page; 13 shipment-page editors on it (ARCHITECTURE.md §8.64 lists them and the ones left).

| Check | Result |
|---|---|
| Vitest | **715/715 in 71 files** (new: `src/navigationGuard.test.jsx` 7/7: order, only dirty editors, the first refusal stops and reveals, a throw is a refusal, unregistering, the hook) |
| Cypress on the CI replica in Edge | **`leave-page-registry.cy.js` 5/5** (new: Back refused, a change of address saves first, Sign Out refused, Sign Out saves first, the tab's close warning); `shipment-advance-bar` 3/3, `containers` 20/20 (1 pending by design), `schedules-route-dialogs` 4/4, `schedules-happy-path` 2/2, `shipment-detail-walkthrough` 4/4 |
| Unbound identifiers in the 14 changed files (Babel scope scan) | none |
| Production build | OK |

Changed on the way: the » spec typed nothing into its new container form and expected a refusal; an untouched form now has nothing
to lose and lets the user go, so the spec types an invalid number first. The first run of the new spec looked for `#svcvgm-notes`:
the `Textarea` primitive doesn't pass its `id` on, so the spec finds the Details section's textarea instead.

### 2026-12-04: v0.91.20 "Tally" — validation phases 2c–2e and the pre-release audit (TKT-VP6HMB; audit TKT-90NLYC)

The CI replica's empty databases, everything uncommitted. Phase 2c: the route (the legs meet, a sea leg with a vessel names its
carrier, the save rule on every leg write including DELETE) and saved sailings' dates. 2d: the container import's duplicates and
the service types. 2e: a document's prerequisites on the server. Then the audit of everything since v0.91.19.

| Check | Result |
|---|---|
| Full backend, every file on its own | **152/152 files** (144 in the full run; the 8 that failed were fixtures breaking the new rules, all passing after the fixes below; new: `tests/validation-routes.test.js` 40/40, in the chain after `validation-shipment`) |
| After the audit fix (A1), the schedule files | `schedule-catalog` 77/77, `schedules` 53/53, `pending-revalidation` 19/19 |
| Vitest | **708/708 in 70 files** (new: `src/utils/docRequirements.parity.test.js`; `legChain.parity.test.js` now compares the handover kind; `shipmentServicePages.parity.test.js` the service types) |
| Cypress, every spec in ONE run in Edge | **44/44 specs, 325/325 tests** (10 min 30 s) |
| Outside the npm chain, touched by the codemod | `tests/office-side-permissions.test.js` 52/52 |
| Production build | OK, from `c:\…` and from `C:\…` (see the correction below) |

The fixtures that broke the new rules:
- **A pick-up ending at a port's container yard** while the sea leg starts at the port's terminal (the screen has refused that
  route since 837e8b1): `sea-leg-terminal`, `carrier-booking-fixes` (3), `dcsa-booking-doors`, `haulage-stops`. The pick-ups now
  end at the terminal; `sea-leg-terminal` keeps its "a pick-up keeps a container yard" check on a shipment of its own.
- **Documents generated without their prerequisites:** a CI01 with no container (`document-signing`), a PL01 used as "some
  other document" (`invoice-reversal`, `receivables-gross`, now an IC01), an FR01 with no SELL line on a credit hold
  (`workflow-improvements`, now with one SELL line, so the hold is what refuses it).

The audit (everything since v0.91.19: the session check, the PDF signature fix, the stale dates, validation 2a and 2c–2e), read
path by path against every other writer of the same data:
- **A1 TKT-OXFS22 (fixed): editing a saved sailing moved the sea legs past the route rules.** PUT `/api/shipments/:id/schedules/:scheduleId`
  writes the first sea leg's vessel, voyage, ETD and carrier and the last one's ETA directly. A sailing moved to leave before the
  pick-up arrives saved. It now runs the leg routes' save rule (400 `ROUTE_RULES`); a call that moves no leg isn't judged, since
  Contracts & Schedules saves the legs first and then the sailing with the same values.
- **Noted, by design:** the carrier's facts write legs without the rules (accepting the carrier's version, the escalation's rebook,
  AIS and Track & Trace actual times): a gap they leave shows on Contracts & Schedules, where a fix always saves. Quote conversion
  is exempt until 2b; the QA import on purpose. The document-template resolve route is behind the global `/api` sign-in.
- **Sound:** every rule runs before anything is written; Cancelled is never refused; the session check deletes a token only on a
  refusal; the signature reader takes the DER length.

**Correction: the "intermittent" Vite build failure has a cause.** "[vite:html-inline-proxy] … No matching HTML proxy module
found" happens every time the working directory's drive letter is lower case (`c:\…`, how the VS Code terminal and this
session's shell start) and never with `C:\…`: 3 of 3 builds failed from `c:`, the same build passed from `C:` (2026-12-04).
`vite.config.js` now gives Vite the project root with the drive letter in capitals; both forms build.

### 2026-12-04: validation phase 2a, the shipment's rules on every path (TKT-VP6HMB, epic TKT-H2C02L)

The CI replica's empty databases, everything uncommitted.

| Check | Result |
|---|---|
| Full backend, every file on its own | **151/151 files** (new: `tests/validation-shipment.test.js` 32/32, in the chain after `shipment-crud`) |
| The 25 files using the new contract helper or `helpers/house-bl.mjs`, after its last change | **25/25** |
| Vitest | **697/697** |
| Cypress, every spec in ONE run in Edge | **44/44 specs, 325/325 tests** (12 min 36 s) |
| Production build | OK (an intermittent Vite html-inline-proxy failure once, gone on the retry; see the correction above) |

What it took: the first full run after the rules went in failed 59 files. Every test and spec that creates shipments now sends
complete data: a codemod added the missing parties, CIF, FAK 9999 and, where the server can't imply one, a principal (341
payloads in 97 files). A Central one gets a real contract from `ensureContract`. Tests that relied on a gap were rewritten:
- clearing the commodity, and a blank shipper on a bare booking;
- a shipment created with the cargo ready after the ETD;
- an export (SE) office used as the IMO, three times;
- "a contract typed in" became a SPOT quote, and two specs' Central shipments with no contract became Pending.

Found on the way:
- Contract numbers are unique across carriers; the helper appends the carrier's code when another carrier holds the number.
- The helper's contract must allow dangerous goods: the typed reference it replaces checked nothing.
- A Pending shipment's contract dialog starts at the contract type (one more click to Central).

### 2026-12-03: stale-dated tests (TKT-WZ9QM1), the whole suite with the clock moved forward, and the final runs

The CI replica's empty databases, with `tests/helpers/fake-clock.cjs` loaded into the monolith, the services and every test file
(`FAKE_CLOCK_OFFSET_DAYS`; pglite's `now()` follows).

| Run | Result |
|---|---|
| +400 days (to 2028-01-07) | **147/150 files**: `contract-routings`, the contract service's `contracts-crud`, `contract-service-toggle` published contracts ending 2027-01-01 ("Valid To is already in the past") |
| +1,600 days (to 2031-04-21), after those fixes | **148/150**: `contract-improvements` revived a contract to 2030-01-01; `customer-statements` filtered lines up to 2030-01-01 and lost every line dated today |
| +1,600 days, the two again after the fix | **2/2** (39/39, 73/73) |
| Real clock, every file on its own | **149/150 files**; `document-signing` failed once at verification ("Too few bytes to read ASN.1 value") and passed 6/6 on the rerun. A real bug in our verifier, see below (TKT-8OAN90). After the fix: 3/3 runs |
| Vitest | **697/697 in 69 files** |
| Cypress, every spec in ONE run in Edge on the replica's empty databases | **44/44 specs, 324 of 325 tests (1 pending by design), 12 min 23 s** (the six changed specs, and every spec opening the app through the new session check) |
| Production build | OK |

Fixed: the five files above (validity ends and the statement window worked out when the test runs), and ahead of their dates
13 more: seven backend files whose whole scenario is written in 2028 or 2029 (`space-holds`, `release-audit-0919`,
`steering-verdict`, `where-to-book`, `contract-haulage-types`, `contract-typed-legs`, `incoterm-principal`) now run it on the same ISO
weeks and weekdays of a year still ahead (`scenarioDay`; no change before 2027; checked for every year to 2045), and six Cypress
specs (`space-holds`, `contract-typed-legs`, `booking-escalation`, `main-vessel-carrier-changes`, `schedules-route-dialogs`,
`pending-revalidation`) work out their contract ends or scenario year. Every other fixed date in the suite passed at +1,600 days, with
today already past it, so none of them depends on today. The rule is in TEST-PLAN.md §0.

Found by the real-clock run: `lib/pdf-signing.js` `verifySignedPdf` read the signature with `@signpdf`'s `extractSignature`, which
trims the placeholder's zero padding with `/(?:00|>)+$/` and so also the signature's own last byte when that is 0x00. Reproduced
with real signatures: of 740 signed PDFs, 3 ended in 0x00 and the old reading threw on all 3; with the fix (`signatureOf`, the
length the DER states) all 740 verify. Only the tests call it; the signed PDFs themselves were always correct.
`document-signing.test.js` now checks a signature ending in 0x00 directly.

### 2026-12-03: the sanity test of the whole app, and its two findings fixed (TKT-NCBN8G)

The CI replica (HEAD 7edefeb) on a copy of the user's databases (mail, carrier connections and AIS switched off in the copy), the
full stack as `npm run dev` starts it, every page opened in headless Edge.

| Check | Result |
|---|---|
| Stack | the monolith (up in about 4 s), the seven services, Vite: all up |
| Pages | **86 distinct pages, none crashed or blank**: every top-level and Master Data page, all 18 pages of a booked shipment, Pickup/Loading/VGM/Unloading on shipments that have them |
| Finding 1 | opening #test-cases while the screening lists synced at startup: `/api/auth/me` 502 through Vite's proxy, and the app signed the user out (any failure deleted the token, since v0.19.0). **Fixed** (ARCHITECTURE.md §8.9, TC-129) |
| Finding 2 | `/favicon.ico` 404 on every page (no icon in `index.html`). **Fixed**: the anchor mark, inline |
| Not covered | saving or editing anything (the walk only opened pages), the signed-out pages, the Command Center, the AI Assistant drawer |

After the fixes:

| Check | Result |
|---|---|
| Vitest | **697/697 in 69 files** (new: `src/utils/sessionRestore.test.js`; four session cases in `src/App.test.jsx`, whose old "any rejection signs out" case is now the 401 case) |
| In Edge on the replica (session-check, 12 checks) | **12/12**: the server stopped and the page reloaded: "Reaching the server…" at 0.9 s, "Cannot reach the API server" at 16 s (six 502s from Vite's proxy), never the sign-in page, the token and #shipments kept; the server started again: the app opened Shipments by itself 13 s later; a refused token still signs out; no `/favicon.ico` request |
| Production build | OK. Correction 2026-12-04: the one failed build (Vite's html-inline-proxy, "No matching HTML proxy module found") was not the icon's raw `<svg>` as first thought; a raw `<svg>` builds 3/3, and the same error came back once with the encoded icon. It is an intermittent Vite failure (2 of about 12 builds, gone on the retry). The icon stays URL-encoded, which is harmless |

Found alongside: `src/App.test.jsx` let Home's weather card call open-meteo.com for real; an answer after teardown failed the run
with "window is not defined" (1 run in 3 on the unchanged code). The file now stubs `fetch`; 4 runs in a row clean.

### 2026-12-03: v0.91.19 "Laytime" — the release run and the audit (TKT-7BDUTC)

Everything since v0.91.18 (the user's e47f0c6 and 0b418a1) with the audit's fixes A–D, on the CI replica's empty databases (no seed
step, `REFERENCE_DOWNLOADS=off`).

| Check | Result |
|---|---|
| Full backend, each file on its own | **150/150 files (149 in the full run; tests/contract-improvements.test.js, its dates out of date, 39/39 after the fix)** |
| Vitest | **686/686 in 68 files** (new: the address-change case in `CarrierApiScreens.test.jsx`; the send-failed cases in `spaceHolds.parity.test.js`) |
| Cypress in Edge | Cypress space-holds.cy.js 4/4 and carrier-booking-fixes.cy.js 12/12 in Edge (the specs these changes reach; all 44 specs ran on 0b418a1 after the rebase) |
| Production build | OK |

Found by the full run: `tests/contract-improvements.test.js` made a scratch contract valid to 2027-01-01 and a space configuration
from today for 30 days, refused from 2026-12-02 (4 checks). Fixed: the contract runs to the start of the year after next. About 25
more files mix fixed dates with today (TKT-WZ9QM1).

### 2026-12-03: Cypress 15.21.2, one run over every spec again

CI's Cypress job had been red since run #142 (2026-11-30), failing about 40–60 s into Run Cypress with no failed test and no
screenshot: GitHub's runner image moved to Chrome 158, and Cypress 15.21.0 then aborts on opening the second spec ("* is not a
valid URL", cypress-io/cypress#35195, fixed in 15.21.2). The backend and frontend jobs of run #143 (v0.91.19) were green.

| Check | Result |
|---|---|
| Cypress 15.21.2, every spec in ONE run in Edge 158, the CI replica's empty databases | **44/44 specs, 324 of 325 tests (1 pending by design), 13 min** |
