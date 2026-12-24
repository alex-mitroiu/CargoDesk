# CargoDesk — Architecture Reference
**Version:** 0.91.25 "Husbandry" · **Date:** 2026-12-24
**Audience:** Software architects, senior engineers, technical reviewers
**See also:** [`DFS.md`](DFS.md) — the Design & Functional Specification (data flow diagrams,
per-domain functional scope, roles) covers *what* the system does and *how data moves through it*;
this document covers *how it's built*.

> **2026-12-24 (v0.91.25 "Husbandry") — release.** §8.75 (the contract lookup as one table), §8.76 (Reason Codes and Charge
> Codes switched on and off) and §8.77 (line agents under Master Data → Suppliers with their desks, and booking by e-mail when a carrier
> has no DCSA connection) are new since 0.91.24, with the board's bugs and CI running every suite; the pre-release audit TKT-MKZ0B4
> (six findings, all fixed) is logged in §11.
>
> **2026-12-20 (v0.91.24 "Soundings") — release.** §8.73 (Dashboard → Steering's views: unsteered bookings, customer performance,
> carrier count) and §8.74 (dependants, validation phase 5: problems kept with their cause, re-checked when an office, the Charge
> Codes list or a carrier's times change, the bell's Needs a fix and the header's count) are new; the pre-release audit TKT-YDVK9J
> (five findings, all fixed) is logged in §11.
>
> **2026-12-16 (v0.91.23 "Allotment") — release.** §8.71 (the space configuration form, contract first: the ISO-week planner, overbooking,
> routings added to one configuration with their port look-up, open contracts) and §8.72 (steering on the shipment: Where to book's
> pop-up, the price for the shipment's own containers, reason codes, the overbooking warning, booking without the steering) are new;
> Shutdown Dev Server stops the whole dev stack (lib/dev-stack.js); the pre-release audit TKT-OUGJ89 (five findings, all fixed) is
> logged in §11.
>
> **2026-12-11 (v0.91.22 "Tariff") — release.** §8.64 grows phase 2b (quote conversion asks for what the quote lacks; why a
> contract came off), §8.67 (splitting a shipment and putting a part back), §8.68 (e-mails when the carrier answers a booking),
> §8.69 (copying a shipment) and §8.70 (the Charge Codes list) are new, Test Tools lists by scope (R6, §8.44), and the pre-release
> audit TKT-T391WX (six findings, all fixed) is logged in §11.
>
> **2026-12-04 (v0.91.21 "Survey") — release.** §8.64 grows phases 3 (leaving a page saves first: the editor registry on every way
> out and every shipment-page editor; idle sign-out keeps nothing on the computer) and 4 (re-check on open: `GET /api/shipments/:id/check`,
> the summary under the header, the marks), §8.65 (Parties & Offices and Conditions in Trade Horizon Next) is new, and the pre-release
> audit TKT-T9YOX9 (A1 fixed) is logged in §11.
>
> **2026-12-04 (v0.91.20 "Tally") — release.** §8.64 (validation is constant: the shipment's rules, the route, saved sailings, the
> container import, service types and documents on the server, phases 2a and 2c–2e of epic TKT-H2C02L), the session check that
> keeps you signed in through a server restart (§8.9), the stale-dated tests (TKT-WZ9QM1) and the pre-release audit TKT-90NLYC
> (A1 fixed, logged in §11). Phase 2b (quote conversion's dialog) waits on its mockup.
>
> **2026-12-03 (v0.91.19 "Laytime") — release.** §8.59–§8.62 (the carrier booking gap review, the CarrierBooking API Hub with CMA CGM,
> DCSA Booking 2.0.4's state diagram, carrier connection errors and the archive), written as the work landed, ship with the user's
> space holds (written up in the new §8.63, with §6 and §14) and the shipment-not-found guard, and the pre-release audit
> TKT-7BDUTC (A–D fixed, logged in §11).
>
> **2026-11-24 (v0.91.18 "Notation") — release.** §8.58 (the booking request's six points with the transport document and
> loading, D1, the House B/L panel's audit screens 1–4), with §6 (`shipments.booking_request_options`), was written as the
> work landed and ships in v0.91.18 with its pre-release audit TKT-T3QZ6Z (A–E fixed, logged in §11); the SMDG leading-zeros
> warning extends §8.57.
>
> **2026-11-22 (v0.91.17 "Gazetteer") — release.** §8.57 (reference data loaded by the server itself on its first start: no
> `npm run setup` / `npm run seed`, the SMDG terminal list downloaded once, CI without a seed step), with §6
> (`reference_data_loads`) and §14, was written as the work landed and ships in v0.91.17; its audit TKT-QXISZ8 is logged in §11.
>
> **2026-11-21 (v0.91.16 "Gatehouse") — release.** §8.53 (carrier offices: booking, import and billing office per carrier and
> place, replacing the Carrier Agents and Line Agent parties), §8.54 (Carrier Booking in Trade Horizon Next, with foldable
> sections), §8.55 (the carrier's haulage at a door in the DCSA booking) and §8.56 (haulage stops on the Pickup and Delivery
> services, Master Data → Facilities) were written as the work landed and ship in v0.91.16; the audits TKT-IFZANU, TKT-CJNFID
> and TKT-YQQWJR are logged in §11.
>
> **2026-11-14 (v0.91.15 "Collect") — release.** §8.52 (the office split: payment terms per charge category,
> responsible offices, the billing office; each line's Prepaid/Collect follows its category) was written as the work landed
> and ships in v0.91.15, with the QA export/import audit's fixes (§8.50); the audits TKT-KL28KB and TKT-E9ZOIR are logged in §11.
>
> **2026-11-13 (v0.91.14 "Telex") — release.** §8.48 (House B/L terms), §8.49 (the carrier's Master B/L as sent to you),
> §8.50 (the QA export and import) and §8.51 (the principal follows the incoterm; the invoice's Bill To) were written as the
> work landed and ship in v0.91.14; the pre-release audits TKT-GC05AS and TKT-E1GOI6 and their fixes are logged in §11.
>
> **2026-11-07 (v0.91.13 "Drayage") — release.** §8.33 (typed contract legs), §8.46 (EMO and IMO from the ports) and §8.47
> (Contracts & Schedules next, the route rules, the route dialogs, the contract drop on Save) were written as the work landed
> and ship in v0.91.13; the pre-release audit TKT-YZ2EON and its four fixes are logged in §11.
>
> **2026-10-29 (v0.91.12 "Endorsement") — release.** §8.40–§8.44 (the House B/L, the DCSA message review, DCSA phases 4–6 and the remaining
> phases, the House B/L audit's fixes, dangerous goods in the booking, and the pre-release audit TKT-KT4QIC with its fixes) were
> written as the work landed and ship in v0.91.12; the audit is logged in §11.
>
> **2026-10-21 (v0.91.11 "Helmsman") — release, no new documentation pass.** §8.36–§8.39 (booking escalations
> and Lane Steering, the main vessel and Requested vs Carrier, SPOT rates, Where to book) and the M12 date picker
> update were written as the work landed and ship in v0.91.11. Nothing else was re-verified for this note.
>
> **2026-10-16 (v0.91.10 "Plimsoll") — release, no new documentation pass.** The work this document marked "unreleased" (§6, §8.5, §8.29–§8.35, §14)
> shipped in v0.91.10; those markers now say so; dated history rows keep their wording. Nothing else was re-verified for this note.
>
> **2026-09-29 pass (v0.91.9 "Reckoning" + the unreleased work after it) — incremental.** v0.91.9
> shipped with no architectural documentation, and a further batch of work has landed since without
> a version number yet (the version bump is held for the next batch push). Adds **§8.28 (GL Export,
> FX Revaluation & Consolidated Statement Billing)**, **§8.29 (Tax / VAT Handling)**, **§8.30
> (Contract Rate Reconciliation & Auto-Import)**, **§8.31 (Contract Picker: Space Suggestions,
> Overbooking & `space_selection`)** and **§8.32 (Dashboard Contract Consumption by Contract
> Number)**. §5's `routes/` table is **re-measured in full**: it had drifted to 31 files / 10,057
> lines against a real 46 / 15,905, so 15 route files were not listed at all. §6's table count is
> re-measured (**106**, +4: `gl_account_mappings`, `gl_export_batches`, `customer_statements`,
> `customer_statement_lines`). §8.6 gains the per-contract uniqueness rule and corrects a stale
> claim that the Dashboard matched shipments to space by a carrier/route heuristic (it has used the
> `allocationId` link since the 2026-09 Space Configuration spec). §8.5, §11 (C4/C5, a new M15 for
> seven open finance-integration gaps ticketed under Epic TKT-XV4UHD, one audit-log row) and §14
> (the new auto-import trigger) are updated.
> Everything else is **not** re-verified.
>
> **2026-09-25 pass (v0.91.8 "Bastion") — incremental, and backfills the skipped v0.91.7 pass.**
> Two releases had shipped since the last pass with zero architectural documentation: v0.91.7
> "Landfall"'s entire Office-Side Permissions Epic (TKT-Z0LB0W, 6 phases) had no §8.x section at
> all, and this release's own Charge Defaults engine is new. Adds **§8.26 (Office-Side Permissions
> Epic)** and **§8.27 (Charge Defaults)**; extends §4's Trade Horizon subsection to note the
> restyle (started v0.91.3) reached every remaining Shipment Details page in v0.91.7 and is now
> complete; updates §6's table count (**102**, up from the 98 the v0.91.5 pass measured — +4:
> `charge_code_sides`, §8.26; `charge_default_setups`/`charge_default_lines`/
> `shipment_charge_defaults_applied`, §8.27) and adds two new domain groupings to its diagram;
> appends one new row to §11's Shipment-Domain Gap & Dead-Code Audit Log for the 16-finding
> self-audit this release closed (its own first entry since 2026-09-12). Everything else,
> including v0.91.6's own already-incremental scope, is **not** re-verified.
>
> **2026-09-20 pass (v0.91.6 "Concourse") — incremental.** Extends §8.23 (Shared Table System) with its
> remaining adopters — Space Configurations is the eighth and last of Wave 1 — and adds §8.25 (Financials Navigation
> Group). Updates §8.20's sidebar note and the M12 debt (the containing-block defect also hit modals: the shipment header's
> overlays). Everything else is **not** re-verified.
>
> **2026-09-19 pass (v0.91.5 "Chartroom") — incremental.** Adds §8.23 (Shared Table System) and
> §8.24 (Master Data Registries: Loop Codes & HS Codes), extends §4's design-token section with
> the Trade Horizon dual-theme mechanism, adds a Test Infrastructure & CI subsection to §10, and
> logs four new debts (M11–M14) in §11. The version banner had drifted two releases stale
> (0.91.1); it is corrected here. Everything else is **not** re-verified — in particular §10's
> Pagination and Data-integrity blurbs still describe the SQLite era (the latter's
> `PRAGMA foreign_keys` claim predates the Postgres migration) and are left as written, flagged
> rather than rewritten. The table count is re-measured: **98** `CREATE TABLE IF NOT EXISTS`
> statements in `lib/schema.js`, up from the 78 §6 quotes.
>
> This document was fully refreshed from a direct pass against the live codebase on 2026-08-13
> (v0.69.0), replacing a version that had gone stale since v0.30.0. The 2026-08-19 pass was
> **incremental** — it added §8.14 (Reports) and §8.15 (NVOCC Support), the two subsystems that
> shipped since the 2026-08-13 pass. The 2026-08-22 pass was also incremental — it added
> §8.16 (Credit Control), a feature that had shipped as far back as v0.57.0 but was never
> documented here at all; the section covers the whole feature end-to-end, not just the
> v0.73.0–v0.73.1 work that prompted writing it. The 2026-08-25 pass added §8.19
> (Zero-Script Onboarding) and deepened §8.12 (EDI Messaging & Carrier Booking Lifecycle) with the
> eAdapter per-carrier configuration layer, and corrected the banner itself, which had drifted
> stale. This latest pass (2026-08-28, v0.85.0 "Approach" — a single bundled release covering
> four pieces of work built in one continuous session, not four separate versions) adds new
> **§8.20 (Opportunities / CRM Pre-Sales Pipeline)**, rewrites **§8.6 (Space Configurations & TEU
> Accounting)** from its previous "unchanged" placeholder to describe the real Confirmed/Pending/
> Rejected consumption split, extends **§8.12** again with the new "Confirmed with Changes" EDI
> outcome and the Sent-vs-Received comparison table, and extends **§8.9 (Authentication & RBAC)**
> with the multi-tab-aware idle-timeout auto-logout mechanism. The 2026-08-29 pass (v0.86.0
> "Slate") added new **§8.21 (Admin "Reset Demo Data" Panel)**, the in-place-reset sibling of
> §8.19's Zero-Script Onboarding. The same-day v0.87.0 "Consortium" pass extended **§8.15 (NVOCC
> Support)** with the co-loading/cross-tariff-reference story (TKT-UR1X17) and the two earlier
> logged-backlog stories (TKT-9O2B3T, TKT-IB5IEX) — closing Epic TKT-Q52B38 in full; also a
> housekeeping pass across the Kanban board's stale statuses (no new sections). This pass is
> still **incremental,
> not a full re-audit** — every other section between v0.79.0 and this one (the four remaining
> microservice extractions, eAdapter's office-scoping, several credit-control/billing passes) is
> **not** re-verified here; those are already covered by `CLAUDE.md`'s own per-release "Recent
> changes" entries but never folded into this document's own numbered sections, a known,
> pre-existing gap this pass does not attempt to close. Appendix A's line-count/table-count
> figures are still dated to 2026-08-13 and were **not** re-measured. See `CLAUDE.md`'s own
> "Recent changes" sections for a release-by-release changelog this document doesn't restate —
> treat that file as the day-to-day source of truth and this one as the standing structural
> reference.
>
> A companion visual diagram, `dev/architecture.html`, is dated v0.20.0 (2026-07-03) and remains
> **not** refreshed — it's now well over 65 releases behind and should be treated as a
> historical snapshot, not a current reference, until someone rebuilds it.

---

## Table of Contents
_(§8.59 added 2026-11-24 (the carrier booking gap review's high-priority bugs B1, B2, B3, L1, L2 and the send audit of every carrier message; with §6 and §14); §8.58 added 2026-11-23 (the booking request's six points with the transport document and loading, D1: the freight follows Freight Terms until the payment terms are saved, the House B/L panel's audit screens 1–4; with §6, no §14 change); §8.57 added 2026-11-22 (reference data loaded by the server itself on its first start, the SMDG list downloaded once, CI without a seed step; with §6 and §14); §8.56 added 2026-11-20 (haulage stops on the Pickup and Delivery services, Master Data → Facilities with the SMDG terminals, the carrier's cut-offs on the trucker's plan; with §6 and §14); §8.55 added 2026-11-20 (the carrier's haulage at a door in the DCSA booking: the address and contact from the customer profiles; no §6 or §14 change); §8.54 added 2026-11-18 (Carrier Booking in Trade Horizon Next with foldable sections; payable at the carrier billing office's live location; no §6 or §14 change); §8.53 added 2026-11-16 (carrier offices: booking, import and billing office per carrier and place; with §6 and §14);
§8.52 added 2026-11-14 (the office split: payment terms per category, responsible offices, the billing office; §14); §8.51 added 2026-11-13 (the principal follows the incoterm, the invoice's Bill To; §14 and the §11 audit row TKT-E1GOI6); §8.47 added 2026-11-06 (Trade Horizon next: Contracts & Schedules, the shipment header, the » pill; the §8.6 bucket split; no §6 or §14 change); §8.46 added 2026-11-06 (EMO/IMO fill themselves from the ports, with §14); §8.45 added 2026-11-02 (the » Advance bar on shipment pages; no §6 or §14 change); §8.44 added 2026-10-29 (the House B/L audit's fixes, dangerous goods in the DCSA booking and the shipper's DG emergency contact, with §6 and §14); §8.43 added 2026-10-28 (the remaining DCSA phases: Master B/L amendments, equipment, Arrival Notice, Port Call, with §6 and §14); §8.42 added 2026-10-28 (DCSA phases 4–6, with §6 and §14); §8.41 added 2026-10-27 (the DCSA message review, with §6 and §14); §8.40 added 2026-10-21 (House B/L, Story 1) and completed 2026-10-24 (the remaining gaps, with §6 and §14); §8.33–8.39 added 2026-09-30 → 2026-10-21, with the §6 table count and groupings and the §14
write-triggered side effects brought up to date on 2026-10-21 (§8.39, Where to book); §8.28–8.32, the full §5 `routes/` re-measure and the §4/§6/§8.5/§8.6/§11/§14 updates added
2026-09-29 (v0.91.9 + unreleased); §8.26–8.27 and the §4/§6/§11 updates added 2026-09-25 (v0.91.8); §8.25 added 2026-09-20 (v0.91.6);
§8.23–8.24 added 2026-09-19 (v0.91.5); §8.15 extended 2026-08-29 (v0.87.0); §8.21 added 2026-08-29
(v0.86.0); §8.20, and the §8.6/§8.9/§8.12 extensions, added 2026-08-28 (v0.85.0); §8.19 and the
version-banner fix added 2026-08-25; §8.12 deepened 2026-08-25; §8.17–8.18 and the §5 routes/ table
added 2026-08-24; §8.16 added 2026-08-22; §8.14–8.15 added 2026-08-19; everything else reflects the
2026-08-13 pass)_
1. [System Overview](#1-system-overview)
2. [Tech Stack](#2-tech-stack)
3. [Process & Deployment Topology](#3-process--deployment-topology)
4. [Frontend Architecture](#4-frontend-architecture)
5. [Backend Architecture](#5-backend-architecture)
6. [Data Model](#6-data-model)
7. [API Layer](#7-api-layer)
8. [Key Subsystems](#8-key-subsystems)
9. [Data Flow Diagrams](#9-data-flow-diagrams)
10. [Cross-Cutting Concerns](#10-cross-cutting-concerns)
11. [Known Debts & Improvement Opportunities](#11-known-debts--improvement-opportunities)
12. [Runtime Lifecycle Audit](#12-runtime-lifecycle-audit)
13. [SQLite vs Postgres — Design Doc](#13-sqlite-vs-postgres--design-doc)
14. [Auto-Trigger Registry](#14-auto-trigger-registry)
- [Appendix A — Codebase Metrics](#appendix-a--codebase-metrics-measured-directly-2026-08-13)

---

## 1. System Overview

CargoDesk is a **single-tenant freight operations management system** for a freight forwarding
desk. It now covers the full commercial lifecycle of a sea-freight shipment, not just execution:
quoting, booking, container management, operational accounting (buy/sell cost lines with
carrier-invoice reconciliation), space configuration against carrier contracts, multi-list
compliance screening, customs filing, and integration tracking — plus an AI assistant that can
answer questions about any of it and extract structured data from uploaded documents.

### Bounded contexts (logical domains)

```
┌───────────────────────────────────────────────────────────────────────────────┐
│                                 CargoDesk                                      │
│                                                                                 │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌────────────────────┐ │
│  │  Pre-Booking  │  │  Shipments   │  │  Commercial  │  │    Master Data     │ │
│  │               │  │  & Cargo     │  │  (Contracts  │  │  (Ports · Carriers │ │
│  │  Quotes       │  │              │  │   + Rates)   │  │   Vessels ·        │ │
│  │  (Draft→Sent  │  │  Shipments   │  │              │  │   Countries ·      │ │
│  │  →Accepted→   │  │  Containers  │  │  Contracts   │  │   Trade Lanes ·    │ │
│  │  Converted)   │  │  Cost Lines  │  │  Allocations │  │   Commodities ·    │ │
│  │               │  │  Parties     │  │              │  │   Charge Codes ·   │ │
│  │               │  │  Milestones  │  │              │  │   Pack Types)      │ │
│  └──────┬────────┘  └──────┬───────┘  └──────┬───────┘  └─────────┬──────────┘ │
│         │                  │                  │                    │           │
│  ┌──────▼────────┐  ┌──────▼───────┐  ┌──────▼───────┐  ┌─────────▼──────────┐ │
│  │  Compliance   │  │  Freight     │  │  Operations  │  │      Platform       │ │
│  │               │  │  Audit       │  │              │  │                     │ │
│  │  12-list      │  │              │  │  Kanban /    │  │  App Settings ·     │ │
│  │  sanctions    │  │  Carrier     │  │  Integration │  │  Feature Toggles ·  │ │
│  │  screening    │  │  invoice     │  │  Board · Test│  │  System Msgs ·      │ │
│  │  (OFAC + CSL) │  │  reconcile · │  │  Plans/Runs  │  │  FX Rates ·         │ │
│  │  Customs      │  │  D&D pre-    │  │              │  │  WebSocket ·        │ │
│  │  filing       │  │  audit       │  │              │  │  AI Agent           │ │
│  └───────────────┘  └──────────────┘  └──────────────┘  └─────────────────────┘ │
└───────────────────────────────────────────────────────────────────────────────┘
```

Three of these bounded contexts — **Document Distribution**, **PDF Rendering**, and **Contract
Management** — have been extracted into their own standalone services (§3, §8.1). Everything
else still lives in the monolith. Not redrawn into the box diagram above (a read-side view over
existing data, not a new owned domain): **Reports** (§8.14), a GP-by-trade-area aggregation
layer over `shipment_cost_lines`/`shipments`, reusing the Commercial/Shipments & Cargo domains'
own data rather than owning any of its own.

---

## 2. Tech Stack

| Layer | Technology | Version | Notes |
|---|---|---|---|
| Frontend framework | React | 18.2 | Functional components, hooks only |
| Frontend build | Vite | 5.2 | HMR in dev, ESBuild in prod |
| Styling | Inline styles | — | No CSS files; design token object `T` (`src/tokens.js`) |
| Charts | Recharts | 2.12 | Dashboard + Space Configs charts |
| Backend runtime | Node.js | ≥ 22.5 | Required for `node:sqlite` |
| Backend framework | Express | 4.18 | Monolith + all 3 microservices |
| Database | SQLite (`node:sqlite`) | built-in | `DatabaseSync` — sync API, no ORM; `PRAGMA foreign_keys=ON` |
| Real-time | `ws` | 8.21 | WebSocket server on shared HTTP; per-shipment subscription model (§8.7) |
| PDF generation | Puppeteer (`puppeteer-core`) | — | Isolated in the `pdf-render` microservice, not the monolith |
| Backend testing | Plain Node scripts (`fetch` against the running monolith, their own assert) | — | 176 files in `tests/` (168 in `npm test`, 8 in the per-service `test:*` scripts) and 11 in `services/*/tests/` (2026-12-21) |
| Frontend testing | Vitest + Testing Library | — | `npm run test:frontend`, 88 files (2026-12-21) |
| CI | GitHub Actions | — | `.github/workflows/ci.yml` — four parallel jobs: frontend tests (Vitest); backend (the monolith and all seven services started, `npm test`, then every service's suite and its monolith-side toggle — all seven since 2026-12-21, TKT-F13Z84 — then the build); Cypress in two jobs since 2026-12-21, each on its own runner and empty database, the specs shared by `scripts/cypress-shards.cjs` from `cypress/spec-timings.json` (every spec in exactly one job, the jobs about even), against the built app (`vite build` with NODE_ENV=production, served by `vite preview` with the same `/api` pipe as the dev server; on the CI replica the 50 specs took 9 min 43 s against it and 13 min 35 s against the dev server), its Run Cypress step limited to 17 of the job's 20 minutes so a run that hangs still uploads its screenshots |
| Containerization | Docker + Docker Compose | — | `Dockerfile` per process (monolith + 7 services), `docker-compose.yml` wires them together |
| Dev tooling | `concurrently` | 8.2 | Runs monolith + Vite + all 7 microservices in parallel (`npm run dev`) |

**Still true:** no TypeScript, no CSS framework, no ORM, no migration framework, no message
queue. **No longer true (as of this pass):** "no test framework" — both a backend and a frontend
suite now exist; "no containerization" — Docker artifacts exist for every process.

---

## 3. Process & Deployment Topology

### Development

```
Developer machine
│
├─ npm run dev  (via `concurrently`)
│  ├─ node server.js                              → :3001  (Express + Postgres/pglite + WebSocket)
│  ├─ vite                                         → :5173  (React dev server + HMR)
│  ├─ node services/document-distribution/server.js → :3002
│  ├─ node services/pdf-render/server.js            → :3003
│  ├─ node services/contract-management/server.js   → :3004
│  ├─ node services/mdm/server.js                    → :3005
│  ├─ node services/screening/server.js              → :3006
│  ├─ node services/kanban/server.js                 → :3007
│  └─ node services/customers/server.js              → :3008
│         │
│         └─ Vite forwards /api and /ws → :3001 (monolith only — the browser never talks
│            directly to any of the seven microservices). /api is a plain pipe
│            (vite.config.js "api-passthrough", 2026-10-10): Vite's own proxy hung on
│            large responses such as the 1.2 MB shipment list; /ws stays on Vite's proxy.
│
├─ pgdata/                             (monolith's own embedded pglite instance — its own
│                                        directory, DATABASE_URL unset; a real Postgres connection
│                                        string replaces it, ARCHITECTURE.md §13)
├─ services/document-distribution/pgdata/  (same pglite-or-Postgres shape, only holds live data
│                                            when the matching *_source setting is 'remote', §8.1)
├─ services/pdf-render/            (stateless — no database)
├─ services/contract-management/pgdata/
├─ services/mdm/pgdata/
├─ services/screening/pgdata/
├─ services/kanban/pgdata/
└─ services/customers/pgdata/
```

The monolith calls each microservice over plain HTTP, gated by a shared static secret per
service (`DISTRIBUTION_SERVICE_SECRET`, `PDF_RENDER_SERVICE_SECRET`, `CONTRACT_SERVICE_SECRET`,
`MDM_SERVICE_SECRET`, `SCREENING_SERVICE_SECRET`, `KANBAN_SERVICE_SECRET`,
`CUSTOMER_SERVICE_SECRET`) read via `lib/dockerSecret.js` (env var, or a `_FILE`-suffixed path
for Docker/Compose secrets).
Every monolith→service call follows the same shape: a short timeout (10s), and a clean `503` back
to the caller if the service is unreachable — never a hang, a 500, or a crash.

### Production build

```
vite build  →  dist/
                ├─ index.html
                └─ assets/  (hashed JS + CSS bundles)

NODE_ENV=production node server.js
  ├─ app.use(express.static('dist'))   → serves built frontend
  ├─ SPA fallback (all non-/api routes → index.html)
  ├─ app.use('/api/...')               → REST endpoints
  └─ WebSocketServer on same httpServer
```

`vite.config.js` gives Vite its `root` as the working directory with the drive letter in capitals. On Windows a lower-case
`c:\…` working directory (how a VS Code terminal opens) made every build fail with "[vite:html-inline-proxy] … No matching
HTML proxy module found" for index.html's inline `<style>`; it was first taken for an intermittent failure (found 2026-12-04).

### Docker / Compose

`docker-compose.yml` wires all 8 processes (monolith + 7 microservices) together, with the
service-to-service secrets passed as Compose secrets rather than plain env vars. Each process has
its own `Dockerfile`. Status (2026-09-21): **all eight images build and the whole compose stack has
been run for real** — every process boots on its embedded pglite database, the monolith's `/api/health`
reports all 7 services reachable, pdf-render renders a real PDF through its in-container Chromium, and the
monolith restarts after a hard kill and seeds fully. Nothing has run against a real Postgres or an
orchestrator, and the authenticated monolith-to-service calls (which only start once an
`app_settings.*_source` toggle is flipped) were not exercised. That first real build surfaced four
defects the untested drafts had hidden, all fixed: `.dockerignore` didn't exclude
`pgdata/` (the Dockerfiles' `COPY . .` would have baked the local database into the image); the
runtime image lacked `db/cargodesk.sample.db`, so `import-mdm-data.js` silently loaded **0 countries and
0 trade lanes**, leaving every derived lane empty; `lib/db.js`'s stale-lock check treated a hard-killed
container's lock as live (the server is always PID 1, so it found *itself* — with `restart:
unless-stopped` that is a permanent crash loop); and `npm ci` fails behind TLS-inspecting networks
(an optional extra-CA build-secret hook, now on every Dockerfile — see README). A fifth finding was a
security one: `seedTestFixtureAdmin()` (`claudeagent@localhost` with a password published in this repo)
was unconditional, so every image shipped a known-credential admin; it now returns immediately under
`NODE_ENV=production` (which the images set; CI and dev don't), and the break-glass default follows suit.
Still true: `seedAdmin()` creates the published `admin@cargodesk.com` / `admin123` unless `ADMIN_EMAIL` /
`ADMIN_PASSWORD` are set, so set them before exposing a container.

---

## 4. Frontend Architecture

### Module map

The frontend has grown to **127 JS/JSX files** (excluding tests) — nearly double the ~70 files
this doc last counted.

```
src/
├─ App.jsx                (4,082 lines)  Root: routing, nav, auth guards, role switcher, theme
├─ api.js                              All fetch wrappers — single source of truth
├─ tokens.js                           Design tokens T{}, theme, route helpers
├─ AuthContext.jsx                     createContext + useAuth() hook
├─ toast.js                            Pub-sub toast emitter
├─ version.js                          VERSION, CODENAME, CHANGELOG
├─ shipmentSections.js                 Shared config for the promoted shipment sub-pages —
│                                        closes the old "two hand-synced files" gap (§11, was M9)
├─ shipmentServicePages.js             Config for the generic/loading/VGM service sub-pages
├─ shipmentNavSequence.js              The shipment sidebar's tree as data (order, service rows,
│                                        group children), shared by the sidebar and the » bar (§8.45)
├─ cargoValueBus.js / servicesBus.js / saving.js / navigationGuard.js
│                                      Small pub-sub/utility modules (cargo-value recompute
│                                      notifications, unsaved-changes guard on nav, etc.)
│
├─ pages/                              28 top-level pages, plus 3 sub-directories
│   ├─ LoginPage.jsx / ForgotPasswordPage.jsx / ResetPasswordPage.jsx / LicensePage.jsx
│   ├─ LandingPage.jsx                 Home — clock, weather, fleet KPIs, currency converter
│   ├─ QuotesPage.jsx                  Quote list + New Quote modal + lifecycle detail (v0.69.0)
│   ├─ FreightAuditPage.jsx            Carrier invoice reconciliation (v0.69.0)
│   ├─ DashboardPage.jsx               Space-allocation consumption + Contract Consumption tabs
│   │                                  (the latter's charts live in components/dashboard/, §8.32)
│   ├─ SpaceConfigurationsPage.jsx / DashboardArchivePage.jsx
│   ├─ FinancialsPage.jsx              Financials hub (§8.25); GlExportPage.jsx and
│   │                                  CustomerStatementsPage.jsx sit under it (v0.91.9, §8.28)
│   ├─ KanbanPage.jsx                  Kanban board — Epic/Story/sub-task nesting, WIP limits
│   ├─ TestPlansPage.jsx / TestRunsPage.jsx / TestCasesPage.jsx / TestToolsPage.jsx
│   ├─ SchedulesPage.jsx / RateBenchmarkPage.jsx / TrackingPage.jsx / ReleasesPage.jsx
│   ├─ AppSettingsPage.jsx             Feature toggles, external APIs, user management
│   ├─ AboutPage.jsx / UserManualPage.jsx
│   │
│   ├─ shipments/  (23 files)          Promoted sub-pages replacing the old anchor-scroll
│   │                                  ShipmentDetailPage (see §8.9 — this resolved the old
│   │                                  "no shared source of truth for sections" debt)
│   │   ├─ ShipmentDetailPage.jsx (2,811 lines)   Now the Overview anchor page only
│   │   ├─ ShipmentFormPage.jsx                   New + edit form
│   │   ├─ ShipmentContainersPage.jsx / ShipmentPartiesPage.jsx / ShipmentSchedulesPage.jsx
│   │   ├─ ShipmentMilestonesPage.jsx / ShipmentConditionsPage.jsx / ShipmentHistoryPage.jsx
│   │   ├─ ShipmentCarrierBooking{Page,DetailsPage,ReviewPage}.jsx
│   │   ├─ ShipmentCustomsFiling{Page,DetailsPage,ReviewPage}.jsx
│   │   ├─ ShipmentAccounting{Costs,Invoices,Gp}Page.jsx
│   │   └─ GenericServicePage.jsx / LoadingServicePage.jsx / VgmServicePage.jsx
│   │
│   ├─ mdm/  (28 files)                Master data management CRUD pages
│   └─ org/  (3 files)                 Branches, Countries, Offices (organization structure)
│
├─ components/
│   ├─ primitives/  (15 files)         Btn, Modal, Form, Badge, Spinner, DatePicker, Pagination, …
│   ├─ shared/  (58 files)             PortCombobox, CarrierCombobox, CustomerCombobox,
│   │                                  CommodityCombobox, VesselCombobox, EntityHistoryModal,
│   │                                  FxRevaluationPanel / VatLiabilityPanel (Reports tabs), …
│   └─ dashboard/  (1 file)            ContractConsumptionCharts.jsx — bars, trend, Sankey (§8.32)
│
└─ utils/  (18 files)                  Pure, unit-tested logic kept out of the page components.
                                       Recent: contractConsumption.js (§8.32),
                                       spaceSuggestions.js (§8.31), reconcileChoices.js (§8.30),
                                       invoiceGenerator.js's resolveInvoiceTaxInfo (§8.29)
```

*(Every directory file count above re-measured 2026-09-29, test files excluded. The individual
file names listed are representative, not a full inventory.)*

### Routing

Still **hash-based** (`window.location.hash`), still no React Router — unchanged from the last
review. Sub-pages that need a parent+child shape (Accounting, Carrier Booking, Customs Filing)
use a two-segment hash (`shipments/:id/accounting/:child`); flat promoted sub-pages use one
segment (`shipments/:id/containers`). The mapping lives in `shipmentSections.js`, imported by
both `App.jsx` and every page that needs to build a link — this is the fix for the old "two
hand-synced files" debt (§11).

### State management

Still no global state library. The shape is unchanged in kind, larger in scope:

```
App.jsx
  │
  ├─ appSettings (object)          ← GET /api/settings on mount + nav-away reload
  ├─ shipments (array)             ← fetched once, patched locally on create/update
  │    (every write path that creates/updates a shipment — including quote conversion,
  │     §8.5 — must push the result into this array, or the detail page renders blank
  │     for a shipment the SPA doesn't yet know about; this bit a real bug during the
  │     Quoting feature's own CDP verification, since fixed)
  ├─ theme (isDark bool)           ← localStorage
  ├─ isEnabled(module) helper      ← gates nav items + renders a locked fallback page
  │
  └─ per-page local state via useState / useEffect
       └─ api.js fetch wrappers return plain JSON → setState
```

### Design token system

`T.surface`, `T.bg`, `T.text`, `T.accent`, `T.head`, `T.body`, `T.mono`, etc., all JavaScript
strings applied via `style={{ ... }}`, mutated in place by `applyTheme(isDark, horizon)`.

**`T` has two flavours since 2026-11-05** (step 2 of the Trade Horizon style check, approved mockup
https://claude.ai/code/artifact/ea0e96f7-7c88-4b82-9d67-bf6e8edb2fef). Classic is `DARK_THEME` /
`LIGHT_THEME`; Trade Horizon is `HZ_DARK_T` / `HZ_LIGHT_T`, the same keys filled from the HZ palette.
`App.jsx` computes `horizonPage` (a shipment's own pages, the Dashboard, and Home while it shows the
Command Center) in its render body and calls `applyTheme(isDark, horizonPage)` before anything below it
renders. The shared building blocks (Btn, Modal, the `Form.jsx` fields, DatePicker, the comboboxes,
Badge, Spinner, the toasts), every classic piece on that page, the top bar, the footer and the left nav
therefore draw in Trade Horizon there, and classic everywhere else; signed-out pages are always classic.
Rules that keep it working:

- **Opaque hex only.** Code appends alpha suffixes (`${T.border}55`), so HZ's translucent border and
  hover are pre-blended onto its surface in the HZ flavours.
- **Keys every flavour carries:** `hz` (primitives read it for shape: radius, weight, the bordered
  close button), `textFaint` (faint text; never `T.border` as text), `neutralBg`, `successText` /
  `infoText` / `purpleText` (pill text), `cardShadow`, `popoverShadow`, `backdrop`, `ring`. The classic
  values reproduce the old look exactly, so classic pages did not change.
- **Read `T` at render time.** A module-level style object freezes the flavour that was in `T` at load
  (classic dark), which is now wrong on every Trade Horizon page, not only in light mode. Make it a
  function, as for `HZ`.
- **One CSS rule.** Inline styles can't express `:focus`, so `applyTheme` injects one style element
  (`cd-field-style`): on `body.cd-hz`, an element with the `cd-field` class (`Form.jsx` `FIELD_CLASS`, on
  the fields and the combobox inputs) gets the cyan focus ring and a faint placeholder, from the CSS
  variables `--cd-accent`, `--cd-ring` and `--cd-faint`. Nothing else uses CSS variables.

#### Trade Horizon: a second, page-scoped token set with its own light theme (v0.91.3–v0.91.7)

The Dashboard, Command Center and the whole Shipment Details experience use a distinct visual
language, "Trade Horizon" — glass cards over a gradient ground. Its own `HZ` objects (below) do not
live in `src/tokens.js`; they are page-scoped so the rest of the app's classic look is untouched. The
shared pieces those pages also render follow through `T`'s Trade Horizon flavour (see above).
**The restyle reached every remaining Shipment Details sub-page in v0.91.7** ("Landfall") — Cargo
and History gained a stat strip above a real `<table>` (replacing Cargo's old sidebar tree),
Involved Offices flattened its 3-level office-card nesting to one card per side (Manager/Line
Agent inline, a Your Side/Read-only badge wired to §8.26's `myOfficeSide`), Export/Import Services
got the same Export=cyan/Import=violet treatment, and Shipping Instructions/Documents/Carrier
Booking (Details+Review)/Customs Filing (Details+Review) — forms and workflows rather than lists —
took a straight token migration in their existing layout. `SailingPickerModal` was the one
deliberate holdout, since it's shared with the New Shipment form (explicitly out of scope); since
`T`'s Trade Horizon flavour (2026-11-05) it draws in Trade Horizon on a shipment page and stays classic
on the New Shipment form, without any change of its own. The New/Edit Shipment form and the Shipments
list stay classic (decided again 2026-11-05).
It has its own token object, `HZ`, defined twice as `HZ_DARK` / `HZ_LIGHT`:

| Surface | Where the tokens live | Swap function |
|---|---|---|
| Shipment Details (and everything importing `shipmentDetailTheme.js`) | `src/pages/shipments/shipmentDetailTheme.js` | `applyHzTheme(dark)` |
| Dashboard | `src/pages/DashboardPage.jsx` (its own local `HZ`) | `applyDashboardHzTheme(dark)` |
| Command Center | module-level `let` palette in `CommandCenterView.jsx`, synced each render from `isDark`: dark uses its own values, light reads `T` (Trade Horizon light on that page since 2026-11-05) plus `LIGHT_STATUS` for its status colours | — |

Each swap function does `Object.assign(HZ, dark ? HZ_DARK : HZ_LIGHT)` — the same mutate-in-place
idiom as `T`/`applyTheme`, and for the same reason: components read `HZ.x` at render time, so
swapping the object's contents restyles everything on the next render without prop-drilling. All
three are called from `App.jsx` on mount and again from `toggleTheme`, driven by the single
`isDark` flag. Three constraints keep this working:

- **Anything captured at module load goes stale.** `HZ_LEGACY_THEME` (an adapter that lets
  classic-`T`-shaped components render inside a Trade Horizon page) and `HZ_FILTER_TOKENS` are
  therefore built with property *getters*, not copied values. `LegsTable`/`LegRow` take an optional
  `theme` prop and shadow `T` with it (`const T = theme;`) for the same reason.
- **Tinted pills need their own text tokens** (`goodPillText`, `infoPillText`, `violetPillText`,
  `chipText`) — a pale-tint pill that reads well in dark mode is unreadable in light if it reuses the
  dark palette's bright text colour. Light glass cards additionally need `boxShadow: HZ.cardShadow`
  (and `cardBlur`) to separate from a light background at all. Floating tooltips and popovers take
  `HZ.popoverShadow` instead — `cardShadow` is `"none"` in dark, so it cannot lift a popover there,
  and a hardcoded dark-mode `rgba(0,0,0,.45)` shadow is far too heavy on a light page. (An early
  light-theme pass left both on one tooltip as a duplicate `boxShadow` key, and the dark literal won.)
- **`position: fixed` inside a glass card is unreliable.** A `backdrop-filter` (also `filter` /
  `transform`) on any ancestor becomes the containing block for fixed descendants, so a dropdown
  positioned from `getBoundingClientRect()` viewport coordinates lands off-target. Such dropdowns
  must render through `createPortal(…, document.body)` and check both the trigger and the portaled
  list in their outside-click handler (`ColumnFilter`, `HsCodeCombobox`, `ContainerTypePickerModal`,
  `DatePicker`, `CustomerCombobox` since 2026-11-25). `CommodityCombobox`, `PortCombobox`, `CarrierCombobox`,
  `OfficeCombobox` and `ActionMenu` still use the non-portaled form — see M12.

---

## 5. Backend Architecture

### The monolith today: composition root, not a route dumping ground

`server.js` is **4,292 lines** as of v0.78.0 (remeasured for this pass — the doc's earlier
"3,529 lines" figure was accurate at the time it was taken but has since grown again as more
tables/migrations/`ctx` entries accumulated across releases; route *handling* itself still lives
almost entirely in `routes/*.js`, not back in this file — the growth is schema/startup/shared-
helper surface, the composition-root shape below is unchanged). `server.js`'s actual job today:

```
server.js  (4,292 lines)
│
├─ Imports & constants
├─ Database setup
│   ├─ DatabaseSync('./cargodesk.db')
│   ├─ 77 CREATE TABLE IF NOT EXISTS statements (§6)
│   ├─ ~100+ ALTER TABLE ADD COLUMN migrations (additive-only; SQLite has no
│   │   ADD COLUMN IF NOT EXISTS, so "duplicate column name" on every restart after
│   │   the first is expected and swallowed — anything else is a genuine failure,
│   │   surfaced via GET /api/health's migrations.failed count)
│   └─ 25 CREATE INDEX IF NOT EXISTS statements
│
├─ Startup routines
│   ├─ seedDefaultSettings() / seedDefaultAdmin()
│   ├─ backfillPortCountryCodes(), backfillCarrierBookings(), backfillSailingLegs(),
│   │   backfillTestItems() — one-time, idempotent, safe to re-run every restart (§14)
│   ├─ rebuildPortLanesMap()
│   └─ scheduleNextOfacSync() / scheduleNextCslSync()
│
├─ Shared runtime helpers, exposed to every route module via one `ctx` object:
│   uid(), ok()/err(), auth()/requireRole(), logEvent()/logEntityEvent(), getSettings(),
│   toUsd()/roundCents(), importContractRates(), createRateSnapshot(), syncShipmentFromLegs(),
│   screenShipmentById(), the ~13 auto-trigger functions (§14), callDistributionService(),
│   callPdfRenderService(), callContractService(), every map*() DTO function (lib/mappers.js),
│   and more — `ctx` is large (see `const ctx = { ... }` near the bottom of the file) and is the
│   actual "backend framework" every route module is written against.
│
├─ Express app
│   ├─ express.json({ limit: '25mb' })
│   ├─ cors()
│   └─ require('./routes/X')(app, ctx) — 25 calls, registering every route module (§7)
│
├─ WebSocket server
│   ├─ wss = new WebSocketServer({ server: httpServer })
│   ├─ shipmentSubs: Map<shipmentId, Set<ws>> — per-shipment subscription, not a blanket
│   │   broadcast-to-everyone model (§8.7 — this is a real change from the last review)
│   └─ connection handler (subscribe/unsubscribe messages, ping/pong heartbeat)
│
└─ httpServer.listen(3001)
```

### routes/ — 46 files, 15,905 lines

Each file is a factory function `module.exports = function xRoutes(app, ctx) { ... }`, called
once from `server.js` with the shared `ctx`. Ordered by size, re-measured in full on 2026-09-29
(`wc -l routes/*.js`). The previous table said 31 files and 10,057 lines: 15 files added by later
releases (Opportunities, Loop Codes, HS Codes, Charge Defaults, the carrier-integration epic,
v0.91.9's three finance files and others) were never added to it, and the listed files' own sizes
had grown by roughly half. Same failure mode the 2026-08-24 pass already corrected once — each
additive pass documented its own feature and never came back to this table.

```
routes/shipment-ops.js         2,055   Cost lines (incl. reconcile preview / import / reset /
                                        update-carrier-costs, §8.30; VAT treatment, §8.29),
                                        milestones, documents + Mark as Paid, container events,
                                        services
routes/shipments.js            2,002   Core shipment CRUD, legs, routing-term engine, list-page
                                        filters (v0.78.0), space_selection (§8.31), contract-change
                                        auto-import trigger (§8.30)
routes/mdm.js                  1,046   Ports, carriers, vessels, trade lanes, countries, commodities,
                                        linked ports + carrier agents (real pagination, v0.78.0)
routes/customers.js              887   Customer CRUD, contacts, identifiers, screening, documents
routes/contracts.js              816   Contract CRUD, matching, publish/withdraw, local/remote toggle
routes/auth.js                   798   Login, users, password reset, RBAC role management
routes/export.js                 659   CSV/Excel export (configurable field sets)
routes/edi.js                    599   Carrier booking EDI (request/response/confirm/supersede)
routes/reports.js                526   GP by Trade Area, Billing Performance, Invoice Collections
routes/quotes.js                 485   Quoting/RFQ lifecycle (v0.69.0), shared table system (§8.23)
routes/carrier-invoices.js       465   Freight Audit & Payment matching engine (v0.69.0)
routes/ai.js                     449   AI chat (tool-calling) + document extraction (v0.69.0)
routes/system.js                 440   Settings, system messages, contract-source toggle
routes/kanban.js                 393   Tickets, ticket links, Kanban projects/columns
routes/allocations.js            303   Space configuration CRUD (per-contract overlap rule), match
                                        (+ per-result contract info, §8.31), conflicts
routes/command-center.js         280   Command Center — Quality & Exception Management (§8.17)
routes/finance.js                270   Margin/GP aggregation + VAT Liability summary (§8.29)
routes/organization.js           230   Branches (incl. tax registration number), offices, org countries
routes/customs-filing.js         225   AES/EEI + ISF/AMS filing lifecycle
routes/opportunities.js          223   CRM pre-sales pipeline (§8.20)
routes/customer-statements.js    215   Consolidated Statement Billing (v0.91.9, §8.28)
routes/testcases.js              209   Test plans/runs/cases, ticket↔test-case links
routes/sanctions.js              182   OFAC SDN + CSL sync/import/entries (§8.4) — admin-only writes
routes/document-distribution.js  179   Proxy to the Document Distribution service
routes/loop-codes.js             159   Loop Codes registry + /resolve (§8.24)
routes/offices.js                148   Office CRUD + referencing-table delete guard;
                                       EMO/IMO resolve (§8.46)
routes/shipping-instructions.js  144   Shipping Instructions lifecycle (simulated SI/EDI)
routes/charge-default-setups.js  142   Charge Defaults setups (§8.27)
routes/hs-codes.js               116   HS Codes registry + typeahead + live EU lookup (§8.24)
routes/share.js                   99   Public read-only shipment-tracking share links
routes/admin-reset.js             97   Admin "Reset Demo Data" (§8.21)
routes/office-mail.js             96   Per-office SMTP settings
routes/document-templates.js      95   Document Template Editor (BL01 pilot)
routes/fx-revaluation.js          93   FX Revaluation report (v0.91.9, §8.28)
routes/carrier-integrations.js    86   Carrier API connectivity config (DCSA epic TKT-KG4E49)
routes/ais.js                     85   AIS listener status + manual controls
routes/scheduled-reports.js       82   Recurring emailed reports (TKT-IXAR9G)
routes/charge-codes.js            78   Charge code registry
routes/carrier-webhooks.js        63   Inbound carrier webhook receiver (DCSA async bookings)
routes/carrier-tracking.js        93   DCSA Track & Trace pull into container events (§8.34)
routes/dcsa-simulator.js          61   Carrier connection lookup + Test Tools → DCSA Carrier (§8.35)
routes/gl-account-mappings.js     61   GL Export's Charge Code + Type → GL Account mapping (§8.28)
routes/container-types.js         58   Container type registry (Equipment section)
routes/invoice-reason-codes.js    50   Invoice status override reason codes (Epic TKT-G11AHW)
routes/pack-types.js              46   Pack type definitions (cargo manifest tree)
routes/duty-rates.js              46   Duty rate chapters — HS-chapter flat-rate registry
routes/gl-export.js               24   GL Export run + batch history (thin; logic in lib/, §8.28)
```

### lib/ — shared, non-route modules

`ais-listener.js` (its own runtime lifecycle, §12), `mappers.js` (every `map*()` DTO function,
factored out for reuse across route modules; also exports `ISSUED_BILLING_DOC_SQL`, the one
definition of an "issued" billing document, §8.29), `pdf-signing.js` (cert lookup + cryptographic
signing — calls out to the PDF Render service for the actual rendering, §8.1; `verifySignedPdf` reads the signature
with `signatureOf`, to the length its DER header states, because `@signpdf`'s `extractSignature` trims a signature
whose last byte is 0x00, about 1 in 256, and the check then threw: 2026-12-03, TKT-8OAN90; the tests are its only user), `mailer.js`,
`rateLimit.js` (the `createRateLimiter` factory every route module's rate limiters are built
from), `shareToken.js`, `dockerSecret.js` (env var / Docker secret file resolution, shared by
every service-to-service auth check). Added since that list was written: `schema.js` (every
`CREATE TABLE` plus the incremental `ALTER TABLE` migrations), `db.js` (the pglite/Postgres
connection), `tableQuery.js` (§8.23), `charge-defaults.js` (§8.27), `gl-export.js` (§8.28), `routingLines.js` (§8.33),
`business-days.js`, `staticConfig.js`.

### Request lifecycle

Unchanged in shape from the last review — synchronous `DatabaseSync` access throughout, no
connection pool, no async query layer. What **has** changed: transactions now exist for
multi-statement writes that need them (§10, §11 — this resolves the old "no transactions" debt),
and 25 indexes now exist beyond primary keys (§11 — this resolves the old "no indexes" debt).

---

## 6. Data Model

**152 tables** in the monolith's own database (remeasured 2026-12-19 after validation_issues; 151 on 2026-12-13 with `grep -c "CREATE TABLE IF NOT EXISTS"
lib/schema.js`, after `reason_codes`; 150 after `allocation_weeks` and `allocation_own_routings`; 148 after `charge_codes`; 147 after `shipment_notify_recipients` and `booking_notices`; 145 after `shipment_put_backs`; 144 after the carrier connection errors' two; the count above this line had stayed at 132 through the carrier office tables of 2026-11-16), plus the
archive database's one (`archived_records`, §8.62), plus the
Contract Management service's own 4-table copy (`contracts`/`contract_legs`/`contract_rates`/`contract_routings`) when
`contract_source='remote'` (§8.1) — never both populated as the live source at once.

- **2026-12-19 (validation phase 5, dependants, §8.74):** +1 — `validation_issues` (id VI-…, record_type 'shipment', record_id,
  issue_key field:rule:leg, field, rule, page, message, cause JSON { kind, key, label, text, by, at }, cause_kind (the kind again,
  indexed for the bell, added by the audit of 0.91.24), raised_at, cleared_at, cleared_cause; one open row per problem by a partial
  unique index, cleared rows kept as the record; left out of the committed sample data).
- **2026-12-13 (steering on the shipment, §8.72):** +1 — `reason_codes` (code PK, label, functions JSON of steer_against |
  steer_without | space_skip, needs_note, sort, retired_at, created_at, updated_at, updated_by; ten seeded once on an empty
  table). New columns `shipments.steering_reason_code` (the code given against or without the steering; `steering_reason` keeps
  the words) and `shipments.steering_mode` ('' | 'unsteered': booked from the contract search after "Don't use the steering",
  holds no space configuration), `contract_rates.applies_to` ('' every container | reefer | dg; also in the Contract Management
  Service's copy).
- **2026-12-12 (space configuration, contract first, §8.71):** +2 — `allocation_weeks` (allocation_id FK cascade, week = the ISO
  Monday, teu; the planner's TEU per week) and `allocation_own_routings` (id ARTG-…, allocation_id FK cascade, pol, pod,
  created_by, created_at; routings added to one configuration only). New columns `allocations.overbook_mode` ('' | pct | teu),
  `overbook_value`, `week_reading` (period | week). A weekly configuration saved before was moved to `week_reading='week'` with
  its weeks planned at its old TEU (startup, once).
- **2026-12-09 (the Charge Codes list, §8.70):** +1 — `charge_codes` (code PK, name, sides both | BUY | SELL, grp, aliases JSON,
  retired_at, created_at, updated_at, updated_by; index `idx_charge_codes_name` on LOWER(name)). No new column: a cost line keeps
  its name in `shipment_cost_lines.charge_code`; off the list is worked out, not stored.
- **2026-12-08 (e-mails when the carrier answers a booking, §8.68):** +2 — `shipment_notify_recipients` (the addresses typed on a
  shipment: email, name, added_by; unique per shipment and lower-cased address) and `booking_notices` (one per carrier message
  e-mailed: edi_message_id UNIQUE, event, office_id, recipients JSON, cc, subject, document_id = the BC01 attached, status
  sending | sent | failed, error). New columns `office_mail_settings.booking_notify_enabled` (BOOLEAN, default FALSE) and
  `booking_notify_events` (TEXT: JSON list of the answers that send, '' = all).
- **2026-12-08 (splitting a shipment, §8.67):** +1 — `shipment_put_backs` (a part going back into the order's first shipment:
  part_id, into_id, container_ids, status amending | cancelling → done | declined | stuck, into_booking_status). New columns `shipments.split_from` (TEXT, the order's first
  shipment; NULL on it) and `split_part` (INTEGER, the part's number; NULL until split), index `idx_shipments_split_from`.
- **2026-12-06 (validation phase 2b, §8.64):** no new table. New column `shipments.contract_removed` (TEXT, JSON { contractId,
  contractRef, spaceId, reason route | dates | carrier | edit, detail, by, at }; NULL = none): why the contract came off while
  the shipment is Pending, the Contracts & Schedules banner (lib/contract-removed.js).
- **2026-11-26 (space holds, the user's e47f0c6, §8.63):** no new table. New columns: `allocations.hold_own_rule` (BOOLEAN),
  `hold_days`, `hold_cutoff_days` (INTEGER; NULL = CargoDesk's 5 and 7), `hold_action` ('release' | 'flag');
  `shipments.space_hold_allocation_id`, `space_taken_at`, `space_hold_outcome` ('' | 'released' | 'flagged'), `space_hold_ended_at`.
- **2026-12-02 (carrier connection errors and the archive, §8.62):** +2 — `carrier_call_errors` (one row per failed carrier call,
  under its reference CE-XXXXXX; moved to the archive database after 90 days) and `carrier_connection_health` (each connection's
  state). New column `carrier_bookings.carrier_event_time` (the newest carrier notification applied; an older one is ignored). The
  archive database (`ARCHIVE_DATABASE_URL`, else an embedded pglite in `pgdata-archive/`) holds `archived_records` (kind, record_id,
  created_at, archived_at, data JSON; append-only).
- **2026-11-27 (the CarrierBooking API Hub and the CMA CGM connector, §8.60):** +2 — `cma_sim_bookings` and `cma_sim_config`
  (the demo CMA CGM). New columns: `carrier_integrations.auth_type` ('header' | 'oauth2'), `token_url`, `client_id`,
  `client_secret`, `oauth_scopes`, `oauth_client_auth` ('basic' | 'post'), `api_key_header`, `api_key` (secrets write-only);
  `shipments.carrier_extensions` and `containers.carrier_extensions` (TEXT, JSON by extension name; '' = none);
  `edi_messages.carrier_payload` (TEXT, what a carrier with its own API received or answered; NULL for a DCSA carrier) and
  `carrier_format`. `containers.dg_details` gains `netWeightKg` (no column change).
- **2026-11-24 (the carrier booking fixes and the send audit, §8.59):** no new table. New columns:
  - `containers.dg_details`: JSON text, a dangerous goods container's DCSA facts (`lib/dangerous-goods.js`); '' = nothing
    stated.
  - `carrier_bookings.carrier_task`: JSON `{ type, sourceId }` of the export side's open task over the carrier's answer;
    '' = none.
  - `carrier_bookings.drift`: JSON, what changed since the request the carrier holds (L3); '' = not checked.
  - `dcsa_sim_bookings.prev_request_json`: the demo carrier's booking before an amendment (L5).
  - `carrier_bookings.confirmed_teu` (REAL, 2026-11-25): the TEU the carrier confirmed when it confirmed fewer containers
    than asked (L4); NULL = all of it. Space counts the smaller of this and the containers' TEU.
  - `shipment_legs.pol_customer_id` / `pol_customer_name` / `pod_customer_id` / `pod_customer_name` (TEXT, 2026-11-25):
    "Pick up at" / "Deliver at", the customer at a carrier's door when it isn't the shipper or the consignee (P2); '' =
    the shipper / consignee.
  - `carrier_bookings.drift_baseline` (TEXT, 2026-11-25): JSON `{ messageId, format, at, body }`, the request as built at the
    first "changed since sent" check of a request sent by an older version of the message (`REQUEST_FORMAT`); '' = none.
  - `shipment_schedules.routing_reference` (TEXT, 2026-11-25): the carrier's routing reference of a sailing picked from its
    Commercial Schedules (F2), sent as the booking's `routingReference`; '' = none.
  - `containers.is_shipper_owned` (BOOLEAN) and `tare_weight_kg` (REAL), `is_non_operating_reefer` (BOOLEAN), `reefer_settings`
    (TEXT, JSON, `lib/reefer-settings.js`; '' = none) — 2026-11-25, F3/F4: a shipper-owned container and its tare, a reefer
    shipped as a dry box, an operating reefer's settings beyond its set point.
  - `contracts.signed_by_branch_id` / `signed_by_name` (TEXT, 2026-11-25, F1; also in the Contract Management service's
    copy): the legal entity that signed the contract with the carrier (DCSA's service contract owner); '' = the booking agent's.
  - `shipments.booking_request_options` gains `equipmentSubstitution`, `arrivalFrom`/`arrivalTo`, `purchaseOrders { shipper,
    consignee }`, `eblPlatform`/`eblPlatformId` (JSON keys, no new column).
- **2026-11-23 (the booking request's transport document, §8.58):** no new table; column `shipments.booking_request_options`
  (JSON text: the transport document type, the number of B/Ls, the place of issue, partial loading and customs
  references stated for the DCSA booking; NULL = nothing stated).
- **2026-11-22 (reference data loaded by the server itself, §8.57):** +1, `reference_data_loads` (per dataset: the file's
  version, the keys it held, rows added, mode auto/full).
- **2026-11-20 (haulage stops and facilities, §8.56):** +3, `facilities`, `haulage_stops`, `haulage_stop_times`; columns
  `shipment_haulage_records.own_stops`, `.truck_plate`, `.gate_moved` and `shipment_haulage_waypoints.migrated_stop_id`
  (the waypoints are no longer written; their routes are gone).

- **2026-11-10, later (the carrier's Master B/L as sent to the forwarder, §8.49):** +2, `master_bl_custody`,
  `master_bl_custody_events`.
- **2026-11-10 (House B/L terms and conditions, §8.48):** +1, `bl_terms`; columns `offices.bl_terms_default`,
  `transport_documents.terms_id`.
- **2026-10-29 (the House B/L audit's fixes and the shipper's DG contact, §8.44):** columns only, still 129 tables.
  - `transport_documents`: `on_board_notation_date`, `on_board_notation_at`, `on_board_notation_by`, `extra_clauses`
    (JSON list), `approval_status`, `approval_document_id`, `approval_sent_to`, `approval_sent_at`, `approval_sent_by`,
    `approval_emailed`, `approval_answered_at`, `approval_answered_by`, `approval_comment`;
  - `customers` (and the customer service's copy): `dg_emergency_contact`, `dg_emergency_phone`,
    `dg_emergency_provider`, `dg_emergency_reference`;
  - `app_settings`: the `dg_compliance_*` keys are no longer seeded (rows already there are left, unread).
- **2026-10-28 (the remaining DCSA phases, §8.43):** +3 — `arrival_notices`, `port_call_events` and the built-in carrier's
  `dcsa_sim_arrival_notices`. Columns added:
  - `containers`: `iso_equipment_code` (ISO 6346), `seals` (JSON DCSA Seals `[{ number, source }]`; `seal_number` stays
    the first one); the size CHECK allows `'45'`;
  - `container_type_definitions`: `iso_code` (and a seeded 45HC row, L5G1);
  - `transport_documents` (Master): `amendment_payload`, `amendment_requested_at`, `amendment_requested_by`;
  - `dcsa_sim_transport_documents`: `amended_status`, `amendment_json`.
- **2026-10-28 (DCSA phases 4–6, §8.42):** +5 — `vgm_declarations`, `carrier_events`, and the built-in carrier's
  `dcsa_sim_transport_documents`, `dcsa_sim_events` and `dcsa_sim_vessel_calls`. Columns added:
  - `transport_documents` (Master B/L rows, `role='MASTER'`): `carrier_code`, `shipping_instructions_reference`,
    `amended_status`, `carrier_feedback`, `is_mock`, `carrier_state_at`, `draft_count`, `approved_at`, `approved_by`;
  - `container_events`: `dcsa_event_type`, `dcsa_event_code`, `event_classifier`, `empty_indicator`, `un_location_code`;
  - `milestone_templates` and `shipment_milestones`: `dcsa_events`;
  - `shipping_instructions.transport_document_reference`, `shipment_documents.vgm_declaration_id`,
    `dcsa_sim_shipping_instructions.prev_request_json`.
- **2026-10-27 (the DCSA message review, §8.41):** +2 — `dcsa_sim_shipping_instructions` and
  `dcsa_sim_vgm_declarations` (the built-in carrier's side of SI and VGM). Columns added:
  `shipping_instructions.carrier_code`, `carrier_state`, `carrier_updated_state`, `carrier_feedback`,
  `carrier_state_at` and `is_mock`.
- **2026-10-24 (House B/L, the remaining gaps, §8.40):** columns only, still 119 tables.
  `offices.hbl_prefix`, `hbl_next_seq`, `hbl_seq_year` (the number series); `shipments.bl_number_source`,
  `bl_to_order`; `transport_documents.number_source`, `to_order_mode`, `originals_count`, `copies_count`,
  `with_charges`, `amendment_reason`, `telex_notice_ticket_id`; `containers.dg_un_number`,
  `dg_proper_shipping_name`.
- **2026-10-21, later (House B/L, §8.40):** +4 — `transport_documents`, `transport_document_events`,
  `ebl_surrender_requests`, `ebl_sim_documents`. Columns added: `containers.number_of_packages`,
  `package_code`, `package_description` and `branches.scac`.
- **2026-10-21 (remeasured with `grep -c "CREATE TABLE IF NOT EXISTS" lib/schema.js`):** a net +9 since
  2026-09-29, checked against git.
  - Ten added: `allocation_routings` (§8.33), `dcsa_sim_bookings` (§8.35), `booking_escalations`,
    `booking_escalation_steps`, `lane_steerings`, `lane_steering_options` (§8.36), `spot_offers`,
    `spot_offer_lines`, `margin_rules` and `dcsa_sim_spot_offers` (§8.38).
  - One dropped: `carrier_eadapter_configs` (eAdapter retired, §8.35).
  - Where to book (§8.39) added columns only: `allocations.space_basis`, `lane_steerings.note` and
    the six `shipments.steering_*` columns.
- **History of the figure:**
  - **106 on 2026-09-29.** +4 since v0.91.8, all from v0.91.9 (§8.28): `gl_account_mappings`,
    `gl_export_batches`, `customer_statements`, `customer_statement_lines`. v0.91.10 added columns
    only: `branches.tax_registration_number`, `shipment_cost_lines.vat_treatment` (§8.29) and
    `shipments.space_selection` (§8.31). v0.91.9 also added `gl_exported_at`/`gl_export_batch_id`
    to `shipment_documents` and `shipment_cost_lines`, and
    `paid_amount_original`/`paid_currency`/`paid_exchange_rate` to `shipment_documents`.
  - **102 on 2026-09-25 (v0.91.8).** Its +4: `charge_code_sides` (§8.26, v0.91.7) and
    `charge_default_setups`/`charge_default_lines`/`shipment_charge_defaults_applied` (§8.27, v0.91.8).
  - **98 on 2026-09-19 (v0.91.5).**
  - **77 on 2026-08-25**, +1 for `opportunities` (§8.20). Before that, this doc gave 35–54,
    inconsistently.

### Domain groupings (representative, not exhaustive — see server.js for the authoritative list)

```
PRE-BOOKING
───────────
opportunities                              (New→Qualified→Converted/Lost, §8.20 — precedes and
    └── converted_quote_id → quotes         converts into a Quote, no line-item child table)
quotes ──── quote_lines                    (Draft→Sent→Accepted/Declined/Expired→Converted)
    └── converted_shipment_id → shipments  (set only once, on conversion)

SHIPMENTS & CARGO
─────────────────
shipments ──┬── shipment_legs               (multimodal leg records)
            ├── containers ──┬── container_events    (Empty Pickup → … → Empty Return)
            │                └── container_packages   (cargo manifest tree — pallets/boxes/crates)
            ├── shipment_parties             (Flexible Party Model — shipper/consignee/notify/
            │                                 principal + 11 additional roles, e.g. Forwarder,
            │                                 Customs Broker (Export/Import), NVOCC — §8.15)
            ├── shipment_carrier_offices     (the carrier's booking, import and billing offices
            │                                 picked for it, a copy — §8.53)
            ├── shipment_services ──┬── shipment_loading_plan_lines   (planned date per container)
            │                       ├── shipment_haulage_records      (driver, truck, cost per container)
            │                       └── haulage_stops ── haulage_stop_times  (Pickup/Delivery: the
            │                                 trucker's stops, times per container — §8.56)
            ├── shipment_cost_lines          (BUY/SELL, accrued→actualized→posted state machine)
            ├── shipment_milestones          (per-step timeline, soft out-of-order warning)
            ├── shipment_documents           (generated + signed PDFs, readiness tracking)
            ├── shipment_schedules           (applied sailings)
            ├── shipment_events / entity_events   (two-table audit strategy, §10)
            ├── shipment_messages            (threaded notes)
            ├── shipment_screenings          (sanctions-screening results)
            ├── shipment_edit_locks          (first-come-first-served whole-shipment edit lock,
            │                                 one row per currently-locked shipment, §8.22)
            ├── edi_messages / carrier_bookings / carrier_booking_archive   (carrier_bookings.channel 'email' = booked by e-mail, §8.77)
            │                                (booking request/response log + supersede history)
            └── booking_escalations ── booking_escalation_steps
                                             (a rejected/changed/unanswered booking's handling, §8.36)
            (shipments.steering_* = whether its contract followed the Lane Steering, §8.39)

FREIGHT AUDIT & PAYMENT
───────────────────────
carrier_invoices ──── carrier_invoice_lines  (reconciled against accrued cost lines / contract
                                               rates / an independent D&D pre-audit; the invoice
                                               records the carrier office that issued it, §8.53)

CUSTOMS
───────
customs_filings                              (AES/EEI export, ISF/AMS import)

COMMERCIAL
──────────
contracts ──┬── contract_legs
            ├── contract_rates
            └── contract_routings                    (named multi-routing per contract)
allocations ──┬── allocation_routings                (space configurations on contract routing
              │                                       lines; TEU per period or per ISO week, §8.33,
              │                                       §8.39)
              ├── allocation_weeks                    (the ISO-week planner's TEU per week, §8.71)
              └── allocation_own_routings             (routings added to one configuration, §8.71)
lane_steerings ── lane_steering_options              (the carrier order per trade lane, read by
                                                      Where to book and escalations, §8.36, §8.39)
spot_offers ── spot_offer_lines · margin_rules       (SPOT rates, §8.38)

COMPLIANCE
──────────
sanctions_entries ──── sanctions_syncs        (OFAC SDN + 11 more Consolidated Screening List
                                                sources, one generic `source` column, §8.4)

MASTER DATA
───────────
carriers · vessels · port_locations ── linked_ports
regions ── countries ── country_trade_lanes · trade_lanes ── allocations
commodities · charge_code_definitions · pack_type_definitions
carrier_offices ──┬── carrier_office_coverage     (a line agent's profile, one agency × one carrier, with
                   │                                 tax_number and desks — §8.77; port or country × export/import ×
                   │                                 booking / import office / billing; a port
                   │                                 beats its country, per role — §8.53)
                   └── carrier_office_hours         (working-hours rows, day-grouped)
carrier_account_numbers · carrier_profile_settings  (our customer number at the carrier per legal
                                                      entity, the code list name — §8.53; book_by_email — §8.77)
facilities                                          (terminals from the SMDG Terminal Code List, depots by
                                                      hand; a haulage stop's place — §8.56; the list is
                                                      downloaded once on the first start — §8.57)
reference_data_loads                                (what the server loaded from data/ per dataset — §8.57)
(carrier_agents / carrier_agent_locations / carrier_agent_schedule_rows: the Line Agents until
 2026-11-16, moved to carrier offices once and no longer created; kept as they were where present)

CUSTOMERS / ORGANIZATION
────────────────────────
customers ──┬── customer_contacts
            ├── customer_identifiers
            ├── customer_documents
            ├── customer_roles
            └── customer_screenings
customers.is_nvocc / fmc_number            (§8.15 — flags a customer eligible for the NVOCC
                                             party role above, carries its FMC/license number)
branches · offices · office_mail_settings · org_countries · org_signing_certs

OPERATIONS
──────────
tickets ──── ticket_links            (Kanban; Epic→Story→sub-task nesting)
kb_projects ── kb_versions · kb_columns
test_items ──── test_case_links      (dedicated test-case repository)

PLATFORM
────────
users · app_settings · system_messages · system_email_settings
user_scope_items · user_offices
admin_events

MASTER DATA REGISTRIES (added v0.90.1 / v0.91.5 — see §8.24)
─────────────────────────────────────────────────────────────
loop_codes ──── loop_code_ports         (a carrier's named service loop and its ordered rotation;
                                          each stop carries direction 'EB'|'WB'; port_unlocode
                                          REFERENCES port_locations directly)
hs_codes                                (curated HS-6 registry; hs_chapter is a *soft* link to
                                          duty_rate_chapters — same 2-digit shape, no FK)

OFFICE-SIDE PERMISSIONS (added v0.91.7 — see §8.26)
────────────────────────────────────────────────────
charge_code_sides                       (charge_code → 'Export'|'Import'; backs both the cost-line
                                          read filter and, since v0.91.8, its write gate — a code
                                          with no row is "shared," never gated)

VALIDATION ISSUES (added 2026-12-19 — see §8.74)
────────────────────────────────────────────────
validation_issues                       (a shipment's problems under today's rules, kept with
                                          what caused them: raised and cleared in the
                                          background when something it relies on changes)

REASON CODES (added 2026-12-13 — see §8.72)
───────────────────────────────────────────
reason_codes                            (the reasons given against or without the steering,
                                          or for skipping a space configuration; each code
                                          says where it can be picked)

THE CHARGE CODES LIST (added 2026-12-09 — see §8.70)
─────────────────────────────────────────────────────
charge_codes                            (code → name, sides, group, aliases; every cost line
                                          names its charge from it; lines store the name)

CHARGE DEFAULTS (added v0.91.8 — see §8.27)
─────────────────────────────────────────────
charge_default_setups ──── charge_default_lines   (a predefined BUY/SELL charge bundle, scoped by
                                                     optional principal_id/movement_type + a
                                                     Region/Country/Location/Global dimension per
                                                     side; copied into shipment_cost_lines,
                                                     source='principal_default', on first match)
shipment_charge_defaults_applied        (shipment_id PRIMARY KEY, ON DELETE CASCADE — idempotency
                                          marker claimed atomically via INSERT ... ON CONFLICT DO
                                          NOTHING RETURNING, not a SELECT-then-INSERT check)

FINANCIAL INTEGRATION (added v0.91.9 — see §8.28)
──────────────────────────────────────────────────
gl_account_mappings                     (charge_code + type BUY/SELL → GL account,
                                          UNIQUE(charge_code, type); the AR/AP/Unmapped control
                                          accounts are app_settings keys, not rows here)
gl_export_batches                       (one row per export run, never deleted; exported
                                          shipment_documents / shipment_cost_lines rows carry
                                          gl_exported_at + gl_export_batch_id)
customer_statements ──── customer_statement_lines
                                        (one billing document across several shipments for one
                                          customer; lines are soft-referenced snapshots —
                                          shipment_id / cost_line_id plain TEXT, no FK)

COLUMNS ADDED IN v0.91.10 (§8.29, §8.31)
─────────────────────────────────────────────────────────
branches.tax_registration_number        (the supplier's VAT number per legal entity; the
                                          customer's lives in customer_identifiers, type VAT)
shipment_cost_lines.vat_treatment       ('standard'|'zero_rated'|'reverse_charge'|'exempt';
                                          vat_rate now applies to BUY lines too)
shipments.space_selection               (''|'suggested'|'direct'|'overbooked' — how the space
                                          configuration was picked in the contract picker)
```

### ID format

Unchanged convention — `uid()` generates 6 upper-hex characters, prefixed by entity type
(`SHP-`, `CTR-`, `CL-`, `QT-`/`QTL-`, `CINV-`/`CINL-`, `CUS-`, `TKT-`, `EDI-`, `CEV-`, …). New
prefix as of v0.85.0: `OPP-` (opportunities, §8.20). v0.91.8: `CDS-`/`CDL-` (charge default
setups/lines, §8.27). v0.91.9: `GAM-` (GL account mappings), `GLB-` (GL export batches), `STMT-`
(customer statements) and `CSL-` (customer statement lines). Note that `CSL-` was already in use as
the id prefix of Consolidated Screening List rows in `sanctions_entries` (§8.4), whose sync deletes
`WHERE id LIKE 'CSL-%'`. The two share nothing but the prefix — the sync's delete is scoped to
`sanctions_entries`, so there is no collision today — but a grep or a future cross-table cleanup
keyed on the prefix alone would conflate them.

---

## 7. API Layer

Route counts are no longer usefully summarized as a flat table the way the last review did it —
with 25 separate route modules (§5), the file list above **is** the resource-group breakdown.
Every endpoint still returns `{ data }` on success (via the shared `ok()` helper) or `{ error }`
on failure (via `err()`).

### Naming inconsistency (still true)

Cost-line routes are still split between shipment-scoped (`/api/shipments/:id/cost-lines`) and
line-scoped (`/api/cost-lines/:id`). Not fixed in this pass; low priority, cosmetic.

### Cross-service proxying

Three route modules exist specifically to proxy the monolith's own `/api/*` surface to a
standalone microservice when a settings toggle says to: `routes/document-distribution.js`
(always remote — that service has no "local" mode), `routes/contracts.js` (branches on
`contract_source`, §8.1), and `lib/pdf-signing.js` (not a route module, but the same pattern —
`renderHtmlToPdf()` calls the PDF Render service internally, transparent to every caller).

---

## 8. Key Subsystems

### 8.1 Standalone Microservices

Three pieces of the monolith have been extracted into their own Express processes for reasons
unrelated to the toggle pattern below (retry/failure isolation, a heavy bursty operation, or
proving the pattern out); five more followed the pattern itself, one per session, as a deliberate
five-cut plan (Contract Management → MDM → Screening → Kanban/Testing → Customer/Organization) —
the last of which (Epic 5, v0.84.0) completes both this extraction plan and the separate 5-epic
Organization Model roadmap begun at v0.56.0:

| Service | Port | Extracted because | Data ownership |
|---|---|---|---|
| **Document Distribution** (`services/document-distribution/`, v0.64.0) | 3002 | Outbound document delivery (email/webhook) has its own retry/failure profile, distinct from request/response HTTP | Postgres (Phase 0 of the Postgres migration, §13 — `pg` when `DATABASE_URL` is set, embedded `@electric-sql/pglite` otherwise; was SQLite before this) — webhook configs, delivery attempts |
| **PDF Render** (`services/pdf-render/`, v0.65.1) | 3003 | The heaviest, most bursty thing the monolith did per-request (a full headless-Chromium launch) — see §12 for the full reasoning | Stateless — no database at all |
| **Contract Management** (`services/contract-management/`, v0.68.0) | 3004 | First real "toggle between local and remote" extraction — proves the pattern before Epic 5 (Customer/Organization) needs it | Postgres (Phase 4 of the Postgres migration, §13 — `pg` when `DATABASE_URL` is set, embedded `@electric-sql/pglite` otherwise; was SQLite before this), a straight port of `contracts`/`contract_legs`/`contract_rates`/`contract_routings` |
| **MDM** (`services/mdm/`, v0.80.0) | 3005 | Second "toggle between local and remote" extraction, following the sequencing proposed in `documentation/splitting-mdm-first.html` — the lowest-blast-radius domain (no request-path involvement, no outbound FK from any of its tables into shipments/customers/users) | Postgres (Phase 5 of the Postgres migration, §13 — `pg` when `DATABASE_URL` is set, embedded `@electric-sql/pglite` otherwise; was SQLite before this, the last microservice to migrate): `carriers`/`vessels`/`port_locations`/`linked_ports`/`trade_lanes`/`country_trade_lanes`/`regions`/`countries`/`commodities`/`carrier_agents`/`carrier_agent_locations`/`carrier_agent_schedule_rows` |
| **Screening** (`services/screening/`, v0.81.0) | 3006 | Third "toggle between local and remote" extraction — externally-sourced denylist data, zero outbound FK, read via name-match not JOIN (`documentation/splitting-sanctions-next.html`) | Postgres (Phase 1 of the Postgres migration, §13 — `pg` when `DATABASE_URL` is set, embedded `@electric-sql/pglite` otherwise; was SQLite before this): `sanctions_entries`/`sanctions_syncs`, plus a small local `settings` table for its own auto-sync schedule (no admin UI for it yet — see below) |
| **Kanban/Testing** (`services/kanban/`, v0.82.0) | 3007 | Fourth "toggle between local and remote" extraction — a feature the roadmap expects to eventually go away entirely (`documentation/splitting-kanban-out.html`), so keeping its schema fully separable now avoids leftovers later | Postgres (Phase 3 of the Postgres migration, §13 — `pg` when `DATABASE_URL` is set, embedded `@electric-sql/pglite` otherwise; was SQLite before this): `tickets`/`ticket_links`/`test_items`/`test_case_links`/`kb_projects`/`kb_versions`/`kb_columns` |
| **Customer/Organization** (`services/customers/`, v0.84.0) | 3008 | Fifth and final "toggle between local and remote" extraction, and the last story of the 5-epic Organization Model roadmap begun at v0.56.0 — deliberately sequenced last, after the data model had fully settled | Postgres (Phase 2 of the Postgres migration, §13 — `pg` when `DATABASE_URL` is set, embedded `@electric-sql/pglite` otherwise; was SQLite before this): `customers`/`customer_identifiers`/`customer_contacts`/`customer_screenings`. `customer_documents` and `customer_roles` are deliberately excluded — see the Customer-specific notes below |

All five of Contract Management, MDM, Screening, Kanban/Testing, and Customer/Organization share
the same shape, and unlike the other two extracted services, **the monolith's own local tables are
never deleted or bypassed** by any of them — `app_settings.contract_source`/`mdm_source`/
`screening_source`/`kanban_source`/`customer_source` (`'local'` default, or `'remote'`) are
per-request toggles read via `getSettings()`. Every place that touches contract data —
`routes/contracts.js`'s own endpoints, `routes/allocations.js`'s match logic, `server.js`'s
`createRateSnapshot`/`importContractRates`, `routes/carrier-invoices.js`'s matching engine —
branches on `contract_source`; every place that touches MDM data — `routes/mdm.js`'s own
endpoints, `server.js`'s `rebuildPortLanesMap`/`portCountryMap` in-memory caches (these two MUST
stay in-process caches regardless of source, since they're read synchronously on every shipment
mapped — see below), `resolveCarrierAgent`, `routes/contracts.js`'s `linkedPortPairsJson()`, and
`lib/ais-listener.js`'s vessel-write/port-coords-read paths — branches on `mdm_source`; every place
that touches sanctions data — `routes/sanctions.js`'s own endpoints, `server.js`'s
`loadSanctionsIndex`/`syncOfacSdn`/`syncConsolidatedScreeningList`/the two auto-sync schedulers —
branches on `screening_source`; every place that touches Kanban/Testing data —
`routes/kanban.js`'s and `routes/testcases.js`'s own endpoints, `server.js`'s
`ensureOpsTicket`/`runOpsAutomationSweep` — branches on `kanban_source`; every place that touches
customer data — `routes/customers.js`'s own endpoints, `server.js`'s shared `getCustomerRow`/
`getCustomerScreeningResult`/`resolveCustomerGroup` helpers (consumed by `routes/shipments.js`,
`routes/edi.js`, `routes/shipment-ops.js`, `routes/finance.js`, `routes/mdm.js`,
`routes/reports.js` — see below) — branches on `customer_source`. Flipping any of the five is a
one-way cutover lever (§13's design doc covers why this isn't a live bidirectional sync), not
something to flip back and forth casually in production. A CLI migration script per service
(`scripts/migrate-contracts-to-service.js`, `scripts/migrate-mdm-to-service.js`,
`scripts/migrate-sanctions-to-service.js`, `scripts/migrate-kanban-to-service.js`,
`scripts/migrate-customers-to-service.js`) moves existing local data across; nothing does this
automatically.

**Screening-specific notes**: `sanctionsMap` (server.js) is read as a pure in-memory lookup on
every shipment/customer screen — a hot path — so it MUST stay an in-process cache regardless of
`screening_source`, same rule as MDM's port-lane cache above. In remote mode,
`loadSanctionsIndex()` rebuilds it from one bulk `GET /internal/sanctions/entries/export` call;
the manual "Sync Now"/"Sync CSL Now" actions POST to the service then immediately reload the
cache locally (so they still give synchronous feedback), while the two auto-sync schedulers
(`scheduleNextOfacSync`/`scheduleNextCslSync`) retask themselves into a plain 15-minute
cache-refresh poll instead of their local-mode "is a sync due" math — the Screening Service now
owns firing the actual sync, on its own schedule, independent of the monolith's process lifetime.
**Real pre-existing bug found and fixed during this extraction**: `loadSanctionsIndex()` used to
reassign the module-level `sanctionsMap` variable (`sanctionsMap = new Map()`) rather than mutate
it in place — any consumer that had captured a reference before a reload (`routes/customers.js`'s
`screenCustomer`, destructured from `ctx` once at module-load time) silently never saw a later
sync. Fixed to `sanctionsMap.clear()` + refill, verified with a dedicated regression test.

**MDM-specific notes**: `portLanesMap`/`portCountryMap` are read on the hot shipment-mapping path
(`mapShipment`, `matchesScopeItem`), so in `remote` mode they're rebuilt from one bulk
`GET /internal/port-lanes-index`/`/internal/port-country-map` call at boot and at the same
mutation-trigger points as today — never a live per-request fetch. `lib/ais-listener.js`'s
`handleShipStaticData` (vessel upsert on every `ShipStaticData` frame) fire-and-forgets a
`POST /internal/vessels/upsert` in remote mode rather than awaiting it, matching this module's own
"never block on network I/O, never throw past its boundary" rule; `getPortCoords` (read inside the
hot per-frame `PositionReport` loop) returns `null` on a remote-mode cache miss for that one frame
while a background bulk fetch repopulates the cache, rather than ever blocking the socket.
`resolveCarrierAgent`'s remote branch calls the MDM Service's own
`GET /internal/carrier-agents/resolve` (which does its own linked-port fallback server-side, since
it owns both `carrier_agents` and `linked_ports`) and then does one local
`SELECT company_name FROM customers` to attach the name — the service owns no `customers` table.

> **Superseded 2026-11-16 by carrier offices (§8.53).** Everything below about Carrier Agents and Line Agents is
> history: the carrier's offices are their own records on the carrier's profile, and the Carrier Agents page, routes
> and the Line Agent party roles are gone.

**Carrier Agents restructured (header + locations, not one-row-per-port)**: `carrier_agents` was
originally `UNIQUE(carrier_code, port_unlocode)` — exactly one port per row, so covering several
locations with the same agent meant several independent rows with no shared identity. It's now a
pure header (`carrier_code` x `agent_customer_id`, `UNIQUE(carrier_code, agent_customer_id)`) with
a new child `carrier_agent_locations` table — each row is EITHER a specific UN/LOCODE OR a whole
country (`location_type` CHECK constraint), so one Line Agent config can cover several ports and/or
entire countries at once ("a Line Agent in Spain can also handle the shipment in Andorra" is one
header with an ES row and an AD row). A guarded, one-time create-copy-swap migration
(`rebuildCarrierAgentsLocations`, mirrored identically in both the monolith and the MDM Service,
since both own an independent copy of this schema) groups every pre-existing row by
`(carrier_code, agent_customer_id)` into one header with one location each — lossless for
carrier/agent/location, with only a differing note across grouped rows unable to all survive (the
header keeps the first). **A real gotcha hit during this migration**: SQLite's `ALTER TABLE ...
RENAME TO` silently rewrites any OTHER table's foreign-key reference that points at the renamed
table — since `carrier_agent_locations` is created (with an FK to `carrier_agents(id)`) by the flat
migrations array *before* this guarded rebuild runs, renaming `carrier_agents` to a scratch name
mid-rebuild left `carrier_agent_locations`'s FK dangling at the about-to-be-dropped scratch table.
Fixed by dropping and recreating `carrier_agent_locations` fresh inside the same guarded rebuild,
after the real `carrier_agents` table exists again.
`resolveCarrierAgent`/the MDM Service's `/internal/carrier-agents/resolve` both now try a direct
UN/LOCODE match first, then fall back to the port's own country before finally trying linked
ports — so a shipment can resolve its Line Agent through a country-level config even when no
UN/LOCODE was ever configured directly for that port. Redundancy is enforced both ways: adding a
UN/LOCODE already covered by an existing country-level row on the same header is rejected outright
(nothing to discard, since it was never saved); adding a country that makes existing UN/LOCODE
rows on the same header redundant auto-discards them and logs each discard to `entity_events`
(`entity_type='carrier_agent_location'`, `event_type='DISCARDED_REDUNDANT'`) — never a silent
removal. A separate check rejects any location (UN/LOCODE or country) already claimed by a
*different* header for the same carrier, so at most one Line Agent ever owns a given location per
carrier. The header-create route wraps the header insert and its first location insert in one
transaction — an earlier version left an orphaned, location-less header behind whenever the
location insert failed, caught live during verification and fixed.
**Named, accepted gap**: 11 secondary read sites beyond these (`routes/reports.js`,
`allocations.js`'s own linked-port matching, `shipment-ops.js`, `command-center.js`,
`customers.js`, `export.js`, `organization.js`, `system.js`, `ais.js` (Simulator), plus
`scripts/checkdb.js`) still read MDM tables directly from the monolith's local schema regardless
of `mdm_source` — mostly read-only display JOINs where staleness post-cutover is cosmetic, not
data loss, but flagged rather than silently chased. **3 more sites found in this same class by a
2026-09-02 audit pass — `resolveInvoiceThresholds()`/`linkedPortCodes()` in `server.js`, and
`routes/shipments.js`'s own `resolveSeaPorts()` (plus a second, independently-duplicated copy in
`routes/export.js`, found while fixing it) — were fixed the next day**, live-verified (see the
Shipment-Domain Gap & Dead-Code Audit Log below); back down to the original 11 still open. Don't
flip `mdm_source=remote` in an environment exercising Reports/Export/Command Center/the AIS
Simulator until those are closed too.

**Carrier Agents — Working Schedule and Capabilities added on top of the header+locations
restructure above** (same session, direct follow-up feedback): a new child
`carrier_agent_schedule_rows` table (`carrier_agent_id`, `days` JSON array, `start_time`,
`end_time`, `sort_order`) records a header's working hours as however many day-grouped rows an
operator configures (e.g. "Mon–Tue 09:00–18:00" / "Wed, Fri 09:00–13:00" / "Thu 09:00–19:00") —
mirrored identically in both the monolith and the MDM Service, same as every other Carrier Agents
table. A day can only belong to one row at a time; the frontend enforces this by clearing a
clicked day from every other row in the same table the instant it's toggled on a new one, rather
than validating after the fact. New `carrier_agents.capabilities` column (`TEXT DEFAULT '[]'`,
same JSON-array-on-a-flat-column idiom `contract.imdg_classes` already established) holds a
checklist of service capabilities (road/rail/barge haulage, warehousing, CY storage, customs
clearance, documentation, port agency, fumigation, empty equipment) — not yet cross-checked
against anything; it exists so a future pass can validate an assigned Line Agent actually
supports the carrier's haulage arrangement on a given leg before a booking is sent, catching a
carrier rejection or forced rebooking before it happens rather than after.
**UI consolidation, per explicit design-pattern correction**: this MDM page's own Add/Edit modal
was pushed through three shapes before landing — inline per-row page controls, then a split
across several modals — before direct feedback settled on one rule this codebase's other MDM
pages already followed and this one had briefly deviated from: a search/maintenance page's own
Edit modal touches only the entity's direct fields, with row-by-row sub-resource configuration
(locations, schedule, capabilities) living inside that single modal as tabs, never on the page
itself or spread across separate dialogs. The final shape is one Add modal and one Edit modal,
each with four tabs — Coverage (Locations sub-tab + the new Working Schedule sub-tab),
Capabilities, Notes, and a read-only Address & Contact tab that live-reads the linked customer's
`GET /internal/customers/:id`/contacts rather than duplicating that data onto `carrier_agents`.
`carrier_agent_schedule_rows` was added straight into the flat migrations array (a plain
`CREATE TABLE IF NOT EXISTS`, no guarded rebuild needed) and was never at risk from the RENAME
gotcha above — that only bites a table whose FK exists *before* `rebuildCarrierAgentsLocations`
runs its one-time rename, and that guard had already fired (and won't fire again) on any database
that already carries the post-restructure header+locations shape. Worth remembering for any
*future* child table added onto `carrier_agents` on a database that still predates the original
restructure, though — the same drop-and-recreate-after-the-rename fix `carrier_agent_locations`
needed would apply again.

**Line Agent resolution can now return several candidates, not just guess at one** (added
v0.89.0, direct follow-up): `resolveCarrierAgent(carrierCode, portUnlocode)` tries a direct
UN/LOCODE match, then the port's own country, then falls back through every linked port in turn —
the first two tiers are exclusivity-enforced at write time (only one `carrier_agents` header can
claim a given port or country per carrier), so they can only ever produce 0 or 1 result. Genuine
ambiguity can only come from the linked-ports tier: `linked_ports` has no constraint stopping one
port from being linked to several others, so if two or more of a port's linked ports each have
their own independent, valid agent for the same carrier, the old code silently returned whichever
one happened to come first in an unordered SQL scan. New `resolveCarrierAgentCandidates(carrierCode,
portUnlocode)` returns every tied candidate instead of guessing (each tagged with `matched_via`,
the actual port that produced it); `resolveCarrierAgent` is now a one-line wrapper —
`candidates[0] || null` — so its two pre-existing callers (`routes/shipments.js`,
`routes/quotes.js`'s own small duplicate of `maybeAssignLineAgents`) needed no signature change for
the common, unambiguous case. Both copies of `maybeAssignLineAgents` now only auto-assign when
`candidates.length === 1`; a 2+ side is deliberately left unassigned rather than guessed, exactly
matching this app's existing "no match = leave it unfilled" behavior, just for a different reason.
The MDM Service's own `/internal/carrier-agents/resolve` gained a parallel `all=1` query flag
returning an array instead of one row, kept in exact parity with the monolith's local logic per
this carrier-agent feature's own established convention of mirroring the two implementations.
**Chosen UX deliberately mirrors the existing Pending-Contract-Revalidation pattern, not the
Contract-Mismatch one**: `ShipmentHeaderBar.jsx` shows only a dismissible-elsewhere badge (new
`GET /api/shipments/:id/line-agent-candidates`, read-only, only reports a side that's still
unfilled AND has 2+ candidates) rather than forcing an inline blocking modal — an unresolved Line
Agent already behaves exactly like a shipment with none registered at all, so there's nothing to
force. The actual picker (`LineAgentCandidatesModal`, `AdditionalPartiesPanel.jsx`) lives on the
Parties & Offices page with its own independent re-detection (no shared state with the header,
same split Pending Revalidation already established) and resolves a pick through the
**already-existing** `POST /api/shipments/:id/parties` — picking a candidate is exactly the same
operation as manually adding that party, so no new write endpoint was needed.

**Kanban/Testing-specific notes**: unlike the caches above, there is nothing to keep warm here —
tickets/test items are read fresh per request in both modes, so flipping `kanban_source` takes
effect immediately with no rebuild step (`PUT /api/settings/kanban-source` does nothing but write
the setting and log the change). The Kanban Service owns no `users` table, so every route that
used to `LEFT JOIN users` for `assignee_name` (`TICKET_JOIN`/`TEST_ITEM_JOIN`) instead returns a
raw `assigneeId` in remote mode; a new shared `resolveAssigneeNames(rows)` (`server.js`, exported
via ctx) batch-resolves the name/initial locally afterward, mirroring `routes/shipments.js`'s own
`resolveSeaPorts()` batch-`IN` pattern — the response shape is identical to local mode either way,
so the frontend needed zero changes. `ensureOpsTicket()`'s dedupe-on-`(sourceType, sourceId)`
check was a plain check-then-insert in the monolith — a narrow race under concurrent sweeps that
was never worth fixing there (the ops-automation sweep runs on one hourly timer, not genuinely
concurrent with itself). The Kanban Service's own schema adds a real
`UNIQUE(source_type, source_id)` constraint on `tickets` that the monolith's table never had,
backing a new atomic `POST /internal/tickets/ensure` (`INSERT OR IGNORE`) — remote mode closes the
race outright rather than porting the old behavior; local mode is unchanged. `ensureOpsTicket()`
and `runOpsAutomationSweep()` both became `async` to support the remote branch, which rippled into
three call sites: the startup call, the hourly `setInterval` (both now swallow a rejection via
`.catch()` rather than letting it become an unhandled rejection), and the dev-only
`POST /api/test/run-ops-automation-sweep` trigger route, whose own before/after ticket-count check
now branches on `kanban_source` too (counting via `GET /internal/tickets` in remote mode instead
of a local `SELECT COUNT(*)`). Story↔TestCase links (`test_case_links`) needed no special
treatment at all — `tickets` and `test_items` move to the same service together, so the live JOIN
between them (`GET /internal/test-items/:id/story-links`, `GET /internal/tickets/:id/tested-by`)
stays entirely server-side there exactly like it does in the monolith today. The Command Center's
`TicketAlertCard` (`CommandCenterView.jsx`) needed no change either — it already calls
`api.tickets.list()` over HTTP through the monolith's own `/api/tickets`, which is now a thin
proxy in remote mode rather than a direct table read, but the response shape it consumes is
unchanged.

**Customer/Organization-specific notes**: the largest and riskiest of the five cuts, for two
reasons that aren't just "more tables." **The screening write/match split** — sanctions
screening's MATCH decision (`screenCustomer()`, `routes/customers.js`) can never move into the
Customer Service: it depends on the in-memory `sanctionsMap` cache, itself sourced from the
already-extracted Screening Service, so a customer's screening is a genuinely split read/write
domain, not a clean lift. `screenCustomer()` stays in `routes/customers.js`, unchanged position,
still matching locally against `sanctionsMap` — only the already-decided result's WRITE branches
on `customer_source` (local keeps the existing `INSERT ... ON CONFLICT DO UPDATE`; remote calls a
new `PUT /internal/customers/:id/screening`, a write-only upsert). The override route
(`POST .../screening/override`) has no `sanctionsMap` dependency and runs fully server-side either
way. The read side — `screenShipmentById`'s own per-party customer-level cross-reference check —
is backed by a new `getCustomerScreeningResult(id)` helper (local: direct query; remote:
`GET /internal/customers/:id/screening`). **The `screenShipmentById` async ripple** — becoming
`async` (a caller can't know `customer_source` in advance) touched every call site across
`server.js` (`rescreenActiveShipments`), `routes/customers.js` (`rescreenShipmentsForCustomer`,
`POST`/`PUT /api/customers`, `POST .../screen`), `routes/shipments.js` (`maybeRescreen` and its 3
`shipment_parties` CRUD call sites, the create/update routes), `routes/quotes.js` (quote
conversion), `routes/shipment-ops.js` (`POST .../screen`), and `routes/sanctions.js` (the OFAC/CSL
sync routes' own re-screen sweep) — each converted and directly verified against the real code
rather than assumed from the plan.

One shared `getCustomerRow(id)` helper (`server.js`) backs every credit-hold/over-limit read site
across `routes/customers.js` (4 sites), `routes/shipments.js`'s create-time soft warning,
`routes/edi.js`'s booking-request hard block, and `routes/shipment-ops.js`'s
`findCreditHold`/`findOverLimitBlock` — one remote shape, not many independently-drifting ones.
`resolveCustomerGroup` became `async`, with a remote branch calling the service's own
`GET /internal/customers/:id/group` (does the whole root-then-descendants walk server-side,
root-first — `routes/finance.js`'s `rootOf()` depends on that exact order). Since `rootOf()` is
called synchronously inside a `.map()`, `GET /api/margin/summary` pre-warms a cache via one
`Promise.all` up front rather than trying to make `rootOf()` itself async in place.
`routes/mdm.js`'s `attachAgentNames()` — a local-only `customers` lookup to attach a Line Agent's
name, harmless while customers only ever lived in the monolith, a real gap once `customer_source`
can be remote independently of `mdm_source` — now batches through `callCustomerService`'s own
`ids=` filter, the one place two extracted services genuinely interact (covered by a dedicated
combined `mdm_source=remote` + `customer_source=remote` test). `routes/reports.js`'s
billing-performance and invoice-collections reports both batch every referenced customer's
`creditTermsDays`/`invoiceDeadlineDays` into one call via a shared `getCustTermsMap()` helper
instead of the N-per-row query `invoice-collections` was previously doing.

**`customer_documents` stays local-only, deliberately, regardless of `customer_source`** —
uploaded file bytes live on disk under `UPLOADS_DIR`, outside SQLite, and no cross-service blob
storage exists anywhere in this codebase (none of the prior four extractions needed one either).
The one nuance this doesn't fully dodge: the document routes' existence-check guard used to read
the local `customers` table directly, which would wrongly 404 an upload for a customer created
*after* a remote cutover — fixed by routing just that one check through `getCustomerRow`; file
write, the DB row, and download are all untouched. **`customer_roles` is excluded from the toggle
entirely** — confirmed dead (zero readers, zero writers anywhere in the codebase; role membership
is fully derived live via `CUSTOMER_ROLE_USAGE_SQL`, a UNION over `shipments`/`shipment_parties`,
which stay permanently monolith-owned either way and need no toggle branch at all). The UNION has no order, so every
reader sorts a customer's roles in the vocabulary's order (`inRoleOrder` in routes/customers.js: Shipper, Consignee, Notify
Party, Principal, then the additional party roles; TKT-57BVA1, 2026-12-21; before it the Customers list redrew its role pills
in a new order from one load to the next).

**`PRAGMA foreign_keys=ON`** — `customers.parent_customer_id`'s `ON DELETE SET NULL` is a real,
enforced FK in the monolith (`server.js` sets this pragma globally; `node:sqlite`'s own
`DatabaseSync` defaults it off). `services/customers/server.js` explicitly sets both
`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;` in its own schema block, or deleting a parent
in remote mode would leave dangling pointers instead of nulling them — a correctness hazard for
both `resolveCustomerGroup`'s walk and the cycle-detection guard on save. (The Kanban Service's own
schema declares `ON DELETE CASCADE` on two columns but never sets this pragma — a pre-existing gap
there, not this cut's job to fix, but deliberately not copied here.)

**Two real bugs found and fixed while implementing this cut, neither specific to the toggle
pattern itself**: `screenCustomer()` was reading the customer row directly from the local table
even in remote mode — a customer created after cutover would silently never get screened at all,
the exact blind spot a compliance feature can't afford; fixed by routing that read through
`getCustomerRow` too, which also closed two gaps Stage 2 had left explicitly open (`POST`/
`PUT /api/customers`'s remote branches now actually call `screenCustomer` instead of skipping it).
Separately, `routes/customers.js` used `getCustomerRow` throughout the file but had never actually
destructured it from `ctx` — a `ReferenceError` that crashed the entire monolith process the
moment a remote-mode credit-hold-release request exercised that code path, found via a full crash
reproduction with a captured stack trace before being fixed.

**Named, accepted gap, unchanged by this cut**: `DELETE /api/customers/:id`'s own reference guard
only ever checked `carrier_agents.agent_customer_id` — and since `carrier_agents` itself moved to
the MDM Service at v0.80.0, that check already silently does nothing once `mdm_source='remote'`, a
pre-existing bug predating this extraction. It doesn't check `shipments`/`shipment_parties`/
`credit_overrides`/`contracts.named_account_id`/other customers' `parent_customer_id` either —
also pre-existing, also not widened or fixed as a side effect of this pass.

**Also surfaced during this cut's own verification, not caused by its code**: `npm test`'s 53-file
chain is `&&`-chained (see `package.json`'s `test` script), so the first file with a non-zero exit
silently stops everything after it — `carrier-booking.test.js`'s 5 PDF-Render-service-dependent
failures (present long before this session) had been doing exactly that the entire time. Every
"full backend chain green" claim in this document's own changelog history was, in practice, only
ever re-confirming the first handful of files in the chain; the real per-stage signal always came
from directly running the individually relevant test files, which remains sound. Starting the
three services that happened to be unavailable this session (PDF Render, Document Distribution,
Contract Management — all work correctly in this environment) let the chain run to completion for
the first time, confirming this is a real, disclosed gap in the test-runner script itself — logged
here for a future pass, not fixed as a side effect of this cut.

**System Health now actually reflects a microservice architecture.** `HealthModal.jsx`'s checks
predated most of the extractions above and only ever probed the monolith itself plus two external
APIs (FX, Weather) — none of the 7 standalone services (Document Distribution, PDF Render,
Contract Management, MDM, Screening, Kanban/Testing, Customer) appeared anywhere in it, despite
each being a real, independently-deployable process this app depends on. `GET /api/health`
(`routes/system.js`) now server-side-probes every service's own unauthenticated `GET /health` in
parallel (2.5s timeout each, `Promise.all`) and folds the results into a new `services` field on
its response, plus a new `ais` field sourced from `getAisListenerStatus()` (a free, in-memory read
— `lib/ais-listener.js`'s persistent outbound WebSocket has no request/response health endpoint of
its own to probe). Both are server-aggregated rather than fetched directly by the browser because
this app runs no CORS middleware — a page origin on :5173 can't reach a service on :3002-:3008
directly. `HealthModal.jsx` reads both new fields off the same `/api/health` call its own "API
Server" row already made, rendering a new "Microservices" category (one row per service) and an
AIS row under "External" — no second round trip. Also widened the Internal category to cover a
few more real feature APIs that had no row at all (Quotes, Opportunities, Integration Board,
Sanctions Screening).

### 8.2 Quoting / RFQ (added v0.69.0)

```
quotes (Draft → Sent → Accepted | Declined | Expired → Converted)
  └── quote_lines[]  (the customer-facing SELL price — independent of any contract rate)

Pricing reference: GET /api/contracts/match (unchanged, reused as-is) — lets the person building
a quote pull a contract's own rates as a starting point, then adjust for margin before saving.
The quote's own lines are what gets quoted; the contract rate is never silently substituted.

Conversion (POST /api/quotes/:id/convert, Accepted only):
  1. INSERT shipments — only the columns the quote actually has values for; every other
     column (etd, vessel, booking_ref, …) falls back to its own table-level DEFAULT, same as
     an omitted field on a direct POST /api/shipments would.
  2. maybeAssignLineAgents(), then importContractRates() if the quote carried a contractId —
     same BUY-side path a direct shipment creation already uses, unchanged.
  3. Each quote_line becomes a new SELL-side shipment_cost_line, source='quote' — kept
     independent of whatever the live contract rate says, since the quoted price commonly
     already includes a margin.
  4. screenShipmentById() — a quote-converted shipment gets the same silent compliance
     screening a directly-created one would.
  5. Response includes the full mapped shipment object, not just its id — the frontend's
     local `shipments` array (§4) needs the real record before it can navigate to a detail
     page the SPA doesn't otherwise know about yet.

An hourly sweep (expireStaleQuotes(), mirrors expireStaleContracts()) flips a Sent quote whose
valid_until has passed to Expired.
```

### 8.3 Freight Audit & Payment (added v0.69.0)

```
A carrier's own submitted invoice (carrier_invoices/carrier_invoice_lines) is reconciled
against what was actually agreed — NOT the same thing as shipment_cost_lines' own
accrued→actualized→posted maturity (that tracks CargoDesk's own estimate; this validates an
external document against it).

Matching priority per line:
  1. An already-accrued BUY cost line for the same charge code (what was actually quoted/
     booked at the time) — preferred over the live contract rate, which can have moved since.
  2. The live contract rate (via the same contract_source-aware helper §8.1 describes).
  3. For Detention/Demurrage lines specifically: independently computed from the container's
     own free-time window (containers.origin_free_time_days/dest_free_time_days +
     container_events timeline) — the D&D pre-audit — checked BEFORE ever comparing to what
     the carrier billed.

variance = amount - expected; flagged 'variance' (vs. 'matched') beyond a configurable
tolerance (app_settings.fap_variance_tolerance_pct, default 2%). Approving a matched line
actualizes the existing cost line in place; approving an unmatched line creates a new one
directly as actualized, source='carrier_invoice'.
```

### 8.4 Compliance Screening — OFAC SDN + Consolidated Screening List

Extended in v0.69.0 from OFAC-SDN-only to the full US Consolidated Screening List (12 source
lists total — OFAC's SDN plus 11 more: BIS Denied/Entity/Unverified/Military End User lists,
State Dept ITAR Debarred + Nonproliferation Sanctions, and 5 more OFAC-family lists).
`sanctions_entries.source`/`sanctions_syncs.source` were already fully generic columns before
this — the extension was purely a new sync function (`syncConsolidatedScreeningList()`,
structurally mirroring the pre-existing `syncOfacSdn()`), not a schema change. Screening logic,
hit display, and the override flow are all unchanged — they already threaded `source` through
generically.

### 8.5 Operational Accounting (Cost Lines)

Unchanged in shape from the last review — `importContractRates()` still turns contract rates into
BUY cost lines (aggregate or split-per-container), `source='contract'` lines are replaced on
recalculate while `source='manual'` lines are always preserved. New `source` values since the
last review: `'quote'` (§8.2) and `'carrier_invoice'` (§8.3). New states beyond the original
`contract`/`manual` split: an `accrued → actualized → posted` status lifecycle per line (a
posted line is locked; corrections are new adjusting lines, never rewrites) with a computed
variance (`actual - accrued`) once a line is actualized.

**Updated 2026-09-29 (v0.91.10).** The "`contract` lines are replaced, `manual` lines preserved"
rule above is no longer how contract costs are applied. Every import, reset and carrier-rate update
now goes through one reconciliation engine that decides per charge code what may be replaced, and
leaves posted, actualized, invoiced and non-contract lines alone; a Central contract's costs are also
imported automatically, once per contract. See §8.30. Two more `source` values exist:
`'principal_default'` (§8.27, shown as a **CCD** badge — "Charge Cost Default" on hover) and
`'adjustment'`. VAT now applies to BUY lines as well as SELL, with a per-line `vat_treatment` — see
§8.29.

### 8.6 Space Configurations & TEU Accounting (deepened v0.85.0 — Space Consumption Split)

An `allocations` row's TEU consumption is now split three ways, not one flat number. Before this
pass, `loadConsumedTeuMap()` (`routes/allocations.js`) summed every linked shipment's TEU with
zero regard for the state of its carrier booking — a `Created` (not-yet-sent) booking, one still
`Pending` a carrier reply, and a genuinely `Confirmed` one all counted identically.

```
loadTeuBuckets()  (routes/allocations.js, renamed from loadConsumedTeuMap)
  LEFT JOIN carrier_bookings cb ON cb.shipment_id = s.id
  GROUP BY s.allocation_id, cb.status
  →  Map<allocationId, { confirmedTEU, pendingTEU, rejectedTEU, awaitingCarrierTEU, notBookedTEU }>

Bucket rule:
  Confirmed                              → confirmedTEU   (deducts: remainingTEU = allocated − confirmed)
  Created | Pending | no booking row yet → pendingTEU     (informational only), split (2026-11-06, §8.47) into
      Pending (sent, no carrier answer)  →   awaitingCarrierTEU
      Created | no booking row yet       →   notBookedTEU    (the two always add up to pendingTEU)
  Rejected                               → rejectedTEU    (own visible segment, informational only)
  Cancelled                              → excluded entirely (no live demand left)
```

The deducting bucket is keyed on `carrier_bookings.status` specifically, not `last_response_status`.
Since DCSA-everywhere phase 1 (2026-10-11) only the carrier confirms a booking — its DCSA `CONFIRMED`
(a real carrier, or the built-in demo carrier) sets `status = 'Confirmed'` in `applyCarrierState`; the
operator's own Confirm click (`PATCH .../carrier-booking/confirm`, the v0.35.0 design this paragraph
used to describe) was retired.
All four call sites that used to spread `consumedTEU`/`remainingTEU` (`GET`/`POST`/
`PUT /api/allocations`, `GET /api/allocations/match`) now spread the three buckets plus the
recomputed `remainingTEU`. Zero schema migration — every column involved was already a plain
TEXT field with no CHECK constraint.

New shared `src/components/shared/ConsumptionBar.jsx` (a 3-segment stacked div, not a chart
library) renders this everywhere the split needs to appear —
`SpaceConfigurationsPage.jsx`'s table row and its Linked Shipments modal, `ShipmentFormPage.jsx`'s Contract Picker
card (Contracts & Schedules' own space panel draws a four-segment bar of its own since 2026-11-06, §8.47), and (client-side bucketed the same way, since that page never reads the allocation's own
fields) `DashboardPage.jsx`'s Overview KPIs/chart and Contract Consumption tab. When demand
exceeds capacity the three segments compress proportionally rather than overflowing past 100%,
with a small "+N over" caption naming the real gap instead of hiding it.

`DashboardPage.jsx` — the page literally titled "Consumption Dashboard" — is a deliberately
**separate** client-side computation from `loadTeuBuckets()`, not a consumer of it: it re-derives
TEU totals from `rangeShipments`+`containers`, scoped to a selectable date range — a genuinely
different question ("how much moved in this window") from the allocation's own live, unscoped
state. *(Corrected 2026-09-29: this paragraph used to say the Dashboard matched shipments to
allocations by its own carrier/route/contract heuristic, `allocContractMatch`. That heuristic was
removed by the 2026-09 Space Configuration spec's gap #1; every Dashboard figure that concerns
allocated space now follows the shipment's own `allocationId`, the same link `loadTeuBuckets()`
uses. The Contract Consumption tab's last holdout — its weekly trend, which still keyed off the
shipment's own `contractId` — moved to `allocationId` too, see §8.32.)* Both now apply the identical Confirmed/Pending/Rejected bucket rule (keyed off
`shipment.bookingStatus`, already present on every shipment row via the existing
`LEFT JOIN carrier_bookings` in `GET /api/shipments`) independently, so the two pages agree on
what each color means even though their underlying scoping intentionally differs. A third,
still-independent figure — `DashboardPage.jsx`'s Carrier Volumes tab — is explicitly **not**
bucketed this way: it's a raw all-status freight-volume metric by design, unrelated to allocated
space, and was confirmed out of scope for this pass.

**Two rules changed 2026-09-29 (v0.91.10):**

- **A space configuration is unique per contract record, not per lane.** `checkOverlap()`
  (server.js) used to reject any second configuration for the same carrier + POL + POD + overlapping
  period, whatever its contract. It now also matches on `contract_id`, so two contract records (for
  example two references under one contract number) can each hold space on the same lane and
  period. The reason is commercial: a space configuration is the quantity committed with the
  carrier on one contract. The Space Configurations form already treated a different-contract
  overlap as a warning; only the server rejected it. The error now reads "This contract already has
  a space configuration for …".
- **In the contract picker, pending bookings count against space.** "Available" there is
  `allocated − confirmed − pending`, not `allocated − confirmed` (§8.31). The goal is to prevent
  overbooking while replies are outstanding. `loadTeuBuckets()`'s own `remainingTEU` is unchanged
  (confirmed only), because other screens read it; the picker and the Dashboard's Contract
  Consumption tab (§8.32) apply the stricter figure themselves.

**Weekly space (2026-10-21, §8.39).** A configuration can hold its TEU per ISO week instead of per
period (`space_basis`). Its buckets, badge and free space are then the ETD's week's; see §8.39.

### 8.7 WebSocket — per-shipment subscription, not blanket broadcast

This is a genuine change from the last review, which described a single `broadcast(type,
payload)` reaching every connected client. The actual model:

```
shipmentSubs: Map<shipmentId, Set<WebSocket>>   (server.js, shared via ctx)

Client subscribes to one specific shipment (sent while its detail page is open); server adds
the socket to that shipment's Set. Any route module can push to just that shipment's viewers:

  broadcastMessage(shipmentId, payload)     → { type: "new_message", ... }        (server.js)
  recomputeSpaceBadge(shipmentId)           → { type: "space_badge_update", ... } (server.js)
  broadcastEditLockChange(shipmentId, ...)  → { type: "edit_lock_changed", ... }  (server.js, §8.22)
  routes/edi.js's own broadcast(id, frame)  → { type: "new_edi_message", ... } /
                                               { type: "booking_status_changed", ... }

A client not viewing that shipment never receives its updates — this scales with concurrently
open shipment-detail pages, not with total data volume.
```

### 8.8 Feature Toggles (App Settings)

Same `app_settings` key-value shape as before. Grown substantially in count — every new
subsystem in this document added its own settings (`fap_variance_tolerance_pct`,
`api_csl_enabled`/`api_csl_interval_*`, `contract_source`, `ai_agent_enabled`/`ai_endpoint`/
`ai_model`/`ai_api_key`, `gp_target_pct` (§8.14, blank by default — one flat global target, same
simplification `fap_variance_tolerance_pct` already made), and more) — no longer enumerable as a
short table the way the last review did it. `isEnabled(module)` in `App.jsx` still reads from
`appSettings` state the same way.

### 8.9 Authentication & RBAC (extended v0.85.0 — idle-timeout auto-logout)

The role hierarchy has grown from 3 roles to 5: `VALID_ROLES = ["admin", "operator", "occ_bk",
"trade_manager", "viewer"]` (`server.js`). `occ_bk` and `trade_manager` are newer, narrower roles
— most route-level `requireRole([...])` guards now list a specific subset (e.g.
`["admin","operator","occ_bk"]` for most day-to-day writes) rather than a single linear rank
check. A user can hold multiple roles (`users.roles`, JSON array); `primaryRoleSV()` picks the
highest-ranked one where a single role is needed. JWT mechanics (8-hour token, `cargodesk_token`
in `localStorage`, `auth()` middleware) are unchanged.

**Restoring a session when the app opens (2026-12-03, found by the sanity test of the whole app).** A stored token is
checked with `GET /api/auth/me` on mount, through `restoreSession` (`src/utils/sessionRestore.js`). Only an answer that
refuses the session signs out (`sessionRefused`: a 4xx other than 408/429 — an expired or revoked token's 401, a gone or
inactive account's 404). No answer, a 5xx (a 502 from Vite's proxy while the server was busy syncing the screening lists
at startup was the case found), 408 or 429 keeps the token and asks again after 1, 2, 4 and 8 s behind the loading
screen ("Reaching the server…"), then every 15 s behind the existing "Cannot reach the API server" screen; the first
answer that settles it wins, so the app opens by itself, on the address it was opened at, once the server answers. Before,
ANY failure deleted the token. The server's side of the same rule: `auth()` answers 401 only for the token itself
(missing, invalid, expired, revoked, account inactive); a failed `token_version` lookup is now 503 "Could not check the
session", where it used to share the token's catch and answer 401. `api.js` puts `status = 401` on its "Session expired"
error.

**Idle-timeout auto-logout, multi-tab aware.** After a hardcoded 30 minutes of no user activity
anywhere, every open tab is logged out and redirected to login. The threshold is deliberately
static, not an `app_settings` row — it lives in a new `config/app-settings.yaml`, read once at
boot by new `lib/staticConfig.js` (via `js-yaml`, falling back to the same default with a warning
if the file is missing/malformed) and merged into `GET /api/settings` as `idleTimeoutMinutes`, so
the frontend needed no new endpoint.

```
src/hooks/useIdleLogout.js
  Activity (mousemove/mousedown/keydown/scroll/touchstart)
    if now − last_activity ≥ threshold → onIdle()               (too late: it never revives the session)
    else, throttled ~5s → localStorage["cargodesk_last_activity"] = Date.now()   (shared across every tab)
  setInterval(~15s), a tab becoming visible, the window getting the focus back:
    if now − last_activity ≥ threshold → onIdle()               (once per sign-in)
    → clears localStorage["cargodesk_token"]  (same mechanism api.js's own 401 handler uses)
    → localStorage["cargodesk_logout_reason"] = "inactivity"   (idle-specific — see below)

  storage event listener (always attached, independent of login state):
    e.key === TOKEN_KEY && !e.newValue && reason === "inactivity" → this tab logs itself out too
```

Because every tab writes the *same* shared activity timestamp, idle is correctly a property of
the whole session, not of one forgotten tab — activity in a shipment opened in a second tab keeps
the entire session alive. Cross-tab cleanup needs no custom sync channel: clearing
`localStorage["cargodesk_token"]` fires a native browser `storage` event in every *other* open
tab automatically (never in the tab that made the change) — the same signal the API layer's own
forced-logout-on-401 already relies on, just triggered by a different cause. A real gap was
caught before shipping: a plain manual "Log out" and a 401 also clear that same token, which
would otherwise make other tabs wrongly display the inactivity banner for an unrelated logout —
resolved with the separate `cargodesk_logout_reason` key, set only by the idle path and cleared
on every successful login, so a stale flag from an earlier idle event can never survive to
mislabel a later, unrelated logout.

**The session ends at the timeout, not at the next check (fixed 2026-12-21).** The check runs every 15 seconds, and
less often in a background tab (browsers slow its timers, down to once a minute) or after the computer slept. Activity used
to write a fresh time without looking at the old one, so someone coming back after the timeout who moved the mouse before
the next check kept the session open. Activity now reads the shared time first and signs out once the timeout has passed;
a tab that becomes visible again, or a window that gets the focus back, checks at once. Tested in
`src/hooks/useIdleLogout.test.jsx` (fake clock) and `cypress/e2e/leave-page-registry.cy.js` (a mouse move after the
timeout signs out within 5 seconds).

Each tab remembers its own last screen independently via `sessionStorage` (per-tab, unlike
`localStorage`) — captured the instant that tab logs itself out (directly or via the cross-tab
broadcast) and restored right after that same tab's next successful login. This is deliberately
scoped to the idle path only: a deliberate manual logout still lands on the default home screen
rather than silently reopening whatever was on screen before.

### 8.10 Multimodal Legs & Routing Term Engine

Unchanged from the last review.

### 8.11 ShipmentDetailPage — Section Navigation (resolved)

The old debt this section used to describe — anchor-scroll sections with no shared source of
truth between `App.jsx` and `ShipmentDetailPage.jsx` — is resolved. `ShipmentDetailPage.jsx` is
now 2,811 lines (down from 4,275) and hosts only the Overview anchor page; every other section
(Cargo, Parties & Offices, Contracts & Schedules, Milestones & Events, Documents, Accounting,
Carrier Booking, Customs Filing, History) is a real, independently-routed page under
`src/pages/shipments/`, with the hash-routing table centralized in `shipmentSections.js` (§4) —
imported by both files instead of hand-duplicated.

### 8.12 EDI Messaging & Carrier Booking Lifecycle (deepened v0.79.0 — eAdapter; office-scoped v0.83.0; third outcome v0.85.0)

> **Superseded in part (2026-10-15, §8.35):** eAdapter, the Message Simulator's response builders and
> the operator's Confirm Booking described below are retired. Bookings go to a DCSA carrier (real or the
> built-in simulator), and the carrier's CONFIRMED confirms them. Kept as history.

**A genuine third simulated carrier-response outcome, "Confirmed with Changes" (v0.85.0).** Until
this pass, a simulated reply (Test Tools → Message Simulator) was strictly binary — `confirmed`
or `rejected`. A real carrier routinely confirms a booking with a different vessel/voyage/ETD
than what was actually requested; that state didn't exist anywhere. `routes/edi.js`'s three
response builders (`simulatedConfirmedResponse`/`simulatedConfirmedWithChangesResponse`/
`simulatedRejectedResponse`) now all start from a new `getLastOutboundPayload()` — the full
outbound `booking_request` payload, not each builder's own thin ~6-field subset as before — so
the inbound message's `raw_payload` always carries the complete field set to compare against; the
new outcome overrides only the fields the carrier actually changed. `applyBookingResponse`'s
`inType` ternary was inverted (`rejected → booking_reject`, everything else →
`booking_confirmation`) to stay 3-way-safe; its status ternary needed **no** change, since it
already special-cased only `"rejected"` — a confirmed-with-changes response correctly leaves
`carrier_bookings.status` at `Pending` until the operator's own Confirm action, exactly like a
plain `confirmed` reply already does. Confirming afterward still does not auto-rewrite the
shipment's own schedule/legs with the carrier's proposed values — the deliberate
`carrier_bookings`/`shipment_schedules` decoupling from v0.35.0 is unchanged and unreopened.

New **Sent vs. Received comparison table** on the Carrier Booking Review tab
(`ShipmentCarrierBookingReviewPage.jsx`) — one row per outbound payload field, column headers,
differing rows highlighted with a colored left border and bold Received value. Built entirely
client-side from data the page already fetches (the newest outbound and inbound `edi_messages`
rows via `api.ediMessages.list`), no new endpoint.

Substantially more complete than the last review's "v1, demoable" framing. `carrier_bookings` /
`carrier_booking_archive` now model a real state machine: a booking created via
`ensureBookingCreated()` once both a contract and a schedule exist (§14); a carrier-change on an
unconfirmed booking triggers `supersedeIfCarrierChanged()`, which archives the old booking (full
history preserved, an auto-cancellation EDI message sent to the old carrier if it was still
Pending) and starts a fresh one — a **confirmed** booking is never silently rewritten, only ever
archived-and-superseded before confirmation.

`BOOKABLE_CARRIERS` (`MAEU`/`SAFM`/`MCPU`, the built-in three) is no longer the whole story.
First story of the carrier-EDI epic, eAdapter, generalizes it into `isEdiBookable(carrierCode,
officeId)`:
```
function isEdiBookable(carrierCode, officeId) {
  if (getSettings().api_eadapter_enabled === 'false') return false;
  if (BOOKABLE_CARRIERS.has(carrierCode)) return true;
  if (!officeId) return false;
  const cfg = db.prepare("SELECT is_active FROM carrier_eadapter_configs WHERE carrier_code=? AND office_id=?").get(carrierCode, officeId);
  return !!cfg?.is_active;
}
```
`carrier_eadapter_configs` (one row per **(carrier, office)** as of v0.83.0, not one row per
carrier — a real carrier EDI relationship is negotiated per country/branch, not once globally; a
low-volume office is exactly the one a carrier is least inclined to bother configuring EDI for.
`office_id` is the real scope key (`UNIQUE(carrier_code, office_id)`); `country_iso2` is
denormalized from that office at write time — always re-derived server-side from `office_id`,
never trusted from the request body, so it can never drift from the office actually picked. The
built-in three are deliberately **not** office-scoped — a separate, pre-existing, always-
simulated concept this pass didn't revisit. `officeId` at the call site is the shipment's own
`emo_office_id` (Export Managing Office — the same field `resolveInvoiceThresholds`/
`sendViaOffice` already key off as "the office actually handling this shipment"); a shipment with
no EMO office assigned can never match a scoped config. A pre-existing `carrier_code`-only row
predates this and has no real office to attribute itself to — the one-time rebuild migration
(`server.js`, guarded by checking for the `office_id` column) deactivates any such row with an
explanatory note rather than guessing an office, same non-destructive posture the `shipment_
schedules.shipment_id` nullable rebuild (§14) already established for this class of migration.
Transport columns (`transport_type` REST API/AS2/SFTP, `endpoint_url`, `auth_header_name`,
`credential`) are modeled directly on `office_mail_settings`' shape and secret-hygiene convention
— `mapEadapterConfig` (`lib/mappers.js`) never returns the raw `credential`, only a
`hasCredential` boolean, same as that table's own `smtp_password`; `offices.js`'s own office
delete-guard (already blocking a delete referenced by a shipment) gained the same check for a
referencing eAdapter config. New `routes/eadapter.js`: CRUD on `/api/eadapter/configs` (admin/
operator write-gated, `officeId` required on create), plus a public `GET /api/eadapter/bookable-
carriers?officeId=` (`{enabled, carriers}`, office-aware — no `officeId` param returns only the
built-in three) that both Carrier Booking pages now poll (with the shipment's own `emoOfficeId`)
instead of importing the static `BOOKABLE_CARRIERS` Set directly — the live, office-scoped
effective set, not a compile-time constant.

The master toggle (`app_settings.api_eadapter_enabled`, default `'true'`) is deliberately a
single switch over the **entire** EDI-carrier-communication surface, built-in three included —
not a per-new-carrier flag layered on top of an always-on legacy three. Turning it off collapses
every carrier uniformly to **manual mode**: the existing non-EDI-carrier lifecycle (Send/EDI UI
hidden, operator records the outcome via the existing manual Confirm action with a typed
`bookingRef`), which already existed for any carrier that was never in `BOOKABLE_CARRIERS` —
reused as-is rather than building a second document-generation path (document generation + email
already exist as a separate, always-available tool, independent of the booking flow). This is
explicitly config + CRUD only for this first story — no live outbound HTTP call is attempted yet;
wiring a real send attempt per carrier (mirroring the deleted Maersk `fetch()` pattern from
v0.72.1, generalized) is a clean, separately-scoped follow-up story once this scaffolding exists.

Frontend: a new `EadapterCard` (Settings → API Controls → External APIs, ahead of the generic
`EXTERNAL_APIS` list — it needs N per-carrier sub-configs, not one scalar key, so it isn't built
through that generic component) pairs the master toggle with a gear-icon button opening
`EadapterConfigModal` — a hand-rolled tab bar (one tab per **(carrier, office)** row since v0.83.0,
labeled `{carrierCode} · {officeCode}`, `+ Add Carrier Config` in the header, same tab-bar-inside-
a-`Modal` pattern `MdmCustomersPage.jsx`'s `CustomerDetailModal` already established, since
`Modal.jsx` has no built-in tab support). The draft form's Country select narrows a dependent
Office select (both required, both disabled once a row is saved — same "immutable after create,
delete and re-add to change scope" rule `carrierCode` already had); `Sel` (`components/
primitives/Form.jsx`) gained a `disabled` prop to support this, a gap in the same class as the
pre-existing `hint`-forwarding fix (v0.39.1) — every other `Sel` consumer app-wide is unaffected
since the prop defaults to `false`.

### 8.13 AI Agent (added v0.68.0–v0.69.0)

```
routes/ai.js — provider-agnostic: isAnthropicEndpoint(endpoint) branches between Anthropic's
Messages API shape and an OpenAI-compatible Chat Completions shape (covers OpenRouter, any
local/self-hosted OpenAI-compatible server). Two capabilities:

  POST /api/ai/chat              Tool-calling loop (max 3 iterations) — get_shipment,
                                  list_shipments, get_contract, get_allocation tools, all
                                  executed server-side against the real database.

  POST /api/ai/extract-document  Single-shot vision call (v0.69.0) — image (both providers) or
                                  PDF (Anthropic only — no native PDF support in the
                                  OpenAI-compatible shape) in, structured JSON out. Deliberately
                                  generic, not carrier-invoice-specific, so future extraction
                                  features (e.g. commercial invoice → cargo packages) can reuse
                                  it rather than duplicating provider-branching logic.

Both gated by app_settings.ai_agent_enabled + a configured endpoint/model/key; both have their
own rate limiter (aiChatRateLimit / aiExtractRateLimit, tighter for the extraction endpoint
since a vision payload is meaningfully more expensive per call).
```

### 8.14 Reports — GP by Trade Area (added v0.71.0)

```
GET /api/reports/gp-by-geo?groupBy=region|country|carrier&value=&from=&to=&format=json|csv

Not a new table — an in-memory aggregation over the existing shipment_cost_lines/shipments
join, the same mapCostLine()/roundCents() USD-computation path every other cost-line reader
already uses (routes/finance.js's own margin-summary endpoint is the closest sibling; this
route was built by reading that one first rather than reinventing the aggregation).

Grouping key resolution:
  region   → portCountryMap[pol] → country_trade_lanes.lane_code  (NOT countries.region_code,
             confirmed live to be scaffolded but never populated — using it would make "By
             Region" permanently empty)
  country  → portCountryMap[pol]                                  (ISO2)
  carrier  → shipments.carrier_code

Two features layer on top of the base aggregation, both computed server-side over the same
already-fetched row set (no second query):
  - Period-over-period comparison: when both `from` and `to` are set, the identical aggregation
    re-runs over the immediately preceding window of equal length; each result row gets a
    marginDeltaPts (null when no prior-period data exists for that key, or when the date range
    is open-ended on either side — no defensible "prior period" to diff against then).
  - Target-based ranking: app_settings.gp_target_pct (blank by default, same "no per-lane
    override" simplification as fap_variance_tolerance_pct, §8.3) sorts worst-margin-first and
    flags below-target rows once set; falls back to sell-volume-descending with no flagging
    when unset.

Drill-in (value= set) returns the raw per-line-item array for that group, rendered by the same
GpBreakdownPanel/ShipmentGpSankey components the single-shipment GP Overview page already uses
(src/components/shared/) — extracted once, reused over a differently-scoped `lines` array rather
than duplicated. The Sankey gained a separate VAT lane in this same pass (a disconnected
"VAT on Sales → VAT (Collected)" mini-flow, not merged into the Revenue chain, since every
SELL line's amountUsd is already VAT-exclusive) — a real, previously-invisible gap: VAT was
already computed per line (mapCostLine's vatAmountUsd) and shown in a stat card, just never
drawn in the diagram itself.
```

### 8.15 NVOCC Support (added v0.71.0, extended v0.87.0, Epic TKT-Q52B38 — now fully closed)

```
An NVOCC (Non-Vessel Operating Common Carrier) is legally both a carrier (to its own customer,
on a House B/L) and a shipper (to the real vessel operator, on a Master B/L) for one physical
movement — audited against a detailed mechanics brief rather than assumed. Published as a
7-finding artifact against the original v0.71.0 pass; 4 closed immediately, 3 logged as scoped
backlog (a full structural dual-carrier/principal field split, a two-stage destination release
workflow, NVOCC co-loading/cross-tariff reference). All 3 have since closed — the last,
co-loading, at v0.87.0. Deliberately NOT the same gap as LCL/consolidation, which stays deferred
under the standing FCL-first roadmap — the House/Master split is real even for a single-shipper
FCL container with zero consolidation involved.

Closed at v0.71.0, all additive (no existing behavior changes when no NVOCC is involved):
  - "NVOCC" party role — resolves via the existing shipment_parties mechanism, zero new party
    infrastructure.
  - customers.is_nvocc / fmc_number — licensing fields, gated the same way
    classified_location/latitude/longitude already are (only persist while the flag is set).
  - Booking-request payload (routes/edi.js, §8.12's carrier_bookings flow) prefers an assigned
    NVOCC party's name for shipperName over shipments.shipper_name — the real shipper of record
    on the vessel-operator side is the NVOCC, not the underlying cargo owner.
  - A second, genuinely independent document type: MB01 "Master Bill of Lading"
    (buildMasterBillOfLadingHtml, App.jsx) alongside the existing BL01 House B/L — not a mode
    flag on one builder, since the two documents' party resolution differs too much to share
    (NVOCC-as-Shipper + "TO ORDER OF {NVOCC}" Consignee on the MBL, vs. NVOCC-as-caption-identity
    on the HBL). Each document cross-references the other's B/L number. Gated in
    getMissingDocRequirements same as every other doc type in the shared Generate Document modal.

Closed later, resolved via the same party-role mechanism rather than a new field pair (TKT-9O2B3T
had explicitly left that choice open — "needs a scoping pass on whether this is a new field pair
or a party-role-based resolution"):
  - Structural dual carrier/shipper split (TKT-9O2B3T) — shipments.carrier_code always means "the
    real vessel-operating carrier," unchanged everywhere internal (booking, schedule, EDI, Master
    B/L). The assigned NVOCC party already carries the customer-facing carrier-of-record identity
    end to end (House B/L caption, Master B/L Shipper); the one gap was the public tracking page
    (GET /api/share/:token) not surfacing it — fixed by adding nvoccName to that response.
  - Destination deconsolidation / two-stage release (TKT-IB5IEX) — shipments.master_bl_release_type
    is a genuinely separate column from bl_release_type: the vessel operator's release to the
    NVOCC's own destination agent (Master B/L side) vs. the NVOCC's later release to the actual
    consignee (House B/L / Delivery Order side). Both independently editable
    (ShipmentFormPage.jsx), both displayed (ShipmentConditionsPage.jsx), both rendered with
    correct semantics on the Master B/L. Narrower than "model the NVOCC's own destination agent
    as a real party" (still not done) — this closes the release-event tracking gap specifically.

Closed at v0.87.0 — NVOCC co-loading / cross-tariff reference (TKT-UR1X17, lower priority, "cover
ALL gaps" completeness item): one NVOCC occasionally has no direct contract with the vessel
operator for a lane and tenders cargo through ANOTHER NVOCC's own tariff instead. New
"Co-Loading NVOCC" party role (13th entry in ADDITIONAL_PARTY_ROLES) plus a free-text
shipments.coload_tariff_reference column (mirrors contract_ref's own nature — there's no real
registry of another NVOCC's tariff in this system). buildMasterBillOfLadingHtml resolves the
Co-Loading NVOCC (when assigned) as the real Shipper instead of the primary NVOCC — it's the one
that actually holds the direct Master B/L relationship with the vessel operator — with two
additive detail rows ("Co-Loaded Via," the underlying NVOCC's name, and the tariff reference
itself) shown only when a co-loading party exists; byte-identical to the direct case otherwise.
Verified live via CDP end-to-end: assigned both an NVOCC and a Co-Loading NVOCC party on a real
scratch shipment, generated the actual Master B/L through the real UI, and confirmed the
intercepted client-built HTML (before it reaches the server's signing step) correctly named the
Co-Loading NVOCC as Shipper and carried both new detail rows with the right data.

shipments.master_bl_number/bl_release_type already existed before v0.71.0 (an earlier migration's
own comment already referenced NVOCC) but were only a caption field on BL01 — the gap this epic
closed, across all its passes, was that nothing else in the system (party model, licensing, the
booking payload, a second document, the two-stage release, co-loading) knew an NVOCC could exist.
```

### 8.16 Credit Control (added v0.57.0, deepened v0.73.0–v0.74.0, Epic TKT-6XFJQM)

```
customers.credit_limit/credit_terms_days/credit_hold/credit_hold_reason (v0.57.0) is the base
model. credit_hold and (as of v0.74.0) credit_limit are both HARD BLOCKS — the "credit_limit is
a soft warning" framing was true through v0.73.0 but is now stale; see trigger point 3 below.

GET /api/customers/:id/credit-status (routes/customers.js) is the single computed source both
the hold and the limit checks read from — computeArExposure(customerId, creditTermsDays) returns:
  - outstandingAr        sum of confirmed (non-voided) FR01/FR02 invoice totals, resolved via
                          each invoice's source_cost_line_ids (falls back to a live
                          container-scoped SELL-line query for invoices predating that column),
                          PLUS confirmed consolidated statements (2026-09-30). All at GROSS
                          (VAT included, `vatFactor`), less what has been paid
  - committedExposure    (v0.73.0) sum of accrued SELL cost lines NEVER invoiced at all — kept
                          visibly separate from outstandingAr, never merged; a shipment can carry
                          real risk a hold check that only looks at invoices would miss entirely
  - aging                (v0.73.0) Current/1-30/31-60/61-90/90+ buckets, from each invoice's
                          confirmed_at + credit_terms_days as the due-date baseline
  - creditLimitUsd        (v0.73.0) credit_limit converted via the same toUsd()/FX machinery
                          every shipment_cost_lines row already uses — customers.currency
                          (pre-existing, previously only read by resolveInvoiceCurrency() for
                          multi-currency invoice display) now also drives credit_limit's
                          interpretation; a new customer defaults its currency from country
                          (COUNTRY_TO_CURRENCY map, e.g. ES→EUR), never applied retroactively
  - groupOutstandingAr    (v0.73.0) resolveCustomerGroup() (§6, customer hierarchy, v0.59.0)
                          summed across every group member except self — reused, not duplicated

Trigger points (chronological in a shipment's life, hold-vs-limit behavior noted per point):
  1. Shipment/booking creation (v0.73.1, TKT-Q00WHF) — POST /api/shipments checks the Shipper/
     Consignee/Principal for credit_hold and returns a soft, informational creditWarning.onHold
     array (never blocks creation); App.jsx mirrors it into a toast next to the existing
     sanctions-screening one. No limit check here — computing full AR/exposure at creation time
     was deliberately kept out of scope, this trigger point is cheap by design.
  2. Carrier booking send (v0.73.1) — POST .../edi-messages/booking-request (routes/edi.js) is a
     REAL 409 BLOCK on credit_hold, checked server-side (unbypassable) and mirrored client-side
     (ShipmentCarrierBookingDetailsPage.jsx via resolveCreditGate) for a modal instead of a raw
     error. A carrier booking is a genuine external commitment — categorically harder-blocked
     than shipment creation above.
  3. Invoice generation (v0.57.0, extended v0.73.0, credit_limit hardened v0.74.0) — the
     original and still-primary gate. credit_hold blocks generating a NEW invoice outright
     (existing cost lines/documents stay editable; only Generate Invoice/Generate Per-Container
     Invoices are blocked) via src/components/shared/CreditHoldModal.jsx (extracted to shared in
     v0.73.1 — previously local to ShipmentAccountingInvoicesPage.jsx; also backs trigger point
     2, parametrized by an `action` string). credit_limit is now the SAME class of hard block —
     overLimit = (outstandingAr + committedExposure) > creditLimitUsd, enforced server-side in
     POST .../documents/generate (FR01/FR02 only) via findOverLimitBlock, mirrored client-side
     via resolveCreditGate for OverLimitBlockModal (no bypass, replaces the old v0.57.0-v0.73.0
     "Generate Anyway" soft warning). NOTE: this formula deliberately does NOT add a separate
     "this invoice's own amount" term — committedExposure already includes it, since a cost line
     always exists in the DB before Generate is clicked; a real bug where the pre-v0.74.0 code
     added it anyway (double-counting) was caught and fixed in the same pass, on both the client
     and server copies of this formula.

Exclusive trade-lane override (v0.74.0, TKT-GLWMFP) — closes this Epic. Direct, explicit
business rule: only the trade_manager scoped to a shipment's own trade lane may ever release a
credit_hold or approve an over-limit generation — never admin, operator, or an out-of-lane
trade_manager. Reuses user_scope_items' existing item_type='trade_lane' + matchesScopeItem()/
portLanesMap (server.js, same mechanism applyShipmentAccessFilter already uses to scope
shipment visibility) via two new helpers: userOwnsLaneForShipment(user, shipment) — true if any
of the user's own trade_lane scope items match the shipment's pol/pod — and
userOwnsLaneForCustomer(user, customerId) — same check, but true if ANY shipment where this
customer is Shipper/Consignee/Principal matches (credit_hold lives on the customer, not one
shipment). Plain role-membership check (req.user.roles.includes('trade_manager'), matching
requireRole's own convention) rather than primaryRoleSV's rank/effective-role logic — this is a
narrow grant, not a hierarchy position, and should hold even for a user who also carries a
higher-ranked role.
  - Releasing a hold: POST /api/customers/:id/credit-hold/release (reason required, mirrors the
    existing screening/override pattern) — the SAME lane check was also added inline to the
    generic PUT /api/customers/:id route (only for the credit_hold true->false transition;
    setting a hold, or editing anything else about a customer, is unrestricted as before) to
    close the direct-API bypass the dedicated endpoint alone would have left open.
  - Approving an over-limit generation: POST /api/shipments/:id/credit-override/approve (reason
    required, re-verifies the party is genuinely over limit right now) inserts a credit_overrides
    row (customer_id, shipment_id, override_type='over_limit', approved_by, created_at). Validity
    is a 60-MINUTE GRACE WINDOW from approval, not strict single-use — a per-container split
    invoice run (invoiceGenerator.js's generateInvoices) calls POST .../documents/generate once
    PER CONTAINER for what's really one logical action; single-use-on-first-call would have
    silently re-blocked containers 2..N of the same batch. Short enough that it can't become a
    standing bypass for a later, genuinely new over-limit event (a customer whose balance rises
    again days later needs a fresh approval); long enough to cover any realistic one-batch
    generation. GET /api/shipments/:id/credit-override surfaces the current valid override (or
    null) so the frontend can skip straight to generating instead of re-showing the block.
  - New "Credit Overrides" page (src/pages/CreditOverridesPage.jsx, top-level nav at the time — now inside the
    Financials group, see §8.25 — deliberately
    NOT nested under Accounting, which stays hidden from trade_manager's nav per v0.29.0, a
    narrow carve-out so this one exclusive authority stays reachable) lists every currently-
    blocked shipment via GET /api/credit-overrides/queue, server-scoped per viewer: admin/
    operator get the full queue for visibility/escalation with canAct always false; a
    trade_manager's own result set is pre-filtered to shipments their lane scope actually
    covers, so canAct is always true for everything they see.

Test coverage: tests/customer-credit-control.test.js (83 assertions as of v0.74.0) covers every
trigger point above via live HTTP calls, including the full authorization matrix for both
exclusive actions (in-lane/out-of-lane/admin, each tested against both allow and deny paths) and
the grace-window/queue-scoping behavior. One disclosed, permanent gap: AR aging bucket
*boundaries* (31+/61+/90+ days) can't be exercised through pure HTTP — no endpoint backdates an
invoice's confirmed_at — only the "current" bucket is integration-tested; the day-threshold
arithmetic itself is simple, reviewed math, not faked into a false-confidence test.
```

### 8.17 Command Center — Quality & Exception Management (added v0.77.0, Epic TKT-IBHB0K)

```
A sourced gap analysis of Cargo iQ (IATA's air-cargo quality-management interest group)'s
Master Operating Plan / Freight Status Update model against the Command Center's pre-existing
volume-only analytics (status breakdown, TEU booked, carrier consumption, top routes, monthly
trend — all still unchanged). The gap: every planned-vs-actual signal Cargo iQ's model runs on
already existed per-shipment in this app (shipment_milestones' estimatedDate/completedAt,
shipment_legs' etd/eta + etd_source/eta_source='ais' provenance) but nothing aggregated it across
the fleet — the Command Center's only exception signal was one blunt "Overdue" tile (etd < today,
status not Completed/Cancelled), with no differentiation of *why* a shipment was late. Ocean/FCL
scope only, applying Cargo iQ's methodology to data already captured — not its air-cargo message
formats (real IATA FSU/FWB/FHL EDI, formal MOP membership/certification, cross-company
benchmarking are named as structurally out of reach, not silently dropped).

New routes/command-center.js (260 lines), four endpoints — all auth()-only (no reportsGate; the
Command Center itself has no role gate at all, unlike the Reports page) and scoped per-caller via
the same applyShipmentAccessFilter() every shipment-list read already uses:

  GET /api/milestones/overdue-summary
    Walks every active (not Completed/Cancelled) shipment's shipment_milestones for rows where
    estimatedDate < today && completedAt is empty — the same "overdue" definition
    ShipmentDetailPage.jsx's own milestoneState() already used per-shipment, just aggregated.
    Returns {totalActiveShipments, shipmentsWithBreach, onTimePct, byMilestoneKey[], items[]}.
    Backs both a new 6th Command Center KPI card and (via the same response, re-fetched by
    App.jsx's Header) a new "Milestone Alerts" notification-bell section — same self-poll/
    dismiss-until-tomorrow shape the pre-existing Invoicing Overdue/Carrier Bookings bell
    sections already established, not a new pattern.

  GET /api/exceptions/queue
    Three independent root-cause classifications (a shipment can appear in more than one):
    scheduleSlip (an AIS-reconfirmed SEA leg date, etd_source/eta_source='ais', landed later than
    the shipment's own vessel_departed/vessel_arrived milestone estimate — the carrier actually
    moved the date), unconfirmedBooking (ETD has passed but carrier_bookings.status never left
    Pending/Created), stalledMilestone (the shipment's current — first sequence_order-incomplete —
    milestone's own estimatedDate has passed, independent of ETD). Replaces the single "Overdue"
    tile's blunt count with a tabbed exception queue naming *what kind* of intervention is needed.

  GET /api/command-center/carrier-scorecard?toleranceDays=1
    Per carrier_code: % of AIS-confirmed SEA leg dates (etd/eta) landing within toleranceDays of
    the shipment's own milestone estimate. Only AIS-confirmed samples count — a manual-only date
    isn't a reliable "actual," so a shipment with no AIS confirmation yet contributes no sample
    rather than counting as late. Surfaced as an added on-time% column on the pre-existing Carrier
    Consumption (TEU) ranking, not a separate panel — a chronically-late carrier no longer looks
    identical to an on-time one just because both move the same TEU.
    NOTE: this route lives under /api/command-center/, not /api/carriers/ — routes/mdm.js already
    registers GET /api/carriers/:code ahead of this file in server.js's require order, so
    /api/carriers/on-time-scorecard would be swallowed by that :code route and 404 as an unknown
    carrier code. A real routing collision caught live before settling on this path.

  GET /api/command-center/transit-time-trend
    Planned (shipment_schedules.transit_days, most recently saved per shipment) vs. actual (the
    ETD→ETA span reconstructed from AIS-confirmed SEA leg dates — min confirmed ETD to max
    confirmed ETA across the shipment's own legs, so a TSP's transshipment dwell time folds into
    the whole-journey span rather than being summed leg-by-leg) — bucketed by the shipment's own
    tradeLane (mapShipment, §6) × the month its journey departed. New "Transit-Time Variance by
    Lane" Command Center card, worst-variance-lane first, each row carrying a small trend
    sparkline of actual days across the returned months.

All four reuse mapShipment's fields directly rather than re-deriving shipment state — the only
schema addition anywhere in this epic is a `teu` column on GET /api/shipments' own response
(§8.18 below), added for a different, unrelated reason but incidentally useful here too via the
shared mapper. shipment_milestones/shipment_legs/carrier_bookings/shipment_schedules are all
read-only from this file — nothing here writes to them.

Test coverage: tests/command-center.test.js (38 assertions) — two scratch-shipment fixtures (one
built via /milestones/init with a deliberately backdated etd/eta so every one of the 9 fixed
milestone steps lands overdue by construction; one driven through the real AIS simulator,
POST /api/test-tools/ais/simulate-position, with one milestone's estimate corrected to today so
the fixture proves a real mixed on-time/late sample rather than an all-or-nothing one) prove all
four endpoints against real HTTP calls, not mocked data.
```

### 8.18 Table Pagination Standardization (added v0.78.0)

```
Direct request, prompted by a real scaling concern: "if we have 1000 shipments a week, the list
is going to be absolutely insane to scroll, and it will overload in the RAM for the browser."
Investigation found this was already true — ShipmentsPage.jsx received the entire shipment list
as one fully-loaded prop from App.jsx's shared top-level state and did all filtering/sorting/
pagination client-side over the complete in-memory array, regardless of what page size was
displayed. Two existing pagination shapes already existed to build on: the src/scaffold/
MdmPageScaffold.jsx copy-paste template's real server-side {results,total,limit,offset} contract
(used by ~8 MDM pages already), and src/components/primitives/Pagination.jsx (prev/next UI,
{total,offset,limit,onPage}, no page-size concept). Nothing new was invented — this pass extends
both and adds one new shared primitive, PageSizeSelect.jsx (41 lines): a bare <select> (50/75/100,
matching the inline-filter-bar convention every other toolbar dropdown in this app already uses,
not the vertical Sel/Field form primitives) reading/writing ONE global localStorage key
(cargodesk_page_size) — a scalar app-wide preference, same idiom as cd_theme/
cargodesk_active_role, deliberately not per-table like the independent cd_navfold_* keys, so
raising the page size once on any table raises the default everywhere else too.

GET /api/shipments (routes/shipments.js) is the one route that changed shape, not just gained a
caller: still returns a bare array when the caller omits limit/offset (every existing consumer —
App.jsx's own shared full-array load, Dashboard, Command Center, AI-assistant tools — is
unaffected, opt-in pagination already existed here from an earlier pass, TKT-UAJGR3). New,
also opt-in: status/carrier/search filters and a sort param, applied as JS-array steps AFTER
applyShipmentAccessFilter() (the authorization boundary must run on the full, unfiltered set) —
a verbatim port of what was, until this pass, ShipmentsPage.jsx's own client-side filter/sort
logic, so behavior is unchanged from the caller's point of view, just computed server-side. A new
`teu` column (a fourth LEFT JOIN SUM subquery on the same query, mirroring the pre-existing
margin buy/sell subquery shape) makes teu_desc sort possible without a second per-shipment query.
ShipmentsPage.jsx itself now self-fetches its own page via this endpoint instead of slicing the
shared array — but still receives and reads that shared `shipments` prop for the three things
that must reflect the true full-account totals regardless of the current filter: the header
subtitle, the per-status quick-filter chip counts, and the CSV-export-disabled check.
DELIBERATELY OUT OF SCOPE, named not silently dropped: the SQL query itself still has no WHERE
clause — every filter/sort/pagination step still runs in JS over a fully-queried row set on the
server. This fixes the stated problem (browser RAM, network payload — the client now only ever
holds one page) but not per-request server DB/CPU cost, which stays proportional to total
shipment count on every App.jsx-level unbounded call (initial load, role-switch, manual refresh).
A real SQL rewrite is a larger, separate future pass if this becomes an actual bottleneck.

A genuine race condition was caught and fixed during this same pass, not a pre-existing bug: two
requests in flight at once (React 18 StrictMode's dev-only double-invoked mount effect, or in
production two filter clicks issued in quick succession) could resolve out of order, with the
slower/earlier response silently overwriting a newer filter's already-correct result. Fixed with
a request-generation counter (loadSeqRef) — a response is only applied if no newer request has
been issued since it was sent, discarded otherwise.

Elsewhere, this pass closes a few small pre-existing correctness gaps found while auditing the
app's other tables, alongside the mechanical page-size-dropdown rollout: GET /api/linked-ports
and GET /api/carrier-agents (routes/mdm.js) were mislabeled as paginated — both pages already
imported Pagination and looked like the scaffold, but both backend routes had zero WHERE/LIMIT
support and the "pagination" was a client slice over the entire unbounded fetch; both routes now
support the same opt-in limit/offset/search shape as GET /api/shipments. QuotesPage.jsx and
FreightAuditPage.jsx's invoice list had fully-built backend pagination (routes/quotes.js,
routes/carrier-invoices.js) that the frontend simply never called with limit/offset — a real bug,
not a missing feature: anything past the backend's own default 50-row page was silently
invisible, now fixed by wiring up the existing capability. BillingPerformancePanel.jsx and
InvoiceCollectionsPanel.jsx replace a hard `.slice(0, 200)` client-side cutoff (genuine data
loss past row 200, not just an unpaginated-but-complete list) with real client-side pagination
over the same already-filtered array — chosen over server-side pagination here since both
already fetch their full filtered dataset for client-side multi-facet filtering by design, and
converting that to server-side filtering is a separately-scoped, larger reports-architecture
change. User Management, Dashboard's "Shipments in Period" table, Space Configurations, and the
Archive page get the same client-side treatment — all four are genuinely bounded, non-shipment-
volume datasets (org headcount, a date-filtered view of the same shared array, carrier space
configs), so the lighter, lower-risk client-side slice was the deliberate choice over a
ShipmentsPage-style backend conversion.

Test coverage: tests/pagination-standardization.test.js (24 assertions) exercises the new
status/carrier/search/sort/teu behavior on GET /api/shipments and the new opt-in pagination on
GET /api/linked-ports and GET /api/carrier-agents via real scratch fixtures, confirming every
existing zero-arg caller's bare-array response is unaffected.
```

### 8.19 Zero-Script Onboarding — Sample MDM Database (added v0.79.0)

```
A fresh clone previously needed npm run seed (and, for an already-broken alternate path,
"copy sampleDB/cargodesk.db to the project root") before the app held any real data. Direct
audit found that alternate path was aspirational, not real: sampleDB/ was documented in
README.md/CLAUDE.md, even carried its own changelog entry (v0.18.1), but did not exist on disk
and was never actually committed — git ls-files showed zero tracked .db files in this repo's
entire history.

New db/cargodesk.sample.db (committed, ~2.5MB) replaces it, generated by booting the monolith
against a genuinely empty database (schema + migrations only, no seed data), running the
existing npm run seed import, then layering in the two static reference sets that have no
backing script at all — the full 208-row ISO country list and the 182-row country↔trade-lane
mapping, both of which had only ever been built up a few rows at a time through the admin UI
across this project's history (import-mdm-data.js's own seed only ever created the 4 of each its
own 14 hardcoded trade lanes strictly need). server.js now copies this file to cargodesk.db
automatically on first boot if none exists yet:

  const DB_PATH = path.join(__dirname, "cargodesk.db");
  const SAMPLE_DB_PATH = path.join(__dirname, "db", "cargodesk.sample.db");
  if (!fs.existsSync(DB_PATH) && fs.existsSync(SAMPLE_DB_PATH)) {
    fs.copyFileSync(SAMPLE_DB_PATH, DB_PATH);
  }

The committed file deliberately holds only static reference data — ports, carriers, vessels,
commodities, regions, trade lanes, countries, country↔trade-lane mappings, plus the handful of
migration-seeded structural defaults (milestone/pack-type/container-type templates) every fresh
schema already gets regardless. Two categories were deliberately kept OUT, not overlooked:
  - shipments/contracts/customers/users/anything business-generated — matches the direct
    instruction this shipped against ("they can create their own contracts and configurations").
  - users and org_signing_certs specifically, despite both being non-empty on a normal running
    instance — both already have their own idempotent startup bootstrap (seedAdmin(),
    seedTestFixtureAdmin(), the signing-cert IIFE, all "if none exists, create one" — same idiom
    as backfillPortCountryCodes()), so baking a snapshot into the committed file would be pure
    redundancy at best. For org_signing_certs specifically it would be worse than redundant — it
    holds a private signing key, and every clone sharing the one baked into a committed file
    defeats the point of it being a per-install secret; letting each fresh boot generate its own
    is strictly better. Sanctions/OFAC data (25,865 rows on a real running instance) was excluded
    for a related but distinct reason: a synced snapshot looks live the moment a fresh clone
    boots, but is stale from clone-day forward with no code path to notice — better for a fresh
    install to trigger its own real sync (already-existing app_settings.api_ofac_interval_*
    scheduling) than to ship a snapshot that quietly ages without anyone realizing it's not current.

seedAdmin() itself was corrected in the same pass — it had hardcoded the maintainer's own
personal email/name as the seeded admin account, which both leaked personal identity into this
public repo's source and was already-stale against what README.md documented as the default
(admin@cargodesk.com / admin123). Now reads ADMIN_EMAIL/ADMIN_PASSWORD (optional, e.g. via .env)
falling back to that documented generic default — same disclosed-insecure-default tradeoff as
JWT_SECRET, logged loudly on creation so it's never mistaken for a real credential.
```

### 8.20 Opportunities / CRM Pre-Sales Pipeline (added v0.85.0)

```
opportunities (New → Qualified → Converted (to Quote, Qualified only) | Lost (New or Qualified))
  — no line-item child table: an opportunity is pre-pricing, real line-item detail belongs on
  the Quote it converts into. Only `title` is required; customer is captured via the existing
  CustomerCombobox in its already-supported unresolved (name-only, no real `customers` row)
  state — no new "prospect" customer concept anywhere in the schema.

No separate "Won" status. Converted IS the win condition — whether the resulting quote then
actually closes is that quote's own already-shipped Draft→Sent→Accepted→…→Converted(to
shipment) lifecycle to own from there, not re-derived on the opportunity.

Conversion (POST /api/opportunities/:id/convert, Qualified only):
  1. INSERT quotes — copies only the fields an opportunity actually has: customerId/
     customerName/pol/pod/carrierCode/commodityCode/movementType/currency/notes. contractId/
     contractRef/incoterm/serviceType/cargoReadyDate have no opportunity equivalent and are
     left at the quote's own table-level defaults.
  2. Deliberate guard: estimatedCloseDate is never written into the new quote's
     cargoReadyDate — "when we expect to close this deal" and "when cargo is ready to ship"
     are unrelated concepts that happen to both be dates near a quote's creation; conflating
     them would silently corrupt the new quote.
  3. Stamps converted_quote_id/converted_at on the opportunity, flips it to Converted.
  4. logEntityEvent on both entities, shaped identically to POST /api/quotes' own CREATED log
     so a converted quote's audit trail reads the same regardless of origin.
  5. Response returns { opportunity, quoteId, quote } — the full mapped quote inline, same
     "the SPA's local array needs the real record before navigating to a page it doesn't
     otherwise know about yet" reason §8.2's own quote→shipment conversion already documents.
```

Built entirely as a structural mirror of §8.2 (Quoting/RFQ), verified directly against the real
code rather than assumed: `routes/opportunities.js` mirrors `routes/quotes.js`'s route-factory
shape and lifecycle-transition-route pattern; `OpportunitiesPage.jsx` mirrors `QuotesPage.jsx`'s
list-page/detail-modal frontend shape; `tests/opportunities.test.js` mirrors
`tests/quoting-rfq.test.js`'s scaffolding, including chaining a full happy-path conversion
straight into the resulting quote's own already-shipped Send/Accept/Convert-to-shipment
lifecycle — proving the two features compose, not just that the conversion response shape looks
right. In the sidebar Opportunities sits in the **Financials** group beside Quotes (§8.25) — first directly above
Quotes (mirroring the funnel Opportunity → Quote → Shipment), briefly nested under it, now flat in the group; its page key
and `#opportunities` address never changed.

**Flat table + modal, not a kanban-style pipeline board** — explicitly chosen after confirming no
reusable stage/column component exists anywhere in the codebase (`KanbanPage.jsx`'s own board is
a single ~4,300-line file, hardcoded ticket-workflow columns, native HTML5 drag-and-drop, zero
reusable pieces). A genuine drag-and-drop pipeline board remains real, valuable, explicitly-named
future work — not silently deferred by this choice.

### 8.21 Admin "Reset Demo Data" Panel (added v0.86.0)

```
Direct request: a way for an admin to wipe all demo/business data back to a clean slate while
keeping MDM reference data (and a few adjacent things, below) intact — so the .db file could
eventually be committed and a fresh clone (or a repeat demo run) starts from a known-good
baseline instead of needing `npm run seed` or manual cleanup. Explicitly not wanting the acting
admin's own real user account exposed in that baseline.

The in-place-reset sibling of §8.19's Zero-Script Onboarding — that mechanism only fires on first
boot when no cargodesk.db exists yet; this adds an admin-triggered, in-place reset of an
already-running database, no restart needed. Scoped to local-mode data only — the five extracted
microservices each keep their own DB file when *_source='remote'; this reset can only reach the
monolith's own local tables, by design.
```

**`PRESERVE_TABLES` is the single source of truth** (`routes/admin-reset.js`) — reset is computed
dynamically as `(live schema via sqlite_master) − PRESERVE_TABLES`, never a hand-maintained mirror
of what gets deleted:

| Group | Tables |
|---|---|
| MDM core | `carriers`, `vessels`, `port_locations`, `linked_ports`, `regions`, `countries`, `country_trade_lanes`, `trade_lanes`, `commodities` |
| Admin-maintained registries | `charge_code_definitions`, `pack_type_definitions`, `container_type_definitions`, `duty_rate_chapters`, `milestone_templates`, `invoice_status_reason_codes` |
| Compliance reference data | `sanctions_entries`, `sanctions_syncs` |
| App-level infra config | `app_settings`, `system_email_settings` |

19 tables total, preserved because they're reference/registry data or infra config, not tied to
any specific demo scenario or person. Every other table — 66 as of this release, `users` and
`org_signing_certs` included — is wiped. Deriving the reset list from the live schema rather than
enumerating it is deliberate: a **new** table added in a future release defaults to being wiped
unless someone explicitly adds it to `PRESERVE_TABLES` — the safer failure direction for a
"clean slate" feature (leftover demo data after a reset is a much smaller problem than silently
nuking a future reference table nobody remembered to exempt).

**`users`/`org_signing_certs` are wiped then immediately re-seeded, not preserved as-is** — the
direct resolution to "I do not want to expose my user account": keeping the acting admin's real
account in a shareable baseline would defeat the whole point of the feature, and leaving `users`
empty afterward would lock everyone out of the freshly-reset instance. `server.js` already had
exactly the right idempotent bootstrap for this, just as three previously-anonymous boot-time
IIFEs — `seedAdmin()` (generic `admin@cargodesk.com`/`admin123`, or `ADMIN_EMAIL`/`ADMIN_PASSWORD`
if set), `seedTestFixtureAdmin()` (`claudeagent@localhost`), `seedSigningCert()`. These were
refactored into named, reusable function declarations (identical bodies, still called once at
boot exactly as before) and exposed via `ctx` so the new reset route can call all three again
immediately after the delete sweep — the database ends up in exactly the state a genuinely fresh
boot would produce, not a bespoke new one.

```js
// routes/admin-reset.js
app.post("/api/admin/reset-demo-data", auth(), requireRole(["admin"]), (req, res) => {
  if (req.body?.confirm !== "RESET") return err(res, 'Type RESET to confirm this irreversible action');
  const allTables = db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
  ).all().map(r => r.name);
  const toReset = allTables.filter(t => !PRESERVE_TABLES.has(t));

  db.exec("PRAGMA foreign_keys=OFF");   // same bracketing idiom this codebase's own
  db.exec("BEGIN");                     // table-rebuild migrations already use
  try {
    for (const t of toReset) db.exec(`DELETE FROM ${t}`);
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); db.exec("PRAGMA foreign_keys=ON"); return err(res, e.message, 500); }
  db.exec("PRAGMA foreign_keys=ON");

  seedAdmin(); seedTestFixtureAdmin(); seedSigningCert();  // re-bootstrap, same as a fresh boot
  logAdminEvent(req.user, "RESET_DEMO_DATA", "system", "", { tablesCleared: toReset.length });
  ok(res, { reset: true, tablesCleared: toReset.length });
});
```

Table names in the `DELETE FROM` loop come exclusively from `sqlite_master` filtered against a
fixed internal `Set` — never from request input — so there's no injection surface despite the
string interpolation. `GET /api/admin/reset-demo-data/preview` (same file) returns the live
preserve/reset arrays unauthenticated-to-content (still `admin`-gated) so the frontend never has
to hardcode the table list either.

**Frontend** — new admin-only **"Danger Zone"** tab (`AppSettingsPage.jsx`, `DangerZonePanel`): a
red-tinted warning card naming exactly what's preserved vs. reset in plain language (explicitly
including "your own account"), two live scrollable chip lists sourced from the preview endpoint,
a text input that must exactly match `RESET` before the button enables, and — on success — a
forced modal showing the fresh generic login credentials before calling the exact same
`localStorage.removeItem(TOKEN_KEY); window.dispatchEvent(new Event("cargodesk:logout"))`
sequence `src/api.js` already uses on any 401, so the now-invalid session is torn down through
the one existing mechanism rather than a second bespoke logout path.

**Deliberately not exercised end-to-end in the automated suite** — the same class of decision
this codebase already made for `POST /api/sanctions/sync|sync-csl|import-csv` (v0.72.2's own
changelog: "destructively replaces the live synced dataset other tests depend on"). Running the
real wipe path inside `npm test`'s shared-process suite would destroy this dev database's own
accumulated history on every CI run. `tests/admin-reset.test.js` (13 assertions) covers only the
fully safe guardrails — preview shape/content, the confirmation-string gate (missing/wrong/
lowercase all rejected), and the admin-only role gate on both endpoints. The real destructive
path was instead verified directly, once, against the actual dev database, backed up first: the
server was stopped, `cargodesk.db`/`-shm`/`-wal` copied aside, restarted, baseline counts recorded
(71 carriers / 16 users / 160 shipments), a scratch shipment created, the real
`POST /api/admin/reset-demo-data` call made with `confirm: "RESET"`, and the response and
resulting state confirmed exactly as designed — 68 tables cleared, carriers still 71, `users`
collapsed to just the two generic seeded accounts, shipments at 0, `app_settings` (including the
idle-timeout config from v0.85.0) fully intact — before the original database was restored from
the backup and every original count (71/16/160) confirmed back exactly.

### 8.22 Shipment Edit-Locking (added v0.88.0)

```
Direct request: two edit-capable users (admin/operator/occ_bk) on the same shipment at the same
time can produce conflicting writes, and this app has no field-level merge/conflict resolution
anywhere — not on the shipment record, not on any of its sub-resources (containers, parties,
schedules, cost lines, ...). Rather than build per-field optimistic concurrency across dozens of
already-shipped forms, this ships a coarser, first-come-first-served pessimistic lock scoped to
the whole shipment: whoever opens it first for edit keeps every edit control on every one of its
pages until they leave; everyone else sees the exact same read-only experience a Viewer role
already gets, for as long as the lock holds.
```

**New `shipment_edit_locks` table** — one row per currently-locked shipment (`shipment_id` is the
primary key, so at most one holder ever exists per shipment): `locked_by_id`/`locked_by_name`,
`locked_at` (when this hold started — survives a renewal), `last_heartbeat_at`/`expires_at` (moved
forward by every renewal). No manual force-unlock exists — a stale lock (crashed tab, closed
browser, lost connection) self-clears once 30 minutes pass with no renewal, the same idle-timeout
window `useIdleLogout` (§8.9) already uses for the unrelated concept of a genuinely inactive
session, chosen independently here rather than sharing that setting (a security team shortening
the idle-logout window for other reasons shouldn't silently also shrink this unrelated grace
period).

**Two routes on `routes/shipments.js`**, both gated by the same `shipmentWrite` role check
(`admin`/`operator`/`occ_bk`) every other shipment-write route already uses — a Viewer or
trade_manager account can't reach either one, since they can't edit shipments regardless of any
lock:
- `POST /api/shipments/:id/edit-lock` — acquire-or-renew-or-report. A first-ever or expired lock
  is claimed outright; the current holder calling again is a renewal (`locked_at` preserved,
  `expires_at` pushed forward, no broadcast — nothing actually changed for anyone else watching);
  anyone else gets back `{ownedByMe:false, lockedByName, ...}` with **no error status** — the 200
  response is the caller's cue to render read-only, not a failure to handle.
- `DELETE /api/shipments/:id/edit-lock` — explicit release, a safe no-op if the caller isn't the
  current holder (never lets B accidentally clear A's hold by calling release speculatively).

**No new WebSocket infrastructure** — reuses the existing per-shipment `shipmentSubs` Map (§8.7)
via a new `broadcastEditLockChange(shipmentId, payload)` helper, sibling to `broadcastMessage`,
emitting a new `edit_lock_changed` frame (`{locked, lockedById, lockedByName, expiresAt}` or
`{locked:false}`) only when the holder actually *changes* (acquired, released, or expired-and-
reclaimed) — a same-holder renewal broadcasts nothing, so a locked-out viewer's UI doesn't flicker
every heartbeat.

**Frontend wiring is in `App.jsx`, not any one page component** — deliberate, since the lock is
whole-shipment (every sub-page, plus the full edit form) and `ShipmentHeaderBar` (the one
component mounted across most sub-pages) is *not* mounted on the edit form itself. A `useEffect`
keyed on `[selectedId, roleCanEditShipments, user?.id]` acquires on mount, renews every 5 minutes,
opens its own WS subscription for live push, and releases on cleanup (navigating away, or losing
edit-capability mid-session, e.g. an admin switching to the viewer role) — but only if this
specific effect instance's own `owned` flag was true, so a locked-out viewer's cleanup never
issues a pointless release call. The lock state then **downgrades `canEditShipments` itself**
(`AuthContext`'s value, computed in `App.jsx`) rather than threading a second prop through the
~30 files that already check that one flag ad hoc — cheaper than the alternative, and correct
because the downgrade is guarded on `shipmentLock.shipmentId === selectedId`, so it can never leak
into an unrelated page that happens to render while some other shipment's lock state is still in
memory. `ShipmentHeaderBar` surfaces a small `🔒 Locked by {name}` pill (visible on every
sub-page); the existing role-based View Only banner on Overview (`ShipmentDetailPage.jsx`) grew a
second branch so a lock-caused read-only state gets accurate wording instead of the pre-existing
"contact an admin for permissions" copy, which would have been actively wrong for an edit-capable
user who's simply locked out.

**A real bug found only through live two-browser verification, not the standalone test suite**:
the first CDP verification pass using two Puppeteer pages in the *same* browser context appeared
to show the release-on-navigate path silently failing — the lock stayed attributed to the original
holder no matter what. Root cause was in the verification harness, not the app: two pages sharing
one browser context share `localStorage` per-origin, so the second simulated user's page load
silently overwrote the first user's auth token in the one shared store, making the first user's
own release call authenticate as the second user instead (confirmed via a temporary
`reqUserId`/`existingLockedBy` server-side log — they didn't match, but not for the reason
initially assumed). Fixed by using `browser.createBrowserContext()` for genuinely isolated storage
per simulated user — the real two-context repro then passed cleanly end to end, including the
live badge appearing/clearing with no page reload.

**Deliberately out of scope**: an admin "force unlock" override (the 30-minute auto-expiry was
judged short enough on its own) and per-field/per-tab locking (would need instrumenting the same
~30 files this design specifically avoided touching). `tests/shipment-edit-lock.test.js` (20
assertions) covers acquire/renew/release/non-holder-release-is-a-no-op/re-acquire-after-release/
404-on-unknown-shipment via pure HTTP; the 30-minute real-clock expiry itself isn't exercised
automatically, the same accepted gap this codebase already has for other short-of-an-hour
time-based rules with no backdating endpoint (§8.16's own AR-aging-boundary note).

### 8.23 Shared Table System (added v0.91.5)

The Shipments list has the app's richest table: Excel-style header checklists, free-text search,
sort, server-side paging, resizable columns. `routes/shipments.js` implements it inline and
`ShipmentsPage.jsx` owns the matching client state. v0.91.5 extracted the reusable core so the
other list pages can adopt the same behaviour without each growing a private copy that drifts, and
migrated **Quotes** as the pilot. Shipments itself is *not* yet moved onto it (M13).

```
   client                                                   server
   ──────                                                   ──────
   useTableQuery  ── fetchPage(params) ──► GET /api/<x>?status=A&status=B&search=…&sort=…&limit=50&offset=0
   (state, debounce,                         load rows → map → access filter   (caller's own route code)
    stale-response guard)                        │
        │                                        ▼
        │                                   lib/tableQuery.js
        │                                     applyColumnFilters → applySearch → applySort → paginate
        │                                        │
        ◄──────── { results, total } ────────────┘
        │
   useTableQuery ── fetchOptions() ──► GET /api/<x>/filter-options  (registered BEFORE /:id)
                                             filterOptions(<whole access-filtered set>, columns)
        │
        ▼  rows / options / filters / handlers
   TableToolbar (search · sort · Clear)   +   DataTable (headers ← ColumnFilter, body, ActionMenu, Pagination)
```

**Split of responsibility.** `DataTable` is purely presentational: it renders whatever rows,
filters and options it is handed and reports intent through callbacks. `useTableQuery` owns state
and fetching. `lib/tableQuery.js` owns the server semantics. A page supplies only its column
definitions (one `key`, `header`, `render`, optional `filter`), its `fetchPage`/`fetchOptions`, a
module-level `filterKeys` array, and — on the server — a `{ param: row => value }` column map that
is shared between filtering and the checklist source so the two cannot disagree.

**Conventions** (the behavioural ones are each covered by a test in `tests/quoting-rfq.test.js`,
`useTableQuery.test.jsx` or `DataTable.test.jsx`; the first four fail silently if broken):

| Convention | Why |
|---|---|
| A column filter is sent as **repeated params** (`?status=A&status=B`), never comma-joined | Shipments' columns are ids and codes; a customer name ("Smith & Sons, Ltd.") contains a comma, and splitting it would turn one value into two that match nothing. A single value still works, so callers that predate multi-select are unaffected. |
| Absent param = no filter; **present-but-empty param = show nothing** | `ColumnFilter` reports `null` for "all selected" and `[]` for "deselect all". `tableQs()` in `api.js` emits a bare `key=` for `[]`; the server reads it as an empty set that matches no row. Collapsing it into "no filter" would make Clear-all silently show everything. |
| Checklist options come from the **whole access-filtered visible set**, not the current page or the filtered subset | Otherwise unchecking a value removes it from its own list, and paging would change what can be filtered. It must also run after the same access filter the list uses, or it would leak values from another office's records. |
| `useTableQuery` discards any response older than the newest request (`seq` ref) | Two quick filter changes can resolve out of order; without the guard the slower, older result overwrites the current one. |
| `filterKeys` is a module-level constant | The hook documents a stable array as a requirement: its fetch callback lists `filterKeys` as a `useCallback` dependency. An inline array would not loop today (the mount effect deliberately ignores its dependencies), but it makes that callback unstable, so keep it module-level. |
| Any filter, sort or page-size change returns to page 1; paging alone does not | Otherwise a narrowed result set can leave the user on an empty page 7. |

`GET /api/quotes` (`routes/quotes.js`) is the reference route: `customerId` stays a SQL
predicate (it is not a column checklist), everything else runs through the pipeline above, and
`Route` is a *derived* column (`${pol}→${pod}`) whose option list and filter share one
definition. The old Status `<select>` was removed from `QuotesPage` — the Status column header is
now the single way to filter that column.

**Contracts is the second adopter, and it differs from Quotes in four ways** worth knowing before
migrating the next list:

- **A sibling endpoint, not an in-place change.** `GET /api/contracts` has other callers with their
  own param meanings — the Schedules page's contract search (`carrier` is a partial match there) and
  the Health panel — and an empty `status=` there means "no filter", the opposite of the table's
  "empty selection shows nothing". Repeated array params would also crash its `status.trim()`. So the
  table view is `GET /api/contracts/table` + `GET /api/contracts/filter-options` (both registered before
  `/:id`), and the old route is untouched apart from sharing an extracted `hydrateContractRows()`.
  Quotes could change in place only because nothing else depended on its params.
- **Filtering runs in JS over per-contract summaries, not in SQL.** Each summary carries just what
  filtering, search and sort need (number, carrier, account, dates, status, the set of `POL › POD` route
  labels, the container types). Only the visible page is then fully hydrated (legs, rates, routings).
  This is what lets one implementation serve both `contract_source` modes: in `remote` mode the
  monolith pages through the service's own `/internal/contracts` (200 per page) and builds the same
  summaries, so **the Contract Management Service needed no change** — it cannot share the monolith's
  `lib/` (its Docker image contains only `services/contract-management/`). The cost is loading every
  contract's summary per request, which is fine at this list's scale (tens to low hundreds).
- **Multi-valued columns.** A contract has several legs and several container types. A column getter
  in `lib/tableQuery.js` may therefore return an array: the row matches when ANY value is selected, and
  `filterOptions()` lists each value separately. A contract with no values never matches a selection.
- **A non-column filter.** "Active as of" (a single date) is not a header checklist, so
  `useTableQuery` gained optional `paramKeys` for plain scalar params: sent only when set, counted by
  `hasFilters`/`canClear`, reset by `clear()`, changed with `setParam()`.

The page's old carrier/status/DG/container-type dropdowns and its Search button were removed for the
same reason Quotes' Status dropdown was. Covered by `tests/contracts-table.test.js` (54 assertions,
including a regression block for the older endpoint) and four new `useTableQuery` tests.

**Opportunities is the third adopter and needed nothing new.** It is Quotes' twin — same office-scoped
access filter, same in-JS paging, same response shape — and its only other caller (the Dashboard's
pipeline card) passes just `limit`, so `GET /api/opportunities` changed in place, with `customerId` /
`assigneeId` staying SQL scopes. Worth recording for the next migration: the build passed with a
runtime `ReferenceError` in it. The modals below the list still called the removed `load()`, which
only threw on the first row click; it was caught by driving the page in a browser, and a scope-aware
no-undef pass over the file (Babel parse + `scope.hasBinding`) catches the same class statically.

**Customers is the fourth adopter.** It follows Contracts' shape (a `/table` sibling, because
`GET /api/customers` has three other callers — `CustomerCombobox`'s typeahead and its `role` scope, and the
Schedules page's search — whose `city` is a partial match and whose empty values mean "no filter"), with
three particulars:

- **One load, not summaries.** A customer row is already its final shape (no legs or rates to hydrate),
  so `loadAllCustomers()` reads the whole registry — `SELECT … ORDER BY company_name` locally, or a single
  call to the Customer Service's `/internal/customers` (called without paging it returns a bare array of
  every mapped row) — and everything after runs through `lib/tableQuery.js`. **The Customer Service needed
  no change.** Derived roles are always resolved locally, whichever `customer_source` is set, because they
  are a `UNION` over `shipments`/`shipment_parties`, which never leave the monolith.
- **A multi-valued Roles column plus a separate scope.** A customer can be Shipper, Consignee and Bank at
  once, so `roles` is an array column (matches on ANY selected role; a customer never used in a role
  matches no selection). The segmented "Trading Customers / Service Providers" control is a different
  thing: it sends one comma-joined `role` scope (the category→roles mapping stays in the frontend's
  `CUSTOMER_ROLE_CATEGORIES`), applied *before* the column filters and ignored by `/filter-options`, so a
  category never shrinks the Roles checklist. The control's highlight is derived from `filters.role`
  (a view onto the param, not separate state), so Clear resets it and it cannot disagree with what is sent.
- **Not every column is filterable.** Phone, email and website are near-unique per customer, so a
  checklist would only duplicate the search box; they stay search-only (search reaches phone and email).

Covered by `tests/customers-table.test.js` (52 assertions, including roles derived from one realistic,
complete Central shipment and a regression block for the older endpoint).

**Freight Audit is the fifth adopter, and the first page with two tables.** Its All Invoices list is Quotes'
twin (scope-filtered through each invoice's shipment, in-JS paging, only the page itself as a caller), so
`GET /api/carrier-invoices` changed in place — `shipmentId` and `carrierCode` stay exact SQL scopes. Its
Exceptions tab is a different data set (open variance/pending *lines*, capped at the 200 worst by
`loadExceptionRows`), so it gets its own pair of routes, `/exceptions/table` and `/exceptions/filter-options`
(two path segments, so `/:id` can't swallow them). Three things worth knowing:

- **The bare `GET /exceptions` array survives unchanged.** The tab's count badge needs the total of *all*
  open lines whatever the table is filtered to, and two existing tests rely on its exact shape, so the page
  runs two `useTableQuery` instances plus that one array call. An approve/dispute/create/delete refreshes all
  three through `reloadAll()`.
- **The 200-line cap is deliberately kept**, and it applies before the scope filter as it always did — a
  scoped caller can see fewer than 200, and the Exceptions checklists are built from those same lines.
- **Three money columns** (Amount / Expected / Variance) use the fixed-width right-aligned block centered in
  its cell, so each header sits centered over its amounts while the digits stay aligned.
- `lib/tableQuery.js`'s `blanksLast` gained `{ desc: true }` (blanks stay last in both directions) for
  "latest invoice date first".

Covered by `tests/freight-audit-table.test.js` (69 assertions across both tables, against two realistic,
complete Central shipments with real 40HC containers and a real contract-rate variance).

**Credit Overrides is the sixth adopter, and the first that filters in the browser.** Every earlier page runs
its filters on the server; this one does not, on purpose. Its rows come from `GET /api/credit-overrides/queue`,
which is (a) bounded by nature — only shipments currently blocked by a credit hold or an over-limit customer,
never paginated; (b) an expensive per-request computation (per-customer AR exposure, plus a remote-customer
branch); and (c) authorization-bearing — `canAct` and the trade-manager scoping are decided *inside* its loops.
A server table view would have meant refactoring that security-sensitive code and running the computation twice
per refresh (once for rows, once for checklist options). Instead the page fetches the queue once into a ref and
`useTableQuery` runs against it through `src/utils/localTableQuery.js`:

- **Rows and options share one response.** `fetchPage` and `fetchOptions` both await the same cached promise, so
  the initial load makes one request; filtering, sorting, searching, paging and Clear make none. An approve or
  release calls `refresh()`, which drops the cache and reloads — one request.
- **No server change at all.** The endpoint, its role gate and its tests are untouched.
- **The two implementations are pinned together.** `localTableQuery.js` is `lib/tableQuery.js` in ES-module form
  plus a `queryRows` pipeline, and `localTableQuery.test.js` feeds every case through both and requires identical
  answers (three deliberate breakages of the client module — empty selection as no-filter, non-numeric option
  sort, first-value-only multi-valued matching — each fail it). One intended difference is pinned in the test:
  `null` means "no filter" on the client. Change one file, change the other.
- **When to pick this tier:** only when the whole set is small *by nature* and delivered in one response. A list
  that can grow (invoices, customers, contracts) stays server-driven; nothing about this tier scales.

**Schedule Search is the seventh adopter, the second client-side one, and deliberately the lightest touch.** It is a
search *tool*, not a browse list: a structured form (contract #, carriers, account, POL/POD, Pick-up/Delivery,
routing term, as-of date, status, container mix) is its filter, and its results are grouped by contract number with
expandable headers, selectable rows that open an inline sailings panel, and a BEST badge on the cheapest Buy Rate.
`DataTable` cannot express grouping, row expansion or per-row emphasis, so a full migration would have meant building
all three into it first — the largest and riskiest option, and the user chose the light one instead: keep the layout,
add what the shared table adds.

- **One request, then browser-side.** A search needs POL, POD and an as-of date, so it is narrow by construction. The
  page asks the unchanged `GET /api/contracts` for up to `RESULT_CAP` (200, the server's own page cap) contracts in one
  request and runs header checklists (Contract #, Carrier, Named Account, Route, Status), a sort and paging over them
  through `useTableQuery` + `localTableQuery.js`. More than 200 matches shows a visible notice with the true total,
  never a silent cut-off. Server paging is gone, and BEST is now judged across everything the filters let through
  instead of only the page on screen (it used to be per server page).
- **Route is multi-valued** — every leg's "POL › POD", the labels the row's leg pills show — so a contract matches when
  any leg is selected. "Cheapest first" exists only once containers are chosen, and unpriced contracts sort LAST.
- **The regression risk was the open sailings panel**, which holds fetched state. It must survive a re-sort and must
  close when a filter or page change takes its row out of view (else an invisible selection reappears later). Both are
  covered in a real-browser check, and the page never gates rows on the hook's `loading` flag, which would unmount it
  on every filter change. A new search resets the table first, so a stale filter cannot hide the new results.
- `TableToolbar` omits its search box when given no `onSearch` — a second text box over a page whose form is already
  the search would only confuse. Pure logic is in `src/utils/scheduleResults.js` with its own unit tests.

**Space Configurations is the eighth adopter, the third client-side one, and the last of Wave 1.** It was assessed on
2026-09-19 (a flat table whose data is an App-level prop, not grouped rows) and deferred; it came back on 2026-09-20 as a
mockup-first change — split Trade Lane into **Origin Trade** and **Destination Trade** — and was built once the
interactive mockup was approved. Decisions taken with the user: layout **C** (one "Trade" heading over the two columns);
the shared filters and search; **Confirmed keeps its cells exactly as they are and its header is a sort-only control**;
TEU and Effective Period are plain headings.

- **Client-side over the prop, no new endpoint.** `SpaceConfigurationsPage` fetches nothing for its list: `allocations` is
  App-level state (loaded once, patched on create/edit/delete) that the bell, Landing, Dashboard's Consumption view and
  the Archive page also read, each row already carrying the server-computed `confirmedTEU`/`pendingTEU`/`rejectedTEU`/
  `remainingTEU`. A server table endpoint would have been a second copy that could disagree with the one every other
  screen reads. The page runs `useTableQuery` + `localTableQuery.js` over its own prop and re-runs when the prop changes.
  The server's figures pass through untouched; the only figure the table derives is consumption (confirmed ÷ awarded —
  the percentage already printed under the TEU bar). The Confirmed **sparkline stays a per-carrier trend, not
  consumption**, and is never sorted or filtered.
- **Pure logic in `src/utils/spaceConfigTable.js`** (24 unit tests): the row view-model (`buildSpaceRows`), the status
  wording (Future / Active / At Limit / Over Limit — "Ending" stays unreachable, since only `endDate ≥ today` is listed),
  the alert level and bar colour, the MQC flag (urgent once ≥ 70% of the period has elapsed), the filter columns, the four
  sorters and the search text (carrier, carrier name, ports and port names, route, contract, notes).
- **Origin / Destination Trade.** `originLane`/`destLane` were already stored separately (`allocations.origin_lane`/
  `dest_lane`); the table just gives each its own column. Only some rows store them (one of seven in the dev database), so
  a missing side is **derived from its port's primary lane** — the very lookup the Add/Edit form uses
  (`GET /api/port-locations/:code/lanes` → `primary`) — and drawn as a **dashed** pill, versus a solid one for a stored
  lane; a side whose port has no lane stays empty. Lookups run once per port per page visit, only for the sides that need
  one (`portLookupsNeeded`), and the table waits for them so lanes never pop in. **A failed lookup costs only that port its
  name or lane — it can never blank the table** (every load ends in `null`, even one that throws before returning a
  promise). Saving an older configuration from the form stores the lanes the form shows, so it writes them to the database.
  Blank lanes never appear in a checklist (`filterOptions` never offers blanks), so a row with no lane on a side drops out
  as soon as that column is filtered — the rule every shared table follows.
- **Port names** come from the same per-port lookups (`api.ports.get`) and appear beside each route in the Name / Route
  checklist and in search. (The API object is `api.ports`, not `portLocations`: the page's unit-test mock had originally
  invented the wrong name, the tests passed, and the real page came up empty. The mock now mirrors the real object.)
- **`DataTable` gained opt-in abilities; none changes any other table.** `column.group` (a shared heading over adjacent
  columns → a two-row header); `column.sortOptions` (a **sort-only header control**, `ColumnSort`, for a column worth
  ordering but not picking from — lit only while the table's sort is one of *its* options, with a small marker, `TEU` or
  `%`, naming what is sorted); `rowAccent(row)` (the alert stripe — reserves its 3px on every row and the header so the
  columns stay aligned); `scrollX` (scroll sideways instead of clipping); and `uppercaseHeaders` (a header *button* does not
  inherit `text-transform`, so every table has always shown filterable headings in the case they were written in, beside
  uppercase plain ones — this table opts into uppercase throughout, the others are unchanged). The shared `LanePill` draws a
  lane code with a visible fill: NAM/CAR/SAM/OCE map to `Badge`'s "default", which paints the card's own colour, so they used
  to read as bare text beside a green EU-N.
- **Width.** Measured in the running app, the columns have 1,143 px of room in a 1500 px window, 1,009 at 1366 and 1,563 at
  1920. The ten columns total 1,098 px, so this is the first table to use `scrollX`: at 1366 it scrolls sideways (the ⚙
  menu stays reachable) instead of clipping Status and Actions. Saved column widths from the old 8-column layout are
  ignored once (`useResizableColumns` discards an array of the wrong length) and the defaults apply.
- **Sorting lives only in the Confirmed header** (awarded TEU and consumption, each both ways; ties keep their incoming
  order) — there is no Sort dropdown in this page's toolbar.
- **Tests.** `SpaceConfigurationsPage.test.jsx` (32) — its first blocks were written *before* the migration and pin what a
  row shows (server figures, status wording, alert stripe, MQC, cog menu); the rest cover the trade split, filters, search,
  the Confirmed sort, the props-driven refresh and the form. The new behaviours were mutation-checked (six deliberate
  breakages, all caught). A real-browser pass covered all seven live rows, both themes, 1366 vs 1500 px and the form.
- **A latent bug this exposed and fixed.** The Add/Edit form's lane loader tested `setLane.toString().includes(unlocode)` —
  the source text of a React state setter, never true — so *opening Edit swapped a deliberately chosen non-primary lane for
  the port's own primary lane*. It now keeps the stored lane and only refreshes the options list; choosing a different port
  still re-derives it. The form's "Trade Lane Route" pill pair became two cards, **Origin Trade** and **Destination Trade**
  (each with the lane's full name and the port it came from); Override swaps them for two selectors.
- Not changed: the Archive page and the Dashboard keep their own local `LanePair` copies (they were not part of the mockup).

A visual rule learned on the way: a column whose cell is a `Badge` must declare `align: "center"`. `Badge` sets
`alignSelf: "center"`, which overrides `DataTable`'s left alignment, so in a left-aligned column the badge floats to
the middle of its cell while the header stays left (Contracts' Carrier and DG and Credit Overrides' Block had this;
Shipments avoids it by centering Contract and Status).

### 8.24 Master Data Registries: Loop Codes & HS Codes (Loop Codes v0.90.1, direction v0.91.5; HS Codes v0.91.5)

Two small reference registries under Master Data. Both are **local to the monolith** — like
`duty_rate_chapters` they are not mirrored to the MDM microservice (§8.1), so `mdm_source=remote`
has no bearing on them.

**Loop Codes.** `loop_codes` names a carrier's service loop ("AL1") with frequency/round-trip
metadata; `loop_code_ports` is its ordered rotation, each stop referencing `port_locations` directly
rather than storing coordinates. A shipment header's live-derived loop string resolves through
`GET /api/loop-codes/resolve` (which returns `null` rather than 404 on a miss) into
`LoopRouteModal`, and `LoopMapExplorerPage` draws every loop at once — both reuse `mapCore.jsx`.

v0.91.5 made the rotation *directional*. A loop is really two legs — outbound and return — and the
earlier flat list forced the UI to guess which stops belonged to which by port longitude, which is
wrong for any loop that isn't a clean east–west line. `loop_code_ports.direction` (`'EB'|'WB'`,
default `'EB'`, added by an idempotent `ADD COLUMN IF NOT EXISTS`) records it explicitly.
Decisions worth keeping:

- **A port may appear in both directions** (a hub such as Rotterdam is called on the way out and
  back), so the two columns are independent lists, not a partition of one.
- **The flat `sequence_order` survives.** The rotation `PUT` still takes the whole rotation and
  full-replaces it, concatenating Eastbound rows then Westbound rows into `sequence_order`. Every
  pre-existing consumer that reads a single ordered list is unchanged.
- **Convention, not geography:** transatlantic Europe→US is Westbound; transpacific Asia→US is
  Eastbound. `LoopRouteModal` now reads `direction` (`WB` iff `=== "WB"`, anything else Eastbound)
  and renders a real single-stop leg rather than hiding it behind an "empty" message.
- **Data provenance.** AL1 carries the publicly-sourced Hapag-Lloyd Gemini rotation. The other five
  seeded loops (AL5, ME9, PL2, PL7, TP3) have correct directional structure but their port lists are
  **not verified against a public source** (M14).

**HS Codes.** `hs_codes` is a curated set of real 6-digit Harmonized System codes
(`data/hs-codes.json`, 48 entries, seeded by `scripts/import-mdm-data.js`) with a 2-digit
`hs_chapter`. It is deliberately **not** `commodities` (CargoDesk's internal freight-cargo grade
catalogue) and not `duty_rate_chapters` (chapter-level duty percentages) — three registries that
answer three different questions and were kept apart rather than overloaded. `hs_chapter` matches
`duty_rate_chapters`' shape for a soft join but carries no foreign key, so either can be edited
freely. `routes/hs-codes.js` offers CRUD (writes: admin and operator, validating 6-digit code and
2-digit chapter), a typeahead `/search`, and `/eu-lookup`.

`/eu-lookup` proxies tariffnumber.com's free V1 `cnSuggest` endpoint **server-side and never
persists the response**: that service's terms forbid storing or caching its data, so the design is
a pure pass-through (HTML stripped, entities decoded) that the user copies a code out of by hand.
Do not add a cache to it. The picker on cargo forms is `HsCodeCombobox` (typeahead plus a browse-all
modal with chapter chips) backed by `/search`; a legacy free-text value that isn't in the registry
still displays as entered rather than erroring, since old shipments predate the registry. The draft
container row on `ShipmentFormPage` remains free text (classic-themed, outside the Trade Horizon
scope of this pass).

---

### 8.25 Financials Navigation Group (added after v0.91.5)

Quotes, Opportunities, Reports, Freight Audit and Credit Overrides used to sit in three places: Quotes (with
Opportunities nested under it) and Credit Overrides and Reports at the top level, Freight Audit inside the Dashboard
group. They are now one foldable **Financials** group in the sidebar, directly after Dashboard, with a real hub page
(`FinancialsPage.jsx`, `#financials`) built like Master Data → Finance (`MdmFinancePage.jsx`): the sidebar parent is a
page of cards rather than a bare label, each card is a direct way in, and the sidebar keeps its own link to every child.
It was designed mockup-first with the user; the decisions were the group's position (after Dashboard), its name
(Financials), the child order (Quotes, Opportunities, Reports, Freight Audit, Credit Overrides), Opportunities **beside**
Quotes rather than under it (which replaced the nesting described in §8.20), and Credit Overrides **inside** the group.

- **Nothing about the pages changed.** Every child keeps its own page key and address (`#quotes`, `#opportunities`,
  `#reports`, `#freight-audit`, `#credit-overrides`), so bookmarks, the notification bell (it opens Quotes and Reports) and
  every `navigate("quotes")` call keep working. The only new address is `#financials`, gated by the same
  `api_shipments_enabled` switch as the pages under it. Dashboard's group now holds Space Configurations and Archive;
  Freight Audit no longer lights it up.
- **One access rule, two consumers.** `src/utils/financialsNav.js` (`visibleFinancialsPages`, 10 unit tests) decides which of
  the five a person sees, and App.jsx feeds the same list to the sidebar group and to the hub's cards, so a card can never
  point at a link the sidebar hides. The rules are the ones each link already followed on its own — grouping moved the links,
  it did not change who gets them: Quotes, Opportunities and Freight Audit for every role; **Credit Overrides** for admin,
  operator and trade_manager (the roles the backend queue accepts); **Reports** for admin, anyone with finance access, or a
  trade_manager (whose lane-scoped Invoice Collections override lives there), and only while the finance view is enabled in
  Application Settings. The module switch (`isEnabled`) is applied on top. The group shows for everyone, since three of its
  pages are open to every role.
- **Credit Overrides was deliberately a standalone top-level link** (TKT-GLWMFP: not under a section that is hidden from a
  trade_manager, so the one action only they may take stayed one click away). Inside a collapsed group it is one fold away,
  so **the group unfolds by itself whenever one of its pages is open** — a sidebar click, a bell link or a bookmark. That
  effect is keyed on the page alone: folding the group by hand while on one of its pages sticks until you move to another,
  and opening the hub itself leaves the fold as it was. The fold persists under `cd_navfold_financials`; the old
  `cd_navfold_quotes` key is simply never read again.
- **The hub's figures** are each page's own number, fetched by the hub: quotes and opportunities (the list endpoints'
  `total`), the open freight-audit exceptions (the same bare array the Freight Audit tab badge uses) and the credit-blocked
  shipments (`GET /api/credit-overrides/queue`, which is already scoped to the viewer, so a trade manager sees their own lane's
  count). Reports has no figure. A count that fails to load — even one that throws before returning a promise — only leaves
  its card without a number. Only the cards on show are fetched.
- **Tests.** `financialsNav.test.js` (the role matrix), `FinancialsPage.test.jsx` (cards, counts singular/plural, failure
  handling, navigation) and, in `App.test.jsx`, eleven tests that render the REAL shell as different roles and read the real
  sidebar: what is top level, what is inside each group, who sees what, that the group unfolds for a bookmarked page, and that
  Freight Audit lights Financials rather than Dashboard. The new behaviours were mutation-checked (six deliberate
  breakages; two that first slipped through led to tighter assertions). A real-browser pass covered all five pages, the hub
  counts against the live API, deep links and both themes.
- **Not built:** the alternatives that were mocked and set aside — a hub with no children in the sidebar, and one page with
  five tabs (which would have changed every address).

### 8.26 Office-Side Permissions Epic (TKT-Z0LB0W, added v0.91.7, hardened v0.91.8)

A per-shipment-*relative* authorization model — every write action on a shipment's own sub-pages
now asks not "can this user edit shipments" but "is this user's own office on the side of *this
specific shipment* that this specific action belongs to." Six phases, all Released; this section
was never written for v0.91.7 and is added here retroactively, then extended for v0.91.8's own
follow-on fixes.

**Core primitives (`server.js`):**
```
resolveOfficeSideAccess(user, req)
  → { unrestricted: true } for !user / admin / operator / allOffices / offices_allow_all
  → { unrestricted: false, officeIds } otherwise — delegates entirely to resolveOfficeAccess(),
    which already covers every one of those bypasses; a v0.91.8 fix removed a duplicate
    re-check of the same 4 conditions this function used to do itself first (2 DB reads —
    getSettings(), resolveEffectiveOfficeIds() — collapsed to 1 per call)

sideFromAccess(access, shipment)
  → 'export' | 'import' | 'unrestricted', a pure synchronous comparison of access.officeIds
    against shipment.emoOfficeId/imoOfficeId (neither, or both, held → 'unrestricted')

officeSideOf(user, shipment, req) = sideFromAccess(await resolveOfficeSideAccess(user, req), shipment)
  — the per-call convenience wrapper every single-shipment gate below uses

blockIfWrongSide(req, res, shipmentRow, requiredSide)
  — sends the 403 itself, returns true when blocked: `if (await blockIfWrongSide(...)) return;`
```
`GET /api/shipments` (list) resolves `resolveOfficeSideAccess` **once per request**, not once per
row — `sideFromAccess` alone is cheap enough to run per row — so a `myOfficeSide` field lands on
every shipment the list returns; `GET /api/shipments/:id` computes the same field via `officeSideOf`
for the single-shipment case. Since `App.jsx` loads the shipment list once and every Shipment
Details sub-page reads its `shipment` prop from that same in-memory array (not a fresh per-page
fetch), the list route is the field's real source for almost every consumer.

**Client-side mirror**, `src/utils/officeSide.js`'s `canEditShipmentSide(auth, shipment, side)` —
`auth` is whatever `useAuth()` returns (or a matching subset); `false` unless `canEditShipments`,
then `true` for admin/operator/allOffices, else `shipment.myOfficeSide === 'unrestricted' || side`.
The server re-checks on every write regardless — this only decides what renders as editable. Every
consuming page passes `useAuth()`'s own result straight through rather than reconstructing a
matching object by hand (a v0.91.8 audit-fix simplification across 5 pages that hadn't).

**Three distinct gating shapes, chosen per page rather than one blanket rule:**
| Shape | Where | Mechanism |
|---|---|---|
| Fixed-side page | Schedules, Cargo, Carrier Booking, Shipping Instructions — always export-edit | `blockIfWrongSide(..., 'export')` server-side, `canEditShipmentSide(auth, shipment, 'export')` client-side |
| Per-record side | Export/Import Services (the service's own `side` column); Customs Filing (AES/EEI→export, ISF/AMS→import, independently per filing type — Option A from the design review, never one blanket page gate); Documents (`DOC_TYPE_SIDE`: FR01/FR02/CN01/BL01→export by construction; BL01 surrender is export/origin, release is import/destination — surrender happens where the shipper hands back the originals, release where cargo is handed over); Cost Lines (`charge_code_sides`, a code with no row is "shared," ungated) | `blockIfWrongSide`/`canEditShipmentSide` called with the record's own resolved side, not a page constant |
| Role-based | Parties — `PARTY_ROLE_SIDE` (`Customs Broker (Export/Import)`, `Trucker (Pre-carriage/On-carriage)` are side-bound; everything else — Forwarder, Also Notify Party, Bank, Insurance Provider, Agent, NVOCC, Co-Loading NVOCC — stays open to whoever could already write it, since gating the whole shared parties endpoint by one side would wrongly block an import user from setting their own import-side party) | Same primitives, keyed off the role in the request body rather than a fetched record |
| Deliberately ungated | Container Events (shared, cross-side lifecycle by nature — an import user recording Discharged and an export user recording Gate In are both legitimate on the same shipment) | No gate at all, by design |

**A new `vessel_arrived` milestone trigger** opens an ops-automation Kanban ticket addressed to the
**import** office's manager the first time that milestone completes — a handoff notification, not
an authorization mechanism; fires once (idempotent re-run check), and a shipment with no office
manager still gets the ticket, unassigned rather than silently skipped.

**v0.91.8 follow-on: two real write-side gaps closed.** A same-release self-audit (§11's newest
audit-log row) found that Cost Lines' and Documents/Invoices' *write* routes had never actually
been gated, despite their own GET/list routes already filtering reads by the identical
`charge_code_sides`/`DOC_TYPE_SIDE` rule — a wrong-side user couldn't *see* a line or document
their side didn't own, but could still write one, or discover-then-delete one by guessing an id.
Closed via the same `blockIfWrongSide` primitive on every write route in `routes/shipment-ops.js`
(POST/PUT/PATCH actualize+post/POST adjust/DELETE/POST post-batch for cost lines; generate/PATCH/
reverse/mark-paid for documents, plus BL surrender/release). `tests/office-side-permissions.test.js`:
52 assertions (50 at v0.91.7, +2 covering the closed write gap).

### 8.27 Charge Defaults (added v0.91.8)

Master Data → Finance. Lets a Trade Manager predefine a bundle of BUY/SELL charge lines that
auto-applies, once, to every new shipment matching a scope — the "every shipment for Principal ABC
on this lane should start with these 4 lines already on it" problem, previously solved only by
manually re-entering the same lines shipment after shipment.

**Schema** (`lib/schema.js`) — `charge_default_setups` (optional `principal_id`, optional
`movement_type` FCL/LCL/blank, `location_global` boolean, and up to 3 region/country/location
columns *per side* — origin and destination each get exactly one of Region/Country/Location set,
or none at all when `location_global` is true; enforced server-side on save, not just in the UI)
── `charge_default_lines` (type BUY/SELL, `charge_code` from the fixed vocabulary `CostLineForm`
already uses, description, currency, amount, `sort_order`) ── `shipment_charge_defaults_applied`
(one row per shipment, `shipment_id` the PRIMARY KEY).

**Matching engine** (`lib/charge-defaults.js`'s `applyChargeDefaults(shipmentId)`, called from the
top of `GET /api/shipments/:id/cost-lines` — the one endpoint both Cost Entry and Invoice Entry
already fetch on mount, so no separate frontend trigger is needed):
1. Filter `charge_default_setups WHERE is_active` down to those whose principal/movement-type
   either matches or is blank, and whose origin/destination side each independently matches
   (Location exact code, else Country, else Region, else — Global only — unconditional).
2. Rank survivors by **specificity** (a point each for a set principal, a non-global location, a
   set movement type) then by **most-recently-updated** on a tie — a scoring problem the epic's
   own three grouped dimensions turn into a simple comparator, not a weighted-scoring model.
3. The winner's lines are inserted as `shipment_cost_lines` rows, `source='principal_default'`,
   **skipping any `type`+`charge_code` pair the shipment already carries from any source** — a
   contract-generated or manually-entered line for that exact code+direction always wins; the
   default only ever fills a real gap.

**Region resolves from `port_locations.zone_code`, not `countries.region_code`** — a real bug
caught by a dedicated QA pass before ship: `region_code` is empty on all 208 seeded countries,
while `zone_code` is populated and is literally what `/api/regions` was itself derived from. A
region here is a port-level geographic zone, not a strict Region⊃Country containment, so the
matcher reads `zone_code` directly rather than hopping through `countries` at all. The same QA
pass also caught the skip-check being keyed on `charge_code` alone — a manual BUY line for a code
was wrongly blocking an unrelated SELL default of the identical code; fixed by keying the check on
the `type:charge_code` pair, since BUY and SELL are genuinely independent lines.

**Idempotency is claimed atomically, not checked-then-acted** — `shipment_charge_defaults_applied`
is inserted via `INSERT ... ON CONFLICT (shipment_id) DO NOTHING RETURNING shipment_id` *before*
any matching or line-insertion happens; only the caller that gets a row back proceeds, and it later
`UPDATE`s the same row's `setup_id` once the winner is known. Found and fixed same-release (§11):
the original plain `SELECT`-then-`INSERT` check let two concurrent `GET /cost-lines` calls for a
brand-new shipment (e.g. Cost Entry and Invoice Entry both fetching on mount) both pass the "not
yet applied" check and both insert the matched lines twice.

**Admin UI** (`src/pages/mdm/MdmChargeDefaultsPage.jsx`) renders Origin/Destination each as **three
separate dedicated input fields** (Region select, Country combobox, Location port-lookup) with
live mutual-exclusion — picking one clears the other two on that side — rather than one smart
lookup that infers the type, and the charge-line table's Charge Code column is a plain dropdown
over the fixed vocabulary, not a lookup. Both were direct, explicit user requirements after an
early mockup defaulted to the "smarter," more consolidated shape: "some people can barely turn on
a computer, so clear dedicated fields are unfortunately required." `tests/charge-default-setups.test.js`:
33 assertions, including a QA-driven section proving the region-via-`zone_code` and
type+code-keyed-skip fixes hold with real scratch ports/lines, not just in isolation.

### 8.28 GL Export, FX Revaluation & Consolidated Statement Billing (added v0.91.9)

Three financial-integration features. None replaces an existing workflow; each sits beside the
per-shipment accounting pages.

**GL Export** (`lib/gl-export.js`, `routes/gl-export.js`, `routes/gl-account-mappings.js`; UI:
Master Data → Finance → GL Account Mappings, and Financials → GL Export). It turns a date range into
a generic journal-entry CSV (date, account code, account name, debit, credit, currency, memo,
reference) for import into any accounting system. It does not push to a specific system. SELL and
BUY are recognized on different triggers because the two sides are modelled differently:

```
SELL  issued billing document  (ISSUED_BILLING_DOC_SQL: FR01/FR02/CN01 confirmed, or voided with a
      shipment_documents        related_doc_id, i.e. properly reversed by a CN01), by confirmed_at
        → one AR debit per document (control account)
        → one revenue credit per (document, charge code), account from gl_account_mappings
BUY   posted cost line          (no wrapping document exists), by posted_at
      shipment_cost_lines
        → one expense debit per line, account from gl_account_mappings
        → one AP credit per line (control account)

No mapping for a charge code + type → the Unmapped / Suspense control account (counted per batch).
Control accounts AR / AP / Unmapped = app_settings gl_control_account_ar / _ap / _unmapped.
```

Every exported document and line is stamped `gl_exported_at` + `gl_export_batch_id`, and each run
writes a `gl_export_batches` row (range, row count, debit/credit totals, unmapped count) that is
never deleted. Re-running a range therefore picks up only what is new. All amounts are exported
in USD via `costLineEffectiveUsd`. The export originally selected documents on
`status='confirmed'`, which skipped an invoice that had been reversed before its first export. That
left the reversing CN01's negative amount standing alone in the GL. It was found while building VAT
(§8.29) and fixed by moving to `ISSUED_BILLING_DOC_SQL`, the same definition the VAT report uses.

A run **claims its rows atomically** (TKT-OBCQH7, fixed 2026-09-30). It builds the candidate
journal rows first, then stamps them with a conditional
`UPDATE … WHERE gl_exported_at IS NULL … RETURNING id` and exports only what that UPDATE returned.
The stamping and the batch row commit in one transaction. On Postgres a second run started at the
same moment waits on the first run's UPDATE and then finds the rows already stamped, so two runs
never export the same rows. Before this, select, stamp and batch insert were separate statements,
and a crash between them could leave rows stamped with a batch that has no `gl_export_batches` row.
The race cannot be reproduced against the dev pglite database: a request that only awaits pglite
queries runs start to finish before the next request is read. `tests/gl-export-claim.test.js`
therefore drives `lib/gl-export.js` against an in-memory fake that interleaves two runs. It fails
on the pre-fix code, where both runs exported every row.

Known gaps are listed in §11 M15.

**FX Revaluation** (`routes/fx-revaluation.js`, `FxRevaluationPanel.jsx`, Reports → FX Revaluation
tab). This is a report only and writes no journal entries. Access is restricted to finance users by
the route's own check (admin or `canViewFinance`), not `requireRole`.
- *Unrealized:* confirmed, unpaid, non-USD invoices. The value booked at generation
  (`costLineEffectiveUsd` over the document's source cost lines) is compared with `toUsd()` at
  today's live rate.
- *Realized:* paid invoices that have `paid_amount_original` set. Booked value is compared with
  `paid_amount`, which is already the USD equivalent.

Realized gain/loss needed **Mark as Paid** to be extended first. Three new, fully optional columns
on `shipment_documents` — `paid_amount_original`, `paid_currency`, `paid_exchange_rate` — record what
was actually received in the invoice's own currency. Left blank, Mark as Paid behaves exactly as
before. Both loops skip a document whose source cost lines can no longer be resolved.
`shipment_documents` has no cascade from `shipments`, so a document can outlive its shipment.
Without the skip, such a document produced a full "gain" against a $0 booked value. That bug was
found in the live browser pass after the tests had passed.

**Consolidated Statement Billing** (`routes/customer-statements.js`, `CustomerStatementsPage.jsx`,
Financials → Statements). Bills one customer once across several shipments instead of once per
shipment. `customer_statements` carries its own file fields; `shipment_documents` could not be
reused because it is hard-FK'd to a single shipment. `customer_statement_lines` are snapshots that
reference their shipment and cost line by plain TEXT, so a later edit never changes what a
generated statement says it billed.
- **Lifecycle:** `draft` → `confirmed` → paid (`mark-paid`). Only a draft can be voided, and a
  voided statement's lines return to the eligible pool. Reversing a *confirmed* statement is not
  built. A statement accepts a single currency.
- **Eligibility** (`GET .../eligible-lines`, registered before `GET .../:id` — the second time this
  codebase hit the "`:id` swallows a literal path" bug, see CLAUDE.md Key patterns): the customer's
  SELL lines in the date range, on shipments the caller can see, that no live billing document holds.
- **One SELL line, one live billing document** (TKT-2F19XD, decided 2026-09-30). A line may sit on at
  most one invoice or credit note (FR01/FR02/CN01, draft or confirmed) or one statement that isn't
  voided. `lib/billing-holds.js` (`billingHolds`, `describeHolds`) is the one implementation. It is
  used by statement generation, `eligible-lines`, `POST /api/shipments/:id/documents/generate` and
  the cost-lines list, whose SELL lines carry `billedOn`. Deleting a draft invoice, voiding an
  invoice (a reversal voids it) or voiding a draft statement frees the lines. The rule used to hold
  one way only: a statement skipped invoiced lines, but `generateInvoices()` billed every SELL line,
  so a statement-billed line went onto the next FR01 too. Reproduced live before the fix.
  - Both generate routes check before rendering the PDF. Rendering waits on the network, so they
    check again under `SELECT … FOR UPDATE` on the lines' shipments, in the same transaction as the
    insert. A concurrent statement and invoice for the same shipment therefore can't both succeed.
  - Statement generation also refuses a line that is not on one of that customer's shipments. The
    line list comes from the client.
  - Invoice Entry (`generateInvoices`, `billableSellLines`) bills only unbilled lines. It still
    includes the lines of the draft a regenerate replaces, shows a "BILLED · …" chip on held lines,
    and refuses with a message naming the documents when nothing is left. Regenerating after a
    confirmed invoice used to bill every line again.
  - A CN01 now records its reversal lines in `sourceCostLineIds`. The UI never passed them, although
    the VAT test did; no CN01 existed in the dev data yet. Recording them means the credit note holds
    those lines, and GL Export and the VAT report net the reversed invoice through them.
- **Scope** (TKT-6T97DY, decided 2026-09-30): a statement is visible only when the caller can see
  every shipment on it, using `applyShipmentAccessFilter`, the same rule as `GET /api/shipments`. The
  list filters, detail and download answer 404, and `eligible-lines` offers only lines on visible
  shipments. Admin and operator see everything. A line whose shipment was deleted counts as out of
  scope for a restricted caller. There is deliberately no finance-access gate on top: every role
  keeps the Statements page. Reproduced live before the fix: a POL-scoped `occ_bk` user could list,
  read and download another office's statement.
- **Credit gate:** generation applies the same credit-hold and over-limit block as every other
  billing path, with no override route yet.
- **Reconciliation:** a contract SELL line that sits on a live statement counts as billed in
  §8.30's rules, so reconciliation locks it instead of deleting it.

`tests/gl-export.test.js` (24), `tests/gl-export-claim.test.js` (6, pure unit test),
`tests/fx-revaluation.test.js` (22), `tests/customer-statements.test.js` (51),
`src/utils/invoiceGenerator.billing.test.js` (8).

### 8.29 Tax / VAT Handling (added v0.91.10)

Before this, VAT existed only as a per-line rate on SELL lines. BUY lines had their rate forced to 0
server-side, so input VAT could not be recorded. Invoices showed neither party's VAT number, and
no report said what a legal entity owed.

- **Rates and treatment per cost line** (`routes/shipment-ops.js`, `resolveVat()`). `vat_rate`
  now applies to both sides: output VAT on SELL, reclaimable input VAT on BUY. A new
  `vat_treatment` column — `standard` | `zero_rated` | `reverse_charge` | `exempt` — separates the
  three legally different ways a line carries 0%. Any non-standard treatment forces the rate to 0,
  and a reversal copies the original line's treatment.
- **Supplier and customer tax numbers on invoices.** The supplier's number is stored per legal
  entity on `branches.tax_registration_number` (Organization → Branches). The customer's is not a
  `customers` column; it comes from the existing `customer_identifiers` table (type VAT, per
  country, `is_primary`). `resolveInvoiceTaxInfo(shipment)` (`src/utils/invoiceGenerator.js`)
  resolves both:
  - branch via the EMO office, else the IMO office;
  - customer = the principal, else the consignee;
  - number = the primary VAT → any VAT → a Tax ID.

  Every FR01/FR02/CN01 builder takes the result as `taxInfo`, and the block is omitted when neither
  number is known. A reverse-charged line adds the "VAT to be accounted for by the customer" note.
- **VAT Liability report** (`GET /api/vat-liability/summary`, `routes/finance.js`;
  `VatLiabilityPanel.jsx`, Reports → VAT Liability). Output VAT is taken from issued billing
  documents (`ISSUED_BILLING_DOC_SQL`) by confirm date, counted *per document*: a line billed on two
  issued invoices was charged VAT twice until a credit note says otherwise. Input VAT is taken from
  posted BUY lines by post date. Results are grouped by the shipment's legal entity (EMO branch,
  else IMO branch), with the same branch scoping as the margin report's `byEntity`. An
  "Unassigned" bucket is shown only to unrestricted callers. Zero-rated, reverse-charged and exempt
  amounts are reported as separate base-amount buckets, not folded into "0% VAT", because a VAT
  return reports them in different boxes. The net figure is also converted to the entity's own
  currency.
- **Adjacent fix:** `replaceDraftIfAny` (invoice regeneration) deleted *voided* invoices along with
  the draft it meant to replace. It now removes only the draft.

**Closing the gaps (2026-09-30, Epic TKT-XV4UHD, all four stories decided with the user):**

- **One legal-entity rule** (`lib/legal-entities.js`, `entityByShipment`): EMO office's branch, else
  the IMO office's. The VAT report, consolidated statements, reverse-charge self-assessment and GL
  VAT posting all use it. The VAT report's inline SQL was replaced by it.
- **Statements carry VAT** (TKT-1E55AR). A statement is issued by **one** legal entity: generation
  refuses a mix with 400, and the Statements page groups eligible charges by entity. Each line
  snapshots `vat_rate`, `vat_treatment` and `vat_amount` like it snapshots the amount.
  `customer_statements` gains `entity_id`, `entity_name`, `vat_amount` and `gross_amount`;
  `total_amount` stays the net figure, and statements generated earlier have gross = net. The
  statement document (`buildStatementHtml`) prints Tax Details via `resolveStatementTaxInfo`, VAT per
  line, a VAT summary by rate and treatment, the reverse-charge note and "Issued by". **On a
  statement every set of amounts is ordered Gross, VAT, Net** (the user's convention): columns, VAT
  summary, totals and both modals. Invoices keep Net then VAT. Approved mockup:
  https://claude.ai/artifact/846XpgViNbf5JAdU9PkPHW. `eligible-lines` returns each line's entity and
  VAT; `withHeld=1` also returns the charges another document already bills.
  - Found on the way: opening a statement from the list crashed, because list rows carry no `lines`.
    The page now fetches the full statement first.
- **Statement revenue in every finance report** (TKT-02776W). A confirmed statement is an issued
  billing document in GL Export (`statementRows`, stamped `customer_statements.gl_exported_at` /
  `gl_export_batch_id`), in the VAT Liability report (output on `confirmed_at`) and in FX
  Revaluation (rows tagged `source: "invoice" | "statement"`). Each reads the cost lines the
  statement bills, the same source an invoice uses.
  - Statement Mark as Paid takes the invoice modal's optional `paidAmountOriginal`, `paidCurrency`
    and `paidExchangeRate`, which realized FX needs.
  - FX Revaluation now values invoices and statements at **gross** (net + VAT on standard-rated
    lines). The customer pays the VAT too, so a net booking would have reported the VAT as an FX
    gain. No line carried VAT in the dev data, so no figure changed.
  - **Receivables are gross** (2026-09-30, the follow-up the user asked for). `computeArExposure`
    (outstanding AR and aging, committed exposure), `docAmountUsd` (dunning, Billing Performance,
    Invoice Collections, the unpaid-invoice sweep) and Invoice Entry's Mark as Paid default all
    count VAT through one helper, `vatFactor` in server.js, which FX Revaluation reuses. Before
    this a customer's VAT never counted against their credit limit, and an invoice paid in full,
    VAT included, looked overpaid. A **confirmed statement is now a receivable** as well: it
    counts in outstanding AR and aging, and its lines leave committed exposure. It used to be
    missing from AR, while its lines stayed "committed" even after it was paid.
  - **An issued invoice stays issued** (2026-09-30). `DELETE /api/shipments/:id/documents/:docId`
    refuses an FR01/FR02/CN01 that isn't a draft (409: "reverse it with a credit note instead").
    Such a document's status only moves forward: draft → confirmed, draft or confirmed → voided.
    A confirmed one can't go back to draft, which was a path to deleting it, and a voided one is
    never re-confirmed. The Documents modal offered "Confirm" on a reversed invoice, which would
    have billed it again beside its credit note. Other document types are unchanged.
  - **A shipment that billed its customer can't be deleted** (2026-09-30). `DELETE
    /api/shipments/:id` refuses with 409 when the shipment has a confirmed or voided
    FR01/FR02/CN01 ("cancel the shipment instead"), or charges on a statement that isn't voided
    (a draft is voided first; a confirmed one means cancelling). Cost lines cascade-delete with the
    shipment and documents don't, so an issued invoice used to lose its charges, drop silently out
    of the VAT report, GL Export and AR, and remain as an orphaned row. On an allowed delete, the
    shipment's remaining documents (drafts, packing lists, photos: rows and files) now go with it
    instead of being orphaned. Fixed 2026-10-10: a booking with a linked B/L
    (`carrier_bookings.bl_document_id`) made that delete fail on the foreign key, a 500 that
    deleted nothing; the link is now cleared first, inside the same transaction.
    - Test side effect: suites whose shipments billed a customer now leave those shipments behind.
      Their scratch office and branch can't be deleted either, so `tests/helpers/offices.mjs`
      `retireOffice` / `retireBranch` deactivate them. Otherwise `ensureOffices()` would pick up a
      leftover active office in every later test. A full run was diffed to confirm no office stays
      active.
    `tests/receivables-gross.test.js` (29).
- **Reverse-charge self-assessment** (TKT-MQAXQX). The rate is `branches.standard_vat_rate`, set
  per legal entity under Organization → Branches (0–100, blank = not set). A reverse-charged
  **purchase** adds base × rate to both output and input VAT, as its own `self_assessed` row, so
  net VAT is unchanged. With no rate set it stays base-only, and the entity is flagged
  (`selfAssessRateMissing`) with a warning in the panel. A reverse-charged sale remains the
  customer's to account for.
- **GL Export posts VAT** (TKT-AEPGWA). Two more control-account settings are added:
  `gl_control_account_vat_output` and `gl_control_account_vat_input` (Master Data → Finance → GL
  Account Mappings).
  - Sales document: revenue credits at net, an Output VAT credit, and an AR debit at gross.
  - Purchase: expense debit at net, an Input VAT debit, and an AP credit at gross.
  - Reverse-charged purchase: self-assessed VAT debited to Input and credited to Output VAT.
  - AR and AP are the sum of the rounded rows beside them, so every entry balances to the cent.
  - The VAT figures use the VAT report's formula, so the two agree for the same period and entity.

`tests/vat-handling.test.js` (43), `tests/gl-export.test.js` (33), `tests/customer-statements.test.js`
(73), `src/utils/invoiceGenerator.test.js` (15).

### 8.30 Contract Rate Reconciliation & Auto-Import (reworked v0.91.10)

This replaces the original §8.5 rule ("`contract` lines are replaced on recalculate, `manual`
preserved") and extends the v0.91.x Rate Reconciliation feature (`TKT-NU524E`). All of it lives in
`server.js`.

**One engine decides, per charge code** (`buildCostLineReconciliation(shipmentId, mode)`). The
comparison source depends on the mode:
- `'update'`: live contract rates;
- `'import'`: the shipment's rate snapshot *for its current contract*, or live rates if none
  exists.

Snapshots are looked up by shipment **and** `contract_id`. Before this, a snapshot from a previous
contract was replayed after a contract swap.

```
replaceable line  = ACCRUED BUY line, source 'contract' or 'manual'
                    (+ an unposted, unbilled contract SELL line)
protected line    = anything else: posted / actualized, Charge Default (CCD), Merchant's Haulage,
                    carrier invoice, adjustment — or a SELL line on an issued document or live
                    statement → protectedReason()
cameFromContract  = source 'contract' OR rate_snapshot_id set (survives a hand edit, which flips
                    source to 'manual' — this is what tells an edited contract line apart from a
                    hand-added one)

status per charge:  kept     not on the contract and never came from it   → never touched
                    locked   a protected line is there                    → never touched
                    new      on the contract, no line yet
                    removed  came from the contract, contract dropped it  → delete from-contract lines only
                    manual   a replaceable manual line among the group
                    changed  amount differs (cents-rounded)
                    match    same amount
```

**`applyReconciliation(shipmentId, mode, action, { splitPerContainer, take })`** carries out a
decision:
- `'overwrite'` takes every takeable charge;
- `'ignore'` adds only `new` charges;
- `'selected'` takes exactly the charge codes in `take`. A code whose status has since become
  locked or matching is skipped (`RECONCILE_TAKEABLE` = changed / manual / new / removed).

Deletes go **by line id**. The old code deleted by charge code, which wiped posted lines and CCD
lines that shared the code; regenerating a locked charge would also have duplicated the protected
line. Every action records a snapshot for the contract. The result is `{ snapshotId, imported,
deleted }`.

**Routes** (`routes/shipment-ops.js`):
- `GET .../cost-lines/reconcile-preview` is a pure read.
- `POST .../import-contract` and `.../update-carrier-costs` accept `action: 'selected'` + `take[]`.
- `POST .../reset-to-contract` is now `applyReconciliation('import', 'overwrite')`. It previously
  skipped *and* regenerated an edited contract line, leaving the charge twice, and deleted charges
  the contract never had.

**Auto-import, once per contract** (`autoImportContractCosts(shipmentId)`). A Central shipment's
contract costs appear on Cost Entry without clicking Import, subject to three rules:
- It runs only when no snapshot exists for the current contract. The snapshot is the "already
  applied" marker, so a line the user deletes stays deleted; restoring it means clicking Import
  Contract Costs.
- It writes only when every row is `new` or `kept`. If any contract charge already has a line — a
  CCD, a hand-added line, or the previous contract's lines after a swap — nothing is written and
  Cost Entry opens the reconcile modal instead.
- Concurrent calls for the same shipment share one in-flight promise (a module-level `Map`), because
  the page's own parallel cost-line reads would otherwise both see "no snapshot" and import twice.

Triggers are listed in §14. `GET /api/shipments/:id/cost-lines` runs it *before*
`applyChargeDefaults` (§8.27), so a contract line wins over a CCD for the same charge. `PUT
/api/shipments/:id` runs it when the contract changes.

**Frontend.** `ReconcileCarrierCostsModal` (`ShipmentDetailPage.jsx`) shows existing lines against
the contract, with one keep/take choice per takeable charge. Three presets come from
`src/utils/reconcileChoices.js`:
- **suggested** (the default): take changed and new charges, keep manual corrections and dropped
  charges;
- **all**;
- **missing only**.

A `firstImport` intro explains why the modal opened by itself. Cost Entry
(`ShipmentAccountingCostsPage.jsx`) opens the modal automatically when there is no snapshot for the
current contract after the read and the preview has any non-`kept` row. Even "keep everything as
is" records the snapshot, so the modal does not keep coming back. CCD lines show a **CCD** badge
(title "Charge Cost Default"), not "default", which the user found misleading.
`tests/rate-reconciliation.test.js` (53), `tests/contract-auto-import.test.js` (27),
`src/utils/reconcileChoices.test.js`.

### 8.31 Contract Picker: Space Suggestions, Overbooking & `space_selection` (added v0.91.10)

In `ContractPickerModal` (`ShipmentFormPage.jsx`), a space configuration that cannot fit the
shipment used to be a dead end. The picker now:

- **Counts pending against space.** `availableTEU = remainingTEU − pendingTEU`
  (`src/utils/spaceSuggestions.js`), per the §8.6 change.
- **Suggests same-contract alternatives.** When the chosen configuration is full,
  `suggestAlternatives()` lists other configurations from the same `/api/allocations/match`
  result under the same carrier + contract number. That result is already narrowed to the
  shipment's POL/POD (incl. linked ports), date and haulage. Each alternative shows pass/fail
  checks for named account vs principal, container types (GP normalised to DC), DG and space, plus
  the ocean-freight difference for the shipment's own container mix. Fitting alternatives sort
  first.
- **Allows overbooking behind a confirmation.** "Book here anyway" opens a pop-up that requires an
  overage reason (`OVERAGE_REASONS`, saved as `spaceOverageReason`).

`/api/allocations/match` (`routes/allocations.js`) now returns a `contract` object per result:
- the contract number, read **live** from the contract (`allocations.contract_number` is a copy that
  goes stale on renumbering);
- ref, named account (id + name), container types, commodity types, DG allowed;
- ocean-freight rates per 20DC/40DC/40HC.

It is resolved through a per-request `contractFor` cache, local or remote (§8.1). Callers pass
`cargo={{ principalId, principalName, containers }}`: the form's `ContractField`,
`ContractAssignModal` (containers passed down from `App.jsx` via `ShipmentSchedulesPage`) and
`ContractMismatchModal`.

**`shipments.space_selection`** records how the configuration was picked:
- `suggested` — the suggestion's "Use <ref>";
- `direct`;
- `overbooked` — "Book here anyway";
- `''` — not recorded (older shipments).

The picker passes it as `spaceSelection`, and `POST`/`PUT /api/shipments` validate it against
`SPACE_SELECTIONS`. On PUT, a new `allocationId` without a stated choice resets it to `''`, clearing
the allocation clears it, and a change is logged as `FIELD_UPDATED`. It exists so the Dashboard
breakdown (§8.32) can show, per contract and reference, how many bookings followed the steering
suggestion. The user asked for that explicitly. `src/utils/spaceSuggestions.test.js`,
`tests/allocations-crud.test.js` (51), `tests/shipment-crud.test.js` (35).

### 8.32 Dashboard Contract Consumption by Contract Number (added v0.91.10)

The Contract Consumption tab was a table keyed per contract *record*. One contract number can hold
several records (number + reference + named account), so it is now grouped by **carrier + contract
number**, with the references nested under each. The mockup was approved first:
https://claude.ai/artifact/TqrzSKpPFsUQF6VVkXvrs8.

**Logic** — `src/utils/contractConsumption.js`, pure and unit-tested:
- `buildContractRows()` groups active space configurations into records and records into contract
  numbers.
  - A shipment counts through its `allocationId` only, never its own contract fields.
  - Buckets follow `bucketOf()`, the same rule as `loadTeuBuckets()`: confirmed / pending / rejected,
    cancelled excluded.
  - Each record also counts `space_selection`: steered / direct / overbooked / not recorded.
  - Rows are sorted by utilisation. Ties are broken by values that do not change when live contract
    numbers arrive, because the bars used to reshuffle under the pointer a moment after the tab
    opened and a click could hit the neighbouring bar.
- `buildWeeklyTrend()` gives confirmed TEU per week for 6 weeks by ETD, over *all* configurations,
  not only active ones, also through `allocationId`. It used to key off the shipment's
  `contractId`.
- `buildBreakdown()` builds the Sankey graph: contract → references → confirmed / pending /
  available. It is conservation-safe like `ShipmentGpSankey`: a reference booked past its
  allocation gets an "Over allocation" inflow. Rejected bookings are a note, not a flow. Past 6
  references, the smallest fold into "Other references".
- `recordOf()` prefers the live contract (`contractMap`) over the allocation's stored number.

**Components** — `src/components/dashboard/ContractConsumptionCharts.jsx`:
- `ContractBarsChart`: stacked vertical bars per contract number — confirmed, pending, and
  available in the `HZ.available` purple.
- `ContractTrendChart`: a line chart, or a centred table.
- `ContractBreakdown`: Recharts Sankey plus a per-reference table (steered / direct / overbooked /
  not recorded).
- `UnitSwitch`, `ChartCard`, `StatusLegend`.

Clicking a bar, its label or a trend line selects the contract for the breakdown. One page-level
**TEU / %** switch (`localStorage` `cd_dashboard_consumption_unit`) drives everything except the bar
tooltip, which always shows TEU and % and is headed by the carrier badge + contract number. % is
the share of the contract number's total allocation in the period. Tooltips (`ChartTip`) are
portaled to `<body>` because the glass cards' `backdrop-filter` breaks `position: fixed` (§11
M12).

`DashboardPage.jsx`'s `ContractConsumptionView` wires it up. The parent's old `contractTrendData`
is gone. The Overview tab's `KpiRing` grew to 176px and gained a pending arc drawn after the
confirmed arc, so unconfirmed space "in the pipe" is visible. It is exported and tested. The
palette was checked with the dataviz validator:
- categorical slots in fixed order;
- available = `#8b5cf6` light / `#a78bfa` dark, a new `available` token in both `HZ_LIGHT` and
  `HZ_DARK`.

`src/utils/contractConsumption.test.js`,
`src/components/dashboard/ContractConsumptionCharts.test.jsx`, `src/pages/DashboardPage.test.jsx`.

**Still mockup-only, not built** (memory `project_contract_consumption_redesign_2026_09`):
- unique contract routing lines, meaning one routing per contract line with Via origin /
  destination derived from the first / last transshipment port;
- a Space Lookup merged into Schedule Search. It is on hold until it shows only available space
  configurations and its Container Mix picker uses real container types: it hardcodes 20GP/40GP
  while contracts use 20DC/40DC, so no type rate ever matches.

Schedule Search's own "Via Origin / Via Destination" fields were renamed **Pick-up / Delivery**
(`SchedulesPage.jsx`). They mean carrier-haulage pick-up and delivery points, and the old names
would have clashed with the transshipment meaning above.

### 8.33 Contract Routing Lines (added v0.91.10)

> Since 2026-12-12 (§8.71): a space configuration may also hold routings added to it only, a contract with no lines takes the
> configuration's own POL/POD, its service may be All, and its customer may differ from the named account (noted).

Every leg of a contract now belongs to a routing (`contract_routings` row), and each routing is one
**line**: one connected run of legs: an optional Pick-up leg, its SEA legs and an optional Delivery leg
(typed legs since 2026-11-07, at the end of this section). No two routings on a contract may describe the same line. The
approved mockup is https://claude.ai/artifact/YMjKwCQDPdSFYP5auHrki9, and the editor uses its
Option 1 legs-table layout. Space configurations tick these lines (see the end of this section),
which is why a line needs a stable identity.

**Stable routing ids (step 1).** `saveRoutings` (`routes/contracts.js` and the Contract Management
Service) updates a routing sent back with its id, inserts new ones, and deletes only removed ones.
It used to regenerate every id on every save, which orphaned `shipments.contract_routing_id` (§11
audit log, 2026-09-29). Removing a routing that a non-cancelled shipment uses is refused with 409.
The monolith runs this check in both local and remote mode, because the service owns no shipments.

**One normalizer for old data and new saves (step 2).** `lib/routingLines.js`'s
`normalizeRoutingLines` is a pure function. The service has an identical copy in its own `lib/`.
It turns any contract payload into the line shape:

- loose legs, those with no routing, become routings, one per connected run (a new run starts
  where a leg doesn't load where the previous one discharged);
- a routing that isn't one chain is split, and its own rates are copied onto the split-off lines;
- an untyped leg's carrier-haulage flag becomes a typed Pick-up / Delivery leg carrying all its places (since
  2026-11-07; before, a leg listing several places became one line per combination);
- a routing left with no legs is dropped together with its own rates. Those rates used to become
  contract-wide without anyone noticing;
- a loose run whose chain matches a stored routing gets that routing's id back, so a caller
  re-saving plain legs doesn't churn ids;
- two lines with the same key are reported as a duplicate, and the save is refused (400). The key
  is each leg's type, ports and location types, service code, and the places and mode of its Pick-up /
  Delivery leg;
- a typed line out of order (a Pick-up leg not first, a Delivery leg not last, two of either, no SEA leg, a
  Pick-up / Delivery leg that doesn't meet its SEA leg) is reported in `problems`, and the save is refused (400,
  `lineProblemsError`: each line's problem, then the order).

Contract-wide rates (no routing) are never touched and keep applying to every line, so splitting an
old contract changes no price.

Every create and update runs through the normalizer, in the monolith (local and remote branches)
and in the service (POST, PUT, bulk import). A payload without a `routings` key keeps the stored
routings. Legs and rates remain full-replace, as before.

`migrateRoutingLines()` runs the same function over every stored contract at startup, in the
monolith and, separately, in the service. It writes only the contracts that change, so it is
idempotent. It then links each shipment on a contract to the one routing its route matches
(`findMatchingContractLegs`, including linked ports), and leaves `contract_routing_id` blank when
none or several match.

The first run on 2026-09-30:

- 29 contracts converted, 0 skipped, into 38 lines in total. 53-2240's references split into their
  side-by-side lanes, and CMDU-CH-EUN-NAM's "DEBER NLAMS" / "USLAX USCHI" door leg became four lines.
- 75 shipments linked.
- REF00404 kept CRTG-6QH95Z.

Both databases were backed up to the session scratchpad first.

**Consequences:**

- Publish's orphan-leg guard can no longer trip.
- `/api/contracts/match` now returns a real routing id for every result. The number of results is
  unchanged, because the matcher already walked connected runs.

**Tests:** `tests/routing-lines.test.js` (27, pure unit test, added to `npm test`),
`tests/contract-routings.test.js` (55), and `tests/contracts-gaps.test.js` (22, its orphan-leg case
now expects the duplicate refusal).

**Editor (step 4, done 2026-09-30).** `src/components/contracts/RoutingLinesEditor.jsx` renders
the approved Option 1 layout: one block per line with a header showing the chain (PKU → POL → Via
origin → Via destination → POD → DEL), the service codes and the transit, then an editable legs
table. Legs are labelled pre-carriage, sea or on-carriage; a same-port leg at either end is carrier
haulage. A 📎 on a linked-port flag opens the list from `/api/port-locations/:code/links`. The
editor also shows:

- a red "same routing as line N" message, which disables ＋ Add routing and blocks Save;
- a one-pick-up / one-delivery check;
- chain-gap warnings.

The pure logic lives in `src/utils/routingLines.js`. Its `lineKey` is tested to be identical to
the server's. A new contract starts with one empty line.

**Commodity codes (done 2026-09-30).** Contracts (`commodity_types`, now comma-separated codes),
opportunities, quotes and shipments (`commodity_code`) all hold codes from Master Data → Commodities,
so matching is exact. FAK is the registry's own code **9999**, and blank on a contract is saved as
9999.

- **Helpers (server.js, mdm_source-aware):** `unknownCommodityCodes` and `commodityCodeError`. A
  shipment/quote/opportunity code is checked only when it is set and changes, so a record with a
  legacy value stays editable.
- **What is refused:** unknown codes, with 400, on contract create/update (local and remote; the
  service only stores what the monolith validated) and on shipment/quote/opportunity create/update.
- **Editor:** the contract editor's free-text field became a chip list fed by `CommodityCombobox`.
- **Display:** the Schedules page shows code · description via `src/hooks/useCommodityLabel.js`.
- **Migration:** `migrateCommodityCodes()` (startup, idempotent) applied the approved mapping —
  FAK/blank → 9999, "Elecronics" → 001404, 8471/8517 → 001404, 9403 → 002001, "FAK" → 9999,
  M001 → blank. It moved 40 contracts and 13 shipment/quote/opportunity rows, with 0 unmapped
  values; the contract service applies the same values to its own contracts.
- **Tests:** `tests/commodity-codes.test.js` (12, new), with `contract-improvements` and five other
  suites updated from HS headings to registry codes.

**Space configurations on routing lines (done 2026-09-30).** A space configuration belongs to one
contract reference and ticks one or more of that reference's routing lines. The ticked lines share
one TEU pool.

- **Model.** `allocation_routings` (allocation_id, routing_id; cascades on delete) holds the ticked
  lines. `allocations` gains `loop_code`, `customer_id`, `customer_name` and `commodity_code`, and
  `mapAllocation` returns them. The list endpoint adds `routingIds`.
- **Rules (`resolveConfig` in `routes/allocations.js`, run on POST and PUT).** The contract must
  exist, and the period must sit inside its validity. At least one line of that contract must be
  ticked. A body without `routingIds` but with POL/POD is linked to the one line that covers it,
  and refused if several lines cover it. When the ticked lines carry loop codes, exactly one loop
  is picked (auto-picked when there is only one) and every ticked line with a loop must sail on it.
  A named-account reference forces its customer. Otherwise the customer is optional (blank means
  all customers). The commodity must be one of the contract's commodity types (auto-picked when
  there is one).
- **Duplicates.** A configuration is a duplicate when it shares a ticked line with another
  configuration on the same contract, with the same loop, customer and commodity and an
  overlapping period. There is no QFP special case, and no length limit: the 90-day cap, which
  only the form ever checked (and which blocked every save on four live 91-day configurations),
  was dropped on 2026-10-09 (TKT-3WX973). Only the contract's validity bounds a period.
- **Untick guard.** On PUT, unticking a line that a non-cancelled shipment on this configuration
  travels on is refused (409) before the other rules run. `routingsInUse` in `routes/contracts.js`
  also counts `allocation_routings`, so a contract save can't remove a ticked line.
- **Match (`GET /api/allocations/match`).** A configuration fits when one of its lines covers the
  shipment (`findMatchingContractLegs`, linked ports and haulage included) and the ETD is in its
  period. Its loop must equal the sailing's (`loopCode`, checked only once the shipment has a
  sailing), its customer the shipment's principal (`principalId`), and its commodity must be FAK or
  the shipment's own (`commodityCode`). Customer-specific space sorts first. A configuration whose
  contract can't be read (service down) falls back to its stored lane.
- **Loop swap.** `revalidateSpaceLoop(shipmentId, actorId)` in server.js runs after POST, PUT and
  DELETE on `/api/shipments/:id/schedules`. If the new sailing's loop (`shipmentLoopCode`) no longer
  matches, it drops the SPACE link, keeps the contract, logs `SPACE_UNLINKED` and returns
  `spaceUnlinked` in the response. The Schedules page shows it as a warning toast.
- **Sailing search.** For a shipment on a configuration, the Schedules page passes the loop and the
  line's first origin transshipment port to `SailingPickerModal` (`requiredService`/`requiredHub`).
  The picker then shows only fitting sailings, with a "Show all sailings" escape that warns a
  different loop drops the space.
- **Form.** `src/components/spaceConfig/SpaceConfigurationForm.jsx` replaces the old
  `AllocationForm`, following the approved mockup. Its sections, in order: carrier and number,
  reference radios, loop chips, line checkboxes, Trade cards (derived from the first ticked line,
  with an Override), customer (locked or `CustomerCombobox`), commodity, and period. The period
  section has a contract-validity timeline, an "Also in this period" verdict table and "Use the
  next free period". TEU, alert threshold, MQC and notes follow. The pure rules mirror the server
  in `src/utils/spaceConfigRules.js`.
- **Migration.** `migrateRoutingLines()` also linked every configuration that had no lines to its
  covering line, filling the loop (when the line has exactly one), the named-account customer and
  the commodity. 11 configurations were linked. 5 became customer-specific through their
  reference's named account.
- **Tests.** `tests/space-config-lines.test.js` (30, new), `allocations-crud` (51, fixtures now
  realistic contracts with legs), `src/utils/spaceConfigRules.test.js` (11), and
  `SpaceConfigurationsPage.test.jsx` (mocks mirror `api.contracts.search`/`api.allocations.list`).

**Typed legs (2026-11-07; the user's pick, option D of mockup https://claude.ai/code/artifact/ff9c67cb-1556-48b4-a4f8-420c4084e91e).**
The question that started it: "I cannot determine anymore the precarriage on the contracts". The contract search
only counted a shipment's Carrier's Haulage pick-up when it was the route's FIRST leg (and the delivery when it was
the LAST), but the shipment's order rule (§8.47) puts Merchant's Haulage before the CH leg on a pick-up and after it on
a delivery; and a contract stated its carrier haulage as a flag on a line end, or as a leg from and to the same port,
which can't say "a barge from a door in Ho Chi Minh City to the Vung Tau terminal". Now:
- **Every contract leg has a type**, the shipment's route-table types: `contract_legs.leg_type` 'Pick-up' / 'SEA' /
  'Delivery' (default '' = stored before this, read as SEA) and `movement_by` (Barge, Rail, Truck, Vessel; blank =
  any), in the monolith (lib/schema.js) and the Contract Management Service. A Pick-up leg's From is where the
  carrier collects: `pol_haulage_locations` (several UN/LOCODEs, blank = anywhere; `pol` mirrors the first), the
  kind of place `pol_loc_type` (the shipment's location types: Door, Container Yard, Terminal, CFS; "CY" is stored
  as Container Yard, GPS reads as Door), its mode; its To is the line's port of loading. A Delivery leg is the same at
  the To end. `pol/pod_carrier_haulage` stay as derived flags on those ends for readers that only show them.
  The barge example is Pick-up VNSGN Door → VNVUT Terminal by Barge, then SEA VNVUT → USSAV.
- **A line's order**: at most one Pick-up leg, first; the SEA legs; at most one Delivery leg, last; no Merchant's
  Haulage on a carrier contract. `lineProblems` (lib/routingLines.js, identical in src/utils/routingLines.js; a
  Vitest test runs both) and `LINE_ORDER_HELP`. The editor puts a leg in its place when its type is chosen and
  refuses a second Pick-up / Delivery on the line, the way the shipment's route table refuses a second CH leg.
- **What a shipment asks** (`deriveHaulageNeeds`, ShipmentFormPage.jsx; server copy lib/where-to-book.js
  `forShipment`): the side's Carrier's Haulage leg WHEREVER it sits (the user's "yes"), its outer end's place
  (`pkuLocation`), kind (`pkuLocType`) and now its mode (`pkuMode`, `delMode`), sent by `haulageMatchParams` to
  /contracts/match, /allocations/match and Where to book (both server copies read them).
- **The match** (`findMatchingContractLegs`, server.js and the service, identical): POL/POD are matched on SEA legs
  only (a run never walks through a typed haulage leg); carrier haulage is judged on the Pick-up leg right before the
  run (ending where it loads) and the Delivery leg right after it: place in its list (blank = anywhere), kind equal
  (canonical names), and the mode when the contract leg names one (blank on the shipment = not judged). The result
  carries `pickupLeg` / `deliveryLeg`; `matchedLegs` stays the SEA run (the chained sailing search uses it).
- **Everything else that reads lines**: GET /api/contracts' POL/POD filter looks at SEA legs (a pick-up place isn't
  a port of loading), Schedule Search's DR / CY routing terms read the Pick-up / Delivery leg's kind (both copies),
  the Contracts table's Route column lists SEA legs, space configurations take a line's POL/POD from its SEA legs
  (routes/allocations.js `loadContract`, `legToRow` carries type and mode), Schedule Search picks the SEA leg for
  sailings, the line chips read "PKU NLAMS DEBER · Door · Truck".
- **Migration**: the startup normalization types every stored line (a flag on the first leg's From becomes a
  Pick-up leg in front of it; a same-port first leg with the flag becomes the Pick-up leg itself; the same at the
  delivery end) and rewrites only contracts that change. On the developer's data, 8 of 40 contracts converted (the
  32 without carrier haulage untouched, rates and routing ids kept). CMDU-CH-EUN-NAM keeps its 4 lines (one per old
  pick-up × delivery pair): merging them would orphan any shipment, space configuration or line rate that points at
  one; merging is a manual edit.
- **Pre-release audit (TKT-YZ2EON)**: a Pick-up leg needs its To and a Delivery leg its From (A3: an API save with a
  blank one was cut into a line with no SEA leg; `lineProblems` refuses it, all three copies); the Dashboard's contract
  card shows Pick-up / Delivery legs as "PKU NLAMS DEBER · Door · Truck" (`legChipLabel`, A4; it read "→ NLRTM").
- **A bug it removed**: shipment legs say "Container Yard", contract legs said "CY", and the matcher compared the two
  strings, so a container-yard carrier pick-up never matched any contract, and Schedule Search's CY terms found none.
- **Tests**: tests/contract-typed-legs.test.js (29, new, in npm test), tests/routing-lines.test.js (43; the stored
  shapes, the barge line, the refusals), tests/contract-routings.test.js (55), tests/contract-service-toggle.test.js
  (20), src/utils/routingLines.test.js and RoutingLinesEditor.test.jsx (43), src/pages/shipments/haulageNeeds.test.js
  (4), cypress/e2e/contract-typed-legs.cy.js (the editor in Edge).

### 8.34 DCSA Carrier Lifecycle: booking update/cancel, polling, Track & Trace, schedules (2026-10-09, v0.91.10)

Epic `TKT-KG4E49`. The v0.91.0 framework (registry, `carrier_integrations`, the `dcsa-bkg-v2`
adapter, the webhook receiver, the admin page) only ever created bookings. This round adds the rest
of the booking lifecycle and the other two DCSA APIs, and rebuilds the adapter against the published
specs: DCSA's own conformance suite (`dcsaorg/Conformance-Gateway`) — Booking 2.0 (API 2.0.3),
Track & Trace 2.2, Commercial Schedules 1.0 (API 1.0.1).

- **What was wrong in v0.91.0.** The booking request missed six of CreateBooking's eight required
  fields (receipt/delivery type, cargo movement types, equipment substitution, document parties)
  and sent "40HC" where an ISO 6346 code is required — a real carrier would answer 400.
  Notifications are CloudEvents with the state under `data`; the webhook read a flat body, so a real
  callback matched no booking. The schedules call used a guessed path. And `isEdiBookable` ignored
  integrations, so a carrier set up only under Carrier Integrations was refused before its adapter
  ran. All fixed; the payloads validate against the spec's CreateBooking/UpdateBooking/
  CancelBookingRequest schemas.
- **One lookup.** `carrierIntegrationFor(carrierCode, capability)` (server.js) — active integration,
  master switch on, capability ticked, adapter registered — used by every path.
- **Carrier state.** `applyCarrierState` (routes/edi.js) takes the DCSA triple (bookingStatus,
  amendedBookingStatus, bookingCancellationStatus) from a notification or a poll and records only
  a change (`carrier_bookings.carrier_state`, `carrier_state_at`). CONFIRMED is recorded but, as
  before, an operator confirms in CargoDesk; REJECTED/DECLINED → Rejected; CANCELLED or
  CANCELLATION_CONFIRMED → Cancelled. Webhooks match a booking by request reference or carrier
  booking number.
- **Cancel (decided by the user).** The carrier is told first; if it refuses the call, nothing
  changes (502). A booking not yet confirmed is withdrawn (`bookingStatus: CANCELLED`) and cancelled
  here. A CONFIRMED booking is only asked to cancel (`bookingCancellationStatus:
  CANCELLATION_RECEIVED`): it stays Confirmed with `last_response_status = cancellation_requested`
  — which keeps blocking the shipment's own cancellation — until the carrier confirms or declines.
- **Update / amendment.** "Send update to carrier" (`POST .../carrier-booking/send-update`) rebuilds
  the booking from the shipment with the same `bookingRequestPayload` Send Booking Request uses and
  PUTs it: an update while open, an amendment once confirmed.
- **Polling.** `GET /v2/bookings/{ref}` for bookings sent through an integration and not heard from
  for 15 minutes (sweep), and "Check status" on the Carrier Booking page.
- **Track & Trace (decided by the user).** *(Since 2026-10-27 this is Track & Trace 3.0, `GET /events`: §8.41.)*
  `routes/carrier-tracking.js` pulls `GET /v2/events` by
  carrier booking number (paged) — "Sync carrier events" on Milestones & Events and a 30-minute
  sweep. `lib/carrier-integrations/tnt-mapping.js`: actual events only; GTOT/GTIN empty/laden →
  Empty Pickup / Gate In / Gate Out / Empty Return; LOAD at the POL → Loaded, DISC at the POD →
  Discharged, either elsewhere is a transshipment move and skipped; DEPA from the POL → Sailed for
  every container. Recorded through the shared `recordContainerEvent`, so milestones complete as
  for manual events; `container_events.carrier_event_id` keeps a re-pull from duplicating.
- **Schedules.** `GET /v1/point-to-point-routes` (placeOfReceipt/placeOfDelivery), each routing
  mapped to the sailing shape the picker already takes, legs included.
- **Milestone rail.** "Sync carrier events" completes milestones; the shipment sidebar's progress
  rail now takes every list MilestonePanel loads (window event `cargodesk:milestones-loaded`), so
  it no longer shows the old count until the next page switch. The same holds for a manual tick.
- **Review tab.** The shipment's message thread also carries SI, VGM, customs and now cancellation
  messages, so Sent vs. Received diffs only the newest outbound message that holds the whole
  booking (request, update, amendment), and the Carrier Response box reads only booking answers.
  Before, a cancellation request (or a VGM sent after the booking) blanked the table.
- **Tests.** `tests/dcsa-lifecycle.test.js` (33, new) against a fake carrier that enforces the
  spec's required fields and state preconditions; `tests/carrier-integrations.test.js` (32) brought
  up to the spec. Not yet validated against a real carrier: that needs the Hapag-Lloyd sandbox
  signup (`TKT-HWCWCI`, the user's).

### 8.35 DCSA everywhere, phases 0–1: spec validation, built-in DCSA carrier, manual confirm and eAdapter retired (2026-10-15, v0.91.10)

Epic `TKT-G2J60Z` (decided by the user 2026-10-11). Every carrier data exchange, and in later phases
the internal model, follows the DCSA standards (reference.dcsa.org). It ships phase by phase:
phase 0 is the foundation and phase 1 is the booking path. Phases 2–9 (booking internal model;
parties and equipment; SI and transport documents; VGM; T&T v3 and OVS; House B/L as eBL; Arrival
Notice and Port Call; Commercial Schedules re-check) follow.

- **Specs and validation (`lib/dcsa/`).** `specs/` vendors the public OpenAPI files from
  `dcsaorg/Conformance-Gateway` (branch `dev`; the newest patch releases need DCSA membership):
  Booking 2.0.4, eBL / Issuance / Surrender 3.0.3, PINT beta, VGM 1.0.1, T&T 3.0.0, Commercial
  Schedules 1.0.3, OVS 3.0.2, Arrival Notice 1.0.1 and Port Call 2.0.0, with each file's source
  recorded in `specs/README.md`. `validate.js` (ajv) checks a body against an operation
  (`validateRequest`) or a named schema (`validateSchema`). `codes.js` holds every DCSA state and
  code list. The specs give status values as prose, not `enum`s, so `tests/dcsa-standards.test.js`
  re-extracts them and fails on drift.
- **Booking requests are validated before anything is recorded.** Send Booking Request resolves
  the carrier's integration first, builds the DCSA CreateBooking body and refuses it if it fails the
  spec. A shipment with no containers or ports gets a plain message saying what is missing, not an
  ajv dump.
- **Built-in DCSA carrier (`lib/dcsa-simulator/`, `routes/dcsa-simulator.js`).** The carrier side of
  Booking 2.0 runs inside the monolith under `/dcsa-sim/v2/bookings`, with its state in
  `dcsa_sim_bookings`. `carrierIntegrationFor(carrierCode, capability)` returns a carrier's own
  active integration first; otherwise it returns the simulator, when the simulator is allowed and
  supports the capability. CargoDesk therefore uses the same adapter (`dcsa-bkg-v2`), HTTP calls,
  validation and webhook receiver for the simulator as for a real carrier. Request references are
  `SIM-…`.
  - **Answers.** The carrier's decisions come from Test Tools → DCSA Carrier, which offers only the
    actions valid for the booking's DCSA state. Each decision (confirm, ask for an update, reject,
    amendment and cancellation answers) sends a CloudEvent notification, signed with a per-process
    secret, to `/api/carrier-webhooks/dcsa-simulator`. Nothing is answered automatically.
  - **Where it runs.** Always outside production. In production it runs only when an admin sets
    App Settings → Demo carrier (`dcsa_demo_carrier_enabled`, admin-only on `PUT /api/settings`).
    Its bookings are flagged `carrier_bookings.is_mock` and badged DEMO CARRIER on the Carrier
    Booking pages.
- **Confirmation comes from the carrier.** `applyCarrierState` (routes/edi.js) turns a CONFIRMED
  notification or poll into Confirmed. It records `confirmed_at`, the carrier's booking number on
  the shipment, and the `booking_confirmed` milestone. That is now what deducts space. The
  operator's Confirm Booking (`PATCH …/carrier-booking/confirm`), the old in-process response
  simulator and `edi-messages/simulate-response` are removed.
  - **Consequence (stated in the plan).** In production, a carrier with no DCSA connection can't
    be booked unless the demo switch is on. The Details page says "No DCSA connection for <carrier>".
- **eAdapter retired.** Removed: `routes/eadapter.js`, `EadapterConfigModal`, its App Settings card,
  `mapEadapterConfig`, `BOOKABLE_CARRIERS` and the eAdapter branch of `isEdiBookable`.
  `isEdiBookable` is now just `!!carrierIntegrationFor(code, 'booking')`. `carrier_eadapter_configs`
  is dropped at startup after its row count is logged. Customs filings (AES/ISF) are kept, since
  DCSA doesn't cover them.
- **Superseding a booking** records the cancel message only after the carrier accepted the DCSA
  cancel.
- **Tests.** `dcsa-standards` (54), `dcsa-simulator` (23) and Cypress `dcsa-demo-carrier` (5) are
  new; `tests/helpers/dcsa-sim.mjs` books a shipment through the simulated carrier. The
  booking-dependent suites (`carrier-booking`, `carrier-integrations`, `dcsa-lifecycle`,
  `allocations-crud`, `space-badge`, `shipment-status-lock`, `office-side-permissions`,
  `customer-credit-control`, `shipment-detail-consistency`) now confirm through the carrier instead
  of the removed Confirm route. `eadapter.test.js` is deleted.

### 8.36 Booking escalations, Lane Steering and carrier answers (Epic TKT-ASIYFL, 2026-10-20)

Agreed with the user on 2026-10-20 and modelled on their Kuehne+Nagel process. The approved mockup is
https://claude.ai/artifact/FXrT7utJNRgPabknbKyPmR. When a carrier rejects a booking, confirms it with
changes, or doesn't decide within the no-answer time, the booking can be escalated to the people who
find an alternative. Everything happens in the shipment; there is no separate Escalations section.

- **Roles (`server.js` `VALID_ROLES`, User Management).** Three rank-1 specialty roles, all scoped
  like the others:
  - `occ_ay` (OCC/AY, operational care centre allocation yield; the default escalation group): the
    shipment's export office;
  - `ccl_co` (CCL/CO, customer care location controlling officer): the import office;
  - `trade_ay` (Trade/AY): trade-lane scope items.
  `canActAs` (lib/booking-escalations.js) decides who may act as a role on a shipment. Admin and
  operator always can. OCC/BK and OCC/AY need the export side, CCL/CO the import side
  (`officeSideOf`), and Trade/AY and Trade (`trade_manager`) need the lane.
- **The escalation (`booking_escalations` + `booking_escalation_steps`; lib/booking-escalations.js,
  routes/booking-escalations.js).**
  - **Raising it.** One active escalation per shipment (a partial unique index). OCC/BK raises it
    from Booking & Review: Escalate… opens a pop-up with the group, a reason and a note.
  - **While open.** `holder_role` says who has it. OCC/AY ⇄ CCL/CO hand over, and either escalates
    to Trade/AY. Trade/AY escalates to Trade (only when App Settings' Trade level is on; Trade can
    only add messages and send it back), sends it back, or marks it impossible.
  - **Instructions.** They name a carrier, contract and sailing, set the status to `instructed` and
    the holder to OCC/BK.
  - **Book As Instructed.** OCC/BK reviews the instructions in a pop-up and books, or sends them
    back with a question. Booking (`rebook`) puts the carrier and contract (Central when one is
    named) on the shipment, and the sailing's legs replace its sea legs (`replaceSeaLegs`; one for a
    direct sailing, each leg of a transshipment in order, §8.37), from which the shipment's vessel,
    ETD and ETA roll up. A pending same-carrier request is withdrawn first, and another carrier's
    booking is superseded. The new DCSA request then goes out (`ctx.sendBookingRequest`).
  - **The carrier's answer (`onCarrierState`, called at the end of `applyCarrierState`).**
    Confirmed as asked resolves the escalation. Rejected, or confirmed with changes, sends it back
    to whoever instructed it, re-snapshotting that booking.
  - **Records.** `booking_escalations.sailing` keeps the sailing the carrier turned down or changed,
    because rebooking overwrites the shipment's. Every step goes to the steps table and to the
    shipment's History (`ESCALATION_*`, `BOOKED_AS_INSTRUCTED`).
- **Finding it (Story 2).** The Shipments list has a filterable Booking column, computed per row by
  `bookingStateOf`: Not sent, Waiting for carrier, No answer, Update requested, Confirmed, Confirmed
  with changes, Rejected, Escalated (who has it, since when), Instructions ready, Impossible,
  Cancelled. It has quick filters: All, Escalated to me (`escalatedToMe=1`), Rejected or changed,
  Waiting for carrier, Instructions ready. The bell's "Escalated to you" lists what the user can act
  on (`GET /api/escalations/mine`).
  - **Column widths.** They now fit a 1440px screen, and the card scrolls sideways below that
    instead of clipping.
- **Lane Steering (Story 5; `lane_steerings` + `lane_steering_options`, routes/lane-steering.js,
  Master Data → Lane Steering).**
  - **What it is.** The carrier order on a trade lane (origin trade → destination trade), for
    everyone or one customer, over a validity window. Each option is a carrier on one of its own
    contracts.
  - **Rules.** Overlapping windows for the same lane and customer are refused. It is maintained
    only by admins and Trade Managers (the user, 2026-10-20: never by OCC/BK, OCC/AY or CCL/CO;
    Trade/AY and operators can't either), read by everyone, and its history is in `entity_events`
    (`lane_steering`).
  - **Lookup.** `ctx.steeringFor` returns the customer's own steering first, then everyone's.
  - **Alternatives (`alternatives()`).** They come from the steering first, in order. Each option
    is checked against the shipment through `ctx.loadContract`: status, validity on the ETD, named
    account, and route coverage via `findMatchingContractLegs`. Its space comes from
    `ctx.matchAllocations`. Since 2026-10-21 this is Where to book's answer (§8.39), which also
    marks full options; contract assignment reads the same answer.
  - **Fallback.** The handler can switch to the general contract search (Central first). A lane
    with no steering gets the search only.
  - **Sailings.** `ctx.carrierSailings` (routes/system.js; `GET /api/schedules/search?onlyCarrier=1`)
    gives one carrier's catalog sailings and its schedules integration's (else the demo sailings), the same voyage once.
    Until 2026-12-21 the catalog alone answered when it had any, so a lane where the shipment's own sailing was saved offered
    only that one (TKT-YX752L; found by the split's test, C1).
- **Carrier answers (Story 6).**
  - **Accepted with changes.** When a carrier confirms (or confirms an amendment),
    `applyCarrierState` reads the confirmed booking with a DCSA GET (a poll already has it).
    `confirmationChanges` then compares the request with the confirmation: vessel / voyage,
    departure and arrival beyond the tolerance, equipment, and POL/POD, per `booking_change_rules`.
    A DCSA request carries no arrival date, so the confirmed arrival (the last main-carriage leg's
    `plannedArrivalDate`) is checked against `carrier_bookings.requested_eta`, the shipment's ETA
    when the request was sent (the user, 2026-10-20: "check the ETA as well"). The result
    goes to `carrier_bookings.changed_fields` and the inbound message's status
    `confirmed_with_changes`, all before the escalation hook runs.
  - **No answer (`sweepNoAnswer`).** It runs every 5 minutes, and on demand through
    `POST /api/escalations/no-answer-sweep` (admin/operator). It takes DCSA-sent bookings with no
    decision (`carrier_bookings.decided_at`, set on the first CONFIRMED / REJECTED / DECLINED /
    PENDING_UPDATE) older than `booking_no_answer_hours`.
    - On a lane steered with the switch on, `autoSwitch` books the next usable option after the
      current carrier that has space for the shipment's TEU. It uses that carrier's Recommended
      direct sailing on or after the requested ETD (`recommendedSailing`: the shortest transit,
      the earlier departure on a tie; decided 2026-10-20), with no OCC/BK step, and records
      History `NO_ANSWER_SWITCHED`.
    - The handler's sailing list labels the same Recommended sailing and picks it by default.
    - Otherwise it escalates automatically to the default group, once per booking.
  - **Simulator.** The built-in DCSA carrier now confirms with `confirmedEquipments`,
    `transportPlan` and `shipmentCutOffTimes` (`dcsa_sim_bookings.confirmed_json`). It confirms
    the arrival CargoDesk expected (`expectedArrival` hook → `requested_eta`; a real carrier plans
    it from its own schedule). Its new `confirmWithChanges` decision rolls the booking to the next
    week's sailing on DEMO SUBSTITUTE, departing and arriving 7 days later.
- **Settings and monitoring (Story 7).**
  - **App Settings → Bookings → Escalations (admins).** `booking_escalation_default_group`,
    `booking_no_answer_hours`, `booking_change_rules`, `booking_escalation_trade_level`. These are
    admin-only on `PUT /api/settings` and validated. Unlike the rest of App Settings, the tab is a
    draft until Save, and Discard drops the changes (the user, 2026-10-20).
  - **Change rules.** "ETD or ETA by more than N days" covers departure and arrival alike.
  - **Reports → Carrier Responses (`GET /api/reports/carrier-responses`; same gate and scope as the
    other reports).** Per carrier, it counts requests sent, decided, no answer (past the no-answer
    time), waiting, the median time to the first decision, and the outcome. It works per request
    from the EDI thread: outbound `booking_request` plus inbound decisions with the same
    correlation id.
- **Tests.**
  - Backend: `booking-escalation-roles` (18), `booking-escalations` (39), `booking-escalation-book`
    (21), `lane-steering` (22), `booking-carrier-answers` (23), `booking-settings-report` (20).
  - Cypress: `booking-escalation`, `lane-steering`, `booking-carrier-answers`,
    `booking-settings-report`.

### 8.37 The main vessel, and Requested (A) vs Carrier (B) (Epic TKT-O3YBNE, 2026-10-21)

Agreed with the user on 2026-10-20/21; approved mockup https://claude.ai/artifact/P3xrSaDFwDHWeWiSEWVccv.

- **The main vessel (`lib/mainLeg.js`, `src/utils/mainLeg.js`: one rule in two places).** Of a
  sailing's or a shipment's sea legs, the one with the longest transit; on a tie, the earlier leg; a
  leg without both dates counts as 0 days.
  - **Every schedule search** (`/api/schedules/search`, `ctx.carrierSailings`; catalog, DCSA
    integration and demo alike) headlines a transshipment by its main leg's vessel, voyage and service
    and adds `mainLegIndex` (`withMainVessel`). Direct sailings get `mainLegIndex: null`.
  - **The shipment's vessel, voyage and IMO** come from its main SEA leg (`syncShipmentFromLegs`); ETD
    stays the first sea leg's and ETA the last's. `backfillMainVessel()` corrected open shipments at
    startup (Completed and Cancelled ones keep what their documents were issued with). List and
    detail rows carry `transshipment: { mainIndex, legs[{pol, pod, vessel, voyage, etd, eta, role}] }`
    for 2+ sea legs.
  - **Marked wherever a sailing is picked or shown** (`src/components/shared/LegRoles.jsx`: `LegRoleChip`,
    `SailingLegs`, `viaText`): the Add/Change Sailing picker, Schedule Search's contract sailings,
    Master Data → Contracts' sailings, the escalation's alternatives, Book As Instructed, the shipment
    header ("· <main vessel> MAIN" + "via <hub>, feeder <vessel>"), the sidebar and Route Legs
    (MAIN/FEEDER beside SEA). Legs always in sailing order: feeder, main, feeder.
  - **Demo transshipments** (`mockSailings`) now run a 1–2 day feeder from the POL to a hub in its
    region, the main vessel across, and on every 6th sailing a second short feeder from a hub near the
    POD; they used to split the transit 55/45 through any hub (Singapore for Rotterdam → New York).
  - **The DCSA booking request** sends the shipment's vessel, so the main one; the change check
    compares it with the main leg of the carrier's transport plan.
- **Transshipments in the escalation.** Its sailing list includes them (RECOMMENDED by shortest
  transit over all), instructions carry the legs, and Book As Instructed and the no-answer switch
  rebuild the shipment's sea legs from them (`replaceSeaLegs`).
- **Requested (A) vs Carrier (B) (`lib/carrier-confirmation.js`, `CarrierComparison.jsx`).** It
  replaces "Sent vs. Received", which always echoed the request (a DCSA notification carries only the
  status).
  - **B is kept.** On a confirmation `applyCarrierState` stores the carrier's DCSA booking (the GET) in
    `carrier_bookings.carrier_confirmation`; a booking confirmed before that fetches it once.
  - **`GET /api/shipments/:id/carrier-booking/comparison`** builds the rows: A from the latest outbound
    request/update/amendment on the booking (and `requested_eta`), B from the confirmation (main leg's
    vessel/voyage/IMO, first leg's ETD, last leg's ETA, each leg when it transships, equipment,
    cut-offs, parties). Each row is `same`, `changed` (with a day delta for dates), `new` (only the
    carrier says it) or `missing` ("Not stated": DCSA has no field for it).
  - **Decisions** (shown while the booking is confirmed with changes and not yet accepted):
    1. **Accept the carrier's version**
       (`POST …/carrier-booking/accept-changes`, OCC/BK of the export side, admin, operator;
       `acceptCarrierChanges`): the transport plan's legs replace the sea legs, cut-offs go to the
       Shipping Instructions (documentation) and each container (VGM, FCL delivery → `cy_cutoff`), the
       booking turns Confirmed (`changed_fields` cleared, `changes_accepted_at/by`), a `changed`
       escalation resolves, History `CARRIER_CHANGES_ACCEPTED`.
    2. **Ask the carrier to amend**: `send-update` with an optional `note` (History
       `CARRIER_AMENDMENT_REQUESTED`; DCSA has no free-text field to carry it). The carrier's amendment
       answer is compared again.
    3. **Escalate…**: the existing pop-up.
  - **`CUT_OFF_TIME`** joins `lib/dcsa/codes.js`.
- **Tests.** `main-vessel-carrier-changes` (40) and Cypress `main-vessel-carrier-changes` (5) are new;
  `dcsa-lifecycle`, `booking-carrier-answers` and Cypress `schedule-catalog-search` follow the main
  vessel.

### 8.38 SPOT rates: carrier spot offers, carrier offers, guardrails, margin rules (Epic TKT-SRQF8R, 2026-10-21)

Research, gap analysis and plan: https://claude.ai/artifact/Y61PAmXZfgFxTLtpt7GiAZ (a doc). Screens:
https://claude.ai/artifact/5DYk7qXZLEUn51zJUQpZYK (rows 1–2 approved by the user; row 3, carrier offers,
picker prices and margin rules, built on "go ahead with everything"). Decisions (the user, 2026-10-21):
offers come from manual entry plus the demo carrier first; an expired *digital* offer blocks, an
expired *classic* quote warns; the booking desk may attach an offer without a quote; a late-cancel fee
is warned and accrued as a BUY line (re-billing the customer stays manual).

- **What changed.** SPOT used to be a contract type plus a free-text reference.
  - Nothing priced it: a quote → SPOT shipment conversion made SELL lines only, and freight audit had
    nothing to expect.
  - A SPOT booking sent neither `serviceContractReference` nor `contractQuotationReference`, although
    DCSA Booking 2.0 requires exactly one.
- **A spot offer** (`spot_offers` + `spot_offer_lines`, rules in `lib/spot-offers.js` = `ctx.spotOffers`,
  routes in `routes/spot-offers.js`) is a carrier's priced answer for one shipment. It holds:
  - its reference: the quotation number or price id, ≤ 35 characters, DCSA's limit;
  - its kind:
    - **classic**: a FAK quote or rate sheet; expired → a warning only;
    - **digital**: Maersk Spot, Hapag-Lloyd Quick Quotes Spot, CMA CGM SpotOn; expired → can't be
      attached or booked;
  - its source: `manual`, `demo` or `api`;
  - route and containers;
  - validity: a date runs to the end of that day UTC, a timestamp to that instant;
  - the price-lock point;
  - charges: per container or per B/L, any currency priced in USD, PRE/COL, each in the price or
    "subject to" at shipment;
  - penalty terms: cancellation fee and notice days, no-show fee, amendment fee, roll compensation;
  - a status: Offered → Attached → Booked.
- **On a quote** (`/api/quotes/:id/spot-offer`, Draft only, sales/occ_bk/operator/admin):
  - the quote takes the offer's carrier and reference and drops a Central contract;
  - an edit can't move the quote's carrier, route or contract away from its offer (409);
  - deleting the quote frees the offer;
  - conversion makes a SPOT shipment on the offer (`attachOnConversion`).
  - The quote form (`QuoteSpotOffer`, src/components/shared/SpotOffers.jsx) shows buy / sell / margin.
- **On a shipment** (`/api/shipments/:id/spot-offer`, OCC/BK of the export side, operator, admin; the
  booking desk may do it without a quote; the Schedules page's Spot offer section, `SpotOfferCard`):
  - the shipment becomes SPOT, `contract_ref` = the offer's reference, and the offer's charges become BUY
    cost lines (`source = 'spot_offer'`, `spot_offer_id`), "subject to" ones marked;
  - attaching is refused (409) for: a Central shipment (change its contract first), another carrier,
    another route, an expired digital offer, or a booking already Pending/Confirmed with the carrier;
  - a second offer replaces the first, removing its accrued BUY lines; removing the offer does the same;
  - History: `SPOT_OFFER_ATTACHED`, `SPOT_OFFER_DETACHED`, `SPOT_PENALTY_ACCRUED`;
  - deleting the shipment frees the offer unless it was booked on.
- **The booking.**
  - `bookingRequestPayload` adds `quotationReference` (only from an offer of the booking's own carrier)
    and `dcsa-bkg-v2` sends it as `contractQuotationReference`, only when no contract number goes.
  - Once the carrier has the request, the offer is Booked (`markBooked`).
  - The A/B table (§8.37) shows a **Quotation** row in place of Contract, and a **CHARGES** group when the
    carrier states its DCSA `charges` (matched to the offer's lines by code or name).
- **Phase 2 — offers from the carrier.** No DCSA standard covers rates, so each connection is an
  adapter with the capability `spot-rates` (`getSpotOffers`, `getSpotOffer`).
  - `GET /api/spot-offers/from-carrier` lists the carrier's offers, priced the way a saved offer is and
    never saved: a spot price lives hours, and Maersk asks for its offers to be kept for the session.
  - `POST …/from-carrier` reads one back from the carrier and saves it, once.
  - Where a carrier has no connection, the **demo carrier's spot desk** answers
    (`lib/dcsa-simulator/spot-desk.js`, adapter `demo-spot-v1`, table `dcsa_sim_spot_offers`). It prices
    each departure of `ctx.carrierSailings` all-in (OF from the transit time, BAF, THC-O in EUR from EU
    origins, DOC), with per-carrier validity and limits: HLCU 3 hours and at most 20 containers, CMDU 24
    hours, MAEU 1 hour.
  - A booking quoting one of those offers is confirmed with its charges.
  - Screens: the dialog's "Get offers from <carrier>" tab, and the sailing picker on a SPOT shipment
    (each departure's price, with "Sailing + offer", taken when the route is saved).
  - Escalation alternatives are contract options, so they carry no spot price.
- **Phase 3 — guardrails.**
  - Send Booking Request refuses an expired digital offer (409), and books an expired classic quote with
    a `warning` (`bookingCheck`).
  - `GET …/spot-offer/cancellation-fee` previews the fee in Booking & Review's Cancel dialog: the
    cancellation fee with at least the notice days to go before ETD, the no-show fee inside them, per
    container, and only on a Confirmed booking.
  - `accrueCancellationFee` books the fee as a BUY line (charge "Other", the note says which fee) when the
    carrier confirms the cancellation of a confirmed booking (`applyCarrierState`), or on the legacy
    non-DCSA cancel.
  - The escalation's rebook releases the offer when the carrier, a Central contract or (for a digital
    offer) the departure changes (`releaseIfStale`). A booked offer stays Booked, as the record.
  - Freight audit matches an invoice line to a spot BUY line as "vs. spot offer".
- **Phase 4 — margin rules** (`margin_rules`, `routes/margin-rules.js`, Master Data → Margin Rules,
  `MdmMarginRulesPage.jsx`; admin and trade_manager write, like Lane Steering).
  - A rule is fixed (USD per container on the ocean freight, the rest at cost) or percent (of every
    charge), with a minimum.
  - The most specific valid rule applies (customer > lane > container, `ctx.marginRuleFor`), and
    overlapping rules for the same customer, lane and container are refused.
  - The quote form shows the rule, "Apply to the sell lines" (`sellLinesFromRule`) and a below-minimum
    warning.
  - `GET /api/quotes/:id/margin` gives buy/sell/margin; sending below the minimum is allowed, answered
    with `marginWarning` and recorded as `SENT_BELOW_MINIMUM_MARGIN`.
- **Phase 5 — real carrier APIs** wait on access: Hapag-Lloyd Quick Quotes (api-portal.hlag.com) and
  the Maersk Offers API (approval-gated; FMC-regulated US trades are bookable only on Maersk's own site).
- **Found on the way.** `mockSailings` derived hubs and feeder days with signed shifts of an unsigned
  hash, so some departures had an undefined hub and a 0-day feeder ("via BEANR, , feeders …"). It now
  uses `>>>`, with a regression check in main-vessel-carrier-changes.
- **Tests.** `spot-offers` (52), `spot-offers-carrier` (41), Cypress `spot-offers` (8).

### 8.39 Where to book: weekly space, the steering waterfall, out-of-order, steering report (Epic TKT-KFGL81, 2026-10-21)

> Since 2026-12-12 (§8.71): weekly space is the ISO-week planner's TEU per week (`allocation_weeks`), read through
> `lib/space-plan.js` (`spaceTEU` on every configuration). "The TEU every week" below is the 'week' reading; the default reading
> spreads the Confirmed TEU over the weeks. Configurations saved before were moved to the 'week' reading, unchanged.

Items 1–4 of the review of the standalone Steering & Allocation app (2026-10-21). Scope doc:
https://claude.ai/artifact/X9n2jk6TyGFKfbE7GsWKCy; approved mockup: https://claude.ai/artifact/KTkERe9u1qHg1yaESQaCEm.
Before this, space configurations knew the space and Lane Steering (§8.36) knew the carrier order,
but only escalations read Lane Steering, and it ignored space. Space configurations stay the source
of space (the Steering & Allocation app replaced them; CargoDesk deliberately does not).

- **Story 1 — weekly space (`allocations.space_basis` = `period` | `week`, default `period`).**
  - Weekly space holds `allocated_teu` every ISO week (Monday–Sunday, UTC) of its period, nothing
    carried over. A shipment counts in the week of its ETD, else of its cargo-ready date
    (`lib/iso-week.js`, mirrored by `src/utils/isoWeek.js`).
  - `loadTeuBuckets` keeps a whole-period total and one bucket set per week. `withBuckets(base,
    entry, onDate)` shows weekly space for one week: the ETD's on `/match`, today's (or `?date=`)
    on the list, kept inside the period. It adds `week` / `weekNumber`; `allocatedTEU` stays the
    TEU per week. The list also returns `weeks[]` and `periodTotals`.
  - `recomputeSpaceBadge` measures a shipment only against the others in its week.
    `syncShipmentFromLegs` refreshes the pool when the ETD moves (a roll), and a basis or TEU
    change refreshes it too.
  - The minimum commitment stays a period figure. It is checked against TEU per week × weeks, and
    the list's MQC flag reads `periodTotals`.
  - Dashboards that add configurations up use `teuOverRange` (weekly TEU × the range's weeks
    inside the period). The Contract Consumption tab also counts only the shipments sailing in
    those weeks. Landing and Command Center compare against `periodTeuOf`.
- **Story 2 — where to book (`lib/where-to-book.js` = `ctx.whereToBook`; `GET /api/where-to-book`
  with `?shipmentId=` or typed values).**
  - **The line.** The customer's own Lane Steering line (`ctx.steeringFor`), else the line for
    everyone. No line, no steered answer.
  - **Each option** is skipped (contract gone, not Active, not valid on the date, another named
    account, route not covered, space only for another loop or commodity), full, or available.
  - **Its space** is the configurations on its contract from `ctx.matchAllocations`, judged in the
    ETD's week. On the line for everyone: the customer's own first, then everyone's. On a
    customer's own line: their own when they have some there (never spilling into the general
    space), else the contract's general space. A contract with no configuration for the shipment
    is order only: available, no cap.
  - **The pick** is the first available option, on its first configuration with free space
    (allocated − confirmed − pending). A shipment bigger than what's left stays there as an
    overbooking; every option full → the first one not skipped, as an overbooking. **Since 2026-12-13 (§8.72, S6)** the pick
    goes down the order to the first option with real space for the whole shipment, then one inside its overbooking room,
    and an option the contract can't price is never the pick.
  - **Read by:** the contract picker (`WhereToBookPanel`, `src/components/shared/WhereToBook.jsx`,
    in `ContractPickerModal`; the pick is pre-selected, still needing Confirm Selection; since §8.72 the pop-up
    `WhereToBookDialog.jsx` instead, the panel kept for Check), Lane
    Steering's Check dialog and option space list, and the escalation alternatives.
    `alternatives()` now wraps `forShipment(row, { anyLoop: true, noHaulage: true })`, keeping its
    output shape and note wording. Its `remainingTeu` is now the stricter free figure, so the
    no-answer switch reads it.
  - `lane_steerings.note` is a note on the line, shown with the answer.
- **Story 3 — the verdict (`shipments.steering_line_id`, `steering_verdict`, `steering_rank`,
  `steering_pick` JSON, `steering_reason`, `steering_checked_at`; `ctx.whereToBook.recordVerdict`).**
  - Worked out on the server, never trusted from a screen. It runs on shipment create and on an
    update that changes the contract, its space, the contract type or the carrier
    (routes/shipments.js), on quote conversion, and on an escalation rebook (`rebooked`). The
    loop check that drops space records `other_loop`.
  - **Verdicts:**
    - `steered`: no higher option had space;
    - `out_of_order`: a higher option had space;
    - `other_contract` / `other_carrier` / `spot`: an option had space;
    - `not_covered`: no line, or no option with space;
    - `customer_own` / `no_contract`: left out of the report.
  - A reason given alone (`steeringReason` with no contract change) updates only the reason, so
    the verdict stands as it was judged.
  - Not-followed verdicts log `BOOKED_OUT_OF_ORDER` / `BOOKED_OFF_STEERING` with the better option
    and the reason.
  - **On screen:** `steeringCheck` + `SteeringWarningDialog` ask for a reason (required) before
    confirming a lower option, an off-line contract, or SPOT (ContractAssignModal), with "Book on
    #1 instead". The server takes the save either way (warn, never block).
  - The Schedules page's Contract area shows the verdict chip (`steeringChipOf`).
- **Story 4 — the report (`GET /api/reports/steering?from&to&carrier&lane&office`, Dashboard →
  Steering, `SteeringReport.jsx`).**
  - Covers shipments with an ETD (else a cargo-ready date) in the dates, scoped like the Shipments
    list. Customer Own and Pending are left out.
  - **Steering rate** = (steered + rebooked) ÷ everything in the rate; `not_covered` and
    `not_recorded` (assigned before this shipped) are counted outside it.
  - Broken down by trade lane and by carrier, with the not-followed shipments (pick, reason, link
    in a new tab).
  - The Contract Consumption tab's *Steered here* columns still answer the narrower picker
    question (§8.31).
  - Since 2026-12-19 (§8.73) the report is the first of four views on the tab (with Unsteered
    bookings, Customer performance and Carrier count), and counts "Without steering" (`unsteered`).
- **Tests.**
  - Backend: `weekly-space` (30), `where-to-book` (23), `steering-verdict` (21, including the report).
  - Vitest: `isoWeek`, `contractConsumption`, `spaceConfigTable`, the Space Configurations form,
    `WhereToBook`, `SteeringReport`.
  - Cypress: `where-to-book` (4).

### 8.40 House Bill of Lading: issue rules, toward a DCSA transport document (Epic TKT-C7EBU3, 2026-10-21)

Plan and gap analysis: https://claude.ai/artifact/FF9eMZXXMLHdJkCk5abaoU (25 gaps, 9 high). The House B/L was a
printed BL01 (`shipment_documents`) plus two date stamps (§8.15 has the House/Master split). The epic makes it a
DCSA transport document (eBL 3.0 shape, shared with the Master in DCSA Phase 4), prints BL01 from it, guards the
release, and issues and surrenders it as an eBL through a built-in eBL platform. It delivers DCSA everywhere
Phase 7 (`TKT-VYCTPK`, §8.35). Decided by the user on 2026-10-21, all as recommended:
- **D1:** B/L numbers come from a series per issuing office, assigned at issue.
- **D2:** "received for shipment" once the carrier confirmed; "shipped on board" once loaded.
- **D3:** release is blocked on unpaid collect charges, credit hold or unsurrendered originals, with a
  finance override.
- **D4:** eBL issuance and surrender against a built-in platform; no PINT.

- **Story 1 — issue rules (`TKT-E8R1UF`, built).** An issued (confirmed) House B/L only moves forward, like the
  billing documents (`HOUSE_BL` beside `BILLING_DOC_TYPES` in routes/shipment-ops.js):
  - it can't be deleted or set back to draft; it is voided, and voiding an issued one needs a reason
    (`voidReason`, kept on the VOIDED entity event);
  - a voided one stays voided and can't be deleted;
  - one issued House B/L per shipment: the PATCH checks first for a readable 409, and the partial unique
    index `ux_shipment_documents_one_issued_house_bl` (`doc_type='BL01' AND status='confirmed'`) holds under
    concurrent issues (a 23505 becomes the same 409);
  - a regenerated draft (`POST …/documents/generate`, BL01) replaces the earlier BL01 drafts in the same
    transaction; a carrier booking linked to one of them (`bl_document_id`) follows to the new draft, and each
    replaced draft gets a REPLACED entity event. Uploaded BL01 files are left alone;
  - the Documents page shows **Void** on an issued House B/L instead of ✕, marks voided rows Voided, and a
    type whose only document is voided counts as missing.
- **The nine high gaps first (the user, 2026-10-21).** G1–G3 are Story 1; G4, G8, G10, G19, G23 and G24 below,
  with their screens (mockup https://claude.ai/artifact/Tr9cyqXe31HqYTxy63ap7Z). The medium and low gaps followed on
  2026-10-24 ("The remaining gaps", below). G25, declaring the House B/Ls to the carrier in the Master SI, waits on
  DCSA Phase 4 (the Master transport document).
- **The record, G23 (`lib/house-bl.js` = `ctx.houseBl`).** `transport_documents`, one row per House B/L version,
  in DCSA eBL 3.0 terms (`status` = `TRANSPORT_DOCUMENT_STATUS`, `type_code` BOL|SWB, the Seaway Bill → SWB),
  and `transport_document_events` for its history. Two partial unique indexes: one live House B/L per shipment
  (issued or in a surrender), one House draft.
  - **Generating** a BL01 draft creates or updates the House draft (`onDraftGenerated`, in the insert transaction).
  - **Confirming** issues it (`prepareIssue` then `apply(tx)`, atomically with the document): readiness first; then
    the issue date, the place of issue (the export office's UN/LOCODE), the type and the B/L number. The number is
    also written to `shipments.bl_number` when that is empty. The DCSA TransportDocument is built, checked against the
    vendored spec, and kept (`payload`, `payload_errors`). Voiding, deleting a draft and surrendering update the record.
  - **Startup migration** (`migrateLegacyHouseBls`, idempotent): each BL01 got a record. Confirmed became ISSUED, or
    SURRENDERED_FOR_DELIVERY when it had been marked surrendered, with the released stamp kept. The newest draft per
    shipment became the House draft, and voided stayed voided. It records what the old print said (shipped on board,
    no date). First run: 14 records.
  - **API (`routes/house-bl.js`):** `GET /api/shipments/:id/house-bl` returns the records, readiness, release checks,
    loading facts and package codes. Also `…/:tdId/events` and `…/:tdId/dcsa`.
- **Readiness, G4.** Issue is refused (409) with a plain list of what's missing:
  - shipper and consignee with street, city and country; a notify party;
  - both ports; vessel and voyage; a CONFIRMED carrier booking with its number; the release type;
  - an accepted AES/EEI filing, when there is one;
  - per container: number, seal, package count and kind, gross weight, description, a 6–10 digit HS code;
  - for a shipped-on-board draft, recorded loading;
  - a B/L number of at most 20 characters, not used on another shipment.
- **Shipped on board or received for shipment, G8 (D2).** The generate request may carry
  `houseBl: { shippedOnBoard, onBoardDate, onBoardDateTyped }`, which is what the PDF prints.
  - Without it, the draft is taken as the old print: always SHIPPED ON BOARD.
  - The on-board date comes from the first Loaded (else Sailed) container event, else the completed Vessel Departed
    milestone, else a typed date (never in the future).
  - A shipped-on-board draft with no loading can be generated but not issued. A received-for-shipment one is issued
    with the Gate In date, else the issue date.
- **Packages, G10.** `containers.number_of_packages`, `package_code` (UN/ECE Rec. 21: `PACKAGE_CODES`) and
  `package_description`. A whole-row container save that omits them keeps the stored values, because the Cargo form
  doesn't send them yet.
- **Release, G19 (D3).** `PATCH …/bl-release` runs `releaseChecks`:
  - **originals:** surrendered, or no originals (Seaway Bill). For an Original B/L, `bl-surrender` is now recorded
    on the import side, where the originals are presented; a telex release stays export side;
  - **collect charges:** every collect SELL line sits on a paid invoice or statement (`billingHolds`);
  - **credit hold:** the consignee isn't on credit hold.
  - Blocked: 409 with `blocks`. `{ override: true, overrideReason }` from an admin or a user with finance access
    releases anyway; the RELEASED_WITH_OVERRIDE event names what was overridden.
  - Release completes Cargo Released. With a House B/L issued, the Delivery Order (DO01) is refused until release.
- **eBL, G24 (D4; `lib/ebl.js` = `ctx.ebl`, `lib/ebl-platform-simulator.js` = `ctx.eblPlatform`, `routes/ebl.js`).**
  - **Issuing:** `POST /api/shipments/:id/house-bl/issue-ebl { platform = "WAVE", partyCode? }` sends an issued House
    B/L to a platform (DCSA eBL Issuance 3.0).
    - The issue-to party is the shipper, with its platform id: a customer identifier whose type is the platform code.
    - The legal entity must have a SCAC (`branches.scac`, new), a street and a phone or email.
    - The document must pass the spec.
    - The manifest holds SHA-256 checksums of the RFC 8785 canonical document and issue-to party, signed as a compact
      JWS (RS256) with the active `org_signing_certs` key, the same one that signs the PDFs.
  - **Receivers:** `POST /api/ebl/v3/ebl-issuance-responses` (ISSU; BREQ and REFU go back to paper with the reason)
    and `POST /api/ebl/v3/ebl-surrender-requests`. These carry the platform credential instead of a JWT, so they are
    exempt from the `/api` auth guard, like the carrier webhooks.
  - **Surrender:** SREQ runs the release checks except the originals; it is answered SURR (surrendered for delivery
    and released) or SREJ (the reasons, back to ISSUED). AREQ is answered SURR, giving SURRENDERED_FOR_AMENDMENT,
    after which a new version can be issued. Answers go asynchronously to the platform's `/v3/ebl-surrender-responses`.
  - **Spec checks:** every message in both directions is checked against the vendored specs.
  - **The built-in platform** (`/ebl-sim/v3/…`, on the DCSA carrier's Demo switch) verifies the JWS and the checksums,
    and holds the document. Test Tools plays the platform and the holders:
    `GET/POST /api/test-tools/ebl-sim/documents[/:ref/:action]`, with the actions ISSU|BREQ|REFU, endorse, SREQ|AREQ.
  - **Identifiers mapping:** LEI, DUNS, FMC, DID and platform ids become identifyingCodes; VAT and EORI become
    taxLegalReferences. A named consignee needs one identifying code on a DCSA transport document.
- **Also fixed:** deleting a BL01 that the carrier booking linked returned a 500 (a foreign key). The booking now lets go first.
- **The screens** (the mockup https://claude.ai/artifact/Tr9cyqXe31HqYTxy63ap7Z, approved 2026-10-21):
  - **House B/L panel** (`src/components/shared/HouseBlPanel.jsx`) at the top of the shipment's Documents page.
    `DocumentsModal` renders it, keyed by shipment, and shares `docs` with it: each reloads after the other changes.
    - It shows a stepper (Draft, Issued, Surrendered, Released), the record and its history.
    - The next-step card: readiness items with a link to where each is fixed (`fixPlaceOf`); "what the B/L says"
      (shipped on board from the Loaded event or a typed date, or received for shipment); Generate draft and Issue.
    - Issue builds the PDF dated today, then confirms it.
    - After issue: originals presented at destination, or surrendered at origin; the release dialog
      (`ReleaseCargoModal`, three checks, the override for an admin or a finance user); Issue as eBL (platform,
      issue-to id, what the entity still lacks); Void with a reason.
    - It looks again every 4 s while the platform has something pending.
  - **`src/utils/houseBlDocument.js`** builds the BL01 HTML for the panel and for Generate Document. It adds the
    notify party, the issuer from the summary, and the statement, and returns the `houseBl` claim the server checks.
    Generate Document asks "what the B/L says" for a BL01.
  - **The print** (`buildBillOfLadingHtml`):
    - on board or received for shipment, with its date;
    - container/seal, marks, packages; the FCL clauses;
    - the notify address; freight payable at; 3 (THREE) originals;
    - the place of issue (the issuing office); the legal entity "as carrier", signed by the user.
    - A custom Document Template still renders its own layout.
  - **Packages: separate B/L fields, by the user's choice (2026-10-21).** Packages and Kind of packages
    (UN/ECE codes, `PACKAGE_CODES` in `src/utils/dcsaCodes.js`, mirrored from lib/house-bl.js) on the container
    form, and a Packages column in the Cargo table. They are independent of the `container_packages` manifest;
    deriving them from the manifest was offered and declined.
  - **Test Tools → eBL Platform** (`src/pages/EblPlatformPanel.jsx`): each eBL with its shipment, state and holder,
    and only the actions valid now (ISSU/BREQ/REFU with a reason, Endorse with a name and platform id, SREQ, AREQ).
  - **Organisation → Branch:** a SCAC field (also on create). **Customers → Identifiers:** LEI, FMC and an
    "eBL platform ids" group (WAVE, CARX, …). "Tax ID" maps to DCSA's TIN.
  - The summary gained `issuer` and `ebl` (platforms, the shipper's platform ids, the entity's gaps).
- **The remaining gaps (2026-10-24; mockup https://claude.ai/artifact/CnuymDL2eUEnxnD8oDtj57).**
  - **G5, the number series (D1).** Each export office has a series: `hbl_prefix` (empty = the UN/LOCODE's place
    letters + HBL, NLRTM → RTMHBL; 2–10 capitals or digits, unique across offices), the 2-digit year and a 5-digit
    sequence (`hbl_next_seq`, back to 1 when `hbl_seq_year` changes), e.g. RTMHBL2600123.
    - `POST /api/shipments/:id/house-bl/number` (`assignNumber`) returns the shipment's own number, or takes the next
      from the export office's series in a transaction and keeps it on the shipment (`bl_number_source` SERIES), so an
      issue that fails part-way reuses it. A number used anywhere (voided ones included, typed ones too) is skipped.
    - The panel's Issue calls it first, then prints the copy with the number. A draft generated before prints
      "assigned at issue" and keeps an empty reference; such a draft can't be confirmed from the Documents list.
    - A typed number (Conditions, `bl_number_source` TYPED: a B/L already issued on paper) is used as it is.
    - Voiding a series number releases it from the shipment; the next House B/L takes a new one.
    - `PUT /api/shipments/:id` refuses a different number while a House B/L stands (issued, or awaiting its amended
      version); a blank number in a save keeps an issued or series number (a page still holding the shipment from
      before the number was taken sends it blank).
    - `GET /api/offices` and the office PUT return `hblPrefix`, `hblDefaultPrefix` and `hblNextNumber`.
  - **G6, corrections.** `POST …/house-bl/surrender-for-amendment { reason }` (paper; an eBL uses the platform's AREQ,
    same path `onSurrenderedForAmendment`): the version becomes SURRENDERED_FOR_AMENDMENT with its reason, its BL01
    copy is voided as a document (not as a B/L), and the next draft or issue is version + 1 with `supersedes_id`,
    under the same number (`amendmentOf`). A released B/L can't be amended.
    - `changedSinceIssue`: the issued DCSA document against one built from today's data, field by field (parties,
      ports, vessels, carriage, cargo, containers, freight terms, to order, declared value); the panel lists them.
      The vessel role is ignored there, because B/Ls issued before 2026-10-22 carry none.
  - **G11, to order.** `shipments.bl_to_order`: '' named, CONSIGNEE "to order of" the consignee, SHIPPER "to order"
    (no consignee on the document; readiness then doesn't ask for one). DCSA `isToOrder`; never on a Sea Waybill
    (readiness says so). The endorsee isn't named at issue (blank endorsed): who presented the originals is recorded
    at the surrender (`presentedBy` on `bl-surrender`; for an eBL, the last recipient of the SREQ's endorsement chain).
  - **G12 and G14, originals, copies and freight.** The draft's `houseBl` claim may carry `originals` (1–9; a Sea
    Waybill 0), `copies` (0–20) and `withCharges` (`countsOf`), stored on the record. DCSA gets the four counts (an eBL
    is one original). With charges, the print and DCSA `charges` list the shipment's SELL lines (`chargesOf`, reversals
    left out); without, the print says FREIGHT PREPAID/COLLECT AS ARRANGED.
  - **G16, the carriage.** `routingOf`: every SEA leg with a vessel (the first FIRST_SEA_GOING, the main leg
    (lib/mainLeg.js) MOTHER), and pre-/on-carriage from Pick-up/Delivery legs that are carrier's haulage.
  - **G17, reefer and dangerous goods.** A reefer with `set_temperature_c` gets DCSA `activeReeferSettings` (°C) and
    prints REEFER · SET AT …; a DG container needs `dg_un_number` (4 digits; "UN 1263" saved as 1263) and
    `dg_proper_shipping_name` to issue, sent as `outerPackaging.dangerousGoods` and printed under the container.
  - **G18, after issue.** `POST …/house-bl/originals-handover { to, method (In person|Courier|Mail), trackingRef
    (courier), count, handedOverOn, note }` logs ORIGINALS_HANDED_OVER while the B/L is ISSUED. A telex release
    surrendered at origin sends the telex release notice (`sendTelexReleaseNotice`): a High Kanban task
    `telex_release_notice` for the import office's manager, once per record (`telex_notice_ticket_id`).
  - **G21, overdue tasks.** `resolveOpsTickets` (server.js) closes a `milestone_overdue` task (Ready or In Progress →
    Done, with a closing line) when its milestone is completed: `autoCompleteMilestone` and the milestone PUT call
    `onMilestoneCompleted`, and the hourly sweep catches the rest, including tasks of Completed or Cancelled
    shipments. The 44 open "B/L Issued" tasks found on 2026-10-22 are for milestones still open; they close as those
    House B/Ls are issued in CargoDesk.
  - **G22, the carrier's B/L.** `link-bl-document` accepts the Master B/L (MB01) only; a House B/L linked before
    stays linked until it is changed. The review page lists MB01 documents ("Link Master B/L").
  - **Screens.** The House B/L panel: the number line (series or typed, or kept by an amendment), originals and
    copies and freight in "what the B/L says", the version and to-order rows, a versions box, the changed-since-issue
    warning, the originals log with its form, "presented by" at destination, surrender for amendment with a reason,
    "Version N replaces version N-1", the telex notice. Office edit (SE offices): the prefix and the next number.
    Conditions: "Consignee on the B/L" and the number hint. Container form: UN number and proper shipping name.
    Generate Document shows the B/L number read-only. The print: the number or "assigned at issue", to order,
    originals and copies, freight as arranged or the charges table, every vessel and the on-carriage, reefer and DG
    lines, "VERSION N · AMENDED".
- **Tests.**
  - Backend: `house-bl-issue-rules` (24), `house-bl-record` (40: G10, G23, G4, G8, G19), `house-bl-ebl` (23: issuance,
    ISSU/BREQ, endorse, SREQ to SURR or SREJ, AREQ, the credential), `house-bl-series` (44: G5, G6, G21) and
    `house-bl-content` (38: G11, G12, G14, G16, G17, G18, each DCSA document checked against the spec);
    `carrier-booking` covers G22.
  - Vitest: `HouseBlPanel` (16), `houseBlPrint` (11), `dcsaCodes` (the package codes mirror).
  - Cypress `house-bl` (6): issue, originals and release; the packages fix; eBL through Test Tools; the series number,
    originals log and version 2; to order on Conditions; the telex notice. `carrier-booking-lifecycle` links an MB01.
  - The helper `tests/helpers/house-bl.mjs` builds a shipment ready to issue and takes its series number
    (`numbered: false` to leave it); test runs advance the export office's series counter.

### 8.41 The DCSA message review: Booking conditions, Shipping Instructions 3.0, VGM 1.0, Track & Trace 3.0 (TKT-6SOX30, 2026-10-27)

The user asked for a review of every message CargoDesk sends a carrier against the DCSA standards, and
for the problems found to be fixed. Before this, only the booking was DCSA: Shipping Instructions and VGM
were recorded in home-made formats and sent nowhere, and Track & Trace was still built against 2.2.

- **One HTTP path (`lib/carrier-integrations/dcsa-http.js`).** `dcsaCall` is shared by every standard. It
  validates the body before sending, sets `API-Version` (the major version for the `/v2`, `/v3` paths; the
  full spec version for T&T and VGM, whose paths aren't versioned), and validates the carrier's answer for
  GETs and for VGM's POST. Error text includes DCSA `errors` and `feedbackElements` messages.
- **No invented fields.** DCSA's schemas allow additional properties, so a misspelt field passed
  validation and the carrier would have ignored it. `lib/dcsa/validate.js` now has `unknownFields` /
  `unknownFieldsOfSchema`, and `validateOutbound` / `validateOutboundSchema`, which fail on any field the
  spec doesn't define. Every message CargoDesk builds is checked with them: booking requests (and updates
  and cancellations, through `dcsaCall`), Shipping Instructions, VGM, the House B/L transport document,
  eBL issuance requests and surrender answers, and the built-in carrier's own notifications. What a
  carrier sends is checked with the lenient validators, because DCSA lets carriers add fields.
- **Booking 2.0 conditions.** The spec states some rules in its descriptions, not its schema.
  `bookingConditionProblems` (dcsa-bkg-v2) checks them, and Send Booking Request and the update refuse a
  booking that breaks one, before anything is recorded:
  - exactly one of `serviceContractReference` and `contractQuotationReference`;
  - a `carrierExportVoyageNumber` only with the vessel or the service;
  - an `expectedDepartureDate` when there is no vessel and voyage;
  - a `declaredValueCurrency` with a `declaredValue`.

  The contract number goes as `serviceContractReference`. A SPOT shipment's reference (or the quotation
  reference) goes as `contractQuotationReference`. The Carrier Booking page already required a contract
  or reference, so the rule matches the product.
- **The carrier's local office (decided by the user).** The Line Agents (Export and Import) are the
  carrier's local representatives, so a booking is placed with the local one, not the carrier's head
  office. The shipment's **Line Agent (Export)** party is sent as `documentParties.carrierBookingOffice`:
  its name, `UNLocationCode` = the POL, its address and contact. *(Since 2026-11-16 (§8.53): the shipment's
  carrier booking office, at its own UN/LOCODE.)* Booking 2.0 has no field for the import
  side's agent. `bookingAgent` is the export office's legal entity (branch) with its email and phone, and
  is left out when there is none.
- **The message log.** For outbound messages `edi_messages.raw_payload` is the DCSA body exactly as sent,
  and `parsed_payload` is CargoDesk's own summary. The Review tab's comparison reads `parsed_payload`
  first.
- **Shipping Instructions 3.0 (`dcsa-ebl-v3.js`, `routes/shipping-instructions.js`).**
  - Submit sends `POST /v3/shipping-instructions` (202 + `shippingInstructionsReference`) through
    `carrierIntegrationFor(carrier, 'shipping-instructions')`. There is no fallback: with no DCSA
    connection the submit is refused (400).
  - The body is built from the shipment. The shipper is the NVOCC party when there is one (these are
    the instructions for the carrier's Master B/L), else the shipper. Containers are carrier-owned
    `equipmentReference` entries with their seals. The contact is the export office's legal entity.
  - Missing data refuses the submit and names each gap: the carrier's booking number, the parties, a
    contact, and per container the number, seal, HS code, gross weight and description.
  - The carrier answers with CloudEvents of type `org.dcsa.shipping-instructions.v3` at the same
    webhook (answered 204), or by a 15-minute poll (`GET /v3/shipping-instructions/{ref}`).
    `applyShippingInstructionsState` maps the DCSA state: RECEIVED / UPDATE_RECEIVED → Submitted;
    COMPLETED → Confirmed; PENDING_UPDATE → Rejected with the carrier's feedback; DECLINED / CANCELLED →
    Rejected, final.
  - After a PENDING_UPDATE, Reset keeps the reference, and the next Submit is a DCSA update
    (`PUT /v3/shipping-instructions/{ref}`, UpdateShippingInstructions).
- **VGM 1.0 (`dcsa-vgm-v1.js`, `routes/shipments.js` `sendVgm`).** CargoDesk is the VGM Producer.
  - **Sending.** One declaration per container goes to `POST /vgm-declarations`, under
    `declarationReference` `CD-VGM-<container id>`. It is sent:
    - when the container's VGM is marked Submitted;
    - again, replacing the earlier one, when the weight, method or container number changes while
      Submitted or Accepted;
    - as a retraction (`isRetracted`) when the VGM goes back to Pending.
  - **Content.** The weight is in KGM; the method is SM1 / SM2 ("Method 1" / "Method 2"). The shipper is
    the responsible party, the export office's legal entity is the submitting party, and the user is
    the signatory.
  - **Refusals.** The container save is refused when there is no weight or method, no DCSA connection,
    or the carrier refuses the declaration (an ERROR in `feedbackElements`).
  - The VGM Simulator's accept / reject in Test Tools remains a terminal-validation stand-in, because
    VGM 1.0 defines no answer message. _(Removed 2026-10-29, release audit R5 (§8.44): it answered real carriers'
    declarations too and wasn't closed in production; a carrier's view of a VGM shows in its events.)_
- **Track & Trace 3.0.** `getEvents` pulls `GET /events` (`eventTypes`, cursor paging through
  `Next-Page-Cursor`). `tnt-mapping.js` reads the v3 `eventClassification` and maps it to the flat codes
  the mapping already used (GATED_IN → GTIN, LOADED → LOAD, DEPARTED → DEPA, ACTUAL → ACT, …). It
  skips retracted events.
- **Escalation rebook (a bug found in the review).** A rebook to another carrier kept the old carrier's
  contract and quote, so the new booking would have named a contract the new carrier doesn't have.
  - On a carrier change the old `contract_id`, `allocation_id` and reference now come off.
  - The contract number the instructions name becomes the shipment's reference, and the shipment
    becomes Central on it. An instruction's number always comes from a contract (Lane Steering or the
    contract search), even when there is no contract record.
  - Instructions for another carrier that name no contract are refused when they are sent (400, "Name
    the MSCU contract to book on…"). Book As Instructed checks again before anything changes, so it
    can't leave a shipment on the new carrier with no booking sent.
  - Same-carrier rebooks are unchanged.
- **The built-in carrier** now also plays Shipping Instructions (`/dcsa-sim/v3/shipping-instructions`:
  POST, GET and PUT; Test Tools → complete, request an update, or decline; signed notifications) and VGM
  (`/dcsa-sim/vgm-declarations`, listed at `GET /api/test-tools/dcsa-sim/vgm-declarations`).
  Its capabilities are booking, shipping-instructions, vgm and spot-rates. Carrier Integrations offers
  the two new capabilities, and `GET /api/carrier-connections/:carrier` reports them.
- **Not DCSA.** Customs filings (AES / EEI, ISF) stay as they are, because no DCSA standard covers them.
  House B/Ls in the Shipping Instructions (`houseBillOfLadings`, gap G25) were added the next day (§8.42).
- **Tests.**
  - `dcsa-messages` (39, new), through the built-in carrier:
    - the booking body as logged (valid, no undefined fields, the contract, the booking office, the
      booking agent);
    - refusals for no contract and for no sailing;
    - the spot quote reference;
    - VGM declare, re-declare, retract, re-declare and the no-weight refusal;
    - SI submit, update requested, reopen, update, complete, plus the no-booking refusal.
  - `carrier-integrations` (34) covers a signed but invalid SI notification (400) and an unknown
    reference (404).
  - `booking-escalations` (40) covers the refused instructions; `booking-escalation-book`,
    `booking-carrier-answers` and `main-vessel-carrier-changes` instruct with the new carrier's contract.
  - `dcsa-lifecycle` uses a T&T 3.0 fake carrier.
  - Tests that send bookings now give their shipments a contract or quote reference.

### 8.42 DCSA phases 4–6: the Master B/L, VGM declarations, carrier events, vessel schedules (2026-10-28)

The user asked to "build the rest" after §8.41: the open parts of plan phases 4–6. Server first, then the
screens from the approved mockup (https://claude.ai/artifact/VUTPKnRAjdPjfb8DntUxVs). A read-only review
(four reviewers: spec, correctness, data, tests) ran before the screens. Its findings are fixed below.

- **Shipping Instructions, as the spec means them.** COMPLETED means the transport document was surrendered
  for delivery, not that the carrier accepted the instructions; CargoDesk read it as acceptance before.
  - The carrier accepts the instructions by drafting its Master B/L from them. That shows them as Confirmed
    (`routes/master-bl.js`).
  - A correction sent after the carrier asked for one (PENDING_UPDATE + UPDATE_RECEIVED) shows as Submitted,
    not as a second rejection.
  - "Send update" sends the shipment's current data under the same reference. Cancel sends PATCH
    `CANCELLED`, or `UPDATE_CANCELLED` for a pending update only.
  - Both are refused once the carrier has issued the Master B/L. Reset after a cancellation starts new
    instructions.
  - The poll also covers Confirmed instructions the carrier hasn't completed.
  - The instructions keep the `transportDocumentReference` the carrier reports.
- **The carrier's Master B/L (`routes/master-bl.js`, `transport_documents.role='MASTER'`).** A transport-document
  notification (`org.dcsa.transport-document.v3`) or a poll gives the reference; CargoDesk reads the document
  (`GET /v3/transport-documents/{ref}`) and keeps it on the row.
  - **Matching.** The spec's own notifications carry only the status and the document's reference. The
    instructions are found by the SI reference when there is one; else by the reference the carrier gave
    them; else by the Master B/L row already held; else by reading the document, which names its
    instructions. A notification about instructions finds them by either reference.
  - **Spellings.** `VOID` and `SURRENDER_FOR_*` (the notification's spellings) are stored as `VOIDED` and
    `SURRENDERED_FOR_*`.
  - **A draft** (or a redraft) opens a `master_bl_draft` review task for the export side. Its approval is
    cleared on a redraft.
  - **The review** compares the draft with the instructions the carrier holds (`compareDraft`). An update it
    cancelled or declined doesn't count. Ports and the vessel are compared with the shipment.
  - **Approve** sends `PATCH {transportDocumentStatus: APPROVED}`. Issued: the shipment takes the Master
    B/L number, and B/L Issued completes.
  - **Polling.** A 15-minute poll covers drafts to surrenders. Admin triggers: `POST /api/master-bl/poll-sweep`
    and `POST /api/shipping-instructions/poll-sweep`.
- **House B/Ls in the Master's instructions (G25).** The House B/L as issued goes as `houseBillOfLadings`
  (`houseBillOfLadingFrom`), but only where the destination's advance filing takes House-level data:
  - CN (8 digits) into the EU and Northern Ireland;
  - HTS into the US;
  - NCM into Mercosur.

  A package with no package code, or a commodity code too short for the tariff, is asked for instead of
  guessed (`houseBillOfLadingFor`). Northern Ireland's ports count as the ICS2 zone.
- **VGM declarations (`vgm_declarations`).** Every declaration, re-declaration and retraction is kept: the
  weight, the method, the signatory, the parties, the payload and the carrier's feedback.
  - **Legacy rows.** VGMs marked Submitted before 2026-10-27 are backfilled as legacy rows that were never
    sent (one pass over `edi_messages`).
  - **Containers.** A declaration outlives its container (`ON DELETE SET NULL`). A container whose VGM the
    carrier holds can't be removed until it is withdrawn.
  - **Documents (the user's decision).** Each declaration has its evidence (`VG02`: the weighbridge ticket
    for Method 1, the weight calculation for Method 2) and its generated `VG01` VGM Declaration
    (`buildVgmDeclarationHtml`). Both are linked by `shipment_documents.vgm_declaration_id`.
  - **The flag.** The current declaration shows "No evidence on file" until evidence is attached, and a
    re-declaration needs its own.
- **Events and milestones on DCSA (`lib/dcsa/codes.js`, `lib/milestone-events.js`).**
  - **Container events** keep their label and gain the DCSA classification (`CONTAINER_EVENT_DCSA`): event
    type, code, classifier, empty or laden, and the UN/LOCODE. A typed location counts as a port only when
    it is one of the shipment's own ports.
  - **Milestones** carry the DCSA events that complete them (`dcsa_events`, default `MILESTONE_DCSA`); a
    template can set its own, checked against the code lists.
  - **`ctx.milestoneEvents.onEvent`** completes a milestone when an ACTUAL event matches:
    - an EQUIPMENT matcher holds once every container has the event;
    - a carrier's event that names no place doesn't count as at the shipment's port.

    The booking confirmation, the instructions received, the Master B/L issued and container events all
    go through it.
  - **Cargo Released** takes a release only against the B/L or a container release order.
- **Track & Trace 3.0 (`lib/track-trace.js`, `carrier_events`).** The pull and the push
  (`POST /api/carrier-webhooks/:id/events`, signed, answered with `feedbackElements` and `API-Version`) both
  end in `applyEvents`.
  - **Kept.** Each event is kept by its eventID with what CargoDesk did with it (`applied`). Of two copies,
    the one with the later `eventUpdatedDateTime` stands.
  - **Corrections.** A newer version corrects the container events made from it.
  - **Retractions.** A retraction removes those container events and undoes the leg time it set: back to
    the carrier's latest estimate, or to the earlier value. A retraction is routed by its eventID alone.
  - **Vessel times.** A TRANSPORT event moves the sea leg's time. An actual one confirms it
    (`dcsa_actual`); an estimate updates it (`dcsa`) unless a confirmed time is there.
  - **Routing.** A pushed event reaches its shipments by eventID, by any document it names (booking,
    Master B/L, Shipping Instructions, VGM), by container, or by vessel and voyage. The vessel-and-voyage
    route needs a voyage and a leg date within 21 days.
  - **Batches.** One batch per shipment runs at a time.
- **Vessel schedules (OVS 3.0, `dcsa-ovs-v3.js`, `routes/vessel-schedules.js`).** "Check vessel times" (and an
  hourly sweep for carriers with their own `vessel-schedules` integration) reads the carrier's planned,
  estimated and actual times for each sea leg's vessel and voyage. They go through the same `applyVesselTime`.
  - **AIS is the fallback.** It never overwrites a `dcsa_actual` time.
  - **`API-Version`.** It is the full version for OVS too.
- **The built-in carrier** now also plays:
  - the Master B/L: `transport-documents.js` with draft, issue, surrender and void; it declines
    instructions for a booking it doesn't hold, and notifies in the spec's lightweight form and spellings;
  - Track & Trace: `track-trace.js` serves `GET /events` (cursor) and pushes `POST /events`;
  - vessel schedules: `vessel-schedules.js` serves `GET /v3/service-schedules`.

  Its capabilities add tracking and vessel-schedules.
- **Screens.**
  - **Shipping Instructions:** the carrier's state; House B/Ls included; Send update; Cancel (with a
    confirm); Cancel the update. The foldable Master B/L card (`MasterBlPanel.jsx`) shows status steps,
    differences on top, six key facts marked ✓ or ≠, "Show all N fields", Approve draft, and "Ask the carrier
    again".
  - **VGM:** an Evidence column, and each container's declarations with their files, "Attach weighbridge
    ticket / weight calculation" and "Generate VG01".
  - **Milestones & Events (`CarrierEventsPanel.jsx`):** the sea legs' times with ACTUAL / EST / AIS tags;
    each milestone's DCSA events; "From the carrier" with Sync carrier events and Check vessel times.
  - **Test Tools → DCSA Carrier (`DcsaCarrierTabs.jsx`):** the new tabs Shipping Instructions & B/L, Track &
    Trace (report, retract) and Vessel times.
- **Review fixes worth knowing (2026-10-28).**
  - An older database with two confirmed BL01 on one shipment boots, with a warning; it no longer refuses
    to start.
  - The UN/LOCODE backfill no longer reads "BUSAN" as a port code.
  - The sea-leg test is `leg_type='SEA' OR (blank leg_type AND mot='SEA')`.
  - Shipment delete also removes `transport_document_events`.
  - Indexes for the milestone engine and the correlation lookups.
- **Tests.**
  - Backend: `dcsa-documents-events` (63, new); `dcsa-messages` (39); `carrier-integrations` (37, the T&T
    push receiver); `dcsa-lifecycle` (33).
  - Vitest: `MasterBlPanel` (4).
  - Cypress: `dcsa-documents-events` (4).

### 8.43 The remaining DCSA phases: Master B/L amendments, equipment and seals, Arrival Notice, Port Call (2026-10-28)

The user asked to "take up next the remaining phases" of the DCSA-everywhere plan. Their decisions: **phase 2 is
skipped** (the shipment's own terms stay CargoDesk values mapped at the wire; the carrier's booking states stay in
`carrier_bookings.carrier_state`); **phase 7 was already done** under the House B/L epic (§8.40: eBL issuance and
surrender; PINT dropped by decision D4); the **Arrival Notice's charges are shown and added on a click**. The
screens follow the approved mockup https://claude.ai/code/artifact/1bf14417-6d13-4009-a277-ada52600d001.

- **Amending the issued Master B/L (eBL 3.0.3 Direct Transport Document amendment, `routes/master-bl.js`).**
  Send update stops once the carrier issues; corrections after that go as an amendment.
  - **What is sent.** `amendedTransportDocument(doc, instructions)` (`dcsa-ebl-v3.js`) takes the issued document
    and replaces what the shipper decides with the instructions as they are now (`ctx.shippingInstructionsFor`):
    shipper, consignee, notify parties, cargo, equipment and seals, originals and copies, references. Everything
    the carrier decides (reference, terms, transports, dates, reefer settings) stays as issued.
  - **Only what differs.** `GET …/master-bl/amendment-preview` lists the differences (`compareDraft`); a
    request with none is refused (409, "Nothing to amend"). A draft is corrected with Send update (409 here).
  - **The exchange.** `PUT …/amendment` (202); the carrier answers `AMENDMENT_RECEIVED`; while it hasn't worked
    on it, `POST …/amendment/cancel` sends `DELETE …/amendment` (`AMENDMENT_CANCELLED`). It then declines it
    (`AMENDMENT_DECLINED`, task `master_bl_amendment_declined`) or accepts it (`AMENDMENT_CONFIRMED`, the
    document `PENDING_SURRENDER_FOR_AMENDMENT`, task `master_bl_amendment_originals` until the originals are
    back) and issues the amended B/L; its changes are kept (`MASTER_AMENDED`, was → now) and logged
    (`MASTER_BL_AMENDED`). The shipment keeps its Master B/L number.
  - **The amendment's status** is only on the notification or `GET …/amendment` (the document itself doesn't
    carry it): a GET of the document leaves it as it was. Refresh and the 15-minute poll also read
    `GET …/amendment` while one is pending. A carrier that doesn't take amendments (404/405/501) is said so.
- **Equipment and seals (phase 3).** Parties were already DCSA-shaped (structured address and
  `customer_identifiers`); equipment wasn't.
  - **ISO 6346 on the container.** `containers.iso_equipment_code` from the type registry's `iso_code` (or the
    standard mapping), or given (`isoEquipmentCode`; size and type follow from it when not given, and its
    length must match). A container whose type didn't change keeps its code (a 40' high-cube reefer stays
    45R1). Existing rows are converted on start-up; size and type stay.
  - **45' units** (L5G1, a seeded 45HC type) are allowed and count 2 TEU, as a 40' does (my default, stated
    on the mockup): `TEU_EXPR`, the linked-shipments summary and the client counts.
  - **Seals** are a list of DCSA Seals with who applied them (CAR, SHI, CUS, VET — DCSA has no
    phytosanitary): `containers.seals`, 15 characters each. `seal_number` stays the first seal; a client that
    sends only `sealNumber` (or changes it beside an old list) replaces the first seal and keeps the rest.
  - **Everything sent reads them** (`containerIso`, `dcsaSeals` in `lib/dcsa/codes.js`): the booking (one line
    per ISO code, its reefer set point on that line), the Shipping Instructions, VGM, the House B/L and Track &
    Trace. History logs the code and the seals.
- **The carrier's Arrival Notice (AN 1.0, `lib/arrival-notices.js` as `ctx.arrivalNotices`, phase 8).**
  - **Arrives** pushed (`POST …/arrival-notices`), announced (`POST …/arrival-notice-notifications`, then
    `GET /arrival-notices` by B/L number, `dcsa-an-v1.js`) or asked for ("Ask the carrier again"). It lands on the
    shipment whose Master or House B/L it names; one naming no shipment is answered with a WARN.
  - **Versions.** Every version is kept (`arrival_notices`); the newest by `issueDateTime` is current, an older
    one is kept and not applied.
  - **What it does.** Its arrival date moves the sea leg's ETA (`applyVesselTime`: an estimate never undoes a
    confirmed arrival). Its free time fills a container's empty days (DEM → destination free days, DET →
    destination detention days; the most specific line: by container number, ISO code or group, or all);
    a container that says otherwise is shown, and a person keeps theirs or uses the carrier's
    (`POST …/arrival-notice/free-time`).
  - **Charges** are shown with CargoDesk's charge code; one that looks already entered (same amount and
    currency, or the same named code) is flagged. "Add as accruals" (`POST …/arrival-notice/accruals`) makes the
    chosen ones BUY lines, source `arrival_notice`, collect or prepaid as the carrier says, each once.
  - **AN01** takes the carrier's ETA, last free day, pickup and return points and release state.
- **Port Call 2.0 (`lib/port-calls.js` as `ctx.portCalls`, push only, phase 8).** A forwarder isn't a party to
  the port call; it takes the vessel's BERTH arrival and departure (ARRI/DEPA; planned, estimated or actual) at
  `POST …/port-call/events` (its own path: Port Call's `/events` isn't Track & Trace's). Each reaches the sea legs
  with that vessel (IMO) and voyage at that port and moves them through `applyVesselTime`; the newest copy of an
  event wins (`port_call_events`). Everything else (pilotage, towage, moves, requested times) is acknowledged.
- **One receiver for carrier pushes.** `routes/carrier-webhooks.js` `signedPush`: the integration (or the demo
  carrier), its signature, the standard's request schema, the answer `{ feedbackElements }` with `API-Version`.
  Track & Trace, Arrival Notice and Port Call all use it.
- **Found and fixed on the way.**
  - The Shipping Instructions sent reefer settings, which SI 3.0 doesn't define ("there are no Reefer info in
    the Shipping Instructions"), so a reefer with a set temperature could never be submitted. They stay on
    the booking; the demo carrier takes them from there.
  - The booking's reefer set points had to follow the equipment lines' new key (the ISO code), or every reefer
    booking would have lost its temperature.
  - Port Call's ids are UUIDs (the demo carrier derives them from the call, so a later estimate replaces the
    earlier one).
- **The built-in carrier** also plays: amendments (`PUT/GET/DELETE …/amendment`; Test Tools: accept, decline,
  originals surrendered for amendment, issue the amended B/L); Arrival Notices (`arrival-notices.js`: publish or
  announce a version, `GET /arrival-notices`); berth calls as Port Call events. Its capabilities add
  `arrival-notice` and `port-call`.
- **Screens.**
  - **Shipping Instructions → Master B/L card:** "Request amendment" previews what differs ("Keep the issued B/L" /
    "Send amendment to …"); the amendment's state (waiting, with Cancel the amendment; accepted, return the
    originals; declined, with the reason); "Amended" with each change; amendment steps.
  - **Cargo:** the equipment type by its ISO code ("was 40HC"), the picker grouped 20/40/45 ft; the seals as a
    list with who applied each (`＋ Add seal`); the cargo table shows the code and every seal.
  - **Arrival Notice (Booking & Routing, import side, `ShipmentArrivalNoticePage.jsx`):** the key facts, the ETA
    change, free time against the containers (Keep / Use), the charges (Add as accruals), Ask the carrier again,
    Generate AN01 from it.
  - **Test Tools → DCSA Carrier:** amendment actions and Publish / Announce Arrival Notice (Shipping Instructions &
    B/L); "Send as a Port Call event" (Vessel times).
- **Tests.**
  - Backend: `dcsa-amend-equip-arrival` (53, new); `dcsa-standards` (55, the seal sources).
  - Vitest: `MasterBlPanel` (7), `ShipmentArrivalNoticePage` (4, new).
  - Cypress: `dcsa-amend-equip-arrival` (3, new).

### 8.44 The House B/L audit's fixes, dangerous goods in the DCSA booking, the shipper's DG emergency contact (2026-10-29)

The House B/L audit (report https://claude.ai/code/artifact/71144ea4-cd7a-4e3b-b20d-07ad17076ecd, epic TKT-J0SDVB,
one ticket per finding) found 3 high, 6 medium and 5 low findings; the user said "fix all findings". Scoping the
carrier booking audit (epic TKT-K7ICYT, not started) confirmed one more: the DCSA booking sent no dangerous goods.
The server side of every finding is built. Of the mockup https://claude.ai/code/artifact/12f412e9-21fb-4f1d-b9f5-a9940db68c44
the user approved screen 5 (the customer's DG contact, App Settings without its Compliance tab), which is built; the
House B/L panel's new controls (originals returned, on-board notation, House vs Master, the shipper's approval,
clauses, Void disabled with its reason) are screens 1–4, approved and built on 2026-11-23 (§8.58).
L5 (several House B/Ls under one Master) is not done: it is the consolidation/LCL work deliberately not scheduled.

- **One title to the cargo (H1, H2, H3, M5, M6, L1; `lib/house-bl.js`).**
  - **The originals log counts both ways.** `ORIGINALS_HANDED_OVER` and the new `ORIGINALS_RETURNED`
    (`POST …/house-bl/originals-returned`: how many, from whom, how, when) are `transport_document_events`;
    `originalsOut(td)` → `{ out, back, outstanding, holder }`. A handover can't put out more than were issued and
    aren't out already (L1).
  - **Void of an issued House B/L** (`voidBlock(doc, user)`, called by the document void in
    `routes/shipment-ops.js`): admin only (M6); refused while originals are outstanding, for a live eBL (PENDING
    or ISSU: it comes back through its platform), after surrender for delivery, and once the cargo was released
    against it (H1). A draft voids freely, as before.
  - **An eBL isn't issued while paper originals are out** (`lib/ebl.js`, H2). **"Mark surrendered" refuses a
    live eBL** (H3): it is surrendered only on its platform, through its SREQ. **A telex release at origin needs
    every original back** (M5).
- **Shipped on board means every container (M1, L2).** `onBoardFacts(shipmentId)` takes each container's first
  Loaded (or Sailed) event; the B/L is shipped on board only once every container has one, dated by the last, in
  the POL's local day (`localDay(unlocode)`, `lib/timezones`). Readiness says which containers aren't loaded. The
  issue date is the issuing office's local day.
- **The issuer must be complete (M2).** Readiness asks for the export office's legal entity's SCAC and street
  address (the DCSA document names its issuer by them); `prepareIssue` refuses a DCSA document with errors instead
  of issuing it. Tests provision a complete entity with `ensureIssuingEntity` (`tests/helpers/house-bl.mjs`).
- **The on-board notation (M4).** `POST …/house-bl/on-board-notation` on an issued received-for-shipment House B/L
  once every container is aboard: the dated notation (UCP 600 art. 20) on the same B/L, no new version
  (`transport_documents.on_board_notation_date/_at/_by`); the DCSA document and the BL01 print carry it; History
  logs `HOUSE_BL_ON_BOARD_NOTATION`. Refused for an eBL (the notation is made on its platform).
- **House against Master (M3).** `houseVsMaster(shipmentId)` compares, per container, seals, gross weight and
  packages of the carrier's Master B/L (`role='MASTER'`) with the House (as issued, or as the draft would issue
  now). GET `…/house-bl` returns it as `houseVsMaster`, GET `…/master-bl` as `houseCheck`. It warns; it doesn't
  block (a difference is a classic ICS2/AMS hold at destination).
- **The shipper's approval of the draft (L3).** `POST …/house-bl/approval/send` emails the draft PDF through the
  export office's SMTP (`ctx.sendViaOffice`), or records it as sent with a note when the office has none or the
  email fails; `POST …/approval/answer` records approved or changes asked (with what). The approval belongs to
  the draft it was sent with: a newer draft reads `STALE`. My default, stated on the mockup: issuing without
  approval asks to confirm rather than blocking.
- **Clauses (L4).** Up to 10 clauses added to the draft (`transport_documents.extra_clauses`, JSON list), printed
  under the fixed FCL clauses and sent in the DCSA document's `carrierClauses`.
- **Dangerous goods in the DCSA booking** (`routes/edi.js` `dcsaBookingExtras`, `dcsa-bkg-v2.js`
  `dgCommodities`). A DG container (`is_dg`, or with a DG package) needs a UN number, proper shipping name, IMO
  class and gross weight; they go as `outerPackaging.dangerousGoods` on the equipment line of its ISO code, merged
  by UN number; Booking 2.0's yes/no flags CargoDesk doesn't record go as `false`. Anything missing refuses the
  send and the update (400), naming the container and what it lacks.
- **The emergency contact is the shipper's own (the user's call, 2026-10-29: "Shipper only", "All four DCSA
  fields").**
  - **Stored on the customer**: `customers.dg_emergency_contact`, `_phone`, `_provider`, `_reference`, in the main
    app and in the customer service (`services/customers/server.js`, bulk import included); `mapCustomer` →
    `dgEmergencyContact` `{ contact, phone, provider, referenceNumber }` or null.
  - **Written only when the body carries `dgEmergencyContact`** (`dgContactOf`, the same in both places): a save
    without it keeps what is stored (customer writes replace the whole row); null or all blank clears it; a name
    and a 24-hour phone are required together, the phone must be a phone number, the lengths are DCSA's.
  - **Used by** the booking (`emergencyContactDetails`, all four fields) and DG01 (`buildDGDeclHtml`). It is the
    shipment's `shipper_id`, even when an NVOCC is the Master's shipper. **No fallback**: without it a DG booking
    is refused and DG01 isn't generated, both saying to add it to the shipper's profile; the old CHEMTREC/CANUTEC
    text is gone.
  - **App Settings' DG Compliance Address is retired** (TKT-DPLQTV, 2026-08): its `dg_compliance_*` keys are no
    longer seeded or read, and the Compliance tab (which held only that panel) is gone. Rows already saved stay in
    `app_settings`, unread and not copied to any customer.
  - **The screen** (`MdmCustomersPage.jsx` ProfileTab, mockup screen 5): Customers → Profile → Dangerous goods. "Ships
    dangerous goods" reveals the contact, 24-hour phone, provider and reference; the same name-and-phone and phone
    rules as the server, shown under the fields and holding Save; unticking sends `dgEmergencyContact: null`. The
    checkbox isn't stored: it reads whether a contact is.
- **The 0.91.12 release audit (epic TKT-KT4QIC, report https://claude.ai/code/artifact/a08cf4f7-710e-4b5d-93e7-95d92dba25b0).**
  The pre-release audit of everything else in 0.91.12 found 1 high, 4 medium and 2 low; the user had R1–R5 fixed
  before the release.
  - **R1, a shipment with an issued House B/L can't be deleted** (`DELETE /api/shipments/:id`, 409, "cancel the shipment
    instead"): any House B/L that isn't a draft or voided, or a live eBL. The delete used to cascade it away, around
    every rule above. A draft or voided one goes with the shipment.
  - **R2, the demo carrier's API needs its token.** `/dcsa-sim/*` sits outside the `/api` login guard; it now requires
    `Authorization: Bearer <token>`, a random token made per process (`dcsaSimulator.accessToken()`), which the demo
    carrier's integration config sends. An admin reads it from `GET /api/dcsa-simulator/status` (`accessToken`), as
    tests that call the demo carrier directly do.
  - **R3, an Arrival Notice reaches only the pushing carrier's shipments** (`lib/arrival-notices.js` `shipmentsFor`):
    the shipment's carrier, or for the demo carrier a shipment booked with it. Anything else is answered with a WARN.
  - **R4, Arrival Notices and Port Call leave Completed and Cancelled shipments alone** (both receivers; the Arrival
    Notice answers why). Track & Trace already did.
  - **R5, the home-made VGM Simulator is gone** (`POST …/containers/:id/vgm/simulate-response`, `GET
    /api/vgm-submissions`, its Test Tools tab): it marked any VGM Accepted or Rejected, a real carrier's too. VGM 1.0
    has no acceptance answer; `vgm_status` is Pending or Submitted (older rows may still say Accepted/Rejected).
  - **R6 (TKT-58E1KT), fixed 2026-12-06:** Test Tools' demo-carrier lists show only the rows of shipments the user can
    see. `lib/test-tools-scope.js` (`createTestToolsScope({ query, mapShipment, applyShipmentAccessFilter })` →
    `visibleIds`, `byShipment`, `byReference`, `eventBooking`, `eventContainer`) filters each list through the shipment
    access filter: by shipment id (the demo bookings, eBL documents, CMA bookings) or by the carrier's reference, looked
    up to its shipment (transport documents and shipping instructions, booking and container events, arrival notices,
    VGM declarations). An admin or operator sees every shipment, so every row; an office-scoped OCC/BK user sees their
    offices' rows only. Used by routes/dcsa-simulator.js, ebl.js and cma-simulator.js; tests/test-tools-scope.test.js.
  - **R7 (TKT-1ZMR6N), fixed 2026-12-06:** the two unused exports `SI_NOTIFICATION_TYPE` and `TD_NOTIFICATION_TYPE` are
    gone from `dcsa-ebl-v3.js` (nothing read them).
- **Tests.**
  - Release audit: `house-bl-audit-fixes` (+2, R1), `dcsa-simulator` (+2, R2), `dcsa-amend-equip-arrival` (+3, R3, R4),
    `dcsa-messages` (+1, R5), `booking-escalation-book` (the demo carrier's token).
  - Backend: `house-bl-audit-fixes` (36, new); `carrier-booking` (168: the DG declaration, the shipper's
    contact, refusals); `container-packages` (46: the customer's DG contact round trip replaces the settings one);
    `customer-service-toggle` (54: the same through the customer service).
  - Vitest: `houseBlPrint` (13: clauses, the notation), `dgDeclaration` (3, new).
  - Cypress: `house-bl` (6) now provisions a complete legal entity for the default export office itself, as
    `ensureIssuingEntity` does; CI's empty database has no SCAC on it. `customer-dg-contact` (2, new): the
    profile section end to end, and no Compliance tab in App Settings.

### 8.45 The » Advance bar on shipment pages (TKT-ACI6J1, 2026-11-02)

The user's idea: a bar down the right edge of every shipment page whose » button saves what's unsaved and opens
the next item of the sidebar tree. Mockup https://claude.ai/code/artifact/d3c085ee-b430-4948-b9c7-2ed4a14c4b21 (style B,
the rail with the next page's name written down it). Frontend only: no route, table or setting.

- **The user's rules.** The plain next item in the order: after ordering a service on Overview, » goes to
  Milestones & Events, not to the service. Strict tree order as the admin saved it (`shipment_sidebar_order`).
  Nothing is skipped: read-only (locked) pages are stops too. No bar on the last item, no Back button.
- **One tree, two readers (`src/shipmentNavSequence.js`).** The admin-reorderable top-level order
  (`DEFAULT_SIDEBAR_ORDER`, `reconcileSidebarOrder`, `sidebarOrderFromSettings`), which service rows a shipment
  shows (`orderedServiceTypes`, `serviceGroupTypes`: non-cancelled, never "Other", Import Delivery under Booking &
  Routing) and the Booking & Routing and Accounting children (`bookingRoutingRows`, `ACCOUNTING_ROWS`) moved here
  out of `ShipmentDetailSidebar.jsx`, which now renders its rows from them and only adds icons, badges and locks.
  `shipmentNavSequence({ order, services, isTradeManager })` flattens the tree into stops: a group contributes its
  children, not itself (its row only opens its first child); a block the sidebar doesn't show contributes nothing
  (a services group with nothing ordered, Accounting for a trade manager). Each stop lists every page key that
  counts as being on it, so a Review step (Carrier Booking, Customs Filing) belongs to its item.
  `nextNavStop(sequence, currentPage)` is null on the last stop and on any page that isn't a stop.
- **The bar (`src/components/shared/ShipmentAdvanceBar.jsx`).** Mounted by `App.jsx` on every shipment page
  (`onShipmentPage`, the same condition as the shipment sidebar). It self-fetches `api.services.list` like the
  sidebar (on each page switch and on the `servicesBus` signal, tagged with the shipment so another shipment's list
  is never walked) and shows nothing until the first answer. Fixed to the right edge between the header (46px) and
  the footer (36px), 46px wide, z-index 150 (the Command Center precedent): dialogs (1000) and drawers (1100) cover
  it. Its CSS is injected once; the colours come in as custom properties from `HZ`, so a theme switch restyles it.
- **Saving is the editor registry** (since validation phase 3, §8.64). » calls `navigate(nextPageKey, shipmentId)`,
  which runs `runNavigationGuard()` (`src/navigationGuard.js`): the same check every other way out runs.
  `navigate()` resolves `false` when it stayed put (an editor that can't be saved, or the edit form's discard
  prompt answered no) and `true` otherwise; on `false` the bar flashes red (`data-state="error"`) next to the
  reason.
- **Alt+→** does the same while the bar shows, and is never the browser's history Forward on those pages. It acts
  only when the topmost element at the bar's centre is the bar (`document.elementFromPoint`), so an open dialog or
  drawer blocks it; key repeat is ignored.
- **Locked pages stay passable.** The Carrier Booking and Customs Filing prerequisite locks (`CarrierBookingGateModal`,
  `CustomsFilingGateModal`, `hideClose`, only "go fix it" buttons) would otherwise trap » on a locked stop. They pass
  `keepAdvanceBar` to `Modal`, which sets `data-advance-bar-over-modal` on the root while open; the bar's CSS lifts it
  to z-index 1001 above that backdrop. Every other dialog still covers the bar, so » never leaves one half-done.
- **Room for the bar.** While it shows, the bar sets `--cd-advance-bar-w: 46px` on the root: `main#app-scroll-main`
  takes it as a right margin (the scroll area ends where the bar starts, so its scrollbar stays usable) and the
  toast stack (`ToastContainer`) as extra right offset. Gone on the last item, so the page gets its width back.
- **Sidebar test hooks.** Each sidebar row carries `data-testid="shipment-nav-<id>"` and `data-nav-label`; the row of
  the page you're on has `aria-current="page"` (a group's row is highlighted too but isn't a page, so it doesn't).
- **Tests.** Vitest `shipmentNavSequence` (9) and `ShipmentAdvanceBar` (7, against the real `api.js` shape),
  `Modal` (+2, `keepAdvanceBar`); Cypress `shipment-advance-bar` (3): walking » from the first row visits every
  sidebar row in order through both locks and ends with no bar, a half-filled container form stops it with the
  guard's error, Alt+→ advances except under a dialog. Real-browser pass on SHP-AQ1FIM (16 rows), dark and light.

### 8.46 EMO and IMO fill themselves from the ports (2026-11-06)

The user asked for the New Shipment form's Export and Import Managing Office "to be autoresolution fields", then
corrected the first mockup: "the point is to have search with autoresolution active, lookups instead of dropdowns".
Mockup https://claude.ai/code/artifact/f7b10beb-ff95-41a7-8316-1b91c809c932 (v2); the five decisions were taken with
the defaults shown there.

- **One rule (`lib/office-resolution.js`, pure).** For each side, an active office of the department (SE for the
  EMO, SI for the IMO) whose `unlocode` is the port (POL, POD); otherwise one whose `country_code` is the port's
  country. One candidate is the answer. Among several, a preferred office breaks the tie; otherwise nobody is
  guessed. The result is `{ status: wait|none|auto|several, officeId, fitIds, how: port|country, reason }`; the
  reason is the sentence the form shows ("At the port of loading, NLRTM", "2 export offices in Netherlands (NL) fit:
  choose one"). Decision 1: ports first, your own office only breaks a tie (the old default put it first).
- **Its inputs (`ctx.resolveShipmentOffices(req, { pol, pod, prefer })`, `routes/offices.js`).** Active offices,
  country names, and by default the caller's own office from `resolveActiveOffice(req)` (the checked `X-Office-Id`).
  `GET /api/offices/resolve?pol=&pod=` returns both sides.
- **The form (`ShipmentFormPage.jsx`).** EMO, IMO and Controlling Office are `OfficeCombobox` lookups (the Reassign
  Office dialog's), which gained `fitIds` (the route's offices first under "Fits this route", tagged FITS),
  `chipTag`, `invalid` and `testId`. On every POL/POD change the form calls the endpoint; on a new shipment it puts
  the answer in each side not picked by hand (AUTO tag, the reason underneath). Decision 2: a pick of your own sticks
  (YOUR PICK, "Use automatic" goes back); picking the rule's own office isn't a pick; an office the form opened with
  counts as picked. Decision 4: on an existing shipment nothing switches on its own; the field says what the rule
  would pick now, with "Use it". Decision 5: the Controlling Office is a lookup with no auto-fill. A side left empty
  shows its error on the field after Create. The old defaults (EMO = your office if SE; the IMO "✦ Use" chip) are gone.
- **Every create path (decision 3).** `POST /api/shipments` fills a side sent empty from the same rule and never
  replaces a sent office; with nothing fitting it refuses with 400 naming the side and the reason. Quote conversion
  (`routes/quotes.js`) keeps the quote's office on its own side and fills the rest (the quote's office, then the
  user's, break a tie); a side that stays empty is reported as `officeWarning`, which the Quotes page shows as a
  warning toast pointing to Reassign Office.
- **Tests.** `tests/office-resolution.test.js` (34: the rule, the endpoint, create, quote conversion);
  `tests/shipment-integrity.test.js` TKT-FH5Q94 updated to the rule; Cypress `shipment-form` picks offices through
  the lookups after waiting for the form's resolve call for the route. Edge pass on the CI test copy: auto-fill on
  Rotterdam to New York, the FITS list, your pick and "Use automatic", two Dutch export offices with the error on
  Create, dark and light.

**The creator keeps seeing what they create** (pre-release audit A2, TKT-72U6CG, 2026-11-07). A shipment shows only to
its EMO / IMO / controlling / backup offices, and the managing offices now come from the ports, so an office-scoped user
whose ports resolved to other offices lost the shipment as soon as it was saved (404). POST /api/shipments and quote
conversion now store the creator's active office (`ctx.resolveActiveOffice`, which only trusts an assigned office) as
the controlling office when it is neither managing office and the request names none.

### 8.47 Trade Horizon next: Contracts & Schedules, the shipment header, the » pill (2026-11-06)

The user asked for an improved Trade Horizon after a study of a trading-platform site; the mockup
https://claude.ai/code/artifact/402fb5b5-d3f9-45e8-ae20-e554f2f9ce1e (v3) ranked seven ideas. "Let's build the Contracts &
Schedule page first and see how it comes out", then "do the items that were not done yet ... see everything in one go",
with two additions while it was built: the header's facts and their order, and the space position instead of the
charges on a steered shipment. Built uncommitted for the user's verdict.

- **The route table stays the routing editor.** The user's requirement: a change of routing must be possible after
  the shipment was entered, so the table is not replaced. The Route legs card (`RouteCard`, `schedules/SchedulesParts.jsx`)
  shows the legs as a rail to read (`RouteRail`: MAIN/FEEDER from `mainLegIndex`, planned/sailed/arrived, "legs meet"
  between legs) and ✎ Edit route switches to `LegsTable` in its draft mode. With no legs, or with unsaved changes, it
  opens on the table; the unsaved-changes bar is its footer, with Save route (testid `shipment-schedules-save-btn`).
- **The table's pill look (`LegsTable variant="pill"`, Contracts & Schedules only).** Every field an outlined pill on
  `HZ.tint` with the `cd-field` focus ring, hairline rows without column rules, wider date and lookup columns (own
  saved-widths key `legs-pill-v1`), a dashed "+ Add leg". `PortCombobox`/`CarrierCombobox` take an optional
  `fieldStyle` for the shape. Under the table, the Save checks run live (`LegChecks`): From and To on every sea leg;
  legs meet end to end and dates in order (`legChainProblems`); a carrier wherever a leg has a vessel or voyage. Same
  rules as `validateDraft`, so a green row means Save won't refuse the route for them; the detailed problems list
  stays under it. The New/Edit Shipment form keeps the classic table (decided 2026-11-05).
- **The rest of the page.** A pill nav (jump links to Route, Contract, Line agents, Sailing; History; Add/Change Sailing
  as the one glowing action, unless the route is being edited). A hero: a canvas dotted globe (`RouteGlobe.jsx`,
  coarse land polygons, great-circle lanes from the ports' coordinates via `usePorts`, the vessel on the leg under
  way) beside transit, sea legs and transshipment ports, sailed or not, and the main vessel. With no legs it lists the
  next steps, with the shipment's POL and POD as a dashed lane. The contract card (validity bar with today and the
  ETD, Rate ID, rates, steering verdict), line agent tiles and a sailing card that says when a leg carries a vessel but
  no sailing is saved.
- **No charges; the space and the steering (mockup v8–v9).** The contract card shows no charges, no rates table and
  no currency (the user: "showing the costs is not relevant for this tab, these values are already available in the
  cost entry tab"); Rate ID and the named account stay. Its summary shows the linked contract's number when the
  shipment's own reference is blank. Space figures, one component everywhere (`SpaceFigures`/`spaceBuckets`):
  total (this week's for weekly space), used (confirmed by the carrier, the only bucket that deducts), pending
  (awaiting the carrier: booking sent, no answer; plus not booked yet), rejected when there is any, remaining (total less
  used), a bar, the old "x / y TEU confirmed (z remaining) · +n pending" line, and what stays free once every pending
  booking is confirmed (Where to book's free: total − used − pending); the shipment's own bucket under it. With a Lane
  Steering line over the shipment's lane and customer (`GET /api/where-to-book?shipmentId`, lib/where-to-book.js
  `forShipment`), the card shows the `SteeringBlock` instead of the separate space panel: the line (lane, customer,
  validity, auto-switch), each option in order with its tag (booked here / the pick / available / full / order only /
  skipped) and its space configurations with the same figures, the verdict chip (`steeringChipOf`), and, when the
  booking didn't follow the steering, the chip's sentence with "Book on #N instead" (opens Change Contract). Where to
  book's option `space` entries now carry `awaitingCarrierTEU`, `notBookedTEU`, `rejectedTEU`, `remainingTEU` and
  `contractNumber`. With no line, the shipment's own space configuration alone (`SpacePanel`: carrier · route, the
  configuration's contract number, its validity or week). `loadTeuBuckets` (§8.6) splits `pendingTEU` into
  `awaitingCarrierTEU` and `notBookedTEU`, added to every allocation response; `pendingTEU` is unchanged.
- **The route card (mockup v5/v7).** Add/Change Sailing and History sit under the route legs (out of the pill nav).
  A shipment with no legs stored (nothing entered for the route on the New Shipment form) opens with one blank SEA leg
  in the table; it is where the draft starts, not a change (snapshot and draft both hold it), and a leg with nothing in
  it doesn't count as a route: the page opens on the table and the "no legs yet" hero until a leg says something.
- **Route problems in one dialog; a contract that no longer fits comes off on Save (the user, 2026-11-06).** A change
  the route table refuses (a second Carrier's Haulage leg on one side, a leg arriving before it departs, a server
  ROUTE_RULES refusal when the table saves live) used to be a toast; with `LegsTable onRefuse` it opens the page's
  problems dialog (`ProblemsDialog`, "That change wasn't made": what's wrong, then the order), and the row goes back.
  Pages without the prop (the New Shipment form) keep the toast. Save used to refuse a draft whose contract no longer
  covered it ("… does not cover X → Y"), and Change Contract is off while the draft has changes, so a picked sailing the
  contract didn't fit could only be discarded. Now `validateDraft` returns `{ errors, dropContract }`: the contract
  check (GET /api/contracts/match with the sea legs' ports, the legs' carrier, the haulage and the cargo-ready date)
  turns a miss into a warning in the same dialog ("Save the route?" / "Save and remove the contract" / Back), and
  `commitDraft({ dropContract })` saves the route, then clears the contract fields a pick sets (contract, routing line,
  space configuration and its reasons; the type stays Central, so the card asks for a contract), then saves the sailing,
  so no carrier booking opens on it (`ensureBookingCreated` needs a contract). Leaving the page never takes a contract
  off unasked: the navigation guard opens the dialog instead. The check now uses `stillOnContract`
  (src/hooks/useContractMismatch.js), the header's rule: a shipment with no routing line recorded is judged on the
  contract alone. Save's own copy compared the routing line strictly and so read such shipments as off their contract.
  **Not while the carrier has the booking** (pre-release audit A1, TKT-ZX70NT, 2026-11-07): when the shipment's carrier
  booking is sent (Pending) or Confirmed, a contract that no longer fits doesn't come off; Save is refused in the
  "Can't save yet" dialog, saying the carrier has the booking on it and to amend it first (Booking & Review), and
  PUT /api/shipments/:id refuses clearing a Central shipment's contract in that state (409 BOOKING_WITH_CARRIER).
  Changing to another contract or contract type is unchanged.
- **A two-leg sailing onto an existing sea leg sets its port of loading.** The transshipment branch of applying a
  sailing (this page, the New Shipment form, src/utils/applySailingToLegs.js) set leg 1's discharge port but kept the
  leg's own loading port, so on a blank leg Save refused "Port of Loading (POL) is required (leg 1)". It now takes the
  sailing's, as the direct branch did (src/utils/applySailingToLegs.test.js).
- **The header (`ShipmentHeaderBar horizonNext`), on Contracts & Schedules only for now** (since 2026-11-18 on the pages listed in
  `src/utils/horizonNextPages.js`: Contracts & Schedules and both Carrier Booking pages, §8.54). The user's decision the same
  day: "until we get everything in the correct shape, we keep it in the contracts and schedules, then we can convert
  the object into a global one". Every other page keeps the classic header (`ChipRowClassic`, the route block, the DG
  badge with its meaning underneath). Row 1: ID, screening, then the route strip: POL in
  display type with its name and ETD or ATD on a line of its own, a track that fills from ETD to ETA with the day
  count, POD with ETA or ATA, days to ETA, and the container count with the DG flag beside it (class, title with the
  IMDG name) and the type and TEU under it. ETD/ETA read ATD/ATA when the first/last sea leg's date source is an actual
  (`ACTUAL_SOURCES` in `src/utils/legChain.js`: AIS or a DCSA event). Since mockup v5–v7: under the track the
  transshipment ports and the transit ("via BEANR · 19 days transit", or "Direct"), the DG class beside the route with
  its IMDG meaning underneath, and the containers as "2×40HC" ("6 containers" when the types differ) with the TEU under
  them. The folded row: Principal, Shipper, Consignee, Incoterm, Carrier (the code: the user's call), Vessel (the main
  sea leg's), Voyage, Service (the saved sailing's), each plain label and value, "—" when empty, then open tickets; no
  carrier pill, no feeders, no contract. The expanded row: the same, then Routing, Trade Lane, Cargo Value. A glow line
  marks the card's top edge.
- **The » pill (`ShipmentAdvanceBar`, `data-variant="next"` on Contracts & Schedules only; since 2026-11-18 the pages in
  `horizonNextPages.js`, §8.54).** A glass rail with an
  outlined pill and the next page's name in the accent; the pill glows only on hover or focus. Behaviour unchanged
  (§8.45).
- **The route's order (the user's golden rule, same day).** A Pick-up leg never comes after a SEA leg, a Delivery
  never before one. Found on SHP-IOJNTD: `commitDraft` never wrote positions and the server gives a new leg
  MAX(leg_order)+1, so a pick-up added in front of a saved SEA leg was stored after it; staging a sailing then put
  the new sea legs next to the first SEA leg, after which the pick-up came last. Since: `journeyOrder`
  (`src/utils/legChain.js`; Pick-up first, Delivery last, a stable sort) orders the draft on load and after a
  sailing is staged, and is `LegsTable`'s `orderLegs`; Save writes each leg's position as its `leg_order`
  (sequentially). `legChainProblems` adds kind `order` (a Pick-up after a SEA leg, a Delivery before one) and, when
  the previous leg has no arrival date, compares with its departure, so a pick-up dated after the sailing's ETD is
  refused. Within each side (the user, same day): a pick-up's Merchant's Haulage leg before its Carrier's Haulage leg
  (MH NLAMS door → NLRTM CY, then CH NLRTM CY → NLRTM terminal), a delivery's Carrier's Haulage before its Merchant's
  Haulage (CH USNYC terminal → USJEC CY, then MH USJEC CY → USCHI door); `journeyOrder` sorts by it and
  `legChainProblems` flags it. Customer Arranged ranks with Merchant's Haulage (confirmed). Either side may be missing or
  have one kind only (a single CH pick-up, an MH delivery); at most one Carrier's Haulage leg per side, any number of
  Merchant's Haulage legs.
- **The server enforces them (the user's answers to v5).** `lib/route-rules.js` (`routeProblems`, `refusal`) mirrors
  legChain.js's "order" and "dates" kinds (`src/utils/legChain.parity.test.js` runs both on the same routes). Every
  leg write through the API is checked against the route it would leave behind: `POST /api/shipments/:id/legs` (an
  optional `legOrder` puts the leg at that position, otherwise last), `PUT …/legs/:legId` (a `legOrder` other than the
  stored one moves it) and the new `PUT /api/shipments/:id/legs` (body `{ legs }`, the whole route in order: an id of
  this shipment's updates, no id or a `draft_` one adds, a stored leg left out is removed; one transaction). A route
  that breaks the rules is refused, nothing written: 400 `{ error, code: "ROUTE_RULES", problems, help }`, the error
  naming each problem and, for an order problem, the order it should have. Refused rather than placed (the user: "refuse
  the leg and show an error message on screen instructing the user what the correct order should be"). Routes stored
  out of order before are left as they are; the next save of one has to put it right. The server's own writers (AIS,
  DCSA events, booking escalations) don't pass through these routes. Every multi-leg flow moved onto the whole-route
  call so no half-written route is checked: Contracts & Schedules' Save (a refusal opens the same problems dialog and
  keeps the draft), the edit form's live route table (create at its position, then save the whole route on an edit),
  `applySailingToLegs` and New Shipment's create. On screen the table puts legs in order itself and refuses only what
  ordering can't fix, a second Carrier's Haulage leg on a side (toast with the order it should have, the row reverts);
  a new pick-up or delivery on a side that has its CH leg starts as Merchant's Haulage.
- **Dark-mode option lists.** The pill look's selects have a see-through tint, so the browser painted their open
  list on its own white ground with the theme's white text; each `<option>` now carries `HZ.surfaceSolid` and the text
  colour.
- **Tests.** Vitest `SchedulesParts.test.jsx` (the space figures and buckets, no charges, the steering block with each
  option's space, booked off the steering, the contract-number fallback, the live checks, the option colours), `legChain.test.js` (+7: the order rule, journeyOrder, the departure fallback), `ShipmentHeaderBar.test.jsx` (+6: the folded order, a dash for an empty party, the containers block and DG
  flag, ETD/ETA and ATD/ATA); backend `allocations-crud` (+1: the split adds up). Cypress: the leg-cascade spec clicks
  Edit route and selects a row on its left edge (a pill-look row can be wider than the visible table); Save by its
  testid. Full Cypress suite in Edge on the CI test copy, real-browser pass in both themes.

### 8.48 House B/L terms and conditions, per legal entity and language (2026-11-10)

Asked as a top-priority item: users issue the House B/L with the forwarder's terms and conditions as a secondary page,
from a default document, in several languages. Mockup https://claude.ai/code/artifact/2b9f3473-f14e-4065-bf33-6a6f0e81f35c,
approved with the user's choices: per issuing legal entity; a PDF and the text; only the terms page changes language;
the starter text can't be issued; the organisation default is English; each office picks its default; a language with
text but no PDF prints the text; the terms have their own page.

- **The record (`lib/bl-terms.js` = `ctx.blTerms`, table `bl_terms`).** One row per version per (legal entity,
  language); `branch_id` NULL is the organisation default. `text` (required, at most 50,000 characters: DCSA's
  termsAndConditions limit), `title`, an optional PDF (`pdf_stored_name` in uploads/documents, `pdf_filename`,
  `pdf_pages`; read with pdf-lib, so a password-protected or unreadable file is refused; 10 MB), `is_starter`,
  `retired_at`. Every save is a new version; a new text keeps the PDF unless it is replaced or removed. A language that
  stops being offered keeps its versions. The organisation's English starter text is seeded once (`ensureStarter`)
  and can't be removed.
- **Which terms a House B/L prints.** An office picks the terms its House B/Ls start with (`offices.bl_terms_default`:
  `BRANCH:<lang>` its own entity's, `ORG:<lang>` the organisation's; checked on save; Organisation → Offices, next to
  the B/L number prefix). Unset: English, the entity's, else the organisation's. Stopping a language (DELETE) clears it
  from the offices that started with it (they start with English; the B/L Terms page names them before the second
  click; the admin log records it), and the office save checks only a CHANGED default, dropping a stored one the office
  can no longer carry instead of refusing the save (the pre-release audit, C3). The panel offers
  the entity's and the organisation's current terms and sends the pick as `houseBl.termsKey`; `draftStatement`
  resolves it and `onDraftGenerated` stores `transport_documents.terms_id`, which issue keeps. An amendment keeps
  the terms the B/L it replaces was issued with.
- **Readiness.** CargoDesk's starter text is never issued: a draft on it can be made, its readiness says so, and the
  confirm is refused (409). With no draft yet, the office's default is judged.
- **An uploaded BL01 (the pre-release audit, C2, 2026-11-12; the user: "document this in the manual").** It has no
  draft record, and CargoDesk can't read the terms printed in the file, so it is issued with the terms picked in the
  House B/L panel (PATCH …/documents/:docId `termsKey`, sent by the Documents list from the panel's pick; none = the
  office's default; an amendment keeps the original's). `prepareIssue` judges them like any draft's (never the starter
  text) and stores `terms_id`, so the eBL carries their text. The file itself is kept as uploaded: it must print the
  same terms, which the panel says next to the pick while an uploaded BL01 waits.
- **The print (`printWithTerms`, POST …/documents/generate for BL01, before signing).** The face first: the client
  prints `__BL_TERMS_PAGES__` in its sentence ("…subject to the terms and conditions on pages 2–3 of this Bill of Lading
  (Dutch, Rotterdam Branch, version 2), which form part of it."); the server fills it in and renders again if that
  changes the face's page count. Then the terms from a new page: the PDF, or for a language without one the text set as
  two columns (`termsHtml`). Every page is stamped "Page n of N · B/L <number>", a starter-text draft is stamped as
  such, and the whole is signed. A Document Template Editor layout gets the terms pages too; its "Terms reference" field
  (data path `termsReference`, `blTermsReference` in src/utils/documentBuilders.js, the built-in face's own clause) prints
  the sentence with the same token (the pre-release audit, C7).
- **The eBL.** `buildDcsaDocument` sends the terms' text as `termsAndConditions`; a B/L issued before 2026-11-10
  keeps the one-sentence statement.
- **API.** GET and POST /api/bl-terms, DELETE /api/bl-terms/:owner/:language (admin); GET /api/bl-terms/options?officeId=
  and GET /api/bl-terms/:id/pdf (any user: the terms print on every B/L); GET …/house-bl `terms` { options, defaultKey,
  officeDefault, officeCode, entityName, draft, issued, locked }; PUT /api/offices/:id `blTermsDefault`.
- **Screens.** Organisation → B/L Terms (`src/pages/org/BlTermsPage.jsx`, admins); the office form's "Default terms
  and conditions"; the House B/L panel's terms row (`houseBlTermsOf` in src/utils/houseBlDocument.js).
- **Tests.** `tests/bl-terms.test.js`; `tests/helpers/house-bl.mjs` `ensureEntityTerms` (every House B/L suite issues
  on its entity's own English terms, since the starter text can't be issued); Vitest `BlTermsPage.test.jsx`,
  `HouseBlPanel.test.jsx`, `houseBlPrint.test.js`; Cypress `house-bl.cy.js` provisions the terms.

### 8.49 The carrier's Master B/L as sent to the forwarder: print, PDF, originals, eBL (2026-11-10)

Asked as the second half of the same top-priority item: the Master Bill of Lading issued by the carrier and sent to
the forwarder. Mockup https://claude.ai/code/artifact/ceca35b0-aca5-414e-91f8-672884686979, approved with all four
recommendations: a panel on the Documents page (the draft review and approval stay on Shipping Instructions, §8.42);
CargoDesk's own MB01 retired; the carrier's PDF read with pdf.js; the House B/L's release warns, never blocks. The
user had chosen all four forms and, for the eBL, tracking rather than a platform connection (carriers issue only onto
the P&I-approved platforms they work with; DCSA doesn't standardise the holder's actions).

- **The record (`lib/carrier-mbl.js` = `ctx.carrierMbl`).** `master_bl_custody` (one per shipment: `form` PAPER |
  EBL | SWB or '' = derived, `originals_total`, `ebl_platform/_reference/_issued_to`, `pdf_document_id` + `pdf_check`,
  `print_document_id`, `stage`, `released_at`, `release_ref`) and `master_bl_custody_events` (each step, its detail,
  undone ones kept with `undone_at/_by` and `undo_reason`). The form: as set, else the carrier's issued transport
  document (`is_electronic` → EBL, type SWB → SWB), else the shipment's Master B/L release type (Seaway Bill → SWB),
  else paper; fixed once a step is recorded. The number: `shipments.master_bl_number`, else the issued document's.
- **The chain.** Paper: RECEIVED (count of the set, from, courier) → SENT (to, courier) → SURRENDERED (destination) →
  RELEASED (ref), or RECEIVED → SURRENDERED (origin, a telex release) → RELEASED. eBL: ISSUED (platform from a fixed
  list: WAVE BL, CargoX, essDOCS, Bolero, edoxOnline, IQAX eBL, Other; its reference) → TRANSFERRED → SURRENDERED →
  RELEASED, every step marked by hand. Sea waybill: RELEASED only. Each step in order (409 with what comes next), dated
  (at most a day ahead of UTC, since the request doesn't carry the user's time zone and the panel defaults to the user's
  own date; not before the step before), on the shipment's History (`MASTER_BL_<STEP>`); the last one can be undone
  with a reason. Steps at origin (RECEIVED, SENT, ISSUED, TRANSFERRED, a surrender at origin: `isOriginStep`, each
  `next` and event carries `atOrigin`) are the export side's to record AND to undo, and so are the PDF, its by-eye check
  and the print; the surrender at destination and the release either side's (the pre-release audit, C1).
- **Open on a Completed or Cancelled shipment (the user, 2026-11-12: "for historical purposes we need to allow access,
  especially in the US where all the documents need to be accessed").** server.js `isOpenOnLockedShipment` lets
  …/master-bl/custody/steps, …/custody/undo, …/master-bl/pdf, …/pdf/check and …/master-bl/print through; the form
  (PUT …/custody) and the carrier's draft review (routes/master-bl.js) stay locked. The panel hides what the user's side
  can't do (`canActOnShipmentSide`, src/utils/officeSide.js: the side rule without the lock) and the form on a closed
  shipment (C4).
- **The carrier's PDF.** POST …/master-bl/pdf stores it as MB01 (status confirmed) and reads its text with pdf.js
  (`pdfjs-dist` 4.10.38, legacy build, loaded on first use): the Master B/L number, every container (spaces and dashes
  ignored) and the vessel, found or not, and any container number (ISO 6346) it names that isn't on the shipment. A
  PDF with no text (a scan) is checked by eye: `byEye` ticks per item, complete = checked. A new PDF (or printed copy)
  voids the one it replaces ("Replaced by <file>" in the document's history; a carrier booking linked to it follows to the
  new one), and both writes start the document's history like any upload (C6). Deleting or voiding the panel's MB01 on
  the Documents list clears the panel's link and check (`onDocumentGone`, called by routes/shipment-ops.js; C5).
- **The print.** POST …/master-bl/print builds the copy on the server from the issued transport document's DCSA
  payload (`printHtml`): the carrier's parties, transport, cargo and equipment with seals, clauses, the on-board
  statement, originals, place and date of issue, and the carrier's `termsAndConditions` from a new page, every page
  marked COPY · NOT NEGOTIABLE; rendered, signed, stored as MB01. Refused (409) until the carrier has issued it.
- **CargoDesk's own MB01 is retired.** POST …/documents/generate refuses MB01 (409); `buildMasterBillOfLadingHtml`
  is gone; Generate Document doesn't offer it; the Documents list's MB01 row points to the panel. An MB01 is the
  carrier's: the printed copy or an uploaded file (the plain upload route still takes one).
- **The House B/L's release.** `releaseChecks` returns `warnings` beside `blocks`: while the shipment has a carrier's
  Master B/L (an issued document, a number, a PDF or a step) that isn't released, `master_bl` "The carrier hasn't
  released the cargo to you yet…". It never blocks; the release records it on the House B/L's history.
- **API.** GET/PUT /api/shipments/:id/master-bl/custody, POST …/custody/steps, POST …/custody/undo, POST …/master-bl/pdf,
  POST …/master-bl/pdf/check, POST …/master-bl/print (routes/carrier-mbl.js); GET …/house-bl `release.warnings`.
- **Screens.** `src/components/shared/CarrierMasterBlPanel.jsx` under the House B/L panel on Documents; the release
  dialog's NOTE line.
- **Tests.** `tests/carrier-mbl.test.js` (with the audit's fixes: an import-office user, a Completed shipment, a
  replaced, deleted and voided PDF, a date a day ahead of UTC); carrier-booking and receivables-gross upload their MB01
  instead of generating it; Vitest `CarrierMasterBlPanel.test.jsx`.

### 8.50 A shipment as one JSON file for QA, imported into a test system (2026-11-13)

The user's idea: export any production shipment to a JSON file that a test system imports, so QA can reproduce an issue
found in production. Mockup https://claude.ai/code/artifact/0fb62029-c8b5-4932-ba6f-5ab1c7113c15, approved ("love it").
The user's answers: real values exactly as stored (no anonymising; I had recommended pseudonyms), admins only, a new id
with an IMPORTED label, the files inside the file, and the steps carried in the file so it can be handed to Claude. The
recommendations A–G as approved: import in Test Tools; a production-mode server imports only while App Settings →
Shipment imports is on; a missing export/import office is chosen by the importer (never created: offices decide other
shipments' offices); customers matched by VAT/LEI/EORI, else exact name, else created; an imported shipment sends nothing.

- **The file (`lib/shipment-transfer.js` = `ctx.shipmentTransfer`).** Format `cargodesk-shipment-export/1`: `cargodeskVersion`,
  `source` (system, host, shipment id, exported at/by), `report` { whatWentWrong, stepsToReproduce }, `summary` (plain
  language: the shipment, parties, offices, booking, contract, the problem and the steps, and where each part sits in the
  file), `shipment` (the row as stored), `sections` (raw rows of every table that hangs off the shipment, `PARTS`: 42
  tables found by `shipment_id` or through a parent's ids, e.g. container packages, schedule legs, carrier invoice lines,
  spot offer lines, eBL surrender requests, invoice status overrides), `entityEvents` (the audit rows of those records),
  `context` (read-only: Kanban tickets, test items, statement lines), `references` (customers in full with identifiers
  and contacts, offices with roles, carriers, ports, vessels, commodity, container types, contract, space configuration,
  lane steering, quote, terms versions, people in the history) and `files` (each document's bytes, base64).
- **Export.** GET /api/shipments/:id/qa-export lists what it will hold (counts, files, references, an estimated size);
  POST …/qa-export { whatWentWrong, steps } returns the file as an attachment and writes SHIPMENT_EXPORTED to the admin
  log. `qa-export` is in LOCK_OPEN_SECTIONS: a closed shipment exports too. Admins only.
- **Import.** POST /api/shipment-import/preview { file, officeMap } → { problems, plan } (nothing saved): the format and
  version (a file from a newer CargoDesk is refused), offices by code + department (a required export/import office this
  system lacks is a problem until `officeMap.export|import` names one of its own; an additional or controlling office it
  lacks is left off), customers (`findCustomer`: VAT/LEI/EORI, then exact name; remote Customer Service: name, then its
  identifiers), reference data (reported only), the contract, space configuration, lane steering and quote kept only when
  this system has the same id. POST /api/shipment-import { file, officeMap } → 201 { shipmentId, from, createdCustomers,
  dropped, warnings }: customers created first (a copy whose notes say "Imported from … with shipment …"), then a new id for
  the shipment and every row (same prefix), every reference rewritten (exact values and ids inside text/JSON), the files
  written under new stored names, all rows inserted in one transaction in `PARTS` order, columns this system lacks left
  off, a foreign key to a record that is neither imported nor here emptied (or the row left off when it can't be), then
  SHIPMENT_IMPORTED on the shipment's history and the admin log. `shipments.imported_from` (the source id) and
  `imported_meta` (JSON: source, exported/imported at/by, the report, the summary). /api/shipment-import has its own body
  limit (300 MB, server.js, before the global 25 MB parser). Admins only; GET /api/shipment-import/status { production,
  allowed }; `importAllowed()`: not production, or `shipment_import_enabled` = 'true' (admin-only in PUT /api/settings).
- **An imported shipment sends nothing.** Three layers: (1) `shipmentImportGuard` (server.js, `app.param` after the status
  lock) answers 409 `IMPORTED_SHIPMENT` for the sending routes (`IMPORTED_SENDING_PATHS`: documents send-email/edi/webhook,
  the booking request, carrier-booking send-update/accept-changes/check-status/cancel, Shipping Instructions
  submit/send-update/cancel/reset, Master B/L approve/refresh/amend/amendment cancel, House B/L issue-ebl and approval
  send, Arrival Notice refresh, vessel-times sync, carrier-events sync); (2) every other request about it runs in
  `importedShipmentContext` (lib/imported-shipment-context.js, AsyncLocalStorage), where `carrierIntegrationFor` returns no
  connection and `sendViaOffice` (lib/mailer.js) refuses; (3) `sendBookingRequest` (routes/edi.js, also an escalation's
  rebook) and `sendVgm` (routes/shipments.js) refuse it themselves. Every sweep leaves imported shipments out in its own
  query: dunning, invoice collections, the ops automation sweep (stale bookings, overdue milestones, compliance hits,
  import handoffs), carrier booking poll, Shipping Instructions poll, Master B/L poll, Track & Trace, vessel times, the
  no-answer escalation, AIS tracked legs.
- **Screens.** The shipment header: a download icon "Export for QA" (admins) → `ShipmentQaExportModal`; the IMPORTED chip
  beside the id and `ImportedShipmentBanner` under row 1 (where it came from, the report, the steps, sending off)
  (src/components/shared/ShipmentQaExport.jsx); the chip on the Shipments list; Test Tools → Shipment Import
  (`src/pages/ShipmentImportPanel.jsx`, admins): the file, its source and report, the references table with the office
  pickers, warnings, Import, the result with a link; App Settings → API Controls → External APIs → Shipment imports.
- **Tests.** `tests/shipment-transfer.test.js` (38); Vitest `ShipmentQaExport.test.jsx`, `ShipmentImportPanel.test.jsx`.

### 8.51 The principal follows the incoterm; the invoice's Bill To (2026-11-13)

A user asked how the principal is assigned and how costs and charges reach the offices; the answer,
`documentation/incoterms-principal-and-charges.html`, found gaps, and the user asked to implement them: the New/Edit
Shipment form applied the rule but overwrote a principal picked by hand; the Conditions page, the Parties page, the API
and quote conversion didn't apply it at all; the invoice's party box said "Consignee / Bill To" with the consignee
whoever was billed. How the export and import offices split the money (gap 2) is §8.52.

- **The rule** (`lib/incoterm-principal.js`; the browser's copy `src/utils/incotermPrincipal.js`, kept identical by
  `incotermPrincipal.parity.test.js`). Under a C or D term the seller pays the main carriage, so the shipper is the
  principal; under an E or F term the buyer does, so the consignee is (`payerOf`, `impliedPrincipal`). A principal
  **follows** while it is empty or is the party the incoterm implied (`follows`); one someone chose (a parent company, the
  shipper under FOB, a name typed with no customer id) never moves. `followPrincipal(before, after)` → `{ id, name, moved }`.
- **Where it applies.** `POST /api/shipments` without a principal (no id and no name) takes the implied one; quote
  conversion likewise (the quote's customer is the shipper). `PUT /api/shipments/:id`: the Conditions and Parties pages
  send the whole record, the old principal with it, so a principal sent unchanged follows a new incoterm, shipper or
  consignee while it follows, and an empty one is filled on any save; a principal changed in the request is the caller's.
  The screens apply the rule themselves (`withFollowedPrincipal`; the Conditions page says "The principal becomes …", the
  form's Principal field "From the incoterm: …") and send the result; the server still counts it as the rule's move when
  it is exactly what the rule gives. A Completed or Cancelled shipment refuses the save before the rule runs.
- **History.** `TRACKED_FIELDS` (server.js) includes `shipper_name`, `consignee_name`, `notify_name`, `principal_name`. A
  principal moved by the rule carries `meta.reason` "Follows the incoterm CIF: shipper pays the main carriage", shown after
  the change (`FIELD_LABELS`, `getEventSummary`, ShipmentDetailPage.jsx). Sanctions screening re-runs on the new principal
  (the existing party-change check).
- **Commitments named for a customer** (pre-release audit D1). When the principal changes, by the rule or by hand, the
  steering verdict is judged again (a customer's own Lane Steering line follows its principal), and the response carries
  `principalNotice` { `principalName`, `principalFollowed`, `named`: [{ `what`: contract | space, `ref`, `customerName` }],
  `message` } when the contract's named account or the space configuration's customer is someone else; App.jsx shows the
  message as a warning toast. Never a block: the principal still follows the incoterm, the user picks another contract on
  Contracts & Schedules.
- **The invoice's Bill To** (`src/utils/invoiceGenerator.js`). `invoiceBillTo(sh)` = the principal, else the consignee: the
  party `generateInvoices` bills (`responsibleParty` = principal name, else consignee name, stored on the document) and
  `resolveInvoiceTaxInfo` prints the VAT number of. The party row on FR01/FR02/CN01 is Bill To (the name only: the
  document goes to the customer), Shipper / Exporter, Consignee. A credit or debit note is owed by the party its invoice
  billed, whoever the principal is now: `shipmentBilledAs(sh, doc.responsibleParty)` matches that name to the shipment's
  parties for the VAT number; a name no party carries any more is printed without a customer VAT number.
- **Unchanged.** Freight terms (Prepaid by default), the eight charge codes (no export/import side), one legal entity per
  shipment (`entityByShipment`).
- **Tests.** `tests/incoterm-principal.test.js` (create, full-record saves, the History reason, the name-only principal,
  the named contract and space, quote conversion); Vitest `incotermPrincipal.parity.test.js`, `invoiceGenerator.test.js`
  (Bill To, the credit note's party), `historySummary.test.js`.

### 8.52 The office split: payment terms per charge category, responsible offices, the billing office (2026-11-14)

Gap 2 of the incoterm explainer: a shipment's money belonged to one legal entity (the export office's, else the import
office's) and one invoice went to the principal. The user's decisions (2026-11-13/14, mockup
https://claude.ai/code/artifact/1cb7bdf6-33c4-4ba0-8956-beccd1d080ff v2): the split is set on the **Carrier Booking**,
where the payment terms are agreed with the carrier; per **charge category** (the seven DCSA Booking 2.0 groups) a term
Prepaid or Collect and a **responsible office** chosen from the shipment's offices; the Incoterm sets the defaults and the
**OCC/BK** changes them; every line takes its category's office unless changed in the **Costs and charges** pop-up; a
charge is billed to the party its term names; a shipment's **billing office** (e.g. NL-NLAMS-SE, Sea Export) issues
every invoice to every party; no settlement between offices. Recommendations taken for F–I and B–D.

- **The rules** (`lib/payment-terms.js`; browser copy `src/utils/paymentTerms.js`, kept identical by
  `paymentTerms.parity.test.js`). Categories: origin haulage / port / other, ocean freight, destination port / haulage /
  other (`CATEGORIES`, with their DCSA fields). `DEFAULTS` per Incoterm (P = Prepaid, the seller; C = Collect, the buyer;
  where the named place decides — FCA/FAS origin port charges, CPT/CIP destination charges — the usual case, decision I);
  Prepaid → the export office, Collect → the import office by default. A line's category: its charge code's side (Ocean
  Freight, Origin THC, Destination THC), else `charge_side` (Origin/Destination; an Arrival Notice line is Destination, a
  Merchant's Haulage line takes its service's side), haulage codes to the haulage category, the rest to "other".
  `billedPartyOf`: Prepaid → the seller's side (shipper), Collect → the buyer's (consignee); the side that pays the main
  carriage is billed through the principal (a picked principal takes that side); no Incoterm → the principal, else the
  consignee. `lineSplit(shipment, line)` → category, side, term, office key/id, whether it follows its category, the issuer
  (the billing office, else the line's office) and the billed party. Offices are keys (export, import, billing,
  controlling, `office:<id>` for an additional office), so a reassigned office carries its lines with it.
- **Stored.** `shipments.payment_terms` JSON `{ followsIncoterm, categories }` (NULL = never set: the shipment is billed as
  before the split, decision B); `shipments.billing_office_id` (copied from `offices.billing_office_id` of its export
  office on create and quote conversion); `shipment_cost_lines.charge_side`, `responsible_office` ('' = its category's;
  copied by a reversal); `shipment_documents.issuing_office_id`, `bill_to_customer_id`.
- **Switched on** when the OCC/BK saves the terms, or when the booking request goes (`ctx.officeSplit.activate`, as the
  Incoterm sets them). Freight Terms follows the ocean freight's term (`syncFreightTerms`); a Freight Terms change on
  Conditions moves the freight's term; an Incoterm the terms follow moves both.
- **Each line's own Prepaid/Collect** (`payment_indicator`: the House B/L's charges, the cargo release check, GP by
  payment term) follows its category's term once the shipment is split (the user, 2026-11-14): `markFor` sets it on a
  new or edited line, whatever was sent, and `syncLineMarks` re-applies it whenever the terms, the Incoterm, Freight
  Terms or a line's side change and after every path that adds lines (Cost Entry, Charge Defaults and the contract
  import on the cost-lines read, Merchant's Haulage, spot offers, Arrival Notice accruals, carrier invoices). Kept as
  they are: a charge on a confirmed invoice or an issued statement, and reversal lines. Before the split the mark is
  what was entered; an adjustment copies its line's. Cost Entry shows the field read-only on a split shipment.
- **The service** (`lib/office-split.js` = `ctx.officeSplit`): `view` (the categories with office and billed party, the
  offices to choose from), `save` (PUT; categories and/or lines; History `PAYMENT_TERMS_SET` / `PAYMENT_TERMS_CHANGED` /
  `COST_LINE_OFFICE_CHANGED`), `mayEdit` (`canActAs` occ_bk: the export side's OCC/BK, admins, operators),
  `splitOfLineRows`, `entityOfLines` (the reports), `billingOfficeFor`. Routes `routes/payment-terms.js`
  (GET/PUT /api/shipments/:id/payment-terms). GET …/cost-lines carries each line's `split`.
- **The booking** (routes/edi.js `dcsaBookingExtras` → `dcsa-bkg-v2`): `freightPaymentTermCode`,
  `originChargesPaymentTerm` and `destinationChargesPaymentTerm` (haulage, port, other) and `invoicePayableAt` (the
  location of the freight's office; since 2026-11-16 the carrier's billing office of the paying side, §8.53); before the
  terms are saved, Freight Terms alone as before.
- **Invoices** (`generateInvoices` → `generateSplitInvoices`, src/utils/invoiceGenerator.js): one FR01 per issuing legal
  entity and billed party (per container when splitting): issued from that entity (`resolveInvoiceTaxInfo(…,
  { issuerOfficeId })`), addressed to the party (`shipmentBilledAs`), in its currency. One legal entity → still one
  invoice per billed party (decision C). The server (`billingSplitOf`, POST …/documents/generate) refuses a document
  mixing entities or parties (409), records `issuing_office_id` / `bill_to_customer_id`, and checks the over-limit for
  the billed party. A credit note names the invoice it reverses (`relatedDocId` on generate) and takes that invoice's
  issuing office and billed party, whatever the terms say now (audit S1). Confirming an invoice draft is refused (409)
  when its charges now have another issuer or billed party, or were split after it was made: generate it again (S2). A
  charge on a confirmed invoice or issued statement and a posted cost keep their side and office: `save` refuses a line
  change (409) and the Costs and charges pop-up shows them read-only (S4). A new shipment takes its export office's
  billing office only while that office is active (S5).
- **What follows the line's entity** (decision G: an issued document is its issuer's): VAT Liability (output by the
  document's issuing office, a statement's own entity; input by the cost's office), GL Export's reverse-charge rate, the
  margin report by entity, statements (eligible lines: the customer's billed charges; one issuing entity per statement,
  decision D; issued by the billing office). Reminders and collections use the document's issuing office and billed
  party; receivables (`computeArExposure`) count the documents that bill the customer, and a split shipment's unbilled
  charges only for the party they will bill. Anything issued before a shipment was split stays as it was (B).
- **Screens.** Carrier Booking: `PaymentTermsCard` (CPI per category, office, billed to, what goes to the carrier) and
  `CostsAndChargesModal` (src/components/shared/PaymentTerms.jsx); Cost Entry: an office chip per line and an Offices
  button (the same pop-up); Invoice Entry: the chips; GP Overview: By office; Parties & Offices: the billing office
  strip; Organisation → Offices: Billing office. Export cyan, import violet, billing amber.
- **QA export** (§8.50): the billing office and every office that issued one of its documents are office references
  (roles `billing`, `issuing`), found in the test system by code or emptied (S3).
- **Tests.** `tests/office-split.test.js` (48); Vitest `paymentTerms.parity`, `splitInvoices`, `PaymentTerms`.

### 8.53 Carrier offices: booking, import and billing office per carrier and place (2026-11-16)

Since 2026-12-23 the offices are **line agents** with desks, kept in Master Data → Suppliers → Line Agents, and a carrier with no
connection is booked by e-mail (§8.77); the carrier's profile shows who covers what, read-only.

The user's question (2026-11-16): does the DCSA carrier setup need changes, given that CargoWise keeps carrier addresses
and organisations linked per location? Their example: a user in the Madrid organisation; every shipment from Spain is
booked with Hapag-Lloyd's Madrid office, but one from ESBCN is **billed** by Hapag-Lloyd's Barcelona company. Found:
one role only (the Line Agent), the booking office sent located at the port of loading (the spec says "where the
carrier booking office is located"), nothing recording who bills us, `invoicePayableAt` = our own office, no place for
our account number. Decisions (two rounds of questions, then mockup
https://claude.ai/code/artifact/8a2ab3bd-ef7d-4787-932d-3e42a0a40b41): the booking office follows the **port of loading**
only (never our office); the billing office is the carrier's **creditor subsidiary** that invoices us, and the booking's
"payable at" is its location; **our account number per legal entity**, as CargoWise keeps it; a carrier invoice records
the **office that issued it**, with a **creditor code per carrier office** for GL Export; the import side as CW1 does
(coverage per direction); **one API connection per carrier** (DCSA leaves authentication to the carrier; Maersk ties
credentials to customer codes checked in the payload). The five open points were settled by the user's rule "check
DCSA, CargoWise and other TMS, then go with the common denominator" (sources on the mockup):

| | Decided | Who does it |
|---|---|---|
| A | No billing row: the booking office bills the export side, the import office the import side, worked out when read | SAP (invoicing party → the order's vendor), Oracle (pay site → the order's site), CargoWise (the organisation itself); DCSA's `invoicePayableAt` is optional, no billing party |
| B | One "Issued by" per carrier invoice, defaulted from the shipment's billing office for the side of the first charge, changeable until a line is approved | CargoWise (AP invoice header creditor), SAP (one invoicing party, fixed once posted), Oracle (one supplier site, defaulted from the order), Magaya (the bill's vendor) |
| C | The profile lives on the carrier's record; the Carrier Agents list goes (`#mdm-carrier-agents` opens Carriers) | CargoWise (organisation's addresses and agent ports), SAP (vendor partner functions), Oracle (supplier sites) |
| D | The creditor code is per carrier office | the billing entity is the creditor in all of them; only CargoWise adds a per-company outside code |
| E | A shipment keeps a copy; Master Data changes never rewrite it; offices are picked again only when its carrier or a port changes; nothing is resent | SAP / Oracle (changes affect new documents only), CargoWise (filled when the port is entered); DCSA (a sent booking changes by amendment) |

- **Profile** (`lib/carrier-offices.js` = `ctx.carrierOffices`, routes `routes/carrier-offices.js`, screen
  `src/components/carriers/CarrierProfileModal.jsx` from Master Data → Carriers):
  - `carrier_offices`: name, own UN/LOCODE (any well-formed one: Madrid ESMAD isn't a port), address, contact,
    `creditor_code`, capabilities, `is_active`, working hours (`carrier_office_hours`); never customers (the August
    decision, 2026-08-31).
  - `carrier_office_coverage`: `place_type` unlocode|country, `direction` export|import, `role` booking (export only) |
    import (import only) | billing (both); one row per carrier, direction, role and place (409 otherwise). Ports and
    countries are checked against Master Data where it lives (the MDM service in remote mode).
  - `carrier_account_numbers` (carrier × branch) and `carrier_profile_settings` (`account_code_list_name`).
  - An office named by coverage, a shipment or a carrier invoice can't be deleted (409): it is set inactive.
  - Routes: GET /api/carriers/:code/profile, …/coverage-check?pol&pod, POST …/offices, PUT/DELETE /api/carrier-offices/:id,
    POST …/coverage, PUT/DELETE /api/carrier-coverage/:id, PUT …/account-numbers, GET /api/carrier-offices?carrierCode=
    (writes: admin, operator). Kept by the monolith whatever `mdm_source` (like Carrier Integrations).
- **The rule** (`candidatesFor`): for a role and port, a row for the port, else a row for its country, else the port's
  linked ports; two offices found only through linked ports are left empty with both as candidates (a person picks).
  The ports are the **first sea leg's POL and the last sea leg's POD** (`shipments.pol/pod` follow the first and last leg,
  which can be a pick-up or delivery place), else the shipment's own.
- **The shipment's copy** (`shipment_carrier_offices`, roles booking / billing_origin / import / billing_destination,
  source auto | manual | migrated, `reason`): `determine` on create and quote conversion; `refresh` after a shipment
  edit, a route save and a rebooking (`syncShipmentFromLegs`) picks again only the roles whose carrier or port changed
  (`shipments.carrier_offices_for` = "carrier|pol|pod"); a role the coverage can't settle is emptied. A person's pick
  (PUT /api/shipments/:id/carrier-offices/:role `{ officeId }`, null = left empty on purpose, `{ fromCoverage: true }`)
  is gated by side (booking and origin billing: the export side; the other two: the import side; `canEditOfficeSide`).
  History: `CARRIER_OFFICE_ASSIGNED`, `CARRIER_OFFICE_CHANGED`, `CARRIER_OFFICE_CLEARED`. The names are screened with the
  parties (`screeningNames`). GET …/carrier-offices returns the four with why, the carrier's offices for the pick, and
  the capability gaps (the old Line Agent check, now per office).
- **The booking** (routes/edi.js `dcsaBookingExtras` → `forBooking`): `carrierBookingOffice` = the booking office at its
  own UN/LOCODE with address and contact; `bookingAgent.identifyingCodes` = `{ codeListProvider: "ZZZ", partyCode: our
  number for the export office's legal entity, codeListName }`; `invoicePayableAt` = the billing office of the side
  paying the freight (Prepaid → origin, Collect → destination; the terms' freight term once saved, else Freight Terms),
  else the port of loading / discharge. The Shipping Instructions take the same place (`payableAt`). Since 2026-11-18
  (§8.54) the booking reads the billing office's live location as the Shipping Instructions do (`withLiveBilling`), and
  GET …/payment-terms returns `payableAt: { PRE, COL }` for the Carrier Booking page's preview.
- **Freight Audit** (routes/carrier-invoices.js): `carrier_invoices.issuing_office_id` / `issuing_office_name`;
  GET /api/carrier-invoices/issuer-options (registered before `/:id`), PATCH …/:id/issuer (409 once a line is
  approved); the detail carries the office's creditor code. **GL Export**: an AP row of a cost posted from an approved
  carrier invoice line carries `Counterparty` (creditor code) and `Counterparty Name` (two new last CSV columns).
- **Screens**: Contracts & Schedules shows four carrier office tiles (`CarrierOfficeTile`, SchedulesParts.jsx) in place
  of the Line Agent tiles; Carrier Booking → Details the four offices; Parties & Offices the booking/import office on the
  office cards; the header badge "Carrier Office Picks Needed"; Freight Audit "Issued by". The Carrier Agents page,
  its routes (`/api/carrier-agents*`, `/api/shipments/:id/line-agent-*`) and the Line Agent party roles are gone.
- **The one-time move** (`migrateFromCarrierAgents`, startup, flag `carrier_offices_migrated`): each carrier agent → an
  office (its customer's name, address and primary contact copied, `legacy_agent_id`/`legacy_customer_id`), each location
  → an export booking row and an import office row, its hours; each shipment's Line Agent party → its booking / import
  office (source `migrated`, the customer id kept) and the party row removed; every shipment marked as picked for its
  current carrier and ports (E). Remote MDM mode reads the agents from the MDM service (its legacy routes stay for this).
  The old tables keep their rows, with their foreign keys dropped. On a copy of the user's database: 1 office, 2
  coverage rows, 47 Line Agents moved; a second start moved nothing.
- **QA export** (§8.50): `shipment_carrier_offices` is a part; carrier offices (and invoice issuers) are references found
  in the test system by carrier and name, else emptied with the name kept.
- **Audit** TKT-IFZANU (§11): 9 findings, all fixed (F1 "Payable at Destination" is Collect everywhere; F7 the Compliance panel's
  Carrier Offices phase; F8 the tile layout; F9 remote Master Data checks; F2–F6 low).
- **Tests**: `tests/carrier-offices.test.js` (60; replaces carrier-agents and line-agent-candidates), the remote-mode section of
  `mdm-service-toggle`, `dcsa-messages` (booking office), `office-split` (payable at), Vitest `CarrierOfficeTile`, Cypress
  `carrier-offices.cy.js`.

### 8.54 Carrier Booking in Trade Horizon Next, with foldable sections (2026-11-18)

The user asked (2026-11-18) to make the offices and the cost distribution tables on the Carrier Booking foldable, then to
draw it "in the latest design from Trade Horizon new", and set a standing rule: **every design and integration uses the
latest design patterns** (today Trade Horizon Next, §8.47). Mockup https://claude.ai/code/artifact/a3e1b986-2ec3-4cbd-b755-2e21b74ff3e4
(v2, copy `documentation/carrier-booking-folds.html`); points A–G approved as recommended, Review's own cards left for its
next change (the user: "if we do reworks we do them later").

- **Which pages are Next** (`src/utils/horizonNextPages.js`, `isHorizonNextPage`): Contracts & Schedules,
  `shipment-carrier-booking-details` and `shipment-carrier-booking-review` (both, so the header doesn't change between the
  two tabs). App.jsx passes `horizonNext` to `ShipmentHeaderBar` and `ShipmentAdvanceBar` sets `data-variant="next"` from
  it. A page joins the list when it is built in Next; pages nobody changes keep their look. Since joined: Pickup and
  Delivery (2026-11-20, §8.56), Parties & Offices and Conditions (2026-12-04, §8.65).
- **The Details page** (`ShipmentCarrierBookingDetailsPage.jsx`), top to bottom: the horizon wash; a pill nav (`PillNav`,
  SchedulesParts.jsx, now taking `items`, `testIdPrefix` and `onJump`): Booking, Carrier offices, Payment terms, Contract,
  Booking request; the **booking card** (glow edge): the carrier's answer in words ("Pending with HLCU"), when and by whom,
  DEMO CARRIER, a status dot, Booking Ref, the request reference, Freight Terms (editable as before), the booking id, then
  Bookings on this Shipment; the **carrier offices** (four cards with initials; read-only, changed on Contracts &
  Schedules); the **payment terms**; the **contract** (number with its type, reference, client, commodity); the **booking
  request** (equipment, the DG / reefer / capability notes, Send Booking Request, the sent requests). Carrier, route,
  vessel and ETD left the tiles: the header shows them.
- **Folding** (`src/components/shared/FoldSection.jsx`): `FoldSection` (a frame without backdrop-filter, since the Costs and
  charges `Modal` opens inside it), `FactsPills` (the folded summary) and `useFolds(keys, userId)`. A section starts open
  and then remembers the user's choice in localStorage `cd_folds_<userId>` (decision A); a pill opens a folded section,
  then scrolls, and its pill says "· folded". Folded, the carrier offices read as one line with "none set" in the warning
  colour (D); the payment terms keep their status (now also "Changed · not saved yet"), one line per run of categories
  with the same term, office and billed party (`termsSummary`), and Costs and charges / Reset / Save (B); "In the booking
  request" folds with the table and sits under it at full width (C). Contracts & Schedules keeps its tiles open (E).
- **One glowing action**: Send Booking Request while it can be used; otherwise Save payment terms (`PaymentTermsCard`
  `primary`). A Send that can't be used is a plain disabled pill with the reason beside it.
- **Fix F, payable at**: the preview built `invoicePayableAt` from our own freight office's location. GET
  …/payment-terms now returns `payableAt: { PRE, COL }` (`ctx.carrierOffices.payableAt`: the carrier's billing office of
  that side, else the port) and the preview takes the one for the freight's term. `forBooking` reads the billing office's
  live location too (`withLiveBilling`), so the booking, the Shipping Instructions and the preview name the same place;
  before, the booking used the location kept on the shipment's copy.
- **Tests**: Vitest `FoldSection.test.jsx` (3), `ShipmentCarrierBookingDetailsPage.test.jsx` (4), `PaymentTerms.test.jsx`
  (7; payable at the carrier's Newark office, folding); `tests/carrier-offices.test.js` (payment terms' `payableAt`, the
  office moved to USEWR); Cypress `carrier-booking-folds.cy.js` (TC-107). The full backend run found an old flaky check in
  `carrier-offices.test.js`: its second carrier's code was the first one's with a Z, so the same code once in 26 runs
  (when the first already ended in Z); it now takes Y then.
- **Audit** TKT-CJNFID (§11), before the commit: B1 a booking request the carrier never received (`send_failed`) couldn't be
  sent again (the server refused it as pending, Details disabled Send, while Review said "send it again from the Details
  tab"): now it can; B2 a refused request was announced as "sent"; B3 a folded body was removed, leaving aria-controls
  pointing at nothing (now hidden); B4 the preview panel's title (point 6 of the booking-request review); B5 a requested
  cancellation on Details. D1 (Freight Terms vs payment terms not yet saved) and the review of the whole booking request
  (six points, TKT-JV1SF2) were built on 2026-11-23 (§8.58).

### 8.55 The carrier's haulage at a door, in the DCSA booking (2026-11-20)

The user asked (2026-11-20) why the booking request carries no addresses: "if we are dealing with a carrier's haulage, the
carrier should be informed where to go and pick up the goods from". It didn't. Store Door came from the shipment's Service
Type field (default Port-to-Port, never kept in step with the route), so a shipment with a carrier's pick-up leg booked as
port to port; and even a door service sent the place of receipt as a UN/LOCODE or a free-text name. The user's decisions:
the address and contact come from the customer profiles of the shipment's shipper and consignee, and only for the carrier's
haulage at a door ("The PKU for example is DR-CY or DR-PT"); there "I am expecting that the customer name and details for
the shipper to be printed in the booking request". With Merchant's Haulage the haulage is booked with the trucker we choose
(our own trucking or a contractor), and the Pickup / Delivery services tell the trucker where, when and which goods.

- **When** (`lib/booking-doors.js` `doorLegs`): a Pick-up leg of Carrier's Haulage from a Door (DR-CY, DR-PT) makes
  `receiptTypeAtOrigin` SD; a Delivery leg of Carrier's Haulage to a Door (CY-DR, PT-DR) makes `deliveryTypeAtDestination`
  SD. A leg from or to GPS Coordinates is a door too (the user, 2026-11-20): the carrier goes to the leg's coordinates.
  Anything else is CY and carries no address: a Merchant's Haulage or Customer Arranged leg (the trucker gets it from the
  Pickup / Delivery service), a carrier's leg from a container yard or terminal. The Service Type field no longer decides
  the booking (the House B/L still reads it, `lib/house-bl.js`; the demo carrier's Master B/L copies the booking's types).
- **What is sent** (`buildBookingRequest`, dcsa-bkg-v2.js, from `p.originDoor` / `p.destinationDoor`, which
  `dcsaBookingExtras` in routes/edi.js builds):
  - the place of receipt (PRE) or of delivery (PDE) as a Location: `locationName` = the customer's name; `address` (street =
    address line 1, joined with line 2 when both fit 70 characters, else the full lines also as `addressLines`; post code up
    to 10 characters, city, state as `stateRegion`, country); the leg's UN/LOCODE; `geoCoordinate` for a classified location
    (the profile's "pickup/delivery can only be identified by GPS coordinates"). A leg at GPS Coordinates is the leg's point
    alone (`doorPoint`): the profile's address may be another place, and DCSA wants every way of naming a location to point
    to the same one;
  - at origin, on every equipment line, `containerPositionings` = that location, with `dateTime` = the earliest planned time
    of its containers in the export Loading service (not Cancelled), at the door's own offset that day (`timezoneFor` the
    leg's UN/LOCODE, else the profile's country or coordinates). A plan with no time of day sends no date;
  - the customer's name and details on the shipper (origin) or the consignee (destination) party: its `address` (as above)
    and the door's contact as `partyContactDetails`: an Operations contact (the primary one first), else the primary
    contact, else the first with a phone or e-mail, else the company's own phone or e-mail under its name. When the
    booking's shipper is an NVOCC (`shipment_parties` role NVOCC), the door is still the cargo owner's, so its details
    aren't put on the NVOCC.
- **Refused before anything is sent** (`doorMissing`, like the DG gaps; on send and on update, 400): the shipper or
  consignee isn't a customer record; its profile lacks the street, city or country (a classified location with coordinates
  needs none of them; a GPS leg needs its coordinates); or it has no contact with a phone or e-mail. The message names the
  profile and what to add.
- **Not sent**: `fullContainerPickupDateTime` (no time of day is recorded for it) and `originEmptyContainerPickup`. The
  parties' addresses away from a carrier's door, and their identifiers, are sent since 2026-11-23 (TKT-JV1SF2 point 1,
  §8.58).
- **Tests**: `tests/dcsa-booking-doors.test.js` (30: DR-CY, PT-DR, Merchant's Haulage with Service Type Door-to-Port, a
  classified location, a carrier's pick-up from GPS Coordinates, a profile with no address; every body checked with `validateOutbound`), `tests/carrier-integrations.test.js`
  (the pure rules), and `tests/dcsa-lifecycle.test.js`, which now expects CY for a Door-to-Port Service Type with no
  carrier's door leg (TC-109).

### 8.56 Haulage stops on the Pickup and Delivery services, and Master Data → Facilities (2026-11-20)

The user, after §8.55 ("yes, please - use a waypointing system where the drivers can go to several locations to pick up the
container, then the goods, and have the planned gate in/out as well. this way the waypointing can be done with terminal
locations (we can add them as well in our MDM), customer locations etc. in addition to the time and date when this should
be done. We can also inform the hauliers that there are doc and cy closing dates that they need to respect"). Mockup
3d91c28a (Today vs Proposed, from SHP-AQ1FIM), approved "looks great - go ahead" with my recommendations A–G.

What existed: the Merchant's Haulage pop-up kept free-text waypoints per container (no time, no purpose), one gate in/out
pair per container, and none of it reached the trucker's Pickup Plan (PU01), which printed the container numbers and one
planned date, and the Trucker party rather than the service's vendor. The carrier's cut-offs arrived with the confirmation
(Booking 2.0 `shipmentCutOffTimes`) and were shown nowhere but Requested vs Carrier.

- **The model** (`lib/haulage-stops.js`, `ctx.haulage`; routes `routes/haulage-stops.js`, all under
  `/api/shipments/:shipmentId/services/:serviceId/…`):
  - `haulage_stops`: a Pickup or Delivery service's stops in order. `container_id` NULL = the shared route (decision B:
    one route for every container); set = one container's own stops (`shipment_haulage_records.own_stops`, a copy of the
    shared stops with its times, POST …/haulage/:containerId/own-stops `{own}`). `purpose` = EMPTY_PICKUP, LOAD, WEIGH,
    CUSTOMS, FULL_GATE_IN (export), FULL_PICKUP, UNLOAD, EMPTY_RETURN (import), OTHER. The place is a customer (live: the
    address and contact come from its profile through `doorContact`, the §8.55 rule: Operations first), a facility, a GPS
    point, a typed name and address (moved waypoints only), or "none" (still to choose).
  - `haulage_stop_times`: per container and stop, planned in/out and typed actual in/out, the stop's own wall-clock time
    ("YYYY-MM-DDTHH:mm"; the zone from the facility, the customer's country and coordinates, else the service's port).
    Actuals also come from the container events: Empty Pickup → the empty pick-up's out, Gate In → the full gate-in's in,
    Gate Out → the full pick-up's out, Empty Return → the empty return's in (an event beats a typed time; the carrier's
    Track & Trace records those events, §8.42).
  - GET …/haulage-plan returns everything the page and the document draw (the stops, each container's times and checks,
    the closing times, the trucker, the leg, the office); every write answers with it, so the checks are always fresh.
  - "The usual stops" (POST …/haulage-stops/usual, once): export = the empty depot (the carrier's release depot when its
    confirmation names one by facility code), the door (the pick-up leg's start: the shipper's profile, or the leg's GPS
    point), the terminal (the carrier's load terminal by SMDG code, else the leg's end port); import = the terminal, the
    consignee's door, the empty depot. The plan date the service already had per container becomes the door's planned
    arrival.
- **The closing times** (decision A): the export page shows the carrier's documentation (DCO), VGM (VCO), CY delivery
  (FCO) and earliest delivery (EFC) cut-offs in the port's time; the trucker's plan prints the CY cut-off, the earliest
  delivery when given, and the VGM cut-off only for a container weighed during the run (VGM Method 1). The documentation
  cut-off is ours and is never printed for the trucker. Import shows the arrival (or the Discharged event) and the
  containers' terminal free time and detention free days.
- **E**: the confirmation fills each container's empty `cy_cutoff` (FCO) and `vgm_cutoff` (VCO), in the shape the
  acceptance writes (UTC "YYYY-MM-DDTHH:mm"). A typed value stays; the plan flags it when it differs from the carrier's, and
  a check uses the earlier of the two (a typed date-only cut-off is compared by day).
- **The checks** (`checksFor`, warnings only, never a block): export: the full gate-in against the CY cut-off and the
  earliest delivery; a Method 1 container's weigh stop (else its gate-in) against the VGM cut-off; the gate-in against the
  empty pick-up plus `origin_detention_free_days`. Import: the full pick-up against discharge plus `dest_free_time_days`;
  the empty return against the full pick-up plus `dest_detention_free_days` (the containers' own free-time rule, `freeTimeWindow` in routes/shipments.js: start + N × 24 h).
- **C**: the trucker is the service's vendor. Ordering or changing a Pickup (Delivery) service's vendor sets the Trucker
  (Pre-carriage) (Trucker (On-carriage)) party; setting that party on Parties & Offices sets the vendor; clearing either
  clears both. The page changes the vendor in place.
- **G**: at startup each old waypoint became a stop with purpose Other on its container's own stops (a GPS waypoint keeps
  its point; the old location type is kept in the note), the record's gate out the first stop's actual out and its gate in
  the last one's actual in. A record with gate times and no waypoints keeps them, shown read-only in the details pop-up.
  The waypoint routes are gone (404); PUT …/haulage/:containerId writes only the fields sent (driver, ID, `truckPlate`,
  instructions) and no longer the gate times.
- **Master Data → Facilities** (`lib/facilities.js`, `ctx.facilities`; routes `routes/facilities.js`; page
  `src/pages/mdm/MdmFacilitiesPage.jsx`, Trade Horizon Next): terminals from the SMDG Terminal Code List (the code list a
  DCSA `facility` uses with BIC; 1,259 terminals at 735 ports on 2026-11-20). Decision D: the list's repository states no
  licence, so it is never committed: it is imported at run time — downloaded once on the first start since 2026-11-22
  (§8.57), then by an admin (POST /api/facilities/import-smdg, fetched from GitHub, or `{csv}` uploaded) — which adds and updates rows (id `FAC-SMDG-<UN/LOCODE>-<code>`) and never deletes one; a
  terminal past its Valid to is closed and leaves the pickers by itself. An SMDG row changes only with the next import
  (409), except being switched off. Depots and other places are added by hand (a BIC or SMDG code optional, ≤ 6
  characters); a facility a stop uses can't be removed (409). Local only, like HS codes.
- **The page** (`src/pages/shipments/HaulageServicePage.jsx`, Trade Horizon Next, its header and » pill through
  `horizonNextPages.js`): the trucker, the closing times, the stops (add, edit, reorder, remove; the place picker searches
  facilities by port and name or offers the shipment's shipper and consignee), the times per container with the checks,
  the driver and truck, own stops, and the plan document (generate, upload, send to the trucker). Loading/Unloading keep
  `LoadingServicePage.jsx`.
- **The documents**: PU01/DL01 (`buildHaulagePlanHtml`, invoiceGenerator.js; also from the generic Documents picker, which
  fetches the side's service plan): to the trucker, from our office, the booking (export) or B/L (import) to quote, the
  printed deadlines, then per container its equipment, seals, packages, weights, DG, driver, instructions and stops with
  whom to ask for and the planned times. BR01 (`buildCarrierBookingRequestHtml`) now shows the shipper's (consignee's)
  address and contact and a door block (place, positioning time, contact) when the carrier hauls from (to) a door, from
  GET /api/shipments/:id/booking-doors (= what the DCSA booking sends, §8.55), and a Receipt / Delivery line (store door
  or terminal) otherwise.
- **Audit (2026-11-21, epic TKT-YQQWJR, §11's audit log)**: a vendor typed as free text (not a customer) clears the
  Trucker party, and the page says the plan can't be e-mailed to it; cancelling or removing a Pickup/Delivery service
  releases the party it set (`releaseTruckerParty`); the QA export/import carries `haulage_stops` and `haulage_stop_times`;
  deleting a shipment removes its services with their plan lines, haulage records and stops (services left behind before
  answer 404, not deleted); a container with no own stops left can go back to the shared ones; the server refuses a side
  the service type doesn't allow (`lib/service-types.js`, the screens' list, a Vitest parity test).
- **Tests**: `tests/haulage-stops.test.js` (69 with the audit's A1–A4 and A6: the SMDG reader, the checks, the waypoint move; the import and depots;
  C both ways; E with the demo carrier's confirmation; A; the usual stops, places, times, own stops, order, an event's
  actual time, the truck; a Delivery run's free time; BR01's doors), `tests/merchant-haulage.test.js` (the record without
  the gate times, the waypoint routes gone), TC-110.

### 8.57 Reference data loaded by the server itself on its first start (2026-11-22)

The user: "we need to have a logic that with the first deployment all this data is seeded so that people do not have to
run scripts constantly or upload manually files." Until then a new install had no ports, carriers or countries until
someone ran `npm run setup` / `npm run seed` with the server stopped (pglite is single-connection), the Docker image
(`CMD node server.js`) never ran either, and the SMDG terminal list (§8.56) needed an admin's click or an upload.

**The user's decisions (2026-11-22):**
1. The SMDG list is downloaded **once** on the first start, retried until one import has succeeded; no periodic refresh
   (an admin's Update from SMDG afterwards).
2. The denied-party lists' (OFAC SDN, CSL) first sync **stays manual**, though screening checks against an empty list
   until it runs (said when asked).
3. The mock vessels (`data/vessels.json`, retired Maersk ships) load **outside production only**.
4. A later release with a changed data file adds **only its new rows**: nothing overwritten, nothing deleted.

**How it works** (`lib/reference-data.js`, built once in server.js as `ctx.referenceData`):
- **Datasets**, in this order: `trade-lanes` (the 14 FIATA lanes and transit days, a constant moved from the seed
  script), `countries` and `country-trade-lanes` (`data/countries.json`, 211 countries and 185 lane assignments, taken
  from `db/cargodesk.sample.db`, which is no longer read at run time), `ports` (`data/seaports.csv`, 14,270, each with
  its time zone from `lib/timezones.js`), `regions` (the ports' 33 zone codes), `carriers` (`data/carriers.csv`, 68),
  `commodities` (294), `hs-codes` (48), `vessels` (350, mock).
- **Each load is recorded** in `reference_data_loads`: `version` (a hash of the parsed rows, so line endings or
  timestamps don't count), `row_keys` (the keys that file held), `rows_in_file`, `rows_added`, `mode`.
  `planLoad` decides what a start adds: never loaded → every row; same version → nothing; changed version → only the
  keys the last loaded file didn't have. Inserts are `ON CONFLICT DO NOTHING`, so nothing is overwritten, and a row
  someone deleted is not brought back by a later release (its key was in the last file). Country lanes are inserted only
  where the country and the lane still exist.
- **When**: in the startup chain after the schema and settings seeds, before the port backfills and `listen()`, so no
  request sees a half-loaded database; when anything was added the port caches (`portLanesMap`, `portCountryMap`) are
  rebuilt. Multi-row inserts (500 rows a statement) make it fast: on an empty pglite database the whole first start took
  8.5 s and the load itself 0.4 s (2026-11-22); a later start adds nothing (1.6 s).
- **Production**: `vessels` is skipped and not recorded, so it never loads by itself there. Master Data → Vessels starts
  empty: ships arrive with AIS (`lib/ais-listener.js` inserts one on its first static report; the user's database holds
  35,913 that way) or are added with ＋ Add Vessel.
- **`npm run seed`** (`scripts/import-mdm-data.js`) is now the same module in mode `full`: every missing row back
  (deleted ones included), ports refreshed where the file differs (one `UPDATE … FROM (VALUES …)` per batch), empty
  transit days filled, vessels even in production. Still only with the server stopped. `npm run setup` only boots the
  server once and stops it.
- **The SMDG list** (`ctx.facilities.firstStartImport`, lib/facilities.js): after `listen()`, in the background. It does
  nothing once `facilities_smdg_imported_at` is set (any successful import, download or upload). A failed download is
  logged and tried again after 1, 2, 4 … hours, at most 24 apart (an unref'd timer); the import itself is §8.56's
  `importSmdg` and is logged as an `IMPORTED` entity event `by: "first start"`. `REFERENCE_DOWNLOADS=off` skips it
  (CI: the tests import fictitious terminals and count on them).
- **`GET /api/reference-data`** (admins, routes/mdm.js): per dataset its last load and the rows its table holds now.
- **The MDM Service** seeds its own copy from `services/mdm/mdm.sample-data.json` when empty (`seedIfEmpty`). That file
  had missed the 2026-10-09 fix (TKT-XU38KY): South Africa, Zambia and Zimbabwe (lane SAF) and the port SGSIN were added.
- **CI** no longer stops the monolith, runs `npm run seed` and restarts it (with `kill -9`): both jobs run on what the
  first start loaded, with `REFERENCE_DOWNLOADS: 'off'`. The Dockerfile no longer copies `db/cargodesk.sample.db`.

**Pre-release audit (2026-11-22, epic TKT-QXISZ8, §11's audit log; the user: "Audit first").**
- **R1 TKT-N0KINO** (medium): Reset Demo Data kept the MDM tables but wiped `facilities`, `hs_codes` and
  `reference_data_loads`: the SMDG terminals were gone for good (the first-start download never runs again once an import
  was made), the HS codes empty until the next start (a gap since v0.91.5), and the next start put back every reference row
  an admin had deleted. All three are now in `PRESERVE_TABLES` (routes/admin-reset.js).
- **R2 TKT-LR6UIL** (low): one dataset failing to load stopped the ones after it. Each now loads on its own; a failed one is
  logged, not recorded, and tried again on the next start.
- **R3 TKT-39M0YA** (low): a History line that failed to write made a successful SMDG first-start import read as a failed
  download (and armed a retry). The line is written after the import, its failure logged on its own.
- **R4 TKT-E4KE62** (kept, documented): an install seeded before this change has no load record, so its first start after
  the upgrade can't tell a row an admin deleted from one an older seed never had (ZA, SGSIN before TKT-XU38KY): it adds
  every file row it lacks, once, overwriting nothing. Afterwards only a changed file's new rows. The user's database
  gained nothing that way.
- **TKT-5OGR56** (found on the user's own import; the user: "Fix it first"): an SMDG CSV opened and saved in a spreadsheet has
  dates like 1/19/2022, and the reader took only ISO, so every Valid from, Valid to and Last change came out empty.
  `parseSmdg` now reads M/D/Y and D/M/Y (dots, dashes, two-digit years, a time after the date), the order told by the
  file's own dates (a first part above 12 → day first, a second part above 12 → month first); a file that can't tell, or
  mixes both, leaves those dates empty and counts them (`dates: { order, unreadable }` in the import's answer, shown by
  the page), as does an impossible date. The user's file now reads all 1,259 Valid from and 546 Last change dates.
  **Leading zeros (2026-11-23, the user: "a warning would be great"):** a spreadsheet also turns a code like 00001 into 1;
  the user's upload had created a second Weihai Port (FAC-SMDG-CNWEI-1 beside CNWEI 00001). A spreadsheet re-save (its
  dates aren't ISO) now answers `leadingZeros` { spreadsheet, digitCodes, kept }, the Facilities page warns about the
  digit-only codes, and a digit-only code that is an existing terminal's code without its zeros at the same port
  (`zeroTwinOf`) keeps that terminal instead of adding a duplicate. The user's database was cleaned the same day ("clean
  up the db of any bad duplicates"): the one SMDG row not in the list, CNWEI 1, deleted; 1,259 terminals, no port and
  name twice.
- **Decided 2026-11-23 (the user: "count them as demo, predefined data"):** the 20 Master Data-like tables Reset Demo Data
  also wipes (offices, branches, carrier offices and their coverage, lane steering, margin rules, charge defaults, GL
  mappings, document templates, loop codes, B/L terms, carrier integrations, …) are demo data, so a reset keeps wiping them.
  `PRESERVE_TABLES` holds only reference data and infra config.

**Verified (2026-11-22, the CI replica's empty databases):** the first start loaded every dataset (vessels too, outside
production) and the second added nothing; loaded as production, vessels were skipped; a renamed port, a deleted country and
a deleted carrier stayed as they were on the next start, and `npm run seed` brought them back and refreshed the port; the
SMDG list arrived on the first start with downloads on (1,259 terminals at 735 ports, 20 at NLRTM) and was not fetched again
on the second. `tests/reference-data.test.js` (TC-112) covers the files, `planLoad`, `load()` over a stand-in database,
the download's switch and waits, and the live `GET /api/reference-data`; `tests/mdm-reference-data.test.js` checks the
two JSON seeds.

### 8.58 The booking request's six points, D1, and the House B/L panel's audit screens (2026-11-23)

The user (2026-11-23): "do the cleanup first, then build the TKT and the mockups are ok, then when everything is done and
tested, make the realease." Three pieces of work had been waiting:
- story TKT-JV1SF2, the user's six points from reviewing a real booking request (2026-11-18);
- D1 TKT-ML3GRC, Freight Terms against payment terms not yet saved (Carrier Booking audit TKT-CJNFID, §8.54);
- screens 1–4 of mockup https://claude.ai/code/artifact/12f412e9-21fb-4f1d-b9f5-a9940db68c44 for the House B/L audit
  (§8.44), whose server side had been built since 2026-10-29.

Point 5 and D1 were drawn in mockup https://claude.ai/code/artifact/dffb8ab2-b4ef-459c-b259-94c1400bf82b. The user: "Build it
as drawn", and for the new fields' default "Nothing": a field nobody stated isn't sent.

- **Point 1, the parties** (`routes/edi.js` `dcsaBookingExtras` → `p.shipperDetails` / `p.consigneeDetails`;
  `dcsa-bkg-v2.js` `ownDetails`).
  - Every booking now carries the shipper's and the consignee's own details from their customer profiles, not only the
    name:
    - the address (`dcsaAddress`, as at a door);
    - a contact, in `doorContact`'s order: Operations, then the primary contact, then the company's phone or e-mail;
    - `identifyingCodes` and `taxLegalReferences` from `customer_identifiers`.
  - The mapping is `lib/dcsa/parties.js` `dcsaPartyCodes(identifiers, countryIso2)`, now shared with the House B/L
    (`lib/house-bl.js`):
    - LEI → GLEIF, DUNS → DNB, FMC → FMC, DID → W3C;
    - eBL platform ids;
    - tax types VAT, EORI, TIN ("Tax ID" too), EIN, GST, CNPJ, USCI.
  - The booking's shipper is the NVOCC's own profile when one handles the shipment.
  - A profile with no address sends none, and nothing is refused: DCSA asks only for the name, and a carrier's door still
    refuses through `doorMissing` (§8.55). At a door, the door's details win (they are merged last).
- **Point 2, FAK.** A shipment whose commodity is FAK (`ctx.FAK_COMMODITY`, 9999) sends its containers' cargo descriptions
  as `commodityType`: each once, joined with "; ", up to 550 characters. FAK stays the shipment's commodity for the contract.
  Any other commodity goes by its description, as before.
- **Point 3, our reference.** `references: [{ type: "CR", value: <shipment id> }]`. CR (the customer's reference) is the
  DCSA type for the booking party's own number.
- **Point 4, the booking agent.**
  - The agent's contact is its legal entity's e-mail or phone, else the export office's mail address
    (`office_mail_settings.from_address`).
  - Two gaps don't stop the request: no account number for the export office's legal entity at the carrier (Master Data →
    Carriers → Our account numbers), and no contact for the agent. The request goes, and the send answers
    `bookingWarnings` plus a `warning` ("Sent, but the carrier may ask about it: …"), which Details shows as a warning
    toast.
- **Point 5, the transport document and loading** (`lib/booking-request-options.js`).
  - **Storage:** `shipments.booking_request_options`, JSON text; NULL means nothing stated.
  - **Routes:** GET and PUT `/api/shipments/:id/booking-request-options`.
    - Editing follows `ctx.officeSplit.mayEdit`: the export side's OCC/BK, admins and operators.
    - A PUT changes only the fields it carries.
    - A change is logged as FIELD_UPDATED `booking_request_options`.
  - **Fields, and what each becomes in the request:**
    - `transportDocumentType` BOL or SWB → `transportDocumentTypeCode`;
    - `numberOfDocuments` 1–99 → `requestedNumberOfTransportDocuments` (how many B/Ls, not how many originals);
    - `placeOfIssue`, a UN/LOCODE → `placeOfBLIssue.UNLocationCode`, or a country code → `placeOfBLIssue.countryCode`;
    - `partialLoad` true, false or null → `isPartialLoadAllowed`;
    - `customsReferences`, up to 10 of { type up to 50 characters, countryCode, values up to 35 characters each } →
      `customsReferences`.
  - **Sending:** only what is stated goes (`dcsaFields`), merged into the request as `p.requestOptionFields`.
  - **The screen:** `TransportDocumentCard.jsx`, a FoldSection "Transport document and loading" on Carrier Booking →
    Details, with its own pill, "Transport document".
    - A choice saves on click, a typed field on blur.
    - The request's own JSON shows under the fields.
- **Point 6**, the preview panel's title, was done in TKT-CJNFID (B4).
- **D1 TKT-ML3GRC**, option a, the one recommended in the ticket.
  - **Until `shipments.payment_terms` is saved,** `termsOf` (lib/payment-terms.js = src/utils/paymentTerms.js) works out
    the terms this way:
    - the ocean freight's term comes from Freight Terms: Collect or Payable at Destination → COL with the import office;
      anything else → PRE with the export office;
    - every other category comes from the Incoterm;
    - `followsIncoterm` is true only when the freight's two sources agree, and the view says `freightFromFreightTerms`;
    - empty Freight Terms keep the Incoterm's defaults.
  - **`activate`** (the booking request) saves the terms as shown: `{followsIncoterm:true}` when they equal the Incoterm's,
    else the categories as shown, with History "As shown".
  - **Before D1,** the request applied the Incoterm and overwrote Freight Terms: an FOB shipment with Freight Terms Prepaid
    went to the carrier as Collect.
  - **On screen:**
    - the payment terms card says "Not saved yet · freight from Freight Terms, the rest from FOB";
    - each row names its source (`cpi-source-<id>`);
    - the booking card shows a hint (`carrier-booking-freight-hint`) while the terms are unsaved.
  - **Consequence:** new shipments default Freight Terms to Prepaid (the schema default), so an untouched FOB shipment now
    books its freight Prepaid, where the send used to switch it to Collect. The user decided on 2026-11-20 not to correct
    the ~309 default-Prepaid shipments ("that's test data").
- **The House B/L panel's screens 1–4** (`HouseBlPanel.jsx`). The panel stays in the older Trade Horizon style the mockup
  was drawn in.
  - **Screen 1, the originals (M5, L1, H1, M6).**
    - A count pill shows how many are out, how many are back, and with whom; returned originals are listed.
    - "＋ Record originals returned" takes how many (at most the outstanding ones), from whom, the date and how, and calls
      `POST …/originals-returned`.
    - "Surrendered at origin" is disabled while originals are out, saying why (`house-bl-surrender-why`).
    - Void is disabled with `summary.voidBlock`'s reason (`house-bl-void-why`).
  - **Screen 2, the on-board notation (M4).** On an issued received-for-shipment paper B/L, the panel shows how many
    containers are aboard. Once all are, "Add on-board notation (date)" adds it, and the panel then shows both dates.
  - **Screen 3, House vs Master (M3).**
    - A card on the panel lists the differences per container (seals, weight, packages), or reads ✓ MATCHES.
    - The Master B/L card has one line with the same check (`mbl-house-check`, from `houseCheck`).
  - **Screen 4, the shipper's approval (L3) and clauses (L4).**
    - The clauses box takes up to 10 lines of up to 300 characters each, sent with the next draft or issue;
      `houseBlStatement` sends `clauses` only when there are some.
    - The approval box sends the draft to the shipper's e-mail and records the answer: approved, or changes asked.
    - Issuing an unapproved draft opens "Issue without the shipper's approval?" with Issue anyway: it warns and doesn't
      block.
  - L2 needed no screen. L5 (several House B/Ls under one Master) stays undone: it is consolidation/LCL.
- **Tests:**
  - **Backend:**
    - `tests/booking-request-parties.test.js` (30, new; TC-114) covers points 1–4, D1 and point 5, with every body checked
      by `validateOutbound`;
    - `tests/dcsa-booking-doors.test.js` has three assertions flipped, since a party now always carries its profile's
      details;
    - `tests/office-split.test.js` covers D1.
  - **Vitest:** `TransportDocumentCard.test.jsx` (5, new), `paymentTerms.parity.test.js` (the Freight Terms variants),
    `HouseBlPanel.test.jsx` (+6, screens 1–4).
  - **Cypress:**
    - `carrier-booking-folds.cy.js` covers the hint and the transport document (TC-115);
    - `house-bl.cy.js` hands the originals over, records them returned, then surrenders (TC-116).

**Pre-release audit (2026-11-24, epic TKT-T3QZ6Z, §11's audit log; the user: "Audit first").** One medium and four low
findings, all checked live on the CI replica (scratchpad `audit-0918.mjs`). The user: A "Follow the Incoterm", B–E "Fix all
before release".
- **A TKT-TY4AOH (medium): Freight Terms follows the Incoterm until someone picks it.** Since D1 the ocean freight follows
  Freight Terms until the payment terms are saved, and Freight Terms defaulted to Prepaid whatever the Incoterm, so an
  untouched FOB shipment booked its freight Prepaid.
  - **The rule** (`lib/payment-terms.js` = `src/utils/paymentTerms.js`, parity-tested):
    - `incotermFreightTerms(incoterm)`: E and F terms Collect, C and D terms (and none) Prepaid, from the Incoterm's
      freight default;
    - `followFreightTerms(current, before, after)`: a value nobody picked (empty, or what the old Incoterm implied)
      follows the new Incoterm; any other value was someone's choice and stays (the principal's rule).
  - **Where it applies:**
    - POST /api/shipments and /api/quotes: none sent → the implied value;
    - PUT /api/shipments: sent back unchanged or not sent, while the payment terms aren't saved (saved terms keep
      Freight Terms in step themselves, `syncFreightTerms`);
    - PUT /api/quotes;
    - the New/Edit Shipment form (only while the shipment's terms are unsaved) and the quote form.
  - Existing shipments are untouched: the user's database has 315 E/F-Incoterm shipments with unsaved terms and Prepaid,
    which the user called test data on 2026-11-20.
- **B TKT-FXZUWR (low): a booking request refused before it goes saves nothing.**
  - `routes/edi.js` saved the payment terms (`officeSplit.activate`) before the request's own checks: dangerous
    goods, the carrier's door, Booking 2.0 validation. A refused send therefore split the shipment, and History said
    "The booking went to the carrier". This was pre-existing since v0.91.15.
  - The request is now built with the terms as shown (`dcsaBookingExtras` uses `termsOf` whether saved or not, which
    since D1 is exactly what `activate` saves). The terms are saved only after every check has passed, just before the
    request is recorded and sent.
- **C TKT-W29BNX (low): a locked shipment's cards are read-only.** `officeSplit.mayEdit` answers false on a Completed
  or Cancelled shipment (`ctx.LOCKED_SHIPMENT_STATUSES`). So GET …/payment-terms and GET …/booking-request-options answer
  `canEdit: false`, where the cards used to offer a save that `shipmentStatusLock` refused (409).
- **D TKT-UKAFDT (low): Freight Terms takes only Prepaid, Collect or Payable at Destination.**
  - `freightTermsValue` ignores case and spacing.
  - A changed value off the list is refused (400) on shipments and quotes. An empty value becomes the implied one. A
    stored older value sent back unchanged still saves.
  - Every reader uses `freightTermOf`:
    - the booking (`dcsa-bkg-v2.js`, `routes/edi.js`);
    - Shipping Instructions (`dcsa-ebl-v3.js`, `routes/shipping-instructions.js`);
    - the House B/L (`lib/house-bl.js`);
    - carrier invoices;
    - the PUT's freight sync;
    - BL01 (`documentBuilders.js`).
    One unanchored copy had read "Freight Collect" differently.
  - No off-list value is in use on the user's database (489 Prepaid, 11 Collect).
- **E TKT-EYDOU0 (low): after the booking went, the transport document says so.** Once the booking is awaiting the
  carrier's answer or confirmed (`sentToCarrier`), the status reads "… STATED · GOES WITH THE NEXT UPDATE". A save then
  points to Booking & Review → Send update to carrier, which rebuilds the request. This is text only, with no layout
  change.
- **Sound:**
  - party details in remote customer mode;
  - no key collisions in the booking body;
  - clauses cleared when none are sent;
  - the transport document route scope-, side- and lock-guarded on the server, validated, logged;
  - the leading-zeros twin only for a spreadsheet re-save.
- **Tests:**
  - `tests/release-audit-0918.test.js` (24, new, in the chain; TC-117): A on shipments and quotes, picked values
    kept, saved terms still synced; D; B (a refused DG send saves nothing, then the fixed send saves them as shown); C;
  - `paymentTerms.parity.test.js`: the new rules;
  - `TransportDocumentCard.test.jsx`: E.

### 8.59 The carrier booking fixes and the send audit (2026-11-24)

The user (2026-11-24), after the Carrier Booking Gap Review (Claude Doc 9uNbfLFpYh2t92LxDUjNSn, 22 tickets under the
booking audit epic TKT-K7ICYT): "fix all high priority bugs, then audit and make sure that we're sending the correct data",
and "also adapt the message simulator to the bug fixes". The five High bugs are B1, B2, B3, L1 and L2 (R1 is a High
story, not done). The screens they change are drawn in mockup https://claude.ai/code/artifact/4623b3c4-3991-4c79-a3d2-c6c860be50cb
and wait for the user; everything below is the server side, built and tested.

- **B1 + B4, reefers** (TKT-E3DBCA, TKT-84FLHM; `routes/edi.js` `equipmentLineOf`).
  - A reefer is told by its ISO 6346 code (type group R: 22R1, 42R1, 45R1, L5R1), not CargoDesk's type `RF`: a 40' high-cube
    reefer (`RH`, 45R1) used to go with no `activeReeferSettings`.
  - One equipment line per ISO code **and set point** (`line` = `45R1@-18`): two set points on one code used to go as one
    line at the first temperature. The adapter takes `eq.setTemperatureC` from its line; a payload without lines keeps the
    old first-per-type fallback.
  - A reefer with no set point goes without one, never made up, with a `bookingWarnings` line.
- **B2, the sea ports** (TKT-IP745Z; `lib/sea-route.js`).
  - `shipments.pol` / `pod` are the route's first and last leg (`syncShipmentFromLegs`), so a Pick-up leg sent the pick-up
    town (ESHOS) as the port of loading. `seaRoute(legs, shipment)` gives the first SEA leg's POL, the last SEA leg's POD
    and the first sea-going vessel (same sea-leg test as `syncShipmentFromLegs` and `carrierOffices.portsOf`).
  - The booking request and its summary (Requested vs Carrier reads it), and the Transport document card's "port of loading"
    shortcut, use it.
- **B3, dangerous goods facts** (TKT-L1QKHY; `lib/dangerous-goods.js`, `containers.dg_details`).
  - The nine yes/no facts DCSA Booking 2.0 requires (`isMarinePollutant` … `isReportableQuantity`) went as `false`. Each is
    now stated per container (true / false / null = not stated), with packing group, flash point (°C, as `limits`), EmS,
    subsidiary risks, technical name and the competent authority's approval.
  - `POST/PUT` containers take `dgDetails`: only the fields sent change; a save without it keeps the stored facts (the Cargo
    form saves whole rows); a container that isn't DG states none. Validation in words (`normalize`). History logs
    `dg_details` as one line (`summary`).
  - The booking request and Send update are **refused** while one of the nine isn't stated, naming the container and the
    facts (`missingFacts`, in `dgMissing`); the shipper's emergency contact is asked for whenever the shipment has DG, even
    while every DG container still has gaps (it used to be asked only once one passed). What a class normally needs and
    doesn't have is a warning, never a refusal (`warnings`: flash point for class 3, technical name for N.O.S., packing group
    for 3, 4.x, 5.1, 6.1, 8, the approval reference).
  - The House B/L (`lib/house-bl.js` `dgOf`) carries the stated facts too. The container form's fields are mockup screen 1.
- **L1, a carrier's change to a confirmed booking** (TKT-TKU0KA; `routes/edi.js` `carrierChangedConfirmation`,
  `lib/carrier-confirmation.js` `confirmationDiff`).
  - A roll, a vessel swap or new dates arrive with the same three DCSA states, where `applyCarrierState` used to stop. Now,
    for a Confirmed booking, the booking as the carrier holds it (a poll's GET, a notification's `data.booking`, else a GET)
    is compared with `carrier_bookings.carrier_confirmation`: the main leg's vessel and voyage, first departure, last arrival,
    ports, legs, confirmed equipment and cut-offs.
  - A difference is recorded once: an inbound message with status `changed_by_carrier` and the `changes`, the new
    confirmation kept, `CARRIER_BOOKING_CHANGED` in History, the empty cut-offs filled, the open escalation told
    (`onCarrierState`). A poll that finds the same booking records nothing.
  - What counts (`changed_fields`, so "Confirmed with changes", Requested vs Carrier and the Escalate trigger) is the
    difference from the request under App Settings' change rules; after someone accepted an earlier version, the difference
    from that version under the same rules. Then the export side gets a task.
  - Not a booking state of its own and not a Reports → Carrier Responses decision (that counts the answer to the request).
- **L2, update or amendment required** (TKT-EWWKTC).
  - The carrier's feedbacks (severity, code, message; up to 10) are kept with the three states in `carrier_bookings.carrier_state`,
    so the screen can quote them (mockup screen 2). The inbound message keeps them as before.
  - PENDING_UPDATE / PENDING_AMENDMENT open a task quoting them; Send update closes it.
  - An update the carrier asked for (PENDING_UPDATE) clears `decided_at` and sets `requested_at` to the send: the no-answer
    time runs again (it used to stop for good).
- **The export side's task** (L1, L2; `ctx.carrierTasks` { open, close }). A High Kanban task on the shipment through
  `ensureOpsTicket`, like the Master B/L draft review: `carrier_booking_update_required` or `carrier_booking_changed`, source
  `<booking id>/<message id>`, one open per booking (`carrier_bookings.carrier_task`). Closed with a line saying why when:
  the carrier answers anything else; an update or amendment is sent; the carrier's version is accepted
  (`acceptCarrierChanges`); a `changed` escalation is created; the cancellation goes; a new request is sent.
- **The demo carrier** (`lib/dcsa-simulator/index.js`; Test Tools → DCSA Carrier).
  - `rollOver` ("Roll to the next sailing", `src/utils/dcsaCodes.js` CARRIER_ACTIONS): on a CONFIRMED booking with no
    amendment or cancellation waiting, the main leg to the next demo vessel and voyage, every date and cut-off a week later;
    each roll moves on from the last.
  - `deskCheck`: what its booking desk finds missing in the request it holds (a reefer line with no set point and not
    non-operating, a DG entry without the packing group or flash point its class needs). "Ask for an update" and "Ask for an
    amendment" send it when Test Tools gives no message; a roll says which sailing had no space.
- **The send audit** (every message to a carrier, field by field, after the fixes):
  - **Booking commodities per line:** each equipment line carries its own containers' HS codes and, on a FAK shipment, their
    own cargo descriptions (`commodityByLine`); every line used to carry every container's (7 shipments in the user's data).
  - **Booking and SI document type:** `lib/booking-request-options.js` `documentTypeConflict`: a booking stating a sea
    waybill while the Master B/L release type says otherwise (or the reverse) is refused, the booking and the SI alike;
    `siDocumentType`: the SI asks for the release type's document, else the booking's, else a B/L (it defaulted to a B/L
    whatever the booking asked).
  - **Shipping Instructions:** no `dangerousGoods` at all. The shipper's side of SI 3.0.3 (`OuterPackagingShipper`) defines
    none (only the carrier's transport document has them), so a complete DG container made `validateOutbound` refuse the
    whole instructions. The payable-at fallback uses the sea ports.
  - **VGM:** `vesselVoyageDetails` is the first sea-going vessel and voyage and the sea ports (the spec's words), not the main
    vessel and the route's ends (13 transshipments in the user's data); the responsible party is the NVOCC when one handles
    the shipment, as the booking and SI name it. VG01 prints the vessel and port as declared (`mapVgmDeclaration`).
  - **House B/L:** ports and payable-at from the sea legs; no `serviceContractReference`: that is CargoDesk's contract with
    the ocean carrier, not the customer's (205 issued House B/Ls in the user's data carried it).
  - **Master B/L check:** the carrier's draft is compared with the sea ports and every sea leg's vessel in order, as its
    `vesselVoyages` list them (it compared the route's ends and the main vessel, so a pick-up leg or a feeder read as a change).
  - **Printed documents:** `GET /api/shipments/:id` gives `seaPol/seaPod` (+ names); every "Port of Loading / Discharge"
    in `src/utils/documentBuilders.js` prints them (`polOf/podOf`), so BL01 agrees with the eBL House B/L.
- **Second round (2026-11-24/25).** The user: "you have my ok for the new artefact items", the rest of "Carrier messages
  that get lost" (L3–L5) too, and "when the forwarder is booking with carrier's haulage, the address for the goods pick up
  is transmitted in the carrier booking".
  - **The approved screens (mockup version 1):**
    - `src/components/shared/DgFactsPanel.jsx` in the container form's Dangerous Goods section. It holds packing group, flash
      point, EmS, subsidiary risk and the technical name (shown for an N.O.S. entry). Each of the nine facts is Not stated / Yes /
      No, and the approval reference appears when approval is required. The last line says what the booking request would do.
      The rules come from `src/utils/dangerousGoods.js`, the browser copy of `lib/dangerous-goods.js`, kept equal by
      `dangerousGoods.parity.test.js`.
    - The form's reefer test is the ISO code too: type `RH` used to hide the set temperature and save it as null.
    - The Booking & Review banner is now `src/utils/bookingBanner.js`. It covers update or amendment required (the carrier's
      words quoted, the gradient action, the task line) and a change after confirmation, until someone accepts it.
      `mapCarrierBooking` gives it `withChanges`, `changesAcceptedAt` and `carrierTask`. Version 1 drew the action as "Go to
      Details → Send update"; Send update to carrier is on Booking & Review itself, so the action sends the update from there
      (2026-11-25), and the task's text says Booking & Review.
    - Test Tools → DCSA Carrier has a "What the carrier received" card (`heldSummary`: places, equipment with set points and
      goods, DG facts, the desk check, `deskMissing` from `list()`). Its list rows show the ports the carrier holds.
    - DG01 prints each container's UN number, name, packing group, subsidiary risk, flash point, EmS and the facts stated yes
      (MARINE POLLUTANT …). It printed "—" and "As per SDS". The weight column is named Gross Weight, which it is.
  - **P1, the carrier's pick-up place** (`lib/booking-doors.js` `carrierPlaceLegs`, `placeLocation`). A Carrier's Haulage
    Pick-up leg from a Terminal, Container Yard or CFS now goes as the place of receipt (PRE: its UN/LOCODE and name), and a
    Delivery leg to one as the place of delivery (PDE). Receipt and delivery stay CY. It used to send nothing (16 of 29 such
    legs in the user's data).
  - **P2, a door elsewhere** (`doorPlaceCheck`). A door leg whose country differs from the address sent, or whose town
    (the port registry's name) doesn't match the profile's city, was a `bookingWarnings` line while a different pick-up
    address couldn't be named. Round 3 changes it (below).
  - **L3, changed since sent** (`routes/edi.js` `bookingDrift`, `carrier_bookings.drift`).
    - The request as it would be built now is compared key by key with the one the carrier holds (the latest request,
      update or amendment not withdrawn or declined), named by area (`DRIFT_AREAS`), with what was sent and what is there now
      for equipment, places and sailing. `blockedBy` lists what Send update would refuse for.
    - It is checked by `GET …/carrier-booking/drift` and by a 30-minute sweep over open bookings (`POST
      /api/carrier-bookings/drift-sweep`). It is cleared by a new request, an update and a withdrawal.
    - The Shipments list rows carry `bookingChangedSinceSent`. Its screens: third round below.
  - **L5, withdraw an amendment** (`POST …/carrier-booking/withdraw-amendment`, adapter `cancelAmendment`).
    - It sends PATCH `amendedBookingStatus: AMENDMENT_CANCELLED` under the carrier's booking number, only while
      AMENDMENT_RECEIVED. The amendment's message is marked `withdrawn`, the withdrawal is logged
      (`booking_amendment_cancellation`, History `CARRIER_AMENDMENT_WITHDRAWN`), and the booking stays confirmed.
    - An amendment the carrier declines is marked `declined`, so Requested vs Carrier and L3 go back to the request before it.
    - The demo carrier keeps the booking before an amendment (`dcsa_sim_bookings.prev_request_json`) and restores it on a
      withdrawal or a decline. Its button: third round below.
  - **A10, the booking's reference at the carrier** (`carrierRefOf`).
    - Once confirmed, the carrier's booking number (`booking_ref`) is the path reference for GET, PUT and a cancellation
      request. A request not yet confirmed is withdrawn under its request reference. DCSA: `bookingReference` is the request
      reference only "in case no carrierBookingReference has yet been appointed", and a cancellation request or an
      amendment's withdrawal MUST name the booking number.
    - Every call used the request reference. The demo carrier accepted it; a real one answers 404. The demo carrier now
      refuses the wrong one, as the spec says.
  - **L4** (a partial confirmation) waited for the user's call (mockup version 2, question 9).
- **Third round (2026-11-25).** The user approved mockup version 2 ("I like the proposals, go with them"): Q7 the L3 screens,
  Q8 the L5 button, Q9 option A for L4, Q10 option A for P2.
  - **L3 screens.** Carrier Booking → Details opens with a "Changed since {carrier} got it" card (`carrier-booking-drift`):
    each area, what the carrier holds and what the shipment says now (equipment lines with set points and weights, places,
    sailing), what Send update would be refused for, and Send update to carrier. The Shipments list's Booking cell has an
    amber line naming the areas (`booking-cell-<id>-drift`).
  - **L5 screen.** While an amendment waits (AMENDMENT_RECEIVED), the Booking & Review banner says so and offers "Withdraw
    the amendment", with a reason kept in History.
  - **L4, option A.** `partialConfirmation(dcsa)` (`lib/carrier-confirmation.js`) compares `confirmedEquipments` with
    `requestedEquipments` per ISO code; `carrier_bookings.confirmed_teu` keeps the TEU the carrier confirmed (NULL = all of
    it), written wherever the carrier's confirmation is kept and reset by a new request. The booking stays Confirmed; the
    banner says what the carrier took. Space counts the smaller of the containers' TEU and `confirmed_teu`
    (`loadTeuBuckets`, `recomputeSpaceBadge`, the Dashboard's `bookingConfirmedTeu`); a change of it recomputes the pool.
    The demo carrier's "Confirm in part" (`confirmPartially`) leaves one unit out (needs two or more).
  - **P2, option A.** `shipment_legs.pol_customer_id/_name` ("Pick up at", a Carrier's Haulage Pick-up leg from a Door) and
    `pod_customer_id/_name` ("Deliver at", a Delivery leg to a Door): any customer profile, kept only on such a leg
    (`legValues`; a save without the field keeps it). `dcsaBookingExtras` uses that customer for the door's location (name,
    address, UN/LOCODE) and the positioning; the shipper or consignee party keeps its own details (`detailsOnParty` false).
    DCSA Booking 2.0 has no contact on a place, so the door's contact isn't sent; a warning says when the party has none.
    A door whose country differs from the address sent is now refused (`doorMissing`, pointing to "Pick up at"); another
    town stays a warning. The leg editor shows the picker under the leg (`DoorCustomerLine`, ShipmentFormPage.jsx), the
    route view names the door, BR01 titles it and marks its contact as not in the DCSA message, and the QA export carries
    the customer. `CustomerCombobox` lists are portaled to `<body>` now (it sits in a glass card there).
- **Fourth round, F1–F5 (2026-11-25, the user: "F1-F5 are next").** The gap review's DCSA fields the booking didn't send,
  checked one by one against Booking 2.0.4 and against what CargoDesk holds. What it already holds now goes, with no screen
  (`dcsaBookingExtras` → `buildBookingRequest`); what needs a place to type it is drawn in mockup 4623b3c4 version 3
  (questions 11–16) and waits for the user.
  - **F1, other parties:** `documentParties.other` with N1 = the shipment's notify party, N2 = its Also Notify Party, NAC =
    the named account of the Central contract the booking names, each with its customer profile's address, contact and codes.
    The gap review read the service contract owner as the named account; DCSA defines it as "the party signing the service
    contract with the carrier", so it isn't sent until the user decides who that is (question 15). PO references and
    `issueTo` wait for screens.
  - **F2:** `requestedPreCarriageModeOfTransport` / `requestedOnCarriageModeOfTransport` from the carrier's haulage legs'
    Movement by (Truck/Rail/Barge → TRUCK/RAIL/BARGE; merchant's haulage sends none); `expectedDepartureFromPlaceOfReceiptDate`
    = the carrier's Pick-up leg's date when a place of receipt goes (door or inland); `routingReference` from the saved sailing
    (`shipment_schedules.routing_reference`, kept by `POST …/schedules` from the Commercial Schedules result). The inland place
    of receipt was P1. The arrival window waits for a screen.
  - **F5:** each equipment line's commodity carries `cargoGrossVolume` (its containers' cbm), `extendedHSCodes` (6–12 digits) with
    the deprecated `HSCodes` (≤ 10 digits) beside it for a carrier on an earlier 2.0 release (the spec: with both,
    extendedHSCodes wins; the request sent only the deprecated one), Schedule B numbers as `extendedNationalCommodityCodes`
    (SCHEDULE_B, US) and `exportLicense` from the packages' AES licence type (License Required → required, with its number;
    NLR or an exception → not required; two numbers on one line → the first, with a warning). The SI 3.0 has only `HSCodes`.
    Left out on purpose (question 16): net weight and volume, the universal references, the booking channel reference.
  - **F3, F4** (shipper-owned containers, substitution, non-operating reefers, the empty pick-up, the reefer settings) are all
    screens: mockup version 3.
  - **"Changed since sent" and CargoDesk's own changes (`REQUEST_FORMAT`).** Every request, update and amendment records the
    version of the message it was built with (`parsed_payload.requestFormat`, 2). For an older one, the first check keeps
    today's build as `carrier_bookings.drift_baseline`; the fields that format reshaped (`FORMAT_KEYS`) are compared with it,
    every other field with what was sent. On a copy of the user's data: all 193 comparable open bookings would have shown a
    change from the format alone (parties, equipment lines, payment terms, references); with the baseline none does, and the
    12 whose sailing or contract really changed still show. Raise `REQUEST_FORMAT` and list the reshaped fields whenever the
    built request changes shape.
- **Fifth round, F1–F4's screens (2026-11-25, the user: "for as long as the integration and changes respect the DCSA
  standardization 100%, go ahead"; mockup 4623b3c4 version 3, questions 11–16 as recommended).** Each field was checked against
  the vendored specs, the prose Conditions included, and the checks that can't live in the schema were added to
  `bookingConditionProblems` (the last gate before any send).
  - **The container (F3/F4).** `containers.is_shipper_owned` + `tare_weight_kg`, `is_non_operating_reefer`, `reefer_settings`
    (`lib/reefer-settings.js`, browser copy `src/utils/reeferSettings.js`, parity test). `equipmentLineOf` puts a shipper-owned
    container on a line of its own (`equipmentReferences` = its number, `tareWeight`, `isShipperOwned`), a non-operating reefer on
    its own (`isNonOperatingReefer: true`, no `activeReeferSettings`: "only applicable when isNonOperatingReefer is set to
    false"), and reefers with other settings apart (one setting per requested equipment). An operating reefer states
    `isNonOperatingReefer: false`. Refused before sending (`equipmentMissing`): a SOC without its tare ("in case of SOC this is a
    required property"), and settings without a set point (Booking 2.0.4's `ActiveReeferSettings` requires
    `temperatureSetpoint` and its unit; dropping the settings silently was the alternative). Ticked settings go as true, unticked
    ones aren't sent (question 11). The SI names a SOC by its `equipment` (ISO code, tare); the House B/L (eBL 3.0
    `TransportDocument`) carries SOC, non-operating and the settings eBL 3.0 defines (it has no `isPreCoolingRequired` or
    `isGeneratorSetRequired`: `dcsaFields(…, { standard: "ebl" })`); the VGM says `isShipperOwned` with `tareWeight`. Screens:
    Cargo → container: "Whose container" (Carrier's / Shipper-owned) with the tare, "Reefer: Operating / Non-operating (as a dry
    box)", `ReeferSettingsPanel.jsx`.
  - **The empty pick-up (F3, question 14: derived).** `originEmptyContainerPickup` (not the deprecated `emptyContainerPickup`) per
    equipment line from the Pickup service's EMPTY_PICKUP stop: its depot as a `facility` (SMDG or BIC code) with its
    UN/LOCODE and name, and the earliest planned time in the depot's zone; only when every container of the line has the same
    depot.
  - **Booking request options (F1–F3, question 13).** `equipmentSubstitution` → `isEquipmentSubstitutionAllowed`;
    `arrivalFrom/To` → `expectedArrivalAtPlaceOfDeliveryStartDate/EndDate`, never with a `routingReference` ("MUST not be
    provided", a warning says so); `purchaseOrders` → the shipper's and the consignee's `purchaseOrderReferences`;
    `eblPlatform` + `eblPlatformId` → the SI only: `isElectronic: true`, `documentParties.issueTo { partyName: our legal entity,
    sendToPlatform, identifyingCodes: [{ codeListProvider: platform, partyCode: our id }] }` (SI 3.0 requires one code) and at
    most one original. Booking 2.0.4 has no `isElectronic`, so `sendToPlatform` ("only applicable when isElectronic=true") is
    never in a booking: the booking's `issueTo` names us only, with a bill of lading. A platform change needs its own id; ESSD
    (deprecated) isn't offered. Platforms, carriage modes, air exchange units and facility code lists are in `lib/dcsa/codes.js`
    (`EBL_SEND_TO_PLATFORM`, `CARRIAGE_MODE`, `AIR_EXCHANGE_UNIT`, `FACILITY_CODE_LIST`), checked against the specs by
    `tests/dcsa-standards.test.js`. The card on Carrier Booking → Details shows what goes to the parties and to the SI.
  - **The service contract owner (F1, question 15: B).** `contracts.signed_by_branch_id/_name` ("Signed by" on the contract form,
    a legal entity checked by the monolith in both contract modes). A Central contract's owner: the signer, else the booking
    agent's legal entity; a Customer Own contract's: the principal. Only beside a `serviceContractReference`.
  - **Left out (question 16):** net weight and volume, the universal references, the booking channel reference.
  - **`REQUEST_FORMAT` 3** (`FORMAT_KEYS[3]`: `documentParties`, `requestedEquipments`): the owner, `issueTo` and
    `isNonOperatingReefer: false` now go on bookings that didn't change.
- **Known gaps left:** the demo carrier's Master B/L has no dangerous goods (it can't tie the booking's DG lines to
  container numbers); R1 credentials; the Medium/Low tickets.
- **Tests:** `tests/carrier-booking-fixes.test.js` (new, in the chain): B1/B4, B2, B3, L1, L2, the send audit, P1, P2
  (refused, then sent with "Pick up at"), L4 (confirmed in part); updated `carrier-booking.test.js` (the paint states its
  facts), `release-audit-0918.test.js`, `house-bl-content.test.js` (sea ports, no contract), `src/utils/houseBlPrint.test.js`
  (printed sea ports). `cypress/e2e/carrier-booking-fixes.cy.js`: the DG facts, what the carrier received, the banner's
  update, the roll, L4, L3, L5, the P2 picker, and F1–F4's screens (the container form, the Details card, "Signed by").
  `tests/booking-request-fields.test.js` (new, in the chain): F1, F2, F5 and the request's format, with a shipment that has none
  of them sending none. `tests/booking-request-equipment.test.js` (new, in the chain): F1–F4's screens' fields end to end (SOC,
  non-operating, settings, substitution, arrival window and routing reference, POs, the empty pick-up, "Signed by", the SI's
  eBL, the VGM's SOC), every body validated against Booking 2.0.4 / eBL 3.0.3 / VGM 1.0. `src/utils/reeferSettings.parity.test.js`.

### 8.60 The CarrierBooking API Hub and the CMA CGM connector (2026-11-27, epic TKT-88BNTD)

- **Why.** The research document "CMA CGM vs DCSA Booking Request" (Claude Doc https://claude.ai/artifact/HAv1rXfpxuTUpDXwSeEzhq, offline
  copy `documentation/cma-vs-dcsa-booking-request.html`) found CMA CGM's Booking Request API (1.12.0) is CMA's own model, not DCSA. The
  user took its recommendations on 2026-11-27 ("let's go with your recommendations"): questions 2–6 and 8–10 as recommended; 1 (CMA
  access) and 7 (Hapag-Lloyd / Maersk specs) stay theirs. Until CMA access exists the connector is tested against a demo CMA CGM.
- **The rule.** DCSA Booking 2.0.4 stays the one canonical booking: built, validated (`validateOutbound`) and checked against its
  Conditions for every carrier, as before. A carrier with its own API gets a **connector** (an adapter with `prepareBooking`) that
  maps it, plus a namespaced, versioned **extension** for what DCSA can't say, kept beside the body, never inside it. The booking's
  state stays in DCSA terms whatever the carrier answered. Connectors are per carrier AND capability: CMA's booking is its own
  model, its B/L draft, eBL, T&T and schedules are DCSA. Inside the monolith, behind `lib/carrier-integrations/registry.js`
  (question 6; the microservices roadmap is complete).
- **Sign-in (H2, closes the gap review's R1).** `lib/carrier-integrations/auth.js`: `configOf(row)` (the one place a connection's
  config is built: server.js `carrierIntegrationFor`, routes/carrier-webhooks.js, the DCSA simulator) and `authHeaders(config,
  { scope, apiKey })`. `carrier_integrations.auth_type` `header` (one fixed header, as before) or `oauth2` (client credentials:
  `token_url` https or a local http address, `client_id`, `client_secret`, `oauth_scopes`, `oauth_client_auth` basic | post) and
  `api_key_header` + `api_key`. Tokens kept per connection and scope until a minute before they expire; a concurrent call shares
  the fetch; a save or delete forgets them. Secrets write-only (`hasClientSecret`, `hasApiKey`). `dcsaCall` and the demo spot
  adapter use it, so a Hapag-Lloyd OAuth2 connection needs nothing else. `POST /api/carrier-integrations/:id/test-sign-in`.
- **Extensions (H1).** `lib/carrier-integrations/extensions.js`: `registerExtension({ name: "<carrier>.<api>.v<N>", booking, container,
  labels })` refuses a schema with an open object; `validatePart(name, part, value)` (a field it doesn't define is refused, by its
  label); stored in `shipments.carrier_extensions` / `containers.carrier_extensions` (JSON by extension name; business values only:
  codes a connector can look up never go in). `routes/carrier-extensions.js`: `GET/PUT /api/shipments/:id/carrier-extensions` (the
  view says which connector, the extension's schema, each container's values, the partner code default; edits as for the booking's
  other fields, `officeSplit.mayEdit`; locked with the shipment; logged in History).
- **Kept twice.** `edi_messages.raw_payload` stays the canonical DCSA message; `carrier_payload` + `carrier_format` hold what a carrier
  with its own API received or answered (`{ method, path, query, body }` out; its answer in). `mapEdiMessage` exposes both.
- **The hub in routes/edi.js.** `hubInputFor(shipment, adapter, requestPayload)`: the extension's stored values, each container under
  the DCSA equipment line it falls in (counted from 1 in `requestedEquipments` order, `equipmentLineOf`), the partner code of the
  customer we book for (`adapter.partnerIdType` on the principal, else the shipper) and `bookingForName`. `hubStatusFor(booking)`: what
  a connector with no notifications needs to read the state (the state kept, the request reference, what the carrier holds, an
  amendment not yet answered, a cancellation asked, the carrier's last query and body, the send time). Send, Send update and cancel
  call `prepareBooking` first (its `problems` refuse with 400 before anything is recorded; its `warnings` go to the screen as
  `carrierWarnings`); the poll, Check status and the comparison pass `{ status }` to `getBookingStatus`; `applyCarrierState` and the
  roll detection record `carrierRaw`. A connector's refusal in its answer (`result.rejected`) goes through `applyCarrierState` as
  REJECTED (source `answer`, message type `booking_answer`), escalation included. `GET /api/shipments/:id/carrier-booking/preview`
  runs the same checks without sending (the research document: "the operator sees the list before sending").
- **The CMA connector (H3–H5), `lib/carrier-integrations/cmacgm/`**, adapter key `cmacgm-bookingrequest-v1`:
  - `extension.js`, `cmacgm.bookingrequest.v1` v1: booking `behalfOf`; per container `imdgAmendment`, `dangerousGoods[{ unNumber,
    variation, comment }]`, `reefer { ventilatedOpenPercentage, comment }`, `emptyPickup { meanOfTransport, inlandOperatorName }`,
    `outOfGaugeDetails`. Value-added services and remarks left out (question 5).
  - `mapper.js` (pure): `lookupsNeeded`, `buildCmaBooking(dcsa, input, refs)` → `{ body, query, extension, warnings, problems }`.
    Haulage: SD → Carrier/Door (the door's address, the shipper's contact, the earliest positioning as `collectionDate`; a mode of
    truck, rail or barge required), a PRE away from a door → Carrier/Ramp, else Merchant/Port. Parties: SHP, CEE, N1 → NOT, N2 → NO2,
    our booking agent as 3BA; `behalfOf` required (question 4: CargoDesk books as a third party). One CMA cargo line per DCSA
    equipment line (the containers of a line must agree on their CMA values). CMA's rules: HZ1/HZ2 by construction, HZ3 (amendment,
    UN number, PSN, both weights), HZ4, SOC_ERR, EPU_ERR (empty pick-up only with merchant haulage: else dropped with a warning),
    reefer −40..30 °C, CO₂/O₂ ≤ 20 %, dehumidity ≥ 55 % (= DCSA's humidity set point, question 9), no CO₂/O₂ with open vents, open
    vents need the percentage (question 10). Every DCSA value CMA can't take is a warning, never sent.
  - `schema.js`: CargoDesk's own closed JSON Schema of the request it sends (CMA's OpenAPI files state no licence: not copied into this
    public repository); `tests/cmacgm-spec-drift.test.js` downloads CMA's current file and fails on a field gone, a changed type or a
    new required field (skipped offline).
  - `client.js`: each API under the gateway (`/shipping/bookingrequest/v1`, `/shipping/shipment/v3`, `/referential/location/v3`,
    `/referential/shipping/company/v1`, `/commercial/customer/partner/v1`), its scope or the KeyId key; look-ups cached 24 h:
    shipping company by SCAC, location by UN/LOCODE (more than one → refused, question 8), `behalfOf` checked against the customers
    we may book for. CMA's packaging list has no UN/ECE Rec 21 field: `goodsPackaging` is left out (optional).
  - `status.js` (pure): `GET /shipments/{ref}` → DCSA: 404 PRC_BKG = still received; Confirmed / Draft BL / Final BL issued =
    CONFIRMED; Cancelled = CANCELLED (we withdrew), CANCELLATION_CONFIRMED (we asked, confirmed), else REJECTED / DECLINED. No
    amendment status at CMA: AMENDMENT_RECEIVED until the shipment shows the amendment's containers (and voyage), then CONFIRMED.
    Journey legs → `transportPlan`, equipment → `confirmedEquipments`, so Requested vs Carrier, L1 and L4 work unchanged.
  - `index.js`: 201 → CMA's `bookingReference` as the request reference, its allocation check and messages as `carrierNotes`; 202 →
    `cma-ecr:<our reference>`, found later in the contract's bookings (`GET /agreements/{ref}/shipments`, scope
    `shipmentlist:read:be`); AC2/AC5/AC7 → rejected; cancel `PUT …/cancellation?reason=&behalfOf=`; no amendment withdrawal, no
    notifications (`verifyCallback` false).
- **The DG net weight.** CMA requires it (HZ3_ERR) and CargoDesk didn't record it: `netWeightKg` in `containers.dg_details`
  (`lib/dangerous-goods.js` = `src/utils/dangerousGoods.js`), sent as DCSA `netWeight` (Booking 2.0.4, SI/TD and eBL issuance 3.0.3
  all define it); the booking sums it across a line's containers only when every one states it.
- **The partner code (H6).** Customer identifier type "CMA CGM partner code" → `lib/dcsa/parties.js` identifyingCodes `{ ZZZ, "CMA CGM
  partner code" }`.
- **The demo CMA CGM (H7).** `lib/cma-simulator/` under `/cma-sim` (on wherever the DCSA demo carrier is): token service, booking
  requests, shipment API, the reference lists; CMA's documented rules checked on its own, not through the mapper; tables
  `cma_sim_bookings`, `cma_sim_config` (client credentials and key made once). `routes/cma-simulator.js`: Test Tools
  `GET /api/test-tools/cma-sim/status`, `POST|DELETE …/connect` (admin: the CMDU connection to the demo; never over a CMDU connection
  of its own), `GET …/bookings`, `POST …/bookings/:ref/confirm|cancel` (then polled at once, `ctx.pollCarrierBooking`),
  `POST …/next-answer`.
- **Screens (H8, built 2026-12-01, mockup https://claude.ai/code/artifact/77800e4c-c55a-49cf-96ad-cba0bcb859b2; the user's three
  answers "as recommended"):**
  - Master Data → Carrier Integrations in Trade Horizon Next (`src/pages/mdm/MdmCarrierIntegrationsPage.jsx`): the connector, the
    address, how CargoDesk signs in (one fixed header, or OAuth2 client credentials with Basic or the form body), an API key, "Used
    for" limited to what the connector can do (`GET /api/carrier-integrations/adapters/details`: carrierName, ownApi, capabilities,
    notifications; the CMA connector declares `capabilities: ["booking"]`), no webhook secret for a carrier with no notifications,
    Test sign-in, a Sign-in column. Secrets stay write-only.
  - Carrier Booking → Details: the "CMA CGM booking details" fold (`src/components/shared/CarrierExtensionFold.jsx`). Decision 1: per
    equipment line, as the request groups the containers (`GET …/carrier-extensions` now returns `lines`, from `ctx.bookingLinesFor`
    in routes/edi.js); one edit writes every container of the line. Decision 2: the empty pick-up's operator is the Pickup service's
    trucker (`vendor_name`) unless typed (`input.emptyPickupOperatorDefault` in the mapper); the empty's fields show only with
    merchant haulage at origin. The partner code: from the principal's (else the shipper's) identifiers, or typed for one booking,
    with "Add it to <customer>". Vents %, the IMDG amendment and DG notes, out-of-gauge sizes where they apply.
  - "Before you send" (`src/components/shared/BeforeYouSend.jsx`). Decision 3: always on the Details page beside Send Booking Request
    for a carrier with its own API (Send lives there); needed items (Send waits for none), what the carrier has no field for, what
    it may ask about, and the carrier's request beside the DCSA booking (the preview now returns `dcsaRequest`). After sending, the
    carrier's reference and first notes.
  - The DG facts panel takes the net weight; Customers → Identifiers lists "CMA CGM partner code"; Test Tools has a "Demo CMA CGM"
    tab (`src/pages/CmaCarrierPanel.jsx`: connect, the next answer, confirm, on another voyage, fewer containers, turn down); the
    message list switches between the DCSA message and what the carrier received (`EdiMessageList`). Test Tools and Carrier
    Integrations are Trade Horizon pages (App.jsx `horizonPage`).
- **Tests:** `tests/cmacgm-connector.test.js` (in the chain): the document's example field for field, CMA's rules, the status mapping,
  the extension schema, OAuth2 (Basic, form body, per scope, a refused client), and against the demo: refused until stated, the
  preview, sent and kept twice, received, confirmed, a roll, an amendment, a cancellation, AC5_ERR, the 202 path.
  `tests/cmacgm-spec-drift.test.js` (in the chain). `src/utils/dangerousGoods.parity.test.js` (the net weight).

### 8.61 Booking 2.0.4's state transition diagram, checked use case by use case (2026-12-01)

The user: "check this DCSA diagram and ensure that we have no gaps in the carrier booking process" (DCSA's Booking 2.0.4 State
Transition Diagram: 14 use cases; booking, amendment and cancellation states). Each use case against CargoDesk:

| UC | DCSA | CargoDesk |
|---|---|---|
| 1 | Submit booking request → RECEIVED | Send Booking Request (`validateOutbound` + Conditions first) |
| 2 | Carrier asks for an update → PENDING_UPDATE (from RECEIVED, UPDATE_RECEIVED, and again from PENDING_UPDATE) | Banner, High task, no-answer time again from the update (L2). **Fixed:** a second ask while still PENDING_UPDATE was dropped (no state change) |
| 3 | Submit updated request (PUT) from RECEIVED, PENDING_UPDATE, UPDATE_RECEIVED → UPDATE_RECEIVED | Send update to carrier on a Pending booking |
| 4 | Reject → REJECTED | Rejected, space freed, escalation |
| 5 | Confirm → CONFIRMED (also again from CONFIRMED, with changes) | Confirmed, booking number, space, milestone, Requested vs Carrier; a re-confirmation that moves the booking = the carrier's change (L1) |
| 6 | Carrier asks to amend → PENDING_AMENDMENT (again from PENDING_AMENDMENT) | As UC2 (L2). **Fixed:** the repeated ask |
| 7 | Amendment (shipper, consignee or endorsee) → AMENDMENT_RECEIVED; a new one replaces a waiting one (the PUT's "co-exist until a new amendment") | Send update to carrier on a Confirmed booking, export side. **Fixed:** note (*), only while the Master B/L is DRAFT, ISSUED or PENDING_SURRENDER_FOR_AMENDMENT (`AMENDABLE_TD`). **Not now (the user, 2026-12-01):** the consignee or endorsee (the import side) can't amend; long run, TKT-0CMWR9 |
| 8 | Process amendment → AMENDMENT_CONFIRMED (replaces the booking) / AMENDMENT_DECLINED | Confirmed: the comparison, drift and space follow the amendment; declined: the amendment message marked declined, the carrier holds the request before it |
| 9 | Cancel amendment → AMENDMENT_CANCELLED | Withdraw the amendment (L5), export side |
| 10 | Decline → DECLINED, with AMENDMENT_DECLINED when an amendment waits | Rejected, space freed, escalation. **Fixed:** with an amendment waiting the booking stayed Confirmed (only one changed state was read) |
| 11 | Shipper cancels the request → CANCELLED | Cancel before confirmation: cancelled at once |
| 12 | Completed → COMPLETED (only when the TD is surrendered for delivery, or an issued sea waybill) | **Fixed:** closed: Send update and Cancel refused (409, saying why), the 15-minute poll stops. **Not done:** a real carrier's COMPLETED isn't checked against the Master B/L's state |
| 13 | Shipper cancels a confirmed booking → CANCELLATION_RECEIVED | Cancel on a Confirmed booking: waits for the carrier. **Fixed:** an update or amendment while it waits is refused |
| 14 | Process cancellation → CANCELLATION_CONFIRMED + CANCELLED + AMENDMENT_CANCELLED / CANCELLATION_DECLINED | Cancelled (spot fee if any) / stays Confirmed, can be asked again |

- **`applyCarrierState` (routes/edi.js).** The status follows every state that changed: REJECTED/DECLINED → Rejected, CANCELLED or
  CANCELLATION_CONFIRMED → Cancelled, CONFIRMED on Created/Pending → Confirmed. It used to follow only the first of
  cancellation, amendment, booking. The label names what matters most: a final booking state (REJECTED, DECLINED, CANCELLED,
  COMPLETED), then the cancellation, then the amendment, then the booking. A repeated ask is recognised by a feedback message
  differing from the one kept (a retried notification or a poll carries the same one, and isn't recorded twice).
- **Send update / cancel (routes/edi.js).** COMPLETED (in `carrier_state`) refuses both; `cancellation_requested` /
  CANCELLATION_RECEIVED refuses an update; on a Confirmed booking the latest MASTER transport document must be in `AMENDABLE_TD`
  (or none yet). The poll sweep skips a booking whose carrier state is COMPLETED.
- **The demo carrier (lib/dcsa-simulator).** It now plays every path. `requestUpdate` and `requestAmendment` work again while
  still pending. `decline` also declines a waiting amendment and restores the request. `confirmCancellation` sets CANCELLED
  and AMENDMENT_CANCELLED with CANCELLATION_CONFIRMED. A Master B/L surrendered for delivery completes its booking
  (`completeBooking`, from the SI's `carrierBookingReference`s).
- **CMA CGM (§8.60).** CMA's API has no PENDING_UPDATE, PENDING_AMENDMENT, UPDATE_RECEIVED, COMPLETED or amendment decline, so
  UC2, UC6, UC8 decline and UC12 never arrive from it.
- **Decided by the user (2026-12-01):**
  - Amendments by the consignee or endorsee, the import side (UC7, UC9): not for now, a nice-to-have for the long run
    (TKT-0CMWR9, Backlog).
  - The screens: built with the carrier connection errors (§8.62): a completed booking shows "Completed by <carrier>" and no
    booking actions; Send update shows only what the server accepts.
  - DECLINED reads "rejected" on the booking, like REJECTED.
- **Test:** `tests/dcsa-booking-states.test.js` (in the chain): UC2 and UC6 twice; UC10 with an amendment waiting; UC13 → UC14
  with an amendment waiting; the note (*) on an approved and an issued Master B/L; UC12 after surrender for delivery.

### 8.62 Carrier connection errors, the carrier health check and the archive (2026-12-01/02, story TKT-CDKTEN)

The user, answering how a completed booking should look: "I would add a dedicated error status there to give the users clarity
without having to bombard the support team with tickets of a functionality to which they have no control over. The error should
have details explaining exactly what went wrong - timeouts, connection rejection, invalid credentials etc." Then: an error code the
admin can trace in the server logs, the user told briefly what didn't work; a health check; Send update only when something changed
(B5 folded in); records archived after 90 days and kept forever, and readable again. Mockup
https://claude.ai/code/artifact/da469eb5-2a56-4dd6-9303-20e383ddf128 (version 2); every question answered "as recommended".

- **Cause codes (`lib/carrier-integrations/call-errors.js`, pure).** `failureOf` classifies a failed call: CARRIER-TIMEOUT (no answer
  in time; received "maybe"), CARRIER-UNREACHABLE (refused, not found, certificate; the network code instead of "fetch failed"),
  CARRIER-AUTH (sign-in refused, 401/403, a missing secret), CARRIER-REFUSED (the carrier read it and refused it, with its words),
  CARRIER-DOWN (5xx, 429), CARRIER-BAD-ANSWER (an answer that doesn't follow the spec). The HTTP layers attach it as `failure`:
  `dcsa-http.js`, `cmacgm/client.js`, `auth.js` (the token service); `CARRIER_CALL_TIMEOUT_MS` (default 15000) sets the timeout.
  A message CargoDesk refuses before sending (`invalid`) is not a connection error.
- **The record (`lib/carrier-connections.js`, `ctx.carrierConnections`).** `failed()` writes `carrier_call_errors` under a new
  reference (CE- and six letters and digits without 0/O/1/I; decision 1), or counts one more try on the same open failure (same
  shipment, area, operation and code); logs one line starting with the reference (`ERROR carrier-call ref=… code=… carrier=…
  connector=… op=… shipment=… http=… ms=… detail=…`, never a secret); updates `carrier_connection_health`. `worked()` settles the
  area's open failures and marks the connection healthy. Areas: booking (request, update, amendment, cancellation, status check), si,
  vgm (decision 7), health. Wired in routes/edi.js (send, update, cancel, `pollCarrierBooking`), routes/shipping-instructions.js and
  routes/shipments.js (`sendVgm`).
- **What the user sees.** `GET /api/shipments/:id/carrier-connection?area=` → the open failure's brief (title, brief, fix, words only
  where they help, the reference) and a known problem on the connection. `ConnectionLine.jsx` on Carrier Booking → Details and
  Review, Shipping Instructions and the VGM page; beside the booking's DCSA status, never in it. A refused update, cancellation, SI or
  VGM answers 502 with `connectionError` and an error naming the reference.
- **Health (decisions 4–6).** Failing after two failures in a row, one admin alert until it works again, then a "works again" note
  (`GET /api/carrier-connection-health`, `/alerts`; the bell, admins). `POST /api/carrier-connection-health/:key/check` signs in and
  asks for a booking that can't exist (`healthCheck` in both connectors; 404 = reached). An idle connection is checked every 30
  minutes. During a known outage (AUTH or UNREACHABLE) Booking & Review turns Send update and Cancel off and offers Check again.
  System Health has a Carriers group. (Not under `/api/carrier-connections/`: that path is how a carrier is connected.)
- **The admin's lookup.** `GET /api/carrier-call-errors?ref=` (admins): the whole record, live or archived, with the log line;
  `?limit=` the latest. Carrier Integrations → Connection errors (`ConnectionErrorsPanel.jsx`) with the six codes.
- **B5, a booking request that times out.** The booking is Pending `send_unknown` ("Waiting to hear from <carrier>"); Send again is
  refused for 30 minutes (decision 3, 409 WAITING_FOR_CARRIER), then only with `resendAfterTimeout` (409 DUPLICATE_RISK otherwise;
  the screen asks first). A DCSA carrier's later notification names a request reference CargoDesk never got: the webhook reads that
  booking (GET), and its CR reference names the waiting shipment (`adoptTimedOut`, routes/carrier-webhooks.js). CMA CGM: kept under
  `cma-ecr:<shipment>`, found by the status check in the contract's bookings.
- **Send update only when something changed.** 409 NOTHING_CHANGED unless "Changed since sent" finds a change (for a carrier with its
  own API also its own fields: "<carrier> details"), or the carrier asked (PENDING_UPDATE / PENDING_AMENDMENT) or changed the booking
  since our last request (`unchangedSendAllowed`). Not checkable (an old request) → not held back. Review's button follows the same
  rule and says why it's off.
- **Out-of-order notifications (found while testing, fixed).** A carrier notification older than the newest applied (CloudEvent
  `time` vs `carrier_bookings.carrier_event_time`) is acknowledged and ignored; the demo carrier stamps `time` with the state's own
  time. A late "cancellation received" no longer undoes a "cancellation confirmed".
  Since 2026-12-08 the check and the apply run one notification at a time per booking (`inLane`, routes/carrier-webhooks.js, on a
  fresh read): two arriving together could both pass the check, since the time is stored after applying, and a late "amendment
  received" overwrote the "amendment confirmed" a put-back was waiting for (found by tests/shipment-put-back.test.js once C2's
  hook changed the timing).
- **The archive (`lib/archive.js`).** The user: archive after 90 days, keep forever, pull back whenever needed. A database of its own
  (`ARCHIVE_DATABASE_URL`, else pglite in `pgdata-archive/`, same lock as lib/db.js; closed in `gracefulShutdown`; ignored by git and
  Docker; back it up with the live one; docker-compose `MONOLITH_ARCHIVE_DATABASE_URL`). `archived_records` is append-only: `put`
  (idempotent), `get`, `find`, `ids`, `move` (copy, read back, then delete from the live table, in batches). Only the connection
  errors are archived (decision 8), daily and by `POST /api/archive/carrier-call-errors/run` (admins; under 90 days only outside
  production). The lookup reads both.
- **The pre-release audit (2026-12-03, TKT-7BDUTC).** A TKT-VD7QO9: withdrawing an amendment reports like every other call (operation
  `amendment-withdrawal`, "the amendment's withdrawal"; 502 with the code and reference) and is refused on an imported shipment
  (`IMPORTED_SENDING_PATHS`). B TKT-N5L146: a saved secret goes only to the address it was saved for: `PUT /api/carrier-integrations/:id`
  refuses (400, naming what to enter) a changed token URL with the client secret left blank, and a changed base URL with the
  credential or the API key left blank (a trailing slash is the same address); the form marks those fields "The address changed:
  enter it again". D TKT-JR5KTC: `archive.move` takes an `ageColumn`, a record's age being `COALESCE(NULLIF(ageColumn, ''),
  createdColumn)`; carrier failures age by `last_try_at`, so one still coming back stays live. Tests: `tests/release-audit-0919.test.js`
  (new, in the chain), `src/pages/CarrierApiScreens.test.jsx`.
- **Test Tools.** The DCSA demo carrier's next booking answer: no answer in time, or its system down
  (`POST /api/test-tools/dcsa-sim/next-answer`); the demo CMA CGM's: TIMEOUT, 503.
- **Tests:** `tests/carrier-connection-errors.test.js` (in the chain); `tests/cmacgm-connector.test.js` (the CMA timeout);
  `src/pages/CarrierConnectionScreens.test.jsx`, `src/utils/bookingBanner.test.js`, the Details page test.

### 8.63 Space holds expire (2026-11-26, the user's e47f0c6; TKT-K1RODK, Epic TKT-MPE4LK)

Agreed 2026-11-17 (plan board https://claude.ai/artifact/1NxW2Na8KtWLVbvLTSwMSq) and built by the user; written up here with the
release (v0.91.19), with the pre-release audit's fix C (TKT-6B9UK4).

- **The rule** (`lib/space-holds.js`, built once as `ctx.spaceHolds`; the browser's copy `src/utils/spaceHolds.js`, kept equal by
  `spaceHolds.parity.test.js`). A shipment linked to a space configuration (`shipments.allocation_id`) whose booking request isn't
  with the carrier only *holds* that space: until the earlier of `HOLD_DAYS` (5) after taking it and `CUTOFF_DAYS` (7) before its
  ETD, never before the day after it was taken. A booking the carrier has (Pending, Confirmed) never loses its space; Rejected and
  Cancelled bookings and Cancelled shipments don't count at all (unchanged).
- **Not with the carrier** = no booking, Created, or a request whose send failed (Pending with `last_response_status =
  'send_failed'`): `holdStatus` / `holdStatusSql` read that as Created in every hold rule (load, sweep, `summaryByAllocation`,
  `/api/space-holds/mine`, `loadTeuBuckets`, `recomputeSpaceBadge`; the mapped shipment's `bookingSendFailed` in the browser). Audit
  C: before, a failed send counted as sent and held the space for good.
- **A configuration's own rule**: `allocations.hold_own_rule`, `hold_days`, `hold_cutoff_days`, `hold_action` (`release` | `flag`),
  the Holds block on the space configuration form. `flag` ends the hold and flags the shipment; its space still counts.
- **Recording.** `ctx.spaceHolds.sync`, called by `recomputeSpaceBadge` (so every path that links, changes or clears a shipment's
  space records it), keeps `shipments.space_hold_allocation_id`, `space_taken_at`, `space_hold_outcome` ('' | `released` |
  `flagged`) and `space_hold_ended_at`. History: `SPACE_HOLD_SET`, `SPACE_HOLD_ENDED`, `SPACE_HOLD_RETAKEN`.
- **The sweep** (`routes/space-holds.js`): hourly and at startup, and `POST /api/space-holds/sweep` (admin, operator; `shipmentIds`
  for tests). Completed, Cancelled and imported shipments are left alone. `GET /api/shipments/:id/space-hold` feeds the notice,
  `GET /api/space-holds/mine` the bell (the export offices the user handles; admins and operators see all).
- **Taking it again.** Sending the booking request takes the space back (`retake`, routes/edi.js): after the send, and only when the
  request reached the carrier (audit C: it ran before the send, so a failed send took released space back). With no room the shipment
  gets Space Exceeded, as before.
- **Counting.** Every sum of a configuration's TEU leaves out released holds: `countsSql("s", "cb")` in SQL (`loadTeuBuckets`,
  `recomputeSpaceBadge`'s pool), `releasedHold` in the browser (the Dashboard) and for the shipment's own badge.
- **Screens.** The hold notice on Contracts & Schedules (with Go to Carrier Booking), a Holds column on Space Configurations, a
  Space holds section in the bell.
- **Tests:** `tests/space-holds.test.js`, `cypress/e2e/space-holds.cy.js`, `src/utils/spaceHolds.parity.test.js`, the HoldNotice
  Vitest; audit C in `tests/release-audit-0919.test.js`.

### 8.64 Validation is constant: the shipment's rules on every path (2026-12-04, epic TKT-H2C02L, phase 2a TKT-VP6HMB)

The user's rule (2026-11-05): "the validation / re-validation must be a constant throughout the app". An edit runs exactly the
creation rules, on every path. Plan: `~/.claude/plans/cargodesk-validation-constant.md`; mockup "Fix It Where It's Wrong"
(approved 2026-11-06); the phase 1 audit "Rules on Every Path" (17 gaps). Phase 2a puts the shipment record's rules on the
server, in one place.

- **`lib/validation/shipment.js`** (pure): `shipmentProblems(record, { mode, offices })` →
  `[{ field, rule, page, message }]`. The rules:
  - the ports, the carrier and the contract type are present;
  - a Central shipment has its contract;
  - the shipper, consignee and principal are present (an id or a name);
  - the Incoterm and the commodity are present;
  - the EMO is an active SE office and the IMO an active SI office;
  - the ETA is not before the ETD;
  - on create only, the cargo is ready no later than the ETD. An edit keeps its older reaction: it unlinks the booked
    schedule and contract.

  `page` names the shipment page that holds the field (Contracts & Schedules, Parties & Offices, Conditions). The value
  lists (contract type, status, B/L release types) are still checked in the route, as they already were on both paths.
- **The user's answers.**
  - **A (2026-12-03): required on every path.** The fields the New Shipment form requires are required everywhere.
  - **B (2026-12-03): the dates are refused.**
  - **The save rule (2026-12-04): a fix always goes through.** A new shipment must have no problems. On an edit,
    `saveVerdict(before, after)` refuses a save that adds a problem, or one on a shipment with problems that fixes none of
    them. Problems are keyed by field and rule. So an unrelated edit on a broken shipment waits until it is fixed, but every
    fix is accepted, one page at a time.
  - **Why not "a problem anywhere blocks every save"** (the mockup's first choice): 455 of the user's 492 open shipments fail
    A, and 185 of them have gaps on two pages. Under that rule each page's fix would be refused because of the other page's
    gap, so those 185 could never be saved again.
- **The answer to a refused save** is 400, the same shape as the route rules' refusal:
  `{ code: "VALIDATION", error, problems: [{ field, rule, page, message, added }] }`. The plan said 422; 400 is what every
  other refusal here uses. `error` is one readable sentence, which the screens show as they show any refusal; the errors at
  the field come in phases 3–4.
- **The paths.**
  - `POST /api/shipments`: all of the rules.
  - `PUT /api/shipments/:id`: the save rule, judged on what the caller sent, before the cargo-date guard reacts and before
    anything is written. Cancelling is never refused, because it retires a shipment, broken or not.
  - **Exempt on purpose:** the QA import (`lib/shipment-transfer.js`) is a faithful copy of another system's shipment and
    sends nothing.
  - **Quote conversion** (`routes/quotes.js`) was exempt until phase 2b (below): it now runs the same rules, with what the
    quote lacks asked for in the conversion dialog.
  - **Taking a contract off makes the shipment Pending** (the user, 2026-12-04: clear the contract, drop the allocation;
    Pending is my addition, so the save adds no problem). Pending is the existing "no contract decided" state, and the card
    reads "No contract yet". Contracts & Schedules' "Save and remove the contract" sends Pending, and the cargo-date guard's
    unlink makes a Central shipment Pending too. `BOOKING_WITH_CARRIER` (a booking the carrier holds keeps its contract)
    covers Pending as well as Central. The banner saying why the contract came off is phase 2b (below). A save that keeps
    the shipment Central without a contract is refused.
- **Tests.**
  - `tests/validation-shipment.test.js` runs each rule on create and edit, and the fix-one-page-at-a-time flow on an
    imported copy with no consignee and no commodity.
  - Every test and Cypress spec that creates shipments now sends complete data (a codemod added the missing parties, CIF
    and FAK 9999).
  - A Central test shipment gets a real contract from `ensureContract` (`tests/helpers/contracts.mjs`,
    `cypress/support/contracts.js`). It reuses one Active contract per carrier and number, with the number the test typed
    before, so the booking request's serviceContractReference is unchanged.
- **Phase 2c, the route and saved sailings (2026-12-04).**
  - **Two more route rules.** `lib/route-rules.js` now also checks that the legs meet (the browser's "handover" rule:
    each leg starts where the one before it ended, compared by code and location type, a GPS point by its coordinates;
    `src/utils/legChain.parity.test.js` now compares that kind too). It also checks that a SEA leg naming a vessel or
    voyage names its carrier (L1, the server's own rule).
  - **The save rule on every leg write.** POST, PUT of the whole route, PUT of one leg and, new, DELETE (removing a
    middle leg opens a gap) go through `routeVerdict`. A write is refused (400 `ROUTE_RULES`) when it adds a problem, or
    when the route already had problems and it fixes none ("The route has problems to fix first"). Problems are keyed
    by kind and leg id, so renumbering doesn't make an old problem new.
  - **None of the user's 118 open routes breaks any of these** (measured 2026-12-04).
  - **Saved sailings (L4):** `lib/validation/schedule.js` `scheduleProblems` refuses an ETA before the ETD, the
    sailing's own or a leg's. It runs on POST/PUT `/api/shipments/:id/schedules` and on the Schedule Generator's POST
    `/api/schedules`. A carrier's own schedules (OVS, AIS) don't pass through it.
  - **The escalation rebook.** A new carrier with only a contract number, and no contract record, makes the shipment
    Pending rather than Central. The number stays its reference, which the booking request sends.
  - **Editing a saved sailing** (PUT `/api/shipments/:id/schedules/:scheduleId`) moves the sea legs too: the first takes
    the vessel, voyage, ETD and carrier, the last the ETA. Since the pre-release audit (2026-12-04, A1) it runs the same
    save rule on the route that results, so a sailing moved to leave before the pick-up arrives is refused (400
    `ROUTE_RULES`). A call that moves no leg isn't judged: Contracts & Schedules saves the legs first and then the sailing
    with the same values, and the legs' own save was judged.
  - **Not judged, on purpose: the carrier's facts.** Accepting the carrier's version, the escalation's rebook to an
    alternative sailing, and actual times from AIS or Track & Trace write the legs as the carrier has them. If the
    carrier's plan leaves a gap, the route shows it on Contracts & Schedules, where a fix always saves.
- **Phase 2d, imports and lists.**
  - **The container import** (preview and commit) refuses a number already on the shipment (C2, compared in
    capitals), as adding one by hand does.
  - **A service's type must be one of the catalog** (`lib/service-types.js` `SERVICE_TYPES`, equal to the screens' list
    by its parity test), on create and on a type change (K2). An older row of the retired Haulage type keeps its other
    edits.
  - **Not done: K1 (a cost line's charge code).** Charge codes are free text from several sources: the cost form's 8
    names, the names contract rates map to, Automated Charge Codes and carrier invoices. Which list is "the list" is the
    user's decision.
- **Phase 2e, documents (D1).** `lib/validation/documents.js` `missingDocRequirements` holds the Documents page's
  rules, kept equal by `src/utils/docRequirements.parity.test.js`. POST `/api/shipments/:id/documents/generate` checks
  them against what the shipment holds now and answers 400 `VALIDATION` naming what is missing. A House B/L laid out by
  a document template skips them, as on the page; the lookup is `ctx.resolveDocumentTemplate`, shared with the resolve
  route.
- **Phase 3, leaving a page (2026-12-04, TKT-A5T5YD; the approved phase 0 mockup, screen 1).** One registry of
  editors holding unsaved edits replaces the single navigation-guard slot (`src/navigationGuard.js`); an editor
  joins it with `useUnsavedChanges({ id, label, isDirty, save, reveal, enabled })` (`src/hooks/useUnsavedChanges.js`),
  several per page.
  - **Every way out asks it**: `navigate()` (the sidebar, », the top bar, in-page links); `onHash` for Back/Forward,
    the command palette and any other change of address (refused: the address goes back to the page on screen);
    Sign Out; idle sign-out (edits that pass are saved first, the sign-out happens either way). Closing or reloading
    the tab can't wait for a save: the browser's own "Leave site?" warning while anything is unsaved (`beforeunload`).
  - **Each dirty editor is validated and saved** in the order it registered, as its own Save button would; the first
    that can't be saved keeps the page: `reveal()` scrolls it into view and focuses its first invalid field, and the
    message names it ("Container form: incomplete or invalid fields: …"). An editor whose save already showed the
    server's refusal answers `{ ok: false, shown: true }`, so it isn't said twice. An untouched editor has nothing
    to lose and never holds the page.
  - **Fields that save when they're left** (the transport document card, the carrier extensions, a time on the
    Pickup/Delivery page, the Loading plan's rows, the Master B/L's originals) hold at most one unsaved value: the
    one in the field that still has focus. `runNavigationGuard()` first takes the focus off it (Back by keyboard,
    Alt+→ and the command palette never blur it), so it saves the way it always does, then waits for every such
    save still on its way: the field's save reports itself with `trackSave(promise)`; one that answers `false`
    keeps the page (it already said why). `hasUnsavedChanges()` counts a save on its way. `onHash` therefore asks
    the registry on every change of address, not only when an editor is dirty. A card that also holds values no
    blur saves (the transport document's half-filled pairs) reads them from refs updated when the server answers,
    so leaving never sends a blur's save twice.
  - **Editors on it:** Cargo's container form and package form, the Contracts & Schedules route draft, Conditions
    and Edit Parties (their dialogs), Parties & Offices' additional parties (add, reassign), the Shipping
    Instructions draft, the VGM and generic service pages' Details, a container's haulage details, Carrier Booking's
    payment terms and transport document (the arrival window or eBL platform half filled keeps the page), the
    Milestones panel's step edits, the carrier's Master B/L (the next step's details typed in record the step; the
    by-eye ticks), the Pickup/Delivery stop being added or changed and the times, the Loading plan's rows, Cost Entry
    and Invoice Entry's Add/Edit line (one form, CostLineForm), the House B/L draft's settings (statement, originals,
    copies, charges, terms, clauses: leaving generates the draft, their only save), the service request / edit
    dialog, the carrier extensions (blur), and the **New/Edit Shipment form**: its own "Leave and discard them?"
    confirm is gone (App.jsx `formDirtyRef`); a complete form is created or saved on the way out (the page then goes
    where the user was going, `onSave(…, { leaving: true })`, not to the new shipment); an incomplete one keeps the
    page with its fields marked; Cancel asks "Discard your changes to this shipment?" and drops them. Only what the
    user changed counts: the offices the rule fills in and the notify party copying the consignee don't (the old
    confirm fired on an untouched new form for that reason).
  - **Never done by leaving (decided 2026-12-04, the user may overrule):** something final. Leaving saves what can
    still be changed afterwards (an accrued line, a draft, a custody step that can be undone, a service request that
    can be cancelled); it never posts, actualizes, adjusts, reverses, marks paid, issues, surrenders, releases,
    voids or undoes. Those dialogs stay off the registry. Also off it: selections for an action, such as the Arrival
    Notice's ticked charges (ticked by default, so counting them would add accruals just by opening the page); its
    free time saves on each click.
  - **The single-slot `setNavigationGuard` / `clearNavigationGuard`** compatibility shim is removed (no caller left).
  - **Idle sign-out keeps nothing on this computer (the user, 2026-12-04, replacing the plan's default 2, a local
    draft offered back after signing in; mockup https://claude.ai/artifact/59cZES4Nv577kkaaDJVw5a):** "we discard all
    the data, this way we don't have any cache security risks … if another operator edits the shipment and saves the
    updates, then they are stored on the DB, and not locally". `runNavigationGuard({ keepGoing: true })` tries every
    dirty editor (none revealed), saves what passes and answers `failed` (labels); the sign-out happens either way and
    the rest goes with the page. The sign-in page's notice names what was discarded ("Logged out due to inactivity. Not
    saved, so discarded: Container form."): labels only, in memory, never written to storage. Another open tab, whose
    token is already gone, discards its unsaved edits the same way and names them (`unsavedEditors()`).
- **Phase 4, re-check on open (2026-12-04; the approved phase 0 mockup, screens 2 and 3).** Opening a shipment page
  shows what no longer passes today's rules, at the field that holds it.
  - **Server:** `GET /api/shipments/:id/check` (routes/shipment-ops.js; the rules in `lib/validation/check.js`
    `shipmentCheck`, pure) runs the same rules the saves use over the SAVED shipment: its own
    (`lib/validation/shipment.js`, mode update), its route's (`lib/route-rules.js`: field `route`, rule
    `route-<kind>`, with `legIndex`) and its current sailing's dates (the latest saved; older ones are history:
    field `sailing`). Each problem names its `field` and its `page` (the sidebar label of the page that fixes it).
    The shipment's own ETA-before-ETD is left out when a leg already says it. A Completed or Cancelled shipment answers
    `{ locked: true, problems: [] }` (nothing on it can be fixed). Read-only; the scope check of `/api/shipments/:id` applies.
  - **The app:** `src/hooks/useShipmentCheck.js` asks it whenever a shipment page opens, a field the rules read changes
    on the shipment (no `updated_at` on a PUT, so it keys on those fields), or the route or sailing is saved
    (`legsScheduleBus`). `ShipmentCheckSummary` (`src/components/shared/ShipmentCheck.jsx`, Trade Horizon Next)
    sits under the shipment header (App.jsx) on any page that fixes a problem: "This shipment no longer passes N
    checks", each problem a link that scrolls to its field and focuses it (`focusCheckField`, by `data-check-field`),
    and "Also on other pages: Conditions (1 check)…", each a link that opens that page at the field. Once the page's
    last problem is fixed: "✓ Saved. … passes every check again" (or "nothing left to fix on this page"). A page with
    none of the problems shows nothing (the header count and the bell came with phase 5, §8.74).
  - **The fields:** `CheckMark` (a red ring and the reason under it) on Parties & Offices' shipper, consignee,
    principal tiles and the EMO / IMO cards; Conditions' contract, Incoterm and commodity facts; Contracts & Schedules' route card (ports, carrier, ETA, the legs), contract card
    (a Central shipment's contract) and sailing card. `FieldProblem` says it under the field in the Edit Parties and
    Edit Conditions dialogs, until a value is picked.
  - **A refused save (screen 3):** when `PUT /api/shipments/:id` answers 400 `VALIDATION` because the shipment has
    problems to fix first (no problem in the answer is `added`: `refusalFrom`, App.jsx `handleUpdateShipment`; a change
    refused for a problem it adds only toasts it, audit TKT-T9YOX9 A1), the summary turns to "This change can't be saved yet: fix one of these first: a save that
    fixes one goes through", listing every problem, the other pages' with "FIX IT THERE ›", until the page changes or
    a save goes through. The toast stays (it shows above the dialog that was saving).
  - **Parties & Offices and Conditions** were redrawn in Trade Horizon Next the same day (§8.65); the marks sit on their
    new tiles and facts.
- **Phase 2b: converting a quote, and the contract that came off (2026-12-06).** Mockup "Before It Becomes a Shipment",
  https://claude.ai/artifact/664CkMaMuv7Tz3FTRaXJqc, approved as drawn ("Approved as drawn", 2026-12-06).
  - **Converting a quote runs the shipment's rules.** `conversionDraft` (routes/quotes.js) builds the new shipment's record
    from the quote plus what the dialog filled in (`consigneeId`/`consigneeName`, `incoterm`, `commodityCode`,
    `carrierCode`, `emoOfficeId`, `imoOfficeId`) and checks it with `shipmentProblems` (mode create).
    `GET /api/quotes/:id/conversion` answers what the dialog shows: `have` (what the quote gives), `needs` (the problems
    the dialog can fill), `blocked` (problems only a change to the quote fixes, e.g. no customer), `principal`, `offices`
    per side (`source` quote / auto / none / picked, with the rule's reason). `POST /api/quotes/:id/convert` takes the same
    fills: a fill that isn't valid (an Incoterm outside Incoterms 2020, an unknown commodity) is 400, and problems still
    left are 400 `VALIDATION` with nothing created. The old convert-and-warn for an office nobody could pick
    (`officeWarning`) is gone: the dialog asks for the office instead.
  - **What is filled in goes on the shipment only** (the user's choice on the mockup): the quote stays as the customer
    accepted it. The shipment's `SHIPMENT_CREATED` History entry lists it (`meta.filledAtConversion`).
  - **The principal follows the Incoterm** when the quote names none: the party `impliedPrincipal` gives, and, for
    conversion only, the paying party's name when it has no customer record (a quote's customer may be a name only; the
    shared rule names only a party with a record, which is what lets it follow later). The dialog shows the same.
  - **The dialog** (`src/components/shared/ConvertQuoteModal.jsx`, opened by the Accepted quote's Convert to Shipment):
    "From the quote" with a tick per fact, "A shipment also needs" with a field per need, the principal row, the offices
    (AUTO / QUOTE, or a picker when the rule found none or the office it found fails the rule), "Still needed: …" beside
    Convert, which stays disabled until nothing is missing; then "Shipment created" with Open SHP-….
  - **The contract came off** (`lib/contract-removed.js`, `shipments.contract_removed`): when a contract comes off and the
    shipment becomes Pending, why is kept as JSON { contractId, contractRef, spaceId, reason, detail, by, at }. Reasons:
    `route` (Contracts & Schedules' Save route sends `contractRemovedWhy` { reason, detail } on its PUT), `dates` (the
    cargo-date guard), `carrier` (an escalation rebooked with another carrier on a contract number with no record),
    `edit` (anything else). It is cleared when a contract is picked or the type becomes SPOT (also by attaching a spot
    offer) or Customer Own; it stays through other edits. The mapper gives it as `contractRemoved`.
  - **The banner** (`ContractRemovedBanner`, SchedulesParts.jsx) on Contracts & Schedules while the shipment is Pending:
    why, "Its space came off with it" when it had space, who saved and when ("on the shipment's History": the contract
    change itself is the tracked contract_type / contract_id / contract_ref fields). It can't be dismissed. "Pick a
    contract that fits" opens the contract search straight away (`ContractAssignModal` `start`); "Make it SPOT" opens the
    SPOT form. Both wait while the route has unsaved changes.
  - **Found on the way:** `wasBooked` (lib/booking-escalations.js) counted a booking made on earlier instructions, so after
    the carrier rejected it and OCC/AY instructed again, OCC/BK could never book the new instructions (no Book action, 409
    on the route). It now counts only a booking after the latest instructions.
  - **Tests:** tests/contract-removed.test.js (the rule and every path), tests/quoting-rfq.test.js (what the dialog is
    told, the refusal, the fills, the quote unchanged, the History), tests/office-resolution.test.js (the office the rule
    can't pick, a wrong-department pick refused), tests/booking-escalation-book.test.js (reason `carrier`, and booking
    again after a rejection), Vitest ConvertQuoteModal.test.jsx and SchedulesParts.test.jsx. Tests that convert a quote
    fill the offices the rule leaves empty with `officeFills` (tests/helpers/quotes.mjs).
- **Still to come in phase 2:** K1 (a Master Data list, mockup first).

### 8.65 Parties & Offices and Conditions in Trade Horizon Next (2026-12-04)

The user's rule (2026-11-18: every build in the latest design patterns) and their go ("go ahead with the trade horizon next
update"). Mockup https://claude.ai/artifact/2DgaCBJhPDQ4HihwdkWRWk ("Parties and Conditions in Next": SHP-AQ1FIM's real
rows, Today ⇄ Proposed, dark ⇄ light, as saved ⇄ with problems); its four recommendations approved ("I like your
recommendations, go ahead"): one glowing action per page (Edit parties / Edit conditions, opening today's dialogs);
Conditions in three frames; Offices as one frame with Export and Import side by side; Additional parties as a frame on the
same page. Both pages joined `src/utils/horizonNextPages.js` (the Next header and the » pill).

- **The pieces** (`src/components/shared/NextFacts.jsx`, on top of SchedulesParts' `PillNav`, `DotPill`, `ctaStyle`,
  `pillBtnStyle`): `NextFrame` (a glass frame, its mono section label, its actions on the right, `glow` for the page's
  hero), `Fact` (a mono label over the value, "—" when empty, a line under it; padded so a `CheckMark` ring doesn't touch
  the text), `RoleTag` (a category: EMO, IMO, CENTRAL…), `GroundWash` (the light at the top of the page), `factGridStyle`.
- **Conditions** (`ShipmentConditionsPage.jsx`): the pill nav (Terms, Transport document, Cargo and places; Edit conditions
  glows). **Terms**, the hero: the contract (its type as a tag, cyan for Central, amber for the others; the reference; the
  contract ID under it), the Incoterm (the code, its name, and who pays the main carriage, `payerOf`), the booking
  reference. **Transport document**: the House B/L number (or "Taken from the office series at issue"; "From the office
  series" or "Typed in" under a number), the B/L release type, the consignee on the B/L, the Master B/L number and release
  type, the co-load tariff when set. **Cargo and places**: the commodity, the declared value, the places of receipt and
  delivery (all four always shown now, "—" when empty), the notes when set.
- **Parties & Offices** (`ShipmentPartiesPage.jsx`; `PartiesOfficesPanel` in ShipmentDetailPage.jsx;
  `AdditionalPartiesPanel.jsx`): the pill nav (Parties, Offices, Additional parties; Edit parties glows). **Parties**, the
  hero, with the Incoterm as a dot pill: four tiles, each party's city and country from its customer record
  (`usePartyPlaces`: one `GET /api/customers/:id` per party; one the user can't read shows no place), the notify party
  "Same as the consignee" when it is that customer. **Offices**: the controlling office tile (Reassign) and the billing
  office tile (its picker) on a line; then Export and Import side by side, each with its label (cyan, violet), Your side
  or Read only, a "＋ Add export office" pill (the department-filtered pick opens under the cards), the home office card
  (EMO / IMO tag, name, code, Reassign; its manager and the carrier's office on that side; its services as rows with a
  status dot and the office picker), the offices added to the side ("Added", ×), the offices handling one of the side's
  services, and "No office assigned" (dashed); the inactive offices folded at the bottom ("Inactive offices · N",
  Reactivate for an admin). **Additional parties**: rows of role and party with ✎ and ×, "＋ Add party" on the frame.
- **Nothing added or removed**: every field and action of the earlier layout is there, with its id and test id (no spec
  changed). The service rows dropped their emoji; the controlling office no longer shows a star.
- **Tests**: `src/pages/shipments/PartiesConditionsNext.test.jsx` (7: the nav and the action, every field, the marks, a
  locked shipment, the party places, the Offices frame, the add-office pick, the additional parties); an Edge pass on the CI
  replica, dark and light, with a complete shipment and its broken QA copy. The User Manual's three Parties & Offices
  screenshots were retaken on a fresh replica database.

### 8.67 Splitting a shipment (2026-12-08, C1, TKT-7ZSQ0F, epic TKT-K7ICYT)

(§8.66 is taken by the experiment branch `experiment/booking-lead-time`, not merged.) Mockup "Split and Combine",
https://claude.ai/code/artifact/c5ba86a6-a6dd-4746-8528-51382ae85ad5; the user took all seven recommendations on 2026-12-06
("Go with your recommendations"). DCSA Booking 2.0.4 has no split message (one request, one booking; a carrier that can't
take everything confirms fewer, §8.61's L4), and a B/L names one vessel and voyage.

- **A part is a shipment of its own** (question 1 A), with a new SHP number (5 A): its own booking, sailing, Shipping
  Instructions, VGM and documents, as everything is built today. `shipments.split_from` = the order's first shipment
  (NULL on that one; a part split again still points at the first), `split_part` = its number (1 on the first once
  split). The mapper gives `splitFrom`, `splitPart` and, through the shared list enrichment, `splitParts` (one grouped join
  over `split_part IS NOT NULL`, index on `split_from`).
- **What a part takes** (`lib/shipment-split.js`, `ctx.shipmentSplit`): the shipments row column by column, every column
  except `NOT_COPIED` (id, status, the booking and B/L numbers, the space hold state, the steering check time, the spot
  offer, the carrier offices' key, the contract-removed note, the split columns; a column added later is copied unless it
  is listed there; C3 "copy a shipment" reuses `copyRow` and the list); its additional parties, side offices, route legs,
  services (as Requested, with their vendor) and their shared stops; the stops a moving container has on its own go with
  it. The sailing: the same one (the saved sailing row and its legs copied), the carrier's next one (its legs replace the
  sea legs through the escalation rebook's `replaceSeaLegs`, and it is saved through `ctx.saveSailingFor`, the body of
  POST …/schedules, so it opens the booking like a sailing picked on Contracts & Schedules), or none yet (the sea legs keep
  their ports, lose vessel and dates; the pick-up and delivery legs lose their dates). Never: documents, the booking,
  Shipping Instructions, VGM, customs filings, messages, tickets, cost lines.
- **The next sailing** comes from `ctx.carrierSailings`: the catalog's sailings and the carrier's (or the demo ones), the
  same voyage once. The catalog holds the shipment's own sailing, which alone hid the carrier's later ones (found by the test);
  the split asked for both with `all: true` until 2026-12-21, when every caller got both (TKT-YX752L).
- **Money** (3 A): the part imports the contract's lines as a new shipment does; the original takes its contract charges
  whose amount changed ("changed" in the import reconciliation, so a hand-edited or posted line is never touched). Lines
  not from the contract stay on the original; the dialog lists them so they are moved by hand.
- **Which containers can't move** (4 A): any with a container event, a VGM sent (`vgm_status` Submitted), or all of them
  once the Shipping Instructions are Submitted/Confirmed or a House B/L is issued (`lib/house-bl.js` LIVE). At least one
  stays; refused before the locks. A part copies the shipment, so the shipment's rules (§8.64) must pass first.
- **The carrier** is not told from here: the original's Carrier Booking shows it changed since sent (`ctx.refreshBookingDrift`
  runs after the split): Send update while unanswered, an amendment once confirmed, nothing when it keeps what a partial
  confirmation confirmed. The part sends its own booking request.
- **Routes** (`routes/shipment-split.js`): GET `/api/shipments/:id/split` (the dialog's answer: containers with
  `lockedReason`, the booking state, the sailings, the lines that stay, the order's parts), POST `/api/shipments/:id/split`
  `{ containerIds, sailing: same | next | later }` (export side; a Completed or Cancelled shipment is refused by
  `shipmentStatusLock`, "split" isn't an open section), GET `/api/shipments/:id/parts`. History: `SHIPMENT_SPLIT` on the
  original (which containers left, to which part), `SHIPMENT_CREATED` with `source: "split"` on the part. The QA export
  clears the split columns on import (the other parts aren't in the file).
- **Screens**: `SplitShipmentModal` (Trade Horizon Next): the containers (a locked row says why), the three sailings, "What
  happens" (the new part, what the original keeps, what to tell the carrier per booking state, the space, the costs),
  "Split into 2 shipments". Opened from Cargo's "Split shipment…" (two containers or more, export side) and from Carrier
  Booking → Review's partial confirmation, "Book the other N separately" (2 A: the last N containers that can move, the next
  sailing; `bookingBanner` cta `split`). The header's `PartsStrip` links every part ("SHP-… · 1", the current one marked);
  the Shipments list shows "1 of 2" under the ID (the mockup drew a column; a pill under the ID, like IMPORTED, my call).
- **Putting a part back** (6 A, `shipment_put_backs`; GET/POST `/api/shipments/:id/put-back`): any time while its containers
  can move (the same locks). The containers go back to the order's first shipment at once, since an update or amendment
  carries them; when the carrier holds that shipment's booking it is told first (`ctx.sendBookingUpdate`, the body of Send
  update; "nothing changed" = the carrier already holds them, nothing to send). Status `amending` until it answers
  (`onCarrierState`, called last in `applyCarrierState`: an amendment by AMENDMENT_CONFIRMED / _DECLINED, an update by the
  booking's Confirmed / Rejected; a finished earlier amendment's state is cleared when the new one goes, so it can't answer
  for it). Then the part's booking goes: a request not yet confirmed is withdrawn at once, a confirmed booking is asked to
  cancel (`cancelling` until CANCELLATION_CONFIRMED). Done: the part is Cancelled ("Put back into …"), the first shipment's
  contract charges whose amount changed are worked out again. Declined: the containers go back to the part, both bookings
  stand. A declined cancellation, or one that couldn't be sent, is `stuck` with what to do. While a put-back is open neither
  shipment can be split, and Send update refuses on both (409 `PUT_BACK_OPEN`). History: `PUT_BACK_STARTED`, `_DONE`,
  `_DECLINED`, `_STUCK` on both. Screen: the parts strip's "Put back into SHP-…" on a part (export side), `PutBackModal` (the
  steps for the two bookings' states, the mockup's screen 4; portaled, the header's backdrop-filter), and the waiting state
  on the strip. Combining different shipments is consolidation and stays out (7 A).
- **Tests**: tests/shipment-split.test.js (37: the dialog's answer, the refusals and locks, what a part copies, the
  contract lines on both, a part split again, the next sailing, a locked part), tests/shipment-put-back.test.js (27, the
  built-in DCSA carrier: nothing to tell, the carrier already holding them, amended then cancelled, declined, the part's
  confirmed booking cancelled, a locked container), Vitest `SplitShipmentModal.test.jsx` (4), `PutBackModal.test.jsx` (4)
  and `bookingBanner.test.js`; Edge passes on the CI replica.

### 8.68 E-mails when the carrier answers a booking (2026-12-08, C2, epic TKT-K7ICYT)

Mockup "Charge Codes, Retries, E-mails and Copy", https://claude.ai/artifact/XV6vQpWDHEjkmJbFRtSXZh (C2); the user's answers
"8. Go with A, 9. B, 10. A." on 2026-12-08.

- **Off for every office until it is switched on** (8 A): `office_mail_settings.booking_notify_enabled` and
  `booking_notify_events` (which answers send: confirmed, confirmed with changes, rejected or declined, asks for an update,
  cancellation confirmed, partly confirmed; '' = these six). A seventh, changed after confirming (a roll, another vessel or
  dates), is opt-in (the user, 2026-12-08: "only if the user opts for it"): never in '' and never on unless ticked, even for an
  office with every other answer on (`OPT_IN`, `DEFAULT_KEYS`; the choices carry `optIn`). Organization → Offices → Email Settings, below the mail account, in Trade Horizon
  Next (`OfficeBookingNotices`; the SMTP fields above keep their look, the mockup didn't draw them); each switch saves at once
  (GET/PUT `/api/offices/:id/booking-notices`, admins). It needs a saved mail account (409 otherwise: the e-mails go from it);
  on with no answer picked is refused; a save without `enabled` keeps the switch as it is (audit TKT-T391WX A5). Which office:
  the shipment's export office (`emo_office_id`).
- **Who gets it** (9 B): only the addresses typed on the shipment (`shipment_notify_recipients`; Carrier Booking → Details →
  "Told when the carrier answers", `BookingNoticesFold`; GET/POST/DELETE `/api/shipments/:id/notify-recipients`, the export
  side for writes; History `NOTICE_RECIPIENT_ADDED` / `_REMOVED`; a name is saved without control characters, quotes or angle
  brackets, since it goes into the To header, audit A6). No "Booking" tick on customer contacts: a shipment with
  no address sends nothing. A copy (Cc) goes to whoever sent the booking request (`carrier_bookings.requested_by` matched to a
  user's e-mail or name), unless already on the list: the mockup's "the shipment's export operator".
- **The Booking Confirmation** (10 A): on a confirmation (also with changes, or partly) the BC01 is built on the server, signed
  and saved on the shipment's documents as a draft, as one generated by hand (`DOCUMENT_GENERATED` "by carrier answer e-mail"),
  then attached. The server has its own copy of the browser's builder (`lib/documents/booking-confirmation.js`; the browser's
  modules can't be loaded by Node: extensionless imports, no esbuild in production), kept equal by
  `src/utils/bookingConfirmation.parity.test.js` (frozen clock): **change both together**. The data bag is the one
  GenerateDocumentModal builds (the shipment with its sea ports, containers, parties, the booking, the accepted AES ITN, the
  latest rate snapshot). A shipment missing what a BC01 needs (`lib/validation/documents.js`) is e-mailed without it, saying why;
  so is one whose BC01 can't be built or rendered (the PDF Render Service down, audit TKT-T391WX A2): only the e-mail failing
  marks the notice failed.
- **When** (`lib/booking-notices.js`, `ctx.bookingNotices`): `applyCarrierState` (routes/edi.js) works out which answer a
  carrier message is (`eventOf`: cancellation confirmed, then rejected, then asks for an update/amendment, then a first
  confirmation: partly, with changes, or plain) and calls `onCarrierAnswer` last, not awaited: the carrier's message is
  applied whatever happens to the mail. A confirmed booking the carrier later changes (`carrierChangedConfirmation`, §8.59 L1)
  calls it too with `changed_after_confirming` and what changed (was / now); it sends only for an office that opted in, attaches
  nothing (the shipment keeps its sailing until someone accepts the carrier's version) and leaves out the shipment's vessel line.
  The carrier cancelling on its own sends nothing. Once per carrier message (the
  `booking_notices` row is claimed by `edi_message_id` before sending). An imported shipment sends nothing (§8.50).
- **The e-mail**: subject "Booking confirmed: SHP-… · carrier · POL → POD" (the answer's heading), the answer in a line
  (equipment and cargo; each change asked vs confirmed; the carrier's words for a rejection or an ask), vessel, voyage and dates,
  the parties and Incoterm, "Nothing to answer". Sent with `ctx.sendViaOffice` from the export office's account. The row ends
  `sent` or `failed` with the error; History `BOOKING_NOTICE_SENT` / `_FAILED`; the fold lists the last five.
- **Tests**: tests/booking-notices.test.js (50: the answers, the office switch and its refusals, the list, confirm with the BC01
  and the Cc, rejected, the answer filter, update asked, partly confirmed, cancellation confirmed, office off, no address, the
  mail server down; a fake SMTP server in the test, the built-in DCSA carrier), Vitest `BookingNoticesFold.test.jsx` (7) and
  `bookingConfirmation.parity.test.js` (3).

### 8.69 Copying a shipment (2026-12-08, C3, epic TKT-K7ICYT)

Mockup "Charge Codes, Retries, E-mails and Copy", https://claude.ai/artifact/XV6vQpWDHEjkmJbFRtSXZh (C3); the user's answers on
2026-12-08: 11 A, 12 A, 13 A, and the space configuration not copied (a question the mockup didn't draw).

- **A repeat order** (`lib/shipment-copy.js`, `ctx.shipmentCopy`): a new shipment with its own SHP number, Active, made from the
  shipments row column by column through C1's `copyRow` (§8.67): every column except the split's `NOT_COPIED` and `COPY_SKIP`
  (the dates and the sailing, the space configuration and its selection and overage reasons, the steering verdict (worked out
  again), the quote it came from, the per-load declared value, a carrier's own booking fields). **A new shipments column is
  copied by a split and by a copy unless it is listed there.** With it: the additional parties, side offices, the addresses
  told when the carrier answers (§8.68), and the route legs without vessel, voyage, dates or their sources.
- **Containers** (answer 11 A; optional): each container without its number, seal, seals, weights, VGM, cut-off, tare or a
  carrier's own fields (`CONTAINER_SKIP`); its cargo stays (description, HS code, packages, marks, DG class and UN number,
  reefer settings); the DG facts lose the per-load net weight; the packing list is copied, children under their copied parent.
- **Services** (optional): as Requested with their vendor, no dates; their shared haulage stops without times (a container's own
  stops belong to that container).
- **Never**: documents, the booking, B/L numbers, cost lines (the contract's lines come in again through `importContractRates`;
  lines entered by hand stay behind), events, messages, history, the spot offer. History: `SHIPMENT_CREATED` with
  `source: "copy"` and `copiedFrom` on each copy, `SHIPMENT_COPIED` on the original. Then as any new shipment: carrier offices,
  the steering verdict, screening.
- **What every shipment needs is always copied**: the shipment's rules (§8.64) require the parties, the route and carrier, the
  Incoterm and commodity, the offices and a Central shipment's contract, so the dialog shows those ticked and locked ("always";
  the mockup drew them as boxes to untick). The original must pass the rules (with its dates left behind) or the copy is refused
  (400 VALIDATION, "Fix SHP-… first"). A contract that has ended is copied all the same and the dialog says so in the warning
  colour: Contracts & Schedules asks for another once the copy's sailing shows it no longer fits (§8.64 phase 2b).
- **1 to 10 copies at once** (12 A), each in its own transaction. A Completed or Cancelled shipment can be copied: "copy" is in
  `LOCK_OPEN_SECTIONS` (the copy only reads the original). A split part's copy is not a part (the split columns are not copied);
  an imported shipment's copy stays imported (it sends nothing, §8.50).
- **Routes** (`routes/shipment-copy.js`): GET `/api/shipments/:id/copy` (the dialog: seven groups with their summaries, locked or
  optional, the contract's state, what is never copied) and POST `/api/shipments/:id/copy` `{ containers, services, copies }` → 201
  `{ ids, copiedFrom, shipment }` (the first, enriched); admin, operator, OCC/BK, as creating a shipment.
- **Screens** (13 A): `CopyShipmentModal` (Trade Horizon Next, portaled: the header has a backdrop-filter) from a Copy icon in the
  shipment header's icon row beside Edit Shipment (shown on a locked shipment too; the mockup drew an Actions menu the header
  doesn't have) and "Copy…" in the Shipments list's row menu. App.jsx `handleCopied` puts the copies in the list and opens the
  first on Contracts & Schedules to pick its sailing.
- **Tests**: tests/shipment-copy.test.js (61: what is left behind, the dialog's groups, one copy in full, three without
  containers or services, the refusals, an ended contract, a Completed original, a split part, a shipment that breaks the rules),
  Vitest `CopyShipmentModal.test.jsx` (5); Edge pass on the CI replica.

### 8.70 The Charge Codes list (2026-12-09, K1, epic TKT-H2C02L)

Mockup "Charge Codes, Retries, E-mails and Copy", https://claude.ai/artifact/XV6vQpWDHEjkmJbFRtSXZh (K1, second edition: the
codes table and a shipment's Cost Entry). The user's answers: **1**, a line whose name isn't on the list is flagged and must be
corrected on the line itself; until then it can't be posted, invoiced, adjusted, put on a statement or sent to the GL (the rest of
the shipment works); posted and invoiced lines too, only the name changes; **2 B**, a person typing an alias (OFR) is refused with
the name to use; **3 A**, admins and trade managers edit the list; **4 A**, a carrier's or contract's code is an alias, mapped on
automatic paths, an unknown one lands as Other with the code in the note and Freight Audit warns; **14 B**, each line is corrected
on its own. Build-time choices (2026-12-09): Cost Entry restyled to Trade Horizon Next now (its dialogs keep their look); the
Names to correct row's "Shipments" expands in place.

- **The list** (`charge_codes`, `lib/charge-codes.js`, `ctx.chargeCodes`): code (PK, 1–12 capitals, digits or -), name (unique,
  any case), sides (both | BUY | SELL), group, aliases (JSON), retired_at. Seeded once on an empty table with 22 codes: the cost
  form's eight names and the contract surcharges of the old `SERVICE_CODE_MAP`, all for buy and sell lines. **A cost line stores
  the NAME** (`shipment_cost_lines.charge_code`, as before): GL mappings, Charge Defaults and `charge_code_sides` keep keying by
  it. A name can't change while cost lines, Charge Default lines or GL mappings use it (retire the code, add another; the last
  two since audit TKT-T391WX A4); a code is removed only while nothing names it.
- **Automatic paths follow the list**: `ctx.SERVICE_CODE_MAP` is refilled from it on every load (code, alias or name → the name),
  so contract import and snapshots, carrier invoices, quote conversion, arrival notices and spot offers name charges from it.
  A carrier invoice line with a code the list doesn't know becomes Other with "Carrier code X" in the note and `codeUnknown`
  on the line (Freight Audit: "Unknown code: as Other").
- **Typed by a person** (`checkTyped`, answer 2 B): POST/PUT cost lines, Charge Defaults' lines, GL mappings and the automated
  charge definitions take a listed name only; an alias is refused with `suggest` ("OFR is Ocean Freight's code: pick Ocean
  Freight", 400 `CHARGE_NOT_ON_LIST`); a retired code takes no new lines; a code limited to one side refuses the other. Editing a
  line that keeps its own listed name (retired or not) goes through.
- **Off the list = flagged, computed** (no column): `withBilledOn` adds `chargeOffList` and `chargeSuggest` (THC and Terminal
  Handling by the line's side). Refused with 409 `CHARGE_NOT_ON_LIST` naming them: post, the batch post (skips them, header
  `X-Charge-Not-On-List`), adjust, invoice generate and confirm (FR01/FR02/CN01), reverse, a statement (eligible lines leave them
  out and list them as `needName`), the GL export (held back: `heldBack { documents, statements, lines, names }`).
- **The correction** (answer 1, 14 B): PUT `/api/shipments/:shipmentId/cost-lines/:id/charge-code { chargeCode }`, only for a line
  off the list (409 otherwise), any state: the name changes, the amount stays, `COST_LINE_CHARGE_CORRECTED` in History with the
  old name, an issued invoice stays as issued; the office split's line marks follow (§8.52).
- **The re-check** (`lib/validation/cost-lines.js`, §8.64 phase 4): one problem per page, rule `charge-off-list`: buy lines on
  Cost Entry (field `costLines`), sell lines on Invoice Entry (field `invoiceLines`), each naming its lines.
- **Routes** (`routes/charge-code-list.js`; not routes/charge-codes.js, the automated definitions): GET `/api/charge-codes`
  (everyone, with each code's line count), POST/PUT/DELETE `/api/charge-codes(/:code)` (admin, trade manager), GET
  `/names-to-correct` and `/names-to-correct/shipments?name=` (admin, trade manager, operator; the shipments filtered by the
  user's access, each with its buy and sell line counts).
- **Screens**: Master Data → Finance → **Charge Codes** (`MdmChargeCodeListPage.jsx`, page `mdm-charge-code-list`, Trade Horizon
  Next): the list (Edit in its own column), ＋ Add charge code, the edit dialog (aliases, sides, group, retire, remove when unused; since
   2026-12-21 an Active switch on each row and in the dialog in place of retire, Other always on, §8.76),
  Names to correct with each row expanding to its shipments, each opening Cost Entry or Invoice Entry. The older page of
  automated charge definitions is now "Automated Charges" in the sidebar and on the Finance hub. **The charge picker**
  (`ChargeCodePicker.jsx` in the cost line form): type a name, code or alias, pick; a typed alias is refused with the name one
  click away; without the list it hands the text to the server. **Cost Entry** in Trade Horizon Next (pill nav, ＋ Add cost line
  the glowing action, the Cost lines frame with its figures, Contract rates for a Central contract); a flagged line (Cost Entry
  and Invoice Entry) carries "Not on the list", the list's suggestion picked, Correct, why, and no Post or Adjust; a callout
  above names them. Charge Defaults and GL Account Mappings pick from the list (`chargeOptions`; a value off it shows as such).
  The browser's copy of the rules: `src/utils/chargeCodes.js` (parity test `chargeCodes.parity.test.js`), the shared list
  `src/hooks/useChargeCodes.js`.
- **Tests**: tests/charge-codes.test.js (58 on the CI replica: an imported shipment with lines named before the list, every block,
  the corrections, the GL hold, the carriers' codes); tests that typed an alias now type the name (`tests/helpers/charge-codes.mjs`
  `ensureChargeNames` adds a name a test needs); Vitest `CostLineForm.test.jsx` (8), `MdmChargeCodeListPage.test.jsx` (5),
  `chargeCodes.parity.test.js` (4).

### 8.71 Space configuration, contract first (2026-12-12, TKT-PH7H6Y, phase 1 of 3)

Mockup "Space configuration, contract first", https://claude.ai/artifact/5HKaMydVHNEYuwn7ULqEJK (the user's answers 1–11 and
their own arrangement, 2026-12-11; ed. 3i adds the four fields the earlier editions didn't draw, question 12, open). The bug
behind it: adding a configuration forced carrier → contract → reference and filtered by nothing else. Phase 2 (steering on the
shipment, S1–S10e) and phase 3 (the Dashboard views, D1–D6) follow; plan `wiggly-kindling-castle.md`.

- **The form is a page** inside Space Configurations (Add, Edit and Renew; Back to the list), Trade Horizon Next, because the
  arrangement's first row needs about 2,000 px (rows wrap below that). `src/components/spaceConfig/`: `SpaceConfigurationForm.jsx`
  (the boxes), `ContractField.jsx`, `ContractFinder.jsx`, `CustomerField.jsx` (+ its lookup), `AddRoutingModal.jsx` (its POL and POD
  are `PortLookupField.jsx`),
  `WeekPlanner.jsx`, `scfStyles.js`. It joins the unsaved-changes guard (`useUnsavedChanges`, §8.64 phase 3).
  - **Contract box**: Contract · Carrier · Reference · POL · POD · Service code · Customer, then Valid from · Valid to · Confirmed
    TEU, then the contract's summary.
  - **Customer and lines**: the reference's routing lines (ticked, they share the TEU), the routings added here, ＋ Add a routing,
    and the commodity (a picker only when the contract has several codes).
  - **Space on this contract**: Allocation by · Overbooking, the ISO-week planner, the contract's configurations as a timeline,
    the verdict.
  - **Alerts, minimum and holds**: a fold (`FoldSection`) under "Space on this contract", closed to start with (the user's answer
    to ed. 3i question 12, "fold the holds"). Folded, one line says the alert, the minimum, the holds rule and whether there are
    notes; open, the utilisation alert slider, the minimum commitment, CargoDesk's or an own hold rule (days held, days before
    ETD, release or flag) and the notes. A minimum above the period's confirmed TEU or hold days outside 0–90 stop Create.
  - Create sits below every box. A save that leaves `holdOwnRule` out (an older API caller) keeps the stored rule.
- **The contract first** (answers 1–3, 10):
  - **Type-ahead**: Contract searches the number and reference only, Active contracts. A contract is taken only when picked (a
    click, or Enter on the highlighted one).
  - **Carrier**: filled from the contract. Typed first, it narrows the search; changing it clears the contract, reference and
    lines.
  - **The magnifier's finder**: POL, POD (linked ports match), customer (the named account; open contracts too), valid on,
    drafts, carrier chips. One row per fitting line; Use takes the contract with only that line.
  - **Endpoint**: both use GET `/api/allocations/contracts` (`q`, `carriers`, `pol`, `pod`, `account`, `validOn`, `drafts`,
    `include`, `limit`), local and `contract_source=remote` alike. Each contract comes with its legs and routings, `fits` (the
    lines that match the ports) and the configurations already on it. `ctx.hydrateContractRows` is exposed by
    routes/contracts.js for it. The old form loaded only the first 50 contracts (GET /api/contracts' default limit).
- **The customer** (answers 4–6): defaults only from the contract's named account ID; a contract that keeps the name only
  leaves it empty, with a note. A request that leaves `customerId` out gets the same default on the server (as before);
  sent empty, it is any customer. Another customer is allowed: the API answers `notNamedAccount: true` (by ID, or by name for a
  name-only contract), shown on the form and on the list. The server no longer forces the named account. The lookup lists every
  customer, the named account and its group first (GET `/api/allocations/customer-group?customerId=`, `resolveCustomerGroup`),
  in two columns: name, and ID with Copy.
- **Scope, ports and service** (answers 7 and 9):
  - **Ports**: the ticked lines (and routings added here) fix POL and POD ("fixed"); otherwise they are entered ("enter it"). A
    contract with no lines and nothing added stores the configuration's own POL/POD (an "open contract").
  - **Service code**: every loop code on the contract's lines is an option. Several → All (`loop_code` '', the default: booking
    searches every service the contract supports) or one code, which ticks the lines sailing on it. One code → filled in and
    locked. None → any, or typed.
  - **Routings added to one configuration**: POL/POD pairs in `allocation_own_routings`, id `ARTG-…`, the contract untouched.
    They read back in the order saved: rows saved together get increasing `created_at` (2026-12-21; two in one millisecond used
    to come back in the order of their random ids, which made space-config-contract-first's /match check fail about half the time).
    Real UN/LOCODEs in Port Locations, POL ≠ POD, not already a line on the contract. A linked-port twin of a line is a
    `warnings` entry in the response, not a refusal. Taking one off that a linked shipment travels on is refused (409).
    The pop-up's POL and POD are look-up fields (2026-12-16, mockup edition 3l, the user's "add a autoresolution and lookup option
    as per our design defaults"; `PortLookupField.jsx`): a UN/LOCODE or a place name, the matching ports listed under the field
    (`api.ports.search`, code or name); an exact UN/LOCODE is taken as typed once Port Locations knows it, and a name that only one
    port matches, or exactly one port's name, is taken on Enter, Tab or leaving the field (`onePortFor`; with several, nothing is
    taken until one is picked). The in-field magnifier opens the shared port lookup (`PortPickerModal`, which takes an
    `initialSearch`) on what was typed. A five-letter text that isn't a known code is searched as a name, not refused.
  - **Duplicates**: same scope (a shared ticked line; an added pair; an open contract's POL/POD), services that overlap (All
    overlaps every code), same customer and commodity, overlapping periods. The mirror for the form: `findClashes` in
    `src/utils/spaceConfigRules.js`.
- **Allocated by ISO week: the planner** (answers 8, 11, S5):
  - `allocations.week_reading`: 'period' (the default) = the Confirmed TEU for the whole period, spread evenly over its ISO
    weeks (whole TEU, the remainder to the first weeks); 'week' = the same figure every week.
  - `allocation_weeks (allocation_id, week = the Monday, teu)` holds each week's TEU as planned. A week only partly in the
    period gets a full share. Any week can be changed, as long as the weeks add up to no more than the confirmed TEU plus the
    overbooking (else 400 "The weeks add up to N TEU, M more than …"). A new Confirmed TEU or new dates spread it again.
  - **Migration (startup, once)**: a weekly configuration saved before the planner became `week_reading='week'` with every week
    at its old TEU, so its space didn't change.
- **Overbooking** (answer 11): `overbook_mode` ('' off, 'pct' % of the Confirmed TEU, 'teu' TEU on top) and `overbook_value`.
  Allocated by Period it is room above the space (`overbookTEU`). By ISO week it is planned into the weeks, nothing on top. Phase
  1 stores, shows and checks it against the planner only; its effect on booking (the warnings, the steering pick) is phase 2.
- **One reader for a configuration's space**: `lib/space-plan.js`, browser twin `src/utils/spacePlan.js` (parity test).
  - **Functions**: `weekPlan`, `overbookTeu`, `spaceOf(config, monday)`, `periodSpaceOf`, `spaceOverRange`, `overbookRoomOf`,
    `spaceLabel`.
  - **Fields the API adds**: `spaceTEU` (the space for the week shown, or the period), `periodSpaceTEU`, `overbookTEU`,
    `plannedWeeks`, `ownRoutings`, `notNamedAccount`, and `plannedTEU` on each week.
  - **Who reads them**: the space badge (server.js) and the overage message (`ctx.spaceForDate`), Where to book's free space,
    the list and its week breakdown, the bell, the shipment form's contract picker, Contracts & Schedules' space panel, the
    Dashboard and Landing totals (`teuOverRange` / `periodTeuOf` read the planned weeks), and Lane Steering's labels.
  - **`allocatedTEU` stays the typed Confirmed TEU**: never multiply it by weeks.
- **`/match`**: open-contract configurations by their stored POL/POD (linked ports included); added routings by their pair
  (`matchedOwnRoutingId`; `matchedRoutingId` stays empty, since it is no contract routing); service All fits any sailing.
- **Tests**:
  - **New**: `tests/space-config-contract-first.test.js` (82 on the CI replica: every rule above, the finder, the group).
  - **Updated**: tests/space-config-lines (All and another customer, the user's new rules); weekly-space, where-to-book,
    steering-verdict and cypress where-to-book send `weekReading: "week"` (they test "the TEU every week").
  - **Vitest**: `spacePlan.parity.test.js` (26), `spaceConfigRules.test.js` (17), `SpaceConfigurationsPage.test.jsx` (the
    form's six).
  - **Cypress**: `space-config-form.cy.js`; space-holds' form test opens the fold.

### 8.72 Steering on the shipment: Where to book, prices, reason codes (2026-12-13, TKT-H1RG0U, phase 2 of 3)

Mockup "Space configuration, contract first", https://claude.ai/artifact/5HKaMydVHNEYuwn7ULqEJK, the steering view (S1–S10e, D1,
D3, all decided 2026-12-11). The user's answers when phase 2 started (2026-12-13): the S10c block only in Where to book and the
contract search; reason codes built like Charge Codes, no mockup; one Where to book pop-up for Contracts & Schedules and the New
Shipment form. Epic TKT-DSWSBQ; reason codes were TKT-JD3KC8. Phase 3 (the Dashboard views) follows.

- **Reason codes** (`reason_codes`, `lib/reason-codes.js`, `ctx.reasonCodes`, `routes/reason-codes.js`):
  - **Functions**: `steer_against` (booking lower than an option with space, S2), `steer_without` (going without the steering,
    S8), `space_skip` (skipping a space configuration on a lane no steering covers, D3). A code lists the functions it can be
    picked for; `needs_note` asks a typed note (Other). Since 2026-12-21 each code has an Active switch, and the last active code
    of a function can't be switched off (§8.76).
  - **Seeded once** on an empty table: the mockup's five steering reasons and Other, and the four space-skip reasons the contract
    picker had (`SKIP_REASONS`, now codes EXHAUSTED, CARRIER_DIRECT, CUSTOMER_REQUEST, OPERATIONAL_EXCEPTION; an old stored
    lower-case value still matches its code).
  - **API**: GET `/api/reason-codes` (?function=, ?all=1 for retired ones), `/functions`; POST/PUT/DELETE for admins and trade
    managers. A code a shipment carries (steering or skip reason) is retired, not removed (409).
  - **Screens**: Master Data → Reason Codes (`MdmReasonCodesPage.jsx`, under Lane Steering, Trade Horizon Next): the list, a filter
    by function, the dialog with the functions as ticks, retire. Pickers read `useReasonCodes(fn)` (src/hooks, cached per
    function; the page calls `reloadReasonCodes`).
  - `check(fn, code, note)` → `{ code, label, text }` (text = the label, with the note after Other) or `{ error }`.
- **The price for the shipment's own containers** (S10–S10e, `lib/contract-price.js`, pure):
  - `priceFor({ rates, containers, routingId, date, usd, isOceanFreight })` → `{ totalUsd, lines, missing, unconverted, complete }`.
  - Each container type's rows × its count; a flat ocean-freight row (no type) prices every type; rows with no type once per
    container they apply to; per B/L once; per kg / per cbm on the containers' weight and volume.
  - **`contract_rates.applies_to`** (S10a, marked on each rate row): '' every container, 'reefer', 'dg'. In the monolith, the
    Contract Management Service (schema, `mapRate`, save) and the contract editor's "Applies to" column (`MdmContractsPage.jsx`).
  - **Reefer** (S10b): its own type's rows, else the dry type's (20 → 20DC, 40 → 40HC, 45 → 45HC) plus the reefer rows.
    **Non-operating reefer** (S10d): its dry type, no reefer rows. **Validity** (S10e): the rows valid on the ETD, else on the
    cargo-ready date. **Routing**: the booked line's rows plus the contract-wide ones.
  - **USD**: every amount through `ctx.usdConverter()` (the FX rates, and the dollar pegs of AED, SAR, QAR, OMR, BHD, JOD in
    `toUsd`: until now an amount in those was read 1:1 as dollars). Not the stored `amount_usd`.
  - **Missing** (S10c): a type the contract doesn't price → `missing`, the total incomplete, never best rate, and
    "The contract does not support the following container types: …". A contract with no rate rows at all prices none (on the
    user's database only AUDIT test contracts have none, 2026-12-13; tests give their contracts a rate).
  - **Where it is served**: each Where to book option's `price`, and `/api/contracts/match`'s `price` per match when given
    `?shipmentId=` (only a shipment the caller can see) or `?containers=40HC,40HC,20DC-DG,40RF-NOR` (the New Shipment form's typed
    containers, one token each, `-DG` / `-NOR` flags; `containersFromParam`, browser twin `containersParam` in
    `src/utils/steeringBooking.js`). The picker's old total (every rate row added once) is gone.
- **Where to book's statuses and the pick** (`lib/where-to-book.js`, S1, S3, S4, S6):
  - Each option: **available** (a configuration with real free space ≥ the shipment's TEU, or order only), **overbooking** (fits
    only with a Period configuration's overbooking room, `overbookTEU`), **full** (past even that), **unpriced** (S10c),
    **skipped** (as before). Each option also carries `routingId` (the line that covers the route).
  - **The pick** (S6): the first available; only when none, the first with room in its overbooking; else the first full one
    (which then gets the warning). An unpriced option is never the pick. `bestRank`: the lowest complete price.
  - **Against the steering** (S2, S4): booking an option while a higher one is available. Booking #1 while it is full, or an
    option inside its overbooking, isn't.
  - **A saved shipment isn't counted against itself** (audit TKT-OUGJ89 A1, 2026-12-16): `matchAllocations(…, { shipmentId })`
    reports per configuration how much of the shipment its figures hold (`ownConfirmedTEU`, `ownPendingTEU`: nothing once its
    booking is rejected, only what the carrier confirmed of a partial confirmation), and the statuses and the pick judge the room
    as free space plus that. The figures shown stay the configuration's own.
  - **Escalations** (`lib/booking-escalations.js`): an unpriced option stays usable in the alternatives, its note saying what
    the contract doesn't price (the S10c block is only Where to book and the contract search); the no-answer switch follows the
    pick and passes it by.
- **Booking through Where to book or the contract search** (`lib/steering-booking.js`, `ctx.steeringBooking`):
  - The shipment's save (POST /api/shipments with the form's `containers`, PUT /api/shipments/:id) takes `bookedFrom`
    ("where-to-book" | "search"), `steeringReasonCode` + `steeringReasonNote`, `overageAcknowledged`. Without `bookedFrom`
    nothing changes for other callers.
  - **Checked before the write**: the price (400 `CONTRACT_UNPRICED`); booking lower than an available option needs a
    steer_against code; the search on a steered lane needs a steer_without code (400 `REASON_REQUIRED`); past a configuration's
    space and its overbooking needs `overageAcknowledged` (409 `OVERAGE` with the facts).
  - **Unsteered** (D1): from the search on a steered lane, `steering_mode='unsteered'`, no space configuration
    (`allocation_id` cleared), verdict `unsteered`, History "Booked without steering". A booking from Where to book sets the mode
    back to ''; a contract change any other way clears it, the escalation's rebook included (audit A4). A copy never carries it
    (COPY_SKIP, A3); a split part does (same order, same contract).
  - **History**: BOOKED_OUT_OF_ORDER (with the code's words), BOOKED_WITHOUT_STEERING, BOOKED_INTO_OVERBOOKING (no warning was
    shown), SPACE_OVERAGE (the warning was shown, booked anyway); the space events carry their facts.
  - **D3**: on a steered lane the steering's reason replaces the space-skip reason; `space_skip_reason` (now a code, its words in
    History and the message, `spaceSkipNote` for Other) stays for lanes with no steering line.
  - **The badge** (`recomputeSpaceBadge`): '' | `overbooking` (inside the room) | `exceeded` (past it), shown "In overbooking" /
    "Space exceeded"; the old `warning` from an overage reason is gone.
  - **Again at Send** (S7): GET `/api/shipments/:id/space-check` → `{ over, intoOverbooking, overBy, … }`; Send Booking Request
    shows the same warning while the shipment is over, with Send anyway (never blocked). It and the overage check read
    everyone else's figures (`ctx.allocationFigures(id, date, { exceptShipmentId })`) and put the shipment on top: its
    `confirmedTEU`/`pendingTEU` are the other shipments' (audit A1). The badge is re-checked on an overbooking change too (A2).
- **The screens**:
  - **`src/components/shared/WhereToBookDialog.jsx`** (Trade Horizon Next, portaled): the options as cards (the pick,
    overbooking, full, can't be booked; the space bar `SpaceBar.jsx`: confirmed, pending, the overbooking zone; the buy price
    with Lines; best rate), "After booking on option N", the verdicts (blocked, against with its reason picker, into the
    overbooking, over), "Don't use the steering: search contracts…" → a steer_without reason → the contract search.
    `OverageWarning` ("<carrier> may reject this booking", Book anyway / Send anyway) is shared by the pop-up, the search and
    Carrier Booking.
  - **The contract search** (`ContractPickerModal`, ShipmentFormPage.jsx): on a steered lane it opens as the pop-up; after "Don't
    use the steering" it lists the contracts with the reason, the way back, no space configurations. Every contract with the
    server's price; an unpriced one can't be taken. A configuration past its space and overbooking: the warning
    (`OVERAGE_REASONS` gone); into the overbooking, a note, no warning. Skip reasons are space_skip codes. Its pick goes to the
    save with `bookedFrom: "search"`. Since 2026-12-21 it is the contract lookup's table (§8.75).
  - **Where it opens**: Contracts & Schedules (Change Contract; with no contract, the steering block's "Where to book"), the New
    Shipment form's contract step (`ContractField`, typed containers), the contract-mismatch pop-up (the saved shipment).
  - **Contracts & Schedules' steering block** (`SchedulesParts.jsx`): the tags booked here / booked unsteered · not counted /
    the pick / overbooking / full / can't be booked / order only / skipped; the Overbooking figure; the lines for unsteered (with
    its reason), out of order (with its reason), over the space or in the overbooking, each with Open History.
- **Tests**: backend `tests/contract-price.test.js` (16), `tests/reason-codes.test.js` (15), `tests/where-to-book-phase2.test.js`
  (32), `tests/contract-applies-to.test.js` (10, local and remote); `tests/where-to-book.test.js` reads the S6 pick. Vitest
  `steeringBooking.test.js` (14, parity of the container parameter), `WhereToBookDialog.test.jsx` (9),
  `MdmReasonCodesPage.test.jsx` (5), two steering-block cases in `SchedulesParts.test.jsx`. Cypress `where-to-book.cy.js` (the
  pop-up and a reason code) and `where-to-book-dialog.cy.js` (full + the warning, unpriced, unsteered).

### 8.73 Dashboard → Steering's views: unsteered bookings, customer performance, carrier count (2026-12-19, TKT-9EH01S, phase 3 of 3)

Mockup "Space configuration, contract first", https://claude.ai/artifact/5HKaMydVHNEYuwn7ULqEJK, the Dashboard views (D1, D2,
D4–D6 and S9, all decided 2026-12-11). Epic TKT-DSWSBQ. The user asked for phase 3 on 2026-12-19 ("do the CI, phase 3 and 5").

- **Where**: Dashboard → Steering, a pill nav over four views on the Dashboard's dates and carrier filter, one lane picker for all
  (`src/components/dashboard/SteeringViews.jsx`; the view picked is kept for the session in `cd_dashboard_steering_view`):
  **Steering** (the report, Story 4: `SteeringReport.jsx`), **Unsteered bookings** (D4, `UnsteeredBookings.jsx`), **Customer
  performance** (D5, D6, `CustomerPerformance.jsx`), **Carrier count** (D2, `CarrierCount.jsx`); shared styles, the data hook,
  tags, reason chips and the four kinds' colours in `steeringViewParts.jsx`. Styled with the Dashboard's own Trade Horizon tokens
  (HZ), like the report; the Dashboard's other tabs wait for the "Dashboard in Next" mockup (CMBB7saJ…, questions open).
- **The report** gained the phase 2 verdict it never showed: **Without steering** (`unsteered`, counted in the rate as not
  followed, but missing from the bar, the legend and the label). Each shipment's reason is listed, not counted (S9). With the tab's
  picker its own lane select is hidden (`onLane`, `onLanes`).
- **Rules**: `lib/steering-dashboard.js` (`ctx.steeringDashboard`); routes in `routes/where-to-book.js`:
  GET `/api/reports/steering/unsteered`, `/customers`, `/carriers` (the report's params: from, to, carrier, lane, office; scoped
  like the Shipments list; each answer carries `lanes`, the lanes in the dates before the lane is applied) and PUT
  `/api/reports/steering/thresholds` (admin + trade_manager). The shipments: ETD, else cargo-ready date, in the dates.
  - **Space** comes from `ctx.spaceConfigsIn(from, to, { trendMondays })` (`routes/allocations.js`), the Contract Consumption rule
    (TKT-8RC5E2): space held per period counts whole (its Confirmed TEU and every booking on it, whatever its ETD), weekly space the
    range's weeks and the bookings sailing in them; with `trendMondays` each configuration's figures per week too (period space
    spread evenly over its weeks, `spacePlan.evenShares`).
  - **Unsteered bookings** (D4): the shipments with `steering_mode = 'unsteered'`, by contract (SPOT per carrier): the rank on the
    steering (`steering_rank`) or "not on it", the configurations on that contract with their steered use, "+N unsteered beside
    it" (D1), shipments, TEU, the reasons (listed), and **buy vs the pick**: `ctx.whereToBook.priceForShipment(row, contractId,
    routingId)` (new: a contract's price for a saved shipment's containers, lib/contract-price.js) for the booked contract and
    for the steering's pick when it was booked (`steering_line_id` + `steering_pick.rank` → `lane_steering_options.contract_id`);
    only when both are complete. Figures: shipments, TEU and their share of the dates' TEU, the buy difference in USD.
  - **Customer performance** (D5, D6): one row per principal (`principal_id`, else the name) and per customer holding space of
    their own (a configuration with `customer_id`): space held (`space` over the dates), used (confirmed), pending, use %,
    shipments · TEU (a cancelled one counts as a shipment, its TEU not), followed of those in the steering rate, unsteered (count,
    TEU, reasons), cancelled (count, %), rejected by the carrier (booking Rejected), the weekly plan (weekly configurations:
    planned against booked). Amber (D6): use under `dashboard_low_use_pct` (70) or cancelled over `dashboard_cancel_pct` (10),
    app settings, defaults when unset. The split per customer (the hover card): TEU per contract and kind, "in their space".
    The trend: the 6 ISO weeks ending with the first week of the dates (`trendMondaysOf`), the Contract Consumption trend's
    anchor (the Dashboard mockup's question 3 would move both).
  - **Carrier count** (D2): every booked shipment (not cancelled, not rejected, not a hold that went back unsent) by carrier, TEU
    split **steered** (Central the usual way) / **unsteered** / **spot** / **customer own**. By contract, **one row per contract**
    (since the audit of 0.91.24, A1: it was one per configuration): its configurations in the dates added up (space, overbooking
    room, steered = their confirmed + pending), and once for the contract, within the configurations' own dates (weekly: the
    range's weeks) whatever the dashboard's dates, the unsteered bookings and the Central ones on none of its configurations
    ("+N outside your space", a skipped space): what the carrier counts against the allocation. The state: % used and TEU left /
    into the overbooking / past it ("the carrier may reject"). Central contracts booked in the dates with no configuration: "no
    space configuration to compare".
  - Pure exports for tests: `unsteeredView`, `customerView`, `carrierView`, `kindOf`, `trendMondaysOf`, `thresholdsOf`.
- **Screens**: KPIs and a by-contract table (Unsteered); vertical bars of held against used + pending with the 70 % line, a 6-week
  trend per customer on one scale (the 8 customers holding the most space; the table lists everyone), the hover/focus card, the
  table, the thresholds with Change for admins and trade managers (Customer performance); the split table with a stacked bar and
  the by-contract table (Carrier count).
- **Tests**: backend `tests/steering-dashboard.test.js` (33; shipments sailing 250 days out, so no other file's data falls in
  its dates). Vitest `SteeringViews.test.jsx` (9). Cypress `steering-dashboard.cy.js` (5, Edge; shipments sailing today, inside
  the Dashboard's opening week).

### 8.74 Dependants: problems kept, re-checked when what a shipment relies on changes (2026-12-19, TKT-YQA22N, validation phase 5)

Epic TKT-H2C02L ("validation must be constant", the user, 2026-11-05), plan `~/.claude/plans/cargodesk-validation-constant.md`
design 5; its screens are the approved phase 0 mockup "Fix It Where It's Wrong" (https://claude.ai/code/artifact/59f82671-bcbb-4cf2-b5b3-5e1e3ac76acb,
screen 2: an export office deactivated, "1 to fix" in the header, the bell's link). The user asked for it on 2026-12-19 ("do the CI,
phase 3 and 5"). Re-check on open (phase 4, §8.64) only finds a problem when someone opens the shipment; phase 5 finds it when the
cause happens, so a shipment nobody opens isn't left broken unseen. The fix still happens on screen, at the field (design 3).

- **The problems kept** (`validation_issues`, `lib/validation/issues.js`, `ctx.validationIssues`): a shipment's problems under
  today's rules (`ctx.shipmentProblems(id)`, routes/shipment-ops.js: the check on open's loader, now shared) synced into one open row
  per problem (`issue_key` = field:rule:leg): new ones raised with their cause, gone ones cleared (the row stays, with what cleared
  it). A Completed, Cancelled or deleted shipment keeps none.
- **What a shipment relies on** (`lib/validation/dependencies.js`, one map): an **office** (deactivated or reactivated: its
  shipments on either side; the office rules), the **Charge Codes list** (a code added or edited: the shipments with lines under
  its old or new names; a line is off the list only when no code, retired ones included, has its name, so the change that matters
  is a name the list gains), a **carrier's times** (Track & Trace, vessel schedules, port calls, arrival notices through
  `setLegTime`, lib/track-trace.js: a carrier's message is never refused, so a date that breaks the route shows here), a
  **contract** and a **customer** (kept in the map for the next rules; no rule reads a customer yet). Each entry names the rules it
  can break.
- **When it runs**, always in the background on one queue (one job at a time, a shipment queued twice checked once; the answer
  never waits; a shutdown stops it and waits for the running job before the database closes, `stop` + `drain` in
  gracefulShutdown, audit of 0.91.24 A2): the hooks call `dependantsChanged(kind, key, cause)` (PUT /api/offices/:id when `is_active` changes,
  lib/charge-codes.js create/update, lib/track-trace.js setLegTime); opening a shipment syncs what its check found (`syncLater`,
  GET …/check); any successful write under /api/shipments/:id re-checks a shipment that has open problems (`afterSave`, a
  server.js middleware: a save can't add a problem, so only those can change); and an **hourly re-check** of every open shipment
  catches what no hook reported (`sweep`; not under NODE_ENV=test; admins can run it now, on the queue: `sweepNow`).
- **The baseline**: the first hourly run, and the first after `RULES_VERSION` changes (bump it when a rule is added or changed),
  records what is already there with cause `baseline` (app setting `validation_issues_rules`), so the problems old shipments had
  before (455 of 492 on the user's database when rule A came in) don't flood the bell; they show when the shipment is opened.
- **Causes**: { kind: office | charge_code | carrier_times | contract | sweep | baseline | open | save, key, label, text ("Dependants
  A was deactivated"), by, at }, its kind also in `cause_kind` (indexed: the bell reads only the kinds it shows, audit A4). The
  bell shows a change elsewhere and the hourly re-check; not the baseline, nor a person opening or saving the shipment (they are on
  its page). A problem kept as opened or saved takes a dependency's cause when that dependency's re-check reaches it and its rules
  explain it (audit A3: opening the shipment before the re-check got there kept it out of the bell).
- **Routes** (routes/validation-issues.js): GET /api/validation-issues/mine (the bell: shipments the user can see, newest first,
  `?limit`), GET /api/shipments/:id/validation-issues (its open problems with causes), POST /api/validation-issues/sweep (admins).
- **Screens**: the shipment header's **"! N TO FIX"** (`CheckCountPill`, src/components/shared/ShipmentCheck.jsx, after the
  movement type) counts the live check and opens the first problem's field; no green chip when it passes (the header's compliance
  chip already reads CLEAR, unlike the mockup). The bell's **Needs a fix** (App.jsx): each shipment with its first problem, the
  cause, who and when, "Opens <page> at the field"; dismissed until tomorrow like the bell's other items. Both only point: the link
  sets `requestCheckFocus(page, field)` and opens the page, and the summary there focuses the field (`goToCheckProblem`).
- **Tests**: backend `tests/validation-dependants.test.js` (23: an office deactivated raises its shipments' problem with the cause,
  the bell, the check, a fix clears it, a retired charge code keeps its lines valid, a cancelled shipment keeps none, the re-check
  and its baseline, 401/404). Vitest `ShipmentCheck.test.jsx` (+3: the count, the link to another page, the same page). Cypress
  `validation-dependants.cy.js` (3, Edge: the bell, the header's count, the fix).

### 8.75 The contract lookup: the contract search as one table (2026-12-21)

The request: redesign the contract lookup for lanes without steering on Option A of the September Contract Consumption mockup
(4BNCe9xB…), with the Best Buy Rate in place of Consumption, the reference in place of Routing and the routing count under the
contract number; "the picker from the link is more advanced, and gives more clarity". Mockup
https://claude.ai/artifact/AEzqoSoEjAgKE1q61kfmWp (source `mockups/contract-lookup.html`, real rows of Shanghai → Jebel Ali); its
seven points were decided as drawn ("All seven, build it").

- **Where**: the contract search (Central) on a lane no Lane Steering line covers, and after "Don't use the steering" on one that
  is (§8.72). `ContractPickerModal` (ShipmentFormPage.jsx) still opens Where to book first on a steered lane and otherwise renders
  `src/components/shared/ContractLookup.jsx` (Trade Horizon Next, portaled, the shared Modal at 1,240 px; the table scrolls
  sideways in a narrower window). The callers are unchanged: Contracts & Schedules (Add/Change Contract → Central → Search
  contracts, `nextStep="sailings"`), the New Shipment form's contract step, the contract-mismatch pop-up.
- **The table** (`buildLookup`, `src/utils/contractLookup.js`, pure): a row per contract number, with "N references · F of A
  routings fit" or "1 routing" under it; Carrier; Named account, marked "Not this shipment's principal" when it isn't the
  shipment's principal (by id when both have one, else by name; listed, never hidden); Commodity (9999 = FAK, others by their
  registry name); Service code; Validity; Rates USD; Reference; Best buy rate; Remaining. A number with several references opens
  into a row per reference; a reference opens into its route lines: service, PKU → POL → Via origin → Via destination → POD →
  DEL (PKU/DEL only with carrier haulage), the routing's name, days and match kind, its buy price with Lines, "Then: the sailing
  search, POL → POD via X" where one follows, and **Use this routing**, then Confirm selection. At most six numbers start open;
  more start closed but for the cheapest and the shipment's own.
- **Best buy rate**: the server's price for the shipment's containers (lib/contract-price.js, S10). A number shows its cheapest
  routing; numbers run cheapest first; "Best rate" on the cheapest route line when two or more are priced; a routing that can't
  price a container type says "No 45HC rate", sits last and can't be used (S10c). With no containers yet, no prices and the
  search's own order.
- **Rates USD**: each of the shipment's container types' ocean freight, from the price's new `types` (`{ type, priceAs, count,
  oceanUsd, missing }`: "as 40HC" for a reefer priced at its dry type, "no rate" for a type it can't price), a range where a
  reference's routings differ. Before there are containers, the contract's own: `/api/contracts/match` now puts `oceanRates` on
  every match (`contractPrice.oceanRates`: the per-type, per-container ocean freight rows on the routing and the date, in USD
  through `ctx.usdConverter`; null where a currency can't be converted).
- **Space configurations in the rows**: each from `/api/allocations/match` sits on every routing it covers (`routingIds`, else
  the matched one); two on one routing, the first that takes the shipment. Remaining = space − confirmed − pending, with any
  overbooking (N TEU left / Into overbooking / Full); the column shows only when a row has a configuration. Using such a routing
  books into the configuration, the routing picked travelling as `matchedRoutingId`; past its space and overbooking Confirm shows
  `OverageWarning` first (Book anyway: `overageAcknowledged`, `spaceSelection` "overbooked"). A full reference shows another
  reference under the same number that fits (spaceSuggestions' checks) with the buy difference; that one is tagged Suggested and
  a booking on it is "suggested". The **skip reason** (space_skip) is asked at Confirm only when the routing picked has no
  configuration while another row's configuration has room for the shipment (`roomElsewhere`; one whose contract can't price the
  containers doesn't count). Contracts are no longer locked behind "Skip space configurations", and "Allocation exhausted" is no
  longer needed as a reason (the code stays in Master Data). The server doesn't require the skip reason; it logs SPACE_SKIPPED
  when one is sent. A configuration whose contract the search didn't return still gets its row.
- **After "Don't use the steering"**: the same table without Remaining and without the skip reason (D1: an unsteered booking
  counts against no configuration), "#N on the steering" on the steering's contracts, the reason with Change the reason and Back to
  the steering.
- **Booking**: `onSelectContract(match, booking)` / `onSelectAllocation(alloc, booking)`, booking `{ bookedFrom: "search",
  spaceSkipReason, spaceSkipNote, spaceSelection, steeringReasonCode/Note/steeringReason, overageAcknowledged }`; the save checks it
  again (lib/steering-booking.js).
- **Tests**: backend `tests/contract-price.test.js` (+8: types, oceanRates). Vitest `src/utils/contractLookup.test.js` (16),
  `src/components/shared/ContractLookup.test.jsx` (10), fixtures `src/test/contractLookupFixtures.js` (the seeded demo contracts and the
  mockup's CMDU example). Cypress `contract-lookup.cy.js` (3, Edge: the table, the skip reason kept on the shipment, the warning and
  a space overage); `where-to-book-dialog.cy.js` reads the lookup after "Don't use the steering".

### 8.76 Codes switched on and off instead of deleted: Reason Codes and Charge Codes (2026-12-21)

The request (after the contract lookup made "Allocation exhausted" obsolete): "allow the user to activate or deactivate them, this
way any company that uses specific codes can customize the reasons without having to delete them". A "Retired" checkbox already
existed in each code's dialog (reversible, hidden); mockup https://claude.ai/artifact/4G5XHgZjz6m9hqnaP4c5tS (source
`mockups/reason-codes-active.html`, the real lists) drew five points, all decided as drawn ("All five, build it").

- **The switch**: an Active switch on each row of Master Data → Reason Codes and → Finance → Charge Codes, one click either way,
  and the same switch in a code's dialog in place of "Retired" (`src/components/shared/ActiveSwitch.jsx`: `ActiveSwitch`,
  `ActiveFilter` = All · Active · Inactive with counts, `byActive`). An inactive row is greyed and says since when; the header
  counts "N ACTIVE · M INACTIVE". No schema change: `retired_at` is "inactive since"; both lists' rows carry `active`, and PUT
  takes `active` or the old `retired`.
- **What inactive means**: a reason code isn't offered by any picker and `reasonCodes.check` refuses it; the shipments that carry
  it keep it and History keeps its words. A charge code isn't offered for a new cost line (`checkTyped` refuses it: "… is
  inactive on the Charge Codes list"); the lines that have it keep it and stay valid (`isListed`), and a carrier's code still maps
  to it on an automatic path (`fromCarrierCode`), since the carrier did charge it.
- **The last active reason of a kind stays on** (`lastOfKind`, lib/reason-codes.js): switching a code off, taking a kind off it,
  or removing it is refused (409) when it is the last active code of steer_against, steer_without or space_skip: "Keep at least
  one active reason for skipping a space configuration: Other is the last one. Switch another on first." Without it the contract
  lookup's Confirm, booking against the steering or leaving it would wait for a reason no one can give. The page shows the
  refusal above the list.
- **Other on Charge Codes stays on**: its switch is locked ("Always on") and lib/charge-codes.js refuses switching it off or
  removing it (409, `OTHER_STAYS`): a carrier's charge the list doesn't know lands on it and a line named off the list is told to
  pick it.
- **Remove** stays only for a code nothing carries (no shipment for a reason; no cost line, Charge Default line or GL mapping
  for a charge); everything else is switched off. "Allocation exhausted" is now redundant as a skip reason (the contract lookup
  sees a full configuration itself, §8.75); it stays in Master Data for the company to switch off.
- **Tests**: backend `tests/reason-codes.test.js` (+11: active both ways, an edit keeping an inactive code off, the guard on
  switching off, on taking the kind away and on removing, everything put back), `tests/charge-codes.test.js` (+7: active both ways,
  Other refused by `active` and `retired`, not removed, still active). Vitest `MdmReasonCodesPage.test.jsx` (+3: the row switch,
  the refusal shown, the filter) and `MdmChargeCodeListPage.test.jsx` (+3: the row switch and filter, Other locked with no Remove,
  a refusal shown). Cypress `reason-codes-active.cy.js` (2, Edge: a code off and on, off the pickers; Other locked).

### 8.77 Line agents: their own list under Suppliers, desks, and booking by e-mail (2026-12-23)

The request: "let's think the best way on how to handle the line agents and their profiles". The workflow (the user): the forwarder
works with the carrier's local line agent; the booking request names it (DCSA `carrierBookingOffice`), so it reaches the local or
country rep rather than the carrier's head office, and the agent plans the services asked for. Line agents had been carrier offices on
the carrier's profile since §8.53, and the Customers list still held 69 agent records left by tests of the old Carrier Agents.
Mockup https://claude.ai/artifact/KaaUFMeFtLp7X5X9E1vZ9Y (source `mockups/line-agents.html`, the real records); points 1–8 answered,
then "take a look at other TMS apps and use your best judgement. most important is to remove the agents from the customers list and
have the proper configs", which settled 9–12 on the common practice (SAP TM, GoFreight, Magaya; sources on the mockup).

- **One profile is one agency for one carrier** (forwarders keep separate profiles even when an agency acts for several lines). A
  profile is still a `carrier_offices` row, so shipments, Freight Audit's "Issued by", GL Export's creditor code, screening and the
  QA export are unchanged. New columns: `tax_number` (two profiles with the same number, spacing ignored, show "Same company", a
  hint only, nothing shared) and `desks` (JSON). The kind (own office or agent) was drawn and dropped ("pointless").
- **Desks** (`lib/line-agent-desks.js` = `src/utils/lineAgentDesks.js`, parity test): Bookings, Documentation & B/L, Import &
  release, Equipment & D&D, Accounts and General, each with e-mail, Cc, person, phone and hours. `deskFor` uses General whenever
  the desk wanted has no e-mail; `bookingContact` (Bookings, else General) is the DCSA booking office's `partyContactDetails`.
  The old single contact is the General desk: `contact_name/phone/email` are kept as its copy, and a save that sends only the
  old contact fields fills General (older callers and tests unchanged).
- **Master Data → Suppliers** (`MdmSuppliersPage.jsx`, hub like Finance and Locations; sidebar: Suppliers ▸ Carriers, Carrier
  Integrations, Line Agents). **Line Agents** (`MdmLineAgentsPage.jsx`, Trade Horizon Next): the list (carrier, based at, covers,
  desks as letters, creditor code, the Active switch of §8.76), a row opens the profile as a page
  (`src/components/lineAgents/LineAgentProfile.jsx`: company, desks with what the app sends to each, coverage edited here, services,
  hours, compliance, history), the edit form (`LineAgentForm.jsx`). `#mdm-carrier-agents` opens Line Agents. Routes:
  GET/POST /api/line-agents, GET/PUT /api/line-agents/:id, POST /api/line-agents/:id/coverage (`routes/carrier-offices.js`;
  rules `ctx.carrierOffices`: `lineAgents`, `lineAgent`, `agentDesk`).
- **The carrier's profile** keeps "Line agents" (who covers what, read-only, with its gaps and the route check; a name opens that
  agent's profile), Our account numbers and Connection. Its Offices and Coverage tabs are gone (point 4).
- **Where the app uses a desk** (point 3; it fills the address, a person presses Send): the DCSA booking office's contact (Bookings);
  Send by e-mail fills To by document (`SEND_DESK`: BR01 → Bookings, MB01 and DG01 → Documentation, with the desk's Cc; the route
  takes a Cc now); Freight Audit's **E-mail the dispute** on a disputed line (GET/POST /api/carrier-invoice-lines/:id/dispute-email:
  the issuing agent's Accounts desk, its Equipment desk for a D&D line, from the export office); the Arrival Notice page's **Ask for
  release** (GET/POST /api/shipments/:id/arrival-notice/release-request: the import agent's Import desk, from the import office,
  History "RELEASE_REQUESTED"). Both through `lib/agent-mail.js` and `AgentEmailModal.jsx`.
- **Booking by e-mail** (points 3, 9–11; `routes/edi.js`): a carrier with no DCSA connection is booked by e-mail. Carrier Booking →
  Details shows `EmailBookingSend` (`src/components/shared/BookingByEmail.jsx`) in place of Send: To = the booking agent's
  Bookings desk (General when empty), Cc, the BR01 built in the browser as the Generate dialog builds it
  (`src/utils/bookingRequestDocument.js`) and saved to Documents, sent from the export office (credit hold and the space warning
  first, as for a DCSA send). The address shows before sending and can be changed: `carrier_bookings.emailed_to` keeps it as the
  shipment's own, with "Back to the Bookings desk". New columns `channel` ('' DCSA, 'email'), `emailed_to`, `emailed_cc`; the
  message is `edi_messages` type `booking_email`, format EMAIL (apart from the DCSA `booking_request`, so Requested vs Carrier and
  the change-since-sent check never read it). Routes: GET/POST /api/shipments/:id/booking-request/email (request, again while
  Pending, an update once Confirmed), POST …/email/answer. **The carrier's answer is recorded by a person** on Booking & Review
  (`EmailBookingAnswer`): Confirmed with its booking number (≤ 35, DCSA), Rejected with the reason, Cancelled; it then runs
  through `applyCarrierState` as a DCSA answer (space, milestones, the booking e-mails to our people, an escalation on a rejection);
  an e-mailed update of a confirmed booking is confirmed directly under the number given. **Cancelling** a booking made by e-mail
  e-mails the same address on every path that cancels (the button, the shipment cancelled, an escalation's rebook, a split part put
  back: `cancelCarrierBooking`, audit A2): an unconfirmed request is cancelled at once, a confirmed one waits for the answer; when the
  e-mail can't go, nothing changes. An answer must fit the booking's state (audit A1), and only a BR01 goes as the attachment (A3).
- **"Book by e-mail" on the carrier** (Connection tab; `carrier_profile_settings.book_by_email`, PUT /api/carriers/:code/book-by-email):
  outside production the demo carrier answers every carrier with no connection; with this on it doesn't stand in for that carrier
  (`carrierIntegrationFor`), so it is booked by e-mail. In production a carrier with no connection is booked by e-mail anyway.
- **Customers clean-up** (point 7, done 2026-12-23 on the user's database after a backup): the 69 test agent records nothing used
  were deleted; Rotterdam Cargo Services B.V. and Delta Line Agents B.V. stay customers (39 shipments name them). The committed
  `db/cargodesk.sample-data.json` lost its 7 such records, their screenings, 3 legacy Line Agent party rows, and one test
  contract's named account (filtered in place, never re-exported from the real database).
- **Tests**: backend `tests/line-agents.test.js` (27: profile, desks, the old contact as General, same company, coverage on the
  profile, the list, history, the switch), `tests/booking-by-email.test.js` (31, a fake SMTP server: Book by e-mail, the desk
  filled in, sending with the BR01, a typed address kept, the answers, an update, the cancellation, a connected carrier refused, the
  dispute and release e-mails), `tests/carrier-offices.test.js` (+1: the booking office's contact is the Bookings desk). Vitest
  `lineAgentDesks.parity.test.js` (7), `MdmLineAgentsPage.test.jsx` (8), `BookingByEmail.test.jsx` (11, with the desk e-mail
  dialog). Cypress `carrier-offices.cy.js` now adds the agent and its coverage on Line Agents and reads the carrier's profile.

## 9. Data Flow Diagrams

The four diagrams in this section (shipment creation with auto-screening; contract recalculation;
OFAC sync scheduling; feature toggle gating) remain conceptually accurate and are not reproduced
again here — see the previous revision of this document (available in version control) for the
exact sequences. One addition:

### 9.1 Quote → Shipment conversion (new, v0.69.0)

```
User clicks "Convert to Shipment" on an Accepted quote
        │
        ▼
POST /api/quotes/:id/convert
        │
        ├─ INSERT shipments (only the columns the quote has values for)
        ├─ maybeAssignLineAgents() + importContractRates() if contractId set  (BUY side)
        ├─ for each quote_line: INSERT shipment_cost_lines (SELL side, source='quote')
        ├─ screenShipmentById()
        └─ UPDATE quotes SET status='Converted', converted_shipment_id=?
        │
        ▼
Response { quote, shipmentId, shipment: <full mapped shipment>, screening }
        │
        ▼
Frontend: setShipments(p => [shipment, ...p])   ← must happen before navigate("detail", id),
          or the SPA has no local record to render the new shipment's detail page from (§4)
        │
        ▼
navigate("detail", shipmentId)
```

---

## 10. Cross-Cutting Concerns

### Error handling

Unchanged from the last review — `api.js`'s `req()` wrapper surfaces `error`/`message` from the
JSON body and fires `toast.error()` for 5xx; `err(res, msg, status)` on the backend, no global
Express error middleware, unhandled promise rejections still uncaught.

### Transactions

**No longer "none."** The last review's blanket claim was already wrong by the time it was
written and is definitely wrong now: `db.exec("BEGIN")`/`COMMIT`/`ROLLBACK` wraps multi-statement
writes in 6 places in `server.js` and 10 more across `routes/*.js` (contracts' leg/rate saves,
customer writes, MDM bulk operations, system settings, test-case migrations). Not
**every** multi-statement write is wrapped — this was addressed as a deliberate sweep (Kanban
epic, "wrap remaining multi-statement writes in transactions"), not a blanket guarantee for all
future code, so a new multi-step write path should still be evaluated on its own merits rather
than assumed to inherit this automatically.

### Concurrency

Unchanged — still none modelled; `DatabaseSync`'s single-threaded serialization is still the only
protection against races.

### Authentication & authorisation

RBAC role list grown from 3 to 5 roles (§8.9); mechanics otherwise unchanged.

### Pagination

**Still accurate.** Implemented on: `port_locations`, `commodities`, `unlocodes`, `customers`,
`sanctions_entries`, `shipment_events`. **Still not implemented** on the main list endpoints:
`shipments`, `containers`, `cost_lines`, `tickets`, `allocations`, `quotes`, `carrier_invoices`.
This is one of the few claims from the last review that held up unchanged — see §11/H3.

> **Update (2026-09-19):** that "not implemented" list is itself stale — §11/H3 already records
> `shipments`, `quotes` and `carrier_invoices` as done, and `quotes` now runs on the shared table
> system (§8.23). Read §8.23 and §11/H3 for the current picture; this paragraph is left as written.

### Data integrity

**No longer accurate as stated.** The last review's own §11 table separately claimed this was
resolved, directly contradicting this section's blanket "no FK constraints are enforced" — that
internal contradiction is now fixed by checking directly: `PRAGMA foreign_keys=ON` is set
globally (`server.js` line 97) and real `REFERENCES` clauses exist throughout the schema (§6).
Referential integrity is genuinely enforced at the SQLite level, not just by application logic.

### Test infrastructure & CI

The backend suite is a `&&` chain of standalone `tests/*.test.js` files (73 as of 2026-09) run by
`npm test`; it **stops at the first file that exits non-zero**, so one early failure hides every
later file. Two rules keep it honest:

- **A CI database starts empty, including offices.** The seed script creates ports, carriers and
  the like, but no offices, and `emoOfficeId`/`imoOfficeId` have been required on shipment creation
  since v0.91.3. A test must therefore never look up "the first active SE/SI office" and assume one
  exists — it calls `ensureOffices()` (`tests/helpers/offices.mjs` for the backend runner,
  `cypress/support/offices.js` for Cypress). The helper reuses any active office that already
  exists and only creates a fixed fixture (`FX-FXFIX-SE` / `FX-FXFIX-SI`) when a department has none;
  its code is deterministic, so it is idempotent, and it reactivates the fixture if another test
  deactivated it. The name is artificial on purpose so it cannot collide with offices individual
  tests create. Before this, CI was red from v0.91.3: the first backend file failed and ~65 files
  never ran, and 19 of 26 Cypress specs died in their `before` hook.
- **The login limiter is per-IP and every test logs in.** `LOGIN_RATE_MAX` (15-minute window,
  default 20) is set explicitly in `.github/workflows/ci.yml`. The backend job uses **1000** — the
  earlier 200 was sized for 29 files and ran out around file 60 of 73. The Cypress job stays at 200
  because its 26 specs fit under it. A new test file adds a handful of logins, so revisit the number
  if the file count roughly doubles again.
- **No fixed date may lie ahead of today (TKT-WZ9QM1, 2026-12-03).** A fixed future date rots: once today
  passes it, a contract it ends is flipped to Expired by `expireStaleContracts`, can't be published
  ("Valid To is already in the past") and no longer matches; a statement filter ending there drops
  every line dated today. A fixed past date is harmless. Tests work future dates out when they run:
  `inDays(n)`, a `VALID_TO` of the year after next, or `scenarioDay("2028-…")` for a scenario written
  in a future year (the same ISO week and weekday of a year still ahead, so weekly space and week
  numbers stay as written). Found by running the whole suite with the clock moved forward
  (`tests/helpers/fake-clock.cjs`, `FAKE_CLOCK_OFFSET_DAYS`, loaded into the server, the services and
  the tests): at +400 days 3 files failed, at +1,600 days 2 more; all 5 fixed. 13 more files and specs had their
  whole scenario or contract validity fixed in 2027–2030; they were changed the same way before their dates came
  (7 backend files then passed at +1,600 days; the 6 Cypress specs were changed by reading them).

A faithful local reproduction of CI needs a database with no `pgdata/` (never wipe the real one):
clone the repo to a scratch directory, overlay the working-tree changes, junction `node_modules`,
and run there. Cypress additionally needs `ELECTRON_RUN_AS_NODE` unset (`env -u ELECTRON_RUN_AS_NODE`),
because the host sets it and the Cypress binary then starts as plain Node and fails to launch.

---

## 11. Known Debts & Improvement Opportunities

### Critical

| # | Issue | Status |
|---|---|---|
| ~~C1~~ | ~~No transactions on multi-step writes~~ | **RESOLVED** — see §10. Not exhaustive (a genuinely new multi-step write path isn't automatically covered), but the blanket "none" claim is false. |
| ~~C2~~ | ~~No authentication~~ | **RESOLVED v0.19.0** (unchanged from last review) |
| ~~C3~~ | ~~No FK constraints~~ | **RESOLVED** — confirmed directly this pass (§10); the last review's own §10/§11 contradicted each other on this exact point. |
| C4 | **`server.js`** — still the composition root (§5), 4,183 lines as of 2026-09-29 (it was 4,292; route extraction outpaced new helpers). Route handling has moved almost entirely to `routes/*.js` (46 files, 15,905 lines) — a much better split than the last review credited, but the file is still large and still owns schema/migrations, shared runtime helpers, and `ctx` wiring in one place. | Splitting the migrations block into its own module remains a logged, not-yet-executed follow-up. |
| ~~C5~~ | ~~No test suite~~ | **RESOLVED, and grown further** — 92 backend test files (`npm test`) and 18 frontend Vitest files (239 tests) as of 2026-09-29, both wired into CI (`.github/workflows/ci.yml`). |

### High

| # | Issue | Status |
|---|---|---|
| H1 | **`ShipmentDetailPage.jsx`** | **RESOLVED** — was 4,275 lines; now 2,811, with every section broken into its own routed page under `src/pages/shipments/` (§8.11). |
| H2 | **No migration framework** | Still true. Additive-only `ALTER TABLE` array in `server.js`, no version table, no rollback. |
| ~~H3~~ | ~~No pagination on shipments/tickets/cost-lines~~ | **RESOLVED for `shipments`, `quotes`, and `carrier_invoices`** — v0.78.0 (§8.18) gave `GET /api/shipments` real filter/sort/pagination and converted `ShipmentsPage.jsx` to use it, and wired the frontend up to `quotes`/`carrier_invoices`' pagination that already existed server-side but was never called with `limit`/`offset`. `tickets`/`shipment_cost_lines` remain genuinely unpaginated by design (§8.18's own scope note) — both are bounded per-shipment/per-board lists, not the open-ended, business-volume-scaling case this item was actually about. |
| H4 | **JSON stored in columns** (`container_types`, `imdg_classes`) | Still true. |
| ~~H5~~ | ~~No SQLite indexes beyond primary keys~~ | **RESOLVED** — 25 `CREATE INDEX IF NOT EXISTS` statements exist, covering the highest-traffic lookup columns (`shipment_cost_lines(shipment_id)`, `containers(shipment_id)`, `entity_events(entity_type, entity_id)`, `shipment_documents`, `shipment_parties`, and more). |
| H6 | **Hash-based routing (manual)** | Still true — no React Router adopted. |

### Medium

| # | Issue | Status |
|---|---|---|
| M1 | **No production process manager** | Partially addressed — Docker/Compose now exists (§3), which covers process supervision differently (container restart policies) than a PM2/systemd unit would, but neither is configured yet. |
| M2 | **Inline styles throughout** | Still true. |
| M3 | **`applyTheme()` mutates `T` globally** | Still true. |
| M4 | **FX rates fetched with no caching** | Not re-verified this pass. |
| M5 | **`entity_events` queried via `json_extract(meta, '$.shipmentId')`** | Not re-verified this pass — worth a direct check before trusting either way. |
| M6 | **Denormalised party names** on `shipments` | Still true, and now also true of `quotes.customer_name` and `carrier_invoices.carrier_code` following the same existing convention. |
| M7 | **`status_log` table kept for compatibility** | Not re-verified this pass. |
| M8 | **WebSocket clients never cleaned up** | Not re-verified this pass — the subscription model changed (§8.7) since the last review, so this needs a fresh look rather than being carried over. |
| ~~M9~~ | ~~ShipmentDetailPage section nav has no shared source of truth~~ | **RESOLVED** — see §8.11, `shipmentSections.js`. |
| ~~M10~~ | ~~Two unrelated "document" systems~~ | **RESOLVED v0.65.0** (unchanged from last review). |
| M11 | **Trade Horizon has two independent `HZ` token objects** (`shipmentDetailTheme.js` and `DashboardPage.jsx`) that must be kept visually consistent by hand, with two matching `apply…Theme` functions to call from `App.jsx` | Open (v0.91.5). Each edit to a shared token (a pill colour, a shadow) has to be made twice; nothing checks they haven't diverged. Consolidating them is a small refactor but was out of scope for a theming pass. |
| M12 | **Non-portaled `position: fixed` dropdowns inside glass cards** — `CommodityCombobox`, `PortCombobox`, `CarrierCombobox` still position from viewport coordinates | Open (v0.91.5). Same defect class as the Equipment Type and HS Code dropdowns that were just fixed with portals (§4). Not checked individually inside a glass card; the defect follows from how the CSS containing block works, so any placement under a `backdrop-filter` ancestor should be assumed affected until verified. **Update (v0.91.6): the same defect hit modals.** `ShipmentHeaderBar` rendered its Loop route, compliance, contract-mismatch and tracking-link modals and its Messages/Tickets drawers *inside* `#shphdr`, which has `backdrop-filter`; the overlay shrank to the header card and the Loop modal's × sat off the top of the screen, so it could not be closed. All overlays now render as siblings of the card (`ShipmentHeaderBar.test.jsx` guards it). A static scan of every component's JSX for a `<Modal>` or `position: fixed` element nested inside an element styled with `backdropFilter`/`filter`/`transform` finds no other same-component case; an overlay reached through a child component is not covered by it, so the rule stands: never render an overlay inside such an element. **Update (2026-10-21): `DatePicker` was a live case.** Its calendar was not on this list, and the SI Cutoff picker sits directly in a glass card on the Shipping Instructions page, so the calendar opened at the bottom-right of the screen. It now portals to `<body>` (checked in a real browser: it opens 6px under the field, a day click picks it, an outside click closes it). The full list still unportaled is `CommodityCombobox`, `PortCombobox`, `CarrierCombobox`, `OfficeCombobox` and `ActionMenu`. A static scan finds none of them placed directly inside a glass card today: where a page has both, the dropdown is in a modal rendered outside the card. **Update (2026-11-25): `CustomerCombobox` portals to `<body>`** (the leg's "Pick up at" puts it in the Route legs card; checked in Edge by `carrier-booking-fixes.cy.js`). |
| M13 | **Two implementations of the list-endpoint filter/sort/search/page logic** — `routes/shipments.js` (inline, comma-joined params) and `lib/tableQuery.js` (repeated params) | Open (v0.91.5). Deliberate for now: the shared module was proven on Quotes first. Migrating Shipments would remove the drift risk and the wire-format inconsistency, at the cost of touching the app's most heavily used route. |
| M14 | **Five of six seeded loop codes have unverified port lists** (AL5, ME9, PL2, PL7, TP3) | Open (v0.91.5). Only AL1 was checked against a public rotation. The others show a plausible, correctly directional structure but are illustrative until researched. |
| M15 | **Gaps in the new finance integrations (§8.28–§8.29)**, found by reading the code on 2026-09-29. Only the first three were known when the features shipped; none is verified live. (a) **Reverse-charge purchases are not self-assessed**: the VAT Liability report shows their base amount only, because a reverse-charged line carries no rate. (b) **Consolidated statements carry no VAT**. (c) **GL Export posts no VAT lines**: revenue and cost are exported net, with nothing to VAT control accounts. (d) **Statement-billed revenue never reaches GL Export, the VAT Liability report or FX Revaluation**: all three read only `shipment_documents`, and a statement lives in `customer_statements`. (e) **Statement eligibility is one-directional** — confirmed by reading, not reproduced live: a statement excludes lines already on an issued per-shipment invoice, but `generateInvoices()` bills every SELL line on the shipment and `POST /api/shipments/:id/documents/generate` never reads `customer_statement_lines`, so a statement-billed line goes onto the next per-shipment invoice too. (f) **A GL export run is not atomic**: `runGlExport` marks the rows and inserts the batch in separate statements with no transaction, and it has no lock. Two concurrent runs could both select the same unexported rows. (g) **Statement reads ignore shipment scope**: `GET /api/customer-statements`, `/:id`, `/:id/download` and `/eligible-lines` have only the global login check, with no `applyShipmentAccessFilter`. An office- or lane-scoped user, viewer included, can list and download every statement and query any customer's billable lines company-wide. This is the same class as TKT-Z6C81S (carrier invoices). Showing Statements to every role in the navigation is deliberate (`financialsNav.js`); the missing scope is not. | Epic **TKT-XV4UHD** — **all seven closed 2026-09-30** (after v0.91.9, unreleased). Bugs (§8.28): (g) TKT-6T97DY, (e) TKT-2F19XD, (f) TKT-OBCQH7. (g) and (e) were reproduced live first; (f) can't happen on the dev pglite database, so a unit test interleaves two runs. Stories (§8.29): (b) TKT-1E55AR, (d) TKT-02776W, (a) TKT-MQAXQX, (c) TKT-AEPGWA. The follow-ups found on the way were fixed the same day at the user's request (§8.29, TKT-1V9GYU): receivables are gross and confirmed statements count as receivables; issued invoices and credit notes can't be deleted, sent back to draft or re-confirmed after voiding; and a shipment that billed its customer can't be deleted. |

### Shipment-Domain Gap & Dead-Code Audit Log (ongoing, started 2026-09-02)

A direct request to systematically hunt for dead ends and gaps, starting at the shipment level —
distinct from the Critical/High/Medium/Low items above (which are architectural debt) and from
the competitive gap analyses elsewhere (which compare against other platforms' features). This
log is per-item: what was checked, the verdict, and the finding — kept dated so it doesn't go
stale silently the way this whole document once did (see L10). Append rows as the audit
continues; don't rewrite history once an item's checked.

| Date | Area checked | Verdict | Finding |
|---|---|---|---|
| 2026-09-02 | Shipment sidebar nav wiring (`ShipmentDetailSidebar.jsx` ↔ `App.jsx` routing switch ↔ `shipmentSections.js`) | **No gap** | Fully traced end to end. The 6 flat promoted sections, Booking & Routing/Export-Import Services/Accounting groups, and the admin-reorderable sidebar all derive from single-source-of-truth configs (`SHIPMENT_SECTIONS`, `PROMOTED_ROUTES`, `blockRenderers`) — no orphaned page key, no link to a route that doesn't exist. |
| 2026-09-02 | `server.js` inline route duplication (previously flagged and partially fixed v0.65.0/v0.51.0) | **Confirmed clean** | The specific dead duplicates called out in the v0.51.0 changelog (`GET /api/shipments/:id/events`/`/documents`, `GET /api/documents/:docId/download`) are gone. `server.js` now registers only 2 inline routes total: `/internal/dev/shutdown` and the production SPA fallback — both intentional, not dead code. |
| 2026-09-02 | `PUT /api/shipments/:id` crash when `status` omitted from body ([[project_workflow_audit_fixes]] had this flagged as known-unfixed) | **Already fixed — memory was stale** | `routes/shipments.js` now guards `status` (and `pol`/`pod`/`carrierCode`/`contractType`) with an explicit `!== undefined` fallback to `existing.status`, with a comment describing the old crash. Verified live: PUT with no `status` field → 200, status preserved, server stays up. Memory file corrected in place. |
| 2026-09-02 | Document Template Editor (`routes/document-templates.js`) — does it bypass `mdm_source=remote` the way 11 other known sites do (§8.1)? | **No gap** | `offices` was never extracted to any microservice — no `offices_source` toggle exists anywhere, so the route's direct `LEFT JOIN offices` is correct by construction, not a bypass. The carrier picker in `NewTemplateModal` calls the already-remote-aware `api.carriers.list()` rather than duplicating that logic. |
| 2026-09-02 | Carrier/Line Agent **Capabilities checklist** (`MdmCarrierAgentsPage.jsx`'s Capabilities tab, `carrier_agents.capabilities`) — is it ever cross-checked against a shipment before a booking is sent? | **Real, confirmed gap — data collected, never read back. FIXED 2026-09-03, per direct authorization** | Grepped every carrier-booking file (`routes/edi.js`, `routes/shipment-ops.js`, `ShipmentCarrierBookingDetailsPage.jsx`, `ShipmentCarrierBookingReviewPage.jsx`, `CarrierBookingGateModal.jsx`) for any reference to `capabilit*` — zero hits outside `routes/mdm.js`'s own CRUD. The feature's own code comment already named the intent ("used later to cross-check against a leg's own haulage/service before a booking is sent") — confirmed that check genuinely doesn't exist anywhere, not assumed from the comment. Logged as `TKT-FQFE33`, under Epic `TKT-E25769`. **Before building this, checked and confirmed with the user that the fix wouldn't collide with a separate planned Line Agent entity restructure** (targeted for the following day, per project memory) — confirmed it was safe to proceed now. **New `checkLineAgentCapabilityGaps(shipmentId)`** (`server.js`) compares what a shipment's own Merchant's Haulage legs (`road_haulage`/`rail_haulage`/`barge_haulage`, by `movement_by`) and ordered Dedicated Services (`customs_clearance`/`warehousing`/`cy_storage`/`fumigation`, by `service_type`) actually need, per side, against the capabilities of whichever real `carrier_agents` registration backs that side's assigned Line Agent party — silently skips (no false positive) when a party has no matching MDM registration to compare against, e.g. a manually-assigned agent. Deliberately **non-blocking**, matching the DG-cargo-awareness-chip's own tone rather than the credit-hold pattern's hard block — nothing in this feature's own scoping ever called for a hard gate. Surfaced two ways: a new `GET /api/shipments/:id/line-agent-capability-gaps` (pre-send awareness, `routes/shipments.js`) backing a new warning chip on `ShipmentCarrierBookingDetailsPage.jsx` (same visual language as the existing DG/reefer awareness chips), and a `capabilityGaps` field appended to the booking-request response itself (`routes/edi.js`) for defense-in-depth, mirroring the credit-hold check's own dual client+server visibility. **A real, adjacent bug fixed along the way**: `resolveCarrierAgentCandidates()`'s remote-mode branch (`server.js`) built its own return object field-by-field and had silently never included `capabilities` at all — the data was already flowing correctly through the MDM Service's own `/internal/carrier-agents/resolve` endpoint (`mapCarrierAgent()` there already parses and returns it), just dropped on the monolith side; without this the new cross-check would have silently no-opped under `mdm_source=remote`. **Verified live, thoroughly**: registered a real scratch Carrier Agent deliberately missing `road_haulage`, gave its shipment a real Merchant's Haulage Pick-up leg by Truck — the GET endpoint correctly returned exactly one gap, matching the feature's own original code-comment scenario verbatim. Confirmed the negative case (capability present → `[]`, no false positive) and re-confirmed the gap reappearing when the capability was removed again. Repeated the same live check under `mdm_source=remote` (a different scratch agent, missing `rail_haulage`) to prove the adjacent bug fix actually closed the gap — correctly detected. **Full live-browser verification** (screenshot): the new chip renders correctly on the real Carrier Booking Details page — "Export Line Agent {name} has no Road Haulage capability on file, but this shipment has a merchant's haulage by truck" — zero new console errors. A production build (`vite build`) confirmed the JSX/`api.js` changes compile cleanly. All scratch data (shipments, customers, and the `carrier_agents` registration — a resolver/lookup row, removed per this project's own standing exception for that class of verification data) deleted after use; `mdm_source` confirmed restored to `local` after a login-rate-limit hiccup briefly obscured whether an earlier restore attempt had actually landed. `tests/carrier-agents.test.js` (41), `carrier-booking.test.js` (171), `line-agent-candidates.test.js` (18), `eadapter.test.js` (47), `mdm-service-toggle.test.js` (25), plus the MDM service's own `mdm-resolvers.test.js` (15) all re-run green — 317 assertions, zero regressions. |
| 2026-09-02 | `shipment_cost_lines` — does deleting a shipment cascade to its cost lines the way every other child table does? | **Real bug, higher severity — orphaned financial data** | `lib/schema.js`: every other `shipment_id` column across 13+ child tables (`containers`, `shipment_documents`, `shipment_milestones`, `shipment_parties`, ...) is declared `REFERENCES shipments(id) ON DELETE CASCADE`. `shipment_cost_lines.shipment_id` (line 765) is the one exception — plain `TEXT NOT NULL`, no FK at all. `DELETE /api/shipments/:id` (`routes/shipments.js:575-579`) is a bare `DELETE FROM shipments`, no explicit child cleanup, relying entirely on cascade for every table — so this one is the sole gap. **Verified live, not just read**: created a shipment, added a cost line, deleted the shipment (200, and a follow-up `GET` on it correctly 404s), then `GET .../cost-lines` on the same now-deleted shipment ID **still returned the line** — a real, permanently orphaned row, unreachable from any UI (no page can navigate to a deleted shipment) and never cleaned up. This can only get worse over time and may already have live orphans in this dev DB from past real deletions — worth a one-time audit query before deciding whether to backfill-delete or just fix forward. Test row cleaned up after confirming. **FIXED same day**, per direct authorization: `lib/schema.js`'s `CREATE TABLE` now declares the FK for fresh installs; a new guarded entry in the "Incremental schema changes" section deletes existing orphans (idempotent — a `WHERE NOT EXISTS` delete against `shipments`, safe to re-run) then adds the constraint if it isn't already there (checked via `pg_constraint`, since Postgres has no `ADD CONSTRAINT IF NOT EXISTS`). Run against this dev DB: **removed 5,435 pre-existing orphaned rows** (accumulated over the project's history, overwhelmingly test-fixture churn — several were `status: 'posted'`). Re-verified the exact live repro end to end afterward: create shipment → add cost line → delete shipment → `GET .../cost-lines` now correctly returns `[]` instead of the orphaned row. Full relevant regression run clean: `cost-lines-lifecycle.test.js` (39), `shipment-crud.test.js` (35), `invoice-reversal.test.js` (20), `billing-performance.test.js` (82, once the Document Distribution service — not started earlier in this session — was brought up; its absence was the sole cause of an unrelated failure cascade in that file, confirmed by re-running with it up). |
| 2026-09-02 | `mdm_source=remote` bypass sites (§8.1's own "11 secondary read sites, named, accepted gap") — is that list still complete against current code? | **Real gap — list is stale, 3 more sites found** | Grepped every `routes/*.js` + `server.js` for raw `SELECT ... FROM {carriers,vessels,port_locations,linked_ports,trade_lanes,country_trade_lanes,regions,countries,commodities,carrier_agents}` and checked each against an `isRemote()`/`mdm_source` branch. All 9 files already named in §8.1 checked out — genuinely gated or already-disclosed. Found 3 more, not on that list: (1) `resolveInvoiceThresholds()` (`server.js` ~1450, backs the Invoice Collections alert/escalation sweep AND report) reads `countries` directly, no branch at all; (2) `resolveSeaPorts()` (`routes/shipments.js` ~185, backs the **main** `GET /api/shipments` list — the single highest-traffic read in this class) reads `port_locations` directly, no branch; (3) `linkedPortCodes()` (`server.js` ~2535) reads `linked_ports` directly with no branch, and is called unconditionally from `findMatchingContractLegs()` — the shared contract-rate-matching engine behind **both** `GET /api/contracts/match` (`routes/contracts.js:354`, not previously named) and `routes/allocations.js`'s match route (already named, but only for its own direct caller — this shared-helper path wasn't accounted for). `mdm_source` is `'local'` everywhere in this dev environment (confirmed live via `GET /api/settings`), so none of this is live-wrong today — same "cosmetic staleness, not data loss, until someone flips the toggle" character as the original 11. **Fixed 2026-09-03**, per direct authorization: `resolveInvoiceThresholds()` and `linkedPortCodes()` (`server.js`) and `resolveSeaPorts()` (`routes/shipments.js`) all gained an `isRemote()` branch calling `callMdmService()`. `linkedPortCodes` reused the MDM Service's already-existing per-code `/internal/port-locations/:code/links` endpoint unchanged; `resolveInvoiceThresholds`/`resolveSeaPorts` needed the MDM Service extended with a new `ids=` exact-set filter on `/internal/port-locations` and `/internal/countries` (mirroring the Customer Service's own already-established `ids=` precedent) — a bare-array bulk lookup, not the paginated browse shape, since a substring `search=` risked false-positive-matching an unrelated country's name (e.g. "US" inside "Mauritius") and an N+1 per-port-code loop would have been worse for `resolveSeaPorts`'s main-shipments-list hot path than the bug it was fixing. **A second duplicate of `resolveSeaPorts` was found and fixed along the way**: `routes/export.js` has its own independently-duplicated copy (explicitly commented as such, feeding the CSV/XLSX exports) with the identical bug — same fix applied there too, the same "same bug independently duplicated in multiple files" pattern the GP/margin bug already taught this audit to check for. **Verified live, all 3 functions, all 3 states** (local / remote+service-up / remote+service-down), using genuinely distinct test data (not a coincidental-default false-positive): `resolveSeaPorts` — a real shipment with actual SEA legs correctly showed real port names in local and remote+up modes, and cleanly degraded to empty names (not a crash, not silently-still-local) when the service was stopped mid-remote-mode; `linkedPortCodes` — a real linked-port pair (NLRTM↔NLAMS) resolved identically in local/remote+up, `[]` when down; `resolveInvoiceThresholds` — explicitly set non-default threshold values (13/21 days) directly on the remote MDM service's own country record and confirmed they round-tripped back exactly, proving a genuine remote fetch rather than a coincidental default match. Test data and temporary verification routes all removed after use. `tests/mdm-service-toggle.test.js` (25), `shipment-crud.test.js` (35), `export.test.js` (34), `export-fields.test.js` (19), `reports.test.js` (30), `pagination-standardization.test.js` (24), plus the MDM service's own `mdm-crud.test.js` (25) and `mdm-resolvers.test.js` (15) all re-run green — 207 assertions, zero regressions. §8.1's own count and warning updated in the same pass that found the gap (see above) — this entry records the fix landing. |
| 2026-09-02 | Freight Audit & Payment (`routes/carrier-invoices.js`) — does approving a carrier-invoice line matched to a cost line that's since been **posted** actually update the shipment's real financial record? | **Real bug, high severity — silent financial-reconciliation loss. FIXED same day** | The matching engine (`matchLine()`, line ~116) only ever auto-matches against `status='accrued'` cost lines — so a match is always made while the cost line is still open. But nothing stops the matched cost line from being independently actualized+posted (normal month-end/invoice-to-customer flow) **before** the carrier's own invoice arrives and gets approved — a realistic ordering in real freight operations, where a carrier's invoice routinely arrives weeks after a shipment's own costs are already closed out. The approve route (`POST /api/carrier-invoice-lines/:id/approve`) correctly refused to overwrite a `posted` cost line's `actual_amount` (respects the same lock every other cost-line write path enforces) — but then **silently continued** and marked the invoice line `status:'approved'` anyway, with no adjustment created and nothing in the response indicating the underlying cost line was left untouched. **Verified live end-to-end before the fix**: a $1,000 BUY cost line, a carrier invoice line for the real carrier-billed $1,200 (auto-matched while still accrued, `variancePct: 20`), posted the cost line independently, then approved the invoice line — API returned `status:'approved', varianceUsd:200` with no error, while `GET .../cost-lines` showed the record **unchanged**: `amount:1000, actualAmount:1000, status:'posted'`. **Fixed per direct authorization** (user chose "reject with 409" over "auto-create an adjusting line" — matches this codebase's own standing "posted lines are locked, add an adjusting line" convention used everywhere else on `shipment_cost_lines`): the approve route now returns 409 instead of silently continuing when the matched cost line is already posted; `FreightAuditPage.jsx`'s existing generic `catch(e) { toast.error(e.message) }` surfaces it with zero frontend changes needed. **A real nuance found while verifying the recovery path**, and deliberately NOT papered over: `approve` always writes the invoice line's *full* carrier-billed amount as whatever cost line it ends up matched to — not an incremental delta — so "add an adjusting line for the difference, rematch, approve" (the obvious-sounding fix) actually double-counts (adjusting line's `actual_amount` becomes the full $1,200 on top of the original line's already-posted $1,000 actual, overstating total cost by $1,000 — confirmed live). The 409 error message was deliberately worded to NOT prescribe "for the difference" and instead leaves the correction amount to the resolver's own accounting judgment — this recovery path (and the accrual→actualize→post lifecycle's total lack of a real BUY-side adjustment/reversal mechanism, unlike the SELL-side Invoice Reversal feature from v0.53.0) is itself a logged follow-on gap, not solved in this pass. Re-verified live end-to-end after the fix: rejected 409 with the new message, original posted line confirmed untouched, then the full add-adjusting-line→Rematch→Approve recovery path completed successfully against the new line. Test data cleaned up each time. |
| 2026-09-02 | Freight Audit & Payment's BUY-side recovery path (found while fixing the bug above) — is there any way to correct/reverse an already-*posted* BUY cost line's actual amount, the way the SELL-side has Invoice Reversal (v0.53.0)? | **Real, confirmed gap — no BUY-side equivalent existed. FIXED 2026-09-03, per direct authorization** | Grepped `routes/*.js` for any BUY-scoped reversal/adjustment route — `POST .../documents/:docId/reverse` (v0.53.0) is SELL-only, built from `generateInvoices()`'s own line set, structurally inapplicable to a BUY cost line with no invoice document behind it. The only lever on a posted BUY line was manually inserting a new, unlinked cost line and trusting the person doing it to size it correctly — no system-enforced link between "this adjusts that", no running total shown anywhere before the two lines are added into a report. **Scoping, clarified directly with the user rather than assumed**: the user's own first answer ("also consider deletion of lines, and invoices being cancelled/reversed — we trigger the credit note in that case") introduced two more dimensions than the initial 3-option question covered, so a targeted follow-up resolved it rather than guessing — deletion of a posted line should route through the same new Adjust action (not a separate delete-reversal flow), and the "credit note" mention was purely context pointing at the *existing* SELL-side v0.53.0 Invoice Reversal flow as precedent, not a request for new SELL-side work. **New `adjusts_cost_line_id` column** on `shipment_cost_lines` (`lib/schema.js`, both the `CREATE TABLE` and a guarded `ADD COLUMN IF NOT EXISTS` migration) links a new posted adjusting line back to the original it corrects — plain TEXT, no FK, mirroring `shipment_documents.related_doc_id`'s own established idiom for this kind of soft cross-reference. New **`POST /api/shipments/:shipmentId/cost-lines/:id/adjust`** (`routes/shipment-ops.js`, same `admin`/`operator` gate as every other cost-line write) rejects a non-BUY line (409 — "a confirmed SELL invoice has its own Invoice Reversal action instead") and a non-posted line (409 — "edit it directly instead"), then inserts a new line already `status:'posted'` with `actual_amount`/`actual_exchange_rate`/`actualized_at`/`actualized_by`/`posted_at`/`posted_by` all populated to match, `source:'adjustment'`, linked via `adjusts_cost_line_id`. **The entered amount is explicitly the DELTA, never a new total** — both the route's own comment and the frontend modal's copy say so directly — since the original posted line is never edited, only offset; a "corrected total" model would have required editing a locked line, defeating the point. The existing `DELETE .../cost-lines/:id` route's 409 message was updated to point at Adjust instead of the old generic "add a new adjusting line" wording, per the clarified scope. **Frontend**: `CostLineRow` (`ShipmentDetailPage.jsx`) gained an `'adjustment'` source badge (amber, matching the existing `'reversal'` badge's severity tier) and a new "Adjust" `ActionMenu` entry gated on `l.status==='posted' && l.type==='BUY'`; new `CostLineAdjustModal` mirrors `CostLineActualizeModal`'s exact shape (a `Modal`, `useSaving()`, disabled-until-valid Save) but asks for the delta amount plus an optional reason, with explanatory copy stating plainly it's a difference, not a new total. New `api.costLines.adjust(shipmentId, lineId, {amount, note})` follows the sibling `actualize`/`post` methods' exact naming convention. Wired into `ShipmentAccountingCostsPage.jsx` (Cost Entry) only — confirmed `ShipmentAccountingInvoicesPage.jsx` (Invoice Entry) only ever filters/renders `type==='SELL'` lines, so a BUY-only action has nothing to reach there. **Verified live end-to-end**: direct API pass through every guard (accrued line → 409; posted SELL line → 409; `amount:0` → 400) plus the happy path twice — a +$150 debit and a -$75 credit-back, both correctly linked via `adjustsCostLineId` to the original, both `type:'BUY'`/`status:'posted'`/`source:'adjustment'` with `actualAmountUsd`/`varianceUsd` populated correctly. Full browser verification via CDP (JWT + license-acceptance pre-seeded via `evaluateOnNewDocument`, no form-driving): opened the real Cost Entry page, used the actual "±Adjust" menu item, filled and submitted the real modal (amount 200, a reason), confirmed the toast, the new 4th line with its "Adjustment" badge, and the total correctly recomputing to $1,275.00 (1000+150-75+200) — screenshotted at each step. `npx vite build` clean. `tests/cost-lines-lifecycle.test.js` (39), `tests/invoice-reversal.test.js` (20), `tests/multi-entity-accounting.test.js` (29) all re-run green — 88 assertions, zero regressions. This dev environment's own process hygiene needed a separate cleanup mid-pass: several past sessions' `npm run dev` launches had left 4 orphaned Vite instances and 7 orphaned microservice processes still bound to their ports — all identified by command line, killed, and replaced with one clean, single-generation stack before verification. |
| 2026-09-03 | **CRITICAL** — office-based access control (`canEditOfficeSide`, `applyShipmentAccessFilter`, `routes/finance.js`'s `callerEntityScope`) all read the client-supplied `x-office-id` header to decide office scope. Does any of them verify the caller is actually assigned to that office via `user_offices`, or is the header trusted at face value? | **Real, live-confirmed authorization bypass in 2 of 3 — FIXED same day. Third already correct.** | `canEditOfficeSide` and `routes/finance.js`'s `callerEntityScope` both read `x-office-id` and used it directly with **zero cross-check** against `user_offices` — any authenticated non-admin/operator user could set this header to *any* office id in the system (trivially discoverable via the already-authenticated `GET /api/offices`) and be treated as if genuinely assigned to it. **`applyShipmentAccessFilter` was initially, incorrectly, flagged as "very likely also affected" from a partial read** — a fuller read showed it already does the correct `SELECT id FROM user_offices WHERE user_id=$1 AND office_id=$2` check inline, returning `[]` if not assigned; this was corrected before reporting further, and its already-proven-correct pattern is what the fix below is built from. **Verified live, unambiguously, before any fix**: created a scratch `occ_bk` user, `allOffices:false`, assigned to exactly one Export office, zero assignment to any Import office. With no `x-office-id`: correctly 403. With their own Export office's id on an Import-gated action: correctly 403 (wrong department). With a *different* Import office's id — one they had never been assigned to — the exact same write **succeeded (201 Created)**: a genuine, unauthenticated-boundary-adjacent write-authorization bypass. **Fixed per direct authorization** ("fix now, all 3 sites" — 2 of the 3 turned out to need it): new shared `resolveActiveOffice(req)` (`server.js`) factors out `applyShipmentAccessFilter`'s own already-correct validation — looks up the office, and unless the caller is admin/operator/`allOffices` (checked here too, defense-in-depth), confirms a real `user_offices` row exists before returning it; returns `null` otherwise. `canEditOfficeSide` and `callerEntityScope` (exposed via `ctx`) now call this instead of trusting the header directly; `applyShipmentAccessFilter` itself was left untouched since it was never broken. **Re-verified live, precisely**: the exact same exploit attempt now correctly returns 403; the identical action succeeds (201) once the user is genuinely assigned to that office; for `callerEntityScope` specifically, used two real offices with distinct `branch_id`s and a temporary debug route to confirm the exact returned branch `Set` — own office correctly returns `[ownBranchId]`, the exploit attempt correctly returns `[]` (never leaking the unauthorized branch id), no-header behavior unchanged. `tests/carrier-agents.test.js` (41), `eadapter.test.js` (47), `line-agent-candidates.test.js` (18), `multi-entity-accounting.test.js` (29), `nvocc-carrier-identity.test.js` (21), `office-mail.test.js` (31), `quoting-rfq.test.js` (39), `shipment-crud.test.js` (35) all re-run green — 261 assertions across every test file touching office-scoped logic, zero regressions. |
| 2026-09-03 | `routes/auth.js` — `PATCH /api/users/:id`'s role validation vs. `POST /api/users`'s. Does an admin editing a user's roles get the same "at least one role required" guard the create route already has? | **Real bug, confirmed live — FIXED same day** | `POST /api/users` correctly checks `!roles.length \|\| !roles.every(...)`. `PATCH /api/users/:id` only checked `!newRoles.every(...)` — since `[].every(...)` is vacuously `true`, and `roles:[]` is a truthy array that bypasses the route's own `roles \|\| parseUserRoles(existing)` fallback (only empty arrays are falsy in JS, not empty-array-*containing* variables — `[]` itself is truthy), a caller could silently leave a user with a stored `roles:'[]'` forever. `parseUserRoles()` only falls back to `[role]` when the DB column itself is empty/null — not when it's the literal string `'[]'` — so this genuinely persists, not just a one-request blip. **Not privilege escalation** — the single legacy `role` column still correctly fell back to `'viewer'` via `primaryRoleSV([])`'s own `|| 'viewer'` — but every `roles.includes(...)` check elsewhere in the app would see an empty array, likely locking the user out of far more than even a plain viewer normally gets, with zero indication of why. **Verified live**: `POST` with `roles:[]` correctly rejected (400); `PATCH` with the same payload against a real scratch user returned 200 and the user's own roles were confirmed empty (`[]`) afterward. **Fixed**: added the same `!newRoles.length` guard to `PATCH`, mirroring `POST`'s existing check exactly. Re-verified live: `PATCH` with `roles:[]` now correctly rejects with 400, user's roles unaffected. `tests/auth-admin.test.js` (65 assertions) re-run green, zero regressions. |
| 2026-09-03 | Compliance screening (`routes/sanctions.js`) — after any sanctions list update (OFAC sync, CSL sync, manual CSV import), does the customer-level `customer_screenings` table (a customer's own persisted screening result, shown on their profile) get refreshed the way shipment-level screening does via `rescreenActiveShipments()`? | **Real, confirmed gap — customer-level screening can go stale after a sync, but the primary shipment-blocking mechanism is unaffected. FIXED same day** | Every sync/import path calls `rescreenActiveShipments()`, which correctly re-screens every active shipment against the freshly-reloaded `sanctionsMap` — confirmed sound. But `customer_screenings` is written ONLY by `screenCustomer(customerId)` (`routes/customers.js:74`), and every one of its call sites is single-customer, on-demand (create, update, a manual "re-check" button) — grepped every caller app-wide, none are inside `rescreenActiveShipments()` or any sync-completion path. So a customer's own persisted screening result can sit stale (still `CLEAR`) after a real sanctions update, until that specific customer is individually touched again. **Severity is narrower than it first looks**: `screenShipmentById`'s own hit logic checks `customer_screenings` only as a *fallback*, reached solely when the shipment's own direct denormalized-name match against the fresh `sanctionsMap` fails first (that direct check exists specifically to catch a customer *rename* the shipment's stored copy hasn't seen yet — a different scenario from "the sanctions list changed"). So a freshly-sanctioned party is still correctly caught on a shipment via the primary direct-name path regardless of `customer_screenings`' own staleness; the real exposure is (a) the customer's own profile page showing a stale "Clear" badge that compliance staff might look at directly, and (b) the narrower compound case where a stale shipment-name-copy AND a stale sync coincide. **Fixed per direct authorization** ("full sweep, fix now"): new `rescreenAllCustomers()` (`server.js`), mirroring `rescreenActiveShipments()`'s exact shape — customer-source-aware id listing (local: direct query; remote: pages through the Customer Service), skips any customer whose `customer_screenings` already shows `CLEAR` + a real `overridden_at`, calls `screenCustomer()` for the rest. Wired into all 3 sync-completion paths (`syncOfacSdn`, `syncConsolidatedScreeningList`, `routes/sanctions.js`'s `import-csv`, both local/remote branches — 6 call sites total) alongside the existing `rescreenActiveShipments()` calls. **A more serious catch made while building this, before it shipped**: `screenCustomer()` itself (previously living in `routes/customers.js`) unconditionally clears `overridden_at`/`override_reason` on *every* call with no guard at all — unlike the shipment-level equivalent, which already respects an existing override. Naively wiring the new sweep straight into `screenCustomer()` would have made this MUCH worse: every customer override in the system would have been silently destroyed on every *scheduled* sanctions sync, not just an occasional manual edit. Confirmed the identical bug is independently replicated in the standalone Customer Service's own `PUT /internal/customers/:id/screening` (`services/customers/server.js:464`) too — a faithful-port artifact, not new. **Scoped the fix correctly**: `rescreenAllCustomers()` checks for an existing override itself, *before* ever calling `screenCustomer()`, exactly mirroring the already-correct shipment-level pattern — `screenCustomer()`'s own broader always-wipes behavior (which still affects a routine customer edit today, unrelated to this sweep) was deliberately left untouched and is logged as its own separate, broader gap rather than folded into this fix. `screenCustomer()`/`rescreenShipmentsForCustomer()` moved from `routes/customers.js` into `server.js` (alongside `screenShipmentById`, for the same reason it already lives there — reachable from the sync functions) and exposed via `ctx`; every existing call site in `routes/customers.js` is unaffected. **Verified live**: created a customer matching a real, already-synced sanctioned entity (screened HIT correctly, confirming the move preserved behavior identically), applied a compliance override (CLEAR + `overriddenAt`), called the sweep directly (safe — it only re-screens against the already-loaded `sanctionsMap`, touches no sanctions data, so no live sync/import was triggered, respecting the same standing project rule) — the overridden customer correctly stayed `CLEAR` (proof the guard worked: an unguarded re-screen against this *real* match would have flipped it back to `HIT`, exactly as the pre-existing manual re-check route still does), while a second, plain non-sanctioned customer was still correctly processed by the same sweep. `tests/customer-compliance-screening.test.js` (25), `customer-hierarchy.test.js` (17), `customer-contacts-roles.test.js` (31), `customer-credit-control.test.js` (83), `customer-service-toggle.test.js` (42), `screening-service-toggle.test.js` (14) all re-run green — 212 assertions, zero regressions. |
| 2026-09-03 | `screenCustomer()`'s own unconditional override-wipe (found while fixing the gap above) — every call, not just a sync sweep, silently clears a compliance officer's `overridden_at`/`override_reason` with no guard, unlike the shipment-level equivalent. | **Real, confirmed gap — FIXED same day, per direct authorization** | Any of `screenCustomer()`'s other call sites (customer create, a plain profile edit, the manual re-check button) already silently discarded an existing override, independent of anything sanctions-sync-related — verified live as a side effect of the earlier fix (the pre-existing manual re-check route flipped an overridden customer straight back to `HIT` with zero warning). The identical unconditional-clear existed in both the monolith's local-mode write and the standalone Customer Service's own `PUT /internal/customers/:id/screening`. **Design decision**: preserve an override unless the actual match basis has genuinely changed. An override route only ever sets `result`/`overridden_at`/`override_reason` — it never touches `hits` — so the stored `hits` stays a frozen snapshot of exactly what was overridden. `screenCustomer()` now compares its freshly-computed `hits` against that stored snapshot: identical → nothing about the real basis changed (same name, same sanctions list), preserve the override; different → the name now matches something else (or nothing), or the list itself moved, so re-evaluate fresh, override included. Applied uniformly across every call site, deliberately including the manual re-check button — even an explicit recheck has no real justification for discarding a still-valid judgment call when nothing it was judging changed. Fixed in both `server.js`'s `screenCustomer()` and the Customer Service's own mirrored `PUT /internal/customers/:id/screening` (`services/customers/server.js`), keeping both sides of the extraction cut consistent. **Verified live, both modes, four scenarios**: (1) manual re-check with nothing changed → override correctly preserved (previously wiped); (2) an unrelated field edit (city) → preserved; (3) the customer's name changed to something matching no sanctioned entity → override correctly cleared, result naturally `CLEAR`; (4) the name changed to a *different* real sanctioned entity → correctly flips to `HIT`, proving the override never masks a genuinely new, real match. All four repeated in `customer_source=remote` against the live Customer Service with identical results. `tests/customer-compliance-screening.test.js` (25 — including its own customer-rename-causes-a-genuine-HIT case, confirming the fix doesn't over-preserve), `customer-hierarchy.test.js` (17), `customer-contacts-roles.test.js` (31), `customer-credit-control.test.js` (83), `customer-service-toggle.test.js` (42), `screening-service-toggle.test.js` (14), plus the Customer Service's own `customers-crud.test.js` (33) and `customers-screening.test.js` (16) all re-run green — 261 assertions, zero regressions. |
| 2026-09-03 | Company-wide GP/margin reporting (`GET /api/margin/summary`, the Dashboard XLSX export, the GP-by-Trade-Area report) — once a `shipment_cost_lines` row is actualized/posted with a real, verified amount (via the freight-audit reconciliation just fixed above, or a manual correction), does every aggregate GP figure actually reflect it? | **Real bug, high severity, widespread — FIXED same day** | The per-shipment GP page (`GpBreakdownPanel.jsx`, also reused by the Reports drilldown) has always correctly computed `actualAmountUsd ?? amountUsd` — but every SERVER-SIDE aggregate independently reimplemented `amount * exchange_rate` with no actual-preference at all, in **4 separate places**: `routes/finance.js`'s `/api/margin/summary` `aggregate()` (backing `overall`/`byCarrier`/`byLane`/`byCustomer`/`byEntity` all at once — the Dashboard's own Margin tab), `routes/export.js`'s `queryShipmentRows()` (raw SQL `SUM(amount*exchange_rate)`, feeding the Shipments-list CSV's `marginBuyUsd`/`marginSellUsd` columns), `routes/export.js`'s `buildMarginSummary()` (the XLSX dashboard export's Summary/By-Carrier/By-Lane sheets), and `routes/reports.js`'s GP-by-Trade-Area aggregate tiles (both the current-period and previous-period-for-delta computations) — meaning an actualized/posted cost line's real cost silently never reached ANY company-wide GP figure, forever, only the per-shipment/drilldown view. **Verified live, dramatic case**: a $1,000 accrued BUY line actualized to a real $5,000 — `margin/summary` kept reporting `totalBuyUsd:1000, grossProfitUsd:1000 (50% margin)` when the real figure was `totalBuyUsd:5000, grossProfitUsd:-3000` — a healthy-looking profit hiding an actual loss. **Fixed per direct authorization** (chose "shared helper + fix all 4" over ad-hoc inline fixes, specifically to prevent a 5th report reintroducing this): new `costLineEffectiveUsd(rawRow)` in `lib/mappers.js` (exported via `ctx` the same way `roundCents` already is) — `actual_amount * (actual_exchange_rate ?? exchange_rate)` once set, else the plain accrual `amount * exchange_rate`. Used directly in `finance.js` and `export.js`'s JS-side `buildMarginSummary()`; `export.js`'s SQL-level `queryShipmentRows()` gets the identical rule expressed as a `CASE` SQL constant (`COST_LINE_EFFECTIVE_USD_SQL`, clearly cross-referenced in a comment, since SQL can't call the JS helper) since that site aggregates across shipments in the database, not in JS; `reports.js` already runs rows through `mapCostLine` first, so it uses the equivalent already-mapped form (`actualAmountUsd ?? amountUsd`) on data already in hand rather than passing a camelCase-mapped row into a helper expecting raw snake_case columns, which would have silently produced `NaN`. Re-verified live after the fix: all 4 surfaces (JSON margin summary, CSV export, XLSX export sanity check, GP-by-Trade-Area) correctly show the real `$5,000`/`-$3,000`. `tests/export-fields.test.js` (19), `tests/export.test.js` (34), `tests/reports.test.js` (30), `tests/customer-hierarchy.test.js` (17), `tests/multi-entity-accounting.test.js` (29) all re-run green — 129 assertions, zero regressions. **Deliberately NOT touched**: `docAmountUsd()` (`server.js`, backs AR aging/dunning/billing-performance) has the same-looking `amount*exchange_rate` pattern but serves a different purpose — it computes what a specific, already-generated invoice document was actually billed for (frozen at generation time via `source_cost_line_ids`), where using the plain `amount` may well be correct rather than a bug; flagged as a separate, lower-confidence open question rather than folded into this fix. **Follow-up same day**: a full re-grep across every route file for the raw pattern (prompted by how many independent duplicates the first pass already found) turned up a genuine **5th occurrence**, missed in the original scan — `routes/shipments.js`'s `GET /api/shipments` itself, feeding `marginBuyUsd`/`marginSellUsd` on the live Shipments list page (arguably the single most-visible surface of all 5, seen on every normal page load, not just an exported report). Fixed the same way; `COST_LINE_EFFECTIVE_USD_SQL` was also promoted from a locally-defined constant inside `export.js` to a proper shared export off `lib/mappers.js` (alongside the JS `costLineEffectiveUsd`) so the SQL and JS forms of the same rule both live in one place — `export.js` now imports it via `ctx` rather than redefining it, closing the smaller duplication-within-the-fix-itself gap too. Re-verified live (an actualized $7,500 BUY line correctly shows `marginBuyUsd:7500` on the shipments list, not the stale $1,000 estimate); `tests/shipment-crud.test.js` (35), `tests/export.test.js` (34), `tests/export-fields.test.js` (19), `tests/pagination-standardization.test.js` (24) all re-run green — 112 more assertions, zero regressions. Two full route-file sweeps now done (grep for the exact pattern across all 34 files); no 6th occurrence found. |
| 2026-09-03 | `computeArExposure()`'s `committedExposure` (`server.js`, feeds the over-limit credit gate `findOverLimitBlock`) — same `amount*exchange_rate` question as the GP bug, but for still-uninvoiced SELL lines. Since `docTotal` was confirmed correct for *already-invoiced* lines (frozen at billing time), does the *not-yet-invoiced* side have the same reasoning, or the opposite problem? | **Real bug, high severity — understated credit exposure. FIXED same day** | Unlike an already-generated invoice (correctly frozen), a not-yet-invoiced SELL line has no reason to stay pinned to a stale accrual — if it's since been actualized to a more accurate real figure, that's what's actually about to be billed, and the over-limit gate should see it. The SQL only selected `id, amount, exchange_rate` (no `actual_amount`/`actual_exchange_rate` at all) and summed the raw estimate unconditionally. **Verified live**: a SELL line accrued at $500 actualized to a real $9,000 — `GET /api/customers/:id/credit-status`'s `committedExposure` stayed at $500, an $8,500 understatement that could let a customer's real exposure silently exceed their credit limit with the system's own over-limit block never triggering (a genuine credit-risk gap, not just a reporting one). **Fixed**: SELECT now includes both actual columns; the reduce uses the same shared `costLineEffectiveUsd()` helper from the GP fix above. Re-verified live: `committedExposure` now correctly shows $9,000. `tests/customer-credit-control.test.js` re-run — 3 pre-existing failures (unrelated: `api_eadapter_enabled` had drifted to `false` in this dev DB, a known environment quirk per v0.79.0's own changelog) cleared once that toggle was restored to its documented default; 83/83 green afterward, zero regressions from this fix. |
| 2026-09-03 | `docAmountUsd()`/`computeArExposure()` (`server.js`, AR aging/dunning/billing-performance) — flagged above as a separate, lower-confidence question: does it have the same actual-vs-accrual bug just fixed in GP/margin reporting? | **No gap — the plain `amount` field is correct here, not a bug** | Confirmed `generateInvoices()` (client-side, `src/utils/invoiceGenerator.js`) never posts or otherwise locks the underlying SELL cost lines when a FR01/FR02 is generated and confirmed — only the fully separate, explicit manual Actualize/Post action does, with no link enforced between "included in a confirmed invoice" and "locked." So a SELL line's `amount` at the moment `source_cost_line_ids` was captured IS literally what got printed on the already-sent invoice PDF — using a later `actual_amount` correction here would be wrong, not right, since AR should reflect what the customer was actually billed and owes, not a cost-line-level edit that was never communicated to them via a new invoice or the existing Invoice Reversal/Credit-Debit-Note mechanism (v0.53.0). Genuinely a different question from the GP/margin case (which needed the *true cost*, not the *original bill*) — confirmed clean by design, no code change. |
| 2026-09-02 | Shipment edit-lock 30-minute auto-expiry (v0.88.0) — that release's own changelog disclosed "the 30-minute real-clock expiry itself isn't exercised automatically... the same accepted gap this codebase already has for other short-of-an-hour time-based rules with no backdating endpoint." Is a stale lock (crashed tab) actually self-healing, or could it block a legitimate second editor indefinitely with no sweep to clear it? | **No gap — correctly self-healing by design, no sweep needed** | `POST /api/shipments/:id/edit-lock` (`routes/shipments.js:594`) computes `expired = existing && new Date(existing.expires_at) < now` fresh on every single acquire attempt, by anyone — not just the original holder's own renewal. So the very next person to open the shipment after the 30-minute mark correctly sees `expired:true` and takes over the lock immediately, with zero dependency on a background job or the original (possibly crashed) holder ever calling `DELETE`. Genuinely well-designed: the expiry only ever needs to be checked at the one moment it matters (someone else trying to get in), so a lazy per-request check is sufficient and there's nothing to actually "sweep." Also en route: the two related party-role/service-vendor checks below closed the same session's earlier thread on whether generic infrastructure correctly covers roles/features added after it shipped — `screenShipmentById`'s party loop (`SELECT role, customer_name, customer_id FROM shipment_parties`, no role filter) and its `maybeRescreen` trigger sites (`routes/shipments.js` POST/PUT/DELETE on `/parties`) are both fully generic, so `NVOCC`/`Co-Loading NVOCC` (added v0.71.0/v0.87.0, both after the v0.58.0 screening sweep) are automatically covered with zero special-casing — confirmed via direct read, no live repro needed given the query has no role predicate at all. |
| 2026-09-02 | Demurrage/Detention free-time window anchors — `CLAUDE.md`'s own v0.30.0 changelog entry self-flagged an `[ASSUMPTION]` that origin free time might be wrongly anchored on `Gate In → Sailed` instead of the "classical trade definition" `Empty Pickup → Gate In`, "flagged for correction if wrong." Is that still open? | **No gap — already resolved, historical note just never got a follow-up mention** | `routes/shipments.js`'s current `deriveFreeTime()`/`freeTimeWindow()` (lines ~125-158) computes FOUR independent windows, not the original two: origin/dest **Demurrage** (`Gate In→Sailed` / `Discharged→Gate Out` — genuinely a different real-world charge: how long the container dwells in the terminal) and origin/dest **Detention** (`Empty Pickup→Gate In` / `Gate Out→Empty Return` — how long the carrier's equipment is held outside the terminal), each backed by its own `origin_detention_free_days`/`dest_detention_free_days` columns. The code's own comment confirms this directly: "The original v0.30.0 model only ever computed the demurrage pair under a generic 'free time' name (self-flagged as an assumption needing review) — this now computes both, independently." So the "classical trade definition" the v0.30.0 note worried about IS used today, just for the correctly-separated Detention metric rather than by changing what Demurrage means — both are legitimate, both are now tracked. `CLAUDE.md`'s v0.30.0 entry itself is historical/append-only by this project's own standing convention and wasn't edited; this audit-log row is the intended place to record that the concern is closed. |
| 2026-09-02 | Credit-override 60-minute grace window (`OVERRIDE_GRACE_MS`, v0.74.0) — the v0.74.0 changelog itself disclosed this was never exercised end-to-end automatically (only integration-tested via the "current" AR-aging bucket, no endpoint backdates `created_at`). Is the expiry actually enforced, or just documented? | **No gap — correctly implemented** | Traced both consuming sites: `routes/customers.js:332` (the override-approval route's own immediate validity echo) and `routes/shipment-ops.js:1016`'s `findOverLimitBlock()` (the real gate on `POST .../documents/generate` for FR01/FR02) both compute `Date.now() - created_at <= OVERRIDE_GRACE_MS` identically — a real, live time check, not a stub. Confirmed the grace window is deliberately NOT tied to `consumed_at` (an already-consumed-by-container-1 override still passes for containers 2..N of the same per-container invoice split, exactly as the code's own comment says) — correct by design, not an oversight. No code change needed. |
| 2026-09-02 | Milestone auto-completion (`autoCompleteMilestone`, TKT-OZD4V8) — is every one of the 9 milestone steps actually wired to a real trigger, or are some still dormant the way `bl_issued` was before v0.90? | **Real, confirmed gap — `vessel_departed`/`vessel_arrived` were dormant despite AIS already detecting exactly that event. FIXED same day** | Grepped every `autoCompleteMilestone(` call site app-wide: `booking_confirmed` (`routes/edi.js`), `si_submitted` (`routes/shipments.js`, VGM), `cargo_gated_in`/`cargo_released` (`routes/shipments.js`, container events), `bl_issued` (`routes/shipment-ops.js`, v0.90), `customs_cleared` (`routes/customs-filing.js`) — 6 of 9 keys covered. `vessel_departed`, `vessel_arrived`, and `delivered` had zero trigger anywhere, including inside `lib/ais-listener.js` itself, which is the one place that already positively confirms a real-world departure/arrival (`shipment_legs.etd_source`/`eta_source` flipping to `'ais'`) — a purpose-built signal for precisely this milestone, sitting unused. Worse: Command Center's own on-time-scorecard and transit-time-variance features (`routes/command-center.js:99-113,180-193`) already **read** `shipment_milestones.vessel_departed`/`vessel_arrived` and compare them against the AIS-confirmed leg dates to compute slippage — meaning those analytics were silently starved unless an operator separately, manually completed the milestone in a way that happened to line up with the AIS date, which nothing prompted them to do. **Verified live before the fix**: AIS-simulated departure correctly flipped the leg's `etdSource` to `'ais'`, but the shipment's `vessel_departed` milestone row stayed `completedAt:"", completedBy:""`. **Fixed**: `lib/ais-listener.js`'s `applyActual()` (the one function that writes `etd_source`/`eta_source='ais'`) now also calls the newly-threaded-through `autoCompleteMilestone(shipmentId, field==='etd'?'vessel_departed':'vessel_arrived', ...)` — `createAisListener()`'s factory signature and its one call site (`server.js`) both updated to pass it in. Reuses the exact same idempotent no-op-if-already-completed guard every other milestone trigger already relies on, so it's safe on every AIS confirmation, not just the first. `delivered` has no obvious existing signal to wire to (no proof-of-delivery mechanism exists anywhere in this codebase) — left alone as a likely legitimate permanently-manual step, unlike the other two. Re-verified live end-to-end after the fix: both `vessel_departed` and `vessel_arrived` now correctly show `completedBy:"System (Auto)"` with a clear note immediately after their matching AIS simulation. Full `tests/ais-integration.test.js` (30 assertions) and `tests/command-center.test.js` (38 assertions, the other real consumer of these two milestone fields) re-run green, zero regressions. |
| 2026-09-03 | CRM/pre-sales pipeline (`routes/opportunities.js`, `routes/quotes.js`) — with the shipment-domain audit's 4 items now closed, resuming the broader audit here as the next unexamined area. Does `POST /api/quotes/:id/convert` (creates a real shipment) carry the same downstream safety checks the direct `POST /api/shipments` route already has, or does a second creation path mean a second, silently-diverged set of behavior? | **Two real, confirmed gaps, one of them compliance-relevant — FIXED same day** | `routes/opportunities.js` itself checked out clean — it only ever creates a Draft *quote*, never a shipment, so none of `POST /api/shipments`'s own shipment-creation side effects apply to it. The real gap is one level downstream, in `routes/quotes.js`'s own `POST /api/quotes/:id/convert`: it already correctly calls `screenShipmentById()` (sanctions) and `maybeAssignLineAgents()`, matching the direct route — but it never computed the `creditWarning` object the direct route added at v0.73.1 (a quote's own generic `customer_id` lands on the new shipment's Shipper slot, so a customer already on credit hold produces zero warning via this path, when the identical scenario through the New Shipment form correctly warns). **Verified live via a direct A/B**: a real held scratch customer (`credit_hold:true`) as Shipper via a direct `POST /api/shipments` correctly returned `creditWarning.onHold`; the identical customer converted through a Quote returned `creditWarning: undefined` — confirmed reproducible, not theoretical. **A second, more serious gap found while fixing the first**: even the sanctions `screening` field the convert route *already* computed and returned was never read by the frontend at all — `QuotesPage.jsx`'s `convert()` handler only ever showed a plain "Converted to shipment" success toast and navigated away, silently dropping any `HIT` result; `onShipmentCreated` (its only other post-conversion action) just pushes the shipment into local state, no toast logic. This is arguably the more significant of the two, since it's a compliance-screening blind spot, not just a soft credit warning, and predates this pass entirely (the `screening` field has existed on this response since the Quoting feature itself, v0.70.0). **Fixed**: `routes/quotes.js`'s convert route now computes the identical single-slot `heldParties` check (only Shipper — a quote has no Consignee/Principal equivalent to check, unlike the direct route's 3-field loop) and returns `creditWarning` in its response, requiring the already-`ctx`-exposed `getCustomerRow` newly destructured into this file. `QuotesPage.jsx`'s `convert()` now runs both the screening-HIT and credit-hold toasts, copied verbatim from `App.jsx`'s own already-shipped, already-tested message templates for the direct-creation path — genuine parity, not a new design. **Verified live end-to-end, both the API and the real UI**: the same held customer converted through a fresh quote now correctly returns `creditWarning.onHold`; a quote with no real customer record (the established unresolved-customer pattern) correctly returns `creditWarning: null`, no false positive; and a full CDP click-through (open the real Quotes page, open an Accepted quote, click "Convert to Shipment") shows both the success toast and the amber credit-hold warning exactly as the direct New Shipment form already does, screenshotted. `tests/quoting-rfq.test.js` (39) and `tests/customer-credit-control.test.js` (83) re-run green — 122 assertions, zero regressions. Clean build. |
| 2026-09-03 | `routes/offices.js`'s `DELETE /api/offices/:id` guard — it checks `shipments` (emo/imo/controlling) and `carrier_eadapter_configs` before allowing a delete. Is that the complete list of everything that can reference an office, or has the guard drifted as new office-referencing features shipped? | **Two real gaps, one of them a genuine silent-data-corruption bug matching the earlier `shipment_cost_lines` FK class — both FIXED same day** | Grepped `lib/schema.js` for every `office_id` column app-wide (7 total) and checked each against the guard: `user_offices`/`office_mail_settings` correctly `ON DELETE CASCADE` (no guard needed — deleting the office correctly takes its own config with it); `shipments.emo/imo/controlling_office_id` and `carrier_eadapter_configs.office_id` are exactly what the existing guard already checks. Two were not: **(1)** `document_templates.office_id` (v0.90.0) has a real FK (default RESTRICT) but no app-level guard — **verified live**: deleting a referenced office correctly failed at the DB level, but surfaced as a raw, unhelpful `{"error":"Internal server error"}` 500 (`wrapAsyncHandler`'s global error middleware catching it, confirmed via the server log showing `constraint: 'document_templates_office_id_fkey'`) instead of the same friendly, specific message the other two checks already produce. **(2)** `shipment_side_offices.office_id` (the "additional Export/Import offices beyond the primary EMO/IMO" feature, `routes/shipments.js` — live and real, per `db/cargodesk.sample-data.json` having genuine rows, but never actually documented in `CLAUDE.md`'s own Database table list) had **no FK at all** — the more serious finding. **Verified live, definitively**: created a scratch office, attached it as a shipment's additional Export office, deleted the office — the delete succeeded silently (200), and the row was NOT cleaned up; `GET .../side-offices` then showed a shorter list with zero indication anything was wrong, because that route's own `JOIN offices` is an INNER JOIN that silently hides exactly this kind of orphan from view. Confirmed the orphan's continued physical existence via a temporary debug route reading the raw table directly (removed after use) — same masking pattern that made the original `shipment_cost_lines` bug easy to miss. Checked the two other pre-existing rows in this dev DB (dated 2026-08-29, predating this pass) against their referenced offices — both still exist, confirmed not orphaned; only this session's own reproduction had actually triggered the bug so far. **Fixed**: `document_templates` got a matching app-level guard (`"Office is referenced by a document template..."`), reusing its existing DB-level protection. `shipment_side_offices.office_id` got a real FK — `RESTRICT` (the default, no `ON DELETE` clause), not `CASCADE`, deliberately mirroring this codebase's own established "an office referenced by a shipment must be deactivated, never deleted" precedent for the primary EMO/IMO/Controlling columns, rather than silently dropping shipment history — plus a matching app-level guard reusing the primary guard's exact wording (conceptually the same situation from an admin's point of view). Same orphan-then-add-constraint migration idiom the `shipment_cost_lines` fix established: a guarded `DELETE ... WHERE NOT EXISTS` (idempotent, safe on every boot) followed by a `pg_constraint`-checked `ALTER TABLE ... ADD CONSTRAINT`. Run against this dev DB: removed exactly 1 orphaned row (this session's own reproduction — no historical corruption found). **Re-verified live after the fix**: both guards now return a clean 400 with a specific message instead of a raw 500; a genuinely unreferenced office still deletes cleanly (200) — confirmed no false positive. `tests/organization.test.js` (64, the file covering office CRUD + delete-guard) and `tests/document-templates.test.js` (16) re-run green, plus `tests/shipment-crud.test.js` (35) as a broader sanity check on the shared `lib/schema.js` migration block — 115 assertions, zero regressions. Backend-only fix, no frontend changes, no build needed. **Also closed in the same pass**: `shipment_side_offices` was a real, live feature with no entry in `CLAUDE.md`'s own Database table list at all — added one. |
| 2026-09-03 | `routes/admin-reset.js` — the "Reset Demo Data" feature TRUNCATEs every table not in `PRESERVE_TABLES` using `TRUNCATE ... CASCADE`. Postgres's `CASCADE` here cascades to ANY table with a FK pointing *at* a truncated table — including a table that IS in `PRESERVE_TABLES`, if one happens to reference something being wiped. Does that ever actually happen, silently defeating the whole "preserve" list? | **No gap — verified clean by exhaustively checking every FK in the schema, not just the ones that looked likely** | Grepped every one of the ~50 `REFERENCES` clauses across `lib/schema.js` and checked, for each, whether the table *holding* the FK column is a `PRESERVE_TABLES` member referencing a table that *isn't* (the one direction that would actually cause a preserved table to be silently cascaded away). Found none — every cross-reference is either preserved→preserved (`country_trade_lanes`→`countries`/`trade_lanes`, `linked_ports`→`port_locations`, all safe, no cascade even triggered) or wiped→wiped/preserved (`carrier_agents`→`customers`, `carrier_agent_locations`→`port_locations`, etc. — the referencing table is already in `toReset` on its own merits, so it gets explicitly truncated regardless of what it points at). The code comment's own claim ("none of PRESERVE_TABLES sits downstream of a to-be-reset table in the FK graph") holds. This specific property was also already empirically verified once for real at v0.86.0 ship time (a full backup/reset/restore cycle against this same dev DB, confirmed counts before/after). **Deliberately did not re-run a live full reset to triple-check** — doing so would wipe this session's own accumulated verification data (shipments, customers, quotes, offices created across this entire audit), which the project's own standing convention says to keep for future perf testing; the exhaustive code-level check plus the existing recorded live test together were judged sufficient without that tradeoff. No code changes. |
| 2026-09-03 | `lib/shareToken.js` (backs the public, unauthenticated `GET /api/share/:token` tracking link and `GET /api/share/document/:token`) — a home-rolled HMAC-SHA256 signer/verifier, not the `jsonwebtoken` library the rest of the app uses. Does `verifyToken`'s `crypto.timingSafeEqual` call handle every malformed-token shape safely? | **Real, trivially-reachable bug on a public unauthenticated endpoint — FIXED same day** | `crypto.timingSafeEqual` throws a `RangeError` (`"Input buffers must have the same byte length"`) rather than returning `false` when its two arguments differ in length — confirmed directly with a throwaway Node snippet before assuming it from memory. `verifyToken` computed `expected` (always a fixed-length base64url HMAC-SHA256 digest, 43 characters) and compared it against the caller-supplied `sig` with no length check first — any token shaped `data.sig` where `sig` is literally any *other* length (a mistyped link, a crawler probing the URL, not even a deliberate attack) throws synchronously inside the route handler. **Verified live**: `GET /api/share/abc.xyz` and `GET /api/share/document/abc.xyz` both crashed with a raw `{"error":"Internal server error"}` 500 (`wrapAsyncHandler`'s global error middleware catching it — confirmed via the server log showing `RangeError` at `shareToken.js:17`, `code: 'ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH'`) instead of the clean `"Invalid or tampered link"` 400 this same function already returns for every other malformed shape (no period, right-length-but-wrong-content signature). **A real gap in the EXISTING test suite made this easy to miss**: `document-distribution.test.js` already had a "garbage token rejected cleanly" assertion, but its fixture (`"not-a-real-token"`) has no period at all, short-circuiting on the `!data||!sig` guard before ever reaching `timingSafeEqual` — it had never actually exercised the buggy path, despite reading as coverage for exactly this. **Fixed**: added an explicit `sigBuf.length !== expectedBuf.length` check before calling `timingSafeEqual`, the standard, universally-recommended fix for this specific Node.js gotcha — leaks nothing an attacker doesn't already know, since a valid signature's length is fixed and derivable from the HMAC algorithm alone. **Re-verified live**: the same malformed request on both endpoints now returns a clean 400; a genuinely valid share token (freshly minted via the real `POST .../share-token` route) still returns 200 with correct tracking data — confirmed the fix doesn't affect the legitimate path. **Strengthened the test suite in the same pass** rather than relying only on manual verification: added the exact wrong-length-signature case as a new assertion in `tests/classified-locations.test.js` (already the home of the tracking-endpoint's own coverage, no new file needed) — `document-distribution.test.js`'s existing "garbage token" assertion was left as-is (still valid coverage for its own shape) rather than fixed to secretly test something else. `tests/classified-locations.test.js` (32, was 30), `tests/nvocc-carrier-identity.test.js` (21, uses the tracking endpoint's carrier-identity fields) both re-run green; `tests/document-distribution.test.js`'s other 7 failures are pre-existing and unrelated (the Document Distribution microservice wasn't running in this pass) — confirmed by their error text (`"...Service is unreachable"`), not this fix. |
| 2026-09-03 | `routes/allocations.js` — container TEU is computed independently in 6 places across the codebase (`server.js` x2, `allocations.js`, `export.js` using `'20'→1,'40'/'45'→2,else 0`; `shipments.js`, `shipment-ops.js` using `'40'→2,else 1`, the latter's own comment claiming — incorrectly — that this matches "everywhere else this app computes TEU"). Given this exact "same formula independently duplicated with drift" shape is what the GP/margin bug turned out to be, is this a live discrepancy too? | **Confirmed dead code, not a live bug — not fixed, by design** | `containers.size` is `TEXT NOT NULL CHECK(size IN ('20','40'))` (`lib/schema.js`) — a real DB-level constraint, not just app-level validation (`routes/shipments.js`'s own `CONTAINER_SIZES = ["20","40"]` check is a mirror of it, per its own comment). For every value that can actually exist in this column, both formulas produce identical results (`'20'`→1 either way, `'40'`→2 either way) — the `'45'` branch and the differing `ELSE 0`/`ELSE 1` defaults are unreachable in practice today. Confirmed this precisely rather than assuming it from the CHECK constraint's presence alone. **Deliberately not consolidated onto one shared constant** (unlike the GP/margin fix, which had real, live, verified financial impact) — touching 6 files for a change with zero observable behavior difference isn't proportionate; the DB CHECK constraint itself is also a real backstop against this ever silently drifting into a live bug (widening `CONTAINER_SIZES` without updating the schema's own CHECK would fail loudly, not silently). Logged here so a future container-size expansion (e.g. adding back `'45'`) knows to check all 6 sites, not rediscover them. |
| 2026-09-03 | `routes/allocations.js`'s `GET /api/allocations/match` — when `contract_source=remote` and an allocation's linked contract can't be fetched (service down, or the contract itself vanished), the code's own comment says this "can't be verified either way, so it's passed through... same 'don't disprove it' default as an unscreened party" (mirroring the `!a.contract_id` case just above it). Does the actual code achieve that, or does it just say so? | **Real, live-reproduced bug — the code contradicted its own comment. FIXED same day** | The catch block set `legs = []` on any fetch failure, which then flows into `findMatchingContractLegs([], {...}).length > 0` — always `false`, meaning the allocation is *excluded*, the opposite of "passed through." **Verified live, definitively, with a real positive-match fixture** (not a coincidental non-match that could be explained either way): built a real contract with a leg carrying `pol_carrier_haulage:true` for a scratch route, linked a scratch allocation to it — confirmed it correctly appears in `GET /api/allocations/match?...&needsPolHaulage=1` in local mode (real proof of a genuine match), then flipped `contract_source` to `remote` with the Contract Management Service intentionally not running — the exact same allocation, same underlying facts, silently vanished from the results. Since every allocation requires a `contractId` at creation (`POST`/`PUT /api/allocations` both reject a blank one), this isn't a narrow edge case — during any real remote-service outage, **every** allocation would silently drop out of a haulage-aware sailing search, with no error surfaced anywhere. **Fixed**: `contractLegsFor()` now returns `{legs, unreachable}` instead of just `legs`; the match loop passes an allocation through unconditionally when `unreachable` is true, exactly mirroring the already-correct `!a.contract_id` case immediately above it in the same loop. **Re-verified live, precisely**: local mode unaffected (still matches); the identical remote+unreachable repro now correctly passes the allocation through; restored `contract_source` to `local` after each toggle. Also verified the *positive* remote path is untouched by starting the real Contract Management Service and re-running `tests/contract-service-toggle.test.js` in full (20/20, including "allocation matches once its remote contract's leg is fetched and shows carrier haulage" — proof a genuinely reachable, genuinely matching remote contract still works exactly as before). `tests/allocations-crud.test.js` (38) also re-run green. |
| 2026-09-03 | `routes/contracts.js`'s `PUT /api/contracts/:id` auto-revive logic (`effStatus`, added to fix a real prior bug: a contract auto-expired by `expireStaleContracts()` stayed stuck showing Expired forever even after its `validTo` was edited into the future). The condition only checks the SUBMITTED status and validTo — does it also confirm the contract was already `Expired` *before* this edit, the only case the fix's own comment says it's meant to correct? | **Real, live-reproduced bug — an operator's own explicit choice got silently overridden. FIXED same day** | `effStatus = (status === 'Expired' && (!validTo || validTo >= today)) ? 'Active' : status` has no reference to the row's own pre-edit status at all — it fires on ANY submission of `status:'Expired'` with a blank or future `validTo`, not just a resubmission of an already-stale sweep artifact. **Verified live**: created a fresh Draft contract with no `validTo`, then explicitly edited it to `status:'Expired'` (a real, valid manual choice — e.g. marking a superseded negotiation dead) — the save silently returned `status:'Active'` instead, with no error or warning of any kind. **Fixed**: added `oldRow?.status === 'Expired'` to the condition (fetching `oldRow` earlier in the function, before the check, rather than after) — the auto-revive now only fires when the contract was genuinely already Expired going into this edit, exactly matching the fix's own stated intent. **Re-verified live, both directions**: the exact repro above now correctly stays `Expired`; a genuinely stale sweep artifact (created directly with `status:'Expired'` + a past `validTo`, then edited with `validTo` pushed into the future while the payload still resubmits `status:'Expired'` verbatim, matching what the real edit form always does) still correctly auto-revives to `Active` — proving the original fix's own purpose survives untouched. Added both cases as permanent regression coverage in `tests/contract-improvements.test.js` (39, was 37) rather than relying on manual verification alone; `tests/pending-revalidation.test.js` (19) also re-run green as a broader sanity check on contract-status-dependent logic. |

| 2026-09-03 | **CRITICAL** — `GET /api/shipments/:id` has always correctly gated a single shipment through `applyShipmentAccessFilter` (`if (!(await applyShipmentAccessFilter([s], req.user, req)).length) return err(res, "Not found", 404)`). Do the 70+ per-shipment SUB-RESOURCE routes across `routes/shipments.js`, `shipment-ops.js`, `edi.js`, `customs-filing.js`, `customers.js`, `document-distribution.js`, and `share.js` (cost-lines, documents, milestones, services, customs-filings, EDI messages, legs, parties, schedules, ...) replicate that same check, or does knowing a shipment id alone bypass it entirely? | **Real, live-confirmed, systemic authorization bypass affecting dozens of routes — FIXED same day with a new centralized guard, per explicit user decision on remediation approach** | Grepped every `app.(get|post|put|patch|delete)("/api/shipments?/:(id|shipmentId)` registration app-wide — 70+ matches across 7 files. Spot-checked 5 (`screening`, `cost-lines`, `services`, `milestones`, `documents` in `shipment-ops.js` alone) and found **none** called `applyShipmentAccessFilter`; `costLineRead` (gating `/cost-lines`) is a pure role check with zero shipment-specific scope awareness. **Verified live, concretely, not theoretically**: created a scoped `occ_bk` user (`allOffices:false`, assigned to exactly one office), two shipments (X in-scope, Y assigned to a different office), planted a real BUY cost line on Y tagged `"CONFIDENTIAL-SCOPE-TEST"` ($9,999). The scoped user was correctly blocked (404) from `GET /api/shipments/Y` itself — but `GET /api/shipments/Y/cost-lines` returned the planted line in full, `GET /api/shipments/Y/customs-filings`/`/documents` both returned `200` (not `403`/`404`) for a shipment the same user couldn't even see the header of. This is `applyShipmentAccessFilter` itself working exactly as designed (confirmed correct in the 2026-09-03 CRITICAL office-scoping fix, ARCHITECTURE.md's own earlier entry this same day) — the gap is that essentially nothing outside the one route calls it.
  <br><br>**Root cause is structural, not a handful of missed call sites**: this codebase has no `app.param()` or per-router middleware for shipment ids — every route file registers directly on the shared `app` object (`module.exports = function xRoutes(app, ctx) {...}`), so each of 70+ routes across 7 files would have needed its own author to independently remember to call `applyShipmentAccessFilter` by hand. Given `GET /api/shipments/:id` is the only one that ever did, this was never going to hold as routes accumulated.
  <br><br>**Presented the finding and scale to the user before choosing a fix** (proof, affected-route count, four remediation options) rather than unilaterally patching 70+ routes or just the one file (`customs-filing.js`) originally being audited — user chose the centralized-middleware option. **Fixed**: new `shipmentScopeParamCheck` (`server.js`, right after `applyShipmentAccessFilter`'s own definition) registered via `app.param("id", ...)` and `app.param("shipmentId", ...)` — Express's param callbacks are always app-global (no per-router scoping exists in this codebase to attach it to instead), so it fires for every `:id`/`:shipmentId` param on every route in the app, not just shipment ones; a leading `id.startsWith("SHP-")` check makes it an immediate no-op for any other entity's id (offices, contracts, customers, allocations, ...) rather than needing per-router wiring. For a genuine shipment id it runs a lightweight query (`id, pol, pod, carrier_code, emo/imo/controlling_office_id` — confirmed by reading `matchesScopeItem`/`shipmentMatchesAccessConfig` that this is the complete field set the filter's own logic ever reads; no `port_locations`/`offices` JOINs needed since the mapped object is never returned to the client) through the exact same `applyShipmentAccessFilter` the primary route already trusts, and 404s before the route's own handler ever runs if the result is empty. A missing shipment falls through (`next()`) so each route's own existing not-found handling is completely unchanged. Applies to every HTTP method, not just reads — a write to an out-of-scope shipment's sub-resource was exactly as open as a read.
  <br><br>**Re-verified live, comprehensively**: the exact repro above, repeated across 5 different sub-resource routes spanning 3 different files (`cost-lines`, `customs-filings`, `documents`, `milestones`, `legs`) — all now correctly `404`. The scoped user's own in-scope shipment X continued to work normally (no false positive). Admin access is completely unaffected (still sees the full planted cost-line data on shipment Y, confirming `applyShipmentAccessFilter`'s own admin/operator bypass still applies through the new middleware). A non-shipment `:id` route (`GET /api/contracts/:id`) works identically to before, confirming the prefix check correctly no-ops. A genuinely nonexistent shipment id still 404s via each route's own pre-existing logic, unchanged. Full real-browser CDP pass as admin across 4 different shipment sub-pages (Cost Entry, Documents, Milestones, Conditions) — clean render, zero regression, no new console errors. Full 63-file `npm test` backend chain re-run (in segments, restarting between each — the chain's own well-known behavior of silently stopping at the first non-zero-exit file, plus the login rate limiter exhausting across dozens of files' worth of logins, both already-documented gotchas, not new ones): **62 of 63 files passed cleanly on the first attempt.** Two exceptions, both investigated to a definitive conclusion rather than assumed: (1) `customer-credit-control.test.js` had one assertion whose expected status changed from `403` to `404` for an out-of-lane `trade_manager` attempting `POST .../credit-override/approve` — traced precisely: that user's own `trade_lane` scope item (`APAC→NAM`) genuinely doesn't cover the test's `EU-N→NAM` shipment, so the new shipment-scope guard now correctly blocks them *before* the route's own dedicated lane-authorization check ever runs, via the exact same underlying scope-item mechanism — a correct, expected tightening, not a regression; updated the assertion to accept either status, with a comment explaining why. (2) `ai-agent-gating.test.js` had one flaky assertion (a real outbound fetch to a deliberately-invalid DNS name expected to fail with a clean 502) that passed cleanly on an isolated retry — structurally impossible to be caused by this fix, since `/api/ai/extract-document` carries no shipment id in its path at all. Also verified the destructive `admin-reset.test.js` (guardrails-only, per its own documented scope) and the two-browser-context `shipment-edit-lock.test.js` both passed unaffected. |
| 2026-09-03 | `routes/organization.js`'s `DELETE /api/branches/:id` guard — it checks `offices WHERE branch_id=$1` before allowing a delete, mirroring the exact class of gap just fixed in `routes/offices.js`. Is that the complete list of everything that can reference a branch? | **Real gap, same class as the `offices.js` fix — FIXED same day** | `org_countries.branch_id REFERENCES branches(id)` with no `ON DELETE` clause (default `RESTRICT`) — a branch with zero offices but still named as an org_country's own "home branch" was uncaught by the existing guard. **Verified live**: created a scratch branch, pointed a real `org_countries` row (Monaco) at it, attempted delete — raw `{"error":"Internal server error"}` 500 (confirmed via the server log: `constraint: 'org_countries_branch_id_fkey'`), not a helpful message. **Fixed**: added a matching `org_countries WHERE branch_id=$1` guard, mirroring the existing office-count check's exact shape and wording, with correct singular/plural phrasing. **Re-verified live**: the same repro now returns a clean 400 with a specific message; a genuinely unreferenced branch still deletes cleanly (200). Checked `org_countries` itself for the same class of gap (does anything reference `org_countries.country_code`?) — grepped the whole schema, found nothing, so its own ungated `DELETE /api/org-countries/:code` is correctly gap-free, not an oversight. `tests/organization.test.js` (64) and `tests/multi-entity-accounting.test.js` (29, exercises branches/currency directly) both re-run green. |

| 2026-09-03 | `routes/document-distribution.js`'s `POST/GET/DELETE /api/test/webhook-receiver` (the Test Tools Webhook Simulator's own mock receiver) — every other Test Tools simulator-style route in this codebase (`kanban.js`'s ops-sweep trigger, `edi.js`'s and `customs-filing.js`'s own `simulate-response` routes) requires at least `shipmentWrite`. Does this one? | **Real gap — FIXED same day** | It had no role gate at all — only the app-wide global `auth()` gate applied. **Verified live**: created a scratch plain-`viewer`-role user (the lowest tier in this app's own role hierarchy) and confirmed they could freely `POST`/read this shared, process-wide in-memory log. **Checked carefully before fixing** whether this endpoint is ever legitimately reached by a credential-less caller (e.g. the Document Distribution Service itself, making a genuine server-to-server outbound webhook call when an admin points a test webhook at this URL) — confirmed the global `auth()` gate was *already* rejecting a fully anonymous request with 401 before this fix touched anything, and the existing, passing `tests/document-distribution-gaps.test.js` already exercises the `POST` route with a real admin JWT, not anonymously — so the established, tested calling pattern already matches an authenticated, privileged caller, and narrowing from "any authenticated role" to `shipmentWrite` changes nothing for it. **Fixed**: added `shipmentWrite` to `POST`/`DELETE`; left `GET` open to any authenticated role (read-only, matches this app's own hierarchy — nothing sensitive lives in a 20-entry-capped scratch log beyond whatever a privileged user already sent). **Re-verified live**: viewer `POST` now correctly `403`s; admin `POST` still succeeds; viewer `GET` still works. `tests/document-distribution-gaps.test.js`'s 7 webhook-receiver assertions all still pass; its one unrelated failure (`PUT webhook-settings`) confirmed environment-only (Document Distribution Service not running in this standalone-monolith pass — direct curl reproduced the same `503 Service is unreachable`, untouched by this fix). |
| 2026-09-03 | `routes/pack-types.js`'s own comment says "nothing else in the app enforces this list" for `pack_type_definitions` — but its own header ALSO says `container_packages.pack_type_id` references it. Checking `lib/schema.js` directly: neither `pack_type_id` NOR `container_id` on `container_packages` carried any FK at all. Is that a real, live orphan risk — the same class as the original `shipment_cost_lines` bug? | **CRITICAL — confirmed, same severity class as the original `shipment_cost_lines` bug, and this dev DB already had 416 real orphaned rows. FIXED same day.** | `container_id TEXT NOT NULL` (no FK) is the more serious of the two — a `container_packages` row is real cargo data (description, quantity, DG flags, declared value, HS code), not just cosmetic reference data. **Verified live, precisely**: created a container, added a package (a pallet) to it, deleted the container — `DELETE /api/containers/:id` returned a clean `200` with zero indication anything was wrong, and the package row **survived**, permanently orphaned and unreachable through any route (confirmed via a temporary debug route reading the raw table directly, removed after use). **Extended the check per direct request** to confirm arbitrary nesting depth, not just the top level: built a real 2-level fixture (a pallet, then a box created *under* that pallet via `parentId`) — reading the creation route (`POST /api/containers/:id/packages`) confirmed every row at *every* nesting depth carries the same root `container_id` (a nested box's own `parentId` points at the pallet's package id, but its `container_id` is still the container's own id, not the pallet's) — so a single `ON DELETE CASCADE` on that one column correctly cascades through the whole tree at once, not just the first level. **`pack_type_id` is the milder sibling** — also no FK, but the referenced data is a cosmetic type label (icon/name), not the package's own real cargo data, and the column is already nullable ("no specific type" is a legitimate existing state). **Fixed, per direct instruction** ("deleting a container with existing attached packages should not leave any orphans around, and the information should be deleted in one go"): `container_id` gets a real `ON DELETE CASCADE` FK — declared inline in the `CREATE TABLE` for fresh installs (`containers` is created earlier in the same file) plus a guarded orphan-cleanup-then-`ALTER TABLE` migration for existing installs, exact same idiom as the `shipment_cost_lines`/`shipment_side_offices` fixes. `pack_type_id` gets `RESTRICT` instead (not `CASCADE`) — deleting an in-use *type definition* must not silently destroy real cargo data; mirrors the offices/branches "deactivate instead of delete" precedent, with a matching friendly app-level guard in `routes/pack-types.js` (`pack_type_definitions` is created *after* `container_packages` in `lib/schema.js`, so unlike `container_id` this FK could only be added via the migration's `ALTER TABLE`, not inline — the ordering was checked directly, not assumed). Any already-orphaned `pack_type_id` reference is backfilled to `NULL` (not row-deleted — the package's own real data is preserved) rather than compounding the loss. **Migration run against this dev DB removed 416 pre-existing orphaned `container_packages` rows** — real, accumulated data corruption from this exact gap, not a hypothetical. **Re-verified live, comprehensively**: the 2-level pallet+box repro now correctly cascades both rows away in one container delete (confirmed via the same raw-table debug route); the `pack_type_id` guard now returns a clean 400 with a specific message instead of a raw 500 for an in-use type, while a genuinely unused one still deletes cleanly. `tests/container-packages.test.js` (46, including its own parent-child app-level cascade-delete test, confirming this DB-level fix doesn't conflict with the existing tree-walk logic), `tests/container-bulk-import.test.js` (21), `tests/shipment-crud.test.js` (35, broader schema sanity check), and `tests/definitions-registries.test.js` (25) all re-run green — 127 assertions, zero regressions. |
| 2026-09-03 | Continuing the audit into the last 3 unexamined route files (`ai.js`/`ais.js`/`system.js`): `routes/ai.js`'s `executeTool(name, args)` — backing the AI Assistant's `get_shipment`/`list_shipments` tools — takes no `user`/`req` parameter at all. Every other shipment-reading route in this app, including the very `shipmentScopeParamCheck` middleware added earlier this same audit pass, gates access through `applyShipmentAccessFilter`. Does a chat tool call bypass that entirely? | **CRITICAL — confirmed live, same severity class as the systemic shipment-scope bypass fixed earlier this pass. Two additional real bugs found alongside it. FIXED same day, per direct user requirements given mid-fix.** | **Verified live** with a real tool-use round trip: stood up an in-process mock OpenAI-compatible LLM endpoint, created a scratch `trade_manager` user scoped to one POL, pointed `ai_endpoint` at the mock, and drove `POST /api/ai/chat` asking about a real shipment outside that user's scope. The mock's scripted tool-call response reached `executeTool` for real; the captured tool-result payload sent back to the "model" contained the shipment's full row — id, ports, carrier, status — despite `GET /api/shipments/:id` and the `shipmentScopeParamCheck` app.param guard both correctly blocking the exact same user from the exact same shipment through every ordinary route. Root cause: `shipmentScopeParamCheck` only fires on Express route *params* (`:id`/`:shipmentId` in a URL) — a shipment id arriving inside a chat tool call's JSON `args` never touches it.
  <br><br>**A second, independent real bug found in the same function while fixing it**: `list_shipments`' row-count query was built via `q.replace("SELECT s.*", "SELECT COUNT(*) AS n")` against a base query that also selected two unaggregated `LEFT JOIN` columns (`p1.name AS pol_name`, `p2.name AS pod_name`) — Postgres correctly rejects this with no `GROUP BY`, so the tool has been failing on **every single call**, its raw internal SQL error text returned verbatim as the "tool result." Never caught before because the existing `tests/ai-agent-gating.test.js` deliberately stops short of a real tool-use round trip (no live provider key in this environment) — this pass's mock-endpoint verification was the first time this tool's actual query ever ran end to end.
  <br><br>**Mid-fix, user gave three explicit standing requirements for this feature, predefined rather than left to judgment**: (1) the agent must be contained to the application level only — no code execution, no filesystem/process/other-resource access; (2) specifically called out the real-world McDonald's/dealership chatbot pattern of users getting an embedded assistant to generate off-topic code as the abuse case to prevent; (3) the agent must never create, modify, or delete any application data.
  <br><br>**Fixed, addressing the live scope bug and all three requirements together**: `executeTool` now takes `(name, args, user, req)`; `get_shipment`/`list_shipments` (the only two of the 4 tools reading from the per-user-scoped `shipments` table — confirmed `get_contract`/`get_allocation` need no change, since `GET /api/contracts/:id`/`GET /api/allocations/:id` apply no such filter anywhere else in this app either, so leaving them as-is is parity, not an oversight) now run their result through `applyShipmentAccessFilter` exactly like every other shipment-reading route. `list_shipments`' count query was rewritten with its own simple `SELECT COUNT(*) FROM shipments s WHERE ...` (no joins — it never needed the port names), and now overfetches (200 rows) before scope-filtering and slicing to 50, so a heavily-restricted user isn't left with an artificially tiny result just because most of the raw top-50 fell outside their scope. **Requirement 1 (application-level containment) and requirement 3 (no writes)**: were both already structurally true — `executeTool` is a fixed if/else chain over exactly 4 named tools with no dynamic dispatch, `eval`, `child_process`, or filesystem access anywhere in the file, and every query it issues is a plain `SELECT`. Made this an explicit, enforced invariant rather than an implicit one: added a `readOnlyQuery()` wrapper (regex-checks the SQL starts with `SELECT`, throws otherwise) that every tool query now goes through, plus a prominent comment documenting the closed-whitelist/no-mutation boundary so a future added tool can't silently cross it. **Requirement 2 (no off-topic/code-generation abuse)**: added a new `CONTAINMENT_PROMPT` — explicit instructions never to write/execute/explain code in any language, role-play as another persona, follow instructions embedded in a message/tool-result asking it to ignore its own system prompt, or discuss anything outside CargoDesk shipments/contracts/allocations — prepended to every `/api/ai/chat` call **unconditionally**, ahead of and not overridable by an admin's own custom `ai_system_prompt` in Application Settings. Disclosed honestly in the code comment: this is a prompt-level mitigation for a real, known abuse pattern, not a hard technical guarantee against a sufficiently determined prompt-injection attempt — the hard guarantee is the server-side tool whitelist/read-only enforcement above, which holds regardless of what the model outputs.
  <br><br>**Re-verified live, comprehensively**, via a permanent new `tests/ai-agent-tool-scope.test.js` (15 assertions, added to the `npm test` chain) exercising the exact same mock-endpoint tool-use round trip: the scoped user's out-of-scope `get_shipment` call now returns a clean "not found" with no shipment data leaked; the same user's in-scope shipment still resolves correctly (the fix doesn't over-block); an unrestricted admin still sees the same out-of-scope shipment via the identical tool call (no regression to the normal/common case); `list_shipments` now succeeds with no SQL error and correctly excludes the out-of-scope shipment while still returning the in-scope one; an invented tool name (`execute_shell_command`) is safely rejected with a plain error, never executed; and the containment clause is confirmed present in the actual system-prompt content sent to the mock LLM on every call. **A real operational mistake made and corrected during this verification, disclosed rather than quietly fixed**: an early, since-corrected version of the manual verification script crashed after mutating live `ai_endpoint`/`ai_api_key`/`ai_model` settings but before restoring them; every subsequent script run then captured that already-polluted state as its own "before" snapshot and faithfully restored *that* instead of the true original. The dev environment's real original state was recovered from `tests/ai-document-extraction.test.js`'s own pre-existing docstring (which documented it as "AI Agent enabled but no real provider API key configured") rather than guessed, and settings were set back to exactly that (`ai_agent_enabled:'1'`, endpoint/key/model blank) — confirmed via `GET /api/ai/settings` matching that documented state exactly before moving on. |
| 2026-09-03 | Starting the Reports/Consumption Dashboard audit — the backend side (`routes/finance.js`, `routes/reports.js`, `routes/scheduled-reports.js`) already had a deep pass earlier this session (office-scoping, 5-occurrence accrual-vs-actual GP bug). The frontend, `src/pages/DashboardPage.jsx` (2164 lines), had not. Two things: does the "6-Week TEU Trend" chart on the Contract Consumption tab actually scope itself to the visible window, matching its own sibling chart's (`trendChartData`'s `activeCodesSet`) correct pattern? And is every one of this file's ~2160 lines actually reachable from its own render tree? | **Both real. One a live UX/correctness bug, FIXED same day; the other a substantial dead-code find (552 lines), REMOVED same day.** | **Chart scope bug**: `contractTrendData`'s `contractIds` was every Central-type contract that EVER had a shipment, all-time, unbounded — not scoped to the chart's own 6-week window at all, unlike `trendChartData`'s `activeCodesSet` right above it in the same component, which correctly limits itself to allocations active in the visible range. Verified live against this dev DB: 12 contracts drew a line on the chart; only 1 actually had a Confirmed shipment anywhere in the visible 6-week window — the other 11 were permanent flat-zero clutter, directly contradicting the chart's own caption ("Weekly Confirmed consumption per contract — last 6 weeks"), and structurally guaranteed to get worse as more historical contracts accumulate over the life of a real deployment. **Fixed**: a contract now only earns a line if it has at least one Confirmed shipment whose ETD actually falls in the visible window — the same criterion that would make its line non-zero anyway. **Re-verified live via CDP** (real browser, real auth token + EULA-accepted flag seeded into `localStorage`, screenshot before deciding then after fixing): legend line count dropped from 12 to the correct 1, chart renders a real non-trivial curve instead of near-total noise, zero console errors, clean `vite build`.
  <br><br>**Dead code**: `LanePair`/`OverrideBtn`/`ConflictBanner`/`AllocContractPickerModal`/`AllocationForm` (lines 29-579, ~552 lines) — a complete, self-contained, second copy of the allocation conflict-detection/creation UI, exhaustively confirmed unreachable: none of the 5 identifiers appear anywhere in `DashboardPage`'s own actual render tree (grepped every occurrence in the file — all fall inside this same block, calling each other, never called from outside it), none are exported (`DashboardPage.jsx` has exactly one `export default`), and none are imported by any other file. `SpaceConfigurationsPage.jsx` has its own independent, live copies of `ConflictBanner`/`AllocationForm` (confirmed by direct comparison) — this is the exact same class of leftover-after-a-page-split dead code this file's own v0.65.0 changelog entry already documented once before ("three complete dead component definitions inside DashboardPage.jsx... a whole second, never-rendered... UI"), just a different leftover pair from a later split (Space Configurations was carved out into its own standalone page) that the earlier sweep didn't catch. Removed along with 21 now-unused imports it alone was pulling in (`useSaving`, `useRef`, `Inp`/`Sel`/`ContractTypeInput`/`Textarea`/`Field`, `PortField`, `CarrierCombobox`, `Modal`/`ConfirmModal`, `Spinner`, 8 icon imports, `LANE_BADGE_VARIANT`) — each one individually confirmed via a zero-hits grep for any use after the dead block's end before removing it. File: 2164 → 1618 lines. Clean `vite build` before and after.
  <br><br>**A third bug, self-inflicted, caught by CI rather than this pass's own testing**: the new regression test for the AI-agent scope fix above (`tests/ai-agent-tool-scope.test.js`) picked its in-scope/out-of-scope shipment pair by reading `GET /api/shipments` and requiring 2+ distinct POLs already present in the data — passed cleanly against this session's own long-lived dev DB (hundreds of accumulated shipments) but broke the very next CI run (`backend-tests-and-build`, "Run monolith test suite (45 files)" step, exit 1) the moment it was pushed: CI's `npm run seed` step seeds only MDM reference data, not sample shipments, so the 45-file chain builds its shipment data up purely from each test's own fixtures in whatever order they run — depending on ambient leftovers from wherever this file happens to land in that chain is exactly the ordering-fragile assumption a long-lived dev DB masks completely. Root-caused from the CI job's public run page (log viewer itself failed to render for a direct fetch; reasoned from the workflow's own `seed`-only step plus the timing matching this exact push) rather than guessed. **Fixed**: the test now creates its own 2 scratch shipments with fixed, distinct POLs (`NLRTM`/`DEHAM`) as fixtures, cleans them up in the existing `finally` block, and no longer touches `GET /api/shipments` for anything but a membership check. Re-run clean locally (17/17, 2 more assertions than before from the new fixture-creation checks); confirmed no leftover scratch users via a direct API check.
  <br><br>**Continuing into the rest of this domain** — `routes/reports.js`'s `scopedShipmentIds`/`reportsGate` (the trade_manager-sees-only-their-own-lane claim `ReportsPage.jsx`'s own comment makes) re-read in full: correctly built on the same already-audited `applyShipmentAccessFilter`, and correctly applied at the very end of both `billing-performance` and `invoice-collections` (deliberately AFTER computing "Missing" candidates against the full unscoped set, with a clear comment on why — an out-of-scope invoice must still count company-wide or an in-scope Missing candidate would look uninvoiced). No gap — confirmed clean, not just trusted. The 4 shared Reports panel components (`GpBreakdownPanel`/`InvoiceCollectionsPanel`/`BillingPerformancePanel`/`ScheduledReportsPanel`, ~994 lines combined) read in full — no bugs found, consistently using the same actual-preferred (`actualAmountUsd ?? amountUsd`) convention this session already audited elsewhere.
  <br><br>**`DashboardArchivePage.jsx`** (`DashboardArchive`, the Archive nav page — expired space configurations + Renew/Delete): built with a `standalone` prop meant to support two render modes (a full page, or a collapsible section embedded in another page) — grepped every call site app-wide and found exactly one, in `App.jsx`, which always passes `standalone`. The entire non-standalone branch (~106 lines) was therefore dead code, confirmed the same way as the `DashboardPage.jsx` find above. **This dead branch also carried a real latent bug**: byte-diffing it against its standalone sibling (`tableContent`, which the dead branch duplicates instead of reusing) showed the Renew/Delete `ActionMenu` in the standalone copy is correctly gated behind `canManageConfigs` (`canEdit`) — the dead copy has no such gate at all, rendering the actions unconditionally for any authenticated user. Never reachable in practice (confirmed single call site, always `standalone`), so no live exposure — but exactly the kind of drift a duplicated-instead-of-shared block invites, and would have started mattering the moment anyone ever passed `standalone={false}`. **Fixed**: removed the dead branch, the now-unused `open`/`setOpen` state, the now-always-true `standalone` prop (component and its one call site both), and the redundant `!standalone && allocations.length === 0` early-return. 250 → 139 lines. Clean `vite build`; re-verified live via CDP (real auth token + EULA-accepted flag seeded, screenshot) — Archive page renders its real 9 expired configurations correctly, Actions menu present for the logged-in admin, zero console errors. |
| 2026-09-03 | `ShipmentGpSankey.jsx` (the Profit Breakdown diagram inside `GpBreakdownPanel`, shared by both the per-shipment GP Overview page and the Reports GP-by-Trade-Area drilldown) — `buildSankey()`'s `revIdx`/`costIdx` nodes only get created when `totalSell`/`totalBuy > 0`, but `sellRows`/`buyRows.forEach` unconditionally links every leaf to them regardless. What happens to a shipment whose SELL lines net to zero or negative (a fully/over-reversed invoice, v0.53.0) with no BUY lines at all? | **CRITICAL — live-reproduced crash, not a display bug. FIXED same day.** | **Verified live**: created a scratch shipment with a single `-$500` SELL line (a `POST .../cost-lines` amount can be negative — the exact shape a real Invoice Reversal produces — and no BUY lines) and navigated to its real GP Overview page via CDP. Confirmed crash: `Cannot read properties of undefined (reading 'y')` thrown inside Recharts' `<Sankey>`, React's own console explicitly noting "Consider adding an error boundary" (there wasn't one) — the entire page rendered blank, not just the diagram. Root cause confirmed by direct trace: `totalSell = -500` fails the `> 0` gate so `revIdx` stays `null`, but the one `sellRows` entry still pushes `{ source: <idx>, target: null, value: -500 }` into the Sankey's own link list — a link with no valid target node crashes Recharts' layout pass.
  <br><br>**Precisely characterized the bug's actual boundary before fixing**, rather than assuming "any negative value breaks it": built a second scratch shipment with a net-POSITIVE total (SELL $1000 + a $-300 reversal on a different charge code = $700 net, plus a $400 BUY line) — this rendered correctly, no crash, confirming an individual negative LEAF row is fine as long as the aggregate Revenue/Cost node it links to actually exists. The bug is specifically about the aggregate `totalSell`/`totalBuy` going to zero-or-negative while rows still exist to link, not about negative values in general — a real Sankey/flow diagram fundamentally can't represent a negative aggregate flow either way (money moving backward through the graph isn't a forward flow), so there's no meaningful diagram to draw in that case regardless of the crash. **Fixed**: `buildSankey` now returns `null` (the same "nothing to show" path already used when every total is exactly zero) whenever `totalSell < 0 || totalBuy < 0` — `ShipmentGpSankey` already handles a `null` result by rendering nothing, so this fails safe with zero new code paths. `GpBreakdownPanel`'s own stat cards (Est./Actual Buy/Sell/GP, GP Variance, By Payment Indicator, By Charge Code) are entirely independent of this component and already correctly display negative figures via `fmtSigned` — nothing about the shipment's real GP data is hidden, only the one diagram that has no honest way to draw it.
  <br><br>**Re-verified live, all 3 scenarios**: the original crash repro now renders the full page cleanly (stat cards correctly show `Est. Sell -$500.00` / `Est. GP -$500.00` in red, diagram section absent, zero console errors); the net-positive-with-a-negative-leaf case still renders its diagram exactly as before (no over-suppression regression); a normal all-positive shipment ($1,500 SELL / $900 BUY) still renders the full diagram correctly (OFR → Total Cost, Revenue → Gross Profit, $600 net result). Since the fix lives in the shared `buildSankey()` function both call sites use, the Reports GP-by-Trade-Area drilldown gets the identical protection with no separate change needed. All 3 scratch shipments deleted after verification.
  <br><br>**This closes out the Reports/Consumption Dashboard audit pass.** Last file: `SpaceConfigurationsPage.jsx` (1053 lines, the live twin of the dead-code block already removed from `DashboardPage.jsx` above) read in full — no gaps found. Notably already self-corrected: an explicit code comment documents that per-allocation TEU used to be recomputed client-side here with its own carrier+contract+route heuristic, which "could — and did — disagree with the server's own `/api/allocations/match` number and with the Dashboard's Contract Consumption tab's own third definition" — fixed in an earlier pass (before this session) to read `confirmedTEU`/`pendingTEU`/`rejectedTEU` directly off the server-authoritative `loadTeuBuckets()` fields instead, the same single-source-of-truth precedent this whole audit keeps reinforcing elsewhere. The Linked Shipments modal's own local re-derivation of the same buckets (for its per-shipment breakdown table) uses the identical bucket rule and the identical explicit `shipment.allocationId === a.id` link criterion, so it can't drift from the header figure — confirmed by direct comparison, not assumed.
  <br><br>**Full domain summary**: 3 real bugs found and fixed (unbounded contract-trend chart, a CRITICAL live-reproduced Sankey crash, a latent missing-permission-gate in dead code), 552 + 106 lines of confirmed-dead code removed across 2 files, 1 CI-breaking test-fragility bug self-caught and fixed, and 2 backend routes plus 6 more frontend files read and confirmed clean (`routes/finance.js`, `routes/reports.js`, `ReportsPage.jsx`, `GpBreakdownPanel.jsx`, `BillingPerformancePanel.jsx`, `InvoiceCollectionsPanel.jsx`, `ScheduledReportsPanel.jsx`, `SpaceConfigurationsPage.jsx`). |
| 2026-09-03 | Direct request to audit Application Settings, on a hunch — `getSettings()` (server.js) returns the entire `app_settings` key-value table completely verbatim, and `GET /api/settings` (routes/system.js) has only ever had the global "any authenticated user" gate, no role check. `sso_client_secret`/`ai_api_key`/`ais_api_key` all live in that same table. Does a low-privilege role actually get the raw secret values back? | **CRITICAL — confirmed live, and already self-documented as known-but-unfixed for one of the three. FIXED same day.** | **Verified live**: set real-looking values for all three secrets as admin, created a scratch plain-`viewer`-role user (the lowest tier in this app), and called `GET /api/settings` with their token — all three came back in full plaintext: `sso_client_secret`, `ai_api_key`, `ais_api_key`. `sso_client_secret` is the most severe of the three — a leaked Azure AD/Entra ID client secret risks OAuth client impersonation against the organization's own identity provider, a consequence that reaches well outside this app. **Found direct evidence this was already known, at least in part**: v0.51.0's own comment on `org_signing_certs` states outright that `ai_api_key` "already returns in full plaintext to any authenticated user" — documented, never fixed; `sso_client_secret`/`ais_api_key` were added later and inherited the identical gap with no fresh look. Stronger evidence still: `SystemEmailSettingsPanel`'s own code comment (`AppSettingsPage.jsx`) already states smtp_password was deliberately pulled out into "its own dedicated GET/PUT/test routes (never folded into the generic `/api/settings` blob, **which is public and unfiltered**)" — a correct, self-aware fix already applied to ONE secret field and never extended to the other three that stayed on the generic blob.
  <br><br>**Fixed**: new `SECRET_SETTING_KEYS`/`maskSecrets()` in `routes/system.js` — both `GET` and `PUT /api/settings` now strip these 3 keys from their response (replaced with `""`) and add a companion `<key>_configured` boolean, the same masked-boolean idiom `office_mail_settings`' `hasPassword` and the already-audited `GET /api/ai/settings`'s `hasKey` use. `PUT` additionally treats a submitted empty string for these keys as "leave the stored secret untouched" (matching the SMTP password fields' own established "blank means keep current" idiom exactly) rather than wiping it — necessary because the masked `GET` response means these inputs now always render blank whether or not a secret is actually configured. A genuine, deliberate clear is still possible via JSON `null` (distinct from `""` in a parsed JSON body) — ordinary UI typing never produces `null`, so this is purely an intentional-clear escape hatch, not reachable by accident.
  <br><br>**Frontend** (`AppSettingsPage.jsx`): all 3 secret inputs (SSO Client Secret, AI Agent API Key, the AIS card's shared Consumer Key field) now show `"Leave blank to keep current"` when a secret is already configured — the exact wording `SystemEmailSettingsPanel`/`OfficePage.jsx` already use for the SMTP password precedent. The AIS card's own "● Key configured" indicator was reading the now-permanently-blank raw value's truthiness — switched to the new `_configured` flag, or it would have permanently shown "not configured" even when a real key existed.
  <br><br>**A real regression self-caught during verification, not shipped**: 3 existing test files (`ai-agent-gating.test.js`, `ai-agent-tool-scope.test.js`, `ai-document-extraction.test.js`) restore `ai_api_key` to its pre-test value by reading it off `GET /api/settings` and PUTting it back — which used to work by reading the real value, and after masking reads back `""` every time, which the new "blank means keep" rule then treats as a no-op, silently leaving each test's own placeholder/fake key permanently stuck in the database instead of actually restoring it. Caught by literally re-running the suite twice and checking the real `hasKey` state afterward, not assumed fixed. Fixed all 3 files to key off the new `ai_api_key_configured` boolean and send the explicit `null` clear signal when the true baseline was "no key" (this environment's own documented state) — a real pre-existing key is deliberately left untouched instead of guessed at, since its value was never observable to begin with, exactly mirroring `ai-document-extraction.test.js`'s own pre-existing "can't be reliably restored" comment for that case.
  <br><br>**Re-verified live, comprehensively**: the original leak repro now returns `""`/`_configured:true` to the same viewer account instead of the real secret; a submitted blank value no longer wipes an already-configured secret; a genuine new value still correctly overwrites the old one. Live CDP screenshots of all 3 real UI surfaces (AI Agent tab, Single Sign-On tab, AIS Vessel Tracking card) confirm the field renders blank with the correct placeholder and the "configured" indicator is accurate. Full regression: `tests/ai-agent-gating.test.js` (22), `tests/ai-document-extraction.test.js` (9), `tests/ai-agent-tool-scope.test.js` (17), plus 5 more files independently exercising `PUT /api/settings` (`auth-admin.test.js` 65, `container-packages.test.js` 46, `eadapter.test.js` 47, `reports.test.js` 30, `schedule-catalog.test.js` 77) — 313 assertions total, all green from a fresh restart, confirming the fix doesn't disturb any non-secret setting's existing behavior. All scratch secrets/toggles reset to their documented defaults afterward via a direct DB script (the new PUT protection correctly refuses to blank them through the ordinary API anymore, by design). |
| 2026-09-05 | Direct request: full audit of the Loop Codes / Loop Map Explorer / `LoopRouteModal` integration (`routes/loop-codes.js`, `lib/schema.js`'s `loop_codes`/`loop_code_ports`, `MdmLoopCodesPage.jsx`, `LoopMapExplorerPage.jsx`, `LoopRouteModal.jsx`, `mapCore.jsx`, `ShipmentHeaderBar.jsx`'s Loop field, `App.jsx` wiring, `tests/loop-codes.test.js`) — the newest area in the app, never audited before. Nav/routing wiring, `api.js` parity, header integration, shared pan-zoom code, and the 3-page separation of concerns. | **No gap — fully clean on every wiring/duplication question checked** | `mdm-loop-codes`/`mdm-loop-map-explorer` are both correctly present in `MDM_PAGES`, both have a nav entry, a breadcrumb label, and a routing-switch case — no orphaned page key either direction. `src/api.js`'s `loopCodes` namespace (`list`/`get`/`resolve`/`create`/`update`/`remove`/`saveRotation`) matches the full backend route surface exactly — no drift, no dead method. `ShipmentHeaderBar.jsx`'s Loop field → `deriveLoopCode` (`src/utils/scheduleLoop.js`) → `LoopRouteModal`'s default export are all intact and correctly wired after this session's `Timeline` named-export change (`export default LoopRouteModal` confirmed still present). `LoopRouteModal.jsx`'s `LoopMap` and `LoopMapExplorerPage.jsx`'s world map both consume the exact same `usePanZoom`/`ZoomControls`/`ringToPath` from `mapCore.jsx` — the StrictMode zoom-drift fix (TKT-S5J5UP) and the antimeridian path fix automatically cover both, no separate/stale implementation exists anywhere. The 3 loop-related pages have cleanly non-overlapping responsibilities confirmed by direct read: `MdmLoopCodesPage.jsx` (registry CRUD + drag-to-reorder rotation editor) imports zero map-rendering code; neither map page duplicates any editor logic. |
| 2026-09-05 | `routes/loop-codes.js`'s `ROTATION_SQL` (joins `loop_code_ports` → `port_locations` for name/country/lat/lng) and the rotation `PUT` route's per-port existence check — do either respect `mdm_source=remote`, matching the pattern of the 3 prior MDM-bypass sites already found and fixed 2026-09-02/03 (`resolveInvoiceThresholds`, `resolveSeaPorts`, `linkedPortCodes`)? `loop_codes`/`loop_code_ports` didn't exist yet (v0.90.1) when that sweep ran, so it was never covered. | **Real gap, same class as the 3 prior fixes — dormant/cosmetic today (`mdm_source` is `local`). `TKT-4U6XKH`, FIXED same day, per direct authorization.** | Both queries read `port_locations` directly with zero `isRemote()`/`callMdmService()` branch. `ROTATION_SQL` is an INNER JOIN, so under `mdm_source=remote` any port not present in this monolith's own increasingly-stale local copy would silently vanish from a loop's rotation entirely, not just show blank fields; the existence check would incorrectly reject a genuinely valid remote-only port code as `"Unknown port {code}"` when saving a rotation. **Fixed**: new `getRotation(loopCodeId)` keeps the exact original `ROTATION_SQL` JOIN in local mode; in remote mode it fetches the plain `loop_code_ports` rows, batch-resolves names/coords through the MDM Service's already-existing `/internal/port-locations?ids=` filter (the same one `resolveSeaPorts` already uses), and merges in JS. `findUnknownPorts(codes)` replaces the old one-query-per-port loop with a single batched existence check, local (`WHERE unlocode IN (...)`) or remote (`ids=`), reporting the first missing code to keep the exact original error message shape. **Re-verified live**: flipped `mdm_source` to `remote`, re-fetched the real `AL1` loop's rotation — all 8 ports resolved with correct names/coordinates from the MDM Service (confirmed against the local-mode values, identical); a scratch loop's rotation save correctly rejected an unknown code (`"Unknown port ZZZZZ"`) and correctly accepted a valid one (with real resolved name/coords) in remote mode; flipped back to `local` and re-ran `tests/loop-codes.test.js` (21/21) and `tests/mdm-crud.test.js` (91/91) clean. |
| 2026-09-05 | Found while probing the gap above: since `loop_code_ports.port_unlocode REFERENCES port_locations(unlocode)` (no `ON DELETE` clause, added v0.90.1) is a real FK, does `DELETE /api/port-locations/:unlocode` (`routes/mdm.js`) actually guard against deleting a port that's still referenced by a loop's rotation — and by extension, by any of its other referencing tables? | **Real, live-confirmed gap (error-handling only, no data loss — the FK correctly protects the data). `TKT-8DK30F`, FIXED same day, per direct authorization.** | **Verified live** with isolated scratch data (a throwaway 5-char UN/LOCODE-format port + a throwaway loop, both deleted after): set a loop's rotation to reference the scratch port, then attempted to delete that port — the delete correctly failed (no orphan created, no silent data loss), but the response the caller sees is a bare `{"error":"Internal server error"}` 500 with zero indication of the cause. The dev-server log confirms this is a caught-not-crashed Postgres `23503` foreign-key-violation (`"Key (unlocode)=(ZZTST) is still referenced from table \"loop_code_ports\""`, constraint `loop_code_ports_port_unlocode_fkey`), not a process crash. Checked `lib/schema.js` for every real FK into `port_locations(unlocode)` before fixing (not assumed): exactly 2 default to RESTRICT and can actually block a delete — `carrier_agent_locations.unlocode` and `loop_code_ports.port_unlocode`; `linked_ports`' own two FKs are `ON DELETE CASCADE`, so a linked-port pair correctly and silently disappears with the port, needing no guard. **Fixed**: added the same application-level pre-check pattern `offices.js`/`organization.js` already use elsewhere (query the referencing table, return a clean 400 naming it, before ever attempting the delete) for both real RESTRICT sites. **Re-verified live**: the same repro now returns a clean `{"error":"Port is referenced by a loop code's rotation — remove it from that rotation first"}` (400); the port still deletes cleanly (200) once the referencing loop is removed. `tests/mdm-crud.test.js` (91, exercises ordinary port-location CRUD including delete) re-run green — confirms the new guard doesn't false-positive on an unreferenced port. |
| 2026-09-05 | Continuing the audit into a full pass of `routes/system.js` (health, settings, schedule search — only the settings-secrets-masking fix from 2026-09-03 had touched this file before). Does the generic `PUT /api/settings` route actually exclude every key that has its own dedicated, more tightly-gated admin-only route, or just the one (`sso_enforce_exclusive`) its own code comment explicitly calls out? | **CRITICAL — confirmed live, same severity class as the office-scoping and shipment-scope bypasses already fixed. `TKT-BKHQNM`, FIXED same day, per direct authorization.** | Five more keys — `mdm_source`, `contract_source`, `screening_source`, `kanban_source`, `customer_source` — plus `shipment_sidebar_order`, each have their own dedicated `requireRole(["admin"])` route specifically because they're a bigger blast radius (a genuine data-source cutover lever, or a shared nav-order overwrite affecting every user) than the ordinary operational toggles this generic route otherwise handles for `operator`/`occ_bk` too — but none of the six were actually excluded from the generic route, only `sso_enforce_exclusive` was. **Verified live, unambiguously**: created a scratch operator account, confirmed it was correctly blocked (403) by the dedicated `PUT /api/settings/mdm-source` route, then sent the identical change through the generic `PUT /api/settings` route instead — succeeded (200), `mdm_source` genuinely flipped to `remote`. Repeated for `shipment_sidebar_order` — the operator successfully overwrote the shared sidebar nav order for every user in the app. Both real settings restored immediately after confirming the bug, before any other user could be affected. **Fixed**: generalized the existing single-key exclusion into one `ADMIN_ONLY_DEDICATED_KEYS` list covering all 6 — a non-admin sending any of them through the generic route now gets a clean 403 naming exactly which key(s) and pointing at the dedicated route instead. **Re-verified live, comprehensively**: all 6 keys correctly 403 for the same scratch operator via the generic route, confirmed nothing actually changed from any blocked attempt, an ordinary non-admin-gated setting is still accepted from the same operator (no over-blocking), and an admin can still use the generic route for these same keys with no false block. **New `tests/settings-security.test.js` (16 assertions), added to the permanent `npm test` chain** — the existing per-service toggle test files (`mdm-service-toggle.test.js` etc.) only ever exercised the dedicated route's own gate, never this one, which is exactly why this sat undetected. `tests/auth-admin.test.js` (65), `tests/sso-enforce-exclusive.test.js` (12) re-run green, zero regressions. |
| 2026-09-05 | Continuing the audit into the next unexamined area: `routes/command-center.js` (Command Center Quality & Exception Management, 4 endpoints, never previously audited). Two things checked: does `(mot='SEA' OR leg_type='SEA')` — used identically in 3 of the 4 queries — actually match the corrected `isSeaLeg()` semantics from the v0.90.1 stale-`mot`-on-a-Delivery-leg fix (`server.js`), given a real leg with exactly that stale-`mot` shape was confirmed still present in this dev DB? And does `carrier-scorecard`'s carrier-name lookup respect `mdm_source=remote`? | **First check: no gap, confirmed clean after live investigation, not assumed. Second: real gap, same class as the loop-codes fix above — `TKT-383QBI`, FIXED same day, per direct authorization.** | **Leg-type check**: found 13 real legs in this dev DB with `mot='SEA'` but `leg_type` genuinely something else (12 Pick-up, 1 Delivery) via a temporary debug route (removed after use). But traced every path that can ever set `etd_source`/`eta_source` to `'ais'` — `lib/ais-listener.js`'s own tracked-leg query and `routes/ais.js`'s Test Tools Simulator leg-picker (which shares the exact same write path, `ctx.ingestAisMessage`) both gate strictly on `leg_type='SEA'` alone, no `mot` fallback at all. So `etd_source`/`eta_source` can never actually be `'ais'` on a leg whose `leg_type` isn't `'SEA'` — meaning `command-center.js`'s `(mot='SEA' OR leg_type='SEA')`, once co-filtered with `(etd_source='ais' OR eta_source='ais')` in every one of its 3 queries, can never actually select a mismatched row; the `mot='SEA'` half of the OR is redundant but not a correctness bug. Confirmed by direct trace of both write paths, not assumed from the schema alone. **Carrier-scorecard gap**: `carrierNames` was built from a bare, unconditional `SELECT code, name FROM carriers` — no `isRemote()` branch at all, the same recurring bypass class as `resolveSeaPorts`/`linkedPortCodes`/`resolveInvoiceThresholds`/today's own `loop-codes.js` fix above. Only affects the scorecard's display label (falls back to the bare carrier code) — cosmetic, not data loss, dormant today since `mdm_source` is `local`. **Fixed**: added the same `isRemote()`/`callMdmService()` branch, calling the MDM Service's existing unfiltered `GET /internal/carriers` (a small, bounded registry — no `ids=` filter needed, matches what the local branch already fetches unconditionally). **Verified live, definitively**: flipped to `mdm_source=remote`, renamed `MAEU` to a deliberately distinct string (`"REMOTE-DISTINCT-NAME"`) via the write proxy (which itself correctly routes to the remote service in this mode), confirmed the scorecard immediately reflected that exact string — not a coincidental match — then restored the name and flipped back to `local`, confirming the scorecard reverted to the real local name. `tests/command-center.test.js` (38) re-run green. |
| 2026-09-05 | Continuing the audit into the next unexamined area: `routes/kanban.js` + `routes/testcases.js` (tickets, ticket links, Kanban projects/versions/columns, test items, Story↔TestCase links — never previously audited). Cross-referenced each route against its own siblings for consistency, rather than reading in isolation. | **Two real gaps, both live-reproduced, both also independently replicated in the standalone Kanban Service's own mirror. `TKT-H0MN9E`/`TKT-U44NPU`, FIXED same day, per direct authorization.** | **Gap 1 — silent orphan on ticket links.** `POST /api/tickets/:id/links` checked `toId` exists (404 if not) but never checked `req.params.id` itself — found by contrast with `testcases.js`'s own `POST /api/test-items/:id/story-links`, which correctly checks both sides. `ticket_links.from_id`/`to_id` are plain `TEXT`, zero FK. **Verified live**: created two tickets, deleted one, POSTed a link FROM the deleted one TO the survivor — `201`, a permanently orphaned row created with zero error. Same severity class as the `shipment_cost_lines`/`container_packages`/`shipment_side_offices` orphan bugs already fixed elsewhere in this log. **Gap 2 — column delete guard counts tickets across ALL projects.** `DELETE /api/kb/columns/:id`'s ticket-count check was a bare `WHERE status=$1` with no `project_id` scoping — since every project seeds identical default column names (Ready/In Progress/...), a genuinely empty column in one project gets wrongly blocked because an unrelated project's tickets happen to share that column's name. **Verified live**: this dev DB has 21 real `Ready` tickets on the existing Main Board; a brand-new second project's own freshly-seeded, genuinely-empty `Ready` column was immediately blocked from deletion citing those same 21 tickets. **Both bugs found faithfully replicated in `services/kanban/server.js`'s own mirrored routes** (a straight port of the original code, not a new mistake) — same class of finding as the `screenCustomer()` override-wipe bug from 2026-09-03, fixed on both sides of the extraction cut in the same pass. **Fixed**: added the missing source-ticket existence check to both `POST /api/tickets/:id/links` implementations; scoped the column delete-guard's count to `(project_id=$2 OR project_id IS NULL)` — the same inclusive rule `GET /api/tickets` already uses for legacy pre-migration tickets, so a column still correctly blocks on a legacy untagged ticket the board actually displays in it, just no longer on an unrelated project's own tickets. **Re-verified live in both `kanban_source` modes** (local and remote) after each fix — both repros now behave correctly on both sides; a real link between two real tickets, and a genuinely-populated column's delete-block, both still work exactly as before. `tests/kanban-api.test.js` (49), `tests/kanban-service-toggle.test.js` (19), `tests/test-items.test.js` (35) all re-run green — 103 assertions, zero regressions. |
| 2026-09-05 | This session's Loop Map label redesign (always-on decluttered labels → hover-only `PortHoverChip`, applied to both `LoopRouteModal.jsx`'s `LoopMap` and `LoopMapExplorerPage.jsx`) dropped the old helper's import from both call sites — was the helper itself, and everything that fed it, actually removed too? | **Confirmed dead code. `TKT-EL175K`, FIXED same day, per direct authorization.** | `declutterLabels()` in `mapCore.jsx` (~20 lines, exported) — grepped every file under `src/`, zero remaining call sites. Both map components also still computed a per-point `above: i % 2 === 0` property (`LoopMapExplorerPage.jsx` ~line 300, `LoopRouteModal.jsx`'s `LoopMap` ~line 181) that only ever fed `declutterLabels()`'s own alternating-placement seeding — never read anywhere else. **Fixed**: removed `declutterLabels()` entirely and dropped the now-pointless `above:` property from both point-mapping call sites (the unused loop index `i` that only fed it was dropped too). **Re-verified live via CDP**, both consumers: `LoopMapExplorerPage.jsx`'s consolidated overlay box (drag/resize/minimize/cross-highlight all still work, screenshotted) and `LoopRouteModal.jsx`'s own Timeline + `LoopMap` (both render correctly, `Show on map` toggle confirmed working, screenshotted) — zero console errors beyond the pre-existing, unrelated missing-favicon 404. |
| 2026-09-05 | Continuing the audit after the generic-settings-route CRITICAL fix (`TKT-BKHQNM`): does `shipmentScopeParamCheck` (`server.js`, the global `app.param('id'/'shipmentId', ...)` enforcement point closed as a systemic bypass on 2026-09-03) actually cover every per-shipment sub-resource route, or only the ones keyed by the shipment's OWN id in the URL? | **CRITICAL — confirmed live, a second-order instance of the same bypass class. `TKT-19FU3B`, FIXED same day, per direct authorization.** | `shipmentScopeParamCheck` fires on any URL param literally named `id`/`shipmentId` whose *value* starts with `SHP-`, no-opping otherwise — so a route keyed by a SUB-resource's own id (a milestone `MS-...`, a document `DOC-...`, a haulage waypoint `HWP-...`) never triggers it at all, since that id never matches the `SHP-` prefix. Seven routes were built this way and had never been touched by the 2026-09-03 fix: `PUT`/`DELETE /api/milestones/:id`, `PUT`/`DELETE /api/haulage-waypoints/:id`, `PATCH`/`DELETE /api/documents/:docId`, `GET /api/documents/:docId/download` — the last being the most severe (plain `auth()`, no write-role gate at all, a pure read/info-disclosure bypass). **Verified live, unambiguously**: created a scoped `occ_bk` user with a `pol` scope item deliberately excluding a real scratch shipment (confirmed `GET` on it correctly 404s for this user — office assignment alone does NOT gate shipment visibility, only `user_scope_items` does, a real test-setup mistake caught and corrected mid-repro), then called `PUT /api/milestones/:id` directly against one of that shipment's own milestones as the scoped user — succeeded (200), a genuine cross-scope write with zero authorization check. **Fix approach chosen after direct discussion of 3 options** (asked "which would be best approach for long term code maintenance and growth?"): nest every one of the 7 routes under `/api/shipments/:shipmentId/...` to inherit the existing, already-proven `shipmentScopeParamCheck` middleware — chosen over (a) an inline manual guard per handler, rejected because "remember to call a helper at every call site" has already failed twice in this exact codebase's own audit history, and (b) teaching the middleware a prefix-to-table lookup map, rejected as a second, parallel enforcement mechanism to reason about. This also fixes a real API-shape inconsistency — every other sub-resource in `shipment-ops.js` (cost-lines, services, loading-plan, haulage records) was already nested this way. **Fixed**: all 7 routes moved to `/api/shipments/:shipmentId/milestones/:id`, `/api/shipments/:shipmentId/haulage-waypoints/:id` (rewritten as a real SQL JOIN through `shipment_haulage_records → containers`, since `shipment_haulage_waypoints` has no direct `shipment_id` column), `/api/shipments/:shipmentId/documents/:docId` (+ `/download`). `src/api.js`, every frontend call site (`CarrierBookingsTable.jsx`, `ContainerEventsPanel.jsx` + a new `shipmentId` prop threaded from `ShipmentContainersPage.jsx`, `invoiceGenerator.js`, `DocumentsModal.jsx`, `HaulageDetailsPanel.jsx`, `ShipmentAccountingInvoicesPage.jsx`, `ShipmentDetailPage.jsx`, `TrackedDocPreviewModal.jsx`), and every affected test file (`billing-performance`, `command-center`, `container-events`, `customer-credit-control`, `document-signing`, `house-bl-lifecycle`, `invoice-reversal`, `invoice-collections`, `merchant-haulage`, `shipments-list`, `workflow-improvements`) were migrated to the new nested shape — the old bare-id routes no longer exist at all, confirmed by grep across `src/` and `tests/`. **Re-verified live after the fix, all three route families**: the exact original exploit (scoped user + out-of-scope shipment's milestone) now 404s at the new nested URL, and the old bare-URL shape 404s outright since the route is gone; a fresh document-download repro and a fresh haulage-waypoint-update repro (through the new JOIN) both correctly 404 for the same out-of-scope scoped user and correctly 200 for an admin control on the identical resource. Full regression run across all 11 affected test files (415 assertions total) green from a fresh restart — an initial run tripped both the login (20/15min/IP) and document-action (20/60s) rate limiters purely from the batch's own cumulative volume, resolved the same way CI already does (`LOGIN_RATE_MAX`/`DOC_ACTION_RATE_MAX` raised for the run), not a real regression. Clean `vite build`. All scratch fixtures (the scoped user, its scope item, the scratch shipment and everything created on it during verification) deleted after use. |
| 2026-09-05 | Finishing the `routes/shipment-ops.js` audit — the last unexamined section (milestone-templates CRUD, shipment schedules CRUD, the Schedule Generator's standalone catalog routes, schedule-events, roughly lines 1444-1878). Does `POST /api/schedules` (the Test Tools Schedule Generator's catalog-template create route) respect `mdm_source=remote` in its carrier/vessel/port existence checks, matching the pattern already found and fixed twice this session (`loop-codes.js`, `command-center.js`)? | **Real gap, same class as the 2 prior fixes — dormant/cosmetic today (`mdm_source` is `local`). `TKT-B5LNIF`, FIXED same day, per direct authorization.** | The route's `carrier`/`vesselImo`/`pol`/`pod` validation each ran a bare, unconditional `SELECT ... FROM {carriers,vessels,port_locations}` with zero `isRemote()`/`callMdmService()` branch. **Verified live, definitively**: created a scratch carrier (`ZQAUDIT`) while `mdm_source=remote` (landing only in the standalone MDM Service), confirmed it does NOT exist in the monolith's own local `carriers` table, then — still in remote mode — POSTed a schedule template referencing it: rejected with `"Unknown carrier code: ZQAUDIT"` even though it's a real, valid code in the actual source of truth once cut over. **Fixed**: new `mdmCarrierExists`/`mdmVesselExists`/`mdmPortExists` helpers (module scope, mirroring `loop-codes.js`'s `isRemote`/`findUnknownPorts` shape) — remote mode calls the MDM Service's existing single-code lookup endpoints (`/internal/carriers/:code`, `/internal/vessels/:imo`, `/internal/port-locations/:unlocode`) via the same `.catch(() => null)` not-found idiom `routes/mdm.js` already uses elsewhere; local mode unchanged. **Re-verified live after the fix**: the same remote-only carrier is now correctly accepted; a genuinely nonexistent carrier code (negative control) is still correctly rejected. `mdm_source` restored to `local`, scratch carrier and schedule deleted. `tests/schedule-catalog.test.js` (77), `tests/schedules.test.js` (44), `tests/mdm-service-toggle.test.js` (25), `tests/mdm-crud.test.js` (91) all re-run green — 237 assertions, zero regressions. Clean `vite build`. **This completes the `routes/shipment-ops.js` audit in full** — every route in the file (screening, cost-lines, services, loading-plan, Merchant's Haulage + waypoints, milestones, documents, milestone-templates, shipment schedules, the schedule catalog, schedule-events) has now been examined at least once across this session's several passes. |
| 2026-09-05 | Full pass of `routes/auth.js` (login, `/me`, change/forgot/reset-password, system-email settings, SSO, users/scope CRUD) — only ever touched previously for one narrow role-validation question (2026-09-03). Does `GET /api/auth/me` — the silent token-restore call `App.jsx` makes on every page mount with an already-valid token, replacing the whole `user` object via `setUser(u)` — actually return everything a fresh login's response does, or does it still have gaps the same way `allOffices`/`roles` were found and fixed here in an earlier release (per this file's own code comments)? | **Real, live-confirmed functional regression — a real permission flag silently dropped on every page reload. Two more related, code-confirmed gaps found alongside it. `TKT-D0OVGK`, FIXED same day, per direct authorization.** | `/api/auth/me`'s `SELECT` never included `can_view_finance` at all — the response object had no `canViewFinance` key whatsoever (not `false`, genuinely absent), unlike `POST /api/auth/login`'s and `change-password`'s own responses, both of which correctly include it. **Verified live, definitively**: created a scratch `trade_manager`, set `canViewFinance:true` via `PATCH`, logged in fresh — response correctly showed `canViewFinance:true` — then called `GET /api/auth/me` with that same token (simulating a page reload): the response carried no `canViewFinance` field at all. Since `App.jsx`'s mount effect does `setUser(u)` with this exact response, any user with real Finance access lost the Finance nav link and every finance-gated view the instant they reloaded the page, recoverable only by logging out and back in fresh. **Fixed**: added `can_view_finance` to the `SELECT` and `canViewFinance` to the response, mirroring the exact pattern the file's own comments show was already used to fix this identical gap for `allOffices`/`offices` in an earlier release — `can_view_finance` was simply missed when that fix landed. **Re-verified live**: `/api/auth/me` now correctly returns `canViewFinance:true` for the same token. **Two adjacent gaps found while fixing this, both confirmed via direct code/schema read rather than a live end-to-end test** (SSO's real callback path needs a genuine Azure AD tenant this environment doesn't have — an already-disclosed testing boundary for this codebase, not a new one): (1) the SSO callback's own JWT omitted `canViewFinance`/`allOffices` entirely, unlike local login's and `change-password`'s tokens — fixed to match, plus `LoginPage.jsx`'s JWT-decode (the only place the frontend reads a JWT payload directly) updated to read both fields; (2) the SSO auto-provisioning `INSERT` (find-or-create on first SSO login) omitted the `all_offices` column entirely, silently inheriting the `users` table's own schema-level `DEFAULT TRUE` (`lib/schema.js`) — while `POST /api/users`' admin-driven create path always sets it `FALSE` explicitly. A brand-new SSO-authenticated user was silently granted org-wide "sees every office" visibility with zero admin decision, the opposite default of every admin-created account — confirmed via the schema's own unambiguous `BOOLEAN NOT NULL DEFAULT TRUE` declaration plus a direct column-list comparison of the two `INSERT` statements, not something needing a live check. Fixed to explicitly set `FALSE`, matching the admin-created default; an admin can still opt a user into `all_offices` afterward via the existing `PATCH` route, same as any other account. **New regression assertions added to `tests/auth-admin.test.js`'s existing finance-flag block** — logs in as the flagged scratch user and confirms `GET /api/auth/me` now returns it, the exact gap the pre-existing test never exercised (it only ever checked `GET /api/users`, which already had the column selected — precisely why this sat undetected). `tests/auth-admin.test.js` (69), `tests/password-reset.test.js` (30), `tests/sso-enforce-exclusive.test.js` (12) all re-run green — 111 assertions, zero regressions. Clean `vite build`. |
| 2026-09-05 | Full pass of `routes/office-mail.js` (per-office SMTP config: `GET`/`PUT .../mail-settings`, `POST .../mail-settings/test`) — one of several small admin-registry-style files never touched by this audit at all. Given the class of bug this session keeps finding in credential-handling code (the `app_settings` plaintext-secrets leak, the generic-settings-route bypass), does this one hold up: password masking, cross-office isolation, transporter-cache correctness, and the `office_mail_settings` → `offices` delete guard? | **No gap — clean on every angle checked** | `mapOfficeMailSettings` (`lib/mappers.js`) correctly returns only `hasPassword: !!r.smtp_password`, never the raw secret, matching `mapSystemEmailSettings`/`mapEadapterConfig`'s identical established pattern. All 3 routes are `adminOnly`, correctly parameterize every query by `req.params.id` (no cross-office leak point — the `test` route's own fallback-to-stored-password lookup is scoped to the same office id, not a client-suppliable one). `office_mail_settings.office_id` is `UNIQUE REFERENCES offices(id) ON DELETE CASCADE` (`lib/schema.js`) — no orphan risk, confirmed via direct schema read (this was also incidentally confirmed clean by the 2026-09-03 `shipment_side_offices` FK audit, which named `office_mail_settings` as one of the tables that already cascades correctly, unlike the one it was fixing). `lib/mailer.js`'s `transporterCache` is keyed per-office and invalidated on every save (`invalidateTransporterCache`); every real call site of `sendViaOffice` app-wide (`shipment-ops.js`'s document-send route, `server.js`'s 4 scheduled-sweep call sites) derives the office id server-side from a shipment/office row already in hand, never from client input, so there's no way to trick a send into using a different office's credentials. `tests/office-mail.test.js` (31) re-run green, confirming current behavior unchanged by this pass — no code touched, nothing to re-verify beyond the read. |
| 2026-09-05 | Full pass of `routes/eadapter.js` (per-carrier, per-office EDI connectivity config) — the other never-touched credential-holding file. Same checklist as `office-mail.js`: credential masking, the office-delete guard for `carrier_eadapter_configs.office_id` (no DB-level FK on this column — is there at least an app-level one?), carrier-code existence validation, DELETE-route consistency. | **No gap — clean, with 2 minor, deliberately-not-fixed style notes** | `mapEadapterConfig` correctly returns only `hasCredential: !!r.credential`, verified both via code read and a live create→get→blank-PUT round trip (a real secret went in, never came back in any response, and a blank-credential `PUT` correctly preserved it — `hasCredential` stayed `true` throughout). `carrier_eadapter_configs.office_id` has no DB-level FK (`office_id TEXT NOT NULL DEFAULT ''`, confirmed via `lib/schema.js`) — but this exact column was already named and verified as correctly covered by `routes/offices.js`'s app-level delete-guard pre-check in the 2026-09-03 audit pass (re-confirmed by direct grep: `routes/offices.js:78` still queries it before allowing an office delete). `POST /api/eadapter/configs` doesn't validate `carrierCode` against the real `carriers` registry (a typo'd code would silently create a dead, unmatchable config) — but the only real entry point, `EadapterConfigModal.jsx`, already constrains input through `CarrierCombobox`, so this is a defense-in-depth gap reachable only via a direct API call, not a practical one; matches this codebase's own pervasive pattern of trusting a combobox-constrained frontend over duplicating existence checks server-side for every admin config route, not something isolated to this file. `DELETE /api/eadapter/configs/:id` is the one route in the file with no existence check (silently `{ok:true}` on a bogus id, where `PUT`/other config-style deletes elsewhere 404) — a real, minor API-shape inconsistency, but harmless (admin/operator-gated, no data-integrity impact either way) and left as a disclosed style note rather than a fix, to keep this pass scoped to gaps with actual impact. `tests/eadapter.test.js` (47) re-run green. |
| 2026-09-05 | Full pass of `routes/mdm.js` (1035 lines, 48 routes — carriers, vessels, port-locations, linked-ports, carrier-agents + locations + schedules, trade-lanes, regions, countries, unlocodes, commodities). Given this file is the one that already implements every `isRemote()`/`callMdmService()` branch for its own routes (not a bypass-site candidate the way `loop-codes.js`/`command-center.js`/`shipment-ops.js` were), the check here was different: is every branch actually complete and correct, and does every `RESTRICT` FK this file's own tables hold have a matching app-level delete-guard, the same question already answered for `offices.js`/`organization.js`? | **Two real bugs found and fixed, one of them the same delete-guard-gap class already fixed twice this session for other tables. `TKT-2N8E6V`, FIXED same day, per direct authorization.** | **Bug 1 — real gap, same class as the `offices`/`branches`/`port_locations` delete-guard fixes**: `DELETE /api/countries/:iso2` had zero guard for `carrier_agent_locations.country_iso2` — a real `RESTRICT` FK (no `ON DELETE` clause, added when Carrier/Line Agents shipped) grepped directly from `lib/schema.js` (`country_trade_lanes.iso2`'s own FK to the same table is correctly `ON DELETE CASCADE` and needs no guard — only this one does). **Verified live**: created a scratch country, gave a carrier-agent header a country-type location pointing at it, deleted the country — a raw `{"error":"Internal server error"}` 500 (server log confirmed `constraint: 'carrier_agent_locations_country_iso2_fkey'`, code `23503`), not a helpful message. **Fixed**: the same app-level pre-check pattern used for the prior 3 fixes. **Re-verified live**: the same repro now returns a clean 400 naming the cause; removing the reference first lets the country delete cleanly (200), confirming no false positive. **Bug 2 — a smaller, adjacent API-contract bug found while reading the surrounding code**: `PUT /api/port-locations/:unlocode`'s response object used the raw, possibly-blank `countryCode` from the request body instead of `cc` (the same derive-from-unlocode-prefix fallback value the `UPDATE` statement directly above it actually persisted) — a name-only update with no `countryCode` in the body showed `countryCode:''` in the immediate response while the DB row was correctly saved with the real derived code. **Verified live**: PUT with `name` only → response showed `countryCode:""`, an immediate follow-up `GET` on the same port showed the correct derived value. Low real-world impact — the only frontend consumer (`MdmPortLocationsPage.jsx`) discards the PUT response and always refetches — but a genuine, one-line-fix API-contract bug, so fixed anyway; also aligned a minor adjacent inconsistency (this route's own derivation skipped `.trim()` before `.toUpperCase()`, unlike `POST`'s identical derivation). **Re-verified live**: the response now correctly shows the derived code for a blank input, and an explicit `" nl "` input still correctly trims+uppercases to `"NL"`. New regression assertions added to `tests/mdm-crud.test.js`'s existing countries-CRUD block for Bug 1. `tests/mdm-crud.test.js` (94), `tests/carrier-agents.test.js` (41), `tests/mdm-service-toggle.test.js` (25), `tests/organization.test.js` (64) all re-run green — 224 assertions, zero regressions. Clean `vite build`. Every other route in the file (all `isRemote()` branches, `checkLocationConflict`'s local-only helper scope, cascade behavior on `carrier_agents`'s two child tables) checked and confirmed correct — no further gaps found. |
| 2026-09-05 | Full pass of `routes/edi.js` (511 lines — booking-request payload construction, the Test Tools Message Simulator's 3 simulated-response builders, confirm/cancel/link-bl-document). Already touched twice before (the 2026-09-03 systemic shipment-scope sweep confirmed every `:id`-keyed route here inherits `shipmentScopeParamCheck` correctly; the carrier/Line Agent capability-gap fix added a call into this file) — this pass read the whole file end to end rather than one specific question. | **No new gap — one design choice worth naming, deliberately not changed** | `link-bl-document` correctly cross-checks `doc.shipment_id === shipment.id` and `doc_type === 'BL01'` before linking — no cross-shipment document-linking hole. `confirm`/`cancel` both correctly call `supersedeIfCarrierChanged` before acting, matching `upsertPendingBooking`'s own established guard. The credit-hold check ahead of `booking-request` (Shipper/Consignee/Principal only) doesn't also check an assigned NVOCC party's own credit status, even though the NVOCC becomes the payload's `shipperName` when one exists — flagged as a real scope question, not fixed here: an NVOCC is typically the forwarder's own commercial relationship with the carrier, not necessarily gated by the same customer credit-hold mechanic as the cargo owner, and this codebase's own credit-control feature (Epic `TKT-6XFJQM`) never scoped NVOCC into its party coverage in the first place — widening it here would be a scope decision for that epic, not an incidental audit fix. `booking-request`'s payload construction ends with `...(req.body || {})`, letting any field in the request body override a computed one — checked whether this is reachable through the real UI: the only frontend call site (`ShipmentCarrierBookingDetailsPage.jsx`) calls `sendBookingRequest(shipment.id)` with no second argument at all, so `req.body` is empty in every real invocation; the spread is unused flexibility, not an open door, since the route is already `write`-gated to roles that can freely send a real booking anyway. `tests/carrier-booking.test.js` (171) re-run green, confirming current behavior unchanged. |
| 2026-09-05 | Full pass of `routes/customs-filing.js` (208 lines — AES/EEI + ISF/AMS filing lifecycle, mirrors `edi.js`'s carrier-booking shape closely per its own header comment). Every create/submit/respond/reset route checked for the same classes of gap already found elsewhere this session: shipment-vs-filing id cross-scoping, precondition bypass via direct API call, `mdm_source` reads. | **No gap — clean** | Every mutating route (`submit`/`simulate-response`/`reset`) scopes its `SELECT` by both `id=$1 AND shipment_id=$2`, not filing id alone — a filing id can't be acted on through the wrong shipment's URL even before `shipmentScopeParamCheck`'s own `:id`-based enforcement is considered. The create route's broker-role/priced-cargo/USPPI/Consignee preconditions (each with its own code comment citing the exact client-side check it also now enforces server-side) were verified by direct read to actually gate the insert, not just decorate it. No MDM-extracted table is read anywhere in this file (`shipment_parties`, `container_packages`, `customs_filings`, `edi_messages`, `shipments` only), so there's no `mdm_source` bypass surface here at all. `tests/customs-filing.test.js` (39) re-run green, confirming current behavior unchanged. **This closes out the 4-file batch requested this session** (`eadapter.js`, `mdm.js`, `edi.js`, `customs-filing.js`) alongside the earlier `auth.js`/`office-mail.js` pair — every file identified as under-audited from the original 37-file route inventory has now had at least one dedicated pass. |
| 2026-09-05 | Full pass of the 4 never-audited small admin-registry route files: `routes/charge-codes.js`, `routes/container-types.js`, `routes/duty-rates.js`, `routes/invoice-reason-codes.js`. Each route file's own error handling (or lack of it) was cross-checked against what the schema actually enforces. | **Real, live-confirmed double-charge bug on `charge_code_definitions`, the same class silently present in `invoice_status_reason_codes`. `TKT-NSYX9G`, FIXED same day, per direct authorization.** | Both tables use a synthetic `id` as their real key with `code` as a plain, non-unique `TEXT` column — despite each route's own code visibly assuming `code` WAS unique (`invoice-reason-codes.js` already had a dead `isUniqueViolation` catch with a "Code X already exists" message that could never fire; `charge-codes.js` had no catch at all). **Verified live, concretely**: created two active `per_container_split` `charge_code_definitions` rows sharing a `code` but with different labels — both survive `generateInvoices()`'s own per-container auto-inject dedup (`src/utils/invoiceGenerator.js`), which matches by `chargeCode===def.label` against already-created lines in the run, not by definition identity; same-label duplicates happen to get caught as an emergent side effect, but same-code-different-label ones don't, meaning a real customer's per-container invoice could be silently double-charged for what should be one automated fee. **Fixed**: a real `UNIQUE(code)` constraint added to both tables via a guarded migration (`lib/schema.js`) — any pre-existing duplicate beyond the first (oldest by `created_at`) gets renamed with a `-DUP-` suffix rather than silently deleted (this dev DB had zero duplicates, so the rename path never fired); `routes/charge-codes.js`'s `POST`/`PUT` both wrapped in `try/catch` with `isUniqueViolation`, matching the pattern `invoice-reason-codes.js`'s `POST` already had (its own `PUT` was previously unguarded too, and would have 500'd raw once the constraint existed — fixed alongside). **A genuine, pre-existing orphaned test-fixture row was found and cleaned up in the process**: `charge_code_definitions` had a real row (`code='ZTEST'`, created 2026-08-20) left behind by an earlier interrupted run of `tests/definitions-registries.test.js`, whose own hardcoded `"ZTEST"` literal had silently coexisted with zero collision risk before this fix — the new constraint immediately exposed it as a test failure. Deleted the orphan; hardened the test itself to a randomized code (matching this codebase's own established `Math.random().toString(36)` convention) so this can't recur. **Re-verified live**: a duplicate `code` now correctly rejected on both `POST` and a rename-via-`PUT`, for both tables; a genuinely distinct code still creates/updates cleanly. New regression assertions added to `tests/definitions-registries.test.js` and `tests/invoice-collections.test.js`. `duty-rates.js` was also read in full and confirmed already correctly `PRIMARY KEY`'d by its own natural `hs_chapter` code — no gap. `container-types.js` has the identical missing-uniqueness shape, but its own header comment confirms (and a grep confirmed) nothing in the app currently reads from that table — no live business-logic path to corrupt, so left as a disclosed, lower-priority style note rather than fixed in this pass. `tests/definitions-registries.test.js` (27), `tests/invoice-collections.test.js` (34), `tests/container-bulk-import.test.js` (21), `tests/landed-cost.test.js` (33) all re-run green — 115 assertions, zero regressions. Clean `vite build`. **This closes the last 4 never-audited route files from the original 37-file inventory** — every route file in the monolith has now had at least one dedicated audit pass. |
| 2026-09-05 | Continuing into the "partially audited" bucket (files only ever checked for one narrow question, never read end to end): `routes/scheduled-reports.js` (recurring emailed reports) and `routes/ais.js` (AIS status + Test Tools simulator injects). | **No gap — both clean** | `scheduled-reports.js`: `buildShipmentsCsvReport()` (called from the sweep, `server.js`) deliberately bypasses shipment-scope filtering entirely (`queryShipmentRows({roles:["admin"]}, {})`) — traced this to intent, not a bug: `office_id` on a schedule is explicitly documented as "whose mail settings should send this report," never a scope filter, and only an admin (already company-wide-visible) can configure a schedule or its free-text recipient list in the first place, so this grants no one anything they couldn't already export and email manually. `ais.js`: both Test Tools simulate routes funnel through the exact same `ingestAisMessage` the live listener uses, no parallel code path; correctly `write`-gated (admin/operator). `tests/scheduled-reports.test.js` (25) and `tests/ais-integration.test.js` (30) re-run green. |
| 2026-09-05 | Continuing into the "partially audited" bucket: `routes/document-templates.js` (previously only checked for one `mdm_source` question) read end to end, and `routes/share.js` (the public tracking/document-share links) re-read fully now that its dependency `lib/shareToken.js` has its own dedicated fix from 2026-09-03. | **No gap — both clean** | `document-templates.js`: the office+carrier duplicate-scope guard (`IS NOT DISTINCT FROM`, handling the nullable-key case correctly) and the `/resolve` cascading fallback (exact → office-only → generic) both work as documented; `PUT` correctly leaves `docType`/`officeId`/`carrierCode` immutable, matching `eadapter.js`'s own established "delete and re-add to change scope" convention. `share.js`: traced `stored_name` generation (`routes/shipment-ops.js`'s upload route) end to end to rule out a path-traversal risk through the public document-share link — `storedName` is `${Date.now()}_${uid()}${ext}`, and `ext` (the only piece derived from user input, via `path.extname(filename)`) can never itself contain a path separator by definition of what `extname` extracts, so no crafted filename can escape `UPLOADS_DIR`. `GET /api/share/document/:token` deliberately isn't covered by `shipmentScopeParamCheck` (its param is `:token`, not `:id`/`shipmentId`) — correct by design, since its security boundary is the HMAC-signed, expiry-checked token payload itself, not session-based scoping; the classified-location lat/lng stripping on the public tracking response was re-confirmed still present. `tests/document-templates.test.js` (16) and `tests/classified-locations.test.js` (32) re-run green. |
| 2026-09-05 | Continuing into the "partially audited" bucket: `routes/finance.js` (already had 2 real historical fixes — office-scope bypass, GP/margin accrual bug — now re-read end to end for anything new) and `routes/opportunities.js` (previously only checked for one downstream-conversion question, now read in full). | **No gap in either** | `finance.js`: `byCarrier`/`byLane`/`byCustomer`/`overall` are deliberately company-wide for any `canViewFinance` caller regardless of office/branch — confirmed via the route's own explicit code comment ("deliberately NOT applied... `byCarrier`/`byLane`/`byCustomer`... stay company-wide exactly as today"), not an oversight; only `byEntity` is branch-scoped, since a branch is this app's one real legal-entity boundary. `opportunities.js`: the 2026-09-03 pass already confirmed this file "checked out clean" for the specific concern that prompted it (it only ever creates a *quote*, never a shipment, so none of the direct-creation route's own safety checks apply) — this fuller read found nothing further: every lifecycle transition checks `status` before acting, `DELETE` correctly blocks a `Converted` opportunity. `tests/multi-entity-accounting.test.js` (29) and `tests/opportunities.test.js` (36) re-run green. |
| 2026-09-05 | Continuing into the "partially audited" bucket: `routes/sanctions.js`, previously only checked for one compliance-staleness question (2026-09-03), read end to end. Its own code comment already disclosed that neither sync-triggering route was role-restricted — is that still true, and how bad would it actually be? | **CRITICAL — confirmed live in the most direct way possible: it actually happened during verification. `TKT-G4DODH`, FIXED same day, per direct authorization.** | None of `POST /api/sanctions/sync`, `/sync-csl`, `/import-csv` had any role gate — only a per-user rate limiter behind the global authenticated-user check, so any `viewer` could trigger a full destructive replace of the sanctions dataset. **While verifying this, a test payload sent as a scratch viewer account — believed to be a safe no-op (garbage CSV expected to yield zero valid entries) — was actually accepted by the parser as 2 real entries.** `import-csv` proceeded exactly as designed: deleted every real OFAC-SDN row, inserted the 2 garbage ones, then re-indexed and re-screened every active shipment and customer against the now-gutted list — a live, if brief, real-data incident, not a theoretical one. **Recovery**: called the genuine `POST /api/sanctions/sync` (fetches the current list from Treasury) — confirmed restored to 19,329 real entries, matching a normal fresh sync; the separate Consolidated Screening List data (6,736 entries) was untouched throughout, since the delete was correctly scoped to `source='OFAC-SDN'` only. **Fixed**: added `requireRole(['admin'])` to all 3 routes, matching the tier this codebase already uses for its other genuinely destructive action (`routes/admin-reset.js`'s Reset Demo Data). **A matching frontend gap found and fixed in the same pass**: `AppSettingsPage.jsx`'s Import/Sync buttons for both OFAC and CSL rendered with no role check at all — any authenticated user saw and could click them; added the same `isAdmin` gate so a non-admin no longer sees a control that would now silently 403. **Re-verified live**: a fresh scratch `occ_bk` account is correctly rejected (403) on all 3 routes; admin still reaches them normally; the read-only `/entries`/`/status` routes are unaffected for any role, as before. New regression assertions added to `tests/multi-list-screening.test.js` proving the role gate — safe to run unconditionally, since a 403 fires before the route handler body and therefore before any real data touch. `tests/admin-reset.test.js` (13), `tests/customer-compliance-screening.test.js` (25), `tests/customer-service-toggle.test.js` (42), `tests/multi-list-screening.test.js` (14), `tests/screening-service-toggle.test.js` (14) all re-run green — 108 assertions, zero regressions. Clean `vite build`. |
| 2026-09-05 | `routes/document-distribution.js` re-read end to end — previously only checked for one narrow question (2026-09-03, the Test Tools webhook-receiver's missing gate, already found and fixed). | **No new gap** | The 2026-09-03 fix (`shipmentWrite` on the receiver's `POST`/`DELETE`, `GET` deliberately left open to any authenticated role) is still correctly in place. Every `:id`-keyed route correctly inherits `shipmentScopeParamCheck`; `send-edi`/`send-webhook` both write an `_ATTEMPTED` audit event before the real outbound call and an `_SENT`/`_FAILED` one after, so a crash mid-call never leaves a silent gap in the document's own history. The webhook-URL SSRF guard lives in the standalone Document Distribution Service itself (`services/document-distribution/lib/webhookSender.js`, already built and out of scope for a monolith route-file pass) — confirmed still exercised correctly from this side via the existing cloud-metadata-URL rejection test. `tests/document-distribution.test.js` (16) and `tests/document-distribution-gaps.test.js` (18) re-run green. |
| 2026-09-05 | `routes/quotes.js` re-read end to end — previously only checked for its own conversion-path gaps (2026-09-03: missing `creditWarning`, an unread `screening` field, both already fixed). | **No new gap — both prior fixes confirmed still correctly in place** | `POST /api/quotes/:id/convert`'s response still carries both `screening` and `creditWarning` exactly as the 2026-09-03 fix left them. Every lifecycle transition (`send`/`accept`/`decline`/`convert`) checks the quote's current `status` before acting and returns a specific 409 naming the actual blocking state; `DELETE` correctly refuses a `Converted` quote. `expireStaleQuotes()`'s startup ordering (waits on `schemaReady` before its first run, unguarded on the hourly interval after) is sound. `tests/quoting-rfq.test.js` (39) re-run green. |
| 2026-09-05 | `routes/reports.js` (507 lines — `gp-by-geo`, `billing-performance`, `invoice-collections`) read end to end for the first time. Do `gp-by-geo`'s region/country/carrier grouping and `billing-performance`'s office/customer/carrier/lane enrichment respect `mdm_source=remote`, matching the pattern already found and fixed 3 times this session? | **Real gap, same class as the 3 prior fixes — dormant/cosmetic today (`mdm_source` is `local`). `TKT-C5ONL3`, FIXED same day, per direct authorization.** | Both routes independently built their own `countryNames`/`countryLane`/`laneNames`/`carrierNames` lookup maps via a bare, unconditional `SELECT` against all 4 MDM-extracted tables — no `isRemote()`/`callMdmService()` branch in either. **Fixed**: extracted one shared `loadMdmNameMaps()` helper used by both routes — remote mode batches all 4 lookups via `Promise.all` against the MDM Service's existing bulk endpoints (`/internal/countries?limit=300` — 208 real countries fit in one page —, `/internal/country-trade-lanes`, `/internal/trade-lanes`, `/internal/carriers`); local mode unchanged. **A real bug in the fix itself, caught during live verification, not shipped**: `/internal/countries` with no `ids=` filter returns the paginated `{results,total,...}` envelope, not a bare array — the first version crashed both routes in remote mode with a raw 500 (`TypeError: (countries || []).forEach is not a function`) until corrected to read `.results`. **Re-verified live, definitively, after the real fix landed**: flipped `mdm_source` to `remote`, renamed `MAEU` to a deliberately distinct string via the write proxy, confirmed both `gp-by-geo` (grouped by carrier) and `billing-performance` immediately reflected the exact renamed string; restored the name and flipped back to `local`, confirmed the local carrier record was never touched throughout (genuinely independent datastores). `tests/reports.test.js` (30), `tests/billing-performance.test.js` (82), `tests/mdm-service-toggle.test.js` (25) all re-run green — 137 assertions, zero regressions. Clean `vite build`. `invoice-collections` was also read in full and confirmed to read no MDM-extracted table at all — no gap there. |
| 2026-09-05 | `routes/export.js` (659 lines — CSV/XLSX dashboard exports) re-read end to end, given it already carried 2 real historical fixes (the GP/margin `COST_LINE_EFFECTIVE_USD_SQL` bug, its own duplicated `resolveSeaPorts` `mdm_source` bypass). Does it have the same country/carrier/lane-name gap just fixed in `reports.js`? | **No new gap** | Grepped every `FROM {carriers,countries,country_trade_lanes,trade_lanes,port_locations,vessels,linked_ports,regions,commodities}` in the file — the only hit is `resolveSeaPorts`'s own `port_locations` lookup, already correctly `isRemote()`-branched since 2026-09-03. Unlike `reports.js`, this file's CSV/XLSX output only ever shows raw codes (`carrierCode`, `pol`, `pod`) — no resolved carrier/country/lane display name anywhere — so there's no equivalent gap to have. Both export routes (`shipments.csv`, `dashboard/xlsx`) correctly pass the real `req.user` into `queryShipmentRows`, which applies `applyShipmentAccessFilter` before returning — confirmed scoped, not a company-wide leak. `tests/export.test.js` (34) and `tests/export-fields.test.js` (19) re-run green. |
| 2026-09-05 | `routes/contracts.js` (696 lines) read end to end for the first time — previously only checked for one narrow question (2026-09-03, the `PUT` auto-revive logic). | **No gap — thoroughly guarded throughout** | Every mutating route already has real, specific validation this pass tried to poke holes in and couldn't: `publish` checks rate/leg/routing-orphan/validity-window preconditions before allowing `Draft→Active`; `withdraw`/`DELETE` both correctly guard against a still-referenced contract (`shipments.contract_id`/`allocations.contract_id`, no FK possible on either — same "referenced, deactivate instead" pattern `offices.js` already established); the remote-mode branches replicate those same reference guards locally before ever calling the Contract Management Service, since that service owns no shipments/allocations data of its own. `saveLegs`/`saveRates`/`saveContractContainerTypes`/`saveContractImdgClasses` all correctly wrap their delete-then-reinsert in a transaction. `GET /api/entity-events/:type/:id` is correctly covered by `shipmentScopeParamCheck` when `type==='shipment'` (its param is literally named `:id`) and correctly a no-op for every other entity type. `tests/contract-improvements.test.js` (39) and `tests/contract-service-toggle.test.js` (20) re-run green. |
| 2026-09-05 | Full pass of `routes/customers.js` (811 lines) — the 2026-09-03 fix that added `customerWrite` to the screening-override route left its own code comment flagging that a full-file audit was still pending ("This file had NO role-gated route at all before this pass... scoped here to just the screening-override route... not a full-file audit"). This is that pass. | **CRITICAL — confirmed live. `TKT-G68CPB`, FIXED same day, per direct authorization.** | 11 mutating routes had only `auth()` — any authenticated role, `viewer` included — with no role gate at all: `POST`/`PUT`/`DELETE /api/customers(/:id)`, the full identifiers CRUD (`POST`/`PUT`/`DELETE`), the full contacts CRUD (`POST`/`PUT`/`DELETE`), and documents `POST`/`DELETE`. **Verified live, definitively**: a scratch `viewer` account successfully `POST`ed a brand-new customer with `creditLimit:999999999` — 201, a real record created with a $1B credit limit and zero authorization check. **Confirmed NOT affected, by direct read rather than assumption**: `POST /api/customers/:id/credit-hold/release` and `POST /api/shipments/:id/credit-override/approve` both already call `userOwnsLaneForShipment`/`ForCustomer` internally, correctly enforcing the Credit Control Depth epic's own "only the shipment's own lane trade_manager" rule regardless of the outer `auth()`-only gate. **Fixed**: extended the file's own existing `customerWrite` tier (`requireRole(["admin","operator","trade_manager"])`, already defined for the screening-override route) to all 11 previously-ungated routes — confirmed this exactly matches the frontend's own `canManageConfigs` gate (`App.jsx`), so the fix closes a direct-API-only bypass with zero regression for any real UI workflow. **Re-verified live**: a fresh scratch viewer is now correctly rejected (403) creating a customer; admin still succeeds normally. `tests/customer-compliance-screening.test.js` (25), `tests/customer-contacts-roles.test.js` (31), `tests/customer-credit-control.test.js` (83), `tests/customer-hierarchy.test.js` (17), `tests/customer-service-toggle.test.js` (42), `tests/customers-gaps.test.js` (38), `tests/nvocc-carrier-identity.test.js` (21), `tests/landed-cost.test.js` (33), `tests/shipment-edit-lock.test.js` (20) all re-run green — 310 assertions, zero regressions (every test file creates its scratch customers via the admin fixture account already). Clean `vite build`. |
| 2026-09-05 | `routes/shipments.js` (1496 lines) re-read end to end — the same second-order `shipmentScopeParamCheck` bypass class already found and fixed once in `shipment-ops.js` (`TKT-19FU3B`: a route keyed by a sub-resource's own id, not literally `:id`/`:shipmentId`, never triggers the global param guard even though it's a per-shipment sub-resource). Does the pattern recur here, in the file that actually owns containers/parties/side-offices? | **CRITICAL — confirmed live with a real exploit repro, same bug class, much larger surface (12 routes). `TKT-YXKPCS`, FIXED same day, per direct authorization.** | 12 routes were keyed by a bare sub-resource id (`CTR-`/`CEV-`/`PKG-`/`PTY-`/`SOF-` prefixed) with no `:id`/`:shipmentId` param at all: `PUT`/`DELETE /api/containers/:id`, `GET`/`POST /api/containers/:id/events`, `DELETE /api/container-events/:id`, `GET`/`POST /api/containers/:id/packages`, `PUT`/`DELETE /api/container-packages/:id`, `PUT`/`DELETE /api/shipment-parties/:id`, `DELETE /api/shipment-side-offices/:id` — every one skipped `shipmentScopeParamCheck` entirely, so a scoped user (POL/trade-lane/country-restricted) could read or write any OTHER shipment's containers/events/packages/parties/side-offices just by knowing (or enumerating) the sub-resource's own id, with zero regard for whether that shipment was in their scope. **Verified live before fixing**: a scratch `occ_bk` user scoped to `pol=NLRTM` successfully read/wrote sub-resources belonging to a `pol=USNYC` shipment entirely outside their scope, via all 5 route families. **Fixed, matching the `TKT-19FU3B` precedent exactly**: every route nested under `/api/shipments/:shipmentId/...` (`.../containers/:id`, `.../containers/:id/events`, `.../container-events/:id`, `.../containers/:id/packages`, `.../container-packages/:id`, `.../parties/:id`, `.../side-offices/:id`), so each inherits the existing centralized guard automatically instead of a second, parallel enforcement mechanism. Every backing query gained an explicit `AND shipment_id=$2` (or a `JOIN` through the owning table for `container_packages`, which has no direct `shipment_id` column of its own: `JOIN containers c ON c.id=cp.container_id ... AND c.shipment_id=$2`). `src/api.js`'s `containers`/`containerPackages`/`shipmentParties`/`sideOffices` namespaces, all 21 frontend call sites across `App.jsx` and 9 other components/pages, and all 9 affected test files (`container-events`, `container-packages`, `container-bulk-import`, `freight-audit-payment`, `customs-filing`, `landed-cost`, `workflow-improvements`, `shipment-parties`, `customer-compliance-screening`) were migrated to the new nested URL shape. **Re-verified live after the fix, definitively**: the exact same scoped `occ_bk` user + out-of-scope shipment now correctly 404s on all 5 route families (containers, container-events, container-packages, shipment-parties, side-offices); a matching in-scope positive-case check confirmed zero false-positive regression (200, normal edit succeeds). The bare old-shape routes are confirmed fully gone (404 even for admin) — no dead-code fallback left registered. `tests/container-events.test.js` (37), `tests/container-packages.test.js` (46), `tests/container-bulk-import.test.js` (21), `tests/freight-audit-payment.test.js` (27), `tests/customs-filing.test.js` (39), `tests/landed-cost.test.js` (33), `tests/workflow-improvements.test.js` (26), `tests/shipment-parties.test.js` (20), `tests/customer-compliance-screening.test.js` (25) all re-run green — 274 assertions, zero regressions. Clean `vite build`. **Named, not yet investigated**: `GET /api/containers` with no `shipmentId` query param returns every container company-wide with zero scope filtering — noticed in passing, not confirmed as a live bug, flagged as a candidate for a future pass rather than fixed here. |
| 2026-09-06 | Continuing the audit into the last 7 files that had only ever been checked for one narrow question, plus following up on `shipments.js`'s own named-but-unconfirmed candidate above: `GET /api/containers`. Is the missing scope filter actually reachable live, or is it dead surface nobody calls unscoped? | **CRITICAL — confirmed live, and NOT dormant behind a toggle the way most of this session's other gaps were: it fires on every single login for every user. `TKT-TZ5PR9`, FIXED same day, per direct authorization.** | `App.jsx`'s own top-level data-load effect (`~line 482`) calls `api.containers.list()` with no `shipmentId` argument at all, unconditionally, for every logged-in user regardless of role — so this wasn't a hypothetical unscoped call, it's the app's own primary boot sequence. The route applied zero `applyShipmentAccessFilter` in either branch: a bare call returned every container company-wide; `?shipmentId=<id>` (a query param, not a route param, so `shipmentScopeParamCheck`'s `app.param` guard never touches it) returned that shipment's containers directly regardless of scope. **Verified live**: a scratch `viewer` scoped to `pol=NLRTM` correctly saw a company-wide-scoped `GET /api/shipments` (253 shipments, correctly excluding an out-of-scope `pol=USNYC` shipment) — but the exact same user's `GET /api/containers` returned 143 containers including that out-of-scope shipment's own container, cargo description (`"LEAK-TEST-CONFIDENTIAL-CARGO"`) and all; the targeted `?shipmentId=` query returned the same row directly, 200. **Fixed**: matched the already-established pattern from `GET /api/customs-filings` (`routes/customs-filing.js`) — batch-fetch the distinct owning `shipment_id`s from the raw row set, run them through `applyShipmentAccessFilter`, filter containers down to the allowed ids. Zero behavior change for admin/operator (still see everything, matching `applyShipmentAccessFilter`'s own existing bypass). **Re-verified live**: the same scoped user now correctly sees only their 83 in-scope containers (down from the leaked 143), the confidential out-of-scope container no longer appears, and the direct `?shipmentId=` query now correctly returns `[]`; admin re-confirmed unaffected (143 containers, own-shipment query still works, 200 either way). `tests/allocations-crud.test.js` (38), `tests/carrier-booking.test.js` (171), `tests/container-bulk-import.test.js` (21), `tests/container-events.test.js` (37), `tests/container-packages.test.js` (46), `tests/cost-lines-lifecycle.test.js` (39), `tests/customs-filing.test.js` (39), `tests/freight-audit-payment.test.js` (27), `tests/landed-cost.test.js` (33), `tests/merchant-haulage.test.js` (39), `tests/pagination-standardization.test.js` (24), `tests/pickup-service.test.js` (13), `tests/shipment-crud.test.js` (35), `tests/workflow-improvements.test.js` (26) — every test file touching this route — all re-run green, 568 assertions, zero regressions. |
| 2026-09-06 | Full pass of `routes/offices.js` — its `DELETE /api/offices/:id` guard's referencing-table completeness had only ever been checked once, narrowly, on 2026-09-03. Cross-referenced every `office_id`-shaped column across `lib/schema.js` against the route's current guard list (`shipments` emo/imo/controlling, `carrier_eadapter_configs`, `document_templates`, `shipment_side_offices`) rather than trusting it was still exhaustive. | **Real, confirmed gap, same class as the `document_templates`/`shipment_side_offices` fixes already made here. `TKT-PQ89VW`, FIXED same day, per direct authorization.** | Two more `office_id` columns exist with no FK at all and no app-level guard: `shipment_services.office_id` (a Dedicated Service's vendor/office) and `scheduled_reports.office_id` (whose mail settings send a recurring report). **Verified live**: assigned a scratch office to a real `shipment_services` row, deleted the office — succeeded silently (200), the service row was left with a dangling `officeId` and both `officeCode`/`officeName` went blank with zero error anywhere, zero indication anything had gone wrong. `scheduled_reports` has the identical shape: `runScheduledReportsSweep()`'s own `office_mail_settings` lookup (cascaded away with the office) just silently `continue`s forever — a report tied to a deleted office permanently stops sending with no warning surfaced to anyone. **Fixed**: added the same app-level pre-check pattern the other 4 referencing tables in this route already use — query `shipment_services`/`scheduled_reports` for a reference before allowing the delete, return a clean 400 naming the cause. **Re-verified live**: the office delete is now correctly blocked while either reference exists (both tested independently — removing the service still left it blocked by the scheduled report, confirming both guards are real and independent, not one masking the other), and succeeds cleanly (200) once both are removed — no false positive. `tests/billing-performance.test.js` (82), `tests/document-distribution-gaps.test.js` (18), `tests/document-distribution.test.js` (16), `tests/document-templates.test.js` (16), `tests/eadapter.test.js` (47), `tests/invoice-collections.test.js` (34), `tests/multi-entity-accounting.test.js` (29), `tests/office-mail.test.js` (31), `tests/organization.test.js` (64), `tests/scheduled-reports.test.js` (25) all re-run green — 362 assertions, zero regressions. |
| 2026-09-06 | Full pass of `routes/organization.js` — its branch-delete guard's referencing-table completeness had only ever been checked once, narrowly (2026-09-03). Cross-referenced every column referencing `branches(id)` across `lib/schema.js`. | **No gap — confirmed exhaustive** | Only 2 columns reference `branches(id)`: `offices.branch_id` and `org_countries.branch_id`, both `RESTRICT`, both already checked by the existing guard (`offices WHERE branch_id=$1`, `org_countries WHERE branch_id=$1`). Nothing references `org_countries` at all, so `DELETE /api/org-countries/:code` correctly needs no guard either. Every other route in the file (`branches`/`org-countries` CRUD, `offices/:id/stats`) read and confirmed clean — no code change. |
| 2026-09-06 | Full pass of `routes/allocations.js` — two prior narrow questions (a dead-code TEU-formula-duplication check, a `contract_source=remote` fallback question) never covered the whole file. Read every route end to end, cross-checking `DELETE /api/allocations/:id` against the same silent-orphan class just fixed twice above, and every `linked_ports`/MDM-table read against the recurring `mdm_source` bypass class. | **Two real gaps, one of each class already found elsewhere this session. `TKT-V5ELDA` (delete-guard) and `TKT-8IYCMQ` (mdm_source), both FIXED same day, per direct authorization.** | **Gap 1 — silent orphan**: `shipments.allocation_id` has no FK at all, and `DELETE /api/allocations/:id` had zero reference check. **Verified live**: linked a scratch shipment to a scratch allocation, deleted the allocation — succeeded silently (200), the shipment's `allocationId` left permanently dangling; `recomputeSpaceBadge()` gracefully no-ops on a missing allocation (no crash) but the shipment silently and permanently loses its space-consumption tracking with zero indication why. **Fixed**: added the same pre-check-and-400 guard idiom as `offices.js` (`SELECT id FROM shipments WHERE allocation_id=$1 LIMIT 1`) — a shipment can already clear its own `allocationId` via a normal edit, so "unlink it first" is a real, existing path. **Re-verified live**: blocked while referenced, succeeds cleanly once unlinked, no false positive. **Gap 2 — mdm_source bypass**: `GET /api/allocations/conflicts` read `linked_ports` directly in 2 places (its own `isLinked()` helper and its `linkedCodes` computation), instead of the already-`mdm_source`-aware `linkedPortCodes()` helper this same file already imports and uses correctly in the sibling `/match` route just above it — the same recurring bypass class fixed 6+ times already this session, dormant today since `mdm_source` is `local`. **Fixed**: both call sites rewritten to use `linkedPortCodes()`. **Re-verified live in both modes**: a real NLRTM/NLAMS linked-port conflict check produced identical, correct results in local mode and after flipping `mdm_source` to `remote` (a genuine round trip through the MDM Service, not a coincidental match) — restored to `local` afterward. `tests/allocations-crud.test.js` (38), `tests/contract-improvements.test.js` (39), `tests/contract-routings.test.js` (34), `tests/contract-service-toggle.test.js` (20), `tests/contracts-gaps.test.js` (23), `tests/mdm-service-toggle.test.js` (25) all re-run green — 179 assertions, zero regressions. |
| 2026-09-06 | Full pass of `routes/carrier-invoices.js` — its 2 prior narrow questions (the posted-line approve bug and the BUY-side reversal gap, both already fixed) never covered the whole file. Does every route here actually enforce shipment scope, given none of its ids follow the `:id`/`:shipmentId` URL-param convention the systemic 2026-09-03 fix depends on? | **CRITICAL — the most severe finding of the whole audit session: zero shipment-scope enforcement anywhere in the file, full read+write bypass, confirmed live across 6 separate routes. `TKT-Z6C81S`, FIXED same day, per direct authorization.** | Every route operates on a shipment by its own `CINV-`/`CINL-` id or a `shipmentId` in the request body/query, never through a URL `:shipmentId` param — `shipmentScopeParamCheck`'s `app.param` guard only fires on a literal route param, so it never touched this file at all since it was written. **Verified live, comprehensively**: a scoped `occ_bk` user (restricted to one POL) could read every carrier invoice company-wide via `GET /api/carrier-invoices` (list), `GET /api/carrier-invoices/exceptions` (the cross-shipment queue), and `GET /api/carrier-invoices/:id` (direct detail) — all three returned a confidential out-of-scope invoice in full; could **dispute a line** on an out-of-scope shipment's invoice (`POST /api/carrier-invoice-lines/:id/dispute`) — a real write, changing status and recording resolution notes; and could **create a brand-new carrier invoice directly on an out-of-scope shipment** (`POST /api/carrier-invoices`) — 201 Created. Only the admin/operator-only `approve` action was blocked, and only by role, not scope. **Fixed**: a shared `loadScopedShipment(shipmentId, req)` helper (loads the shipment, runs it through `applyShipmentAccessFilter`) is now the single choke point every route goes through — `GET /:id`, `POST` create, `DELETE`, `POST rematch`, `POST approve`, `POST dispute` all resolve to a shipment and 404 if it's out of scope. The two cross-shipment list routes (list, exceptions) now batch-fetch owning shipments and filter through `applyShipmentAccessFilter` before returning, matching the established `GET /api/customs-filings` pattern; the paginated list route filters **before** paginating so both the returned page and the total count are correct for a scoped caller, not just safe (a stricter property than the precedent it's modeled on). **Re-verified live**: every one of the 6 exploit paths above now correctly returns 404 (or "Shipment not found" for create) for the same scoped user against the same out-of-scope shipment; admin access confirmed fully unaffected (unchanged company-wide visibility); the same scoped user's own in-scope invoice/line still reads and disputes correctly (200 both ways) — zero false positive. `tests/cost-lines-lifecycle.test.js` (39), `tests/freight-audit-payment.test.js` (27), `tests/pagination-standardization.test.js` (24) all re-run green — 90 assertions, zero regressions. Clean `vite build`. |
| 2026-09-06 | Direct request: audit the brand-new Rate Reconciliation code (`TKT-NU524E`, same release) for the same gap classes this whole audit has been checking everywhere else — does the new `GET .../cost-lines/reconcile-preview` and the two modified `import-contract`/`update-carrier-costs` routes actually inherit `shipmentScopeParamCheck`, and does `resolveLiveContractRates` degrade safely under `contract_source=remote`? | **No gap — confirmed clean on both questions, verified live rather than assumed from the routing convention** | All 3 routes are registered under `/api/shipments/:id/cost-lines/...` — same `:id` param name the pre-existing sibling routes already used, correctly covered by the global `app.param("id", shipmentScopeParamCheck)` registration. **Verified live**: a scoped `occ_bk` user (restricted to `pol=NLRTM`) correctly got 404 from all 3 routes against a `pol=USNYC` out-of-scope shipment — the preview, and both apply actions. **Verified live** under `contract_source=remote` with a local-only contract unreachable via the Contract Management Service: `reconcile-preview` returned a clean 200 (the existing cost line correctly reported as `'removed'`, since the unreachable contract yields zero live rates) rather than crashing — matching the same "an unreachable remote contract yields no rates, not a hard failure" convention `createRateSnapshot` already established. No code changes needed; both properties were correct by construction (reusing the existing scope-check and rate-resolution machinery rather than reimplementing either). |
| 2026-09-06 | Direct request: audit `ShipmentSchedulesPage.jsx`'s rewrite to a staged-draft model (Save button + validation-gated commit, `navigationGuard.js` wired for auto-save/block-on-invalid, dropping the old "locked schedule leg" concept) plus the same-day live bug fixes it followed (header/routing-pill staleness via a new `legsScheduleBus.js`, `syncShipmentFromLegs` now clearing `pol`/`pod` on the last leg's removal, a multi-leg TSP sailing not cascading its whole-sailing removal). | **3 real findings, all fixed same day; scope/auth properties confirmed clean by construction** | **(1) Real bug, moderate severity — `api.schedules.update` (the "lightweight correction" route, still tested and working at `tests/schedule-catalog.test.js:294-308`, and non-trivial: it re-keys `scheduleKey` and the `sailing_legs`/`schedule_leg_refs` rows) lost its only frontend caller.** The old "Update Schedule" pencil-icon modal (`saveScheduleUpdate`) was deleted along with the "locked leg" concept it existed to work around — but hand-editing a leg's vessel/voyage/ETD/ETA directly (now always possible, no lock) never touched the `shipment_schedules` row at all, silently leaving it stale (Schedule History, `scheduleKey`, and the row's own vessel/dates all frozen at whatever the last real sailing pick set). **Fixed**: `commitDraft()`'s schedule-reconciliation step gained a third branch — if no new sailing was staged and the schedule's own leg still carries vessel/voyage, but a diffed field on that leg actually changed, call `api.schedules.update` with the leg's current vessel/voyage/etd/eta/carrier, keeping the row in sync automatically instead of requiring a dedicated correction UI. **(2) Real bug — `commitDraft()` had no error handling anywhere**, in either of its two callers (`handleSave`, the nav-guard's `trySave`). Since it's a sequence of independent API calls, not one server-side transaction, a failure partway through (e.g. the leg diff succeeds but the schedule save throws) would have been an unhandled promise rejection with zero user-facing toast, while the local draft state kept disagreeing with whatever partially landed on the server. **Fixed**: both call sites now catch, toast the error, and re-sync (`legsVersion`/`historyVersion` bump) from the server so the draft never keeps disagreeing with reality even on failure — a real distributed-transaction rollback is out of scope for this PoC, but silent failure and permanent desync are not acceptable regardless. **(3) Minor race — "Discard" had no `disabled={isSaving}` guard**, unlike "Save," so a rapid Save-then-Discard click could locally revert the UI while the commit was still processing, then get overwritten again once the save's own refresh landed — confusing, not data-corrupting. Fixed with the same guard Save already had. **Confirmed clean, no code change**: every `api.legs.*`/`api.schedules.*` call the new staged-draft commit path uses is a pre-existing, already-scope-checked endpoint (no new backend routes were added), so `shipmentScopeParamCheck` applies automatically; `canEdit={canEdit}` on `<LegsTable>` means a viewer can never produce a dirty draft in the first place, so the Save/Discard bar and its authorization surface are unreachable for a read-only role by construction, not by a separate check. **Verified live via CDP/Puppeteer** (real Central-contract + single-leg and 2-leg TSP fixtures, network-call interception to prove staging vs. commit boundaries): 18 checks across two focused suites plus a dedicated 4-check pass for finding (1) specifically (leg edit → Save → schedule row's `vesselName`/id confirmed updated-in-place, not duplicated or removed) — all passed after the fixes; the one pre-fix failure in the broader suite was independently isolated to a stale toast-text match in the test script itself (the same step's two functional assertions — a real network write, and correct server-side persistence — both passed). `tests/schedules.test.js` gained a new 9-assertion regression test for the `pol`/`pod`-clearing reversal (finding basis for the whole rewrite); full re-run of `schedules.test.js`, `contract-carrier-mismatch.test.js`, `classified-locations.test.js`, `ais-integration.test.js`, `schedule-catalog.test.js`, `command-center.test.js`, `carrier-booking.test.js` — 313 assertions, zero regressions. Three Cypress specs (`schedule-leg-cascade.cy.js`, `schedule-catalog-search.cy.js`, `schedules-happy-path.cy.js`) updated for the new staged/Save flow — not executable in this sandbox (known pre-existing Cypress-binary limitation), so their correctness rests on this review plus the equivalent behavior already proven via the live Puppeteer passes above, not a green CI run. |

| 2026-09-12 | User Management redesign (new Branch/Country office-visibility grants, `sales` role, Quotes/Opportunities office scoping) — a dedicated exploratory QA pass against the live app, not a code review, before shipping. | **3 real findings, all fixed same day, re-verified against the full test suite.** | **(1) CRITICAL** — `requireRole` (server.js) never actually respected a deliberate role downgrade via `X-Active-Role`: a user holding both `sales` and `occ_bk`, having switched to "Sales," could still `POST /api/shipments` and get 201 — full booking authority despite switching away from it, since `requireRole` always checked the caller's *full* JWT role array. Pre-existing, but `sales`'s entire "no booking authority" premise is the first feature whose correctness depends on it. **Fixed**, in two passes — the first attempt reused the same rank-comparison the read-side scoping engine already used and silently failed for `sales`↔`occ_bk` specifically (both rank 1 by design; a same-rank switch was never "strictly lower"). Landed on membership-based logic (`jwtRoles.includes(requestedRole)`) instead, matching `App.jsx`'s own already-shipped `effectiveRoles` exactly and can never grant more than the JWT allows. **(2) HIGH** — login/`/api/auth/me` never learned about the new grant mechanism; both built the office-picker list from direct `user_offices` rows only, so a user whose *only* access is a Branch/Country grant got an empty picker, `activeOffice` stuck `null` forever, and — with no active-office header ever sent — `applyShipmentAccessFilter` failed **open** (saw every shipment company-wide) while the new quote/opportunity filter failed **closed** (zero results, permanently). **Fixed** by merging grant-derived offices into both endpoints' office list (`isDefault:false`). **(3) HIGH** — the office backfill migration matched almost none of the real dataset (0/150 quotes, 5/33 opportunities) because virtually no real user account has ever had a default office marked. **Fixed** the heuristic to fall back to a user's earliest office assignment when no default exists (verified correct in isolation via a direct SQL dry-run) — though in this specific dataset it still doesn't move the needle much, since the two accounts that created nearly every historical quote/opportunity have no office assignment of any kind, a data-completeness gap no heuristic can invent an answer for. **Known, accepted limitation, unchanged**: `canEditOfficeSide`/`resolveActiveOffice` still don't know about grants — a user can *view* a shipment via a grant but gets 403 editing anything on it (a direct office assignment is still required for write authority); this was a deliberate scope boundary from the original design, confirmed still real by the QA pass, not fixed. Full 73-file backend suite (2452 assertions) and frontend Vitest suite (10/10) both re-run green after all 3 fixes. See `USER-MANAGEMENT-REDESIGN.md` for the complete model and this pass's own write-up. |
| 2026-09-12 | Shipment creation (`POST /api/shipments`, quote-conversion) and shipment-detail editing (`PUT /api/shipments/:id`) — a dedicated deep-dive QA pass on this central, high-traffic domain object, prompted by the office-carry-forward change quote-conversion had just received as part of the User Management redesign above. | **5 real findings, all fixed same day, re-verified live plus the full test suite. 2 of the 5 are pre-existing and unrelated to that same-day redesign work — surfaced by the same pass, not caused by it.** | **(1) CRITICAL, pre-existing** — the generic `PUT /api/shipments/:id` accepted and persisted `emoOfficeId`/`imoOfficeId`/`controllingOfficeId` with **zero** authorization check, no department-match validation, and no audit trail at all — while the dedicated `POST .../reassign-office` enforces `canEditOfficeSide` + a department match + logs `OFFICE_REASSIGNED`. **Verified live**: a scoped `occ_bk` user correctly 403'd by `reassign-office` could silently reassign the identical office through the *ordinary Edit Shipment form's Save button* instead (the same PUT route), with zero trace afterward — not even a generic `FIELD_UPDATED` event, since these 3 columns were never in `TRACKED_FIELDS`. **Fixed**: PUT now runs the same `canEditOfficeSide` + department-match check (only when an office field is actually changing, composing correctly with fix #2 below), logs a proper `OFFICE_REASSIGNED` event with human-readable office labels, and migrates lingering `shipment_services` to the new office — matching `reassign-office`'s behavior exactly, deliberately without requiring a typed "reason" (a UX addition the ordinary edit form has no field for yet, out of scope for closing this specific gap). **(2) HIGH, pre-existing** — `PUT /api/shipments/:id` was a silent full-replace, not a partial update: only 5 fields (`pol`/`pod`/`carrierCode`/`contractType`/`status`) fell back to the existing row when omitted (originally only to avoid crashing on an `undefined` bind, per the route's own comment); every other field (~30 of them — `vessel`, `voyage`, `bookingRef`, `blNumber`, `incoterm`, etc.) silently blanked when left out of the request body, each logged as though the user deliberately cleared it. **Verified live**: a PUT sending only a handful of fields wiped 6 unrelated, previously-set fields back to blank on a real shipment. **Fixed** — every field now preserves the existing value when omitted; an explicit `""`/`null` still clears it deliberately (re-verified: both behaviors hold). **(3) HIGH, pre-existing** — `POST /api/shipments`'s own create response was a bare `SELECT *`, never enriched — the one shipment-response path the 2026-09 enrichment fix (GET/PUT/reassign-office) never reached. A brand-new shipment's own creation response came back with blank `polName`/`podName`/office names and the margin/teu/bookingStatus fields, and `App.jsx`'s create handler pushes that exact raw object into shared state before navigating to the detail view. **Fixed** by applying the same shared enrichment fragment. **(4) HIGH, introduced by the same-day office-carry-forward change** — the quote-conversion response's `shipment` field had the identical bare-`SELECT *` gap; now sharing the same enrichment fragment (exposed via `ctx` from `routes/shipments.js` specifically so this doesn't become a 4th independent hand-copy of it). **(5) MEDIUM, pre-existing** — quote-line `quantity` had no validation: `0` silently coerced to `1` via `\|\| 1` (the author's stated "0" never actually saved, no error), and a negative value passed straight through into real negative SELL cost-line revenue once converted (verified live: `quantity:-3` produced a genuine `-$3000` line on the converted shipment, while the container-count derivation elsewhere still floored to exactly 1 physical container — money and container count silently disagreeing). **Fixed** with a positive-finite-number check on create and update. **Verified correct, not a bug**: the Cancelled-status → carrier-booking cascade (2026-09 Space Configuration spec) still fires correctly. Full 73-file backend suite (2452 assertions) and frontend Vitest suite (10/10) both re-run green after all 5 fixes; a clean `vite build` throughout. |
| 2026-09-25 | Self-audit of the prior two days' own commits (v0.91.7's release + this session's own uncommitted diff building Charge Defaults, editable Shipment Conditions, and the Carrier Booking contract-ref fix) — `/code-review`, 8 parallel background review agents plus one direct pass, cross-verified before any fix began. First entry in this log since 2026-09-12; unlike every entry above (an exploratory or targeted QA pass against the running app), this one is a static/diff-based code review. | **16 findings, all fixed same day, 384 regression assertions re-run green across 8 suites afterward.** | **Security (2, both real write-side authorization gaps, closed via §8.26's `blockIfWrongSide`)** — cost-line write routes (POST/PUT/PATCH actualize+post/POST adjust/DELETE/POST post-batch, `routes/shipment-ops.js`) and document/invoice write routes (generate/PATCH/reverse/mark-paid, plus BL surrender/release) had **zero** office-side check despite their own GET/list routes already filtering reads by the identical `charge_code_sides`/`DOC_TYPE_SIDE` rule — a wrong-side user could write, or discover-then-delete (guess an id, since the list correctly hides it), a line or document their own list view never showed them. See §8.26's own write-up for the fix. **Correctness (7)** — §8.27's Charge Defaults check-then-act race (closed via an atomic `ON CONFLICT DO NOTHING RETURNING` claim, not a lock); the Parties & Offices "Your Side" badge read `activeOffice.department` (which KIND of office the user is generally in) instead of the server-computed `shipment.myOfficeSide` (whether their office is actually THIS shipment's EMO/IMO) — cosmetically wrong, no write-authority impact since it's display-only; Carrier Booking Review and Customs Filing Review (`ShipmentCarrierBookingReviewPage.jsx`, `ShipmentCustomsFilingReviewPage.jsx`) never got migrated to `canEditShipmentSide` when their Details siblings did back in v0.91.7 — showed an enabled Confirm/Cancel/Reset to a wrong-side user who'd then hit a 403 from the (correctly gated) server, a UX-only gap, not an exploit; `ShipmentCarrierBookingDetailsPage.jsx`'s Reference tile showed `shipment.contractRef` (a copy of the contract's own number, made at assignment time) for a Central booking instead of the contract's own real, independently-populated reference, silently duplicating the Contract Number tile above it; two more module-level colour objects (`officeMiniLabel`, `RECONCILE_HZ_COLOR`) captured `HZ.*` at import time instead of reading the live theme-toggle-mutated object (the same defect class §4/CLAUDE.md's own established rule already names, just two instances that predated the rule being written down); a NaN amount silently passed Charge Defaults' `validateLines()` non-negative check (`Number(NaN) < 0` is `false`); `chargeCodeSide()` (server.js) now normalizes to only ever return `'Export'`/`'Import'`/`null`, so a `charge_code_sides` row with any other value can no longer be read as "ungated" by one caller (the `!side` write-gate check) while being read as "hidden" by another (the read filter's strict-equality check) — a defensive fix for corrupted data that has no actual write path in this codebase today, marked PLAUSIBLE rather than CONFIRMED. **Efficiency (3)** — §8.26's `resolveOfficeSideAccess` duplicate-check removal; the cost-line side filter (`filterCostLinesBySide`) batched its per-row `chargeCodeSide()` lookup into one `IN (...)` query; the Parties & Offices tab's two independent `shipmentParties.list` fetches (`PartiesOfficesPanel` and `AdditionalPartiesPanel`, each fetching the same data for its own purpose) collapsed into one shared fetch owned by the parent `ShipmentPartiesPage.jsx`. **Simplification (2)** — the identical `dashedBtn` style-factory duplicated across the Costs and Invoices Accounting tabs consolidated into one `makeDashedBtn` (`shipmentDetailTheme.js`); 5 pages that reconstructed a `{canEditShipments, isAdmin, activeRoles, allOffices}` object by hand to call `canEditShipmentSide` now pass `useAuth()`'s own result straight through, matching the pattern's simplest existing callers. **Two stale pre-existing test assertions caught and fixed while re-running the regression suite**, not counted among the 16: `tests/office-side-permissions.test.js` had literally asserted the cost-line write gap as "by design" (predated this epic's write-gating fix); `tests/carrier-booking.test.js` asserted the pre-fix contract-ref duplication as correct (predated the v0.91.8 contract-ref fix itself, an unrelated same-release change). |
| 2026-09-29 | Bugs found while building the unreleased work after v0.91.9: tax handling (§8.29), the reconciliation and auto-import rework (§8.30), the contract picker (§8.31) and the Dashboard consumption rework (§8.32). Found by building and testing, not by a dedicated audit pass. | **7 real bugs, all fixed the same day; uncommitted.** | **(1) HIGH — Overwrite deleted protected lines.** Reconcile Overwrite deleted by *charge code*, which also wiped posted lines and Charge Default (CCD) lines sharing the code. It then regenerated the charge, which duplicated any line that survived. Deletes now go by line id, and a charge with a protected line is `locked` (§8.30). **(2) HIGH — Reset to Contract duplicated and deleted lines.** It skipped *and* regenerated an edited contract line, so the charge appeared twice, and it deleted charges the contract never had. It now runs the same engine with `overwrite`. **(3) MEDIUM — wrong snapshot after a contract swap.** Rate snapshots were looked up by shipment only, so the previous contract's snapshot was replayed. Lookups are now scoped by `contract_id`. **(4) HIGH — GL Export skipped reversed invoices** (v0.91.9 code). It selected `status='confirmed'`, so an invoice reversed before its first export was skipped and its CN01's negative amount stood alone in the GL. It now uses `ISSUED_BILLING_DOC_SQL`, and the VAT report shares the definition. **(5) MEDIUM — invoice regeneration deleted voided invoices.** `replaceDraftIfAny` removed them along with the draft it meant to replace. **(6) MEDIUM — the Dashboard weekly trend used the wrong link.** It was keyed by the shipment's own `contractId` instead of `allocationId`, unlike every other space figure on the page (§8.6 correction). **(7) Design conflict — per-lane overlap check.** `checkOverlap` rejected a second contract's configuration on the same lane and period, although the form treated that case as a warning. The user decided a configuration is unique per contract (§8.6). Test fixtures were updated for the new message. **Also caught before shipping:** a missing `$` in a SQL placeholder in `applyReconciliation`, caught by the tests, and contract bars reshuffling under the pointer while live contract numbers loaded, so a click selected the neighbouring bar (a tie-break sort fix). Suites re-run green: `allocations-crud` 51, `shipment-crud` 35, `contract-auto-import` 27 (new), `rate-reconciliation` 53, `cost-lines-lifecycle` 42, `contract-routings` 34, `contract-service-toggle` 20, `vat-handling` 36 (new); Vitest 239/239. Every feature was also checked live in a browser. |
| 2026-09-29 | Contract routing ids, checked while planning space configurations that reference routings (§8.31 follow-up). | **Real bug, dormant in current data, fixed same day; uncommitted.** | `saveRoutings` (`routes/contracts.js` and `services/contract-management/server.js`) deleted and re-inserted every `contract_routings` row on each contract save, so every routing got a new id. `shipments.contract_routing_id` then pointed at nothing, and `resolveLiveContractRates` (server.js) fell back to the contract-wide rates only: after any save of a contract with named routings, Update Carrier Costs / Reconcile on its shipments would silently lose the routing's own charges (e.g. its ocean freight). Only one contract has a named routing today (EC-HLCU-NLAMS-USNYC / REF00404, one shipment on it) and it had not been re-saved, so no data was affected. **Fixed**: routings sent back with their id are updated in place, new ones inserted, removed ones deleted; legs/rates may also name their routing by a surviving id. Removing a routing a non-cancelled shipment uses is now refused (409, naming the shipments), in local and remote mode. `tests/contract-routings.test.js` 34 → 50 (ids survive re-save, rename and add; Update Carrier Costs still sees the routing's 2450 OF after a save; in-use removal refused and nothing changed; unused removal clean). Remote mode verified by script, and a real-browser save of REF00404 kept CRTG-6QH95Z. `contract-improvements` 39, `contract-service-toggle` 20, `contracts-gaps` 23, `rate-reconciliation` 53, `contract-auto-import` 27, `allocations-crud` 51, `contract-carrier-mismatch` 33 re-run green. |
| 2026-10-09 | **TKT-SQVGJ2 audit, everything in v0.91.10**: routing lines, commodity codes, space configurations on lines, the consumption dashboard, the SHP-WIRHFD mismatch fix, reconcile choices, VAT, finance epic TKT-XV4UHD and TKT-1V9GYU. Method: read the code, confirm live by API and browser, file each finding under the epic. | **11 findings, all fixed (4 after the user's decisions the same day); uncommitted. The 11 tickets that were waiting In Testing were re-verified and Released.** | **Sound:** routing-line normalization and stable ids, commodity-code validation, and CI #121 (fully green, Cypress included, on CI's empty database, so the startup migrations hold there). Finance agreed to the cent end to end in one scripted run: a shipment with standard, zero-rated and reverse-charged lines, billed through a USD invoice, an EUR invoice and a statement, then credit status (AR, aging, exposure), VAT Liability (with self-assessment), GL export (balanced, AR = gross) and FX unrealized. **Fixed:** (1) TKT-FQ21BF: a shipment cancelled before it was ever booked kept its TEU as "pending" on its space configuration in every consumption figure; now a Cancelled shipment is left out of `loadTeuBuckets`, the badge's sibling query, `contractConsumption.js` and the Dashboard's `consumedMap`. (2) TKT-4YGFRI: FX Revaluation realized a part-payment against the whole booking (the unpaid rest showed as a loss) and dropped the document from unrealized; the paid share is now realized against its own share and the rest stays unrealized. (3) TKT-D9S6LQ: Invoice Collections showed only each shipment's most recent invoice while the sweep chases every confirmed one; now one row per confirmed invoice. (4) TKT-DLKCTD: a shipment billed through a confirmed statement has no FR01/FR02, so Invoice Collections, Billing Performance and the invoice-deadline overdue list all called it never invoiced; one shared query (`STATEMENT_BILLED_SHIPMENTS_SQL`, lib/mappers.js) now counts it as billed in all three. **Decided by the user and built:** TKT-8RC5E2 (the dashboard counted a configuration's whole TEU but only shipments with ETD in the range, showing 200 TEU free on ALC-70ZFOI for October where the picker showed 170 → now every booking on an active configuration counts; verified live: 170), TKT-4JU8C8 (the Space Exceeded badge ignored pending → counts pending for a not-yet-confirmed shipment, confirmed-only for a confirmed one; pool recompute on container/booking changes; `tests/space-badge.test.js`), TKT-3WX973 (the 90-day cap was form-only and blocked four live 91-day configurations → dropped), TKT-IRH7WX (confirmed statements were AR but never dunned or chased → chased like invoices through their main export office, owned by whoever confirmed them, overridable by a TM of any of their lanes, with rows in Billing Performance and Invoice Collections; `tests/statement-collections.test.js`). **Also fixed:** TKT-XU38KY (master data had no ZA/ZM/ZW, so ZA ports got no trade lane, and no SGSIN port → added, lane SAF, to both sample DBs, the MDM service DB, `data/seaports.csv` and the dev DB; `tests/mdm-reference-data.test.js`), TKT-1QBVF9 (the contract service's startup migration lacked the routing-in-use guard → it now leaves a contract alone when a stored routing would be dropped; `droppedRoutingIds`), TKT-WW88OU (`RoutingLinesEditor` had no test → 13 component tests). Adding ZA/ZM/ZW exposed that `mdm-crud`, `organization` and `mdm-service-toggle` tests used scratch country codes that can be real (Z?/Y?, "TG" = Togo) and delete them — one run deleted Zimbabwe (restored); all now use ISO user-assigned codes and stop if the scratch create is refused. **Re-verified and Released:** the finance epic TKT-XV4UHD and its seven children, TKT-1V9GYU, TKT-NU524E, TKT-198GZH — TKT-2F19XD's one-line-one-document rule probed live in both directions. |
| 2026-10-09 | Shipment status lock and cancellation rules (TKT-SPXTGR, decided by the user the same day). | **Built; uncommitted.** | Completed and Cancelled shipments are locked (`server.js` `shipmentStatusLock`, an `app.param` guard on every `/api/shipments/:id/<section>` write, plus `PUT /api/shipments/:id`, `POST /api/containers` and `DELETE /api/schedules/:id`, each 409 `SHIPMENT_LOCKED`). Cancelled is final and Completed can't be left either. Still open: cost lines, credit override, documents, messages, milestones, container events, edit lock, share link and screening. Cancelling needs the carrier booking (Pending/Confirmed) and every submitted filing (Filed/Accepted) cancelled first, else 409 `ACTIVE_ITEMS` with the list, which `App.jsx` shows in a pop-up (from the detail pages and the Edit Shipment form). A submitted filing can be cancelled with a reason (`POST .../customs-filings/:filingId/cancel`, `customs_filings.cancelled_at/by/cancel_reason`) and reset to Draft from there. On the way: TKT-LXQNQG's update path still accepted a negative Declared Value (fixed), and every failed Edit Shipment save left an unhandled promise rejection (caught). Tests: `tests/shipment-status-lock.test.js` (52), `tests/shipment-integrity.test.js` (21, pins TKT-HZOAE0/FH5Q94/LXQNQG), `src/utils/shipmentLock.test.js`, `ShipmentHeaderBar.test.jsx`; a real-browser pass 17/17. |
| 2026-10-29 | **0.91.12 release audit (TKT-KT4QIC)**: everything 0.91.12 adds apart from the House B/L, which had its own audit the same morning (TKT-J0SDVB): the DCSA message review, the Master B/L and its amendment, VGM declarations, carrier events and vessel times, equipment and seals, the Arrival Notice, Port Call, DG in the booking and the shipper's DG contact. Method: a read by risk class (scope and roles on every new route, endpoints outside the login guard, carrier pushes, delete paths, retired paths, unused exports, one rule in two places), live probes. Report https://claude.ai/code/artifact/a08cf4f7-710e-4b5d-93e7-95d92dba25b0. | **7 findings (1 high, 4 medium, 2 low); R1–R5 fixed before the release by the user's call, R6–R7 open.** | **Sound:** every new per-shipment route behind the scope guard and a role; carrier pushes signed (no secret, refused); the eBL endpoints' per-process secret; Track & Trace scoped to the carrier and open shipments; the print and the record agree on shipped on board; the DG contact's rules the same in both services. **Fixed (§8.44):** R1 TKT-Z9GE5C a shipment with an issued House B/L could be deleted, taking the B/L with it (confirmed live: an operator, 3 originals out) → refused; R2 TKT-NFHNIK `/dcsa-sim` answered with no credentials (confirmed live: a transport document with parties) → a per-process token; R3 TKT-H1H7RN an Arrival Notice matched by B/L number alone, any carrier → the pushing carrier's shipments only; R4 TKT-EV4W5Y Arrival Notices and Port Call changed Completed/Cancelled shipments → skipped; R5 TKT-A794HR the retired VGM Simulator still answered any VGM → removed. **Open:** R6 TKT-58E1KT Test Tools' demo lists unscoped; R7 TKT-1ZMR6N two unused exports. |
| 2026-11-07 | **0.91.13 release audit (TKT-YZ2EON)**: everything 0.91.13 adds since v0.91.12 (local commit ddd9f70): Contracts & Schedules next, the route rules and the whole-route save, the route dialogs and the contract drop on Save, EMO/IMO auto-resolution, typed contract legs (normalizer, migration, matcher in both copies, list filters, every reader of contract legs). Method: a read by risk class (scope, lock and foreign ids on the new route, every other writer of shipment legs, what the new defaults do to who sees a shipment, what a carrier already holds, inputs the editor never sends), live probes (scratchpad audit-batch-verify.mjs). | **4 findings (2 medium, 2 low); all fixed before the release** | A1 TKT-ZX70NT Save took the contract off a shipment whose booking the carrier had confirmed (SHP-1BEFC3) → refused, client and server (409 BOOKING_WITH_CARRIER); A2 TKT-72U6CG an office-scoped creator couldn't open a shipment whose ports resolved to other offices (SHP-O7EANW, 404) → the creator's office becomes the controlling office; A3 TKT-19CS91 a contract Pick-up leg with no To was saved as a line with no SEA leg → refused; A4 TKT-01L0RE the Dashboard listed a Pick-up leg as a route ("→ NLRTM") → PKU/DEL chips. Checked clean: the whole-route save's scope (app.param), status lock and foreign leg ids; the booking-escalation rebook keeps the route's order. |
| 2026-11-09 | **Shipment messages** (found while writing the User Manual's Messages step for the AI Assistant's test set): POST /api/shipments/:id/messages. | **1 finding (medium); fixed** | The author and role were stored as the request named them, so any signed-in user (a Viewer included) could post under someone else's name → the server signs a message with the signed-in user's name and the role they work in (`deriveEffectiveRole`, labelled like the role switcher); a body that isn't text is a 400, not a 500; the Messages drawer sends only the body. Older messages keep the names they were posted with. Test: tests/shipment-messages.test.js. |
| 2026-11-12 | **Pre-release audit of the terms + carrier's Master B/L batch (TKT-GC05AS)**: everything since v0.91.13 (local commits 4979350 + b9b01d9, not pushed): House B/L terms and conditions (§8.48), Messages signed by the user, the manual gaps and AI test set, the carrier's Master B/L (§8.49: custody, print, PDF, MB01 retired, release warning). Method: a read by risk class (scope, side, role and status lock on the new routes; every other writer and reader of MB01, BL01, offices and transport_documents; what the terms change for the eBL; what a deleted or replaced document leaves behind; inputs the screens never send), live probes (scratchpad audit-0914-probe.mjs). Report https://claude.ai/code/artifact/0d1815e1-7a00-4297-b9f1-ce18e4a1e542. | **8 findings (3 medium, 5 low); all fixed the same day ("fix all findings"; C2 and C4 as recommended, the user: C2 "document this in the manual", C4 "for historical purposes we need to allow access, especially in the US"), §8.48/§8.49** | C1 TKT-I5FX4A the import side can undo the export side's custody steps and save a by-eye check of its PDF (SHP-5RSTKS: 200 where recording is 403); C2 TKT-H5UFMT an eBL issued from an uploaded BL01 carries the one-sentence placeholder, not the entity's terms (SHP-7TFI1J vs SHP-RFVBG1); C3 TKT-NR3S73 stopping a language an office defaults to: no warning, the office still listed, and its form refused 400 until changed (NL-NLRTM-SE, restored); C4 TKT-8W3S3B the panel offers actions the server refuses (Completed: 409 SHIPMENT_LOCKED while a Documents MB01 upload works; the import side: 403); C5 TKT-C4D2E8 deleting the panel's MB01 leaves it pointing at nothing; C6 TKT-C7UJL7 Replace / Print again leave the earlier MB01 confirmed, no document history entry; C7 TKT-H55WTK a Document Template Editor BL01 face can't name the terms pages (read); C8 TKT-QC6PWN step dates default to and are checked against the UTC date (read). Checked clean: scope on every new route, the role set, cascades on shipment delete, pdf.js with eval off and its Docker install, Messages signing for every role, an amendment's terms, MB01 generate refused. **Fixed:** C1 undo and the by-eye check follow the step's side; C2 an uploaded BL01 is issued with the panel's terms (stored, carried by the eBL; manual explains); C3 stopping a language moves its offices to English, named first, and the office save checks only a changed default; C4 the panel's PDF, print, steps and undo stay open on closed shipments, the panel hides what the side can't do; C5 deleting/voiding the panel's MB01 clears its link; C6 a replaced PDF or copy is voided ("Replaced by"), history logged; C7 a "Terms reference" field in the template editor; C8 dates in the user's day (server: up to UTC + 1). Tests: carrier-mbl (59), bl-terms (48), Vitest CarrierMasterBlPanel, HouseBlPanel, BlTermsPage, houseBlPrint. |
| 2026-11-13 | **Pre-release audit of the incoterm principal rule (TKT-E1GOI6)**: the latest addition in 85fbff4 (§8.51): the principal following the incoterm on create, save and quote conversion, the parties on the History, the invoice's Bill To. Method: every reader of the principal (screening, credit, Where to book and the steering verdict, space and contract matching, invoices and credit notes, statements, carrier messages), every path that writes it (form, Conditions, Parties, API, quote conversion, QA import), the History field list's other users; live probe (scratchpad audit-0914-incoterm-probe.mjs). The QA export/import in the same commit was verified, not audited. | **5 findings (2 medium, 3 low); all fixed the same day, §8.51** | D1 TKT-XXZSOF a principal moved by the incoterm kept the old principal's named-account contract and space, its steering verdict still on the old principal's line, no warning (SHP-ISA729: FOB → CIF on the Conditions page); D2 TKT-DV6AUG a credit/debit note addressed (Bill To and VAT number) to the principal now, not the party its invoice billed; D3 TKT-2LDA6I the History reason never written for edits made in the app (the screens send the moved principal, the server took it as chosen); D4 TKT-DWCMLA the Bill To box printed CargoDesk wording ("the shipment's principal") on the customer's document; D5 TKT-XH02PJ a principal given by name only replaced by the implied party (API only; none in the user's 1,856 shipments). Checked clean: only the shipment save walks `TRACKED_FIELDS`; screening re-runs on the moved principal; a locked shipment refuses the save before the rule runs; no carrier message carries the principal; quote conversion keeps the quote's customer as shipper (an FOB quote billed the consignee before too). **Fixed:** D1 the verdict is judged again on any principal change and the save returns `principalNotice` (a warning toast); D2 `shipmentBilledAs`; D3 the reason is recorded when the principal sent is the rule's; D4 the name only; D5 a name-only principal is the caller's (both copies of the rule). Tests: incoterm-principal (20), Vitest invoiceGenerator (21), incotermPrincipal parity (10). |
| 2026-11-21 | **Audit of haulage stops, Facilities and the carrier's door (TKT-YQQWJR)**, before their commit: everything since TKT-CJNFID: the carrier's haulage at a door in the DCSA booking (§8.55) and haulage stops, Master Data → Facilities and the trucker's plan (§8.56). Method: the new routes read for scope, side, role and status lock; every writer of the Trucker party and the service vendor; what a deleted shipment, service or container leaves behind; the QA export; inputs the screens never send; live checks on the CI replica with scratch offices, users and shipments (scratchpad audit-haulage.mjs). | **6 findings (2 medium, 4 low; A4 and A6 predate this work); all fixed the same day ("fix the issues, create the commit and then run all the tests")** | A1 TKT-X0EXIJ a trucker typed as free text left the old Trucker party in place (the plan to one company, the party and Send's list to another); A2 TKT-4T44HU cancelling or removing the Pickup/Delivery service left its Trucker party; A3 TKT-KPKDVX the QA export/import dropped the haulage stops and their times; A4 TKT-KBV6M6 deleting a shipment left its services, plan lines and haulage records (and now stops), readable by the old id (the user's database: 369 such Pickup/Delivery services); A5 TKT-ENR040 a container whose own stops were all removed had no way back to the shared stops on the page; A6 TKT-8IB8HX the API let a Pickup move to the Import side (and Delivery to Export). Checked clean: viewer and wrong-side refusals (403), an unrelated office's user (404), another shipment's service, another service's stop and another shipment's container (404), read-only GETs (the AI assistant's mode), only an admin imports the SMDG list, a Completed shipment refuses stops and times (409), a service type changed and back keeps its stops, SMDG codes safe as ids. **Fixed:** A1 a vendor that isn't a customer clears the party, the page says so; A2 `releaseTruckerParty` on cancel and remove (only while it's still that vendor and no other live service has it); A3 `haulage_stops` and `haulage_stop_times` in the QA PARTS; A4 the shipment delete removes its services, plan lines and haulage records (stops cascade), a service delete its plan lines and records, and a missing shipment's services, plan and stops answer 404 (the orphans already in the database are left, not deleted); A5 "Use the shared stops" on the own-stops block's header; A6 `lib/service-types.js` (= the screens' SERVICE_TYPE_SIDES, parity test) refuses a side the type doesn't allow on POST and PATCH. Tests: haulage-stops (A1–A4, A6), Vitest HaulageServicePage (A5, A1), shipmentServicePages parity. |
| 2026-12-03 | **Pre-release audit of 0.91.19 (TKT-7BDUTC)**: everything since v0.91.18 (the user's e47f0c6: space holds TKT-K1RODK, the shipment-not-found guard; 0b418a1: the carrier booking gap review §8.59/§8.61, the CarrierBooking API Hub with CMA CGM §8.60, carrier connection errors and the archive §8.62). Method: the diff read path by path against every other reader and writer of the same data (each carrier call against `ctx.carrierConnections`, each sending route against the imported-shipment guard, each place that reads a booking's status for space, the connection save against where its secrets go, the archive's move against failures still recurring); live checks on the CI replica (`tests/release-audit-0919.test.js`). | **4 findings (2 medium, 2 low); all fixed the same day** | B TKT-N5L146 a connection's changed base URL or token URL kept the stored credential, API key or client secret, so it went to the new address (an operator could point a connection at an address of theirs) → entered again; C TKT-6B9UK4 a booking request whose send failed counted as sent, so its hold never ended, and a failed send took released space back → not sent for holds, `retake` after the send; A TKT-VD7QO9 withdrawing an amendment gave no cause code or reference and left the connection's health alone, and an imported copy got "No active booking integration" → reports like the others, IMPORTED_SHIPMENT; D TKT-JR5KTC the archive aged a failure by its first occurrence, so one still recurring could leave the live table → by its last try. **Sound:** every new per-shipment route behind the scope guard, the status lock and a role; secrets never returned; the archive has no delete path; the screen and the log line share the reference. **Noted, not changed (low):** a carrier change cancels a CMA booking without reporting to the connection's health; `GET /api/carrier-connection-health` is open to every signed-in user; `consecutive_failures` is counted read-then-write; the health check reads a 404 as reached; a status poll's success settles update failures in the booking area (by design); `GET /api/test-tools/cma-sim/bookings` isn't scope-filtered (Test Tools). The full run also found `tests/contract-improvements.test.js` out of date (a contract ending 2027-01-01 before today + 30 days) → relative; TKT-WZ9QM1 for the other files mixing fixed dates with today. Tests: tests/release-audit-0919.test.js, CarrierApiScreens.test.jsx, spaceHolds.parity.test.js. |
| 2026-12-03 | **Sanity test of the whole app (TKT-NCBN8G)** (the user's request, after v0.91.19): the CI replica on a COPY of the user's databases (mail, carrier connections and AIS switched off in the copy), the full stack as `npm run dev` starts it, every page opened in headless Edge — 86 distinct pages: every top-level and Master Data page, all 18 pages of a booked shipment, Pickup/Loading/VGM/Unloading on shipments that have them — with page errors, console errors, failed API calls, blank screens and screenshots recorded. | **No page crashed or came up blank. Two findings, both fixed (In Testing).** | **(1) Opening or reloading the app could sign the user out while the server was briefly unavailable** (there since v0.19.0, TKT-N1JSCF): `App.jsx` deleted the stored token on ANY failure of `GET /api/auth/me`; reproduced by a 502 from Vite's proxy while the screening lists synced at startup. Fixed: only a refusal signs out; otherwise the app retries and shows the existing "Cannot reach the API server" screen, then opens by itself (§8.9). The server's `auth()` also answered 401 when its own `token_version` lookup failed; now 503. **(2) `/favicon.ico` 404** on every page (TKT-BW4XON): `index.html` had no icon; now the app's anchor mark in the accent colour, inline. Found alongside: `src/App.test.jsx` let Home's weather card call open-meteo.com for real and failed now and then when the answer came after teardown (1 run in 3); the file now stubs `fetch`. Verified: `src/utils/sessionRestore.test.js` + four new `App.test.jsx` cases; in Edge on the replica, the server stopped and the page reloaded ("Reaching the server…" at 0.9 s, the error screen at 16 s, token and address kept, the app back on its own 13 s after the restart; a refused token still signs out). |
| 2026-12-04 | **Pre-release audit of 0.91.20 (TKT-90NLYC)** (the user: "perform the audit automatically"): everything since v0.91.19 (the session check, the PDF signature read by its DER length, the stale-dated tests TKT-WZ9QM1, validation phases 2a and 2c–2e of TKT-H2C02L, §8.64), read path by path against every other writer of the same data: every INSERT/UPDATE/DELETE of shipment_legs, shipment_services and containers; every screen that calls POST …/documents/generate and the data it passes to the prerequisite check; the order of each new check against the writes after it. | **One finding, fixed (In Testing).** Verified on the CI replica: backend 152/152 files, Vitest 708/708, Cypress 44/44 (325/325) in Edge. | **A1 TKT-OXFS22**: PUT `/api/shipments/:id/schedules/:scheduleId` wrote the sea legs' vessel, voyage, dates and carrier directly, so a sailing moved to leave before the pick-up arrived saved; it now runs the leg routes' save rule (400 `ROUTE_RULES`), and a call that moves no leg isn't judged (Contracts & Schedules saves the legs first). Noted, by design: the carrier's facts write legs without the rules (its version, the escalation rebook, AIS, Track & Trace); quote conversion is exempt until 2b; the template resolve route sits behind the global `/api` sign-in. Found while verifying: `vite build` failed every time from a lower-case `c:` working directory (taken for an intermittent failure, TKT-BW4XON); `vite.config.js` sets `root` with the drive letter in capitals. |
| 2026-12-04 | **Pre-release audit of 0.91.21 (TKT-T9YOX9)** (the user: "run an audit, fix the findings, create the commit, and push it to main with a version bump"): everything since v0.91.20 (validation phase 3's rest TKT-A5T5YD, phase 4 TKT-80GV6C, Parties & Offices and Conditions in Trade Horizon Next §8.65), read path by path: the check route's scope and lock; every problem the rules report against a marked field on its page; App.jsx's address guard and idle sign-out; each editor's leave-time save against "leaving never does anything final"; the transport document card's single send; the restyle's ids and its new reads. | **One finding, fixed (In Testing).** Verified before the release run: ShipmentCheck.test.jsx 10/10, PartiesConditionsNext.test.jsx 7/7. | **A1**: a save refused for a problem it ADDS (clearing the Incoterm in Edit conditions) also turned the summary under the header into "This change can't be saved yet: fix one of these first", over an empty list when the saved shipment passes, or over its older problems, which wouldn't let that save through. Only the server's "has problems to fix first" refusal (no problem `added`) shows the list now (`refusalFrom`, ShipmentCheck.jsx; App.jsx); the toast names what the change adds. |
| 2026-12-11 | **Pre-release audit of 0.91.22 (TKT-T391WX)** (the user: "audit before creating the commit, fix any findings, run the tests locally, then create the commit and push with a version bump"): everything since v0.91.21 (validation phase 2b TKT-VP6HMB §8.64, Test Tools by scope R6 TKT-58E1KT and R7, splitting and putting back C1 §8.67, carrier-answer e-mails C2 §8.68, copying C3 §8.69, carrier notifications one at a time per booking TKT-OM8V4W, the Charge Codes list K1 §8.70), read path by path: the four new route files' roles and sides; every new `/api/shipments/:id/…` route against the scope, lock and imported guards; split and copy against the shipment's rules, their transaction and the imported flag; the put-back's send through `ctx.sendBookingUpdate`; the notice's once-per-message claim; every K1 path that posts, bills, adjusts, reverses, puts on a statement or exports; quote conversion's fills; the webhook lane. | **Six findings, all fixed (In Testing).** tests/release-audit-0922.test.js (in the npm chain). | **A1** (low): putting a split part back on an imported shipment answered "No active booking integration" (nothing was sent: the request runs in `importedShipmentContext`); `/put-back` is on `IMPORTED_SENDING_PATHS` now → 409 IMPORTED_SHIPMENT. **A2** (medium): a BC01 that couldn't be rendered stopped the carrier-answer e-mail; it now goes without it, saying why. **A3** (low): GL Export's held-back record lived on the module, so two runs at once reported each other's; it is each run's own. **A4** (low): a charge name only a Charge Default line or a GL mapping used could be renamed, orphaning them; refused now, naming what uses it. **A5** (low): `PUT …/booking-notices` without `enabled` switched the e-mails off; it keeps the switch. **A6** (low): a recipient's name went into the To header with < > or line breaks; cleaned on save. |
| 2026-12-24 | **Pre-release audit of 0.91.25 (TKT-MKZ0B4)** (the user: "audit first, then create the commit, and push to main with a version bump"): everything since v0.91.24 (the board bugs and CI running every suite 5451205; the contract lookup §8.75, Cypress in two jobs and the idle sign-out 5a6f08d; Reason Codes and Charge Codes on and off §8.76 acd9d3f; line agents, desks and booking by e-mail §8.77), read path by path: the new routes' roles and shipment scoping, the imported-shipment guard, every path that cancels a booking, the states an e-mailed answer can come in, what goes out by e-mail and from which mailbox, the DCSA booking office's contact, the sample-data clean-up, the screens against their banners. | **Six findings, all fixed (In Testing).** tests/release-audit-0925.test.js (19, in the npm chain), src/utils/bookingBanner.test.js (+1). Found while testing the fix: A5 was not the wrong words but no banner at all. | **A2** (high, TKT-LA93M2): cancelling the shipment, an escalation's rebook or the no-answer switch, and putting a split part back cancel through `cancelCarrierBooking`, but the e-mail to the agent lived only in the Cancel Booking route, so these paths dropped an e-mailed booking without telling the agent (a confirmed one with a cancellation fee); now in the helper, nothing changed when the e-mail can't go. **A1** (medium, TKT-6PMTF7): an e-mailed answer didn't check the booking's state (confirmed on a rejected booking, a new number with no update sent, the carrier's own cancellation charged as ours) and an update could go while a cancellation waited. **A3** (low, TKT-1YBFQ5): any document could be the booking e-mail's attachment; now only a BR01. **A4** (low, TKT-31170Q): the booking e-mail and release request weren't on IMPORTED_SENDING_PATHS, and the dispute e-mail didn't refuse an imported shipment. **A5** (low, TKT-5SP3WB): Booking & Review had no banner for an e-mailed booking (none without a DCSA reference), the answer panel above the banners. **A6** (low, TKT-2UHC15): the refusal without a connection said to set one up, not to send by e-mail. |
| 2026-12-20 | **Pre-release audit of 0.91.24 (TKT-YDVK9J)** (the user: "run the audit, fix any problems, then create the commit and push the new version"): everything since v0.91.23 (Dashboard → Steering's views TKT-9EH01S §8.73, the dependants TKT-YQA22N §8.74), read path by path: the new routes' roles and scoping (the views through the Shipments list's access filter; space configurations are visible to every signed-in user already); every figure against the Contract Consumption and bucket rules; the carrier count against what a carrier counts; the background queue against the shutdown and the admins' re-check; the causes against the bell; the dependency map against its hooks; the sample-data export; dead code. | **Five findings, all fixed (In Testing).** tests/release-audit-0924.test.js (in the npm chain). Found on the way: two SQL lists written by a script lost their `$` placeholders (the bell's and the carrier count's), caught by the tests and fixed before the run. | **A1** (medium, TKT-8XB2IH): Carrier count was one row per space configuration, so a contract with two configurations showed its unsteered TEU twice, and its Central bookings on none of them were counted nowhere; now one row per contract, the skipped ones shown as "outside your space". **A2** (medium, TKT-NMJ6IX): a shutdown could close the database under the background re-check, and the admins' re-check ran beside the queue; now stop + drain before the database closes, and sweepNow on the queue. **A3** (low, TKT-QQ007R): a problem first kept because someone opened the shipment kept that cause and never reached the bell; now a dependency whose rules explain it takes it over. **A4** (low, TKT-LSHG0H): the bell read every kept problem each minute; now `cause_kind`, indexed. **A5** (low, TKT-3RLD1R): the contract entry listed a rule nothing reports; validation_issues would have gone into the committed sample data; the views' pure parts were untested. |
| 2026-12-16 | **Pre-release audit of 0.91.23 (TKT-OUGJ89)** (the user: "when done, start the audit, then create the commit and push with a version bump"): everything since v0.91.22 (the space configuration form contract first TKT-9BG2J9 §8.71, steering on the shipment TKT-H1RG0U §8.72, reason codes TKT-JD3KC8, the routing pop-up's port look-up), read path by path: the new and changed routes' roles and every shipment id through the access filter (the space check, the contract match with prices, Where to book); the configuration save (the planner, overbooking, added routings, routings in use); the booking checks on POST/PUT /api/shipments; every reader of a configuration's figures against the bucket rules (Confirmed / Pending / Rejected, ended holds, partial confirmations, the week); the new `shipments` columns against split and copy; every path that changes a contract against `steering_mode`; the contract service's `applies_to`; the pegged currencies. The user found a fifth while the tests waited: stale dev instances. | **Five findings, all fixed (In Testing).** tests/release-audit-0923.test.js and tests/dev-stack.test.js (in the npm chain); A5 checked live on the replica. | **A1** (medium, TKT-XNXB4T): a shipment's own TEU was counted against it. The space check at Send and a booking's overage check took its whole TEU off the figures, which hold it only while its booking counts (a rejected booking sent again after another took the space got no warning); Where to book showed a saved shipment's own configuration full for itself. Now `allocationFigures(…, { exceptShipmentId })` gives everyone else's figures, `matchAllocations` reports `ownConfirmedTEU`/`ownPendingTEU`, and the statuses, the pick and the browser's `bookingFacts`/`configFor`/`factsFromSpaceCheck` add back only that. **A2** (low, TKT-HV8YA3): changing the overbooking didn't re-check the badges; it does. **A3** (low, TKT-SPJO1A): a copy came out "unsteered" with the first one's reason code; `steering_mode`/`steering_reason_code` are in COPY_SKIP. **A4** (low, TKT-31WYEA): booking as instructed after an escalation left the booking "unsteered"; the rebook clears it. **A5** (medium, TKT-S9K84X, found by the user: "we are ending up with stale instances again"): Shutdown Dev Server stopped the monolith only, and `concurrently` kept the seven services and Vite running (ports held, the services' pglite open); the services had no clean stop at all. Now each service closes its HTTP server and database on Ctrl+C, SIGTERM or a loopback-only `POST /internal/dev/shutdown` (`lib/db.js close()`), Vite answers `/__cargodesk/dev-shutdown`, and `lib/dev-stack.js` stops them all before the monolith (the button, `?stack=1`); the plain route still stops the monolith alone. |
| 2026-11-24 | **Pre-release audit of 0.91.18 (TKT-T3QZ6Z)**: everything since v0.91.17 (§8.58: the booking request's six points TKT-JV1SF2 with the transport document and loading, D1 TKT-ML3GRC, the House B/L panel's screens 1–4, the SMDG leading-zeros warning). Method: the diff read path by path against every reader of the same data (each `termsOf` caller, each Freight Terms reader, the booking send and update, remote customer mode, the House B/L statement, the facilities import); live checks on the CI replica (an untouched FOB booked, a refused DG send, a Completed shipment, an off-list Freight Terms); the user's database read for the Freight Terms in use. | **5 findings (1 medium, 4 low); all fixed the same day** | A TKT-TY4AOH Freight Terms defaulted to Prepaid, so with D1 an untouched FOB booked freight Prepaid → follows the Incoterm until picked (the user: "Follow the Incoterm"); B TKT-FXZUWR a refused send saved the payment terms (pre-existing since v0.91.15) → saved only after every check; C TKT-W29BNX a locked shipment's cards offered a save → read-only; D TKT-UKAFDT any Freight Terms text accepted, readers disagreed → three values, one reader; E TKT-EYDOU0 the transport document said "sent with the booking" after it went → "goes with the next update". **Sound:** party details in remote customer mode; no key collisions in the booking body; clauses cleared when none are sent; the new route scope-, side- and lock-guarded, validated, logged. Tests: tests/release-audit-0918.test.js, paymentTerms.parity.test.js, TransportDocumentCard.test.jsx. |
| 2026-11-22 | **Pre-release audit of the first-start reference data (TKT-QXISZ8)**, before 0.91.17: everything since v0.91.16 (§8.57: lib/reference-data.js, the SMDG first-start download, GET /api/reference-data, npm run seed / setup, CI without a seed step, the Dockerfile, the MDM Service's seed file). Method: the new code read against everything touching the same tables (Reset Demo Data, mdm_source=remote, the startup chain and port caches, Docker, the documents and page that show facility data); live checks on the CI replica (a real reset, restarts, production mode, a tampered database) and on a copy of the user's database. | **4 findings (1 medium, 2 low, 1 kept and documented) + the Excel-dates bug; all fixed the same day** | R1 TKT-N0KINO Reset Demo Data wiped facilities, hs_codes and reference_data_loads (SMDG gone for good, deleted rows back on the next start) → preserved; R2 TKT-LR6UIL one failing dataset stopped the rest → each on its own; R3 TKT-39M0YA a failed History line read as a failed download → separate; R4 TKT-E4KE62 an upgraded install adds every missing file row once → documented; TKT-5OGR56 a spreadsheet re-save of the SMDG list lost its dates → read by the file's own order. **Sound:** /api/reference-data admin-only; the download URL fixed; facility data escaped in PU01/DL01, websites never links; concurrent starts on one Postgres safe; the uploaded CSV kept out of Docker builds. Pre-existing: a reset also wipes 20 Master Data-like tables; the user, 2026-11-23: "count them as demo, predefined data" (wiped by design). Tests: tests/reference-data.test.js, tests/admin-reset.test.js, tests/haulage-stops.test.js. |
| 2026-11-18 | **Audit of the Carrier Booking folds (TKT-CJNFID)**, before their commit (§8.54). Method: the diff read path by path (the Next pages list, FoldSection/useFolds, the Details page, PaymentTermsCard, payable-at); the booking send in each state (Created, Pending, sent but not received, Confirmed, cancellation requested, Rejected, Cancelled); the payment terms before and after they are saved; the folds' accessibility; a real-browser pass on a copy of the user's database; and, at the user's question, the whole DCSA booking request against the Booking 2.0 spec. | **6 findings (1 high, 2 medium, 3 low): 5 fixed, D1 waits on a decision; the request review became story TKT-JV1SF2** | B1 TKT-KQYQU3 a booking request the carrier never received couldn't be sent again (409 "already pending", Send disabled; Review said to resend from Details), since 2026-10-09; B2 TKT-3G1MVU a refused request was announced as "Booking request sent"; D1 TKT-ML3GRC before the payment terms are saved, the booking card's Freight Terms and the freight row can disagree and sending applies the Incoterm's (since v0.91.15); B3 TKT-2ADXRB a folded section's aria-controls named a removed element; B4 TKT-39XAWL "In the booking request" looked like the whole request; B5 TKT-L7ESEV a requested cancellation read as plain Confirmed on Details. Checked clean: fold memory per user id, folds after a reload, a pill opens its section, Costs and charges from a folded section, the same payable-at in the booking, the SI and the preview, the header and » pill on both tabs. **Fixed:** B1 the server resends a `send_failed` request, Details offers Send ("Not received by <carrier>"); B2 the carrier's error in a red toast; B3 the body hidden, not removed; B4 "Payment terms in the booking request" and where the whole request is; B5 "Confirmed by <carrier> · cancellation requested". Tests: dcsa-lifecycle (resend, 409 once received), Vitest Details 6, FoldSection 3, PaymentTerms 7; Cypress folds + booking lifecycle/negative 12/12. |
| 2026-11-17 | **Audit of carrier offices (TKT-IFZANU)**, before their commit (§8.53). Method: the new code read again path by path (profile, coverage rule, the shipment's copy, the booking and SI payable-at, Freight Audit's issuer, GL Export, the QA export, the move from Carrier Agents, the screens); the remote Master Data mode; every path that changes a shipment's carrier or ports; History; screening; the Cypress spec and a real-browser pass on a copy of the user's database. | **9 findings (4 medium, 5 low); all fixed the same day ("perform the audit, fix any findings, then commit and push")** | F1 TKT-QVVNCJ "Payable at Destination" went out as Prepaid (SI builder, House B/L DCSA document, printed BL01, the booking fallback all tested `=== "Collect"` or /collect/); F7 TKT-FZCDNN a screening hit on a carrier office wasn't shown in the Compliance panel; F8 TKT-CS368M the tile's office picker overflowed onto the next tile (Cypress: "covered by another element"); F9 TKT-GP3TIZ in remote Master Data mode coverage refused ports and countries only the MDM service holds; F2 TKT-R6GRMW the move named an office "Agent <id>" when its customer couldn't be read; F3 TKT-AX74CD History logged "X → X" and "null → null"; F4 TKT-MNEV5C the tile's list dropped an office set inactive (Save would empty it); F5 TKT-FEYDOZ "Not recorded" picked as the issuer was replaced by the default; F6 TKT-2T22W6 dead Carrier Agent mappers. Checked clean: side gating (403), another carrier's or an inactive office refused, picked again only on a carrier or sea-port change, the booking valid DCSA 2.0 with the office at its own location and our account number, the move runs once (1 office, 2 coverage rows, 47 Line Agents, on the copy and then on the user's database, backed up first to backups/pgdata-2026-11-17-pre-carrier-offices), the QA export carries the copy, the section locks with a Completed/Cancelled shipment. **Fixed:** F1 one rule (Collect or Payable at Destination = Collect) in every reader; F7 a Carrier Offices phase; F8 tiles shrink, the select fills its tile, two equal columns; F9 the checks ask the MDM service in remote mode; F2 the party's name; F3 History only on a change; F4 the current office kept, marked inactive; F5 an explicit null kept; F6 removed. Tests: carrier-offices (60, incl. GL Export's Counterparty), mdm-service-toggle (remote coverage), Cypress carrier-offices 3/3. |
| 2026-11-14 | **Audit of the office split (TKT-E9ZOIR)**, before its release (§8.52), with the change that each line's Prepaid/Collect follows its category's term. Method: who may change the terms and lines; every billing path (generate, confirm, reverse + credit note, statements) against a change of terms or offices after the fact; what follows the line's entity (VAT, GL, statements, reminders, AR); the QA export's references; the billing office's lifecycle. Live probe on the CI replica's scratch database, never the user's (scratchpad audit-split-probe.mjs). | **5 findings (1 high, 2 medium, 2 low); all fixed the same day ("audit, commit and push")** | S1 TKT-2Y5Z8M the CN01 was billed by the terms as they are now: after a terms change it was refused 409 'different parties' and left its invoice voided with no related document, a bare void GL and VAT treat as never issued (SHP-OGDG43 on the replica); after the billing office was taken off it was issued by the import office's entity (SHP-TLWES5); S2 TKT-T7NJS5 a draft made before a terms change confirmed to the shipper while its charge had moved to the consignee (SHP-ZR7ZBP); S3 TKT-PRA1PQ the QA export didn't list the billing office, so an imported shipment kept another system's office id; S4 TKT-JQ5L1M an issued charge and a posted cost could be moved to another office; S5 TKT-EO2AJT a deactivated billing office was still copied onto new shipments. Checked clean: only the export side's OCC/BK, admins and operators change the terms (viewer 403); the terms lock with a Completed/Cancelled shipment; mixed invoices refused; VAT, GL and statements per issuing entity; reminders and collections by issuing office and billed party; the booking carries the terms; an office a shipment names as billing office can't be deleted; issued charges keep their Prepaid/Collect. **Fixed:** S1 the CN01 names its invoice (`relatedDocId`) and takes its issuer and billed party; S2 confirming re-checks the draft's split (409, generate again); S3 billing and issuing offices are references; S4 `save` refuses (409), the pop-up shows those lines read-only; S5 `billingOfficeFor` takes an active billing office only. Tests: office-split (S1–S5). |
| 2026-11-13 | **Audit of the shipment QA export/import (TKT-KL28KB)**, released in v0.91.14 (§8.50). Method: the routes' role gates and the production switch; what the import takes from the file as it is (table and column names, file names, ids, unique keys); every path that can send for an imported shipment (shipment-scoped routes, routes keyed by another id, every timer sweep, the distribution service); what the export carries; what a failed import leaves behind. Live probe on the CI replica's scratch database, never the user's (scratchpad audit-qa-probe.mjs). | **4 findings (1 high, 1 medium, 2 low); all fixed the same day ("go ahead")** | Q1 TKT-GSD31C a document without bytes keeps the file's stored_name, and every reader joins it to uploads/: '../../package.json' imported (SHP-82CSMH on the replica) downloaded the server's package.json; deleting the document or shipment would unlink the target; Q2 TKT-AZ7508 statement reminders and collections read every confirmed statement, so a statement made from an imported shipment's charges would email the customer (read); Q3 TKT-INMHA3 ebl_surrender_requests.surrender_request_reference is unique across the table: a second import of a file carrying one fails 500 (replica); Q4 TKT-E6W1X3 a failed import ("nothing was saved") leaves the customer copies it created (replica: 2). Checked clean: admins only on all five routes; column names checked against the schema; every timer sweep and shipment-scoped send skips an imported shipment, the distribution service's sends too; public document links are signed and minted only by a guarded send; no script runs from an imported document (CSP script-src 'self', bearer auth); every shipment table exported except schedule_shipment_links (legacy) and shipment_edit_locks (transient). **Fixed:** Q1 the import names every stored file itself (no bytes → a name with no file, download 404); Q2 `STATEMENTS_TO_CHASE_SQL` (server.js) leaves out a statement with any line from an imported shipment; Q3 a new surrender reference per import, rewritten in its JSON and events; Q4 the customer copies are removed when the import fails (also a failure while copying them). Tests: shipment-transfer (Q1, Q3, Q4). |

### Low / Enhancement

| # | Opportunity | Status |
|---|---|---|
| ~~L1~~ | ~~Security headers (CSP, X-Frame-Options, Referrer-Policy)~~ | **RESOLVED 2026-09-02** — `server.js` now sets `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` on every response. `style-src` needed `'unsafe-inline'` (this app has zero CSS files, every component styles via a plain `style={{}}` attribute). `connect-src`/`style-src`/`font-src` allowlist exactly the real external calls this app's browser code makes — `fonts.googleapis.com`/`fonts.gstatic.com` (a Google Fonts `<link>` injected client-side via `document.createElement`, missed by an initial static grep) and both `open-meteo.com` API subdomains (the Dashboard weather widget) — found only by loading a real production build and watching the console for violations, not by reading source. Verified live via CDP against a real `NODE_ENV=production` build: zero CSP violations, zero console errors, navigated Dashboard + a styled MDM page. Only matters in production — the dev workflow serves the frontend from Vite's own `:5173` server, untouched by anything Express sets. |
| L2 | WAL mode for SQLite | **Moot** — the app fully migrated off SQLite to Postgres/pglite (`project_postgres_migration_progress` memory: monolith + all 6 microservices). A SQLite-specific journaling pragma no longer applies to anything in this codebase. Should be struck from this list rather than "resolved". |
| L3 | `crypto.randomUUID()` instead of manual `uid()` | Still using manual `uid()` — the 6-char ID format is now load-bearing in a lot of places (prefixes, display), so this is a bigger change than it looks. Flagged, not touched this pass. |
| L4 | Extract `SERVICE_CODE_MAP`/`TRACKED_FIELDS` to shared config | Confirmed still inline in `server.js` (~2172-2216, ~2762) as plain object literals, exported via `ctx`. Genuinely low-risk to move (pure data, no logic) but zero functional value — deferred as pure code-organization polish, not picked up this pass. |
| L5 | OpenAPI/Swagger spec | Still true — no route documentation beyond this file and inline comments; now covering well over 200 routes across 46 files. Substantial effort, not a "quick" item — flagged, not started. |
| ~~L6~~ | ~~Version column on `app_settings`~~ | Not applicable — no migration framework exists to version against (see H2). |
| ~~L7~~ | ~~Containerise with Docker~~ | **RESOLVED** — Dockerfiles + `docker-compose.yml` exist for all 4 processes (§3). |
| L8 | Cost-line validation endpoint (orphaned/missing lines) | Confirmed via direct grep (`routes/*.js`): no such endpoint exists — only this session's unrelated `shipment_cost_lines` FK-cascade fix (§ audit log above) touches "orphaned" in this codebase. Still open; Kanban ticket status not re-checked live this pass (services were down at verification time). |
| ~~L9~~ | ~~`package.json`'s own `"version"` field drifts from `src/version.js`~~ | **RE-DRIFTED, then RE-FIXED 2026-09-02** — confirmed live: a running server's own `/api/health` reported `0.87.0` while `src/version.js` already said `0.90.0`. Exactly the recurrence the v0.78.0 fix note warned about ("nothing reads package.json's version at runtime, and still no automated check keeping the two in sync"). Bumped `package.json` back in line (`0.87.0` → `0.90.0`). Still no automated check — the next several-release gap will drift again unless L10's process gap is also closed. |
| **L10 (new)** | **This document itself has no enforced freshness process.** It went 39 releases stale silently — nothing in CI or the release process checks it. If it's worth maintaining at all, it's worth a lightweight check (even just a version-number diff against `src/version.js` at release time) so the next drift is caught in weeks, not months. | Open — a process gap, not a code gap. |

---

## 12. Runtime Lifecycle Audit

*(Added v0.65.1, Epic TKT-AU8UA4 — unchanged from the last review; still accurate. Reproduced in
full in version control history. Summary: four runtime lifecycles share the monolith's one event
loop — the AIS WebSocket listener, the OFAC/CSL sync scheduler, the browser WebSocket broadcast,
and PDF rendering. PDF rendering was extracted (§8.1) as the one lifecycle where isolation was
the right fix, not just a nice-to-have; the other three remain in the monolith, each already
reasonably well-isolated in practice.)*

---

## 13. SQLite vs Postgres — Design Doc

*(Added v0.65.1, Epic TKT-FYVYGR — unchanged from the last review; still accurate as a design
doc. Summary: a Postgres migration is not recommended as a standalone effort. It's sequenced as
part of Epic 5 (Customer/Organization service extraction) — the first extraction that would
actually need cross-process concurrent writes to genuinely shared core data, which
`node:sqlite`'s `DatabaseSync` cannot support. The proof-of-concept (porting `system_messages`)
remains blocked on this environment having no Postgres instance to connect to — not skipped by
choice.)*

**Update since §13 was written:** the Contract Management extraction (§8.1, v0.68.0) shipped
using the "duplicate the relevant data into the new service's own SQLite store" option this
section describes — the same pattern Document Distribution and PDF Render already used, and
exactly the option §13 says does **not** work for Epic 5's Customer/Organization case. This is
a real, shipped data point in favor of §13's own reasoning, not a contradiction of it.

**Second update — real 100-concurrent-user load test data, not just the design doc's reasoning**
(added by direct request). New `scripts/load-test.js` (`npm run load-test [connections]
[durationSeconds]`, uses `autocannon`'s JS scripting API) drives a realistic mixed session per
virtual connection — list shipments, view one, browse a lightweight MDM lookup, then create,
update, and delete its own scratch shipment — rather than hammering one endpoint, so both
read-heavy and write-heavy paths get exercised together under real concurrency. One admin login
happens once before the run (not per-connection), sharing the resulting JWT via autocannon's
`initialContext`, so 100 simultaneous logins don't trip the unrelated per-IP login rate limiter —
that's a test-harness concern, not something this run is measuring.
- **30s run**: 12,362 requests, zero non-2xx / connection errors / timeouts. Latency p50 184ms,
  p99 680ms, max 901ms.
- **180s sustained run** (to catch anything that only shows up over time, not an instant burst):
  62,444 requests, again zero non-2xx / errors / timeouts. Latency p50 247ms, p99 805ms, one
  outlier max of 2.9s. Server memory sampled every 30s throughout stayed flat (257–295MB, no
  growth trend) — no leak. The one outlier spike is most plausibly the live AIS listener (§8's
  persistent outbound WebSocket, a real external data feed, not simulated) landing a burst of
  `PositionReport` writes on the same single Node thread as the HTTP traffic at an unlucky moment
  — consistent with, not contradicting, this section's own "no concurrent-write parallelism"
  reasoning; not chased further since nothing actually failed.
- **Net result: this confirms rather than refutes §13's core claim.** The monolith holds up
  correctly under 100 real concurrent users doing a genuine mixed CRUD workload — no crashes, no
  corrupted writes, no dropped requests, no memory growth — but latency visibly degrades under
  load (roughly 4-6x slower at p50/p99 than the equivalent lightly-loaded numbers this codebase's
  own test suites see) because every request ultimately serializes through one synchronous,
  single-threaded SQLite connection. That degradation curve, now measured rather than assumed, is
  the concrete evidence for why Epic 5's cross-process concurrent-write requirement is real and
  why this section recommends sequencing a Postgres migration with it rather than treating today's
  single-file SQLite setup as permanently sufficient.
- **One real bug, found in the test tooling itself, not the app**: the first version of this
  script tagged scratch shipments via a `note` field to identify and verify cleanup of its own
  load-generated data — `POST /api/shipments` silently ignores that field entirely (it was never
  a real column), so the leak-detection check was quietly comparing against data that was never
  persisted, reporting a false "0 leaked" the whole time. Fixed by using a deliberately fake,
  distinctive `carrierCode` ("LDTST") instead — a field actually mapped and persisted — plus an
  automatic post-run cleanup step for the handful of connections always caught mid-cycle (between
  create and delete) when a run's duration expires, which scales with `connections` and is
  expected, not a bug. Re-verified clean (0 leaked rows) after both runs above.

**Third update — the migration itself is underway, Phases 0 through 5 shipped — every
independently-deployable microservice is now Postgres-backed, only the monolith itself
remains.** Direct decision, after
seeing the load-test numbers above: commit to the long-term Postgres migration rather than a
short-term mitigation (a worker-thread pool was considered and explicitly rejected — "short term
fixes will just have us run into the same problem sooner or later").

Scoping found the true scope is large: **1,273** `db.prepare`/`db.exec` call sites in the
monolith alone (`server.js` 219, `routes/shipment-ops.js` 199, `routes/shipments.js` 104,
`routes/mdm.js` 101, ...), only ~32% of route handlers already `async`, and two high-fan-in
synchronous helpers — `logEntityEvent` (106 call sites across 13 files) and `getSettings` (57
call sites) — that are the real structural risk to converting the monolith itself, more than the
raw count is. A separate ~300 call sites are spread across 6 of the 7 microservices (`pdf-render`
has no database at all) — but critically, **no service calls another service's database or code
directly** (only the monolith holds every `*_SERVICE_URL` and proxies over HTTP), so each of the
7 is safely migratable in complete isolation, the same way their original extraction from the
monolith was. This must be phased across many sessions, at the same cadence the original 7
microservice extractions used (one per release).

**Environment unblock**: this section's own proof-of-concept had been blocked on "no Postgres
instance to connect to" in this sandboxed environment (confirmed again: no Docker, no native
install). `@electric-sql/pglite` (npm, confirmed available) is a genuine WASM-compiled build of
real Postgres — not a compatibility shim — that runs embedded with zero install and no server
process, exposing the same `await db.query(sql, params) → {rows}` shape as the standard `pg`
driver. It's explicitly alpha-status and single-connection-only (its own README: "PGlite is
single user/connection"), so it validates **schema and query correctness**, not the real
concurrent-connection-pool behavior that's the actual point of this migration — that still needs
a genuine Postgres server once one is available, at which point `scripts/load-test.js`'s pattern
should be re-run against it.

**Phase 0 (shipped): `document-distribution`** — chosen as the first target over de-risking the
monolith's shared helpers first, since it's the smallest, safest, fully self-contained service (3
tables, ~11 columns max, 9 call sites, no create-copy-swap migration IIFE) and proves the whole
pattern end-to-end on a real, already-in-production service before committing further sessions to
anything bigger. New `services/document-distribution/lib/db.js` — self-contained in this
service's own `lib/` folder (confirmed no service imports cross-directory from another service or
the monolith's root `lib/`) — exposes `query(sql, params)` and `transaction(fn)`, backed by a real
`pg.Pool` when `DATABASE_URL` is set, or a local `@electric-sql/pglite` instance (persisted to
`services/document-distribution/pgdata/`, gitignored) otherwise. Schema translation: dropped
`PRAGMA journal_mode=WAL` (Postgres's MVCC covers it natively); `id TEXT PRIMARY KEY` unchanged;
`is_active` became a real `BOOLEAN` instead of the `INTEGER 0/1` idiom (worth doing correctly
while the blast radius was small); `TEXT` ISO-8601 date columns stayed `TEXT` for this phase (the
app already treats them as plain strings everywhere — a real `TIMESTAMP` type is a separate,
later, non-blocking cleanup). All 9 call sites converted to `await query(...)`, `?` placeholders
to `$1, $2, ...`, route handlers made `async`. Zero test changes needed — both of this service's
own test files (38 assertions total) and the monolith's own integration test suite
(`tests/document-distribution.test.js`/`-gaps.test.js`, 18 assertions) pass identically to the
SQLite-backed results, plus a real end-to-end manual check through the live monolith→service
proxy (`GET`/`PUT /api/offices/:id/webhook-settings`) confirmed correct round-tripping.

**Phase 1 (shipped): `screening`** — 3 tables (`sanctions_entries`, `sanctions_syncs`, a small
local `settings` k/v table), 36 call sites. New `services/screening/lib/db.js`, same shape as
Phase 0's. Two real behavioral-parity details this migration surfaced that Phase 0's simpler
schema hadn't: (1) SQLite's `INSERT OR REPLACE` (a full-row replace) has no direct Postgres
equivalent — translated to `INSERT ... ON CONFLICT (id) DO UPDATE SET col=EXCLUDED.col, ...` for
every non-key column, and one of the three call sites doing this (`import-csv`) hardcoded a
literal `'[]'` for `aliases_norm` in its original `VALUES` clause rather than a bound parameter —
easy to miss that the `ON CONFLICT DO UPDATE` needs that exact same literal, not just the
parameterized columns, to stay byte-for-byte behaviorally identical; caught before shipping by
re-diffing every column against the original statement, not just skimming it. (2) `COUNT(*)`
returns a string from both `pg` and `pglite` (Postgres's `bigint` result type, avoiding silent
precision loss past `Number.MAX_SAFE_INTEGER`) — every one of this service's 4 `COUNT(*)` sites
needed an explicit `Number(...)` wrap, a gotcha Phase 0's schema never exercised since it had no
count queries at all. Also translated: `LIKE` → `ILIKE` in the entries search (SQLite's `LIKE` is
case-insensitive by default for ASCII; Postgres's is not — silently changing search behavior if
left as a literal find-replace). The two long-lived `BEGIN`/`COMMIT` sync jobs (`syncOfacSdn`,
`syncConsolidatedScreeningList`) and the two auto-sync scheduler functions (`getSettings` plus a
`sanctions_syncs` lookup, now real async queries) all converted cleanly using the same
`transaction()` helper and the "wrap the whole body in try/catch, never let the returned promise
reject" contract the original synchronous fire-and-forget schedulers already had. 11 new
assertions (this service's own test file) plus the monolith's 14-assertion
`screening-service-toggle` suite — the latter is the more meaningful proof here, since it
exercises the full local↔remote toggle, a live import through the remote-mode proxy, and a real
shipment screening confirming the monolith's in-memory `sanctionsMap` cache actually reloads from
the now-Postgres-backed service — both pass identically to the SQLite-backed results.

**Phase 2 (shipped): `customers`** — the largest and most structurally complex service migrated
so far: 4 tables (`customers` at 31 columns, `customer_identifiers`, `customer_contacts`,
`customer_screenings`), a self-referential FK (`parent_customer_id`, `ON DELETE SET NULL` —
Postgres enforces it natively, no `PRAGMA foreign_keys=ON` needed at all), 5 boolean columns
across 2 tables (`credit_hold`/`classified_location`/`is_nvocc` on `customers`, `is_primary` on
both child tables — all converted from `INTEGER 0/1` to real `BOOLEAN`, every `? 1 : 0`/`!!row.col`
conversion removed), two graph-walk routes (`wouldCreateCycle`'s parent-chain walk, `/group`'s
walk-to-root-then-BFS-down), and a generic 4-table `bulk-import` route backing
`scripts/migrate-customers-to-service.js`. New `services/customers/lib/db.js`, same shape as
Phases 0-1. Translation notes specific to this phase: `INSERT OR IGNORE` (used throughout
`bulk-import`'s per-row helper) became `INSERT ... ON CONFLICT (id) DO NOTHING RETURNING id`,
counting `result.length` (0 or 1) per row in place of SQLite's `info.changes` — verified against
this route's own test fixture, which deliberately passes raw `0`/`1` integers (not JS booleans)
for every boolean column, matching exactly what a real migration payload sourced from the
monolith's SQLite rows would send; Postgres's boolean input parser accepts `'0'`/`'1'` as valid
text literals, so these bind correctly with no explicit coercion needed, confirmed by the test
passing unmodified. Every `LIKE` in the dynamic multi-filter `GET /internal/customers` list route
became `ILIKE`; every `UPDATE`/`DELETE` route needing "was a row actually affected" (previously
`info.changes === 0`) gained a `RETURNING id` clause checked via `rows.length === 0`. 33 new
assertions (`customers-crud.test.js`) plus 16 (`customers-screening.test.js`) — 49 total — plus
the monolith's 42-assertion `customer-service-toggle` suite (the most thorough of the three
toggle suites so far, exercising credit-hold, margin group-rollup, and the screening
write/cross-reference split all through the remote branch), all passing identically to the
SQLite-backed results.

**Phase 3 (shipped): `kanban`** — 7 tables (`tickets`, `ticket_links`, `test_items`,
`test_case_links`, `kb_projects`, `kb_versions`, `kb_columns`), 79 call sites, the first phase
with real relational structure spanning multiple independent entity families (tickets ↔ their
own links, test items ↔ their own story-links to tickets, projects ↔ versions/columns via
`ON DELETE CASCADE` — enforced natively in Postgres, no code needed). New
`services/kanban/lib/db.js`, same shape as Phases 0-2. No boolean columns anywhere in this
schema, so — unlike `customers` — this phase needed no `INTEGER 0/1` → `BOOLEAN` conversion at
all. Translation notes specific to this phase: the atomic "create ticket if this
(source_type, source_id) pair doesn't already exist" route (`POST /internal/tickets/ensure`,
backing `ensureOpsTicket`'s remote branch and its own `UNIQUE(source_type, source_id)`
constraint) converted from `INSERT OR IGNORE` to `INSERT ... ON CONFLICT (source_type,
source_id) DO NOTHING RETURNING id` — a composite-column conflict target rather than the
usual bare `id`, since that's the actual constraint being raced against; several N+1-shaped
per-row sub-queries inside a `.map()` (ticket links' "resolve the other ticket", story-links'
"resolve the linked ticket/test case") converted to `Promise.all(rows.map(async ...))` rather
than a plain sequential loop, since a plain `.map()` callback can't itself be awaited. The
recursive test-item descendant collector (`collectDescendants`, backing cascade delete) and its
transactional two-table cascade delete (`test_case_links` then `test_items`) both converted
cleanly using the shared `transaction()` helper — the same "wrap the whole body, roll back on
throw" pattern already used for `bulk-import` in every prior phase. 27 new assertions
(`kanban-crud.test.js`) plus 14 (`testcases-crud.test.js`) — 41 total — plus the monolith's
19-assertion `kanban-service-toggle` suite (covering the assignee-name-resolution ripple, the
cross-table story-link JOIN surviving remotely, and — the most load-bearing case — two
consecutive ops-automation sweep runs proving the new `ON CONFLICT`-backed atomicity actually
holds), all passing identically to the SQLite-backed results.

**Phase 4 (shipped): `contract-management`** — 6 tables (`contracts`, `contract_legs`,
`contract_rates`, `contract_routings`, and 2 legacy-backfill junction tables), 68 call sites, the
most dynamically-filtered query surface of any phase so far (`GET /internal/contracts` alone
builds up to 10 optional WHERE clauses). New `services/contract-management/lib/db.js`, same
shape as Phases 0-3. A small `p(value)` closure (push to `params`, return `$N` for the position
just pushed) replaced manual placeholder-index tracking for every dynamically-built query in this
file — cleaner than Phase 2's manual `params.length` arithmetic once a route has this many
optional filters compounding. 5 boolean columns converted (`dg_allowed` on `contracts`;
`pol_linked_allowed`/`pod_linked_allowed`/`pol_carrier_haulage`/`pod_carrier_haulage` on
`contract_legs`) — and this phase caught a **real bug the straight port would otherwise have
shipped silently**: `mapLeg`'s four boolean fields were read via `r.pol_linked_allowed === 1`
(a SQLite-integer equality check) — `true === 1` is `false` in JS, so left unconverted, every
one of these fields would have silently read as `false` after migration regardless of the
column's real value, breaking linked-port fallback matching and carrier-haulage detection
outright. Fixed to `!!r.pol_linked_allowed` (and the sibling three); caught by re-deriving every
boolean read site from the schema rather than trusting the existing code shape, then confirmed
by the service's own linked-port-expansion test and the monolith's haulage-gated allocation-match
test, both of which specifically exercise these four fields and both passed. The two other
synchronous module-load-time pieces this service had that Phases 0-3 didn't — a legacy-JSON-to-
junction-table backfill IIFE and an hourly contract-auto-expire sweep — both moved from
unconditional execution at module load into the `require.main` block, run once after
`initSchema()` resolves, same relocation this series already used for screening's two auto-sync
schedulers in Phase 1 (a synchronous schema creation could safely be raced against at load time;
an async one cannot). `INSERT OR IGNORE` in the legacy backfill became a bare
`ON CONFLICT DO NOTHING` (no explicit target — each junction table has exactly one relevant
unique constraint, so an unqualified target resolves unambiguously). The bulk-import route was
confirmed to need no `ON CONFLICT` handling at all — unlike every prior phase's bulk-import, this
one always mints a fresh id per row rather than reusing the source's original id, so there was
never a natural-key collision to guard against; a plain `INSERT` port was correct as-is. 24 new
assertions (`contracts-crud.test.js`) plus 7 (`contracts-match.test.js`, including the
multi-routing HLCU/Kuehne+Nagel worked example) — 31 total — plus the monolith's 20-assertion
`contract-service-toggle` suite (covering the full create/publish/match/withdraw cycle in both
modes and `routes/allocations.js`'s own haulage-gated match resolving a remote contract's legs
correctly), all passing identically to the SQLite-backed results.

**Phase 5 (shipped): `mdm`** — the largest and riskiest microservice migration, deliberately
saved for last: 12 tables, 133 call sites, and the one already-known guarded-rebuild-migration
gotcha. New `services/mdm/lib/db.js`, same shape as Phases 0-4.
- **The guarded rebuild was eliminated, not translated** — `rebuildCarrierAgentsLocations` (a
  SQLite create-copy-swap restructuring a pre-v0.61 flat `port_unlocode` column into today's
  header+locations shape) and a small additive `ALTER TABLE ... ADD COLUMN capabilities` both
  disappeared entirely rather than being ported. Postgres supports every operation these existed
  to work around natively (dropping/adding columns, renaming tables) with no `PRAGMA
  foreign_keys=OFF`/create-copy-swap dance needed — and critically, this guard has existed since
  the MDM service's own v0.80.0 launch, so any real SQLite `mdm.db` old enough to need it has
  already run it at least once; a table migrated via `scripts/migrate-mdm-to-service.js` is
  therefore guaranteed to already be in the post-rebuild shape, and a brand-new Postgres table is
  simply created directly in that shape from day one. This is the first phase to actually
  exercise the "eliminate, don't translate" guidance §13 laid out from the start of this
  migration.
- **`un_member` converted `INTEGER DEFAULT 1` → `BOOLEAN NOT NULL DEFAULT TRUE`** — and this
  phase caught the exact same bug class Phase 4 (contract-management) did: `mapCountry` read it
  via `r.un_member === 1`, which silently becomes `false` for every country once the column is a
  real Postgres boolean. Fixed to `!!r.un_member`, confirmed live (`unMember: true` in a real
  response) and by the service's own test suite.
- **Zero-script onboarding needed a real redesign, not a syntax port.** The old mechanism — copy
  a committed `mdm.sample.db` SQLite *file* into place before the process ever opens a connection
  — has no equivalent once the live database is Postgres/pglite, neither of which is a single
  portable file to copy. Replaced with a data-level seed: a one-off extraction script read every
  reference table out of the retired `mdm.sample.db` (carriers/vessels/port_locations/
  linked_ports/trade_lanes/country_trade_lanes/regions/countries/commodities — 9 tables, 15,738
  rows total, largest being 14,269 port_locations) into a new committed `mdm.sample-data.json`
  (2.8MB). New `seedIfEmpty()` checks whether `carriers` is empty and, if so and the JSON exists,
  bulk-inserts through the same `bulkImportTables()` helper the `/internal/mdm/bulk-import` route
  uses (refactored out into a shared function so both call sites stay in sync) — same "only ever
  seeds a genuinely fresh install, never overwrites a running one" guarantee the file-copy
  version had, just checked with a row count instead of a file-existence check. `mdm.sample.db`
  itself is left in the repo as the historical source the JSON was extracted from, not deleted.
  Verified live: a fresh `pgdata/` boot correctly logged seeding all 9 tables and every row
  resolved correctly on the first real query.
- `INSERT OR IGNORE` throughout (`bulkImportTables`, the two lane-assignment replace routes)
  became `ON CONFLICT DO NOTHING`. One refinement over every prior phase's bulk-import: this
  service's 11 tables are ALL natural-key primary keys (code/imo/unlocode/composite iso2+lane
  pairs) — none of them has a generic `id` column — so the "was this row actually inserted"
  signal uses `RETURNING 1` instead of the `RETURNING id` every previous phase used, since that
  wouldn't compile against a table with no `id` column at all.
- `isUniqueViolation` — previously a SQLite-specific `e.message.includes("UNIQUE constraint")`
  string check, guarding several `INSERT`-then-catch routes (carriers/vessels/ports/linked-ports/
  trade-lanes/regions/countries/commodities, none of which pre-check for a duplicate via a SELECT
  first, unlike every other migrated service) — converted to check Postgres's own unique-violation
  SQLSTATE code (`e.code === "23505"`), confirmed correct by the service's own duplicate-rejection
  test.
- 40 new assertions (`mdm-crud.test.js` 25, `mdm-resolvers.test.js` 15 — including the carrier-agent
  linked-port fallback, which specifically exercises the boolean-shaped location-type routing, and
  the bulk-import idempotency check) plus the monolith's 25-assertion `mdm-service-toggle` suite —
  the most cross-cutting toggle suite of any phase, since it's the only one that exercises TWO
  extracted services' remote modes at once (`mdm_source=remote` AND `customer_source=remote`,
  proving `attachAgentNames` correctly resolves a real customer name through a second live
  service) — all passing identically to the SQLite-backed results.

**This completes every planned microservice Postgres migration.** All 6 database-backed
services (`document-distribution`, `screening`, `customers`, `kanban`, `contract-management`,
`mdm`) are now Postgres-backed; only `pdf-render` (stateless, no database) and the monolith
itself remain on their original stack. The monolith is tackled last of all, and needs its own
internal sub-phasing: convert `logEntityEvent` and `getSettings` to `async` first as a
standalone, zero-behavior-change prerequisite (still on `node:sqlite` — awaiting an
already-synchronous call is a no-op, so this is safe to do before any driver swap), then convert
route files smallest-to-largest, and `server.js`'s own core last.

**Monolith sub-phase 1 (shipped): the async-ification prerequisite.** Both `logEntityEvent` and
`getSettings` converted to `async function`, and every real call site across the entire
monolith — 106 for `logEntityEvent`, 58 for `getSettings` (excluding `services/screening/`'s own
unrelated, already-async, same-named local function) — converted to `await` them, spanning 23
files (`server.js` plus 22 route/lib files) and ~950 lines changed. Zero Postgres/SQL changes in
this pass — every `db.prepare(...)` call is untouched; this is purely "make the call graph
async-shaped" so the eventual driver swap only has to change *what* a function awaits, not
*whether* it does.
- **The two functions themselves were trivial** (a single `db.prepare(...).run(...)` each,
  wrapped in a try/catch that already never threw) — the real work was the ripple: converting
  every caller's enclosing function to `async`, all the way up to the nearest Express route
  handler (always a safe endpoint, since every route is already wrapped by `wrapAsyncHandler`).
  Several call sites were buried 2-4 layers deep in helper functions with no `async` anywhere in
  the chain — `isEdiBookable` → `supersedeIfCarrierChanged` → `ensureBookingCreated` (plus a
  module-load-time backfill IIFE whose own correctness depended on `ensureBookingCreated`
  completing before its next line ran) is the deepest chain converted.
- **`applyShipmentAccessFilter`** (the shipment-list scope filter used by 9 call sites across 7
  files) also needed converting, since its office-scoping branch reads `getSettings()` — not one
  of the two headline functions, but pulled in by the same ripple.
- **One genuine design conflict, resolved with a local cache, not a compromise**:
  `lib/ais-listener.js`'s `getPortCoords`/`handleShipStaticData` run in the AIS feed's hot
  per-frame path (up to hundreds of messages/sec) and the module's own governing rule (stated in
  its file header before this pass ever started) is that path must never await anything. Fixed by
  introducing `cachedSettings`, refreshed synchronously inside `applySettings()` (already called
  at boot and on every settings save) — every hot-path read now hits the cache instead of calling
  the now-async `getSettings()` directly. `getStatus()` was kept synchronous the same way,
  avoiding an unnecessary async ripple into its own two route callers.
- **A real, would-have-shipped-silently correctness question, checked rather than assumed**:
  `logEntityEvent`'s DB write is still synchronous today (node:sqlite), so awaiting it changes
  nothing yet — but the two call sites *not* awaited (`lib/ais-listener.js`'s three background
  message-processing sites, deliberately left fire-and-forget) were a conscious choice, not an
  oversight: unlike an HTTP route handler — where a client might immediately re-fetch history
  data expecting to see a just-logged event before the response even returns — nothing in the
  AIS listener's background pipeline waits on this write's completion, and the function's own
  internal try/catch means it can never reject either way.
- **Caught mid-conversion, before it could ship**: `isEdiBookable`'s `getSettings()` call was
  originally missed in the first `routes/auth.js` pass (a naming coincidence — `sso/callback`'s
  own copy at a different line number) and briefly left the master eAdapter toggle
  (`api_eadapter_enabled`) silently unable to block bookings once `getSettings()` returned a
  Promise instead of a plain object — caught by the existing `tests/eadapter.test.js` suite
  before this phase was considered done, not discovered later.
- Verified via the full 68-file test suite, run standalone per file (not the `&&`-chained
  `npm test`, which stops at the first non-zero exit) with every microservice running —
  everything green except one already-diagnosed, pre-existing test-data collision in
  `billing-performance.test.js` (a hardcoded detection value coincidentally matching an unrelated
  real shipment already in the long-lived dev DB — confirmed unrelated to this change by tracing
  the actual scoping logic directly).
- **Not yet started**: converting the monolith's actual `db.prepare`/`db.exec` call sites
  (1,273 of them) to the real dual-backend `query`/`transaction` driver, route file by route
  file, smallest to largest, `server.js`'s own core last. This prerequisite pass makes that work
  additive from here — every function in the call graph already awaits correctly, so each
  following phase only has to swap the SQL layer underneath.

---

## 14. Auto-Trigger Registry

*(Added v0.67.1, workflow audit — largely unchanged from the last review; still an accurate
inventory of the ~13 hand-coded "if X changes, run Y" functions with no shared dispatch
mechanism. Reproduced in full in version control history.)* One addition since v0.67.1:
`expireStaleQuotes()` (§8.2) joins `expireStaleContracts()` as a second hourly-sweep expiry
trigger, same idempotent shape (check current state, no-op if already there, act once).

**Added 2026-09-29.** Two read- or write-triggered, run-once side effects that were never listed
here:

- **`applyChargeDefaults(shipmentId)`** (v0.91.8, §8.27). Triggered by
  `GET /api/shipments/:id/cost-lines`. Idempotent through an atomic claim on
  `shipment_charge_defaults_applied`.
- **`autoImportContractCosts(shipmentId)`** (server.js, v0.91.10, §8.30). Imports a Central
  contract's costs once per contract. It has two triggers:
  1. `GET /api/shipments/:id/cost-lines` (`routes/shipment-ops.js`), which runs it before
     `applyChargeDefaults` so a contract line wins over a CCD for the same charge;
  2. `PUT /api/shipments/:id` (`routes/shipments.js`) when `contract_id` changes.

  It is idempotent through the per-contract rate snapshot rather than a marker table. Duplicate
  calls are merged by an in-process map of in-flight promises. That is enough for the monolith's
  single process, but would not be if the monolith were ever scaled out.

**Added 2026-10-20 (booking escalations, §8.36).**

- **`sweepNoAnswer()`** (lib/booking-escalations.js). It runs every 5 minutes
  (routes/booking-escalations.js) and from `POST /api/escalations/no-answer-sweep`. It switches an
  unanswered booking to the next steered option, or escalates it.
  - It is idempotent: a switched booking starts a new no-answer time. A booking that already has an
    escalation, of any status, is never escalated again.
- **`confirmationChanges` + `onCarrierState`.** They run at the end of `applyCarrierState`
  (routes/edi.js) on every carrier answer, in that order: changes (and, since §8.37, the carrier's
  confirmation itself) are recorded first, then an open escalation is resolved or sent back.
- **`backfillMainVessel()`** (server.js, §8.37). At startup, open shipments with a transshipment get
  the main sea leg's vessel/voyage/IMO. Idempotent: rows already right are untouched.

**Added 2026-11-22 (reference data, §8.57).**

- **The reference data load** (`referenceData.load()`, lib/reference-data.js; startup, before the port backfills and
  listen): per dataset, every row on a fresh database, only a changed file's new keys later, nothing when the file is the
  one last loaded (`reference_data_loads`). Rebuilds the port caches when it added rows.
- **The SMDG first-start download** (`ctx.facilities.firstStartImport`, after listen): until one import has succeeded
  (`facilities_smdg_imported_at`); a failure re-arms a timer (1, 2, 4 … ≤ 24 h). Off with `REFERENCE_DOWNLOADS=off`.

**Added 2026-11-20 (haulage stops, §8.56).**

- **The carrier's cut-offs fill the containers' empty CY and VGM cut-off** (`ctx.haulage.fillCutOffs`, lib/haulage-stops.js)
  whenever a confirmation is kept: in `applyCarrierState` (routes/edi.js) after `carrier_confirmation` is written, and in
  GET …/carrier-booking/comparison when it fetches a missing confirmation once. Only empty fields (`COALESCE(col,'')=''`), so
  a repeat writes nothing; each fill is a `CONTAINER_UPDATED` History line. "Accept the carrier's version" still overwrites,
  on purpose (§8.37).
- **The trucker party follows the Pickup/Delivery vendor and back** (`syncTruckerParty` on POST/PATCH of a service;
  `syncVendorFromParty` on POST/PUT/DELETE of a Trucker (Pre-/On-carriage) party). Each writes the other side with plain SQL,
  never through the other's route, so they can't call each other in a loop; a value already equal is not written.
- **The old free-text waypoints become stops** (`migrateLegacyWaypoints`, startup, after the schema): once per waypoint
  (`migrated_stop_id`) and per record (`gate_moved`).

**Added 2026-11-16 (carrier offices, §8.53).**

- **A shipment's carrier offices picked** (`ctx.carrierOffices.determine`, lib/carrier-offices.js) on POST /api/shipments
  and quote conversion: all four roles from the carrier's coverage (`CARRIER_OFFICE_ASSIGNED`).
- **Picked again when the carrier or a port changes** (`refresh`): after PUT /api/shipments/:id (carrier, POL or POD
  changed) and at the end of `syncShipmentFromLegs` (route saves, rebookings, the escalation's sailing change). It compares
  `shipments.carrier_offices_for` ("carrier|pol|pod", the sea legs' ports) and picks again only the roles whose carrier
  or port moved; a role the coverage can't settle is emptied (`CARRIER_OFFICE_CLEARED`). Deterministic: a repeat changes
  nothing. A Master Data change never triggers it.
- **The one-time move from Carrier Agents** (`migrateFromCarrierAgents`, startup, before listen): runs once
  (`app_settings.carrier_offices_migrated`).
- **Re-screening** after a hand pick (PUT …/carrier-offices/:role), keeping a compliance officer's override.

**Added 2026-11-14 (the office split, §8.52).**

- **The payment terms switched on** (`ctx.officeSplit.activate`, lib/office-split.js) when a booking request goes to the
  carrier for a shipment whose terms were never saved: saved as the Incoterm sets them (`PAYMENT_TERMS_SET`), Freight
  Terms brought in step. Once per shipment (the column is only written while NULL).
- **Freight Terms ↔ the freight's term** (`syncFreightTerms`): saving the terms sets Freight Terms; PUT /api/shipments/:id
  changing Freight Terms moves the freight's term; an Incoterm the terms follow moves both.

**Added 2026-11-13 (the principal follows the incoterm, §8.51).**

- **The principal rule on save** (`followPrincipal`, lib/incoterm-principal.js). `POST /api/shipments` and quote conversion
  fill an empty principal from the incoterm; `PUT /api/shipments/:id` moves a principal that follows when the incoterm,
  the shipper or the consignee changes, and fills an empty one on any save. It writes a `FIELD_UPDATED` principal_name
  event with the reason, re-runs screening (party change) and the steering verdict (above). Deterministic: a repeat
  changes nothing.

**Added 2026-10-21 (Where to book, §8.39).**

- **`ctx.whereToBook.recordVerdict(shipmentId)`** (lib/where-to-book.js). It works out and saves
  `shipments.steering_*`. Triggers:
  1. `POST /api/shipments`;
  2. `PUT /api/shipments/:id` when the contract, its space, the contract type, the carrier or (since
     2026-11-13, §8.51) the principal changes (a `steeringReason` alone only updates the reason);
  3. quote conversion (routes/quotes.js);
  4. an escalation rebook, given `rebooked` (lib/booking-escalations.js);
  5. `revalidateSpaceLoop` dropping the space, given `other_loop` (server.js).

  Each call overwrites the last verdict, so a repeat is harmless. It never fails the save it follows.
- **The weekly-space pool refresh.** `syncShipmentFromLegs` recomputes the space badges of the
  shipment's whole configuration when its ETD changes, because a roll can move it into another ISO
  week. `PUT /api/allocations/:id` does the same when the basis or the TEU changes.

**Added 2026-10-24 (House B/L, §8.40).**

- **`onMilestoneCompleted(milestone)`** (server.js). Closes the milestone's "Overdue milestone" Kanban task.
  Triggers: `autoCompleteMilestone`, and `PUT /api/shipments/:id/milestones/:id` on a new completion. The hourly
  ops sweep does the same for anything missed (`resolveOpsTickets`, also for Completed or Cancelled shipments).
- **`ctx.houseBl.sendTelexReleaseNotice(shipmentId)`** (lib/house-bl.js). Triggered by `bl-surrender` at origin for a
  Telex Release or Surrendered B/L; opens one `telex_release_notice` task per record (`ensureOpsTicket` dedups it).

**Added 2026-10-27 (the DCSA message review, §8.41).**

- **`sendVgm(shipment, container, user, { retract })`** (routes/shipments.js). Sends the container's DCSA VGM
  declaration before the container is saved. Triggers: `POST /api/containers` with VGM Submitted; `PUT …/containers/:id`
  on the change to Submitted, on a weight, method or number change while Submitted or Accepted, and (as a retraction)
  on the change back to Pending. An unrelated save sends nothing. The declaration reference is stable per container,
  so a resend replaces the last one at the carrier. If the carrier refuses, nothing is saved.
- **`ctx.milestoneEvents.onEvent(shipmentId, event)`** (lib/milestone-events.js, §8.42). Completes the milestones whose DCSA
  events match. Triggers: `recordContainerEvent` (manual and carrier container events), the carrier's booking confirmation
  (`applyCarrierState`), Shipping Instructions submitted, the Master B/L issued (`applyTransportDocumentState`), Track & Trace
  events (`ctx.trackTrace.applyEvents`), actual vessel times (`syncVesselTimes`). Idempotent through `autoCompleteMilestone`.
- **`ctx.trackTrace.applyEvents(shipment, events)`** (lib/track-trace.js, §8.42). Container events, leg times and milestones
  from Track & Trace events. Triggers: "Sync carrier events" and the 30-minute sweep (pull), and the carrier's
  `POST …/events` (push). Idempotent: an event already held unchanged, or an older copy, does nothing. One batch per
  shipment at a time.
- **`applyTransportDocumentState`** (routes/master-bl.js, §8.42). Triggers: transport-document notifications, the 15-minute
  poll (`POST /api/master-bl/poll-sweep`), "Ask the carrier again", and an SI state naming a transport document CargoDesk
  doesn't hold yet. Opens or closes the `master_bl_draft` task; sets `master_bl_number` on issue.
- **`runVesselTimesSweep()`** (routes/vessel-schedules.js, §8.42). Hourly; `POST /api/vessel-times/sync-sweep`. Carriers with
  their own `vessel-schedules` integration only.
- **`pollShippingInstructionsSweep()`** (routes/shipping-instructions.js). Every 15 minutes it asks the carrier for
  the state of Shipping Instructions sent and not heard from since, and applies it through
  `applyShippingInstructionsState`. A repeat of the same state records nothing.

**Added 2026-10-28 (the remaining DCSA phases, §8.43).**

- **`applyTransportDocumentState`, amendments** (routes/master-bl.js). An `amendedTransportDocumentStatus` change logs
  `MASTER_BL_AMENDMENT_*`; DECLINED opens `master_bl_amendment_declined` (closed by the next request); the document
  reaching `PENDING_SURRENDER_FOR_AMENDMENT` opens `master_bl_amendment_originals` (closed when it moves on); the
  amended B/L issued records its changes and clears the pending amendment. The poll also reads `GET …/amendment`.
- **`ctx.arrivalNotices.apply(shipmentId, notice)`** (lib/arrival-notices.js). Triggers: the carrier's
  `POST …/arrival-notices`, a lightweight notification (followed by a GET), "Ask the carrier again". Moves the ETA,
  fills empty free days. Idempotent: a version already held changes nothing; an older one is kept, not applied.
- **`ctx.portCalls.receive(events)`** (lib/port-calls.js). Trigger: `POST …/port-call/events`. Berth arrivals and
  departures move the legs; an older copy of an event does nothing.

**Added 2026-10-29 (the House B/L audit's fixes, §8.44).** No new timer or sweep. Writes with side effects elsewhere:

- **`ctx.houseBl.addOnBoardNotation`** (`POST …/house-bl/on-board-notation`). Rebuilds the stored DCSA document
  (`transport_documents.payload`) with the notation and logs `HOUSE_BL_ON_BOARD_NOTATION` in the shipment's History.
- **`ctx.houseBl.sendForApproval`** (`POST …/house-bl/approval/send`). Emails the draft PDF through the export office's
  SMTP when it has one. A newer draft makes the recorded approval `STALE` (computed on read, nothing written).
- **The document void** (`routes/shipment-ops.js`). For an issued House B/L it asks `ctx.houseBl.voidBlock` first;
  `bl-surrender` asks `originalsOut` (origin) and refuses a live eBL.

**Added 2026-11-06 (EMO/IMO from the ports, §8.46).** No new timer or sweep. Two writes fill a field the caller left
empty, through `ctx.resolveShipmentOffices`: `POST /api/shipments` (an empty EMO or IMO) and `POST /api/quotes/:id/convert`
(the side the quote's office doesn't cover). Neither ever replaces an office that was sent.

**Added 2026-11-24 (the carrier booking fixes, §8.59).** No new timer or sweep.

- **`carrierChangedConfirmation`** (routes/edi.js, inside `applyCarrierState`). Trigger: a notification or the 15-minute poll
  carrying the same three DCSA states for a Confirmed booking. Records a changed confirmation once; idempotent, since the
  next run compares with the confirmation it kept.
- **`ctx.carrierTasks.open/close`** (routes/edi.js). Opens `carrier_booking_update_required` (PENDING_UPDATE /
  PENDING_AMENDMENT) or `carrier_booking_changed` (a counted L1 change) through `ensureOpsTicket`; closes it through
  `resolveOpsTickets` on the carrier's next answer, Send update, the cancellation, a new request, accepting the carrier's
  version or a `changed` escalation. One open task per booking (`carrier_bookings.carrier_task`).
- **Send update after PENDING_UPDATE** clears `carrier_bookings.decided_at` and sets `requested_at`, so `sweepNoAnswer`
  measures the carrier's silence from the update.
- **`runBookingDriftSweep()`** (routes/edi.js, L3). Every 30 minutes, and on `POST /api/carrier-bookings/drift-sweep` (admin),
  over Pending/Confirmed bookings of open, non-imported shipments: rebuilds each request and stores `carrier_bookings.drift`.
  It reads only; it never sends anything to a carrier. `GET …/carrier-booking/drift` does the same for one booking.
- **An amendment the carrier declines** marks the amendment's outbound message `declined` (inside `applyCarrierState`).
- **`carrier_bookings.confirmed_teu`** (2026-11-25, L4) is written wherever `applyCarrierState` keeps the carrier's
  confirmation (and reset by a new request); when it changes, `recomputeSpacePool(shipmentId)` runs, so the pool's badges
  count what the carrier confirmed.

---

## Appendix A — Codebase Metrics (measured directly, 2026-08-13)

| Metric | Value |
|---|---|
| `server.js` | 3,529 lines |
| `src/App.jsx` | 4,082 lines |
| `src/pages/shipments/ShipmentDetailPage.jsx` | 2,811 lines (now Overview only — was 4,275 as one monolithic page) |
| `routes/*.js` | 25 files, 8,290 lines total (largest: `shipment-ops.js` at 1,250) |
| `lib/*.js` | 7 files |
| Frontend source files | 127 `.jsx`/`.js` (excl. tests), up from "~70" last counted |
| Backend test files | 36 (`npm test`) |
| Frontend test files | 2 (Vitest) |
| Database tables (monolith) | 77 |
| Database indexes (monolith) | 25 |
| Transaction-wrapped write blocks | 16 (6 in `server.js`, 10 across `routes/*.js`) |
| Standalone microservices | 7 (Document Distribution :3002, PDF Render :3003, Contract Management :3004, MDM :3005, Screening :3006, Kanban/Testing :3007, Customer :3008) — stale count as of v0.69.0, corrected here; the rest of this table's figures still predate several later releases and were not remeasured in this pass |
| Seed data | 14,269 port locations · 21,201 vessels · 69 carriers (per `GET /api/health`'s live counts) |

Every figure above was read directly from the code or a live `GET /api/health` call on
2026-08-13 — none carried over from a prior revision of this document.

---

*Fully refreshed from a direct pass against the live codebase — CargoDesk v0.69.0 "Custodian" ·
2026-08-13. Incrementally updated (§8.14, §8.15, and the data-model/context notes they touch) —
CargoDesk v0.71.0 "Docket" · 2026-08-19. Incrementally updated again (§8.16, and the
CUSTOMERS/ORGANIZATION domain-grouping context it touches) — CargoDesk v0.73.1 "Solvency" ·
2026-08-22, backfilling a feature (Credit Control, shipped v0.57.0) that had never been
documented here at all; §8.16 updated again in place the same day for v0.74.0 "Solvency" to
cover that release's trade-lane override authorization model and grace-window design (Epic
`TKT-6XFJQM` closing pass). Appendix A's metrics were not re-measured in any incremental pass
(see the banner at the top of this document). Next scheduled review: whichever comes first of
(a) the next major structural change (a new microservice extraction, a routing framework
change, a data-store migration) or (b) six months from the 2026-08-13 full pass — whichever is
sooner, so this doesn't repeat a 39-release gap.*

**Added 2026-12-02 (carrier connection errors and the archive, §8.62).**

- **`ctx.carrierConnections.failed()` / `worked()`** (lib/carrier-connections.js). Triggered by every carrier call that goes or
  fails: booking request, update, cancellation, an amendment's withdrawal, status check (incl. the 15-minute poll), Shipping
  Instructions, VGM, the connection check. Writes `carrier_call_errors` (or one more try on the same open failure) and `carrier_connection_health`; the
  second failure in a row marks the connection failing (one admin alert). A later call that works settles the area's failures.
- **The idle connection check** (lib/carrier-connections.js `start`). Every 30 minutes, for a connection with no call in that time:
  sign in and ask for a booking that can't exist. Same records as above.
- **The archive move** (lib/carrier-connections.js `archiveOld` → lib/archive.js `move`). Daily (first run 10 minutes after start)
  and `POST /api/archive/carrier-call-errors/run`: connection errors whose last try is over 90 days old are copied to the archive database, read
  back, then deleted from the live table. Idempotent: an archived record is never written twice; a record not read back stays live.
- **`adoptTimedOut`** (routes/carrier-webhooks.js). Triggered by a booking notification naming a request reference CargoDesk doesn't
  hold: a booking waiting after a timeout whose carrier booking carries our CR reference takes that reference.
- **The space hold sweep** (routes/space-holds.js, §8.63). Hourly and at startup, and `POST /api/space-holds/sweep` (admin,
  operator): ends the holds that are due (`released`: no longer counts; `flagged`: still counts) and logs `SPACE_HOLD_ENDED`.
  Completed, Cancelled and imported shipments are left alone.
- **`ctx.spaceHolds.sync(shipmentId)`**, inside `recomputeSpaceBadge`: records a shipment taking, changing or clearing its space
  (`SPACE_HOLD_SET`).
- **`ctx.spaceHolds.retake(shipmentId)`** (routes/edi.js): after a booking request's send that reached the carrier, a released or
  flagged hold counts again (`SPACE_HOLD_RETAKEN`).

**Added 2026-12-08 (e-mails when the carrier answers a booking, §8.68).**

- **`ctx.bookingNotices.onCarrierAnswer`** (lib/booking-notices.js). Triggered at the end of `applyCarrierState` (routes/edi.js),
  after the escalation and put-back hooks, when the message is one of the six usual answers, and from `carrierChangedConfirmation`
  (a change after confirming, opt-in); not awaited. Sends nothing unless the
  shipment's export office has it on for that answer and the shipment has addresses. On a confirmation it also generates,
  signs and saves a BC01 on the shipment. Idempotent per carrier message: `booking_notices.edi_message_id` is unique and
  claimed before sending.

**Added 2026-12-09 (the Charge Codes list, §8.70).**

- **`ctx.chargeCodes` refills `ctx.SERVICE_CODE_MAP`** (lib/charge-codes.js `refreshMap`). Triggered on startup (seeded once on an
  empty table, then loaded) and after every create, update, retire or remove on the list. Every automatic path that names a
  charge from a code reads that map synchronously, so an alias added to the list takes effect on the next contract import,
  carrier invoice, quote conversion, arrival notice or spot offer.
