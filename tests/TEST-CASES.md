# CargoDesk — Test Cases
**Version:** v0.26.0 "Meridian II"
**Date:** 2026-07-09
**Author:** QA Engineering (Claude Code)

Status legend: `PASS` | `FAIL` | `SKIP` | `BLOCKED`

Areas 1–10 are the original v0.26.0 cases (2026-07-09). Area 11 was added on 2026-10-21 for Where to
book (Epic TKT-KFGL81), Area 12 on 2026-10-27 for the DCSA message review, and Area 13 on 2026-10-29 for the House
B/L audit's fixes and dangerous goods in the booking. Every case in them is
automated, and the automated test is named in each case.
Features built between those dates are covered by the automated suites only (TEST-PLAN.md §0).

---

## Area 1 — Authentication & Security

### TC-001: Valid Login Returns JWT
**Feature:** Authentication — POST /api/auth/login
**Precondition:** Server running; user `claudeagent@localhost` exists with password `admin`
**Steps:**
1. POST /api/auth/login with `{"email":"claudeagent@localhost","password":"admin"}`
2. Inspect response body

**Expected Result:**
- HTTP 200
- Body contains `token` (non-empty string) and `user` object with `id`, `email`, `name`
- `user.email` equals `claudeagent@localhost`

**Status:** TBD

---

### TC-002: Invalid Password Returns 401
**Feature:** Authentication — login failure
**Precondition:** Server running
**Steps:**
1. POST /api/auth/login with `{"email":"claudeagent@localhost","password":"wrongpassword"}`

**Expected Result:**
- HTTP 401
- Body contains an `error` or `message` field
- No `token` in response

**Status:** TBD

---

### TC-003: Non-Existent User Returns 401
**Feature:** Authentication — unknown email
**Precondition:** Server running
**Steps:**
1. POST /api/auth/login with `{"email":"nobody@example.com","password":"anything"}`

**Expected Result:**
- HTTP 401
- Body contains an error message

**Status:** TBD

---

### TC-004: Missing Credentials Returns 400
**Feature:** Authentication — input validation
**Precondition:** Server running
**Steps:**
1. POST /api/auth/login with `{}` (empty body)

**Expected Result:**
- HTTP 400 (or 4xx)
- Error message indicating email and password are required

**Status:** TBD

---

### TC-005: Protected Endpoint Rejected Without Token
**Feature:** Authentication — auth middleware
**Precondition:** Server running
**Steps:**
1. GET /api/shipments without any Authorization header

**Expected Result:**
- HTTP 401
- Body contains an error about missing/invalid token

**Status:** TBD

---

### TC-006: Revoke Sessions Invalidates Old Token
**Feature:** Security — token_version revocation (v0.24.0)
**Precondition:** Logged in as admin; target user `claudeagent@localhost` exists
**Steps:**
1. POST /api/auth/login → obtain `token1`
2. POST /api/users/:id/revoke-sessions for the claudeagent user (using admin token)
3. GET /api/auth/me using `token1`

**Expected Result:**
- Steps 1–2: HTTP 200 on login and 200 on revoke
- Step 3: HTTP 401 (token_version mismatch)

**Status:** TBD

---

### TC-007: GET /api/auth/me Returns Current User
**Feature:** Authentication — identity
**Precondition:** Valid JWT obtained from login
**Steps:**
1. GET /api/auth/me with valid `Authorization: Bearer <token>`

**Expected Result:**
- HTTP 200
- Body contains `id`, `email`, `name`, `role`
- Matches the logged-in user's data

**Status:** TBD

---

## Area 2 — Shipments CRUD

### TC-008: Create Shipment — Valid Payload
**Feature:** Shipments — POST /api/shipments
**Precondition:** Valid JWT; POL `CNSHA` and POD `USNYC` are valid UNLOCODE ports
**Steps:**
1. POST /api/shipments with `{"pol":"CNSHA","pod":"USNYC","carrierCode":"CMDU","status":"Active","contractType":"SPOT","etd":"2026-09-01"}`

**Expected Result:**
- HTTP 201
- Body contains `id` (format `SHP-XXXXXX`), `pol`, `pod`, `carrierCode`, `status`, `contractType`
- Values match the submitted payload

**Status:** TBD

---

### TC-009: Create Shipment — Missing Required Fields Returns 400
**Feature:** Shipments — input validation
**Precondition:** Valid JWT
**Steps:**
1. POST /api/shipments with `{"status":"Active"}` (no pol, pod, carrierCode)

**Expected Result:**
- HTTP 400
- Error message indicating which required fields are missing

**Status:** TBD

---

### TC-010: Get Shipment By ID
**Feature:** Shipments — GET /api/shipments/:id
**Precondition:** A shipment exists (created in TC-008 or pre-seeded); valid JWT
**Steps:**
1. GET /api/shipments/:id for a known shipment ID

**Expected Result:**
- HTTP 200
- Body contains `id` matching the requested ID
- `pol`, `pod`, `carrierCode`, `status` match created values

**Status:** TBD

---

### TC-011: Get Non-Existent Shipment Returns 404
**Feature:** Shipments — not found handling
**Precondition:** Valid JWT
**Steps:**
1. GET /api/shipments/SHP-DOESNOTEXIST-999

**Expected Result:**
- HTTP 404

**Status:** TBD

---

### TC-012: Update Shipment Status
**Feature:** Shipments — PUT /api/shipments/:id
**Precondition:** A shipment exists with status `Active`; valid JWT
**Steps:**
1. GET /api/shipments/:id to retrieve current body
2. PUT /api/shipments/:id with body from step 1, overriding `status` to `In Transit`
3. GET /api/shipments/:id to verify persistence

**Expected Result:**
- Step 2: HTTP 200, `status` = `"In Transit"` in response
- Step 3: `status` = `"In Transit"` confirms DB persistence

**Status:** TBD

---

### TC-013: Update Booking Reference
**Feature:** Shipments — field update
**Precondition:** A shipment exists; valid JWT
**Steps:**
1. GET /api/shipments/:id
2. PUT /api/shipments/:id with `bookingRef: "BKG-QA-001"` added to the body

**Expected Result:**
- HTTP 200
- `bookingRef` = `"BKG-QA-001"` in response

**Status:** TBD

---

### TC-014: Update Non-Existent Shipment Returns 404
**Feature:** Shipments — not found on PUT
**Precondition:** Valid JWT
**Steps:**
1. PUT /api/shipments/SHP-DOESNOTEXIST-999 with a valid body payload

**Expected Result:**
- HTTP 404

**Status:** TBD

---

### TC-015: Delete Shipment
**Feature:** Shipments — DELETE /api/shipments/:id
**Precondition:** A shipment exists; valid JWT
**Steps:**
1. DELETE /api/shipments/:id
2. GET /api/shipments/:id to confirm deletion

**Expected Result:**
- Step 1: HTTP 200
- Step 2: HTTP 404 (shipment no longer exists)

**Status:** TBD

---

### TC-016: Delete Non-Existent Shipment Returns 404
**Feature:** Shipments — not found on DELETE
**Precondition:** Valid JWT
**Steps:**
1. DELETE /api/shipments/SHP-DOESNOTEXIST-999

**Expected Result:**
- HTTP 404

**Status:** TBD

---

### TC-017: Shipment Audit Log Contains STATUS_CHANGED Event
**Feature:** Shipments — GET /api/shipments/:id/events
**Precondition:** A shipment was created and its status changed; valid JWT
**Steps:**
1. Create shipment (status: `Active`)
2. PUT shipment to change status to `In Transit`
3. GET /api/shipments/:id/events

**Expected Result:**
- HTTP 200
- Response is an array
- At least one event with `eventType = "STATUS_CHANGED"`, `oldValue = "Active"`, `newValue = "In Transit"`
- Events ordered ascending by `occurredAt`
- Each event has fields: `id`, `shipmentId`, `eventType`, `field`, `oldValue`, `newValue`, `actor`, `occurredAt`, `meta`

**Status:** TBD

---

## Area 3 — Containers

### TC-018: Add Container to Shipment
**Feature:** Containers — POST /api/containers
**Precondition:** A shipment exists; valid JWT
**Steps:**
1. POST /api/containers with `{"shipmentId":"<id>","size":"40","type":"GP","containerNumber":"CMDU1234567","cargoDescription":"QA test cargo"}`

**Expected Result:**
- HTTP 201
- Body contains `id`, `shipmentId`, `size = "40"`, `type = "GP"`

**Status:** TBD

---

### TC-019: Add Container — Missing Size/Type Returns 400
**Feature:** Containers — input validation
**Precondition:** Valid JWT; a shipment exists
**Steps:**
1. POST /api/containers with `{"shipmentId":"<id>"}` (no size or type)

**Expected Result:**
- HTTP 400

**Status:** TBD

---

### TC-020: Delete Container
**Feature:** Containers — DELETE /api/containers/:id
**Precondition:** A container exists; valid JWT
**Steps:**
1. Create a container
2. DELETE /api/containers/:containerId

**Expected Result:**
- HTTP 200
- The container no longer appears on the shipment

**Status:** TBD

---

## Area 4 — Kanban Tickets

### TC-021: Create Kanban Ticket
**Feature:** Kanban — POST /api/tickets
**Precondition:** Valid JWT
**Steps:**
1. POST /api/tickets with `{"title":"QA Test Ticket","type":"Task","priority":"High","status":"Ready"}`

**Expected Result:**
- HTTP 201
- Body contains `id` (format `TKT-XXXXXX`), `title`, `type`, `priority`, `status`

**Status:** TBD

---

### TC-022: Create Ticket — Missing Title Returns 400
**Feature:** Kanban — input validation
**Precondition:** Valid JWT
**Steps:**
1. POST /api/tickets with `{"type":"Task","priority":"Medium"}` (no title)

**Expected Result:**
- HTTP 400
- Error message about `title` being required

**Status:** TBD

---

### TC-023: Update Ticket Status (Full Body PUT)
**Feature:** Kanban — PUT /api/tickets/:id
**Precondition:** A ticket exists; valid JWT
**Steps:**
1. GET /api/tickets to find a ticket ID (or create one)
2. PUT /api/tickets/:id with full body, `status` changed to `In Progress`

**Expected Result:**
- HTTP 200
- `status = "In Progress"` in response

**Status:** TBD

---

### TC-024: Partial Body PUT — Only Position Field (Regression)
**Feature:** Kanban — partial PUT body should not crash server
**Precondition:** A ticket exists; valid JWT
**Risk:** Without server-side defaulting from existing record, missing fields could write NULL or crash
**Steps:**
1. Create a ticket
2. PUT /api/tickets/:id with body `{"position": 5}` (no other fields)

**Expected Result:**
- HTTP 200 (server should default all omitted fields from the existing record)
- `position = 5` in response
- `title`, `type`, `priority`, `status` are preserved (not null or empty)

**Status:** TBD

---

### TC-025: Ticket Linking — Create and Retrieve Link
**Feature:** Kanban — POST /api/tickets/:id/links, GET /api/tickets/:id/links
**Precondition:** Two tickets exist; valid JWT
**Steps:**
1. Create ticket A
2. Create ticket B
3. POST /api/tickets/A/links with `{"toId":"<B>","linkType":"blocks"}`
4. GET /api/tickets/A/links

**Expected Result:**
- Step 3: HTTP 201, body has `fromId = A`, `toId = B`, `linkType = "blocks"`
- Step 4: HTTP 200, array includes the created link with `direction = "out"` and `displayType = "blocks"`

**Status:** TBD

---

### TC-026: Delete Ticket Link
**Feature:** Kanban — DELETE /api/ticket-links/:id
**Precondition:** A ticket link exists; valid JWT
**Steps:**
1. Create two tickets and a link between them (from TC-025)
2. DELETE /api/ticket-links/:linkId

**Expected Result:**
- HTTP 200
- `deleted` field in response equals the link ID
- GET /api/tickets/A/links returns an empty array

**Status:** TBD

---

### TC-027: Filter Tickets by ShipmentId
**Feature:** Kanban — GET /api/tickets?shipmentId=
**Precondition:** A shipment and a linked ticket exist; valid JWT
**Steps:**
1. Create a shipment
2. Create a ticket with `shipmentId` set to the shipment ID
3. GET /api/tickets?shipmentId=<shipmentId>

**Expected Result:**
- HTTP 200
- Returns exactly the linked ticket(s); no other tickets in the response
- Each ticket in the response has `shipmentId` matching the filter

**Status:** TBD

---

## Area 5 — Share Tokens / Tracking Page

### TC-028: Generate Share Token for Shipment
**Feature:** Share — POST /api/shipments/:id/share-token
**Precondition:** A shipment exists; valid JWT
**Steps:**
1. POST /api/shipments/:id/share-token

**Expected Result:**
- HTTP 200
- Body contains `token` (non-empty string), `url`, `expiresAt` (ISO date string ~30 days in future)
- `url` contains the token

**Status:** TBD

---

### TC-029: Public Tracking Endpoint — Valid Token
**Feature:** Share — GET /api/share/:token (no auth required)
**Precondition:** A valid share token has been generated (TC-028)
**Steps:**
1. GET /api/share/:token (no Authorization header)

**Expected Result:**
- HTTP 200
- Body contains: `id`, `status`, `pol`, `pod`, `carrierCode`, `vessel`, `voyage`, `etd`, `eta`, `legs` (array), `containers` (array), `milestones` (array), `expiresAt`
- Sensitive financial data (cost lines, margin) is NOT present

**Status:** TBD

---

### TC-030: Public Tracking Endpoint — Tampered Token Returns 400
**Feature:** Share — HMAC signature verification
**Precondition:** Server running (no auth needed)
**Steps:**
1. GET /api/share/invalid.tamperedtoken

**Expected Result:**
- HTTP 400
- Error message: "Invalid or tampered link"

**Status:** TBD

---

### TC-031: Share Token for Non-Existent Shipment Returns 404
**Feature:** Share — shipment existence check
**Precondition:** Valid JWT
**Steps:**
1. POST /api/shipments/SHP-DOESNOTEXIST-999/share-token

**Expected Result:**
- HTTP 404
- Error message about shipment not found

**Status:** TBD

---

## Area 6 — Cost Lines

### TC-032: Add Manual Cost Line
**Feature:** Cost Lines — POST /api/shipments/:id/cost-lines
**Precondition:** A shipment exists; valid JWT
**Steps:**
1. POST /api/shipments/:id/cost-lines with `{"type":"BUY","chargeCode":"OFR","currency":"USD","amount":1500}`

**Expected Result:**
- HTTP 201
- Body contains `id` (format `CL-XXXXXX`), `type = "BUY"`, `chargeCode = "OFR"`, `amount = 1500`, `source = "manual"`

**Status:** TBD

---

### TC-033: Cost Line — Missing Required Fields Returns 400
**Feature:** Cost Lines — input validation
**Precondition:** A shipment exists; valid JWT
**Steps:**
1. POST /api/shipments/:id/cost-lines with `{"type":"BUY"}` (no chargeCode or amount)

**Expected Result:**
- HTTP 400
- Error message about required fields

**Status:** TBD

---

### TC-034: Cost Line — Invalid Type Returns 400
**Feature:** Cost Lines — type validation
**Precondition:** A shipment exists; valid JWT
**Steps:**
1. POST /api/shipments/:id/cost-lines with `{"type":"INVALID","chargeCode":"OFR","amount":100}`

**Expected Result:**
- HTTP 400
- Error message: "type must be BUY or SELL"

**Status:** TBD

---

### TC-035: List Cost Lines for Shipment
**Feature:** Cost Lines — GET /api/shipments/:id/cost-lines
**Precondition:** A shipment with at least one cost line exists; valid JWT
**Steps:**
1. POST a cost line to a shipment
2. GET /api/shipments/:id/cost-lines

**Expected Result:**
- HTTP 200
- Response is an array containing the created cost line
- Each cost line has: `id`, `shipmentId`, `type`, `chargeCode`, `currency`, `amount`, `source`

**Status:** TBD

---

## Area 7 — Finance Gating (v0.26.0)

### TC-036: Finance Endpoint Accessible by Admin
**Feature:** Finance gating — GET /api/margin/summary
**Precondition:** Logged in as admin user
**Steps:**
1. GET /api/margin/summary with admin JWT

**Expected Result:**
- HTTP 200
- Body contains `totalBuyUsd`, `totalSellUsd`, `grossProfitUsd`, `grossMarginPct`
- `byCarrier` and `byLane` arrays present

**Status:** TBD

---

### TC-037: User canViewFinance Flag Can Be Set via PATCH
**Feature:** Finance gating — PATCH /api/users/:id canViewFinance
**Precondition:** Admin JWT; a non-admin user exists
**Steps:**
1. POST /api/users to create a new operator user
2. PATCH /api/users/:id with `{"canViewFinance":true}`
3. GET /api/users to verify the flag

**Expected Result:**
- Step 2: HTTP 200, `{ ok: true }`
- Step 3: The user record shows `canViewFinance: true`

**Status:** TBD

---

## Area 8 — MDM Data

### TC-038: List Carriers
**Feature:** MDM — GET /api/carriers
**Precondition:** DB seeded with carrier data; valid JWT
**Steps:**
1. GET /api/carriers

**Expected Result:**
- HTTP 200
- Response is an array (or paginated object)
- At least one carrier with `code` and `name` fields

**Status:** TBD

---

### TC-039: List Port Locations (Paginated)
**Feature:** MDM — GET /api/ports
**Precondition:** DB seeded with 14,269 ports; valid JWT
**Steps:**
1. GET /api/ports?limit=10&offset=0

**Expected Result:**
- HTTP 200
- Response has `results` array (≤ 10 items), `total` (≥ 14269), `limit`, `offset`
- Each port has `unlocode`, `name`, `countryCode` fields

**Status:** TBD

---

### TC-040: Get Trade Lanes with Transit Days
**Feature:** MDM — GET /api/trade-lanes
**Precondition:** DB seeded; valid JWT
**Steps:**
1. GET /api/trade-lanes

**Expected Result:**
- HTTP 200
- Response is an array of trade lane objects
- Each lane has `code`, `name`, `transitDays` (non-zero for seeded lanes)
- Lane `FE` has `transitDays = 28`, `NAM` has `transitDays = 21`

**Status:** TBD

---

## Area 9 — Exports

### TC-041: CSV Export Returns Valid CSV
**Feature:** Export — GET /api/export/shipments.csv
**Precondition:** At least one shipment exists; valid JWT
**Steps:**
1. GET /api/export/shipments.csv

**Expected Result:**
- HTTP 200
- Content-Type contains `text/csv`
- Response body begins with a CSV header row
- Body is non-empty

**Status:** TBD

---

### TC-042: XLSX Programmatic Export Returns Binary
**Feature:** Export — GET /api/export/dashboard/xlsx
**Precondition:** Valid JWT
**Steps:**
1. GET /api/export/dashboard/xlsx

**Expected Result:**
- HTTP 200
- Content-Type is `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`
- Response body is non-empty (binary XLSX data; minimum ~5 KB)

**Status:** TBD

---

## Area 10 — System / Health

### TC-043: Health Endpoint Returns Correct Version
**Feature:** System — GET /api/health
**Precondition:** Server running
**Steps:**
1. GET /api/health (no auth required)

**Expected Result:**
- HTTP 200
- Body has `status = "ok"`
- `version` matches package.json version (`"0.26.0"`)
- `counts.ports` ≥ 14269
- `counts.vessels` ≥ 349

**Status:** TBD

---

### TC-044: Schedules — Save and List Sailing
**Feature:** Schedules — POST/GET /api/shipments/:id/schedules
**Precondition:** A shipment exists; valid JWT
**Steps:**
1. POST /api/shipments/:id/schedules with `{"carrier":"MAEU","vesselName":"EVER GIVEN","voyageNumber":"001W","pol":"CNSHA","pod":"USNYC","etd":"2026-09-05","eta":"2026-09-26","transitDays":21,"isMock":true}`
2. GET /api/shipments/:id/schedules

**Expected Result:**
- Step 1: HTTP 201, body has `id`, `vesselName = "EVER GIVEN"`, `transitDays = 21`, `isMock = true`
- Step 2: HTTP 200, array contains the saved sailing

**Status:** TBD

---

### TC-045: AI Agent Settings Endpoint
**Feature:** AI — GET /api/ai/settings
**Precondition:** Valid JWT
**Steps:**
1. GET /api/ai/settings

**Expected Result:**
- HTTP 200 or appropriate gated response
- Body contains `enabled` (boolean) reflecting the `ai_agent_enabled` app setting
- No crash or 500 error

**Status:** TBD

---

### TC-046: Contract Revalidation — Known Ref Returns Active Contract
**Feature:** Contracts — GET /api/contracts/revalidate
**Precondition:** DB seeded with `CMDU-CH-EUN-NAM` contract; valid JWT
**Steps:**
1. GET /api/contracts/revalidate?ref=CMDU-CH-EUN-NAM

**Expected Result:**
- HTTP 200
- Response is a non-empty array
- First element has `contractNumber = "CMDU-CH-EUN-NAM"`, `status = "Active"`, and `id` field

**Status:** TBD

---

### TC-047: Contract Revalidation — Unknown Ref Returns Empty Array
**Feature:** Contracts — GET /api/contracts/revalidate
**Precondition:** Valid JWT
**Steps:**
1. GET /api/contracts/revalidate?ref=NOSUCHCONTRACT-99999

**Expected Result:**
- HTTP 200
- Response is an empty array `[]`

**Status:** TBD

---

### TC-048: Milestone Init for Shipment
**Feature:** Milestones — POST /api/shipments/:id/milestones/init
**Precondition:** A shipment exists; valid JWT; milestone templates seeded
**Steps:**
1. POST /api/shipments/:id/milestones/init
2. GET /api/shipments/:id/milestones

**Expected Result:**
- Step 1: HTTP 200 or 201; body indicates number of milestones created
- Step 2: HTTP 200; array of milestone objects with `label`, `sequenceOrder`, `completedAt`, `estimatedDate`

**Status:** TBD

---

### TC-049: Schedule Search (Mock Data)
**Feature:** Schedules — GET /api/schedules/search
**Precondition:** Valid JWT
**Steps:**
1. GET /api/schedules/search?pol=CNSHA&pod=DEHAM&carrierCode=MAEU&weeks=2

**Expected Result:**
- HTTP 200
- Body has `sailings` (non-empty array)
- Each sailing has `vesselName`, `etd`, `transitDays` (number)
- `isMock` boolean is present

**Status:** TBD

---

### TC-050: Unauthenticated Access to Protected Endpoint
**Feature:** Auth middleware — blanket protection
**Precondition:** Server running
**Steps:**
1. GET /api/users (no token)
2. GET /api/shipments (no token)
3. GET /api/tickets (no token)

**Expected Result:**
- All three requests return HTTP 401
- Bodies contain an error about authentication

**Status:** TBD

---

## Area 11 — Where to Book & Weekly Space (2026-10-21, Epic TKT-KFGL81)

Shared setup: contracts on NLRTM → USNYC (EU-N → NAM) for a scratch customer, space configurations
on them, and a Lane Steering line for everyone. Dates in 2028 keep the cases clear of real data;
remove the line and the configurations afterwards. ARCHITECTURE.md §8.39.

### TC-051: A weekly space configuration is held per ISO week
**Feature:** Weekly space — POST /api/allocations `spaceBasis: "week"`
**Precondition:** A contract with one routing line
**Steps:**
1. POST /api/allocations with `allocatedTEU: 4`, `spaceBasis: "week"`, 2 Nov – 29 Nov 2026
2. POST the same with `spaceBasis: "month"`, then with `minimumTEU: 17`

**Expected Result:**
- 201 with `spaceBasis: "week"` and `weeks` for ISO weeks 45–48
- `month` is refused (400). A minimum above 4 TEU × 4 weeks = 16 is refused (400)

**Status:** PASS (2026-10-21, automated: tests/weekly-space.test.js)

---

### TC-052: Weekly space counts each shipment in its ETD's week
**Feature:** Weekly space — GET /api/allocations?date=, GET /api/allocations/match
**Precondition:** TC-051's configuration; shipments A and B (ETD week 45), C (week 46), D (no ETD, cargo-ready date in week 47), one 40' HC each
**Steps:**
1. GET /api/allocations?date=2026-11-04
2. GET /api/allocations/match with etd 2026-11-12

**Expected Result:**
- Week 45 shows 4 TEU pending of 4. `weeks` reads 45 → 4, 46 → 2, 47 → 2 (D, by its cargo-ready date), 48 → 0
- `/match` for 12 Nov shows week 46 with 2 TEU pending

**Status:** PASS (2026-10-21, automated: tests/weekly-space.test.js)

---

### TC-053: The space badge compares a shipment only with its week; a roll moves it
**Feature:** Weekly space — shipments.space_badge
**Steps:**
1. Add a fifth shipment E in week 45, so week 45 holds 6 TEU of 4
2. PUT E's ETD to 25 Nov (week 48)

**Expected Result:**
- Step 1: A, B and E are Space Exceeded; C (week 46) is not
- Step 2: no shipment is Space Exceeded

**Status:** PASS (2026-10-21, automated: tests/weekly-space.test.js)

---

### TC-054: Where to book walks the steering line in order
**Feature:** GET /api/where-to-book
**Precondition:** The line for everyone has these options: #1 MSCU (named account of another customer), #2 MAEU (4 TEU a week), #3 HLCU (loop AL1, 10 TEU), #4 CMDU (no space configured)
**Steps:**
1. GET /api/where-to-book?pol=NLRTM&pod=USNYC&etd=2028-03-08&teu=2&customerId=<shipper>
2. Repeat with teu=6, then with loopCode=AL5

**Expected Result:**
- #1 is skipped (named account). #2 is available with 4 TEU free in week 10 and is the pick. #4 is order only (no cap)
- teu=6: the pick is still #2, as an overbooking
- AL5: #3 is skipped, with "space for loop AL1 only"

**Status:** PASS (2026-10-21, automated: tests/where-to-book.test.js)

---

### TC-055: A full week moves the pick down; the next week is new
**Feature:** GET /api/where-to-book
**Steps:**
1. Book 2 × 40' HC on #2's weekly space in week 10
2. Ask again for 8 March, then for 15 March (week 11)

**Expected Result:**
- Week 10: #2 is full and the pick is #3
- Week 11: #2 is the pick again, with 4 TEU free

**Status:** PASS (2026-10-21, automated: tests/where-to-book.test.js)

---

### TC-056: A customer's own line wins, and their own space is theirs only
**Feature:** GET /api/where-to-book — customer lines
**Steps:**
1. Add a line for the shipper alone: #1 MAEU
2. Ask for the shipper, before and after the shipper gets 3 TEU a week of their own on MAEU
3. Ask for another customer

**Expected Result:**
- The shipper's line is used. Before their own space exists, MAEU's general space applies; it is full, so #1 is the pick as an overbooking
- With their own space, only that space counts: 4 TEU stays on it as an overbooking, never spilling into the general space
- The other customer gets the line for everyone, and never the shipper's space

**Status:** PASS (2026-10-21, automated: tests/where-to-book.test.js)

---

### TC-057: The contract picker shows Where to book with the pick pre-selected
**Feature:** UI — Schedules → Change Contract
**Precondition:** A line with #1 MAEU (4 TEU a week) and #2 HLCU (no space); a Central shipment sailing today with one 40' HC
**Steps:**
1. Open the shipment's Contracts & Schedules page and click Change Contract

**Expected Result:**
- The Where to book panel lists #1 MAEU as THE PICK (4 of 4 TEU free) and #2 HLCU as available, order only, with its note
- #1 is already selected and waits for Confirm Selection

**Status:** PASS (2026-10-21, automated: cypress/e2e/where-to-book.cy.js)

---

### TC-058: Booking a lower option asks why, and the shipment says so
**Feature:** UI — the out-of-order warning
**Steps:**
1. In TC-057's picker, click Book here on #2, then Confirm Selection
2. Try Book here anyway with no reason; then type a reason and click it

**Expected Result:**
- The warning names #1 MAEU and its 4 TEU free. Book here anyway is disabled until a reason is typed
- The Contract area shows "#2 of 2 · out of order". GET /api/shipments/:id returns `steeringVerdict: "out_of_order"` with the reason

**Status:** PASS (2026-10-21, automated: cypress/e2e/where-to-book.cy.js)

---

### TC-059: The server works out the verdict for every contract choice
**Feature:** shipments.steering_* — POST/PUT /api/shipments
**Precondition:** A line with #1 MAEU (4 TEU a week), #2 HLCU (10 TEU), #3 CMDU (no space); ONEY also sails the lane
**Steps:**
1. Create shipments on #1, on #2 with a `steeringReason`, then on #2 after #1's week is full
2. Create one on ONEY, one on SPOT, one Customer Own, one Pending, and one on a lane with no steering

**Expected Result:**
- The verdicts are, in order: steered (rank 1); out_of_order (rank 2, with the reason and better option #1 at 2 TEU free); steered; other_carrier; spot; customer_own; no_contract; not_covered
- The History has BOOKED_OUT_OF_ORDER or BOOKED_OFF_STEERING for each one that didn't follow

**Status:** PASS (2026-10-21, automated: tests/steering-verdict.test.js)

---

### TC-060: A reassignment is judged again; a reason alone isn't
**Feature:** PUT /api/shipments/:id
**Steps:**
1. Move the ONEY shipment to #3 CMDU, then to #2 HLCU
2. PUT only a new `steeringReason` on the out-of-order shipment, after #1 has filled up

**Expected Result:**
- #3: out_of_order. #2: steered, and the old reason is cleared
- The new reason is saved, and the verdict stays out_of_order

**Status:** PASS (2026-10-21, automated: tests/steering-verdict.test.js)

---

### TC-061: The steering report counts the verdicts
**Feature:** GET /api/reports/steering
**Steps:**
1. GET /api/reports/steering?from=2028-03-01&to=2028-03-31&lane=EU-N → NAM
2. Repeat without the lane, with carrier=MAEU, and with to before from

**Expected Result:**
- Lane filter: 4 steered, 1 out of order, 1 SPOT; rate 66.7%. The not-followed list holds the out-of-order shipment with its pick and reason
- Without the lane, the no-steering lane counts as not covered, outside the rate. MAEU: 2 shipments, 100%. to before from: 400

**Status:** PASS (2026-10-21, automated: tests/steering-verdict.test.js)

---

### TC-062: Dashboard → Steering, Lane Steering's Check, and the weekly row
**Feature:** UI
**Steps:**
1. Open Dashboard → Steering
2. Open Master Data → Lane Steering → Check, pick NLRTM → USNYC, and click Check
3. Open Space Configurations

**Expected Result:**
- The tab counts the out-of-order shipment and lists it with its reason
- Check shows #1 as THE PICK (4 TEU a week) and #2 as order only, with the line's note
- The weekly row reads "4 TEU/wk" and its week

**Status:** PASS (2026-10-21, automated: cypress/e2e/where-to-book.cy.js)

---

### TC-063: An issued House B/L only moves forward
**Feature:** PATCH / DELETE /api/shipments/:id/documents/:docId (BL01), Epic TKT-C7EBU3 Story 1
**Precondition:** A realistic NLRTM → USNYC shipment with a container and a confirmed MAEU booking
**Steps:**
1. Issue (confirm) a House B/L, then try to delete it and to set it back to draft
2. Generate a second draft and try to issue it while the first is issued
3. Void the first without a reason, then with one; try to issue it again and to delete it
4. Issue the second; delete a fresh draft; confirm, un-confirm and delete a packing list

**Expected Result:**
- Delete and back-to-draft of the issued one: 409; issuing a second: 409; voiding without a reason: 400
- Voided with a reason, kept on its VOIDED event; issuing or deleting it again: 409
- The second can be issued once the first is voided; drafts and other document types keep their rules

**Status:** PASS (2026-10-21, automated: tests/house-bl-issue-rules.test.js)

---

### TC-064: A regenerated House B/L draft replaces the earlier one; two issues racing
**Feature:** POST /api/shipments/:id/documents/generate (BL01); `ux_shipment_documents_one_issued_house_bl`
**Precondition:** As TC-063, with the booking linked to the first draft
**Steps:**
1. Generate a second draft
2. Upload two BL01 files and issue both at the same moment

**Expected Result:**
- Only the second draft is left; the booking's linked B/L follows to it; the first has a REPLACED event
- Exactly one of the racing pair is issued (200), the other refused (409)

**Status:** PASS (2026-10-21, automated: tests/house-bl-issue-rules.test.js)

---

### TC-065: The House B/L record, readiness and loading
**Feature:** lib/house-bl.js; GET /api/shipments/:id/house-bl; PATCH documents (BL01 confirm), Epic TKT-C7EBU3
**Precondition:** A complete NLRTM → USNYC shipment (tests/helpers/house-bl.mjs): parties with addresses, a sealed 40' HC with 1,200 cartons, the booking confirmed by the carrier, loaded
**Steps:**
1. Save the container without the package fields, then with pallets, then with an unknown code and with 0
2. Generate a shipped-on-board draft and issue it; read the record, its DCSA document and history
3. On a second shipment, clear the seal and packages and try to issue
4. On a shipment not loaded: issue an old-style draft; a typed future on-board date; a received-for-shipment draft; a typed today's date

**Expected Result:**
- Packages kept on a save without them; PX takes "Pallet"; bad code and 0 refused
- DRAFT then ISSUED with today's date, place of issue, B/L number on the shipment; DCSA document with 1,200 CT, 45G1 and the seal, the consignee's LEI; B/L Issued done
- Issue refused, naming seal number, number and kind of packages
- Old-style refused ("Loading"); future date 400; received-for-shipment issued dated today; typed date issued as shipped on board, source Typed

**Status:** PASS (2026-10-21, automated: tests/house-bl-record.test.js)

---

### TC-066: Release at destination
**Feature:** PATCH …/bl-surrender, …/bl-release; DO01 generation
**Precondition:** An issued Original House B/L; a collect telex-release shipment whose consignee is on credit hold
**Steps:**
1. Release before surrender; generate a Delivery Order; record the originals at destination; release; generate the Delivery Order
2. On the collect shipment: surrender, then release; override without a reason; override with one

**Expected Result:**
- Release 409 (originals) and Delivery Order 409 before; after surrender, release 200, Cargo Released done, Delivery Order 201
- Collect: 409 naming "OFR (not invoiced)" and the credit hold; override without reason 400; with reason 200, history names both checks

**Status:** PASS (2026-10-21, automated: tests/house-bl-record.test.js)

---

### TC-067: The House B/L as an eBL
**Feature:** POST /api/shipments/:id/house-bl/issue-ebl; /api/ebl/v3/*; Test Tools → eBL Platform
**Precondition:** A scratch Rotterdam legal entity with address, VAT, SCAC, phone and email; shipments issued on paper
**Steps:**
1. Issue as eBL without, then with, the shipper's WAVE id; issue again while pending; the platform answers ISSU
2. Endorse to the consignee; SREQ
3. On a collect shipment: ISSU, SREQ, then AREQ
4. Another: BREQ, then send again; a Sea Waybill; call the receivers without the platform credential

**Expected Result:**
- Refused naming Customers → Identifiers; then PENDING, the platform verifies the JWS manifest; second request 409; ISSU recorded
- SURR: surrendered for delivery, released, Cargo Released done
- SREJ with the collect charges reason, back to ISSUED; AREQ: surrendered for amendment, no live House B/L
- BREQ back to paper with the reason, then pending again; Sea Waybill refused; 401 twice

**Status:** PASS (2026-10-21, automated: tests/house-bl-ebl.test.js)

---

### TC-068: The House B/L screens
**Feature:** HouseBlPanel (Documents), the container form's Packages fields, Test Tools → eBL Platform (Epic TKT-C7EBU3)
**Precondition:** Three complete shipments; one with no packages on its container; one issued from a scratch export office whose legal entity has a SCAC, address and contact, its shipper with a WAVE id
**Steps:**
1. Documents of the first: Issue House B/L; Originals presented at destination; Release cargo
2. Documents of the second: follow the readiness list's Cargo link, fill Packages 24 and Kind PX, save, go back
3. Documents of the third: Issue; Issue as eBL → Send to WAVE; Test Tools → eBL Platform: ISSU, then SREQ; back to Documents

**Expected Result:**
- ISSUED, history "Issued, shipped on board"; SURRENDERED; the release dialog's checks OK; RELEASED, the Delivery Order unlocked
- The readiness list named the packages; the Cargo row reads "24 PX"; the panel then says Ready to issue
- eBL PENDING with the shipper's WAVE id; the platform row ISSUED, then SURR; the panel RELEASED · eBL, history "WAVE issued the eBL (ISSU)" and "eBL surrendered for delivery (SURR)"

**Status:** PASS (2026-10-21, automated: cypress/e2e/house-bl.cy.js)

---

### TC-069: House B/L numbers, corrections and overdue tasks
**Feature:** office number series, POST …/house-bl/number, surrender-for-amendment, ops-sweep task closing (Epic TKT-C7EBU3, G5, G6, G21; carrier booking → MB01, G22)
**Precondition:** A scratch export office; complete NLRTM → USNYC shipments on it (tests/helpers/house-bl.mjs, some with `numbered: false`)
**Steps:**
1. Set the office prefix (a dash refused; another office can't take it); draft before the number exists, then try to issue it from the Documents list
2. Take the number (POST …/number twice), save the shipment with a blank B/L number, issue; try to change the number
3. A second shipment on the office; void the first and take its next number; type a number on a third, issue; type the same on a fourth
4. Issue one, change its consignee's address, surrender it for amendment (without, then with a reason), draft and issue v2, surrender and release
5. Set B/L Issued and SI Submitted overdue, run the ops sweep, issue the House B/L, complete SI Submitted by hand
6. Link a BL01 and an MB01 to the carrier booking

**Expected Result:**
- `T<letters>` + year + 00001 shown as next; the early draft has no number and is refused (409)
- The same number both times, kept on the shipment as SERIES, and the blank save keeps it; issued under it; changing it 409
- 00002 for the next shipment; after the void the shipment's number is released and the next is 00003; the typed number is used (TYPED); the fourth is blocked ("already used by")
- "Consignee" listed as changed; 400 without a reason; SURRENDERED_FOR_AMENDMENT with the reason, its BL01 voided; v2 amends v1 under the same number, nothing changed since; both versions on record; released; then no amendment (409)
- The sweep opens an overdue task for each; issuing closes the B/L Issued one ("Closed automatically"), the SI one closes when completed
- BL01 refused (400, "Master Bill of Lading"); MB01 linked

**Status:** PASS (2026-10-24, automated: tests/house-bl-series.test.js, tests/carrier-booking.test.js)

---

### TC-070: What the House B/L says, and its originals
**Feature:** to order, originals and copies, charges, carriage, reefer and DG, the originals log, the telex release notice (Epic TKT-C7EBU3, G11, G12, G14, G16, G17, G18)
**Precondition:** A legal entity with SCAC, address, phone and email on a scratch export office (so each DCSA document can be checked whole); complete shipments on it
**Steps:**
1. Set to order: an unknown mode; to order of the consignee; to order (of the shipper); a Sea Waybill to order. Issue each valid one
2. Draft with 0 originals; a Sea Waybill with 2; issue 3 originals and 2 copies with charges (OFR prepaid, DTHC collect); issue 2 originals as arranged
3. Replace the legs with NLRTM → ESALG, ESALG → USNYC and a truck delivery (carrier's haulage); issue
4. A 40' reefer at -18 °C; a class 3 container without a UN number, with "12A", with "UN 1263" PAINT; issue each
5. Log handovers (no recipient, a courier without tracking, 4 of 3, then 3 by DHL); present the originals with who presented them; log another; surrender a telex release at origin twice

**Expected Result:**
- 400; DCSA isToOrder with the consignee; isToOrder with no consignee; readiness refuses the Sea Waybill to order
- 400 (1 to 9 originals); 400 (no originals on a Sea Waybill); DCSA 3 originals and 2 copies with charges and both charges; without charges no charges block
- Summary: two vessels, transshipment at ESALG, on-carriage TRUCK; DCSA FIRST_SEA_GOING then MOTHER, onCarriageBy TRUCK
- activeReeferSettings −18 CEL; readiness asks for the UN number and proper shipping name; 400 for "12A"; saved as 1263; DCSA dangerousGoods UN 1263 PAINT class 3
- 400, 400, 400, then logged with its tracking number in the history; "presented by" recorded; then 409; one High telex release task for the import office, linked from the record, once
- Every DCSA document passes the eBL 3.0 spec

**Status:** PASS (2026-10-24, automated: tests/house-bl-content.test.js)

---

### TC-071: The remaining House B/L screens
**Feature:** HouseBlPanel (number, originals and copies, originals log, amendment, telex notice), Conditions (consignee on the B/L), Carrier Booking review (Master B/L) — mockup https://claude.ai/artifact/CnuymDL2eUEnxnD8oDtj57
**Precondition:** Complete shipments; one with release type Telex Release; an MB01 uploaded on a booked shipment
**Steps:**
1. Documents: set originals 2 and copies 1, Issue; Record handover by courier; Surrender for amendment with a reason; Issue version 2
2. Conditions → Edit → Consignee on the B/L: To order of the consignee → Save; Documents → Issue
3. Documents of the telex release shipment: Issue; Surrendered at origin
4. Carrier Booking → Review → Link Master B/L → pick the MB01

**Expected Result:**
- The number line says "(next)" from the series; ISSUED with "office series"; history "2 originals, 1 copy"; the originals log "2 of 2 by courier"; AMENDING · v2, "Version 2 replaces version 1", "Kept from version 1"; ISSUED again with the versions box (v1 surrendered for amendment, v2)
- The Conditions row reads "To order of the consignee", the panel too; the record is issued to order (CONSIGNEE)
- "Telex release notice sent to …", with a Kanban task of type telex_release_notice
- The modal explains the Master B/L; the button then reads "Change Master B/L"

**Status:** PASS (2026-10-24, automated: cypress/e2e/house-bl.cy.js, cypress/e2e/carrier-booking-lifecycle.cy.js)

---

## Area 12 — DCSA Carrier Messages (2026-10-27, the DCSA message review)

### TC-072: The booking request as DCSA Booking 2.0
**Feature:** Send Booking Request — the body as sent, Booking 2.0's condition rules, the carrier's local office (ARCHITECTURE.md §8.41)
**Precondition:** A scratch legal entity with email and phone on a scratch export office; a complete Central NLRTM → USNYC MAEU shipment with contract MAEU-SC-2026-0418, a SEA leg (MAERSK KENSINGTON 444W), a sealed 40' HC and a carrier booking office (a carrier office picked on the shipment) with an address and contact
**Steps:**
1. Send the booking request; read the outbound message's raw and parsed payloads
2. The carrier confirms (Test Tools → DCSA Carrier)
3. A SPOT shipment with no contract or quote reference: send; then set the quote SPOT-Q-2026-0611 and send
4. A shipment with no ETD and no SEA leg: send

**Expected Result:**
- 201. The raw payload validates against Booking 2.0 with no field the spec doesn't define; the parsed payload is CargoDesk's summary
- `serviceContractReference` MAEU-SC-2026-0418 and no quotation reference; `carrierBookingOffice` = the shipment's carrier booking office, UNLocationCode NLRTM (its own location), with its address and contact; `bookingAgent` = the legal entity with its email; the voyage with its vessel
- Confirmed by the carrier
- 400 naming the service contract number, nothing recorded; then 201 with `contractQuotationReference` SPOT-Q-2026-0611 alone
- 400: "the ETD, or the vessel and voyage"

**Status:** PASS (2026-10-27, automated: tests/dcsa-messages.test.js)

---

### TC-073: Shipping Instructions 3.0 and VGM 1.0 through the carrier
**Feature:** Shipping Instructions submit / update / complete, VGM declare / re-declare / retract (ARCHITECTURE.md §8.41)
**Precondition:** The confirmed shipment of TC-072; the no-ETD shipment of TC-072 (no booking) with a sealed container
**Steps:**
1. VGM: mark the container Submitted, Method 2, 12,350 kg; change the weight to 12,410; change only the cargo description; back to Pending; Submitted again with Method 1
2. VGM on the unbooked shipment's container: Submitted, Method 1, no weight
3. Shipping Instructions on the unbooked shipment: save a draft, submit
4. Shipping Instructions on the confirmed shipment: save a draft, submit; the carrier asks for an update ("Consignee tax ID missing for US customs"); Reset to Draft; submit; the carrier completes them; submit again

**Expected Result:**
- One declaration at the carrier, 12,350 KGM SM2, for the booking number, shipper responsible, legal entity submitting, logged as sent (valid VGM 1.0, no undefined fields); replaced at 12,410; the description change sends nothing; retracted; un-retracted, SM1
- 400 "verified gross mass", nothing declared
- 400 naming the carrier's booking number
- 201 with a SISIM- reference, the body valid Shipping Instructions 3.0 with no undefined fields (the booking number, shipper, consignee, the container); RECEIVED; Rejected with PENDING_UPDATE and the reason; Draft with the same reference; sent as an update (UpdateShippingInstructions, same reference), UPDATE_RECEIVED; Confirmed, COMPLETED; then 409

**Status:** PASS (2026-10-27, automated: tests/dcsa-messages.test.js; the notification refusals in tests/carrier-integrations.test.js)

---

### TC-074: The carrier's Master B/L, VGM declarations and events (DCSA phases 4–6)
**Feature:** Master B/L draft → approve → issue → surrender; Shipping Instructions update and cancel; House B/L in the Master's SI (G25); VGM declarations with evidence and VG01; Track & Trace 3.0 pushed and pulled; OVS vessel times; milestone DCSA events (ARCHITECTURE.md §8.42)
**Precondition:** A scratch legal entity with email and phone on a scratch export office; complete NLRTM → USNYC MAEU shipments booked and confirmed through the demo carrier; the consignee with an LEI
**Steps:**
1. Submit the Shipping Instructions; the carrier drafts; read the Master B/L; approve it; the carrier issues it; send an update and cancel; the carrier surrenders it
2. On another shipment: send an update, cancel the update, cancel the instructions, reset and submit again
3. Issue a House B/L and submit the Master's instructions
4. Declare a container's VGM, attach a weighbridge ticket, generate a VG01, re-declare, withdraw; file a document against another shipment's declaration; remove the declared container
5. Report gate-ins, a corrected gate-in, an older copy, an estimated then actual departure, an arrival, customs release, a gate-out and its retraction; retract the actual departure; pull the events; push a departure naming only vessel and voyage
6. Set the carrier's vessel times (estimated, then actual); check vessel times; let AIS report a departure; run the three poll sweeps
7. Create a template milestone with a DCSA event that doesn't exist, then one that does; log the event

**Expected Result:**
- The draft is read and valid; the instructions show Confirmed; the review compares shipper, consignee, each container and seal, the ports; a review task opens, closes on approval; issued: the shipment takes the Master B/L number, B/L Issued completes; update and cancel 409; surrendered: the instructions COMPLETED
- The update goes under the same reference; its cancellation leaves the instructions standing; the cancellation makes them Cancelled; reset sends new instructions under a new reference
- The Master's instructions carry the House B/L under its number, valid DCSA with no undefined fields
- One declaration, flagged "no evidence"; the ticket and VG01 filed against it clear the flag; the re-declaration is flagged again, the earlier keeps its files; the retraction is on record; 400 for the other shipment's declaration; 409 for the declared container
- Container events and milestones from the events; the correction corrects, the older copy is ignored; the retraction removes the container event; the retracted departure falls back to the latest estimate and its Sailed events go; the pull adds and retracts nothing again; the vessel-only departure reaches the shipments on that voyage and not the next one
- The estimates move the leg (carrier estimate), the actual confirms it and completes Vessel Departed; AIS leaves it; the sweeps answer 200
- 400 for the unknown event; the valid one completes its milestone

**Status:** PASS (2026-10-28, automated: tests/dcsa-documents-events.test.js)

---

### TC-075: The DCSA documents and events screens
**Feature:** Master B/L card (foldable, critical facts first), VGM declarations with evidence and VG01, Milestones & Events (sea leg sources, milestone DCSA events, From the carrier), Test Tools → DCSA Carrier tabs — mockup https://claude.ai/artifact/VUTPKnRAjdPjfb8DntUxVs
**Precondition:** A booked shipment with the demo carrier, Shipping Instructions drafted into a Master B/L, one container's VGM declared, gate-in and departures reported
**Steps:**
1. Shipping Instructions: read the card; Show all fields; fold and unfold; Approve draft; Cancel instructions then Keep them
2. VGM: open a container's declarations; attach a weighbridge ticket; Generate VG01
3. Milestones & Events: read the sea leg and the milestones; Sync carrier events
4. Test Tools → DCSA Carrier: Shipping Instructions & B/L → Issue; Track & Trace → Loaded; Vessel times; back on Shipping Instructions

**Expected Result:**
- DRAFT · TO REVIEW, "No differences", the key facts; the field list opens with each container; folded, the body is gone; APPROVED and "Waiting for MAEU to issue it"; the cancel confirmation names the reference, Keep them closes it
- "No evidence on file", then "Weighbridge ticket"; the evidence and VG01 chips; "Generate VG01 again"
- ETD tagged ACTUAL; Vessel Departed tagged "Transport · Departed at POL", Delivered "Completed by hand"; the carrier's events with "Vessel Departed completed"; "Nothing new from MAEU"
- Issued; "Loaded recorded for …"; the vessel-time form; the card ISSUED and the instructions locked

**Status:** PASS (2026-10-28, automated: cypress/e2e/dcsa-documents-events.cy.js; src/components/shared/MasterBlPanel.test.jsx)

### TC-076: Amending the issued Master B/L (DCSA eBL 3.0.3 amendment)
**Feature:** Request amendment on an issued Master B/L — preview of what differs, the carrier's answer, the amended B/L — mockup https://claude.ai/code/artifact/1bf14417-6d13-4009-a277-ada52600d001
**Precondition:** A shipment with the demo carrier whose Master B/L is issued; a container's seal changed on the shipment since
**Steps:**
1. Shipping Instructions → Master B/L card: Request amendment; read the preview; Send amendment to MAEU
2. Cancel the amendment; request it again
3. Test Tools → DCSA Carrier → Shipping Instructions & B/L: Decline the amendment (with a reason); request again; Accept the amendment
4. Originals surrendered for amendment; Issue the amended B/L
5. With nothing changed on the shipment, Request amendment

**Expected Result:**
- The preview lists the one seal change (on the B/L → shipment now); the card shows ISSUED · AMENDMENT REQUESTED and WAITING FOR MAEU
- Withdrawn: nothing pending; a new request goes again
- Declined: the reason on the card, a decline task on the Kanban (closed by the next request); accepted: "Return the 3 original B/Ls", a task until they're back, the amendment steps
- The amended B/L under the same number, the card listing the change (was → now), History with the request, decline and amendment
- "Nothing to amend"; a draft B/L points to Send update instead

**Status:** PASS (2026-10-28, automated: tests/dcsa-amend-equip-arrival.test.js; cypress/e2e/dcsa-amend-equip-arrival.cy.js; src/components/shared/MasterBlPanel.test.jsx)

### TC-077: Equipment by ISO 6346 code, 45' units, seals with who applied them
**Feature:** DCSA phase 3 — containers carry their ISO code and a list of seals
**Precondition:** A shipment with containers
**Steps:**
1. Cargo → a 40' high cube: read the equipment type; open the picker
2. Add a 45' High Cube container; add a customs seal to a container (＋ Add seal, Applied by: Customs); save
3. Send the booking, the Shipping Instructions and a VGM declaration

**Expected Result:**
- 45G1 shown first, "was 40HC"; the picker grouped 20/40/45 ft by ISO code
- The 45' unit is L5G1 and counts 2 TEU; the cargo table shows each container's code and every seal with who applied it; History logs the seals
- The booking asks for one line per ISO code (a 40' high-cube reefer stays 45R1, its set point on its line); the Shipping Instructions and the VGM list every seal with its source; the Shipping Instructions carry no reefer settings

**Status:** PASS (2026-10-28, automated: tests/dcsa-amend-equip-arrival.test.js; cypress/e2e/dcsa-amend-equip-arrival.cy.js)

### TC-078: The carrier's Arrival Notice and Port Call times
**Feature:** DCSA Arrival Notice 1.0 on the import side (Booking & Routing → Arrival Notice); Port Call 2.0 berth times
**Precondition:** A shipment whose Master B/L the demo carrier issued; one container with its own detention days; a THC accrual already on the shipment
**Steps:**
1. Test Tools → DCSA Carrier → Shipping Instructions & B/L: Publish Arrival Notice; open Arrival Notice on the shipment
2. Use the carrier's days on the container that differs; Add as accruals
3. Announce a second version (lightweight); Ask MAEU again
4. Generate AN01 from it
5. Test Tools → Vessel times: send an actual departure and an estimated, then actual, arrival as Port Call events; publish another Arrival Notice with a later date

**Expected Result:**
- Version 1: the vessel, the arrival, pickup and return points, release state; the ETA moved; empty free days FILLED; the differing one SAYS 10 DAYS with Keep / Use
- The container takes the carrier's 7 days; the chosen charges become BUY accruals (collect), the one looking entered stays unticked; asking again adds nothing
- Version 2 is current, both kept; nothing new on asking again
- AN01 carries the carrier's ETA, last free day, pickup and return points
- The leg's ETD and ETA are confirmed (ACTUAL); the later Arrival Notice estimate doesn't undo the arrival; a call for a voyage no shipment has is answered with a warning

**Status:** PASS (2026-10-28, automated: tests/dcsa-amend-equip-arrival.test.js; cypress/e2e/dcsa-amend-equip-arrival.cy.js; src/pages/shipments/ShipmentArrivalNoticePage.test.jsx)

---

## Area 13 — The House B/L Audit's Fixes and Dangerous Goods (2026-10-29, epic TKT-J0SDVB)

The server-side rules of the House B/L audit's fixes and the DG booking (ARCHITECTURE.md §8.44). The customer's DG
contact form is built (mockup 12f412e9, screen 5); the new controls on the House B/L panel wait for screens 1–4, so
TC-079 and TC-080 run through the API until they are built.

### TC-079: One title to the cargo: originals, void, eBL, telex release
**Feature:** the originals log both ways, void rules, eBL and telex release guards (H1, H2, H3, M5, M6, L1)
**Precondition:** A ready telex-release shipment on an export office whose legal entity has a SCAC and address; a second one for the eBL
**Steps:**
1. Issue the House B/L in 3 originals; hand all 3 to the shipper; try a 4th handover
2. As admin, void it; surrender it at origin; issue it as an eBL
3. Record 2 returned, then 2 more, then the last one
4. As an operator, void it; as admin, surrender it at origin, then void it
5. On the second shipment, issue an eBL on WAVE; mark it surrendered by hand; void it

**Expected Result:**
- 3 out; the 4th is refused (409, all out already)
- Each is refused (409) while originals are out; the void and the surrender say 3 are still with the shipper
- 1 still out; more than are out is refused (400); then none out
- 403 for the operator; the surrender goes; the void is refused once surrendered for delivery (409)
- Both refused (409): a live eBL is surrendered and voided only through its platform

**Status:** PASS (2026-10-29, automated: tests/house-bl-audit-fixes.test.js)

---

### TC-080: Shipped on board, the issuer, the notation, approval, clauses, House vs Master
**Feature:** M1, M2, M3, M4, L2, L3, L4
**Precondition:** A ready shipment with two containers; its export office's legal entity first without a SCAC
**Steps:**
1. Load one container; read readiness. Load the second
2. Issue with the legal entity lacking a SCAC; add the SCAC and issue
3. Issue another as Received for shipment; add the on-board notation before loading, after loading, and again
4. Add 11 clauses to a draft, then 2; send the draft for approval without an email, then to the shipper; record changes asked without saying what, then with; generate a new draft and record an answer; send again and approve
5. Have the carrier draft its Master B/L; compare; replace a seal on the shipment and compare again

**Expected Result:**
- 1 of 2 loaded: not shipped on board, naming the container that isn't; with both, shipped on board dated by the last loading in Rotterdam's own day
- Refused, asking for the issuer's SCAC; issued, dated in the office's own day
- 409 before loading; then the notation on the same B/L (version 1), dated and in its DCSA document; 409 the second time
- 400 for 11 clauses; the 2 are on the draft and in DCSA carrierClauses after the fixed ones; 400 without an email; recorded as sent; 400 without the change; recorded with the shipper's words; 409 (the answer belongs to the draft sent); approved
- No Master: nothing to compare; then the House matches; after the seal change one difference (both seal values), on the House B/L and the Master B/L card

**Status:** PASS (2026-10-29, automated: tests/house-bl-audit-fixes.test.js; src/utils/houseBlPrint.test.js)

---

### TC-081: Dangerous goods in the DCSA booking, the shipper's emergency contact, DG01
**Feature:** DG in Booking 2.0 (TKT-K7ICYT finding) and the shipper's DG emergency contact (the user's call, 2026-10-29)
**Precondition:** A shipper (a Rotterdam paint maker) with no DG emergency contact; its MAEU shipment with two 40' HC containers of paint (class 3, 80 drums each), one missing its UN number and proper shipping name, and one 20' container that isn't DG
**Steps:**
1. Send Booking Request
2. Complete the container (UN 1263, PAINT). Customers → the shipper → Profile: tick Ships dangerous goods; give a name but no phone; then a phone that isn't a number
3. Give the contact: Van Wijk DG Desk, +31 10 437 2299, CHEMTREC, CCN-204417; Save Profile; save the customer again through the API without the contact field; send Booking Request
4. Generate DG01; untick Ships dangerous goods, Save Profile, and generate it again
5. Repeat step 3's saves with the customer service as the source (`customer_source=remote`)
6. Open App Settings

**Expected Result:**
- 400, naming the container's missing UN number and proper shipping name and the shipper's missing contact, by the shipper's name
- The form says a name and a 24-hour phone are needed, then that it must be a phone number, and holds Save; the API answers 400 for both
- Saved with all four fields; kept by the save without it; sent: on the 45G1 line UN 1263 PAINT class 3, 32,400 kg in 160 DR, the emergency contact with all four fields, nothing on the 20' line; a valid Booking 2.0 request
- DG01 prints the contact, the 24-hour phone, provider and reference, no CHEMTREC/CANUTEC hotline text; with no contact it isn't generated, saying to add it to the shipper's profile
- The same through the customer service
- No Compliance tab: the org-wide DG Compliance Address is gone

**Status:** PASS (2026-10-29, automated: tests/carrier-booking.test.js; tests/container-packages.test.js; tests/customer-service-toggle.test.js; src/utils/dgDeclaration.test.js; cypress/e2e/customer-dg-contact.cy.js)

---

### TC-082: The 0.91.12 release audit's fixes
**Feature:** release audit R1–R5 (epic TKT-KT4QIC, ARCHITECTURE.md §8.44)
**Precondition:** A shipment with an issued House B/L whose 3 originals are with the shipper; another issued as a live eBL on WAVE; a demo-carrier shipment N with an issued Master B/L and a sea leg on MAERSK KENSINGTON
**Steps:**
1. Delete each of the two House B/L shipments
2. Call the demo carrier's API (`/dcsa-sim/v3/service-schedules`) with no token, with `dcsa-simulator`, and with the token from `GET /api/dcsa-simulator/status` (admin)
3. Create shipment X, not booked with the demo carrier, naming N's Master B/L; publish an Arrival Notice for N
4. Mark N Completed; publish another Arrival Notice; send an actual berth arrival for its voyage on another day
5. Post to the old `…/containers/:id/vgm/simulate-response` for a Submitted VGM; open Test Tools

**Expected Result:**
- 409 both times ("an issued House B/L" / "a live eBL", cancel instead); the House B/L and its originals log are still there
- 401, 401, 200
- N gets the new version; X gets no Arrival Notice
- No new version on N; the carrier is told N "is Completed: not changed"; the leg keeps its arrival
- 404, the VGM stays Submitted; Test Tools has no VGM Simulator tab

**Status:** PASS (2026-10-29, automated: tests/house-bl-audit-fixes.test.js; tests/dcsa-simulator.test.js; tests/dcsa-amend-equip-arrival.test.js; tests/dcsa-messages.test.js)

---

## Area 14 — The » Advance Bar on Shipment Pages (2026-11-02, TKT-ACI6J1)

The bar down the right edge of every shipment page (ARCHITECTURE.md §8.45, mockup d3c085ee, style B). Frontend only.

### TC-083: » walks the shipment's tree in order
**Feature:** » opens the next item of the sidebar tree, in the admin-saved order, nothing skipped
**Precondition:** A Central FCL export NLRTM → USNYC on MAEU, 1 × 40' HC of flat-packed furniture, no contract or schedule yet,
no customs broker; an export VGM and an import Delivery ordered. Logged in as an admin
**Steps:**
1. Open the shipment's Overview
2. Open the first row of the sidebar, then click » until there's no bar, noting the name on the bar each time
3. As a trade manager, open the last service row
4. On Overview, order an import Unloading service, then click »

**Expected Result:**
- On Overview the bar reads "Next · Milestones & Events" (for the admin-saved order) and the page's scroll area ends where the bar starts
- The names, in order, are the sidebar's rows top to bottom: a group's rows one by one (Contracts & Schedules,
  Carrier Booking, Shipping Instructions, Arrival Notice, Customs Filing, Delivery Service), VGM under Export Services,
  the three Accounting rows, History last; Carrier Booking and Customs Filing open on their lock and » still moves on;
  the sidebar highlights each row reached; on History there is no bar and the page gets its width back
- The bar reads "Next · History": no Accounting rows for a trade manager
- » goes to Milestones & Events, not to the new service; the Unloading row appears under Import Services at once

**Status:** PASS (2026-11-02, automated: src/shipmentNavSequence.test.js; src/components/shared/ShipmentAdvanceBar.test.jsx; cypress/e2e/shipment-advance-bar.cy.js; real-browser pass on SHP-AQ1FIM, 16 rows)

---

### TC-084: » saves first, and dialogs stop it
**Feature:** » runs the page's save check; Alt+→; dialogs and prerequisite locks
**Precondition:** The shipment of TC-083
**Steps:**
1. On Cargo, click + Add Container, leave the form empty, click »
2. On Overview, press Alt+→
3. On Overview, open + Request Service, press Alt+→; close the dialog
4. Open Customs Filing (locked: no customs broker, no priced cargo line), press Alt+→

**Expected Result:**
- The page stays on Cargo; the bar flashes red; the toast says the container form has incomplete/invalid fields and names them; nothing is saved
- Milestones & Events opens
- Nothing happens while the dialog is open (it covers the bar)
- The lock leaves the bar above its backdrop; Alt+→ opens VGM

**Status:** PASS (2026-11-02, automated: src/components/shared/ShipmentAdvanceBar.test.jsx; src/components/primitives/Modal.test.jsx; cypress/e2e/shipment-advance-bar.cy.js; real-browser pass in dark and light)

---

## Area 15 — EMO and IMO fill themselves from the ports (2026-11-06)

One rule for the Export and Import Managing Office (ARCHITECTURE.md §8.46, mockup f7b10beb v2): the office at the port,
else one in its country; your own office only breaks a tie.

### TC-085: The New Shipment form fills EMO and IMO, and a pick of your own sticks
**Feature:** EMO/IMO lookups filled from the route; the API and quote conversion use the same rule
**Precondition:** An active SE office at NLRTM and an active SI office at USNYC; a second SE office in the Netherlands
(NLMOE) for the tie. Logged in as an operator of the Rotterdam office
**Steps:**
1. New Shipment, Rotterdam (NLRTM) to New York (USNYC)
2. Open the EMO lookup and pick the other Dutch office; change the POD to USLAX; click "Use automatic"
3. Create a shipment through the API with no EMO/IMO, from a port with no office in its country
4. Convert a quote whose office is the export side

**Expected Result:**
- EMO and IMO fill with the two offices, tagged AUTO, "At the port of loading, NLRTM" / "At the port of discharge, USNYC" underneath; the lookup lists them first under "Fits this route"
- The pick stays (YOUR PICK) through the POD change; "Use automatic" puts the rule's office back
- 400 naming the side and the reason
- The quote's office stays the EMO; the IMO is filled from the rule; a side the rule can't fill comes back as `officeWarning` and shows as a warning toast

**Status:** PASS (2026-11-06, automated: tests/office-resolution.test.js (34); tests/shipment-integrity.test.js; cypress/e2e/shipment-form.cy.js; Edge pass on the CI test copy, dark and light)

---

## Area 16 — Trade Horizon next: Contracts & Schedules, the shipment header, the » pill (2026-11-06)

The redesigned Contracts & Schedules page, the header's facts on every shipment page and the » pill (ARCHITECTURE.md §8.47,
mockup 402fb5b5 v3).

### TC-086: The route reads as a rail and is changed in the route table
**Feature:** Route legs card: View (rail) and ✎ Edit route (the route table, pill look) with the Save checks live
**Precondition:** A Central FCL export NLRTM → USNYC on MAEU via BEANR: MAERSK ALLEGRO 449F to Antwerp, MAERSK KENSINGTON
449W to New York, sailing saved; 2 × 40' HC of oak dining tables. A second shipment NLRTM → USNYC with no legs
**Steps:**
1. Open Contracts & Schedules on the first shipment
2. Click ✎ Edit route; change leg 2's From to DEHAM; give leg 2 a vessel with no carrier
3. Discard; then open the second shipment's Contracts & Schedules

**Expected Result:**
- The hero shows NLRTM → BEANR → USNYC, 19 days, 2 sea legs, transship at BEANR, the main vessel MAERSK KENSINGTON; the rail shows leg 1 FEEDER and leg 2 MAIN, both Planned, "Legs meet at BEANR"
- The table opens in the pill look with ✓ on all four checks; after the changes "legs meet end to end" and "a carrier wherever there is a vessel" turn to "!" and the problem list names the gap; the card's footer offers Discard and Save route
- The rail is back unchanged; the second shipment opens straight in the table, with "No legs yet. + Add leg, then fill in From and To" and no checks row

**Status:** PASS (2026-11-06, automated: src/pages/shipments/schedules/SchedulesParts.test.jsx; cypress/e2e/schedule-leg-cascade.cy.js, schedules-happy-path.cy.js, schedule-catalog-search.cy.js; Edge pass on the CI test copy, dark and light)

---

### TC-089: Pick-ups before the sea legs, and their dates (the user's golden rule)
**Feature:** journey order on screen and as saved; the order and date checks
**Precondition:** A shipment NLRTM → USNYC whose stored legs are a SEA leg NLRTM → USNYC and, after it, a Pick-up
NLAMS → NLRTM (Carrier's Haulage, 16 Nov), as Save stored them before the fix (SHP-IOJNTD)
**Steps:**
1. Open Contracts & Schedules, ✎ Edit route
2. Add Sailing: pick a sailing via BEANR (two sea legs, ETD 20 Nov)
3. Change the pick-up's dates to 21 Nov → 22 Nov; then clear its arrival date
4. Put them back to 16 Nov and Save route; reload

**Expected Result:**
- The Pick-up is the first row, the SEA leg the second; no unsaved changes
- Pick-up, SEA NLRTM → BEANR, SEA BEANR → USNYC, in that order; every check ✓
- "! dates in order" with "Leg 2 (SEA) departs 2026-11-20 (ETD), before leg 1 (Pick-up) arrives 2026-11-22 (ETA)", then "… before leg 1 (Pick-up) even departs 2026-11-21 (ETD)"; Save refuses with the same sentence
- The stored legs read Pick-up 0, SEA 1, SEA 2; in dark mode every dropdown's open list is readable

**Status:** PASS for steps 1 and the rules (2026-11-06, automated: src/utils/legChain.test.js; SchedulesParts.test.jsx; real-browser check of step 1 on SHP-IOJNTD on the developer's stack). Steps 2–4 end to end: not run (they write to the data; the CI test copy was blocked by the developer's running stack)

---

### TC-090: The server refuses a route that breaks the rules
**Feature:** lib/route-rules.js on every leg write; PUT /api/shipments/:id/legs (whole route, all or nothing)
**Precondition:** A shipment NLRTM → USNYC (SPOT, FOB, real parties)
**Steps:**
1. Save the user's example route in one call: MH NLAMS Door → NLRTM CY, CH NLRTM CY → NLRTM Terminal, SEA NLRTM → USNYC, CH USNYC Terminal → USJEC CY, MH USJEC CY → USCHI Door
2. Save it with the pick-up moved last; with two CH pick-ups; MH after CH on the pick-up; CH after MH on the delivery; a pick-up reaching the POL after the ETD (with and without an arrival date)
3. On a route with only a SEA leg, POST a CH pick-up without legOrder; then with legOrder 0; then an MH pick-up at 0
4. Turn the MH pick-up into CH; move the SEA leg to position 0; change the vessel; set the CH pick-up's arrival after the ETD

**Expected Result:**
- 1: saved, stored in that order at positions 0–4
- 2: each 400, code ROUTE_RULES, the error naming the problem and (order) "The order is: the pick-up legs…"; nothing written
- 3: refused; then added in front; then added in front of it
- 4: refused; refused; saved; refused

**Status:** Written (tests/route-rules.test.js, in npm test); the rules themselves PASS in Vitest (legChain.parity.test.js, 18). The backend run waits for a server with this code (the developer's stack was running the previous build)

---

### TC-091: A change the route table refuses opens the dialog, not a toast
**Feature:** LegsTable onRefuse on Contracts & Schedules (ProblemsDialog "That change wasn't made")
**Precondition:** A Central shipment NLRTM → USNYC (FOB, real parties, one 40HC) with a CH pick-up NLAMS Door → NLRTM and a SEA leg; the contract offers the carrier's pick-up from a door at NLAMS
**Steps:**
1. Contracts & Schedules → Edit route → + Add leg → Pick-up (it comes as Merchant's Haulage: the side has its CH)
2. Change the new leg to Carrier's Haulage and leave the field

**Expected Result:**
- The dialog "That change wasn't made" lists "A pick-up has at most one Carrier's Haulage leg…" and "The order is: …"; no toast
- Fix issues closes it; the new leg is back to Merchant's Haulage, one CH pick-up remains

**Status:** PASS (2026-11-06, automated: cypress/e2e/schedules-route-dialogs.cy.js, Edge)

---

### TC-092: A contract that no longer fits the route comes off on Save, after a warning
**Feature:** Save on Contracts & Schedules with a contract the draft no longer fits (validateDraft dropContract; stillOnContract)
**Precondition:** Two Central shipments NLRTM → USNYC on the same HLCU contract, each with a saved HLCU sailing
**Steps:**
1. Shipment 1: Edit route, change the sea leg's To to USBAL, Save
2. Back
3. Save again → Save and remove the contract
4. Shipment 2: change only the vessel name, Save

**Expected Result:**
- 1: the dialog "Save the route?" says "<contract> comes off this shipment when you save: it doesn't cover NLRTM → USBAL as the route now stands"
- 2: closes; nothing saved; the shipment keeps the contract
- 3: "Saved. <contract> came off: add a contract that fits."; the shipment stays Central with no contract; the sea leg ends at USBAL; Add Contract is enabled
- 4: "Saved" with no dialog; the contract stays (a shipment with no routing line recorded is judged on the contract alone)

**Status:** PASS (2026-11-06, automated: cypress/e2e/schedules-route-dialogs.cy.js, Edge)

---

### TC-093: A contract line's legs are typed in the editor (Pick-up / SEA / Delivery)
**Feature:** Master Data → Contracts, the routing lines editor (RoutingLinesEditor Leg dropdown, applyLegType, lineProblems)
**Precondition:** An active HLCU contract, one line SEA NLRTM → USNYC
**Steps:**
1. Edit the contract; + Add leg; From NLAMS, To NLRTM; Leg: Pick-up
2. Add the place DEBER; By: Truck
3. Set the SEA leg's Leg to Pick-up
4. + Add leg; From USNYC, To USCHI; Leg: Delivery; Save Changes

**Expected Result:**
- 1: the leg moves to the top, its From lists NLAMS, from a Door
- 2: the line's chips read PKU NLAMS DEBER · Door · Truck
- 3: "That change wasn't made. A line has at most one Pick-up leg…" and the order; the leg stays SEA
- 4: the Delivery leg goes last; saved, the contract's legs are Pick-up NLAMS→NLRTM [NLAMS DEBER] by Truck, SEA NLRTM→USNYC, Delivery USNYC→USCHI [USCHI]; a Truck pick-up from DEBER finds it, a Barge one doesn't

**Status:** PASS (2026-11-07, automated: cypress/e2e/contract-typed-legs.cy.js, Edge; src/components/contracts/RoutingLinesEditor.test.jsx)

---

### TC-094: The contract search judges carrier haulage on the typed legs (place, kind, mode), the shipment's CH leg wherever it sits
**Feature:** findMatchingContractLegs (server.js + service); deriveHaulageNeeds; the startup typing of stored contracts
**Precondition:** A contract with a door-to-door line (Pick-up NLAMS DEBER Door by Truck, SEA NLRTM → USNYC, Delivery to USCHI Door) and a barge line (Pick-up VNSGN Door by Barge → VNVUT, SEA VNVUT → USSAV)
**Steps:**
1. /contracts/match NLRTM → USNYC asking pick-up NLAMS / DEBER / DEHAM Door; NLAMS Container Yard; by Truck; by Barge
2. VNVUT → USSAV asking pick-up VNSGN Door by Barge; by Truck; no mode; VNSGN → USSAV
3. GET /api/contracts?pol=NLAMS; routingTerm D2D from NLAMS; CY2P; P2P
4. A shipment route MH NLAMS Door → NLRTM CY, CH NLRTM CY → NLRTM Terminal, SEA, CH USNYC Terminal → USJEC CY, MH USJEC CY → USCHI Door
5. Restart the server on data with old-shape contracts

**Expected Result:**
- 1: NLAMS, DEBER, Truck match (with the Pick-up leg returned, matched legs = SEA); DEHAM, Container Yard, Barge don't
- 2: Barge and no mode match; Truck doesn't; VNSGN isn't a port of loading
- 3: not found by NLAMS; found by D2D from NLAMS; not by CY2P or P2P
- 4: the search asks for pre-carriage from a Container Yard at NLRTM and on-carriage to a Container Yard at USJEC (it used to ask for nothing)
- 5: each old flag becomes a typed Pick-up / Delivery leg ("CY" → Container Yard); 8 of 40 contracts rewritten, the rest untouched; a second start changes nothing

**Status:** PASS (2026-11-07, automated: tests/contract-typed-legs.test.js (29), tests/routing-lines.test.js (43), src/pages/shipments/haulageNeeds.test.js (4); the startup log on the developer's data)

---

### TC-095: A contract stays while the carrier has the booking on it (release audit A1)
**Feature:** Contracts & Schedules Save (validateDraft); PUT /api/shipments/:id (409 BOOKING_WITH_CARRIER)
**Precondition:** A Central HLCU shipment NLRTM → USNYC (FOB, real parties, one 40HC) on a sailing; its booking sent and confirmed by the carrier
**Steps:**
1. Contracts & Schedules → Edit route → change the sea leg's To to USBAL → Save route
2. PUT /api/shipments/:id with the contract cleared (what "Save and remove the contract" sends)
3. Change it to another contract; on a second shipment whose booking isn't sent, clear the contract

**Expected Result:**
- 1: "Can't save yet": the contract no longer fits, HLCU has the booking on it (confirmed), amend it first; no "Save the route?" dialog; Discard keeps the contract
- 2: 409 BOOKING_WITH_CARRIER, the contract stays
- 3: both saved as before

**Status:** PASS (2026-11-07, automated: tests/release-audit-0913.test.js; cypress/e2e/schedules-route-dialogs.cy.js)

---

### TC-096: The creator keeps seeing a shipment whose ports resolve to other offices (release audit A2)
**Feature:** POST /api/shipments, quote conversion: controlling_office_id
**Precondition:** An occ_bk user of the NLRTM export office, working in it
**Steps:**
1. Create a shipment from a port whose export office is another country's
2. Open it as that user
3. Create one from NLRTM

**Expected Result:**
- 1: the export office is that other office; the controlling office is the user's
- 2: it opens (it used to be 404)
- 3: the export office is the user's; no controlling office is added

**Status:** PASS (2026-11-07, automated: tests/release-audit-0913.test.js)

---

### TC-097: Contract lines: a Pick-up leg needs its To; the Dashboard shows it as a pick-up (release audit A3, A4)
**Feature:** lineProblems (lib/routingLines.js, the service copy, src/utils/routingLines.js); DashboardPage legChipLabel
**Steps:**
1. POST /api/contracts with a Pick-up leg NLAMS → (blank) and a SEA leg NLRTM → USNYC
2. Open a contract with typed legs on the Dashboard's contract card

**Expected Result:**
- 1: 400 "The Pick-up leg needs its To…"; nothing saved (it used to save two lines, one with no SEA leg)
- 2: chips read "NLRTM → USNYC", "PKU NLAMS DEBER · Door · Truck", "DEL USCHI · Door" ("PKU any · Door" for a pick-up anywhere)

**Status:** PASS (2026-11-07, automated: tests/contract-typed-legs.test.js, tests/routing-lines.test.js, src/utils/routingLines.test.js)

---

### TC-152: Line agents under Suppliers, their desks, and booking by e-mail (2026-12-23, ARCHITECTURE.md §8.77)
**Feature:** Master Data → Suppliers (MdmSuppliersPage.jsx), → Line Agents (MdmLineAgentsPage.jsx, lineAgents/LineAgentProfile.jsx,
LineAgentForm.jsx), lib/line-agent-desks.js, /api/line-agents*; the carrier's profile (read-only Line agents, "Book by e-mail");
booking by e-mail (BookingByEmail.jsx, /api/shipments/:id/booking-request/email*); AgentEmailModal.jsx (dispute and release e-mails)
**Precondition:** an admin or operator; a carrier with "Book by e-mail" ticked on its Connection tab (or, in production, with no
connection); a line agent of it with a Bookings, Accounts, Equipment, Import and General desk, covering the shipment's port of loading
(export, booking) and of discharge (import); a complete Central shipment of that carrier whose export and import offices have e-mail
settings; a second profile of the same agency for another carrier, with the same tax number written differently
**Steps:**
1. Master Data → Suppliers: the two cards; open Line Agents; filter by the carrier, by Inactive, search the tax number
2. Open the agent's row: the desks, the coverage, Same company; follow Same company; edit a desk with a bad e-mail, then a good one
3. On the profile add a port (typed or looked up) and a whole country; try the same place, side and role on the other profile of
   the same carrier
4. Master Data → Suppliers → Carriers → the carrier: Line agents (who covers what), Check a route, click an agent's name
5. Shipment → Carrier Booking → Details: the e-mail section; change To, then "Back to the Bookings desk"; Send booking request by
   e-mail
6. Booking & Review: record Confirmed without a number, then with one; on Details send an update, record its confirmation; Cancel
   Booking, then record Cancelled
7. Documents → Send by e-mail a BR01, then an MB01
8. Freight Audit: an invoice issued by the agent, dispute an ocean freight line and a detention line, E-mail the dispute for each
9. Arrival Notice → Ask for release

**Expected Result:**
- 1: Carriers and Line Agents with their counts; the list shows carrier, based at, coverage chips, desk letters, creditor code and
  the Active switch; the filters narrow it; both profiles of the agency show SAME COMPANY
- 2: each desk with its e-mail and what CargoDesk sends there, an empty desk "Empty: the General desk is used (…)"; Same company
  opens the other carrier's profile; a bad e-mail disables Save with "The … desk's e-mail isn't valid", a good one saves and History
  says the desks changed
- 3: both rows appear ("A port beats its country"); the duplicate is refused naming the first agent
- 4: the coverage read-only with the agents' names; the route check gives the four agents; a name opens that profile on Line Agents
- 5: To is the Bookings desk with its Cc and "The Bookings desk of …, the shipment's booking agent"; a changed address says "Changed
  for this shipment" with the way back; sending builds the BR01 into Documents, e-mails it from the export office, the booking is
  Pending "e-mailed to …", History "BOOKING_REQUEST_EMAILED"
- 6: Record waits for the number; confirmed, the booking and the shipment carry it and the milestone and booking e-mails follow;
  the update goes by e-mail and its confirmation keeps the booking confirmed under the new number; the cancellation is e-mailed to
  the same address and the booking stays confirmed until Cancelled is recorded
- 7: To is the agent's Bookings desk for the BR01 and its Documentation desk (or General) for the MB01, with the desk's Cc
- 8: the freight line proposes the Accounts desk, the detention line the Equipment desk, each with the invoice and the reason;
  sent from the export office
- 9: the Import desk with the booking or B/L and the containers; sent from the import office, History "RELEASE_REQUESTED"

---

### TC-151: Reason Codes and Charge Codes switched on and off instead of deleted (2026-12-21, ARCHITECTURE.md §8.76)
**Feature:** src/components/shared/ActiveSwitch.jsx, MdmReasonCodesPage.jsx, MdmChargeCodeListPage.jsx; lib/reason-codes.js (`active`,
lastOfKind), lib/charge-codes.js (`active`, Other stays on), PUT /api/reason-codes/:code and /api/charge-codes/:code with `active`
**Precondition:** an admin; the seeded reason codes (five for skipping a space configuration: Allocation exhausted, Carrier-direct
booking, Customer request, Operational exception, Other) and the seeded charge codes; a test reason code for skipping a space
configuration and a test charge code nothing uses
**Steps:**
1. Master Data → Reason Codes: switch the test code off on its row; open the contract lookup's skip reason (or GET
   /api/reason-codes?function=space_skip); back on the page, the Inactive filter; switch it on again
2. Switch off every skip reason but the test code, then switch the test code off; then try to take "Skipping a space configuration"
   off it in its dialog; then Remove it; switch the others on again
3. Edit a reason code a shipment carries
4. Master Data → Finance → Charge Codes: switch the test charge off and on; switch Other off; open Other's Edit

**Expected Result:**
- 1: the row reads Inactive since today, greyed, the header "N ACTIVE · 1 INACTIVE"; the picker no longer offers it; the Inactive
  filter shows it alone; switched on, the picker offers it again
- 2: each of the others switches off; the test code's switch stays on with "Keep at least one active reason for skipping a space
  configuration: <its words> is the last one. Switch another on first."; taking the kind off it and Remove are refused the same
  way (409)
- 3: "N shipments carry this reason, so it can't be removed: switch it off instead"; no Remove
- 4: the test charge goes off and on (a new cost line can't take it while off: "… is inactive on the Charge Codes list"); Other's
  switch is locked ("Always on"), nothing changes, its dialog says Other stays on and has no Remove; the server refuses switching it
  off or removing it (409)

**Status:** PASS (2026-12-21, automated: tests/reason-codes.test.js 26/26, tests/charge-codes.test.js 65/65 on the CI replica;
src/pages/mdm/MdmReasonCodesPage.test.jsx 8/8, MdmChargeCodeListPage.test.jsx 8/8; cypress/e2e/reason-codes-active.cy.js 2/2 in Edge
on the built app)

---

### TC-150: The contract lookup: the contract search as one table (2026-12-21, ARCHITECTURE.md §8.75)
**Feature:** src/components/shared/ContractLookup.jsx (rendered by ContractPickerModal, ShipmentFormPage.jsx), src/utils/contractLookup.js;
lib/contract-price.js (`types`, `oceanRates`), GET /api/contracts/match (`oceanRates` on every result)
**Precondition:** an admin; customers Orient Commodities (shipper and principal), Gulf Star Trading (consignee) and Arabian Gulf
Trading; no Lane Steering line on FE → ME; contracts CL-MAEU-… (Orient's, CNSHA → SGSIN → AEJEA on MGX, OF 40HC $1,250, BAF $210)
with a 20 TEU space configuration for Orient; CL-MSCU-… (Arabian Gulf Trading's, via SGSIN on MEX, OF 40HC $1,200, BAF, THC, B/L
fee), no configuration; CL-CMDU-… with two references: ORIENT-… (Orient's, Direct on MEG1, OF 40HC $1,090) with a 4 TEU
configuration another shipment holds pending, and FAK-… (everyone's: Direct $1,180, via Port Klang $1,120, Ningbo direct) with a
40 TEU configuration on Direct and via Port Klang. Pending shipments CNSHA → AEJEA for Orient, ETD in 20 days, 2 × 40HC: A, B and C
**Steps:**
1. Shipment A → Contracts & Schedules → Add Contract → Central → Search contracts
2. Open CL-CMDU-…, then FAK-…; open CL-MAEU-… and press Lines on its route line
3. Shipment B → the same; open CL-MSCU-… and press Use this routing; then pick Customer request; Confirm selection; leave the
   sailing search; open History
4. Shipment C → the same; open CL-CMDU-… → ORIENT-…; Use this routing; Confirm selection; Book anyway; leave the sailing search;
   open History
5. On a steered lane: Where to book → Don't use the steering: search contracts… (a reason) → Search contracts

**Expected Result:**
- 1: one table, Best buy rate and Remaining columns; CL-CMDU-… reads "2 references · 3 of 4 routings fit" and $2,705, CL-MAEU-…
  "1 routing", 20 TEU left; CL-MSCU-…'s named account is marked "Not this shipment's principal"
- 2: ORIENT-… is Full and says FAK-… under the same contract number has 40 TEU and fits: +$60 on this shipment; FAK-… is tagged
  Suggested, reads "2 of 3 routings fit" with "1 more routing … doesn't fit the shipment: CNNGB → AEJEA", via Port Klang first
  (MYPKG); CL-MAEU-…'s Lines show Ocean Freight 40HC $2,500, BAF $420, Buy for 2 × 40HC $2,920, and "Then: the sailing search CNSHA →
  AEJEA via SGSIN"
- 3: "2 space configurations still have room for this shipment" naming both, Confirm off until a reason is picked; the shipment is on
  CL-MSCU-… with no space configuration and the skip reason CUSTOMER_REQUEST; History "Space match skipped"
- 4: "Confirm shows the warning first"; "CMDU may reject this booking"; the shipment is on ORIENT-…'s configuration; History
  "Space overage"
- 5: the same table without Remaining, the reason with Change the reason / Back to the steering, "#1 on the steering" on the
  steering's contracts; a contract taken there is booked unsteered

**Status:** PASS (2026-12-21, automated: cypress/e2e/contract-lookup.cy.js 3/3 and cypress/e2e/where-to-book-dialog.cy.js 2/2 in Edge on
the built app and the dev server; src/utils/contractLookup.test.js 16/16, src/components/shared/ContractLookup.test.jsx 10/10;
tests/contract-price.test.js 24/24)

---

### TC-149: The pre-release audit of 0.91.24 (2026-12-20, TKT-YDVK9J)
**Feature:** lib/steering-dashboard.js carrierView (one row per contract), CarrierCount.jsx, lib/validation/issues.js (stop, drain,
sweepNow, the cause taken over, cause_kind), server.js gracefulShutdown, lib/validation/dependencies.js, scripts/export-sample-data.js
**Precondition:** an admin; a contract with two space configurations in the dates, an unsteered booking and a Central booking on none
of them; an export office of its own on a shipment
**Steps:**
1. Dashboard → Steering → Carrier count
2. Stop the server while the hourly re-check runs (POST /internal/dev/shutdown)
3. Deactivate the office and open the shipment at once; then the bell
4. Export the sample data

**Expected Result:**
- 1: one row for the contract: both configurations named, their space and steered figures added up, the unsteered TEU once, the other
  booking under steered as "+N outside your space", all of it in what the carrier counts
- 2: the re-check stops between two shipments and the database closes after it
- 3: the problem is kept with the office's cause and listed in the bell's Needs a fix
- 4: validation_issues isn't in the export

**Status:** PASS (2026-12-20, automated: tests/release-audit-0924.test.js 20/20 on the CI replica; SteeringViews.test.jsx with the
contract rows)

---

### TC-148: Dependants: a change elsewhere raises a shipment's problem, the bell and the header point at it (2026-12-19, TKT-YQA22N validation phase 5, ARCHITECTURE.md §8.74)
**Feature:** lib/validation/issues.js, lib/validation/dependencies.js, routes/validation-issues.js, validation_issues, the hooks in
PUT /api/offices/:id, lib/charge-codes.js and lib/track-trace.js, the after-save middleware (server.js); the header's CheckCountPill
and the bell's Needs a fix (App.jsx)
**Precondition:** an admin; two export offices A and B of its own (active); a complete shipment S (Customer Own) whose export office
is A, with a buy cost line under a charge code C of its own; a second shipment T on A
**Steps:**
1. Open nothing; Organization → Offices: deactivate A
2. Within a few seconds: the bell
3. Click S's line in Needs a fix
4. On Conditions of S: the header's count
5. Edit parties → Offices: pick B; save
6. Master Data → Finance → Charge Codes: retire C
7. Cancel T
8. (admin) POST /api/validation-issues/sweep twice

**Expected Result:**
- 2: Needs a fix lists S and T: "The export office (EMO) A is no longer active: pick an active one", "A was deactivated · <who> ·
  <date>. Opens Parties & Offices at the field"
- 3: Parties & Offices of S; the red box lists the problem; the header shows "! 1 TO FIX"
- 4: "! 1 TO FIX" opens Parties & Offices at the export office
- 5: saved; the box clears, the count goes, S leaves the bell (T stays)
- 6: nothing raised: a retired code's lines stay valid (K1)
- 7: T keeps no problem
- 8: the first run reports whether it was the baseline; the second is not one

**Status:** PASS (2026-12-19, automated: tests/validation-dependants.test.js 23/23 on the CI replica, ShipmentCheck.test.jsx 13/13,
cypress validation-dependants.cy.js 3/3 in Edge)

---

### TC-147: Dashboard → Steering's views: unsteered bookings, customer performance, carrier count (2026-12-19, TKT-9EH01S phase 3, ARCHITECTURE.md §8.73)
**Feature:** src/components/dashboard/SteeringViews.jsx (+ SteeringReport, UnsteeredBookings, CustomerPerformance, CarrierCount,
steeringViewParts), lib/steering-dashboard.js, GET /api/reports/steering/unsteered|customers|carriers, PUT …/thresholds,
ctx.spaceConfigsIn (routes/allocations.js), ctx.whereToBook.priceForShipment
**Precondition:** an admin; customer Orient (shipper and principal) and a consignee; contracts MAEU-… (OF 40HC $1,250 + BAF $210),
MSCU-… (OF 40HC $1,200), CMDU-… (OF 40HC $1,180); a 10 TEU space configuration for Orient on MAEU-…, by period, +2 TEU overbooking;
Orient's own Lane Steering line EU-N → NAM: #1 MAEU, #2 MSCU. Shipments NLRTM → USNYC for Orient, all sailing the same week:
s1 and s6 (2 × 40HC each) booked on #1 from Where to book; s2 (2 × 40HC) on MAEU-… from the contract search, reason Price; s3
(1 × 40HC) on CMDU-… from the search, reason Transit time; s4 cancelled; s5 (1 × 20DC) on Orient's own contract
**Steps:**
1. Dashboard, the week the shipments sail → Steering; read the report
2. The pill Unsteered bookings; pick the lane EU-N → NAM
3. The pill Customer performance; hover (or tab to) Orient's column; Change the thresholds to 0 % and 20 %, Save
4. The pill Carrier count
5. Light theme: the same views

**Expected Result:**
- 1: Without steering counts s2 and s3, each listed with its reason; the tab's one lane picker, no second one in the report
- 2: 2 shipments, 6 TEU (40 % of 15); MAEU-… #1 beside its configuration (8 of 10 used, +4 unsteered beside it), reason Price,
  $0 against the pick; CMDU-… not on it, reason Transit time, −$280 (1 × 40HC at $1,180 against $1,250 + $210)
- 3: Orient: held 10 TEU, used 0, +8 pending, use 0 % (amber), 6 shipments · 15 TEU, followed 2 of 4, unsteered 2 · 6 TEU with
  both reasons, cancelled 1 (17 %, amber); the hover card: steered 8 TEU on MAEU-… in their space, unsteered 4 on MAEU-… and 2 on
  CMDU-…, own 1; after the change neither figure is amber
- 4: MAEU 13 TEU: 62 % steered, 31 % unsteered, 8 % customer own; the configuration: 10 TEU +2 overbooking, steered 8, unsteered
  4, the carrier counts 12: 2 TEU into the overbooking; CMDU-…: no space configuration to compare
- 5: every view reads in light, no page errors

**Status:** PASS (2026-12-19, automated: tests/steering-dashboard.test.js 33/33 on the CI replica, SteeringViews.test.jsx 9/9,
cypress steering-dashboard.cy.js 5/5 in Edge; an Edge pass on the replica, dark and light, no page or console errors)

---

### TC-146: The pre-release audit of 0.91.23 (2026-12-16, TKT-OUGJ89)
**Feature:** routes/allocations.js (allocationFigures, matchAllocations), lib/where-to-book.js, lib/steering-booking.js, GET …/space-check, lib/shipment-copy.js, lib/booking-escalations.js, lib/dev-stack.js, every service's clean stop
**Precondition:** an admin; a customer's own steering line EU-N → NAM: #1 CMDU with a 4 TEU space configuration (+2 TEU overbooking), #2 MSCU (order only); the built-in DCSA carrier
**Steps:**
1. X (2 × 40' HC) booked on #1 from Where to book; open Where to book for X
2. The carrier rejects X; Y (4 TEU) booked on #1; on X: the space check, then book X on #1 again from Where to book
3. Z (1 × 40' HC) booked on #1; switch the configuration's overbooking off
4. U booked from the contract search with the reason Price; copy U
5. The carrier rejects U; escalate, instruct MSCU, book as instructed
6. `npm run dev`; Settings → Danger Zone → Shutdown Dev Server (or `POST /internal/dev/shutdown?stack=1`)

**Expected Result:**
- 1: #1 is available to X itself and the pick; its configuration holds 4 TEU of X, pending
- 2: Y is booked without a warning; X's space check: over by 2 (others' pending 4); booking X again: 409 OVERAGE, over by 2
- 3: Z In overbooking, then Space exceeded
- 4: the copy has no steering mode or reason code and isn't judged unsteered
- 5: U is on MSCU, no steering mode, verdict rebooked
- 6: every service and Vite stop (each closing its database), then the API server; `npm run dev` ends; nothing left on 3001–3008 or 5173

**Status:** PASS (2026-12-16, automated: tests/release-audit-0923.test.js 15/15 and tests/dev-stack.test.js 7/7 on the CI replica; step 6 live on the replica: three services, Vite and the monolith all exit 0, a service's database reopens)

---

### TC-145: Steering on the shipment: Where to book, prices, reason codes (2026-12-13, TKT-H1RG0U phase 2, ARCHITECTURE.md §8.72)
**Feature:** src/components/shared/WhereToBookDialog.jsx (+ SpaceBar, OverageWarning), ContractPickerModal (ShipmentFormPage.jsx),
SchedulesParts.jsx SteeringBlock, Master Data → Reason Codes (MdmReasonCodesPage.jsx), the contract editor's Applies to;
lib/where-to-book.js, lib/steering-booking.js, lib/contract-price.js, lib/reason-codes.js, GET /api/shipments/:id/space-check
**Precondition:** an admin; customers Orient Commodities (shipper and principal) and a consignee; contract MAEU-… (OF 40HC $1,250,
no 20DC rate) with a 4 TEU space configuration for Orient, by period, overbooking off, nothing booked on it yet; contract HLCU-…
(a flat OF $1,850, no space configuration); Orient's own Lane Steering line EU-N → NAM: #1 MAEU, #2 HLCU. Pending shipments
NLRTM → USNYC for Orient, ETD in 20 days: A with 2 × 40HC, B with 1 × 20DC, C with 1 × 40HC
**Steps:**
1. Master Data → Reason Codes: read the list; filter Skipping a space configuration; Edit PRICE
2. Master Data → Contracts: edit MAEU-…; add a rate RS $300, container All, Applies to Reefers only; save; reopen
3. Shipment C → Contracts & Schedules → Where to book; pick option 2; then pick a reason; Book; leave the sailing search
4. Another shipment, Central on MAEU-… and its configuration, 2 × 40HC (it takes the 4 TEU, pending)
5. Shipment A → Where to book
6. Pick option 1; Book on MAEU-…; then Book anyway; leave the sailing search
7. Shipment A → History; then Carrier Booking → Send Booking Request
8. Shipment B → Where to book; pick option 1
9. Don't use the steering: search contracts…; pick Transit time; Search contracts; Use this routing on HLCU-…; Confirm selection (since 2026-12-21 the contract lookup, TC-150)
10. New Shipment: Orient, NLRTM → USNYC, 2 × 40HC typed in the containers, Central; open the contract step

**Expected Result:**
- 1: ten codes (CUSTOMER_CARRIER … OTHER); OTHER needs a note; skipping lists the four old skip reasons and OTHER; PRICE, in use,
  can only be retired (no Remove)
- 2: the row reads back Reefers only
- 3: #1 MAEU the steering pick (4 of 4 TEU free, $1,250); picking #2: "Option 1 (MAEU …) has the space for this shipment and
  comes first in the steering", Book off until a reason is picked; booked, the verdict is "#2 of 2 · out of order" with the
  reason, History "Booked out of order"
- 5: #1 MAEU "full", 0 of 4 TEU free, overbooking off, $2,500 (best rate); #2 HLCU the steering pick, $3,700, order only
- 6: "MAEU-… has 0 TEU free, and overbooking is off …"; Book opens "MAEU may reject this booking" (+4 TEU over); Book anyway
  books it; the steering block shows #1 booked here and "Booked over the space: MAEU may reject the booking"; the verdict stays
  steered (booking #1 while full isn't against the steering); the header reads Space Exceeded
- 7: History "Space overage · Warned that MAEU may reject the booking; booked anyway · ALC-… · 4 TEU, 0 free, overbooking off";
  Send Booking Request shows the same warning first, with Send anyway
- 8: #1 "can't be booked: The contract does not support the following container types: 20DC."; Book stays off
- 9: the search says "Without the steering · reason: Transit time"; MAEU-… is disabled with the same message; HLCU-… $1,850;
  taken, the shipment has no space configuration, the block says "booked unsteered · not counted" and "Booked without the
  steering, from the contract search: Transit time"; History "Booked without steering"
- 10: the same pop-up, priced for the typed 2 × 40HC; the shipment is created with the pick's contract

**Status:** PASS for 1–9 (2026-12-13, automated: tests/where-to-book-phase2.test.js 32/32, contract-price 16/16, reason-codes
15/15, contract-applies-to 10/10 on the CI replica; Vitest WhereToBookDialog (9), MdmReasonCodesPage (5), steeringBooking (14),
SchedulesParts (33); cypress/e2e/where-to-book.cy.js 4/4 and where-to-book-dialog.cy.js 2/2 in Edge; an Edge pass on the replica,
light and dark: room, against with Other + a note, into the overbooking, past it with the warning, the warning again at Send,
2 × 20DC, 1 × 45HC unsteered via the search, Reason Codes). Step 10 (the New Shipment form) is covered by code and Vitest only,
not yet in a browser.

---

### TC-144: A space configuration, contract first (2026-12-12, TKT-PH7H6Y phase 1, ARCHITECTURE.md §8.71)
**Feature:** src/components/spaceConfig/*, routes/allocations.js resolveConfig + GET /api/allocations/contracts, lib/space-plan.js
**Precondition:** an admin; customers Orient Commodities and Gulf Star Trading; contract MSCU-2026-MEA-… named for Orient (by its
customer ID), valid for a year, two lines CNSHA → AEJEA (EMR, direct) and CNSHA → SGSIN → AEJEA (LSX, AMB), with one configuration
on it already (EMR, 140 TEU); an open contract MAEU-OPEN-… with no routing lines
**Steps:**
1. Space Configurations → ＋ Add Configuration; type part of the MSC contract's reference into Contract; then press Enter
2. Service code: pick EMR
3. Customer: pick Gulf Star Trading
4. Valid from a Monday, to the Sunday five weeks later; Confirmed TEU 40; Allocation by ISO week; Overbooking on, 10 %
5. Plan the first week at 20; then Spread evenly again
6. ＋ Add a routing: POL type "shanghai" and press Tab, then pick CNSHA from the list; POD AEJEA; then POD type "sohar" and
   press Tab; the POD magnifier, search "rotter", Use NLRTM, then back to OMSOH; Create
7. Edit it
8. ＋ Add Configuration; the magnifier: POL CNSHA, POD AEJEA; Use the line via Singapore
9. Contract: the open contract; POL NLRTM, POD USNYC; Confirmed TEU 60; Create
10. Edit a configuration with a minimum of 40 TEU; look at Alerts, minimum and holds folded; unfold it, Own rule 2 days, Flag
    only, minimum 60 then 45, a note; save

**Expected Result:**
- 1: typing lists the contract without taking it; Enter takes it: carrier MSCU (from the contract), the reference, POL CNSHA and
  POD AEJEA (fixed), Service code All (EMR, LSX, AMB), the customer Orient (from the contract), both lines ticked, Valid from
  the day after the last configuration ends, Confirmed TEU 140 (the last one's)
- 2: only the direct line stays ticked
- 3: tagged "not the named account" with "Use the contract's"
- 4: five weeks of 8 TEU; the overbooking note reads "may add up to 44 TEU: 40 confirmed + 4 overbooking"
- 5: "8 TEU too many", Create disabled; spread again: 8 a week, Create enabled
- 6: "shanghai" lists four ports and Tab takes none of them ("4 ports match: pick one"); picked, the field reads CNSHA ✓ Shanghai.
  CNSHA → AEJEA is refused ("already a routing line on this contract"); "sohar" becomes OMSOH on Tab; in the lookup, "rotter" finds
  NLRTM and Use puts it in POD. CNSHA → OMSOH is added, "this configuration only".
  Created: the list row says "+1 added here", "Not the contract's named account", "40 TEU + 10 % · by ISO week"
- 7: the form reopens as saved (contract, EMR, Gulf Star, the added routing, the five weeks, the overbooking)
- 8: two rows for the contract (one per line); Use ticks only the line via Singapore
- 9: POL and POD "enter it" until typed; saved with POL NLRTM, POD USNYC and no lines
- 10: folded it reads "Alert at 80 % · Minimum 40 TEU · Holds CargoDesk's: 5 days, 7 before ETD · Notes none"; 60 stops Create
  ("above the 50 confirmed TEU"); saved with the own rule (2 days, 7 before ETD, flag), minimum 45 and the note

**Status:** PASS (2026-12-12, automated: tests/space-config-contract-first.test.js 82/82 and the updated space-config-lines,
weekly-space, where-to-book, steering-verdict on the CI replica; Vitest spacePlan.parity (26), spaceConfigRules (17),
SpaceConfigurationsPage (35); cypress/e2e/space-config-form.cy.js 2/2 in Edge; a browser pass in Edge, light and dark)

---

### TC-143: The pre-release audit of 0.91.22 (2026-12-11, TKT-T391WX)
**Feature:** server.js IMPORTED_SENDING_PATHS, lib/booking-notices.js, lib/gl-export.js, lib/charge-codes.js
**Precondition:** an admin; a Central shipment with two containers and a buy Customs line; its QA export imported with that line renamed DOC and posted on 15 Jan 2020; an export office with a mail account
**Steps:**
1. On the imported shipment: POST …/put-back
2. The carrier confirms a booking while the PDF Render Service is down (the office's e-mails on, one address on the shipment)
3. Financials → GL Export: two runs started at the same time, 15 Jan 2020 and 4 Jan 1999
4. Master Data → Finance → Charge Codes: a new code with a GL mapping on its name; rename it; then change only its group
5. PUT /api/offices/:id/booking-notices with { enabled: true, events: [confirmed, rejected] }, then with { events: [confirmed] } only
6. Carrier Booking → Details → Told when the carrier answers: add an address with the name Ann "The Planner" <ops> and a line break

**Expected Result:**
- 1: 409 IMPORTED_SHIPMENT ("an imported shipment sends nothing"); GET …/put-back still answers
- 2: the e-mail goes without the BC01 and says "The Booking Confirmation couldn't be generated: …"; the notice is sent, History BOOKING_NOTICE_SENT
- 3: the 2020 run holds the DOC line back and names DOC; the 1999 run holds nothing back
- 4: the rename is refused: "The name … is used by 1 GL mapping: it can't be renamed"; the group change saves
- 5: still switched on, with the one answer
- 6: saved as "Ann The Planner ops …": no quotes, angle brackets or line breaks

**Status:** PASS (2026-12-11, automated: tests/release-audit-0922.test.js 20/20 on the CI replica)

---

### TC-142: The Charge Codes list (2026-12-09, K1, ARCHITECTURE.md §8.70)
**Feature:** lib/charge-codes.js, routes/charge-code-list.js, the correction route (PUT …/cost-lines/:id/charge-code), lib/validation/cost-lines.js, Master Data → Finance → Charge Codes (MdmChargeCodeListPage.jsx), ChargeCodePicker.jsx, Cost Entry in Trade Horizon Next, Invoice Entry's flagged lines; mockup XV6vQpWD (K1), answers 1, 2 B, 3 A, 4 A, 14 B
**Precondition:** an admin and an operator; a Central shipment imported from a QA export whose lines are named before the list: a sell OFR on a confirmed FR01, a buy THC (export side), a sell Storage, a buy DOC posted; a carrier invoice with lines OF, MISC
**Steps:**
1. Master Data → Finance → Charge Codes: read the list; Edit OF; ＋ Add charge code FUM "Fumigation", buy lines only, also known as OF
2. The same, also known as FUMI; save. Then Names to correct: open the OFR row
3. From the row, open the shipment's Cost Entry
4. On the THC line: Post; then Correct (Origin THC picked); then Post
5. On the DOC line (posted): Correct with Documentation Fee
6. ＋ Add cost line: type OFR in Charge and leave the field; then Use Ocean Freight; amount 100; Add
7. Invoice Entry: generate an invoice; Correct OFR with Ocean Freight; Storage: pick Other, Correct
8. Freight Audit: open the carrier invoice
9. Financials → GL Export for the posted DOC's date, before and after step 5
10. Sign in as the operator: Charge Codes

**Expected Result:**
- 1: 22 codes, Edit in its own last column; FUM is refused in the dialog: "OF already belongs to Ocean Freight"
- 2: FUM added; Names to correct lists OFR, THC, Storage, DOC with lines, shipments, on an invoice, posted; the OFR row opens in place on the shipment with "Invoice Entry · 1"
- 3: Trade Horizon Next (route strip header, » pill); a callout names THC and DOC; each flagged row reads "Not on the list" with the suggestion picked; no Post or Adjust on them ("after the name")
- 4: Post refused ("THC isn't on the Charge Codes list…"); after Correct the line is Origin THC, the callout counts one, then it posts
- 5: still posted, amount unchanged; History shows "DOC → Documentation Fee"
- 6: "OFR is Ocean Freight's code: pick Ocean Freight." and Add greyed; after Use, the line saves as Ocean Freight
- 7: Generate refused naming OFR and Storage; after both corrections the issued FR01 is unchanged and a new invoice can be generated
- 8: MISC reads "Unknown code: as Other"; OF shows Ocean Freight
- 9: before: DOC held back and named; after: exported
- 10: the list and Names to correct read; no Add or Edit

**Status:** PASS (2026-12-11, automated: tests/charge-codes.test.js 58/58 on the CI replica; Vitest CostLineForm 8/8, MdmChargeCodeListPage 5/5, chargeCodes.parity 4/4; Edge pass on the CI replica, steps 3, 4, 6, 7 and 1–2's list and Names to correct)

---

### TC-141: Copying a shipment (2026-12-08, C3, ARCHITECTURE.md §8.69)
**Feature:** lib/shipment-copy.js, routes/shipment-copy.js, CopyShipmentModal.jsx, the header's Copy icon, the Shipments list's "Copy…"; mockup XV6vQpWD (C3), answers 11 A, 12 A, 13 A, space not copied
**Precondition:** an admin; a Completed Central MAEU shipment NLRTM → USNYC (FOB, parties, offices, a forwarder), two 40HC with weights, seals and a packing list, one DG, a Pickup with its usual stops, an address told when the carrier answers, a charge entered by hand
**Steps:**
1. In the shipment header, the Copy icon
2. Read the seven groups; try to untick Parties
3. Copies 11; then 2; Create 2 copies
4. Open the first copy's Cargo, Export Services → Pickup, Parties, Carrier Booking → Details, Cost Entry, History
5. In the Shipments list, the original's row menu → Copy…; untick Containers and Services; Create 1 copy
6. A shipment whose contract has ended: open Copy
7. A shipment whose export office was switched off: Create 1 copy

**Expected Result:**
- 1: the dialog opens over the page (not clipped under the header), on a Completed shipment too
- 2: Parties, Route and carrier, Contract, Terms and Offices are ticked with ALWAYS and can't be unticked; Containers reads "2 × 40HC, … (no container numbers, seals or weights)"
- 3: 11 is refused under the field (Create greyed); two new shipments, the first opens on Contracts & Schedules
- 4: Active, no ETD, ETA, vessel or booking; the sea leg without vessel, voyage or dates; containers without numbers, seals or weights, the cargo and packing list kept, the DG class and UN number kept; the Pickup Requested with its vendor and stops; the forwarder; the address told; contract lines but not the charge entered by hand; History "created as a copy of SHP-…"; the original's History "copied to …"
- 5: a copy without containers or services
- 6: the Contract line says it ended, in the warning colour; the copy is made on it
- 7: refused: "Fix SHP-… first: a copy takes it as it is. …"

**Status:** PASS (2026-12-08, automated: tests/shipment-copy.test.js 61/61, CopyShipmentModal.test.jsx 5/5; Edge pass on the CI replica)

---

### TC-140: E-mails when the carrier answers a booking (2026-12-08, C2, ARCHITECTURE.md §8.68)
**Feature:** lib/booking-notices.js (called last in applyCarrierState), lib/documents/booking-confirmation.js, routes/booking-notices.js, Organization → Offices → Email Settings → "When the carrier answers a booking" (OfficeBookingNotices.jsx), Carrier Booking → Details → "Told when the carrier answers" (BookingNoticesFold.jsx); mockup XV6vQpWD (C2), answers 8 A, 9 B, 10 A
**Precondition:** an admin; an export office with a mail account (a test SMTP server); a Central CMDU shipment NLRTM → USNYC (FOB, parties, offices, two 40HC with cargo) on a sailing, that office as its export office; the built-in DCSA carrier
**Steps:**
1. Open the office's Email Settings before saving a mail account; then save one
2. Switch on "E-mail the shipment's addresses…", every answer on
3. On the shipment's Carrier Booking → Details, Told when the carrier answers: ＋ Add "bookings at shipper"; then two real addresses; the second again in capitals; take a third off with ×
4. Send Booking Request; in Test Tools, confirm
5. A second shipment: the carrier rejects with a reason
6. The office with only Rejected on: a third shipment confirmed
7. Update asked, then a partial confirmation, on two more shipments (those two answers on)
8. Cancel the first shipment's booking; the carrier confirms the cancellation (that answer on)
8b. The six usual answers on: a confirmed shipment, the carrier rolls it; then tick Changed after confirming and the carrier rolls it again
9. The office switched off: a shipment confirmed; then on, with a shipment that has no address
10. The mail server down: a shipment confirmed

**Expected Result:**
- 1: "Mail account first", the switches greyed, "Save the mail account above first"; after saving, they can be used
- 2: saves at once ("On"); picking no answer while on is refused
- 3: "isn't an e-mail address" (nothing sent to the server); both listed with who added them; the same address again: "already on this shipment's list"; × takes it off
- 4: one e-mail to both, Cc whoever sent the request, from the office's account, subject "Booking confirmed: SHP-… · CMA CGM · Rotterdam → New York", the BC01 attached; the BC01 is a draft on Documents; History BOOKING_NOTICE_SENT; the fold lists it as Sent
- 5: "Booking rejected: …", the carrier's reason quoted, nothing attached
- 6: nothing sent
- 7: "The carrier asks for an update: …" with its words; "Booking partly confirmed: …" with the BC01
- 8: "Booking cancellation confirmed: …", nothing attached
- 8b: the first roll sends nothing (Changed after confirming is off: the switch says it stays off unless switched on); the second: "Booking changed by the carrier: …" with each change as it was and as it is now, nothing attached
- 9: nothing sent either time; the fold says the office is off / "Nobody on this shipment yet"
- 10: the booking is Confirmed all the same; the fold shows "Not sent" with the reason; History BOOKING_NOTICE_FAILED

**Status:** PASS (2026-12-08, automated: tests/booking-notices.test.js 56/56 with a fake SMTP server, BookingNoticesFold.test.jsx 7/7, bookingConfirmation.parity.test.js 3/3; Edge pass on the CI replica)

---

### TC-139: Putting a split part back (2026-12-08, C1 question 6 A, TKT-7ZSQ0F, ARCHITECTURE.md §8.67)
**Feature:** lib/shipment-split.js putBack / onCarrierState, shipment_put_backs, GET/POST /api/shipments/:id/put-back, PutBackModal.jsx, the parts strip's "Put back into SHP-…"; mockup c5ba86a6 screen 4
**Precondition:** an admin; orders split on the built-in DCSA carrier (CMDU), three containers each, one moved to a part
**Steps:**
1. Nothing sent to the carrier: on the part, Put back into SHP-…, Put back
2. The first shipment confirmed with all three, the split never sent: put back
3. The first shipment amended to two and confirmed: put back (Ask CMDU); in Test Tools, confirm the amendment
4. As 3, but decline the amendment
5. The part's own booking confirmed too: put back; confirm the amendment; then confirm the part's cancellation
6. A part whose container was picked up empty: open Put back
7. While 3 waits: split the first shipment; Send update on the part

**Expected Result:**
- 1: the dialog says "Now … the container stays on SHP-…; SHP-… becomes Cancelled"; done at once, the app opens the first shipment, the part struck through in the strip
- 2: done at once, no amendment sent (the carrier already holds all three)
- 3: an amendment 2 → 3 goes out; the strip says it waits; once confirmed the part is Cancelled and the container stays
- 4: the container goes back to the part, which stays Active; both bookings stand; History "declined"
- 5: after the amendment the part's booking is asked to cancel; after the carrier confirms, the part is Cancelled
- 6: "Its containers can't go back now: … Empty Pickup …", Put back greyed
- 7: both refused (409 PUT_BACK_OPEN)

**Status:** PASS (2026-12-08, automated: tests/shipment-put-back.test.js 27/27, PutBackModal.test.jsx 4/4; Edge pass on the CI replica)

---

### TC-138: Splitting a shipment into parts (2026-12-08, C1, TKT-7ZSQ0F, ARCHITECTURE.md §8.67)
**Feature:** lib/shipment-split.js, routes/shipment-split.js, SplitShipmentModal.jsx, Cargo's Split shipment…, Carrier Booking → Review's "Book the other N separately", ShipmentHeaderBar PartsStrip, the Shipments list's "1 of 2"; mockup c5ba86a6
**Precondition:** an admin; a Central MAEU shipment NLRTM → USNYC (FOB, parties, offices) of four or five 40HC containers on a contract with a rate per container, a saved sailing, a Pickup service with a trucker; one container picked up empty
**Steps:**
1. On Cargo, Split shipment…
2. Tick two containers, pick The same sailing, read What happens, Split into 2 shipments
3. Click part 2 in the header's strip; open the Shipments list
4. On the new part, split one container again with Pick it later
5. On the original, split one container with The next sailing
6. On a part's Carrier Booking, after the carrier confirmed fewer containers than asked: Book the other N separately
7. Try to split every container; try to split a Cancelled part

**Expected Result:**
- 1: every container; the one picked up empty says "Empty Pickup on … : it stays." and can't be ticked; Split is greyed with "Pick the containers that move to the new part."
- 2: "2 of N containers move."; What happens names part 2, what stays, what to tell the carrier, the costs; after the split the header shows "SHP-… · 1  SHP-… · 2"
- 3: the part has the parties, Incoterm, commodity, offices, contract, the Pickup service (Requested, its trucker), the same sailing, its own contract lines per container; no booking reference or B/L number; the list shows "1 of 2" and "2 of 2"; the History of each says what moved where
- 4: part 3 of the same order (linked to the first shipment), its sea legs without vessel or dates, no sailing saved
- 5: the carrier's next sailing after the original's, saved as the part's sailing
- 6: the split opens with the last N containers that can move and the next sailing ticked
- 7: "Leave at least one container on …"; a Cancelled part is refused (409)

**Status:** PASS (2026-12-08, automated: tests/shipment-split.test.js 37/37, SplitShipmentModal.test.jsx 4/4, bookingBanner.test.js; Edge pass on the CI replica)

---

### TC-137: The contract came off: the banner on Contracts & Schedules (2026-12-06, TKT-VP6HMB, validation phase 2b)
**Feature:** lib/contract-removed.js, shipments.contract_removed, PUT /api/shipments/:id (contractRemovedWhy), the escalation rebook, ContractRemovedBanner (SchedulesParts.jsx), ContractAssignModal `start`; mockup 664CkMaM… screen 2
**Precondition:** an admin; a Central MAEU shipment NLRTM → USNYC on MAEU-SC-2026-0418, its sea leg ending at USBAL
**Steps:**
1. On Contracts & Schedules, Edit route, Save route; in "Save the route?", Save and remove the contract
2. Open the shipment as another user, on Contracts & Schedules
3. Click Pick a contract that fits; close it. Click Make it SPOT; Cancel
4. Pick a contract that fits the new route (or save a SPOT reference)
5. Move the cargo-ready date past the ETD on a Central shipment (Edit Shipment)
6. A rejected booking escalated, instructed and booked with another carrier on a contract number only

**Expected Result:**
- 1–2: Pending, no contract; a banner "The route changed, so MAEU-SC-2026-0418 came off", "It doesn't cover NLRTM → USBAL as the route now stands.", "Its space came off with it." when it had space, "Saved by … on …, hh:mm · on the shipment's History"; no way to close it
- 3: the contract search opens directly ("Select Contract — NLRTM → USBAL"), without the contract type step; Make it SPOT opens the form with SPOT picked; both buttons wait while the route has unsaved changes
- 4: the banner is gone; any other edit while Pending keeps it
- 5: Pending, Requires Review, the banner says the cargo date moved past the ETD
- 6: Pending on the number, the banner says the booking moved to the other carrier

**Status:** PASS (2026-12-06, automated: tests/contract-removed.test.js 21/21, tests/booking-escalation-book.test.js 23/23, SchedulesParts.test.jsx; Edge pass on the CI replica, dark and light)

---

### TC-136: Converting a quote asks only for what it lacks (2026-12-06, TKT-VP6HMB, validation phase 2b)
**Feature:** GET /api/quotes/:id/conversion, POST /api/quotes/:id/convert (conversionDraft), ConvertQuoteModal.jsx, QuotesPage; mockup 664CkMaM… screen 1
**Precondition:** an admin; offices at NLRTM (SE) and USNYC (SI); an Accepted quote NLRTM → USNYC on MAEU for a customer, with no consignee, Incoterm or commodity
**Steps:**
1. Open the quote; Convert to Shipment
2. Pick FOB, then CIF as the Incoterm
3. Fill the consignee and the commodity; Convert to shipment; Open SHP-…
4. Open the quote again
5. On a quote whose POL has no export office: Convert to Shipment
6. POST …/convert with no body on a quote that lacks something; then with incoterm "FOX"

**Expected Result:**
- 1: "From the quote" ticks Shipper, Route, Contract; "A shipment also needs" Consignee, Incoterm, Commodity; the offices AUTO with the rule's reason; "Still needed: consignee, incoterm, commodity"; Convert to shipment greyed; Escape closes it
- 2: FOB: "follows the Incoterm (FOB: the consignee, once it's filled in)"; CIF: the customer, "follows the Incoterm (CIF: the shipper)"
- 3: "Shipment created" naming the new shipment; it has the consignee, CIF, the commodity, the customer as principal, both offices; its History's creation entry lists what was filled in
- 4: the quote is Converted and still has no Incoterm, consignee or commodity
- 5: the export office is a picker with "No export office at …"; an import office picked as the export office is refused
- 6: 400 VALIDATION naming each missing field, nothing created; "FOX isn't an Incoterm"

**Status:** PASS (2026-12-06, automated: tests/quoting-rfq.test.js 66/66, tests/office-resolution.test.js 38/38, ConvertQuoteModal.test.jsx 5/5; Edge pass on the CI replica, dark and light)

---

### TC-134: Parties & Offices and Conditions in Trade Horizon Next (2026-12-04, ARCHITECTURE.md §8.65)
**Feature:** ShipmentConditionsPage, ShipmentPartiesPage / PartiesOfficesPanel / AdditionalPartiesPanel, NextFacts.jsx; mockup 2DgaCBJh
**Precondition:** an admin; a complete FCL export Rotterdam → New York (Central MAEU contract, FOB, a VGM service, a customs broker), and its QA copy with no shipper and no Incoterm
**Steps:**
1. Open Conditions; click each pill of the nav; click Edit conditions, then Cancel
2. Open Parties & Offices; read the four parties; click Edit parties, then Cancel
3. In Offices: read Export and Import; open Inactive offices; click Reassign on the EMO, then Cancel
4. Open the broken copy's Parties & Offices, then its Conditions
5. Switch the theme to light and repeat 1 and 2

**Expected Result:**
- 1: three frames (Terms glowing, Transport document, Cargo and places); the contract tag CENTRAL with its reference and ID, FOB with "Free On Board" and "Under FOB the consignee pays the main carriage."; every empty fact "—"; the dialog is the old one
- 2: each party with its city and country, the notify party "Same as the consignee", "Incoterm FOB" beside the label
- 3: the controlling and billing offices on a line; EMO and IMO cards with Manager and Carrier's office, the VGM row with its status; the inactive list with Reactivate; nothing reassigned
- 4: the shipper tile and the Incoterm fact outlined in red with the reason; the summary links to the other page
- 5: the same in light, readable, nothing wider than the window

**Status:** PASS (2026-12-04, src/pages/shipments/PartiesConditionsNext.test.jsx 7/7; Edge pass on the CI replica, dark and light)

---

### TC-133: Re-check on open: what no longer passes, at the field (2026-12-04, validation phase 4)
**Feature:** GET /api/shipments/:id/check (lib/validation/check.js), useShipmentCheck, ShipmentCheckSummary / CheckMark / FieldProblem; ARCHITECTURE.md §8.64
**Precondition:** an admin; a shipment saved before today's rules: no shipper, no Incoterm, a route whose legs don't meet, a saved sailing arriving before it leaves (made through the QA import, which is exempt)
**Steps:**
1. Open its Parties & Offices; click the problem line
2. Click "Conditions (1 check)"; open Edit; pick FOB; Save
3. Open Edit again, type a Place of Receipt, Save; Cancel the dialog; click the shipper line
4. Open Contracts & Schedules
5. Open Parties & Offices of a complete shipment

**Expected Result:**
- 1: "This shipment no longer passes 1 check", the shipper card outlined with "The shipper is missing", "Also on other pages: Conditions (1 check) · Contracts & Schedules (2 checks)"; the click focuses the shipper card
- 2: Conditions opens with the Incoterm row marked and focused; the dialog says "The Incoterm is missing" until FOB is picked; after the save "✓ Saved. Nothing left to fix on this page; 3 on other pages."
- 3: refused ("has a problem to fix first (a save that fixes one goes through)"); the box says "This change can't be saved yet" and lists the shipper, the route and the sailing, each "FIX IT THERE ›"; the click opens Parties & Offices with the shipper card focused
- 4: "no longer passes 2 checks"; the route card and the sailing card (naming MAERSK KENSINGTON) marked, the contract card not
- 5: no box, nothing marked

**Status:** PASS (2026-12-04, automated: cypress/e2e/recheck-on-open.cy.js 5/5, tests/validation-check.test.js 13/13, src/components/shared/ShipmentCheck.test.jsx 8/8)

---

### TC-132: Leaving a page saves first, every way out (2026-12-04, TKT-A5T5YD, validation phase 3)
**Feature:** the editor registry (src/navigationGuard.js, src/hooks/useUnsavedChanges.js), App.jsx navigate()/onHash/Sign Out/beforeunload; ARCHITECTURE.md §8.64
**Precondition:** an admin; a shipment with one container and an export VGM service
**Steps:**
1. On Cargo, Add Container, type "AB" as the number, then press »; then the browser's Back; then Sign Out
2. On the VGM page, type in Details, then open another page from the command palette
3. On the VGM page, type in Details, then Sign Out
4. On the VGM page, type in Details, then reload the tab; Save Details, then reload again
5. On Cargo, Add Container and touch nothing, then press »
6. On the Loading service page, type in a row's notes and press the browser's Back without leaving the field
7. On Overview, Request Service (Export), pick Customs Clearance, type notes, then press Back
8. Open New Shipment and change the address (as the command palette does); open it again, type a Booking Reference, change the address again; then Cancel
9. On the VGM page, type in Details, then stay idle past the timeout
10. On Cargo, Add Container, type "ZQX12345" as the number, then stay idle past the timeout and move the mouse before the 15-second check comes round

**Expected Result:**
- 1: each time the page stays (the address goes back to Cargo after Back), the form shows its field errors, and "Container form: incomplete or invalid fields: …" says why; the user stays signed in
- 2: "Notes saved", then the other page opens; the notes are saved
- 3: the notes are saved, then the sign-in page
- 4: the browser asks "Leave site?" the first time, not the second
- 5: the next page opens (nothing typed, nothing to lose)
- 6: the previous page opens and the notes are saved (the field was blurred and its save waited for)
- 7: "Export service requested", then the previous page; the request is there with the notes
- 8: the first time the other page opens (untouched); the second time the page stays, "New shipment: missing required fields: …" says why, and the address goes back to shipments/new; Cancel asks "Discard your changes to this shipment?" and opens the Shipments list
- 9: the notes are saved, then the sign-in page says "Logged out due to inactivity" (nothing discarded)
- 10: the mouse move signs out at once (it doesn't count as fresh activity: fixed 2026-12-21); the sign-in page says "Logged out due to inactivity. Not saved, so discarded: Container form."; the number is in neither the browser's local nor session storage, and no container was added

**Status:** PASS (2026-12-04, automated: cypress/e2e/leave-page-registry.cy.js 10/10, cypress/e2e/shipment-advance-bar.cy.js 3/3, src/navigationGuard.test.jsx 11/11; step 10 with the mouse move: 2026-12-21, leave-page-registry.cy.js 10/10 in Edge on the built app and the dev server, src/hooks/useIdleLogout.test.jsx 14/14)

---

### TC-131: The route, sailings, containers, services and documents on every path (2026-12-04, TKT-VP6HMB, phases 2c–2e)
**Feature:** lib/route-rules.js (`routeVerdict`, handover and carrier problems) on POST/PUT/DELETE …/legs; lib/validation/schedule.js on the schedule routes; the container import's duplicate check; lib/service-types.js `typeProblem`; lib/validation/documents.js on POST …/documents/generate; ARCHITECTURE.md §8.64
**Precondition:** an admin; a shipment with a pick-up NLAMS → NLRTM, a sea leg NLRTM → USNYC and a delivery USNYC → USCHI; one container MSCU1234565 on it
**Steps:**
1. Change the delivery's From to USEWR through the API (PUT the leg)
2. Remove the sea leg (DELETE)
3. Add a sea leg with a vessel and voyage but no carrier
4. Save a sailing (POST …/schedules) whose ETA is before its ETD; then a Schedule Generator template the same way
5. Import containers (preview, then commit) with MSCU1234565 in the file
6. Add a service of type "Lashing"; change an existing service's type to it
7. Generate a CI01 on a shipment with no containers, then an FR01 with no SELL lines, then a House B/L on an office with a BL01 template
8. On a route that already ends at the wrong place (e.g. a QA import), change only a date; then make the legs meet

**Expected Result:**
- 1, 2: refused (400, ROUTE_RULES): the leg before it ends at one place and the next starts at another; nothing changes
- 3: refused: the sea leg has a vessel or voyage but no carrier
- 4: both refused (400, VALIDATION): the ETA is before the ETD
- 5: the preview flags MSCU1234565 as already on the shipment; the commit refuses it
- 6: both refused (400, VALIDATION): not a service type
- 7: CI01 "Cannot generate CI01: missing At least one container"; FR01 "missing At least one valid SELL charge line"; the templated House B/L generates
- 8: the date change is refused ("The route has problems to fix first"); making the legs meet saves

**Status:** PASS (2026-12-04, automated: tests/validation-routes.test.js, src/utils/legChain.parity.test.js, src/utils/docRequirements.parity.test.js, src/shipmentServicePages.parity.test.js)

---

### TC-130: A shipment's rules on every path, and fixing an older shipment one page at a time (2026-12-04, TKT-VP6HMB)
**Feature:** the shipment's rules (lib/validation/shipment.js), POST and PUT /api/shipments, Contracts & Schedules' "Save and remove the contract"; ARCHITECTURE.md §8.64
**Precondition:** an admin; an older shipment with no consignee and no commodity (e.g. a QA import of one); a Central shipment whose route you can change so its contract no longer fits
**Steps:**
1. Create a shipment through the API with no shipper, no Incoterm or no commodity; then a Central one with no contract; then one with the ETA before the ETD; then one with the cargo ready after the ETD
2. On a complete shipment, clear the carrier (or the consignee) and save
3. On the older shipment, change only the vessel and save
4. On Parties & Offices, add the consignee and save; then change the vessel again
5. On Conditions, set the commodity and save; then change the vessel
6. Cancel an incomplete shipment
7. On the Central shipment, change the route so the contract no longer fits, Save route, then Save and remove the contract

**Expected Result:**
- 1: each refused (400, code VALIDATION) naming what is missing or wrong and the page that holds it
- 2: refused: "This change can't be saved: The carrier is missing"; nothing changes
- 3: refused: the shipment "has 2 problems to fix first", listing the consignee and the commodity
- 4: the consignee saves (a fix goes through); the vessel change is still refused, naming only the commodity
- 5: the commodity saves; now the vessel change saves
- 6: cancelled, whatever is missing
- 7: the route saves, the contract and its space come off, the contract type is Pending and the card reads "No contract yet"

**Status:** PASS (2026-12-04, automated: tests/validation-shipment.test.js 32/32, tests/release-audit-0913.test.js, cypress/e2e/schedules-route-dialogs.cy.js)

---

### TC-129: Opening the app while the server can't be reached keeps you signed in (2026-12-03, the sanity test, TKT-N1JSCF + TKT-BW4XON)
**Feature:** the session check on opening (src/utils/sessionRestore.js, App.jsx), the `auth()` middleware (server.js), the page icon (index.html); ARCHITECTURE.md §8.9
**Precondition:** signed in; the app open on Shipments
**Steps:**
1. Stop the server (System Health → Shut down, or `POST /internal/dev/shutdown`) and reload the page
2. Wait about 20 seconds
3. Start the server again
4. Put a token the server refuses in place of the stored one (or let the 8-hour token expire) and reload
5. Look at the browser tab, and at the network log for a request for `/favicon.ico`

**Expected Result:**
- 1: "Reaching the server…" under the loading spinner; never the sign-in page
- 2: "Cannot reach the API server" with the reason (e.g. HTTP 502); the address is still #shipments and the token is still stored
- 3: within about 15 seconds the app opens Shipments by itself, signed in
- 4: the sign-in page; the token is gone
- 5: the tab shows the anchor icon; no `/favicon.ico` request

**Status:** PASS (2026-12-03, automated: src/utils/sessionRestore.test.js, src/App.test.jsx; in Edge on the CI replica, session-check: 12/12)

---

### TC-128: The 0.91.19 audit: a secret stays with its address, a failed send holds no space (2026-12-03, epic TKT-7BDUTC)
**Feature:** Carrier Integrations (routes/carrier-integrations.js, MdmCarrierIntegrationsPage.jsx), space holds (lib/space-holds.js), withdrawing an amendment (routes/edi.js), the archive (lib/archive.js); ARCHITECTURE.md §8.62, §8.63
**Precondition:** an admin; MAEU played by the demo carrier; a carrier connection with a saved API key and an OAuth2 client secret; a space configuration with its own rule (hold days 0)
**Steps:**
1. Master Data → Carrier Integrations: edit the connection, change the token URL, leave the client secret blank, Save; type the secret, Save; then change the base URL with the API key blank, Save
2. Add a trailing slash to the base URL and Save
3. A shipment on the space configuration: Test Tools → the demo carrier's next answer "its system down"; Send Booking Request
4. Run the space hold sweep; look at the configuration's pending figure
5. Send the booking request again while the demo carrier is down; then with it working
6. A confirmed MAEU booking with an amendment waiting at the carrier: point MAEU's connection at an address that doesn't answer and Withdraw the amendment; look the reference up in Carrier Integrations → Connection errors
7. Withdraw the amendment on an imported (QA) copy of a shipment

**Expected Result:**
- 1: the form says "The address changed: enter it again" under the client secret; the save is refused naming the client secret; with it typed, saved; the base URL change is refused naming the API key
- 2: saved (the same address)
- 3: the send fails; the booking stays Pending with the send failed
- 4: the hold ended (released): the shipment no longer counts as pending
- 5: the failed send leaves it released; the working one takes the space again
- 6: refused with the cause (not reached) and a CE- reference; the lookup shows "the amendment's withdrawal"; System Health counts the failure; with the connection back, the withdrawal goes and the failure is settled
- 7: refused: an imported shipment sends nothing to a carrier

**Status:** PASS (2026-12-03, automated: tests/release-audit-0919.test.js 25/25 on the CI replica; CarrierApiScreens.test.jsx; spaceHolds.parity.test.js)

---

### TC-127: when a carrier call fails, and the archive (2026-12-02, TKT-CDKTEN)
**Feature:** carrier connection errors (ARCHITECTURE.md §8.62): lib/carrier-integrations/call-errors.js, lib/carrier-connections.js, lib/archive.js, routes/carrier-connections.js; routes/edi.js (send, update, cancel, the status check, NOTHING_CHANGED, the timeout's wait), routes/carrier-webhooks.js (a late notification matched by our reference; older notifications ignored); the connection line, System Health → Carriers, the bell, Carrier Integrations → Connection errors, Test Tools' next answers
**Precondition:** not in production (MAEU played by the demo carrier); an admin; a Rotterdam exporter and a New Jersey importer; for the outage, a ZIMU connection pointed at a closed port
**Steps:**
1. Book a ZIMU shipment (two 40' HC of furniture) on the closed port; send it again
2. Look the first reference up in Carrier Integrations → Connection errors, in lower case
3. Open System Health; open the bell; Check now on ZIMU
4. Switch ZIMU to OAuth2 with a wrong client secret; send again
5. Test Tools → DCSA Carrier: next answer "System down"; book a MAEU shipment; send it again
6. Confirm it at the demo carrier; Send update to carrier; weigh a container again; Send update to carrier
7. Another MAEU shipment the carrier asks to update: Send update to carrier without changing anything
8. Next answer "No answer in time"; book a MAEU shipment; Send again at once; wait for the carrier
9. Archive now (admin, outside production: older than 0 days); look the first reference up again

**Expected Result:**
- 1: "The booking request didn't reach ZIMU", CARRIER-UNREACHABLE, ECONNREFUSED, a reference; the booking "Not received"; the second failure counts a try on the same reference and the connection turns failing
- 2: the whole record and the log line starting with the reference
- 3: ZIMU failing in System Health and in the bell (one alert); the check fails the same way
- 4: CARRIER-AUTH, "invalid_client"
- 5: CARRIER-DOWN (503); sent again it goes; the demo carrier healthy, its check "not found" as expected
- 6: unchanged: refused (NOTHING_CHANGED) and Review's button off, saying why; after the change the amendment goes
- 7: it goes (it answers the carrier's ask)
- 8: CARRIER-TIMEOUT, "Waiting to hear from MAEU"; Send again refused (WAITING_FOR_CARRIER); the carrier's late notification gives the booking its reference and settles the failure
- 9: the errors move to the archive; the lookup still finds them, marked archived

**Status:** PASS (2026-12-02, automated: tests/carrier-connection-errors.test.js 28/28 and tests/cmacgm-connector.test.js (the CMA timeout) on the CI replica; Vitest src/pages/CarrierConnectionScreens.test.jsx, bookingBanner, the Details page; Edge pass dark and light)

---

### TC-126: the CMA CGM screens (2026-12-01, TKT-88BNTD H8)
**Feature:** mockup 77800e4c, the user's three answers: Carrier Integrations in Trade Horizon Next (sign-in, "Used for" per connector, Test sign-in), the CMA CGM booking details fold per equipment line (CarrierExtensionFold), "Before you send" beside Send (BeforeYouSend), the DG net weight, the "CMA CGM partner code" identifier type, Test Tools → Demo CMA CGM, the message list's carrier payload
**Precondition:** not in production; an admin; a Fos exporter with a CMA CGM partner code, a CMDU contract; a Pickup service with a trucker
**Steps:**
1. Test Tools → Demo CMA CGM → Connect; Carrier Integrations → CMDU → Edit; Test sign-in
2. A CMDU shipment Fos → Shanghai with two 40' HC: Carrier Booking → Details; set "Empty collected by" Road; type another operator, then the trucker's name back
3. Before you send: switch between CMA CGM's request and the DCSA booking; Send Booking Request
4. View the sent message's payload, as CMA CGM received it
5. Test Tools: next answer "No space"; Fewer containers… on a booking; Turn down… another

**Expected Result:**
- 1: OAuth2 · key set; only Booking can be ticked; no webhook secret; "SIGNED IN"
- 2: one line, 2 × 45G1; the choice writes both containers; the operator defaults to the Pickup service's trucker, a typed one wins, the trucker's name typed back stores nothing
- 3: nothing needed, the Incoterm named as not sent; Send goes; CMA CGM's reference and "Route available (1)"
- 4: the POST with behalfOf and CMA's body
- 5: the next request refused AC5; the booking confirmed with fewer containers; the turned-down one Rejected

**Status:** PASS (2026-12-01, automated: tests/cmacgm-connector.test.js H8 section on the CI replica; Vitest CarrierExtensionFold.test.jsx, CarrierApiScreens.test.jsx; Edge pass dark and light)

---

### TC-125: the booking against DCSA Booking 2.0.4's state diagram (2026-12-01)
**Feature:** routes/edi.js applyCarrierState (every changed state sets the status; a repeated ask), Send update and Cancel guards (COMPLETED, a cancellation asked, AMENDABLE_TD), the poll sweep (COMPLETED skipped); the demo carrier (lib/dcsa-simulator: repeated asks, decline with an amendment, the full UC14, COMPLETED on surrender for delivery); ARCHITECTURE.md §8.61
**Precondition:** MAEU played by the demo carrier; an export office with a legal entity that has an e-mail and phone; the consignee with an LEI
**Steps:**
1. Book a Rotterdam → New York shipment (two 40' HC of furniture). Demo carrier: Ask for an update ("state the cargo volume"), then again ("add the HS code of the second container"); Check status now
2. Another: Confirm; Ask for an amendment twice with different messages; Send update to carrier; demo carrier: Decline
3. Another: Confirm; Send update to carrier (an amendment); Cancel the booking; Send update to carrier; demo carrier: Confirm cancellation
4. Another: Confirm; submit the Shipping Instructions; demo carrier drafts the Master B/L; approve it; Send update to carrier; demo carrier issues it; Send update to carrier; Confirm amendment; demo carrier surrenders it for delivery; Send update to carrier; Cancel the booking

**Expected Result:**
- 1: both asks recorded, each its own message, the latest quoted (still Pending, PENDING_UPDATE); Check status adds nothing
- 2: both amendment asks recorded; the amendment waits (AMENDMENT_RECEIVED); declined: the booking Rejected (DECLINED + AMENDMENT_DECLINED), the amendment marked declined
- 3: cancellation asked; the update refused (409, wait for the carrier's answer); confirmed: Cancelled (CANCELLED, CANCELLATION_CONFIRMED, AMENDMENT_CANCELLED)
- 4: with the B/L approved the amendment is refused (409, "Master B/L is approved"); issued, it goes; after surrender for delivery the booking is COMPLETED (still Confirmed, label completed); Send update and Cancel refused (409, "completed this booking")

**Status:** PASS (2026-12-01, automated: tests/dcsa-booking-states.test.js 15/15 on the CI replica)

---

### TC-124: CMA CGM booked through its own API, beside the DCSA booking (2026-11-27, TKT-88BNTD)
**Feature:** the CarrierBooking API Hub (ARCHITECTURE.md §8.60): lib/carrier-integrations/auth.js (OAuth2 client credentials, API key), extensions.js, cmacgm/ (mapper, schema, client, status, index), lib/cma-simulator, routes/carrier-extensions.js, routes/cma-simulator.js, routes/edi.js hubInputFor / hubStatusFor / the preview, edi_messages.carrier_payload, the DG net weight (lib/dangerous-goods.js), the "CMA CGM partner code" identifier
**Precondition:** not in production (the demo CMA CGM is on where the demo carrier is); an admin; a CMDU contract allowing IMDG class 3
**Steps:**
1. Test Tools: connect CMA CGM to the demo CMA CGM; Carrier Integrations → CMDU → Test sign-in
2. A Marseille exporter with a "CMA CGM partner code" identifier and a DG emergency contact; a shipment FRFOS → CNSHA on CMDU (FCA, prepaid), principal = the shipper: a 40' RH at 2 °C, humidity 85 %, vents open, genset; a 20' GP of UN 1263 PAINT, class 3, PG III, flash point 23 °C, EmS F-E S-E, the nine facts stated, net weight 12,800 kg
3. Preview, then Send Booking Request
4. Save CMA details with a misspelt field; then vents 30 % and a comment on the reefer, IMDG amendment 42 and a variation on the paint. Preview, then Send
5. Check status; Test Tools: confirm; confirm again on another voyage
6. Add a third reefer: Send update; give it the same CMA details: Send update; Check status
7. Cancel the booking; Check status
8. Another shipment: Test Tools next answer No space (AC5); Send. Another: next answer No reference yet (202); Send; Test Tools: confirm it
9. Test Tools: disconnect

**Expected Result:**
- 1: connected (OAuth2 + API key, secrets shown only as set); the sign-in issues a token
- 2: the paint keeps its net weight; Carrier Booking's CMA details show the extension, both containers and behalfOf from the shipper's partner code
- 3: the preview and Send both refuse (400), naming the vents' percentage and the IMDG amendment; nothing is recorded
- 4: the misspelt field is refused by name; the preview has no problems and shows CMA's request with behalfOf; sent (201): Pending under CMA's reference (DEM…); the message keeps the valid DCSA body (with the paint's netWeight) and what CMA received (POST, behalfOf, the reefer at 2 °C with vents 30 %, dehumidity 85, genset; the paint with amendment 42, net weight, variation); CMA's allocation check reaches the screen
- 5: still Pending (404 PRC_BKG); Confirmed with CMA's reference as the booking number, the inbound message keeping CMA's shipment beside its DCSA translation, Requested vs Carrier available; the other voyage is caught as the carrier's change (L1)
- 6: the first update is refused (the line's containers disagree); the second goes as CMA's PUT; the amendment counts as confirmed once CMA's shipment shows three reefers
- 7: CMA's cancellation PUT with the reason and behalfOf; then Cancelled
- 8: AC5_ERR: the booking Rejected with CMA's words, kept as CMA's answer; 202: kept under cma-ecr:<shipment>, then Confirmed under CMA's reference found in the contract's bookings
- 9: the CMDU connection removed

**Status:** PASS (2026-11-27, automated: tests/cmacgm-connector.test.js 74/74 on the CI replica, tests/cmacgm-spec-drift.test.js against CMA's live portal (1.12.0, unchanged), src/utils/dangerousGoods.parity.test.js; the screens wait for mockup https://claude.ai/code/artifact/77800e4c-c55a-49cf-96ad-cba0bcb859b2)

---

### TC-123: F1–F4's screens: shipper-owned and non-operating containers, reefer settings, the booking request options, "Signed by" (2026-11-25, TKT-K7ICYT)
**Feature:** containers.is_shipper_owned / tare_weight_kg / is_non_operating_reefer / reefer_settings (lib/reefer-settings.js = src/utils/reeferSettings.js), routes/edi.js equipmentLineOf / equipmentMissing / dcsaBookingExtras, lib/booking-request-options.js (equipmentSubstitution, arrivalFrom/To, purchaseOrders, eblPlatform + eblPlatformId), the empty pick-up from the Pickup plan, contracts.signed_by_branch_id / _name, the SI's eBL and SOC (dcsa-ebl-v3.js), the VGM's SOC (dcsa-vgm-v1.js); screens: the container form ("Whose container", "Reefer: Operating / Non-operating", ReeferSettingsPanel), TransportDocumentCard, the contract form's "Signed by"; ARCHITECTURE.md §8.59 fifth round
**Precondition:** MAEU played by the demo carrier; at least one legal entity (branch); a Central contract
**Steps:**
1. On the contract, set "Signed by" to a company that isn't one of our legal entities, then to one that is
2. On a shipment on that contract (Rotterdam avocado exporter → New York importer, NLRTM → USNYC): a 20' GP Shipper-owned with no tare; a 40' RH at 5 °C with humidity 85 %, air exchange 25 m³/h, Genset and Pre-cool ticked; a 40' RH Non-operating (as a dry box); try Non-operating on a 40' HC
3. Send Booking Request; give the shipper-owned container its tare (2,230 kg); add a 40' RH with humidity 90 % and no set temperature; send again
4. Remove that reefer. On Carrier Booking → Details: "Another equipment type is fine", "Must arrive between" two days, shipper's and consignee's purchase orders, Electronic B/L platform ESSD; then WAVE with no ID; then WAVE with our ID. Send Booking Request
5. Build the Shipping Instructions for it; and for a sea waybill
6. Another shipment: a sailing saved with the carrier's routing reference, and an arrival window. Send Booking Request
7. Another shipment: a Pickup service with the usual stops, its empty pick-up at a depot (BIC code) at NLRTM planned 07:30. Send Booking Request
8. Declare the VGM of the shipper-owned container

**Expected Result:**
- 1: the outsider is refused (400, "legal entities"); our entity is kept with its name
- 2: all save (the SOC without its tare, the reefer with its settings, the dry box with no temperature); Non-operating on the 40' HC is refused (400, "only a reefer")
- 3: refused while the SOC has no tare ("shipper-owned: add its tare weight"), then while a reefer has settings but no set temperature
- 4: ESSD and a platform with no ID are refused (400); sent (201), valid Booking 2.0.4: the SOC on its own line (22G1, 1 unit, its number, tareWeight 2,230 kg, isShipperOwned); the reefer isNonOperatingReefer false with 5 °C, humidity 85, 25 MQH, genset and pre-cooling and nothing unticked; the dry box isNonOperatingReefer true with no settings and no missing-temperature warning; isEquipmentSubstitutionAllowed true; the arrival window; serviceContractOwner = the signing entity; both parties' purchaseOrderReferences; issueTo names us only, with no platform
- 5: valid eBL 3.0.3 SI: isElectronic, one original, issueTo us on WAVE with our ID; the SOC named by its equipment (22G1, tare); the sea waybill stays paper, with no issueTo
- 6: the routing reference goes, the arrival window doesn't (DCSA forbids it beside one), with a warning; the card says "Not sent now"
- 7: originEmptyContainerPickup: the depot as a BIC facility at NLRTM and 07:30 in Rotterdam's zone
- 8: valid VGM 1.0, isShipperOwned with its tare

**Status:** PASS (2026-11-25, automated: tests/booking-request-equipment.test.js 26/26, cypress/e2e/carrier-booking-fixes.cy.js (the F1–F4 screens), src/utils/reeferSettings.parity.test.js; full backend rerun on the CI replica 2026-11-27: see SYSTEM-TEST-RESULTS.md)

---

### TC-122: F1, F2, F5: what the booking carries from what CargoDesk holds, and the request's format (2026-11-25, TKT-K7ICYT)
**Feature:** routes/edi.js dcsaBookingExtras (otherParties, commodityByLine volume / Schedule B / licence, carriage modes, departure from the place of receipt, routing reference), lib/carrier-integrations/dcsa-bkg-v2.js buildBookingRequest, REQUEST_FORMAT / FORMAT_KEYS / carrier_bookings.drift_baseline, shipment_schedules.routing_reference; ARCHITECTURE.md §8.59 fourth round
**Precondition:** MAEU played by the demo carrier; a Central contract with a named account
**Steps:**
1. A shipment on that contract with a notify party, an Also Notify Party, a carrier's Pick-up by truck from an inland terminal (ESZAZ) and a carrier's Delivery by rail to an inland container yard (USCHI), two 40' HC with volumes, a package with a Schedule B number and License Required; a sailing saved with a routing reference. Send Booking Request
2. GET …/carrier-booking/drift right after
3. A shipment with merchant's haulage, no notify party, a contract typed in: Send Booking Request
4. On a copy of a database with open bookings sent before 2026-11-25: run the drift sweep twice

**Expected Result:**
- 1: valid Booking 2.0.4; documentParties.other N1 (the notify party, its address and contact), N2, NAC (the named account); serviceContractOwner = the booking agent's legal entity when the contract has no "Signed by" (none before the fifth round, TC-123); pre-carriage TRUCK, on-carriage RAIL; expectedDepartureFromPlaceOfReceiptDate = the Pick-up leg's date; the routing reference; the line's cargoGrossVolume (115.6 MTQ), extendedHSCodes with HSCodes, SCHEDULE_B US, exportLicense required with its number; the message records requestFormat 3 (2 before the fifth round)
- 2: nothing changed
- 3: none of those fields is sent
- 4: no booking flagged for CargoDesk's format change; one whose sailing or contract changed since it was sent still shows (on the user's data copy: 0 of 193 by format, 12 real)

**Status:** PASS (2026-11-25, automated: tests/booking-request-fields.test.js on the CI replica; step 4 on a copy of the user's database)

---

### TC-121: Round 3: "Pick up at", a partial confirmation, the changed-since-sent card, withdrawing an amendment on screen (2026-11-25, TKT-K7ICYT)
**Feature:** shipment_legs.pol/pod_customer_* (LegsTable's DoorCustomerLine, the route view), routes/edi.js dcsaBookingExtras (doorPlaceCheck), carrier_bookings.confirmed_teu (partialConfirmation, space), the demo carrier's Confirm in part, Carrier Booking → Details' drift card, Booking & Review's withdraw button; ARCHITECTURE.md §8.59 third round
**Precondition:** MAEU played by the demo carrier; mockup 4623b3c4 version 2 approved (Q7–Q10)
**Steps:**
1. A shipment with a Carrier's Haulage Pick-up leg from a Door at PTLEI, the shipper's address in Vigo (ES): Send Booking Request
2. Contracts & Schedules → ✎ Edit route: under the Pick-up leg, "Pick up at" a cold store in Matosinhos (PT) saved as a customer; Save route; Send Booking Request
3. Change that leg's From type to Terminal and save
4. Two 40' high cubes: Send Booking Request; Test Tools → DCSA Carrier → Confirm in part; open Booking & Review
5. Change a container's weight; open Carrier Booking → Details; click Send update to carrier in the card
6. Booking & Review: Withdraw the amendment, with a reason
7. A request of one container: the demo carrier's actions

**Expected Result:**
- 1: refused (400): the pick-up is at PTLEI but the shipper's address is in ES; the answer points to "Pick up at"
- 2: sent: the place of receipt (Store Door) and every container's positioning are the cold store (its name, Matosinhos address, PTLEI); the shipper party keeps its Vigo address and contact; BR01 titles the door with the cold store's name; the route view says "Pick up at <cold store>"
- 3: "Pick up at" is cleared (only a carrier's door pick-up keeps it)
- 4: the booking is Confirmed; the banner: "MAEU confirmed 1 of the 2 × 45G1 you asked for", space counts 2 TEU (the shipment's confirmed TEU 2, its containers 4)
- 5: "Changed since MAEU got it", Equipment and cargo: 2 × 45G1 · 41,500 kg sent, 44,300 kg now; after sending, "Amendment sent" and the card goes
- 6: "Amendment withdrawn"; the booking stays Confirmed, the carrier's state AMENDMENT_CANCELLED
- 7: Confirm offered, Confirm in part not

**Status:** PASS (2026-11-25, automated: tests/carrier-booking-fixes.test.js on the CI replica, cypress/e2e/carrier-booking-fixes.cy.js in Edge)

---

### TC-120: Round 2: the screens, the carrier's pick-up place, changed since sent, withdrawing an amendment (2026-11-25, TKT-K7ICYT)
**Feature:** DgFactsPanel (Cargo), the Booking & Review banner (src/utils/bookingBanner.js), Test Tools → DCSA Carrier "What the carrier received", DG01, lib/booking-doors.js carrierPlaceLegs / doorPlaceMismatch, routes/edi.js bookingDrift / withdraw-amendment / carrierRefOf; ARCHITECTURE.md §8.59
**Precondition:** MAEU played by the demo carrier; a shipper with a DG emergency contact on its profile
**Steps:**
1. Cargo → a DG container (UN 1263 PAINT, class 3): answer the nine facts, packing group II, flash point 5, EmS F-E S-E; Save
2. Send Booking Request; Test Tools → DCSA Carrier → the booking
3. The demo carrier asks for an update with a reason; open Booking & Review; click the banner's action
4. Send update; the demo carrier confirms, then Roll to the next sailing; open Booking & Review
5. A route with a Carrier's Haulage Pick-up from a Terminal (ESZAZ) and a Delivery to a Container Yard (USCHI): Send Booking Request
6. A carrier's door pick-up at PTLEI for a shipper whose address is in Spain: Send Booking Request
7. After the carrier confirmed: change a reefer's set point, then GET …/carrier-booking/drift; send an amendment and withdraw it

**Expected Result:**
- 1: "9 to state" and "Booking request: refused" until all nine are answered; then "Booking request: ready", "Nothing missing" once the flash point is in; the facts are saved on the container
- 2: "What MAEU received": the 45R1 line at −18 °C with its goods, UN 1263 PAINT with PG II, EmS and "marine pollutant", desk check "nothing missing"
- 3: the banner quotes the carrier's words and says a High task is on the board; its action, Send update to carrier, sends the update from Booking & Review (since 2026-11-25; it used to open Details)
- 4: "MAEU changed booking … after confirming it", rolled to the next vessel, the shipment keeps its sailing until accepted
- 5: the request's place of receipt is ESZAZ with its name and its place of delivery USCHI; receipt and delivery CY
- 6: refused since 2026-11-25 (TC-121): the pick-up is in PT but the address sent is in ES (it was a warning in round 2)
- 7: Equipment and cargo, sent −20 °C, now −22 °C; the withdrawal goes under the booking number, the carrier answers AMENDMENT_CANCELLED and the booking stays confirmed

**Status:** PASS (2026-11-25, automated: cypress/e2e/carrier-booking-fixes.cy.js 4/4 in Edge, tests/carrier-booking-fixes.test.js 72/72, src/components/shared/DgFactsPanel.test.jsx, src/utils/bookingBanner.test.js, dangerousGoods.parity.test.js, dgDeclaration.test.js on the CI replica)

---

### TC-119: The send audit: what the SI, VGM, House B/L and printed documents carry (2026-11-24, TKT-4AZSZA)
**Feature:** lib/sea-route.js, the SI (routes/shipping-instructions.js, dcsa-ebl-v3.js), the VGM (dcsa-vgm-v1.js), the House B/L (lib/house-bl.js), the Master B/L check (routes/master-bl.js), src/utils/documentBuilders.js; ARCHITECTURE.md §8.59
**Precondition:** MAEU played by the demo carrier
**Steps:**
1. A shipment with a Pick-up leg (Merchant's Haulage, ESHOS → ESBCN), a feeder SEAGO ISTANBUL ESBCN → ESALG, the main leg MAERSK KENSINGTON ESALG → USNYC and an NVOCC party: mark a container's VGM Submitted (Method 2)
2. Open the shipment and generate a document with a Port of Loading
3. A booked shipment with a fully declared DG container (UN 1263): submit the Shipping Instructions with the booking's transport document set to sea waybill and no Master B/L release type
4. Set the booking's transport document to sea waybill and the Master B/L release type to Original; Send Booking Request
5. Issue a House B/L on a transshipment whose delivery leg ends at Newark

**Expected Result:**
- 1: the carrier's VGM names SEAGO ISTANBUL 512S, loaded at ESBCN, discharged at USNYC, the NVOCC as responsible party; the VGM list (VG01) says the same
- 2: Port of Loading ESBCN (the shipment's own POL stays ESHOS)
- 3: the SI goes (201), with no dangerous goods in it, for a sea waybill (SWB)
- 4: refused: "the booking asks for a sea waybill … but the Master B/L release type is Original (Conditions): make them agree"
- 5: the House B/L's DCSA document: NLRTM → USNYC, payable at NLRTM, no service contract reference

**Status:** PASS (2026-11-24, automated: tests/carrier-booking-fixes.test.js, tests/house-bl-content.test.js, src/utils/houseBlPrint.test.js on the CI replica)

---

### TC-118: The gap review's High bugs: reefers, sea ports, DG facts, a rolled booking, update required (2026-11-24, TKT-K7ICYT)
**Feature:** routes/edi.js (equipmentLineOf, seaPortsOf, dcsaBookingExtras, applyCarrierState, carrierChangedConfirmation, ctx.carrierTasks), lib/dangerous-goods.js, the demo carrier (rollOver, deskCheck); ARCHITECTURE.md §8.59
**Precondition:** MAEU played by the demo carrier; a shipper with a DG emergency contact on its profile
**Steps:**
1. A shipment with 2 × 40RH at −18 °C, 1 × 40RH at −25 °C and a 40HC: Send Booking Request
2. A shipment with a Pick-up leg before the sea leg ESBCN → USNYC: Send Booking Request
3. A DG container (UN 3163, class 2.2) with no facts stated: send; then state the nine facts (and EmS) and send again
4. Have the demo carrier confirm the first shipment, then Roll to the next sailing; then Check status now; then accept the carrier's version
5. On a shipment with a 40RH without a set point: the demo carrier asks for an update with nothing typed; set the temperature and Send update
6. Once confirmed, the demo carrier asks for an amendment with a reason; Send update

**Expected Result:**
- 1: three equipment lines, 2 × 45R1 at −18 °C, 1 × 45R1 at −25 °C, 1 × 45G1 with none; each line names its own goods and HS codes
- 2: the request's port of loading is ESBCN, not the pick-up town
- 3: first refused, naming the container and all nine facts; then sent with the facts as stated and a warning for the missing technical name (N.O.S.)
- 4: Confirmed with changes (vessel, departure), one "changed by carrier" message, History CARRIER_BOOKING_CHANGED, a High task on the board; the status check adds nothing; accepting puts the new vessel on the shipment and closes the task
- 5: the carrier's reason names the reefer's missing set point and is kept on the booking; a High task quotes it; Send update closes it and the no-answer time starts again
- 6: the booking stays Confirmed with the reason kept; a task to amend; Send update goes as an amendment and closes it

**Status:** PASS (2026-11-24, automated: tests/carrier-booking-fixes.test.js on the CI replica; the screens wait for mockup 4623b3c4)

---

### TC-117: The 0.91.18 audit: Freight Terms follows the Incoterm, a refused send saves nothing (2026-11-24, epic TKT-T3QZ6Z)
**Feature:** Freight Terms on shipments and quotes (lib/payment-terms.js, routes/shipments.js, routes/quotes.js, ShipmentFormPage, QuotesPage), the booking request (routes/edi.js), the payment terms and transport document cards; ARCHITECTURE.md §8.58
**Precondition:** MAEU played by the demo carrier; a shipper whose profile has a DG emergency contact
**Steps:**
1. New Shipment: pick Incoterm FOB, leave Freight Terms alone; then switch the Incoterm to CIF; then pick Collect and switch to DAP
2. New Quote: Incoterm FOB, Freight Terms left alone
3. Over the API: create a shipment with Freight Terms "Freight Collect", then one with "  payable  at DESTINATION "
4. A shipment with a dangerous goods container that has no UN number: Send Booking Request; open Payment terms (CPI); then add the UN number and proper shipping name and send again
5. Complete a shipment and open Carrier Booking → Details
6. After the booking is confirmed, change the transport document

**Expected Result:**
- 1: Freight Terms shows Collect under FOB, Prepaid after the switch to CIF, and stays Collect once picked by hand
- 2: Freight Terms Collect
- 3: the first refused (400: Prepaid, Collect or Payable at Destination); the second saved as Payable at Destination
- 4: the send is refused for the dangerous goods and the payment terms still read "Not saved yet"; the second send goes and saves them as shown
- 5: the payment terms and the transport document are read-only
- 6: the status reads "… STATED · GOES WITH THE NEXT UPDATE" and the toast points to Send update to carrier

**Status:** PASS (2026-11-24, automated: tests/release-audit-0918.test.js 24/24 on the CI replica 2026-11-24; paymentTerms.parity.test.js; TransportDocumentCard.test.jsx)

---

### TC-116: The House B/L panel's audit screens (2026-11-23, epic TKT-J0SDVB, mockup 12f412e9)
**Feature:** The House B/L panel on Documents (src/components/shared/HouseBlPanel.jsx), the Master B/L card; ARCHITECTURE.md §8.58, §8.44
**Precondition:** An FCL export NLRTM → USNYC with two containers, sealed, packed and weighed; the carrier's booking confirmed; the shipper's profile has an e-mail; the export office's legal entity has a SCAC and address
**Steps:**
1. Documents → House B/L: type two clauses (e.g. "L/C NO. 4471-2026 ISSUED BY ABN AMRO BANK N.V."), Generate draft
2. Send draft for approval to the shipper's e-mail; record "Changes asked…" with a comment; generate a new draft
3. Issue House B/L (received for shipment, 3 originals, Telex Release) without a new approval
4. ＋ Record handover of 3 originals to the shipper by courier; try Surrendered at origin and Void
5. ＋ Record originals returned: 3, from the shipper, today, by courier; Surrendered at origin
6. Record Loaded on both containers; Add on-board notation
7. Let the demo carrier draft its Master B/L with one container's seal different from ours

**Expected Result:**
- 1: the clauses print under SHIPPER'S LOAD, STOW AND COUNT · SAID TO CONTAIN and go in the DCSA document's carrierClauses; more than 10 lines or a line over 300 characters is refused
- 2: SENT, e-mailed from the export office's mail account (or "recorded as sent" without one); after the changes asked and a new draft the approval reads as for an older draft
- 3: "Issue without the shipper's approval?" names the changes asked; Issue anyway issues it
- 4: the count pill says 3 out with the shipper; Surrendered at origin is disabled ("3 originals are still with … record them returned first"); Void is disabled with the reason
- 5: the returned row is listed, 0 outstanding; the surrender is recorded and the import office gets its telex release task
- 6: "All 2 containers are aboard"; the notation is dated by the last loading; the panel then shows both dates and the next print carries them
- 7: House vs Master reads 1 DIFFERENCE with the seal on each side; the Master B/L card has the same check in one line; nothing is blocked

**Status:** PASS (2026-11-24, automated: src/components/shared/HouseBlPanel.test.jsx, cypress/e2e/house-bl.cy.js; server rules: tests/house-bl*.test.js)

---

### TC-115: Carrier Booking → Details: the freight term's source (D1) and the transport document (2026-11-23, TKT-ML3GRC, TKT-JV1SF2 point 5, mockup dffb8ab2)
**Feature:** Carrier Booking → Details (ShipmentCarrierBookingDetailsPage.jsx, PaymentTerms.jsx, TransportDocumentCard.jsx); ARCHITECTURE.md §8.58
**Precondition:** An FOB shipment ESBCN → USNYC, Freight Terms Collect, payment terms never saved; a contract and a sailing attached; the user is the export side's OCC/BK
**Steps:**
1. Open Carrier Booking → Details; read the booking card and the Payment terms (CPI) card
2. Change Freight Terms to Prepaid (Conditions) and come back
3. Transport document and loading: pick Sea waybill, then Partial loading Not allowed; type 2 B/Ls, place of issue ES, a customs reference (type UCR, country ES, a value)
4. Press Use the port of loading; fold the section and reload
5. Send Booking Request

**Expected Result:**
- 1: the hint says the ocean freight follows Freight Terms (Collect) and the other charges the Incoterm (FOB); the card reads "Not saved yet"; each row names its source
- 2: the freight row shows Prepaid "from Freight Terms", the rest still from FOB; the status reads "freight from Freight Terms, the rest from FOB"
- 3: each choice saves at once and each typed field when it loses focus; the status counts what is stated ("… STATED · SENT WITH THE BOOKING"); the preview shows exactly those DCSA fields
- 4: the place becomes ESBCN; folded, one pill per stated field; still folded after the reload
- 5: the request carries the payment terms as shown (saved, History "As shown") and the stated fields; a field left Not stated isn't in it; the hint disappears

**Status:** PASS (2026-11-24, automated: TransportDocumentCard.test.jsx, PaymentTerms.test.jsx, paymentTerms.parity.test.js, cypress/e2e/carrier-booking-folds.cy.js)

---

### TC-114: The DCSA booking request's parties, goods, reference and warnings (2026-11-23, story TKT-JV1SF2)
**Feature:** The booking request (routes/edi.js dcsaBookingExtras, lib/carrier-integrations/dcsa-bkg-v2.js, lib/dcsa/parties.js, lib/booking-request-options.js); ARCHITECTURE.md §8.58
**Precondition:** A port-to-port FCL export NLRTM → USNYC with MAEU (the demo carrier), commodity FAK (9999); the shipper's profile with an address, an Operations contact (and a primary Sales one), an LEI, an EORI and a VAT number; the consignee's with an address, an EIN and no contact person; no MAEU account number for the export office's legal entity
**Steps:**
1. Send Booking Request; open the outbound message's body
2. Give the shipment a named commodity (e.g. Furniture, nos) and send for a second shipment
3. Name an NVOCC on a third shipment and send
4. State a sea waybill, 2 B/Ls, place of issue NLRTM, no partial loading and a customs reference; send; then clear them all
5. Try a place of issue "ROTTERDAM" and a customs reference with no country

**Expected Result:**
- 1: valid Booking 2.0 with no field the spec doesn't define; the shipper carries its address, the Operations contact, the LEI under GLEIF, the EORI and VAT as taxLegalReferences (NL); the consignee its address, EIN and the company's own phone; commodityType = the containers' cargo descriptions, each once, with their HS codes, while the shipment stays FAK; references = CR with the shipment's number; the send answers 201 with a warning that MAEU has no customer number of ours (not a refusal)
- 2: commodityType = the commodity's description
- 3: the booking's shipper is the NVOCC with its own address
- 4: the request carries transportDocumentTypeCode SWB, requestedNumberOfTransportDocuments 2, placeOfBLIssue NLRTM, isPartialLoadAllowed false and the customs reference; the change is in History; once cleared, none of them is sent
- 5: both refused (400), saying a UN/LOCODE or a two-letter country code / a two-letter country

**Status:** PASS (2026-11-24, automated: tests/booking-request-parties.test.js, 30 checks, passed on the CI replica 2026-11-23; tests/dcsa-booking-doors.test.js)

---

### TC-113: The audit of the reference data, and a spreadsheet's SMDG dates (2026-11-22, epic TKT-QXISZ8)
**Feature:** Reset Demo Data (routes/admin-reset.js), the reference data loader (lib/reference-data.js), Master Data → Facilities → Upload the CSV (lib/facilities.js parseSmdg); ARCHITECTURE.md §8.57
**Precondition:** An installation that loaded its reference data and the SMDG list on its first start
**Steps:**
1. Delete a carrier; App Settings → Danger Zone → Reset Demo Data (type RESET)
2. Open Master Data → Facilities and HS Codes; restart the server and look again, and at the carrier
3. Open the SMDG list in Excel, save it as CSV (dates become 1/19/2022), Upload the CSV
4. Upload a small copy whose dates are all ambiguous (e.g. 11/1/2026 and 8/6/2014 only)

**Expected Result:**
- 1–2: the 1,259 terminals, the 48 HS codes and the reference data records are still there after the reset and the restart; the deleted carrier stays deleted; the list isn't downloaded again
- 3: "the file's dates read as month/day/year"; each terminal's Valid from and Last change are filled (e.g. HAJT Ajman: 2022-01-19); a warning that 3 codes are only digits (BEANR 1700, CNWEI 1, NLRTM 5049) and that CNWEI 1 is the CNWEI 00001 already there; still one Weihai Port
- 4: those dates are left empty and the page says how many couldn't be read (day and month can't be told apart)

**Status:** PASS (2026-11-22, automated: tests/admin-reset.test.js, tests/reference-data.test.js, tests/haulage-stops.test.js; steps 1–2 by hand on the CI replica)

---

### TC-112: Reference data on a new installation (2026-11-22)
**Feature:** The server's first start (lib/reference-data.js, lib/facilities.js firstStartImport; ARCHITECTURE.md §8.57), Master Data, GET /api/reference-data, npm run seed
**Precondition:** An empty database (a new installation, or the CI replica's emptied pgdata/); no seed script run
**Steps:**
1. Start the server (`npm run dev` or `node server.js`); open Master Data → Port Locations, Countries, Carriers, Commodities, HS Codes, Vessels
2. As an admin, GET /api/reference-data
3. Open Master Data → Facilities a minute later (downloads on)
4. Restart the server; GET /api/reference-data and Facilities again
5. Rename a port, delete a country and a carrier; restart the server
6. Stop the server; run `npm run seed`; start it again
7. Start a new installation with NODE_ENV=production
8. Start a new installation with REFERENCE_DOWNLOADS=off; then one with no internet access

**Expected Result:**
- 1: the lists are filled: 14,270 ports (SGSIN among them), 211 countries (South Africa on lane SAF), 68 carriers, 294 commodities, 48 HS codes, 350 vessels; the server log has one "Reference data added: …" line; the first start takes seconds
- 2: nine datasets, each with its file's row count and the rows its table holds; an operator gets 403
- 3: 1,259 SMDG terminals at 735 ports (NLRTM has 20); the log says "SMDG terminal list downloaded on first start"
- 4: nothing loaded or downloaded again (no log line; the import date unchanged)
- 5: the renamed port and the deleted rows stay as they are
- 6: the deleted country (with its lane) and carrier are back and the port has its file name again
- 7: no vessels (Master Data → Vessels says ships arrive with AIS Vessel Tracking or ＋ Add Vessel); everything else loaded
- 8: no SMDG download with the switch off; without internet the log says when it tries again (1 h, then 2, 4 … at most 24 h) and Facilities says the terminals arrive once downloaded

**Status:** PASS (2026-11-22, automated: tests/reference-data.test.js, tests/mdm-reference-data.test.js; steps 1–7 on the CI replica's empty databases)

---

### TC-111: The audit of the trucker's run (2026-11-21, epic TKT-YQQWJR)
**Feature:** Export Services → Pickup / Import Services → Delivery, Parties & Offices, Shipments → delete, QA export (lib/haulage-stops.js, lib/service-types.js, lib/shipment-transfer.js; ARCHITECTURE.md §8.56)
**Precondition:** The shipment of TC-110 with its Pickup (vendor a trucking company from Customers) and Delivery services and their stops
**Steps:**
1. Type a trucker's name as the Pickup service's vendor instead of choosing a customer
2. Choose the trucking company again; cancel the Delivery service; order it again
3. Order a Pickup on the Import side (API); move the Delivery to the Export side (API)
4. Export the shipment for QA and import the file
5. On another shipment, order a Pickup with a vendor and remove the service; then delete that shipment
6. Give a container its own stops and remove them all

**Expected Result:**
- 1: the Trucker (Pre-carriage) party is removed; the page says the name isn't in Master Data (no e-mail, not the party)
- 2: the party comes back; cancelling releases the Trucker (On-carriage) party, ordering again brings it back
- 3: both refused (400: "ordered on the Export / Import side only"); a status change alone still works
- 4: the export lists the haulage stops and times; the imported shipment's Pickup has the same stops and times under new ids
- 5: the party goes with the service; the deleted shipment's services and plan answer 404
- 6: "Use the shared stops" is still on its block and puts it back

**Status:** PASS (2026-11-21, automated: tests/haulage-stops.test.js; Vitest HaulageServicePage.test.jsx, shipmentServicePages.parity.test.js)

---

### TC-110: The trucker's run: stops, times, cut-offs and the Pickup Plan
**Feature:** Export Services → Pickup / Import Services → Delivery, Master Data → Facilities (lib/haulage-stops.js, lib/facilities.js; ARCHITECTURE.md §8.56)
**Precondition:** A booking-ready shipment NLRTM → USNYC (Central contract, FOB, 2 × 40HC: one VGM Method 1, one Method 2 with a typed CY cut-off), a Merchant's Haulage pick-up leg from the shipper's door to the terminal and a delivery leg to the consignee's door; the shipper's profile has an Operations contact; a trucking company and a second one in Customers
**Steps:**
1. Master Data → Facilities: Upload the CSV (the SMDG list, or a file in its format); add a depot by hand
2. Order an Export Pickup service with the trucking company as vendor; change the vendor; set the Trucker (Pre-carriage) party on Parties & Offices
3. Send the booking request and have the carrier confirm it
4. Open Export Services → Pickup; Add the usual stops; pick the depot and the terminal for stops 1 and 3
5. Type the times: each container's gate-in a day or two before the CY cut-off; then move the Method 2 container's gate-in past its typed cut-off day
6. Give the second container its own stops, add a customs stop to them, then use the shared stops again
7. Record an Empty Pickup event on the first container; set its driver and truck plate in Details
8. Generate the Pickup Plan
9. Order an Import Delivery service, Add the usual stops, plan a full pick-up after the terminal free time
10. Print the booking request (BR01) for this shipment and for one whose pick-up is the carrier's from the door

**Expected Result:**
- 1: the terminals are listed by port with their SMDG codes; a terminal past its Valid to is hidden from the pickers; an SMDG row can only be switched off; the depot is listed as added by hand
- 2: the Trucker (Pre-carriage) party follows the vendor, and the vendor follows the party
- 3: each container's empty CY and VGM cut-off are filled from the carrier's; the typed one stays and the page flags that it differs
- 4: the empty pick-up (choose the depot), the shipper's door with its Operations contact, the full gate-in; the gate stops quote the booking number
- 5: "… before the CY cut-off" on both, and "… before the VGM cut-off" on the Method 1 container only; then "after the CY cut-off day" on the second
- 6: its own copy of the stops with its times; the customs stop on its route only; back to the shared stops
- 7: the empty pick-up's actual gate out from the event, in Rotterdam time; the driver and plate on the row
- 8: to the trucker, from our office, the booking to quote, the CY cut-off, the VGM cut-off for the Method 1 container, no documentation cut-off; per container its cargo and stops with the planned times
- 9: the terminal, the consignee's door, the empty return; the terminal free time check fails; the Trucker (On-carriage) party is the Delivery vendor
- 10: merchant's haulage: "Receipt: At the terminal (CY)", no shipper address; carrier's haulage: the shipper's address and contact and the door block

**Status:** PASS (2026-11-20, automated: tests/haulage-stops.test.js; tests/merchant-haulage.test.js; Edge pass on a copy of the real data, SHP-AQ1FIM)

---

### TC-109: The carrier's haulage at a door goes to the carrier with the address and contact
**Feature:** Carrier Booking → Send Booking Request, DCSA Booking 2.0 (lib/booking-doors.js, routes/edi.js; ARCHITECTURE.md §8.55)
**Precondition:** A complete booking-ready shipment ESBCN → USNYC (Central contract, FOB, 2 × 40HC), the shipper and consignee chosen from Customers with full addresses; the shipper has a primary Sales contact and an Operations contact
**Steps:**
1. Route: a Carrier's Haulage pick-up leg from a Door (ESHOS) to a Container Yard (ESBCN), then the sea leg; plan the export Loading service (09:00 one day, 14:30 the next); send the booking request
2. Route: the sea leg, then a Carrier's Haulage delivery leg from the terminal (USNYC) to a Door (USSEC); send
3. Route: a Merchant's Haulage pick-up leg from the same door, Service Type Door-to-Port; send
4. A shipper that is a classified location (GPS only, no street), route as in 1; send
5. A shipper with no street or city on its profile, route as in 1; send
6. Route: a Carrier's Haulage pick-up leg from GPS Coordinates (41.3712, 2.1048) to ESBCN, then the sea leg; send

**Expected Result:**
- 1: receipt SD; the place of receipt and the equipment line's container positioning = the shipper's name, address (line 2 joined to the street), ESHOS; the positioning at the earliest planned time with Madrid's offset; the shipper party carries its address and the Operations contact; valid Booking 2.0
- 2: delivery SD, receipt CY; the place of delivery = the consignee's address; the consignee party its address and the company's phone; no positioning; no shipper details
- 3: CY, no place of receipt, no positioning, no shipper contact (the route decides, not Service Type)
- 4: sent; the place of receipt carries the GPS coordinates, no address
- 5: 400 "the carrier needs to know where to go and whom to call — … add the street, city to <shipper>'s address"; nothing sent or recorded
- 6: receipt SD; the place of receipt = the shipper's name at the leg's coordinates, no address; the shipper party its address and contact

**Status:** PASS (2026-11-20, automated: tests/dcsa-booking-doors.test.js; tests/carrier-integrations.test.js)

---

### TC-108: A booking request the carrier never received can be sent again
**Feature:** Carrier Booking → Details, Send Booking Request (routes/edi.js; audit TKT-CJNFID B1, B2)
**Precondition:** A complete booking-ready shipment whose carrier refuses the first request (the test carrier's "Service contract HLX unknown")
**Steps:**
1. Send the booking request
2. Send it again
3. Send it a third time

**Expected Result:**
- 1: 201 with the carrier's error; the booking is flagged `send_failed`; Details reads "Not received by <carrier>", a red Not received dot, the error in a red toast (never "sent"); Send can be used
- 2: accepted, with the carrier's request reference; no longer `send_failed`
- 3: 409 "A booking request is already pending for this shipment"

**Status:** PASS (2026-11-18, automated: tests/dcsa-lifecycle.test.js; src/pages/shipments/ShipmentCarrierBookingDetailsPage.test.jsx)

---

### TC-107: Carrier Booking in Trade Horizon Next — foldable offices and payment terms
**Feature:** Carrier Booking → Details and Review (ARCHITECTURE.md §8.54, mockup a3e1b986 v2)
**Precondition:** A scratch carrier whose Madrid office (ESMAD) books Spain's exports, nothing on the import side; a complete Central FOB shipment ESBCN → USNYC (Collect; shipper and consignee with addresses, ETD in 10 days, ETA in 24, commodity, a 40' HC of glazed tiles, a SEA leg and its sailing)
**Steps:**
1. Open Carrier Booking → Details
2. Fold Carrier offices and Payment terms (CPI); reload the page
3. With the payment terms folded, press Save payment terms; click the Payment terms pill
4. Open Carrier Booking → Review

**Expected Result:**
- The Next header (route strip) and the » pill; pills Booking, Carrier offices, Payment terms, Contract, Booking request; "Not sent to <carrier> yet"; the booking office card Madrid · ESMAD, the import office "None set"; Send Booking Request can be used
- Folded: the offices in one line with "none set" in the warning colour; the payment terms' status "Not saved yet · the FOB defaults", a Prepaid line and a Collect line, Save still there; after the reload both are still folded and their pills say "· folded"
- 3: "Follows the Incoterm FOB"; the pill opens the section; "In the booking request" is payable at USNYC (Collect, no billing office on the import side: the port of discharge); with the carrier's destination billing office in Newark the preview names USEWR
- 4: the same header and » pill

**Status:** PASS (2026-11-18, automated: cypress/e2e/carrier-booking-folds.cy.js; src/components/shared/FoldSection.test.jsx; src/pages/shipments/ShipmentCarrierBookingDetailsPage.test.jsx; src/components/shared/PaymentTerms.test.jsx; tests/carrier-offices.test.js)

---

### TC-106: Carrier offices — booking, import and billing office per carrier and place
**Feature:** The carrier's profile on Master Data → Carriers and a shipment's four carrier offices (ARCHITECTURE.md §8.53)
**Precondition:** A scratch carrier code; our Spanish legal entity with a Barcelona export office; a complete Central ESBCN → USNYC shipment (CIF, Prepaid, shipper and consignee with addresses, ETD/ETA, commodity, a SEA leg, a 40' HC)
**Steps:**
1. On the carrier's profile add Hapag-Lloyd Madrid (ESMAD, an inland location), Barcelona (ESBCN, creditor 400128) and the American office (USNYC, creditor 400311); try an office located "Madrid"
2. Coverage: ES export booking → Madrid, ES export billing → Madrid, ESBCN export billing → Barcelona, US import office and billing → the American office; try a booking office for imports, a second ESBCN billing row, another carrier's office
3. Check ESBCN → USNYC and ESVLC → USNYC; save our customer number ES00041207 for the Spanish entity with the code list name
4. Create the shipment; open Contracts & Schedules; change its port of loading to ESVLC and back
5. Pick Barcelona as the booking office, then From coverage; leave destination billing empty, then From coverage; as an import-side user, try the booking office and pick the import office
6. A shipment ESVLC → SGSIN on a carrier whose NLRTM and USNYC offices are both linked to ESVLC
7. Send the booking request
8. Enter the carrier's ocean freight invoice without an issuer; change the issuer; approve the line; try to change it again
9. Open the old link #mdm-carrier-agents; GET /api/carrier-agents; add a "Line Agent (Export)" party

**Expected Result:**
- Offices added; "Madrid" refused (400) — a location is a UN/LOCODE
- Rows added; refused: 400, 409, 400
- Booking Madrid (the row for ES), origin billing Barcelona (the port beats its country), import office and destination billing the American office; ESVLC: Madrid bills. The number and list name are on the profile
- Four tiles, each with why; on ESVLC only the export roles are picked again (origin billing → Madrid), back on ESBCN Barcelona bills again; History has CARRIER_OFFICE_ASSIGNED
- Manual pick kept (picked by …) until From coverage; an empty pick shows the import office billing (no billing row: the import office bills); the import-side user gets 403 on the booking office and can pick the import office
- The booking office is left empty with both offices as candidates, the header shows Carrier Office Picks Needed; a pick settles it
- Valid DCSA Booking 2.0: `carrierBookingOffice` Madrid at ESMAD with address and contact; `bookingAgent.identifyingCodes` ZZZ ES00041207 with the code list name; `invoicePayableAt` ESBCN (Prepaid → origin billing); Collect → the destination billing office
- Issued by Barcelona (the freight is Prepaid → origin) with creditor code 400128 on the detail; changeable to Madrid; fixed once a line is approved (409); GL Export's AP row carries the creditor code
- Carriers opens; 404; 400 — the Line Agents are gone

**Status:** PASS (2026-11-17, automated: tests/carrier-offices.test.js (60, incl. GL Export's Counterparty); tests/mdm-service-toggle.test.js (carrier offices in remote Master Data mode); tests/dcsa-messages.test.js; tests/office-split.test.js; src/pages/shipments/schedules/SchedulesParts.test.jsx (CarrierOfficeTile, 5); cypress/e2e/carrier-offices.cy.js)

### TC-105: The office split — payment terms per charge category, responsible offices, the billing office
**Feature:** Carrier Booking → Payment terms (CPI) and Costs and charges; Parties & Offices → Billing Office; Organisation → Offices → Billing office; invoices, VAT, booking request (lib/payment-terms.js, lib/office-split.js, ARCHITECTURE.md §8.52)
**Precondition:** Legal entities Rotterdam Forwarding BV (NL, EUR, VAT 21%) and New York Forwarding Inc (US, USD); offices NL-NLRTM-SE and NL-NLAMS-SE (Dutch entity), US-USNYC-SI (American); customers Van Leeuwen Meubelen BV (NL, EUR) and Hudson Home Imports Inc (US, USD); an OCC/BK user of NL-NLRTM-SE and a viewer
**Steps:**
1. Set NL-NLAMS-SE as NL-NLRTM-SE's billing office; create an FOB NLRTM → USNYC MAEU shipment (EMO NL-NLRTM-SE, IMO US-USNYC-SI) with a 40' HC and a sea leg
2. Open Carrier Booking: read the payment terms; as the viewer try to change them
3. Add charges (Origin THC EUR 245, B/L Fee EUR 75, Ocean Freight USD 2,450, Destination THC USD 380, Haulage USD 650) and costs (Origin THC EUR 210, Ocean Freight USD 1,900, Destination THC USD 340, Haulage USD 520); open Costs and charges, set the selling Haulage to Destination, save
4. Generate invoices on Invoice Entry
5. Remove the billing office on Parties & Offices; switch "Other origin charges" to Collect; add Customs USD 185 (Destination) and Other EUR 40; generate invoices
6. Confirm the invoices; open Reports → VAT Liability for today
7. Send the booking request on a CIF shipment whose terms were never saved; open its outbound message
8. On the first shipment, open Cost Entry → Add Cost Line with Destination THC; then switch "Origin port charges" to Collect
9. Try to confirm the buyer's draft invoice from step 4; reverse the shipper's confirmed invoice from step 6
10. Export the shipment (QA export); deactivate NL-NLAMS-SE and create another shipment from NL-NLRTM-SE

**Expected Result:**
- 1: the shipment's billing office is NL-NLAMS-SE
- 2: "Not saved yet · the FOB defaults": origin rows Prepaid / Export / the shipper, freight and destination rows Collect / Import / the principal; the DCSA box shows the three groups and invoicePayableAt USNYC; the viewer gets 403
- 3: each line shows its category, office and billed party; saved ("Offices saved"); Freight Terms reads Collect; History has "Payment terms set" and "Line office changed"; Cost Entry shows an office chip per line; GP Overview shows By office (Export, Import)
- 4: two invoices from NL-NLAMS-SE: Origin THC + B/L Fee to Van Leeuwen (EUR, Dutch VAT number), the rest to Hudson Home Imports (USD)
- 5: the two new charges bill the same buyer but belong to two entities: two invoices (an API call with both on one document is refused 409); History "Payment terms changed" and the billing office removed
- 6: the shipper's invoice counts for Rotterdam Forwarding BV, the customs charge for New York Forwarding Inc
- 7: the message carries freightPaymentTermCode PRE, origin PRE, destination COL, invoicePayableAt NLRTM; the shipment's terms are saved from then on
- 8: the CPI field is read-only, "Set by the payment terms on Carrier Booking (Destination port charges: Collect)"; every line's Prepaid/Collect matches its category; the Origin THC on the confirmed invoice stays Prepaid, a new one is Collect
- 9: the draft is refused ("changed since this draft was made… generate the invoices again"); the credit note comes from NL-NLAMS-SE to Van Leeuwen; in Costs and charges the confirmed invoice's charges and posted costs show "issued" / "posted" with their office read-only
- 10: the export lists NL-NLAMS-SE (billing, issuing); the new shipment has no billing office

**Status:** PASS (2026-11-14, automated: tests/office-split.test.js (48); src/utils/paymentTerms.parity.test.js; src/utils/splitInvoices.test.js; src/components/shared/PaymentTerms.test.jsx; Edge pass on the CI replica)

---

### TC-104: The principal follows the incoterm; the invoice and its credit note name who pays
**Feature:** lib/incoterm-principal.js on create, on every save and on quote conversion; the parties on the History; the invoice's Bill To; the pre-release audit TKT-E1GOI6 (D1–D5) (ARCHITECTURE.md §8.51)
**Precondition:** Customers Van Leeuwen Meubelen BV (NL, shipper), Hudson Home Imports Inc and Atlantic Living LLC (US, consignees), Van Leeuwen Holding NV (parent); an NLRTM → USNYC MAEU shipment template with offices, dates, commodity and a 40' HC; a MAEU contract named for the first consignee with its space and the consignee's own steering line
**Steps:**
1. Create FOB and CIF shipments without a principal; one CIF with the parent as principal; one with a principal typed by name only
2. On Conditions, change FOB → CIF; on Parties & Offices, give the FOB shipment a new consignee; change the parent's shipment to FOB
3. Open each shipment's History
4. Convert an accepted FOB quote with no principal
5. Put an FOB shipment on the named contract and its space, then change it to CIF on Conditions
6. Generate the CIF shipment's freight invoice; on a shipment invoiced while FOB and since changed to CIF, reverse the invoice

**Expected Result:**
- 1: FOB → the consignee, CIF → the shipper; the parent and the typed name are kept
- 2: the principal becomes the shipper (Conditions shows "The principal becomes …" before saving), then the new consignee; the parent stays
- 3: "Principal: Hudson Home Imports Inc → Van Leeuwen Meubelen BV · Follows the incoterm CIF: shipper pays the main carriage"; a principal picked by hand has no reason; consignee changes are listed
- 4: the shipment's principal is the consignee
- 5: the principal becomes the shipper; a warning names the contract and its space as the consignee's; the steering verdict is no longer on the consignee's line
- 6: Bill To shows the principal's name only (no "principal" wording); the credit note is addressed to the consignee the invoice billed, with its VAT number

**Status:** PASS (2026-11-13, automated: tests/incoterm-principal.test.js (20); src/utils/incotermPrincipal.parity.test.js; src/utils/invoiceGenerator.test.js; src/pages/shipments/historySummary.test.js)

---

### TC-103: A production shipment exported for QA and imported into a test system
**Feature:** Export for QA (shipment header, admins) and Test Tools → Shipment Import (lib/shipment-transfer.js, ARCHITECTURE.md §8.50)
**Precondition:** A complete NLRTM → USNYC MAEU shipment: booked by the demo carrier, a 40' HC loaded, a House B/L issued, a charge, a message; an operator account
**Steps:**
1. As the operator: export, import, turn shipment imports on
2. As an admin: open Export for QA; export with what went wrong and three steps
3. Import a file that isn't an export, then one from a newer CargoDesk
4. Import the file as if the test system lacked its export office and its consignee: without choosing an office, then choosing one
5. Open the imported shipment: header, parties, containers, charges, booking, House B/L, documents, messages, history, the Shipments list
6. On the imported shipment: send a booking request, check the booking, submit Shipping Instructions, sync vessel times, email a document, issue an eBL, submit a VGM; post a message
7. Import the same file again; complete the original shipment and export it

**Expected Result:**
- 1: 403 each
- 2: the window lists the parts with counts, the files and the records it points at, and warns the file holds real data; the download is named SHP-…-for-QA-<date>.json: format cargodesk-shipment-export/1, the report with its 3 steps, a summary naming the route, the parties, the problem and the steps; every record as stored, the customers with identifiers, the documents' bytes
- 3: "isn't a CargoDesk shipment export"; 409 "newer than this system"
- 4: the export office must be chosen (409 until it is); the shipper found by name, the consignee created (notes: imported); then 201 under a new id
- 5: IMPORTED with where it came from and the report; the chosen export office; everything as it was, documents byte for byte under new ids; the history plus "Imported"; the list shows IMPORTED
- 6: 409 IMPORTED_SHIPMENT for each send; the message 201
- 7: another new id; the Completed shipment exports (200)

**Status:** PASS (2026-11-13, automated: tests/shipment-transfer.test.js (38); src/components/shared/ShipmentQaExport.test.jsx; src/pages/ShipmentImportPanel.test.jsx)

---

### TC-102: An uploaded House B/L carries the terms picked; a language that stops being offered moves its offices to English
**Feature:** The pre-release audit TKT-GC05AS, C2 + C3 + C7 (2026-11-12): PATCH …/documents/:docId `termsKey` for an uploaded BL01; DELETE /api/bl-terms/:owner/:language clearing offices' defaults; the office save; the template editor's Terms reference field
**Precondition:** The TC-099 office: its entity's English (text) and Dutch terms, Dutch its default; a second ready House B/L shipment NLRTM → USNYC
**Steps:**
1. Stop offering Dutch; open B/L Terms and the office's options; save the office form as it is
2. Upload a House B/L PDF made elsewhere (BL01) on the second shipment; confirm it with the organisation's starter text picked
3. Confirm it with nothing picked; open its DCSA document
4. In Master Data → Document Templates, add Document → Terms reference to a BL01 layout and preview

**Expected Result:**
- 1: the office is named in the answer (and on the page before the second click) and starts with English (default unset, valid); B/L Terms no longer lists it under Dutch; the form saves (200)
- 2: 409 "starter text can't be issued"
- 3: issued with the entity's English terms (the issued B/L records them; the panel had said so beside the pick); its termsAndConditions are their text, not the one-sentence placeholder
- 4: the sentence "Carriage is subject to the terms and conditions on page 2 of this Bill of Lading (English, Rotterdam Branch, version 2), which form part of it."

**Status:** PASS (2026-11-12, automated: tests/bl-terms.test.js (48); src/pages/org/BlTermsPage.test.jsx; src/components/shared/HouseBlPanel.test.jsx; src/utils/houseBlPrint.test.js)

---

### TC-101: The carrier's Master B/L: each side's steps, a closed shipment, a replaced or removed PDF
**Feature:** The pre-release audit TKT-GC05AS, C1 + C4 + C5 + C6 + C8 (2026-11-12): routes/carrier-mbl.js side rules; server.js isOpenOnLockedShipment; onDocumentGone; voidReplaced
**Precondition:** TC-100's shipments; an OCC/BK user of the shipments' import office (temporary)
**Steps:**
1. The export desk records Received; the import desk undoes it, checks the PDF by eye, records Sent
2. The export desk records Sent; the import desk surrenders at destination, undoes it, surrenders again, records the release
3. Upload the carrier's PDF twice; read both documents and the first one's history; delete the second from Documents; upload a third and void it there
4. Complete the shipment printed in TC-100; print again; upload its PDF; record Received and undo it; change its form
5. Record Received dated a day ahead of UTC

**Expected Result:**
- 1: 403 each (the export side's)
- 2: 201, 200 (back to Sent), 201, 201 released; the events say which side they belong to (`atOrigin`)
- 3: the first voided "Replaced by MAEU-scan-2.pdf" (history: GENERATED, VOIDED), the second confirmed; after the delete and the void the panel holds no PDF
- 4: 201 and the earlier copy voided; 201; 201; 200; the form 409 SHIPMENT_LOCKED
- 5: 201
- The panel (Vitest): the import side sees the document and Download but no Print/Upload, the destination step, no undo of an export step, and "… are recorded by the export side"; a Completed shipment keeps Print, Upload and the steps but not the form; the date defaults to the user's own day

**Status:** PASS (2026-11-12, automated: tests/carrier-mbl.test.js (59); src/components/shared/CarrierMasterBlPanel.test.jsx (10))

---

### TC-100: The carrier's Master B/L: printed, its PDF read, its originals or eBL until released
**Feature:** Documents → Carrier's Master B/L (lib/carrier-mbl.js); POST …/documents/generate refusing MB01; the House B/L's release note
**Precondition:** A scratch export office with its legal entity; complete NLRTM → USNYC MAEU shipments (real parties, FOB, sealed 40' HCs on MAERSK KENSINGTON); one booked through the demo carrier
**Steps:**
1. Generate an MB01 through POST …/documents/generate; print the Master B/L of a shipment the carrier hasn't issued one for
2. Paper: record Sent first; Received with 4 of 3; with a future date; then 3 of 3; change the form; Sent without where; Sent; Surrendered dated before; Surrendered; Released; Released again; undo without and with a reason; Released again
3. Received then Surrendered straight away (origin); an eBL: Issued without a reference, on an unknown platform, then on WAVE BL, transferred, surrendered, released; a Seaway Bill shipment
4. Upload a file that isn't a PDF; a PDF with the number, both containers (spaced) and the vessel; one missing a container and naming another; a scan, then tick every item
5. Submit the Shipping Instructions, the carrier drafts, approve, the carrier issues; print
6. Issue a House B/L on a shipment with a Master B/L number; read its release checks; record the Master released

**Expected Result:**
- 1: 409 each: the Master B/L is the carrier's; upload its PDF
- 2: 409 with what comes next; 400 "1 to 3"; 400 future; recorded; 409 form fixed; 400; recorded; 400 not before the previous step; destination; released; 409; 400; back to Surrendered with the release kept as undone; released; every step on History
- 3: surrendered at origin, path Received · Surrendered · Released; 400, 400, then each step, released; a sea waybill offers the release only (Received 409)
- 4: 400; all found, MB01 on Documents; not ok, the missing and the extra container named; unreadable; checked by eye
- 5: pending (not printable) while a draft; then issued, printable; the copy says COPY · NOT NEGOTIABLE, the number, the containers, and the carrier's terms on page 2
- 6: a master_bl warning, not a block; gone once the carrier released

**Status:** PASS (2026-11-10, automated: tests/carrier-mbl.test.js; src/components/shared/CarrierMasterBlPanel.test.jsx)

---

### TC-099: The House B/L prints its terms and conditions from a new page, in the language picked
**Feature:** Organisation → B/L Terms; the office's default terms; the House B/L panel's terms row; the BL01 print; the eBL's termsAndConditions
**Precondition:** An export office with its own legal entity (SCAC, address); the entity's English terms (text) and Dutch terms (text + a 2-page PDF); a ready House B/L shipment NLRTM → USNYC
**Steps:**
1. Save Dutch terms with a non-ISO language, with no text, with 50,001 characters, with a file that isn't a PDF; then with the PDF, then a new text only, then without the PDF, then with a PDF again
2. Set the office's default to German (none on file), then to Dutch
3. Draft the House B/L on the organisation's English starter text, and issue it
4. Draft it with the Dutch terms; download the PDF; read its DCSA document
5. Issue it with the Dutch terms; save a newer Dutch version
6. Surrender it for amendment and draft version 2 asking for English
7. Clear the office's default; draft another shipment's House B/L; stop offering Dutch

**Expected Result:**
- 1: each refused with what's wrong (400); then versions 1–4, the PDF kept by version 2, gone in 3, back in 4
- 2: 400 "no German terms"; then Dutch is the office's default and the panel starts with it
- 3: the draft is made; its readiness says the starter text can't be issued; issuing is refused (409)
- 4: 3 pages (the face, then the 2-page PDF); termsAndConditions is the Dutch text
- 5: the issued B/L records Dutch version 4; the newer version leaves it on version 4
- 6: the panel shows the terms as kept; version 2's draft prints Dutch version 4
- 7: the office starts with its entity's English; the draft is the face plus the terms text set as pages; Dutch disappears from the choices, the office falls back to English

**Status:** PASS (2026-11-10, automated: tests/bl-terms.test.js; src/pages/org/BlTermsPage.test.jsx, src/components/shared/HouseBlPanel.test.jsx, src/utils/houseBlPrint.test.js)

---

### TC-098: A shipment message is signed by whoever is signed in
**Feature:** POST /api/shipments/:id/messages; the Messages drawer (the envelope in the shipment header)
**Precondition:** A Central HLCU shipment NLRTM → USNYC (FCA, real parties, one 40HC); a user holding Operator and OCC Booking, working in the shipment's export office
**Steps:**
1. As the admin, post a message naming another author ("Someone Else") and role ("Viewer")
2. As the user, post one; then post one with the role switched to OCC Booking; then one claiming Admin through X-Active-Role
3. Post a body under 15 characters, over 500, and one that isn't text

**Expected Result:**
- 1: 201, signed with the admin's own name and "Admin"; stored that way
- 2: signed "Messages Test Operator" / "Operator", then "OCC Booking", then "Operator" (a role not held is ignored)
- 3: 400 each (the non-text body used to be a server error)

**Status:** PASS (2026-11-09, automated: tests/shipment-messages.test.js)

---

### TC-087: The contract card shows the space (and the steering), never the charges
**Feature:** The contract card's space figures (total, used, pending, remaining); the Lane steering block; no charges
**Precondition:** A weekly space configuration of 20 TEU on the shipment's contract and routing line; in the shipment's ETD
week: two shipments confirmed by the carrier (6 TEU), one booking sent and unanswered (4 TEU), one not booked (1 TEU); the
shipment itself (4 TEU) linked, its booking sent
**Steps:**
1. Open Contracts & Schedules
2. Add a Lane Steering line EU-N → NAM for everyone ranking the contract #1; reopen the page
3. `GET /api/allocations?date=<the ETD>`

**Expected Result:**
- The card reads Week 49, 20 TEU a week: total 20, used 6, pending 9 (8 awaiting the carrier · 1 not booked yet), remaining 14; "6 / 20 TEU confirmed (14 remaining) · +9 pending"; "5 TEU still free once every pending booking is confirmed"; "This shipment: 4 TEU of the pending, awaiting MAEU's answer"; no charges, no currency
- The space panel gives way to the Lane steering block: EU-N → NAM · for everyone · its dates · auto-switch off; #1 MAEU MAEU-SC-2026-0418 booked here, with the same figures; the verdict #1 · steered
- The configuration has `awaitingCarrierTEU` 8 and `notBookedTEU` 1, which add up to `pendingTEU` 9

**Status:** PASS (2026-11-06, automated: tests/allocations-crud.test.js (53); tests/where-to-book.test.js; src/pages/shipments/schedules/SchedulesParts.test.jsx; Edge pass on the CI test copy)

---

### TC-088: The header's facts and the » pill (Contracts & Schedules only for now; other pages keep the classic header)
**Feature:** Principal, Shipper, Consignee, Incoterm, container count with the DG flag, POL + ETD/ATD, POD + ETA/ATA
**Precondition:** The shipment of TC-086; a direct shipment NLRTM → USNYC whose departure the carrier reported (DCSA
DEPARTED, actual); a shipment with a container of paint (IMDG class 3, UN 1263)
**Steps:**
1. Open Overview, Cargo and Milestones & Events on each; expand the header
2. Hover the » pill

**Expected Result:**
- Row 1: the ports in large type, each with its date on its own line (ETD/ETA; ATD on the sailed shipment), "Day 12 of 14" on its track, days to ETA, the container count with "40HC · 4 TEU" (or "mixed · 3 TEU" with a red DG 3 flag beside the count)
- The folded row starts Principal, Shipper, Consignee, Incoterm (a dash for an empty party), then the carrier and vessel, via, contract; the expanded row has the same order
- The pill glows on hover and reads the next page's name; » behaves as in TC-083/TC-084

**Status:** PASS (2026-11-06, automated: src/components/shared/ShipmentHeaderBar.test.jsx (15); src/components/shared/ShipmentAdvanceBar.test.jsx; cypress/e2e/shipment-advance-bar.cy.js, main-vessel-carrier-changes.cy.js; Edge pass on the CI test copy, dark and light)
