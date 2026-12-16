# Documentation

Design docs, gap analyses, and diagrams published as Claude artifacts over the course of this
project, archived here as static HTML (plus one `.drawio` export) so they live in the repo
alongside the code they describe. Each file is a snapshot at the time it was pulled in — the
live artifact (where noted) may have since been updated independently.

**Cross-checked against the live codebase on 2026-08-25** — every remaining file was audited
against current code and corrected in place where it had drifted; see each file's own "Status
update" note for what changed and why (code is the reference, not the doc). Two superseded
competitive-assessment docs and one exact duplicate were removed in that pass — see "Removed"
below. Untouched: `invoice-lifecycle.html`/`.drawio` (built directly from this pass, already
current) and `carrier-booking-details-line-agents.html`/mockups, which got a status note rather
than a rewrite since their whole purpose is documenting a past design proposal, not current state.

**Status notes added 2026-10-21** to `cargodesk-field-guide.html` (now pointing to the in-app User
Manual as the live copy; it predates carrier-only booking confirmation, spot offers and Where to
book) and `space-consumption-split.html` (pending space subtracted, carrier-only confirmation, weekly
space). `cargodesk-dfs.html` was rebuilt the same day.

| File | Original title | Live artifact |
|---|---|---|
| `cargodesk-dfs.html` | CargoDesk DFS (Design & Functional Specification) — **current reference doc, not a design proposal**; generated from `DFS.md` at the repo root by `node scripts/build-dfs-html.cjs` (last rebuilt 2026-10-21, with DCSA booking, escalations, the main vessel, SPOT rates, and Where to book with weekly space and the steering report). Its data-flow diagrams are baked in as static SVG (not the live Mermaid runtime) so this copy renders fully offline, with zero network dependency. The live artifact is an older snapshot. | https://claude.ai/code/artifact/56b2fcbd-ca72-41a9-85fb-fc8487d3414c |
| `cma-vs-dcsa-booking-request.html` | CMA CGM vs DCSA Booking Request — **research document, not a design or a build**: CMA CGM's Booking Request API 1.12.0 against DCSA Booking 2.0.4 field by field, the same booking in both formats (CMA's portal example and a DCSA rebuild that passes CargoDesk's checks), what a CMA extension holds, a CarrierBooking API Hub design and 10 open questions (2026-11-25). Offline copy of the Claude Doc: system fonts, no scripts, the hub diagram as inline SVG; only CMA's public sample data | https://claude.ai/artifact/HAv1rXfpxuTUpDXwSeEzhq |
| `incoterms-principal-and-charges.html` | Incoterms, the principal, and where a shipment's money goes — a user-facing explainer written 2026-11-13 from the code and updated for v0.91.14: how the incoterm sets the principal and when it follows, the standard Incoterms 2020 who-pays-each-step matrix (terms as rows, transport steps as columns; added the same day on a colleague's feedback), what the principal decides, Prepaid/Collect lines, and how the money is split between the shipment's offices (payment terms per charge category on the Carrier Booking, the billing office; updated 2026-11-14 for v0.91.15) | — |
| _(live artifact only)_ | Carrier Booking Folds — mockup v2 of Carrier Booking → Details in Trade Horizon Next: foldable carrier offices and payment terms, Today vs Proposed, points A–G (2026-11-18, built: ARCHITECTURE.md §8.54; no copy in the repo: drawn from rows of the user's own database, which never go into this public repo) | https://claude.ai/code/artifact/a3e1b986-2ec3-4cbd-b755-2e21b74ff3e4 |
| `carrier-offices.html` | Carrier Offices — mockup of the carrier profile (offices, coverage per role, our account numbers), a shipment's four carrier offices, what goes to the carrier and Freight Audit's issuer; the five points settled on what DCSA, CargoWise, SAP, Oracle and Magaya have in common (2026-11-16, built: ARCHITECTURE.md §8.53) | https://claude.ai/code/artifact/8a2ab3bd-ef7d-4787-932d-3e42a0a40b41 |
| `invoice-lifecycle.html` | Invoice Lifecycle | https://claude.ai/code/artifact/2bc42301-f7a7-46ab-8a2a-4f846b69adba |
| `invoice-lifecycle.drawio` | Invoice Lifecycle (draw.io export) | — |
| `invoice-collections-flow.html` | Invoice Collections Flow | https://claude.ai/code/artifact/b615fe49-40ca-4c61-a85e-d322e6ceca3e |
| `booking-to-bill-of-lading.html` | Booking to Bill of Lading | https://claude.ai/code/artifact/96e1273f-022d-4050-a863-ae43d8515388 |
| `open-items-ledger.html` | Open Items Ledger | https://claude.ai/code/artifact/e8ee6afd-8981-41b4-b0df-18ea8f0b1074 |
| `shipment-lifecycle.html` | Shipment Lifecycle | https://claude.ai/code/artifact/bf0ee980-8764-45a0-a1dd-76f38e9f3186 |
| `credit-control-depth.html` | Credit Control Depth | https://claude.ai/code/artifact/5a5e4758-4b5c-464f-9680-12ad705c5219 |
| `nvocc-readiness.html` | NVOCC Readiness | https://claude.ai/code/artifact/0bc64362-b88a-418e-9c4f-5790316a60c3 |
| `the-missing-manifest.html` | The Missing Manifest | https://claude.ai/code/artifact/ebbed6a9-1084-46f1-8fe0-07d69f95fb89 |
| `coverage-instrument.html` | Coverage Instrument | https://claude.ai/code/artifact/e9a5d596-d57b-47e0-afc1-a4e45ee9c344 |
| `reports-manifest.html` | Reports Manifest | https://claude.ai/code/artifact/b0aa599d-4714-409d-93bb-3f81c33c9157 |
| `master-data-carrier-agents.html` | Master Data — Carrier Agents (superseded 2026-11-16 by `carrier-offices.html`: the page is gone) | https://claude.ai/code/artifact/0f4f31e6-db57-469a-9cfc-da65e505a45f |
| `cargodesk-field-guide.html` | CargoDesk Field Guide | https://claude.ai/code/artifact/8a28bb81-d017-4194-8ec3-f5d7f3836436 |
| `fcl-competitive-dossier.html` | FCL Competitive Dossier — **the latest broad competitive assessment of CargoDesk**, benchmarked against 6 named platforms (first edition 2026-09-25, v0.91.7; updated in place 2026-10-21 for v0.91.10 + unreleased work, with a Since September section and two new rows; updated in place 2026-12-15 for v0.91.22 + unreleased work, with a Since October section: the House B/L moved to Full, vendor columns carried over) | https://claude.ai/artifact/8pt8jmyZ7B6eYxf7GpHfD1 |
| `charge-defaults.html` | Charge Defaults — mockup + technical spec for Principal/lane charge &amp; cost line defaults (2026-09-25, built and shipped in v0.91.8 "Bastion") | https://claude.ai/artifact/15DeP2Lcx9qmQbyQAUEwWd |
| `carrier-booking-details-line-agents.html` | Carrier Booking — Details, with Line Agents (superseded 2026-11-16 by `carrier-offices.html`) | https://claude.ai/code/artifact/f840e979-6a1a-4994-bf0a-5e49df566718 |
| `customers-mdm-filtered-view-mockup.html` | Customers MDM — Filtered View Mockup | https://claude.ai/code/artifact/5db7b008-c7fb-48b9-abef-9e426e67c034 |
| `customer-roles-before-after.html` | Customer Roles — Before / After | https://claude.ai/code/artifact/584f5902-0303-40d5-be43-76342e92d8ea |
| `cargodesk-data-hub-migration-plan.html` | CargoDesk — Data Hub Migration Plan | https://claude.ai/code/artifact/f26d2a9f-c9c0-4a07-992d-ccb71e603dc1 |
| `splitting-mdm-first.html` | Splitting MDM First | https://claude.ai/code/artifact/8b08d7a0-bb32-4ae7-bcaa-198bba0412c1 |
| `splitting-sanctions-next.html` | Splitting Sanctions Next | https://claude.ai/code/artifact/a96ff2e9-f667-4592-b9dc-f33ff2f5d593 |
| `splitting-kanban-out.html` | Splitting Kanban Out | https://claude.ai/code/artifact/fa0a1811-9e36-4c20-ad40-e20adbd957cc |

## Removed (2026-09-25)

- **`fcl-coverage-audit.html`** ("FCL Coverage Audit", 2026-08-14, a glossary/terminology
  cross-check against DocShipper's FCL glossary) — the live artifact at the same URL was
  overwritten in place with a wholly different report (a 6-platform competitive benchmark, not a
  glossary check), so this local copy is superseded by `fcl-competitive-dossier.html` rather than
  drifted from it.

## Removed (2026-08-25 pass)

- **`cargodesk-gap-analysis.html`** ("Competitive Gap Analysis & Roadmap", 2026-08-09) — superseded
  by `fcl-coverage-audit.html`, a later, more thorough competitive assessment. Per direct
  instruction, only the single latest broad assessment is kept; the app's real current gap list
  lives in project memory / Kanban, not in a static snapshot.
- **`cargodesk-vs-cargowise-shipment-handling-gap-analysis.html`** (2026-07-27) — the earliest,
  narrowest of the three competitive assessments; superseded by both later ones.
- **`invoice-collections-flow-copy.html`** — a byte-for-byte duplicate of `invoice-collections-flow.html`
  (only the artifact publish timestamp and title differed). No unique content lost.

Not included: artifacts belonging to the separate Athena project (a different repo/app) were
left out of this CargoDesk documentation folder.

Each HTML file is self-contained — open it directly in a browser. The saved copy includes the
artifact platform's own sandboxing/runtime script; this only affects live collaborative features
(comments, capabilities), not the visible content, which renders normally as a static page.
