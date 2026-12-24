# CargoDesk — Project Brief for Claude Code

## Project
Full-stack freight management app. React 18 + Vite frontend, Express + dual-backend Postgres
(`pg.Pool` when `DATABASE_URL` is set, an embedded `@electric-sql/pglite` instance otherwise —
`lib/db.js`) backend.
- Path: `C:\Users\alexm\Desktop\Git-CargoDesk\CargoDesk\`
- GitHub: github.com/alex-mitroiu/CargoDesk (public)
- Version: **v0.91.25 "Husbandry"**
- First-time setup: none (2026-11-22, ARCHITECTURE.md §8.57). The server's first start creates the schema and
  loads the reference data from `data/` itself (`lib/reference-data.js`: ports, carriers, countries + lanes,
  regions, commodities, HS codes, and the mock vessels outside production), then downloads the SMDG terminal
  list once in the background (`lib/facilities.js` firstStartImport). `npm run setup` still exists but only
  boots the server once and stops it cleanly.
- Run: `npm run dev` (runs the monolith on :3001 + Vite on :5173 + the Document Distribution Service on :3002 + the PDF Render Service on :3003 + the Contract Management Service on :3004 + the MDM Service on :3005 + the Screening Service on :3006 + the Kanban Service on :3007 + the Customer Service on :3008, concurrently)
- Re-seed: `npm run seed` (runs `scripts/import-mdm-data.js`) — a FULL restore from `data/*.csv`/`.json` (every missing row back, deleted ones included; ports refreshed; vessels even in production); never needed for a new install. **Must run with the server stopped** — `lib/db.js` holds an exclusive lock on `pgdata/` (added 2026-09-04 after a real corrupted-database incident: running this concurrently with a live server silently corrupts the WAL, surfacing only on the server's next restart as an opaque pglite WASM abort) — a second process now gets an immediate, clear rejection instead.

## Stack
- Frontend: React 18, Vite, JSX with inline styles (no CSS files, no Tailwind)
- Backend: Express, dual-backend Postgres (`pg.Pool` when `DATABASE_URL` is set, an embedded
  `@electric-sql/pglite` instance otherwise) — see the Project section above; this bullet used to
  say `node:sqlite`, stale since the Postgres migration completed (see "Postgres migration
  progress" — monolith + all 6 microservices fully Postgres-backed)
- Design tokens: `src/tokens.js` exports mutable `T` object, `applyTheme(isDark)` for dark/light
- `vite.config.js` sets `root` to the working directory with its drive letter in capitals: on Windows a lower-case `c:…`
  working directory (a VS Code terminal's) made every `vite build` fail with "[vite:html-inline-proxy] … No matching HTML
  proxy module found" (2026-12-04; it had passed for an intermittent failure). Keep it.
- All styling via `style={{ ... }}` using `T.surface`, `T.text`, `T.accent`, `T.border` etc.
- `puppeteer-core` is a **root** `package.json` dependency even though no code in the monolith
  or `services/document-distribution/` requires it directly — `services/pdf-render/` (own
  `package.json`, no separate install step) hoists it from the root `node_modules`, matching
  `services/document-distribution`'s own hoisting convention. Don't remove it as apparent dead
  weight; check `services/pdf-render/server.js` first.

## Key files
```
server.js                          Express entry point: Postgres/pglite schema, startup migrations,
                                   shared helpers (mappers, auth middleware, broadcastMessage,
                                   syncShipmentFromLegs, etc.), WebSocket server.
                                   HTTP routes live in routes/ — server.js loads them via ctx.
routes/
  auth.js            /api/auth/*, /api/users/*, /api/access-configs/*, /api/scope-items/*
  shipments.js       /api/shipments/* (CRUD, events, status-log, containers, messages, legs,
                     container-events — FCL lifecycle: Empty Pickup/Gate In/Loaded/Sailed/
                     Discharged/Gate Out/Empty Return). Containers/events/packages/parties/
                     side-offices are all nested under /api/shipments/:shipmentId/... (e.g.
                     GET+POST .../containers/:id/events, DELETE .../container-events/:id) — a
                     2026-09-05/06 audit found and fixed 12 routes still keyed by the
                     sub-resource's own bare id, which silently skipped shipmentScopeParamCheck
                     (ARCHITECTURE.md audit log, TKT-YXKPCS)
  allocations.js     /api/allocations/* (CRUD, match, conflicts) + GET /api/allocations/contracts (the form's contract search
                     and its finder: q = number/reference only, carriers, pol/pod with linked ports, account, validOn, drafts,
                     include) and /customer-group (the customer lookup's order) — contract first, TKT-PH7H6Y, §8.71.
                     resolveConfig: All service, open contracts, routings added to one configuration, another customer noted,
                     the ISO-week planner capped at confirmed + overbooking. Exposes ctx.spaceForDate
  mdm.js             /api/carriers, /api/vessels, /api/port-locations, /api/linked-ports,
                     /api/trade-lanes, /api/country-trade-lanes, /api/regions, /api/countries,
                     /api/unlocodes, /api/commodities, /api/reference-data (admin: what the server loaded
                     from data/ on its starts, §8.57)
  kanban.js          /api/tickets/*, /api/ticket-links/*, /api/kb/* — every route branches on
                     app_settings.kanban_source since v0.82.0, proxying to the standalone
                     Kanban/Testing Service in 'remote' mode (services/kanban/)
  testcases.js       /api/test-items/*, /api/tickets/:id/tested-by (Story↔TestCase links) —
                     same kanban_source proxy branch as kanban.js above
  edi.js             /api/shipments/:id/edi-messages, /api/shipments/:id/edi-messages/booking-request; booking by e-mail (§8.77):
                     GET/POST /api/shipments/:id/booking-request/email (no DCSA connection: the BR01 to the booking agent's
                     Bookings desk; carrier_bookings.channel 'email', emailed_to kept), POST …/email/answer (the carrier's answer,
                     recorded by a person, then applyCarrierState); the cancel route e-mails a booking made by e-mail
  customs-filing.js  /api/shipments/:id/customs-filings/*, /api/customs-filings — simulated
                     AES/EEI + ISF/AMS filing lifecycle, reuses edi_messages — Epic TKT-XW6TQK
  customers.js       /api/customers/*, /api/fx/*. Also the Customers list's table view:
                     GET /api/customers/table + /filter-options — a SIBLING of the older
                     GET /api/customers (CustomerCombobox and SchedulesPage still use it, with different
                     param semantics). Filters the whole registry in JS through lib/tableQuery.js, with
                     derived roles always attached locally, so local and customer_source=remote agree
  quotes.js          /api/quotes/* — Quoting/RFQ pre-booking stage (v0.70.0), converts into a shipment
  opportunities.js   /api/opportunities/* — CRM pre-sales pipeline (v0.85.0), converts into a quote.
                     The list (+ /filter-options) runs on lib/tableQuery.js, changed in place like Quotes
  sanctions.js       /api/sanctions/* — extracted out of customers.js at v0.81.0 as the first
                     step of the Screening Service extraction (services/screening/)
  contracts.js       /api/contracts/*, /api/entity-events/*. Also the Contracts list's table view:
                     GET /api/contracts/table + /filter-options — a SIBLING of the older
                     GET /api/contracts (which other callers, e.g. SchedulesPage, still use with
                     different param semantics), filtering per-contract summaries in JS through
                     lib/tableQuery.js so local and contract_source=remote behave identically
  carrier-offices.js /api/carriers/:code/(profile|coverage-check|offices|coverage|account-numbers|book-by-email), /api/carrier-offices/:id,
                     /api/carrier-coverage/:id, /api/shipments/:id/carrier-offices(/:role) — carrier offices (§8.53); line agents (§8.77):
                     GET/POST /api/line-agents, GET/PUT /api/line-agents/:id, POST /api/line-agents/:id/coverage; routes only
  carrier-invoices.js /api/carrier-invoices/*, /api/carrier-invoice-lines/:id/(approve|dispute|dispute-email: the issuing agent's Accounts desk,
                     Equipment for D&D, §8.77) —
                     Freight Audit & Payment (v0.69.0). Both tables on the page run on lib/tableQuery.js:
                     the invoice list (GET /api/carrier-invoices, changed in place, + /filter-options)
                     and the Exceptions tab (GET /exceptions/table + /exceptions/filter-options). The bare
                     GET /exceptions array is unchanged — it feeds the tab's count badge and other tests
  command-center.js  /api/milestones/overdue-summary, /api/exceptions/queue,
                     /api/command-center/carrier-scorecard, /api/command-center/transit-time-trend
                     — Command Center Quality & Exception Management (v0.77.0, Epic TKT-IBHB0K)
  shipment-ops.js    /api/shipments/:id/screening, cost-lines, milestones/:id, documents/:docId
                     (+ /download), services, services/:serviceId/loading-plan,
                     services/:serviceId/haulage (Merchant's Haulage per container — driver,
                     ID, truck plate, instructions, cost-line auto-creation; the run's stops and
                     times are routes/haulage-stops.js, the old waypoint routes are gone, §8.56)
                     — milestones/documents/haulage are all
                     nested under the owning shipment's :id (never a bare /api/milestones/:id
                     etc.) so every one of them inherits shipmentScopeParamCheck automatically;
                     a 2026-09-05 audit found and fixed 7 routes that predated this convention
                     (ARCHITECTURE.md audit log, TKT-19FU3B)
  finance.js         /api/margin/summary, /api/vat-liability/summary?dateFrom=&dateTo= (Reports ->
                     VAT Liability, finance-only) — output VAT from issued billing docs
                     (ISSUED_BILLING_DOC_SQL, counted per doc) minus input VAT from posted BUY
                     lines, bucketed standard/zero_rated/reverse_charge/exempt per legal entity
                     (branch via EMO office, else IMO). Unassigned (no branch) rows are visible
                     only to an unrestricted caller. Reverse-charge self-assessed VAT is NOT computed
  system.js          /api/health, /api/system-messages, /api/settings, /api/schedules/*
  export.js          /api/export/shipments.csv, /api/export/dashboard/xlsx,
                     /api/export/dashboard/template
  document-templates.js /api/document-templates/* (CRUD) + /api/document-templates/resolve
                     (cascading office+carrier lookup, mirrors milestone_templates' fallback
                     shape) — Document Template Editor (v0.90.0), BL01 pilot only
  loop-codes.js      /api/loop-codes/* (CRUD, rotation full-replace) + /api/loop-codes/resolve
                     (?code=, returns null rather than 404 on a miss) — Loop Codes MDM registry
                     (v0.90.1), backs the shipment header's clickable Loop field. Each rotation
                     port carries a real `direction` ('EB'|'WB', v0.91.5) — the PUT stores it and
                     concatenates Eastbound-then-Westbound into the flat `sequence_order`
  hs-codes.js        /api/hs-codes/* (CRUD, admin+operator writes, 6-digit code / 2-digit chapter
                     validated) + /search (typeahead) + /eu-lookup (live, never-persisted proxy to
                     tariffnumber.com's free V1 cnSuggest endpoint — its terms forbid storing or
                     caching, so the result is only ever passed through) — HS Codes MDM (v0.91.5)
  charge-default-setups.js /api/charge-default-setups/* (CRUD, trade_manager+ writes) — Charge
                     Defaults (v0.91.8, Master Data → Finance): a setup scopes by optional
                     Principal/Movement Type + a Location dimension (Global, or exactly one of
                     Region/Country/Location per side, validated server-side). validateLines()
                     takes charge names from the Charge Codes list (K1, §8.70) and a non-negative amount
  gl-account-mappings.js /api/gl-account-mappings/* (CRUD, trade_manager+ writes) — GL Export
                     (v0.91.9, Master Data → Finance): Charge Code + Type (BUY/SELL) -> GL Account,
                     UNIQUE(charge_code, type) since the same code posts to a different account per
                     direction. The 3 standing control accounts (AR/AP/Unmapped) are NOT here —
                     they ride the generic GET/PUT /api/settings as gl_control_account_ar/ap/unmapped
  gl-export.js       POST /api/gl-export/run (admin/operator), GET /api/gl-export/batches — GL
                     Export's run + history routes (v0.91.9, Financials -> GL Export); the actual
                     matching/CSV-building logic lives in lib/gl-export.js, this file is thin
  fx-revaluation.js  GET /api/fx-revaluation/summary (finance-only gate, own inline check — not
                     requireRole, since it also admits a plain canViewFinance user) — FX
                     Revaluation (v0.91.9, Reports -> FX Revaluation tab). Unrealized: confirmed
                     unpaid non-USD invoices, booked value (costLineEffectiveUsd) vs. toUsd() at
                     today's live rate. A part-paid one (paid_amount_original below its gross) is
                     split: the paid share realized against its own share of the booking, the
                     rest still unrealized (TKT-SQVGJ2 audit). Realized: paid invoices with paid_amount_original set (see
                     shipment-ops.js's mark-paid below), booked vs. paid_amount (already the USD
                     equivalent by construction). Both loops skip a doc whose source cost lines
                     can no longer be resolved (e.g. its shipment was since deleted) — a real bug,
                     initially only guarded on the unrealized side, found by live verification
  customer-statements.js /api/customer-statements/* — Consolidated Statement Billing (v0.91.9,
                     Financials -> Statements): one billing document spanning several shipments
                     for the same customer. GET .../eligible-lines is registered BEFORE the
                     GET .../:id route (a real route-ordering bug this feature's own test suite
                     caught — :id would otherwise swallow "eligible-lines" as an id). Eligibility
                     excludes a SELL line already on a confirmed FR01/FR02/CN01
                     (source_cost_line_ids) or already sitting on another non-voided statement; a
                     voided statement's lines return to the pool. Same credit-hold/over-limit gate
                     every other billing path enforces, no override path yet (unlike the
                     per-shipment credit_overrides flow). Only a draft can be voided — reversing a
                     CONFIRMED statement (across several shipments at once) isn't built
  booking-escalations.js /api/shipments/:id/escalation(s), /api/escalations/:id/(actions|book),
                     /api/escalations/mine (the bell), /api/escalations/no-answer-sweep + its 5-minute
                     timer — booking escalations, handled in the shipment (Epic TKT-ASIYFL, ARCHITECTURE.md
                     §8.36). Routes only: the rules are lib/booking-escalations.js
  lane-steering.js   /api/lane-steerings (CRUD; ONLY admin + trade_manager write) — Master Data
                     → Lane Steering, the carrier order per trade lane (+ a note on the line; each option
                     listed with the space configurations on its contract). Exposes ctx.steeringFor
  master-bl.js       The carrier's Master B/L (§8.42): applyTransportDocumentState (ctx), GET …/master-bl (+ comparison
                     with what was sent, compareDraft), POST …/approve, …/refresh, the 15-min poll, master_bl_draft tasks;
                     amendments of the issued B/L (§8.43): GET …/amendment-preview, POST …/amend, …/amendment/cancel
  vessel-schedules.js POST /api/shipments/:id/vessel-times/sync ("Check vessel times", OVS 3.0), hourly sweep (own
                     integrations only), POST /api/vessel-times/sync-sweep
  arrival-notices.js The Arrival Notice page's routes (§8.43): GET …/arrival-notice, POST …/refresh, …/free-time, …/accruals; GET/POST
                     …/arrival-notice/release-request (the import agent's Import desk, from the import office, §8.77)
  where-to-book.js   GET /api/where-to-book (?shipmentId= or typed values, ?containers=40HC,20DC-DG,40RF-NOR for the price), GET
                     /api/shipments/:id/space-check (S7: over its space and overbooking now? Send warns) and GET /api/reports/steering
                     — Where to book (§8.39, §8.72). Routes only: the rules are lib/where-to-book.js. Also Dashboard → Steering's
                     views (§8.73): GET /api/reports/steering/unsteered, /customers, /carriers (the report's params) and PUT
                     /api/reports/steering/thresholds (admin + trade_manager); rules in lib/steering-dashboard.js
  reason-codes.js    /api/reason-codes (?function=steer_against|steer_without|space_skip, ?all=1), /functions; admin + trade_manager
                     write — Master Data → Reason Codes (TKT-JD3KC8, §8.72). Rules in lib/reason-codes.js
  validation-issues.js GET /api/validation-issues/mine (the bell's "Needs a fix"), GET /api/shipments/:id/validation-issues, POST
                     /api/validation-issues/sweep (admins: the hourly re-check now) — dependants, validation phase 5 (§8.74).
                     Routes only: the rules are lib/validation/issues.js
  spot-offers.js     /api/spot-offers (CRUD), /api/quotes/:id/spot-offer and /api/shipments/:id/spot-offer
                     (read, attach { offerId }, remove, …/cancellation-fee), /api/spot-offers/from-carrier
                     (GET the carrier's live offers, POST take one) — SPOT rates (§8.38). Routes only: the
                     rules are lib/spot-offers.js
  margin-rules.js    /api/margin-rules (CRUD; ONLY admin + trade_manager write), /resolve, and
                     /api/quotes/:id/margin — SPOT rates phase 4. Exposes ctx.marginRuleFor, ctx.quoteMargin
  haulage-stops.js   GET …/services/:serviceId/haulage-plan, POST …/haulage-stops (+ /usual, /order before /:stopId), PUT/DELETE
                     …/haulage-stops/:stopId, PUT …/haulage-times/:containerId/:stopId, POST …/haulage/:containerId/own-stops —
                     Pickup/Delivery stops (§8.56); every write answers with the whole plan. Rules in lib/haulage-stops.js
  facilities.js      /api/facilities (+ /status, /import-smdg before /:id) — Master Data → Facilities (§8.56); admin imports,
                     admin/operator add depots. Rules in lib/facilities.js
  shipment-split.js  GET/POST /api/shipments/:id/split, GET/POST /api/shipments/:id/put-back, GET /api/shipments/:id/parts (§8.67);
                     routes only, rules in lib/shipment-split.js
  booking-notices.js GET/PUT /api/offices/:id/booking-notices (admins: the office's switch), GET/POST/DELETE
                     /api/shipments/:id/notify-recipients(/:recipientId) (the export side) — e-mails when the carrier answers a
                     booking (C2, §8.68); routes only, rules in lib/booking-notices.js
  shipment-copy.js   GET/POST /api/shipments/:id/copy — copying a shipment (C3, §8.69); routes only, rules in lib/shipment-copy.js
  charge-code-list.js /api/charge-codes (the list, everyone reads; admin + trade_manager write), /names-to-correct (+ /shipments?name=,
                     admin/trade_manager/operator) — the Charge Codes list (K1, §8.70). NOT routes/charge-codes.js (the automated charge
                     definitions and charge sides). The line correction is PUT …/cost-lines/:id/charge-code in shipment-ops.js
  shipment-transfer.js GET/POST /api/shipments/:id/qa-export (what goes in / the file), GET /api/shipment-import/status,
                     POST /api/shipment-import/preview and /api/shipment-import — a shipment as one JSON file for QA,
                     imported into a test system as an IMPORTED shipment (§8.50). Admins only; rules in lib/shipment-transfer.js
  carrier-extensions.js GET/PUT /api/shipments/:id/carrier-extensions — a carrier's own booking fields beside the DCSA booking
                     (§8.60): the connector's extension, its schema, the booking's and each container's values; edited like the
                     booking's other fields (officeSplit.mayEdit). Rules in lib/carrier-integrations/extensions.js
  cma-simulator.js   The demo CMA CGM's /cma-sim API (lib/cma-simulator) + Test Tools: /api/test-tools/cma-sim/status, connect (admin),
                     bookings, bookings/:ref/confirm|cancel (polled at once), next-answer (incl. TIMEOUT, 503) (§8.60, §8.62)
  carrier-connections.js Carrier connection errors (§8.62): GET /api/shipments/:id/carrier-connection?area=booking|si|vgm (the open
                     failure, brief), /api/carrier-connection-health (+ /:key/check, /alerts: admins), /api/carrier-call-errors
                     (?ref= one record live or archived, with its log line; ?limit=; /codes), POST /api/archive/carrier-call-errors/run.
                     Not under /api/carrier-connections/ (that path is how a carrier is connected). Rules in lib/carrier-connections.js
lib/
  shipment-transfer.js  The QA export / import (§8.50), built once as ctx.shipmentTransfer: contents, exportShipment (the
                     file: report, summary, raw rows of PARTS, references, files), plan (what an import finds here),
                     importShipment (new ids, every reference rewritten, one transaction), importAllowed
  payment-terms.js   The office split's rules (§8.52): CATEGORIES (the 7 DCSA payment-term groups), DEFAULTS per Incoterm,
                     categoryOf/sideOfLine, termsOf (saved; else the freight from Freight Terms and the rest from the Incoterm, D1), freightTermOf / freightTermsValue / incotermFreightTerms / followFreightTerms (Freight Terms: the one reader, the three values, following the Incoterm until picked; audit TKT-T3QZ6Z), officeIdOf/officeKeysOf (office KEYS: export,
                     import, billing, controlling, office:<id>), billedPartyOf, lineSplit, dcsaPaymentTerms. Pure. Identical copy
                     src/utils/paymentTerms.js, checked by src/utils/paymentTerms.parity.test.js
  office-split.js    The office split on rows (§8.52), built once as ctx.officeSplit: view/save (GET/PUT …/payment-terms,
                     routes/payment-terms.js), activate (the booking request), splitOfLineRows, entityOfLines (the reports),
                     mayEdit (canActAs occ_bk), billingOfficeFor, syncFreightTerms, markFor/syncLineMarks (each line's
                     Prepaid/Collect = its category's term once split)
  haulage-stops.js   Haulage stops on a Pickup or Delivery service (§8.56), built once as ctx.haulage: planFor (the page's and
                     PU01/DL01's whole plan: stops, times per container, actuals from container events, checks, closing
                     times, trucker, office), addStop/updateStop/removeStop/reorder, setTimes, setOwnStops, addUsualStops,
                     fillCutOffs (decision E, called where routes/edi.js keeps a confirmation), syncTruckerParty /
                     syncVendorFromParty (decision C), migrateLegacyWaypoints (startup). Pure exports for tests: checksFor,
                     legacyToStops, limitOf, judge
  service-types.js   SERVICE_TYPE_SIDES + sideProblem(side, type): Pickup/Loading/VGM Export only, Delivery/Unloading Import
                     only; refused on service POST/PATCH (audit A6). = src/shipmentServicePages.js's list (parity test)
  facilities.js      Master Data → Facilities (§8.56), built once as ctx.facilities: SMDG terminals imported at run time
                     (importSmdg: fetched or an uploaded CSV; adds/updates, never deletes; never committed: no licence),
                     depots by hand, list/status/create/update/remove; firstStartImport (§8.57: downloaded once after
                     listen() until one import succeeded, retried 1 h, 2 h … ≤ 24 h; REFERENCE_DOWNLOADS=off skips it).
                     parseSmdg reads ISO dates and a spreadsheet re-save (M/D/Y or D/M/Y, told by the file's own
                     dates; ambiguous or mixed → left empty, counted in `dates.unreadable`; 2026-11-22). Such a re-save
                     also drops leading zeros: importSmdg answers `leadingZeros` { spreadsheet, digitCodes, kept } and
                     keeps an existing terminal for a digit-only code equal to its code without zeros (`zeroTwinOf`,
                     same port; CNWEI 1 = 00001) instead of adding a duplicate (2026-11-23).
                     Pure exports: parseCsv, parseSmdg, firstStartSkipped, retryHours
  reference-data.js  Reference data the server loads itself (§8.57, 2026-11-22), built once in server.js (ctx.referenceData):
                     load({ mode: 'auto' | 'full', vessels }) over the datasets trade-lanes, countries, country-trade-lanes,
                     ports, regions, carriers, commodities, hs-codes, vessels (mock: outside production only), each recorded
                     in reference_data_loads (version + keys); status() for GET /api/reference-data. Pure exports: parsePorts,
                     parseCarriers, regionsOf, planLoad (first = all, unchanged = none, changed = only keys new to the file)
  booking-request-options.js  The booking request's transport document and loading (§8.58, TKT-JV1SF2 point 5): optionsOf /
                     normalize (PUT changes only the fields it carries) / isEmpty / dcsaFields (only what is stated is sent:
                     transportDocumentTypeCode, requestedNumberOfTransportDocuments, placeOfBLIssue, isPartialLoadAllowed,
                     customsReferences), kept in shipments.booking_request_options. Pure
  reefer-settings.js A reefer's settings beyond its set point (§8.59 fifth round, F4), kept in containers.reefer_settings: humidity, air
                     exchange (MQH/FQH), O₂/CO₂, six settings to tick (sent only when ticked). dcsaFields(stored, setPoint, { standard })
                     → ActiveReeferSettings, null without a set point (Booking 2.0.4 requires it; needsSetPoint makes the booking refuse);
                     standard "ebl" leaves out genset and pre-cooling (eBL 3.0 has neither). lineKey splits equipment lines. Pure;
                     identical copy src/utils/reeferSettings.js (reeferSettings.parity.test.js)
  dangerous-goods.js A DG container's DCSA facts (§8.59, TKT-L1QKHY), kept in containers.dg_details: the nine yes/no facts Booking 2.0
                     requires (null = not stated; the booking is refused until all are), packing group, flash point, EmS,
                     subsidiary risks, technical name, approval. detailsOf / normalize (a save changes only what it carries) /
                     missingFacts / warnings (never a refusal) / dcsaFields / summary. Pure
  sea-route.js       seaRoute(legs, shipment) / seaRouteFor(query, shipment) → { pol, pod, firstVessel } (§8.59): the first SEA leg's
                     POL, the last SEA leg's POD, the first sea-going vessel. shipments.pol/pod are the route's first and last
                     leg and shipments.vessel the MAIN leg's: every carrier message, House B/L and printed port reads this
  dcsa/parties.js    dcsaPartyCodes(identifiers, countryIso2) → { identifyingCodes, taxLegalReferences } from customer_identifiers
                     (LEI/DUNS/FMC/DID, eBL platforms, VAT/EORI/TIN/EIN/GST/CNPJ/USCI); the booking's parties and the House B/L
  booking-doors.js   The carrier's haulage at a door in the DCSA booking (§8.55): doorLegs (a Carrier's Haulage Pick-up from a
                     Door or GPS point, or Delivery to one: the only Store Door), doorPoint, dcsaAddress, addressGaps, doorContact, doorLocation,
                     localDateTime, positioningTimes (the Loading plan's earliest time per equipment line). Pure; read by
                     routes/edi.js dcsaBookingExtras
  carrier-offices.js Carrier offices (§8.53), built once as ctx.carrierOffices: the carrier's profile (offices at any UN/LOCODE,
                     coverage port|country × export|import × booking|import|billing — a port beats its country, our account
                     numbers per legal entity), candidatesFor (port, country, then linked ports; two → a person picks),
                     determine/refresh (a shipment's copy, picked again only when its carrier or a sea port changes), pick,
                     effective (the billing fallback), view, forBooking (carrierBookingOffice at its own location, its contact the
                     Bookings desk, identifyingCodes ZZZ, payableAt), capabilityGaps, issuerDefault (Freight Audit), migrateFromCarrierAgents.
                     Line agents (§8.77): each office is one agency's profile for one carrier, with tax_number and desks; lineAgents (the
                     list, sameCompany by tax number), lineAgent (the profile, coverage, history), agentDesk(officeId, desk), setBookByEmail
  line-agent-desks.js A line agent's desks (§8.77, pure): DESKS (Bookings, Documentation & B/L, Import & release, Equipment & D&D, Accounts,
                     General), cleanDesks / parseDesks, deskFor (General when the desk has no e-mail), bookingContact (DCSA), SEND_DESK
                     (what each e-mail goes to), taxKey. Identical copy src/utils/lineAgentDesks.js (lineAgentDesks.parity.test.js)
  agent-mail.js      E-mails to a line agent's desk (§8.77): send({ officeId, to, cc, subject, text }) from one of our offices' mailboxes,
                     the addresses checked; Freight Audit's dispute and the Arrival Notice's release request
  test-tools-scope.js  Test Tools' demo-carrier lists filtered by the user's shipment access (audit R6, TKT-58E1KT, §8.44):
                     createTestToolsScope({ query, mapShipment, applyShipmentAccessFilter }) → visibleIds, byShipment,
                     byReference (a carrier reference looked up to its shipment), eventBooking, eventContainer; used by
                     routes/dcsa-simulator.js, ebl.js and cma-simulator.js. A new Test Tools list goes through it
  shipment-split.js  Splitting a shipment (C1, §8.67), built once as ctx.shipmentSplit: options (the dialog's answer), split
                     (POST …/split: the containers move to a new linked shipment), partsOf, locksOf (event / VGM sent / SI or
                     House B/L out), copyRow + NOT_COPIED (the shipments columns a copy leaves out; C3 reuses them); putting
                     a part back: putBackOptions, putBack, onCarrierState (called last in applyCarrierState), openPutBackOf
  booking-notices.js E-mails when the carrier answers a booking (C2, §8.68), built once as ctx.bookingNotices: EVENTS (seven
                     answers; changed_after_confirming is OPT_IN: never in DEFAULT_KEYS / the stored ''), eventOf (which answer a carrier message is; pure), onCarrierAnswer (called last in
                     applyCarrierState, not awaited: the export office's switch, the shipment's addresses, once per message
                     via booking_notices, the BC01 generated + saved + attached on a confirmation, Cc the requester),
                     generateBc01, compose, recipientsView / addRecipient / removeRecipient, officeView / setOffice
  shipment-copy.js   Copying a shipment (C3, §8.69), built once as ctx.shipmentCopy: options (the dialog's seven groups, locked or
                     optional, the contract's state), copy (1–10 copies: the shipments row through ctx.shipmentSplit.copyRow minus
                     NOT_COPIED + COPY_SKIP, parties, side offices, notify addresses, legs without vessel/dates; containers minus
                     CONTAINER_SKIP with their packing list; services as Requested with their shared stops)
  space-plan.js      A space configuration's space (TKT-PH7H6Y, §8.71), the ONE reader: weekPlan (the ISO-week planner: spread
                     evenly or the same every week, typed weeks, cap = confirmed + overbooking, over), overbookTeu, spaceOf
                     (config, monday), periodSpaceOf, spaceOverRange, overbookRoomOf, spaceLabel. Pure; identical copy
                     src/utils/spacePlan.js (spacePlan.parity.test.js)
  charge-codes.js    The Charge Codes list (K1, §8.70), built once as ctx.chargeCodes: index (cached; refills ctx.SERVICE_CODE_MAP: code,
                     alias or name → the name), seed (22 codes, once, on an empty table), list/create/update/remove, namesToCorrect,
                     shipmentsWith, checkTyped (what a person typed: a listed name or a refusal with suggest), fromCarrierCode (an
                     automatic path: unknown → Other), offList, suggestFor (THC by side). Pure exports: indexOf, isListed, checkTyped,
                     fromCarrierCode, suggestFor, describe, needNames. Identical copy of the pure part: src/utils/chargeCodes.js
                     (chargeCodes.parity.test.js)
  documents/booking-confirmation.js  The server's copy of the browser's BC01 builder (buildBookingConfirmationHtml + its helpers),
                     for lib/booking-notices.js; src/utils/bookingConfirmation.parity.test.js keeps the two equal
  contract-removed.js  Why a contract came off (validation phase 2b, §8.64): nextContractRemoved(before row, after { contractId,
                     contractType }, why) → the JSON to store in shipments.contract_removed, null (settled: a contract, SPOT or
                     Customer Own) or undefined (unchanged); REASONS route | dates | carrier | edit. Pure
  incoterm-principal.js  The principal an incoterm implies (§8.51): payerOf (C/D → Shipper, E/F → Consignee), impliedPrincipal,
                     follows (empty or implied; a name with no id is someone's choice), followPrincipal(before, after). Used by
                     POST/PUT /api/shipments and quote conversion. Identical copy src/utils/incotermPrincipal.js (+ the screens'
                     withFollowedPrincipal / principalHintText), checked by src/utils/incotermPrincipal.parity.test.js
  imported-shipment-context.js  AsyncLocalStorage for a request about an imported shipment (server.js shipmentImportGuard):
                     carrierIntegrationFor finds no connection and sendViaOffice refuses inside it; importedSendError
  route-rules.js        The route rules the server enforces (2026-11-06, the user's "non-negotiable" rules):
                        routeProblems(legs) → order (PKU, SEA, DEL; MH before CH on a pick-up, CH before MH on a
                        delivery; at most one CH per side), dates, handover (the legs meet) and carrier (a SEA leg with a
                        vessel or voyage names its carrier; the last two since validation phase 2c, 2026-12-04);
                        routeVerdict (the save rule on every leg write, DELETE included); refusal(problems, { fixFirst }) →
                        { error, code: ROUTE_RULES, problems, help }. Mirrors src/utils/legChain.js; legChain.parity.test.js
                        keeps them equal.
  validation/shipment.js  The shipment's rules on every path (validation phase 2a, §8.64): shipmentProblems (pure, the
                        caller looks up the offices with officesOf), saveVerdict (a fix always goes through), refusal (the
                        400 body), fromRow. One file per record type as the phases go on (lib/validation/<record>.js)
  validation/schedule.js  A saved sailing's dates (phase 2c, L4): scheduleProblems({ etd, eta, legs }), refusal; the three
                        schedule save routes (a shipment's sailing, its edit, the Schedule Generator's template)
  validation/check.js    Re-check on open (phase 4): shipmentCheck({ shipment, offices, legs, sailing }) → the save rules over the saved
                        shipment, its route and its current sailing, each problem with field and page (GET /api/shipments/:id/check).
                        Its loader is ctx.shipmentProblems(id) (routes/shipment-ops.js), shared with phase 5
  validation/issues.js   Dependants (phase 5, TKT-YQA22N, §8.74), built once as ctx.validationIssues: a shipment's problems kept in
                        validation_issues with their cause (sync raises/clears), recheck, one background queue (recheckLater,
                        syncLater, dependantsChanged(kind, key, cause), afterSave: a server.js middleware on every successful write
                        under /api/shipments/:id), the hourly sweep (its first run and the first after RULES_VERSION changes = the
                        baseline, kept out of the bell; sweepNow = the admins' run, on the queue), stop + drain (gracefulShutdown
                        waits for it before the database closes), openFor, forUser (the bell: SQL on cause_kind)
  validation/dependencies.js  What a shipment relies on, one map: office, charge_code, carrier_times, contract, customer → the rules
                        each can break and the open shipments relying on it (dependantsOf)
  validation/cost-lines.js  Charges off the Charge Codes list (K1, §8.70): costLineProblems(lines, idx) → one problem per page,
                        rule charge-off-list: buy lines on Cost Entry (field costLines), sell lines on Invoice Entry (invoiceLines)
  validation/documents.js What a document needs before it is generated (phase 2e, D1): missingDocRequirements = the Documents
                        page's getMissingDocRequirements (docRequirements.parity.test.js), refusal; checked by POST
                        …/documents/generate (a templated House B/L skips it, ctx.resolveDocumentTemplate)
  office-resolution.js  EMO/IMO auto-resolution (2026-11-06): resolveManagingOffice({ offices, dept, port,
                     prefer, countryNames }) / resolveManagingOffices({ pol, pod, … }) — an active office of the
                     department at the port, else in its country; a preferred office only breaks a tie; status
                     wait/none/auto/several + fitIds + reason. Pure. Loaded by ctx.resolveShipmentOffices
                     (routes/offices.js), behind GET /api/offices/resolve, POST /api/shipments and quote conversion
  spot-offers.js     SPOT rates (§8.38), built once as ctx.spotOffers: validate, create/update/remove,
                     attachToQuote/attachToShipment (BUY lines source 'spot_offer'), attachOnConversion
                     (routes/quotes.js), quotationReferenceFor + bookingCheck + markBooked (routes/edi.js
                     booking request), cancellationFee + accrueCancellationFee (applyCarrierState),
                     releaseIfStale (the escalation's rebook)
  dcsa-simulator/spot-desk.js  The demo carrier's spot desk (§8.38 phase 2): one priced, all-in offer per
                     departure of ctx.carrierSailings (table dcsa_sim_spot_offers), served at /dcsa-sim/spot/…;
                     a booking quoting one is confirmed with its DCSA charges
  carrier-integrations/demo-spot-v1.js  The spot-rates adapter for the demo carrier (getSpotOffers,
                     getSpotOffer) — the shape a real carrier's spot adapter implements
  carrier-integrations/dcsa-http.js  dcsaCall(config, method, path, { body, query, expect, spec }) — the one
                     HTTP path to a carrier's DCSA API: validateOutbound before sending, API-Version header,
                     the answer validated for GETs (§8.41). Every DCSA adapter call goes through it
  carrier-integrations/dcsa-ebl-v3.js  DCSA Shipping Instructions 3.0 (§8.41): build / submit / update / get,
                     the notification parser. Merged into the dcsa-bkg-v2 adapter in server.js
  carrier-integrations/dcsa-vgm-v1.js  DCSA VGM 1.0 (§8.41): one declaration per container
                     (declarationReference CD-VGM-<container id>), retraction, vgmProblems, sendVgmDeclarations
  carrier-integrations/dcsa-ovs-v3.js  DCSA Operational Vessel Schedules 3.0 (§8.42): getServiceSchedules,
                     vesselTimesFrom (best-known departure/arrival of a vessel+voyage at the leg's ports)
  carrier-integrations/dcsa-an-v1.js  DCSA Arrival Notice 1.0 (§8.43): getArrivalNotices (GET by B/L numbers)
  carrier-integrations/auth.js  How CargoDesk signs in to a carrier (§8.60, R1): configOf(row) — the ONE place a connection's config is
                     built; authHeaders(config, { scope, apiKey }): a fixed header, or OAuth2 client credentials (token kept per
                     connection and scope until it expires), or the API key; forgetTokens on save/delete
  carrier-integrations/extensions.js  Carrier extensions (§8.60): registerExtension (name <carrier>.<api>.v<N>, closed schemas only),
                     validatePart (a field it doesn't define is refused), parseStored / withPart / compact
  carrier-integrations/cmacgm/  The CMA CGM connector, adapter cmacgm-bookingrequest-v1 (§8.60): extension.js (cmacgm.bookingrequest.v1),
                     mapper.js (DCSA 2.0.4 + extension → CMA Booking Request 1.12.0, CMA's rules, warnings for what it can't take;
                     pure), schema.js (our closed schema of CMA's request; CMA's spec is not in the repo: no licence), client.js
                     (CMA's APIs and the cached look-ups), status.js (CMA's shipment → DCSA states and a confirmed booking; pure),
                     index.js (prepareBooking, create/update/cancel, getBookingStatus by poll)
  cma-simulator/     The demo CMA CGM (§8.60): token service, booking requests, shipment API, reference lists; CMA's rules checked
                     on its own; confirm / cancel / setNextAnswer for Test Tools and tests
  carrier-integrations/call-errors.js  What went wrong in a carrier call (§8.62, pure): failureOf → { code (CARRIER-TIMEOUT |
                     -UNREACHABLE | -AUTH | -REFUSED | -DOWN | -BAD-ANSWER), received yes|no|maybe, httpStatus, words, networkCode },
                     attached as `failure` by dcsa-http.js, cmacgm/client.js and auth.js; newReference (CE-XXXXXX); describe (what the
                     user is told); logLine (the server log line, reference first); callTimeoutMs (CARRIER_CALL_TIMEOUT_MS, 15 s)
  carrier-connections.js  Carrier connection errors and health (§8.62), built once as ctx.carrierConnections: failed / worked (every
                     carrier call reports here), openFor, lookup (live or archive), recent, health, check (sign in + a booking that
                     can't exist), alerts, archiveOld, start (idle check every 30 min, the archive move daily)
  archive.js         The archive database (§8.62): ARCHIVE_DATABASE_URL or pglite in pgdata-archive/ (same lock as lib/db.js; closed
                     in gracefulShutdown); archived_records append-only: put, get, find, ids, move (copy, read back, then delete; a record's age is its `ageColumn` when
                     given, else its created column: carrier failures age by `last_try_at`).
                     Records archived after 90 days are kept forever (the user's rule); only carrier_call_errors so far
  arrival-notices.js The carrier's Arrival Notice (§8.43), built once as ctx.arrivalNotices: receive / apply (versions,
                     ETA via applyVesselTime, free days filled where empty), view, settleFreeTime, addAccruals
  port-calls.js      Port Call 2.0 (§8.43), built once as ctx.portCalls: receive (BERTH ARRI/DEPA → leg times; push only)
  track-trace.js     Track & Trace 3.0 into CargoDesk (§8.42), built once as ctx.trackTrace: applyEvents (pull and
                     push alike: carrier_events by eventID with eventUpdatedDateTime ordering, corrections,
                     retractions that undo, container events, leg times, milestones), applyVesselTime, receive
                     (push routing), SEA_LEG (the strict sea-leg test — use it, not `leg_type='SEA' OR mot='SEA'`)
  milestone-events.js Milestones completed by DCSA events (§8.42), built once as ctx.milestoneEvents: onEvent
                     (shipmentId, { eventType, code, classifier, documentType, unLocationCode, emptyIndicator, scope,
                     strictPlace }); cleanMatchers (template dcsaEvents); dcsaEventsOf (the mapper's labels)
  dcsa-simulator/transport-documents.js, track-trace.js, vessel-schedules.js  The demo carrier's Master B/L
                     (draft/issue/surrender/void), Track & Trace (GET /events, pushes POST /events) and OVS (§8.42);
                     amendments (PUT/GET/DELETE …/amendment, §8.43)
  dcsa-simulator/arrival-notices.js  The demo carrier's Arrival Notices (publish/announce, GET /arrival-notices) and
                     berth calls as Port Call events (§8.43)
  where-to-book.js   Where to book (§8.39, §8.72), built once as ctx.whereToBook: whereToBook(input) / forShipment(row)
                     = the Lane Steering line, each option available / overbooking / full / unpriced / skipped with the space
                     behind it, its price for the shipment's containers and its routingId, the pick (S6: real space first, then
                     an overbooking, never unpriced) and bestRank; recordVerdict(shipmentId) works out and saves shipments.steering_*
                     (verdict "unsteered" when steering_mode is; called from shipment create/update, quote conversion, the
                     escalation rebook, the loop check); priceForShipment(row, contractId, routingId) = a contract's price for a
                     saved shipment's containers (Dashboard → Unsteered bookings' buy against the pick)
  steering-dashboard.js Dashboard → Steering's views (phase 3 of TKT-DSWSBQ, §8.73), built once as ctx.steeringDashboard: unsteered (D4,
                     by contract, beside its configuration, the reasons listed, buy vs the pick), customers (D5/D6: space held vs used,
                     bookings, followed, unsteered, cancelled, rejected, weekly plan, the split, a 6-week trend; amber thresholds =
                     app settings dashboard_low_use_pct / dashboard_cancel_pct), carriers (D2: steered / unsteered / spot / own, and
                     one row per contract of what the carrier counts: its configurations' steered figures + the unsteered and the
                     Central bookings on none of them, "outside your space", in their dates; audit of 0.91.24 A1), saveThresholds.
                     Space from ctx.spaceConfigsIn (routes/allocations.js: the Contract Consumption rule over a date range, per-week
                     figures for a trend). Pure: unsteeredView, customerView, carrierView, kindOf, trendMondaysOf, thresholdsOf
  steering-booking.js A booking through Where to book or the contract search (§8.72), built once as ctx.steeringBooking: check(row, body)
                     when the save carries bookedFrom (the price: 400 CONTRACT_UNPRICED; a reason code: 400 REASON_REQUIRED; past
                     the space and overbooking: 409 OVERAGE unless overageAcknowledged; unsteered: no space configuration) and
                     logEvents (BOOKED_INTO_OVERBOOKING, SPACE_OVERAGE). Called by POST/PUT /api/shipments
  contract-price.js  A contract's price for a shipment's own containers (S10–S10e, §8.72; pure): priceFor (per type, flat ocean
                     freight for every type, applies_to reefer/dg, reefer at its dry type + reefer rows, NOR dry, per B/L, per
                     kg/cbm, validity on the ETD, the booked routing; USD through ctx.usdConverter) → { totalUsd, lines, missing,
                     complete, types (each container type's ocean freight in USD: priceAs, count, oceanUsd, missing; the contract
                     lookup's Rates USD, §8.75) }, oceanRates (a contract's per-type ocean freight in USD on a routing and date; on
                     every /api/contracts/match result since 2026-12-21), blockMessage, containersFromParam (= src/utils/steeringBooking.js containersParam)
  reason-codes.js    Reason codes (TKT-JD3KC8, §8.72), built once as ctx.reasonCodes: FUNCTIONS (steer_against, steer_without,
                     space_skip), seed (ten, once, on an empty table), list/create/update/remove (in use → switch off; rows carry `active`, PUT takes `active` or `retired`; lastOfKind: the last active code of a function stays on, 409, §8.76), check(fn, code,
                     note) → { code, label, text } or { error }
  iso-week.js        ISO weeks for weekly space (§8.39): mondayOf, isoWeekNumber, mondaysBetween,
                     spaceDateOf (ETD, else cargo-ready date). Mirrored in src/utils/isoWeek.js — change both
  mainLeg.js         The main vessel (§8.37): mainLegIndex(legs) = the sea leg with the longest transit
                     (earlier on a tie), legDays, withMainVessel(sailing). Mirrored in
                     src/utils/mainLeg.js (+ legRoles) — change both
  carrier-confirmation.js Requested (A) vs Carrier (B) (§8.37): planLegs(dcsa), comparisonRows(request,
                     dcsa, { requestedEta }), confirmedSailing(dcsa). Pure; served by routes/edi.js
  booking-escalations.js Booking escalations' rules (§8.36), built once as ctx.bookingEscalations:
                     canActAs (who may act as which role on a shipment), create/act/book (the
                     escalation lifecycle; book and the no-answer switch share rebook), alternatives
                     (lane steering first, then the contract search), confirmationChanges (accepted
                     with changes), sweepNoAnswer/autoSwitch, onCarrierState (called last in
                     applyCarrierState) and bookingStateOf (the Shipments list's Booking column)
  charge-defaults.js applyChargeDefaults(shipmentId) — Charge Defaults' matching+apply engine
                     (v0.91.8), called once from the top of GET /api/shipments/:id/cost-lines.
                     Idempotent per shipment via an atomic INSERT ... ON CONFLICT DO NOTHING
                     RETURNING claim on shipment_charge_defaults_applied (not a plain SELECT-then-
                     INSERT check — closes a real concurrent-request race). Matches most-specific-
                     of-3-groups wins, ties broken by most-recently-updated; skips any type+
                     charge_code the shipment already has from any source (contract or manual).
                     Region resolves from port_locations.zone_code, NOT countries.region_code
                     (empty on all seeded countries — a real QA-found bug)
  gl-export.js       runGlExport({dateFrom, dateTo, user}) (v0.91.9) — SELL recognized on invoice
                     CONFIRM (shipment_documents, FR01/FR02/CN01 — no per-line "posted" concept
                     maps as naturally to revenue recognition); BUY recognized on cost-line POST
                     (no wrapping document at all). Marks every exported item
                     (gl_exported_at/gl_export_batch_id on shipment_documents/shipment_cost_lines)
                     so a re-run of the same date range only picks up what's new; one row per
                     run in gl_export_batches is the permanent audit trail. toCsv() output is a
                     plain generic journal-entry CSV, not a live push to any one accounting system
  tableQuery.js      Shared server-side table engine (v0.91.5) — applyColumnFilters / filterOptions /
                     applySearch / applySort / paginate over an already access-filtered row set.
                     Filter params arrive as REPEATED keys (`?status=Draft&status=Sent`), never
                     comma-joined (a customer name can contain a comma); a present-but-empty param
                     means "show nothing", an absent one means "no filter". Checklist options are
                     built from the WHOLE visible set, not the filtered page. A column getter may
                     return an ARRAY (a contract's several legs / container types): the row matches
                     when ANY value is selected and each value is its own checklist option. Also
                     exports blanksLast(get, { desc }) for sorters (blanks last in BOTH directions).
                     Used by routes/quotes.js, contracts.js, opportunities.js, customers.js and
                     carrier-invoices.js; routes/shipments.js still carries its own older inline
                     copy of this logic
  timezones.js       timezoneFor({unlocode, countryCode, latitude, longitude}) / zoneInfo(tz) — a
                     location's IANA zone: data/port-timezones.json first (every seaports.csv row, built by
                     scripts/build-port-timezones.js from exact borders via geo-tz — 74 MB, deliberately NOT
                     a dependency — kept to the country's own zones from tz zone.tab), else a coordinate
                     lookup (@photostructure/tz-lookup) kept to the country. Never store a DST flag or an
                     offset: zoneInfo works them out from the zone name. Identical copy in services/mdm/lib/
                     (+ its data/), checked by tests/timezones.test.js. server.js backfillPortTimezones
                     re-checks every location when the data files' hash changes (app_settings
                     port_timezones_version), else only fills empty zones. Replaced a one-zone-per-country
                     table + longitude bands (Chicago on New York time, Canaries on Madrid, India blank)
tests/helpers/
  offices.mjs        ensureOffices() for backend tests (v0.91.5) — returns the first active SE/SI
                     office, creating a fixed fixture office (FX-FXFIX-SE / FX-FXFIX-SI) only when a
                     department has none. A fresh CI database has NO offices, so any test that
                     creates a shipment must call this rather than hand-rolling an /api/offices lookup
  charge-codes.mjs   ensureChargeNames(token, names): adds to the Charge Codes list a name a test's cost lines need (K1: a line
                     named off the list is refused); use the list's names (Ocean Freight, not OFR) everywhere else
  fake-clock.cjs     FAKE_CLOCK_OFFSET_DAYS moves "now" for any process it is --require'd into (TKT-WZ9QM1): run the
                     server and the tests with it on a scratch database to find dates that will run into today
  contracts.mjs      ensureContract(token, { carrierCode, contractNumber, pol, pod }): the Active contract a test's Central
                     shipment needs (validation phase 2a), created once per carrier + number and reused; twin in
                     cypress/support/contracts.js
cypress/support/
  offices.js         Same ensureOffices() for Cypress specs — a separate implementation because the
                     runners differ (fetch vs cy.request); keep the two behaviorally identical
scripts/
  setup.js                         Optional since 2026-11-22 (npm run setup): boots the server once (schema +
                                   reference data, which the server loads itself) and shuts it down cleanly
                                   through /internal/dev/shutdown. No seed step any more
  import-mdm-data.js               npm run seed: lib/reference-data.js in mode 'full' — every missing row of
                                   data/ back (ports, carriers, countries + lanes from data/countries.json,
                                   regions, commodities, HS codes, vessels even in production), ports refreshed,
                                   empty transit days filled — must run with the server stopped (lib/db.js's
                                   pgdata/ lock refuses a second concurrent connection, 2026-09-04)
  build-dfs-html.cjs               Rebuilds documentation/cargodesk-dfs.html from DFS.md (run it after
                                   changing DFS.md): the page's shell kept, sections regenerated with
                                   marked, the DFDs rendered offline with mermaid in puppeteer's Chrome
  cypress-shards.cjs               Shares the Cypress specs between CI's parallel Cypress jobs (2026-12-21):
                                   `<job> <jobs>` = that job's specs for `cypress run --spec`, `--plan <jobs>`,
                                   `--update <log>…` refreshes cypress/spec-timings.json from Cypress's
                                   "Run Finished" table. Every spec in exactly one job, longest first into the
                                   lightest; a spec with no time counts as the median (tests/cypress-shards.test.js)
  export-sample-data.js            Dumps the live business tables (shipments/customers/contracts/
                                   tickets/...) to the committed db/cargodesk.sample-data.json —
                                   run to refresh the snapshot after adding more demo data (npm
                                   run export:sample-data). Excludes/scrubs anything not safe to
                                   publish: users and every user-keyed config table (no real
                                   accounts or password hashes — a fresh clone gets its own
                                   default-seeded admin instead), org_signing_certs (private key),
                                   live API keys inside app_settings, SMTP passwords, and the
                                   already-reference-seeded MDM tables (see import-mdm-data.js)
  import-sample-data.js            Counterpart to export-sample-data.js — loads that committed
                                   JSON into a fresh database so a new clone starts with populated
                                   demo data instead of an empty shell (npm run seed:sample-data).
                                   Idempotent (ON CONFLICT DO NOTHING), safe to run against a
                                   database that already has its own real data
  seed-contracts.js                Seeds sample carrier contracts (npm run seed:contracts)
  checkdb.js                       Dev utility — inspects DB schema and row counts (npm run checkdb)
  create-export-template.js        Generates exports/dashboard-template.xlsx (npm run export:template)
  migrate-contracts-to-service.js  One-time, admin-run migration of local contracts into the
                                   standalone Contract Management Service (npm run
                                   migrate:contracts-to-service) — never automatic, doesn't
                                   flip app_settings.contract_source itself
  migrate-mdm-to-service.js        Same shape, for the MDM Service (npm run
                                   migrate:mdm-to-service) — chunked (port_locations alone is
                                   14,000+ rows), idempotent via INSERT OR IGNORE against each
                                   table's own natural-key primary key
  migrate-sanctions-to-service.js  Same shape, for the Screening Service (npm run
                                   migrate:sanctions-to-service) — chunked at 2,000 rows,
                                   deliberately does NOT carry over sanctions_syncs (sync
                                   history); the service starts that fresh on its own first sync
  migrate-kanban-to-service.js     Same shape, for the Kanban/Testing Service (npm run
                                   migrate:kanban-to-service) — migrates all 7 owned tables
                                   (kb_projects/kb_versions/kb_columns/tickets/ticket_links/
                                   test_items/test_case_links) in one POST to that service's own
                                   /internal/kanban/bulk-import route, INSERT OR IGNORE keyed on
                                   each table's own original id
  migrate-customers-to-service.js  Same shape, for the Customer Service (npm run
                                   migrate:customers-to-service) — migrates all 4 owned tables
                                   (customers/customer_identifiers/customer_contacts/
                                   customer_screenings) in one POST to /internal/customers/
                                   bulk-import, INSERT OR IGNORE keyed on each table's own
                                   original id. Deliberately does not touch customer_documents
                                   (local-only, no cross-service blob storage) or customer_roles
                                   (confirmed dead, derived live from shipments elsewhere)
exports/
  dashboard-template.xlsx          Base XLSX template with named ranges for chart wiring
db/
  cargodesk.sample.db              Older SQLite copy of the reference data (ports/carriers/vessels/
                                   commodities/regions/trade lanes/countries — no business data).
                                   No longer read at run time (2026-11-22): data/countries.json was
                                   taken from it, and the Docker image no longer copies it.
                                   tests/mdm-reference-data.test.js still checks it
  cargodesk.sample-data.json       Committed demo business-data snapshot (shipments/customers/
                                   contracts/tickets/...) — loaded via `npm run seed:sample-data`
                                   (scripts/import-sample-data.js) so a fresh clone starts with
                                   realistic pre-existing data instead of an empty shell. No real
                                   user accounts/credentials/API keys/SMTP passwords — see
                                   scripts/export-sample-data.js's own exclude/scrub list.
src/
  App.jsx                          Root: routing, nav, state, theme toggle, auth guards, role switcher
                                   (2357 lines as of v0.87.0, down from 4678 — the document-action
                                   modals and shell components below were split out into their own
                                   files, TKT-MRFL3O)
  api.js                           All fetch wrappers (api.shipments, api.export, api.auth, api.users…).
                                   `tableQs(params)` (top of file, v0.91.5) serialises a table query
                                   into repeated-key params — array values become one key per item,
                                   an EMPTY array still emits the bare key (= "show nothing")
  hooks/
    useTableQuery.js               Shared table state engine (v0.91.5) — filters/sort/search/page in a
                                   ref+state pair, a stale-response guard (seq ref, so a slow older
                                   fetch can't overwrite a newer result), 300ms debounced search,
                                   checklist options fetched once and refreshed on reload().
                                   `filterKeys` should be a module-level array (the hook documents a
                                   stable identity as required; it feeds a useCallback dependency).
                                   Optional `paramKeys` (also module-level) are non-column scalar
                                   filters such as an "active as of" date — sent only when set,
                                   counted by hasFilters/canClear, reset by clear(), changed with
                                   setParam(key, value)
  tokens.js                        T object, theme colours, route-matching helpers
  toast.js                         Pub-sub toast emitter
  servicesBus.js                   Tiny pub-sub (same shape as toast.js) — ServicesPanel signals
                                   the shipment sidebar to refresh its Export/Import Services nav
  cargoValueBus.js                 Tiny pub-sub (same shape) — ShipmentContainersPage signals the
                                   persistent ShipmentHeaderBar to refetch its Cargo Value rollup
                                   right after a pack item is priced/repriced/deleted, since the
                                   header never remounts on navigation — Epic TKT-P3ASH1
  legsScheduleBus.js               Tiny pub-sub (same shape) — ShipmentSchedulesPage's staged-
                                   draft Save commit signals ShipmentHeaderBar/RouteSummaryBar
                                   (both self-fetch legs/schedules once per shipment.id) to
                                   refetch immediately, since neither remounts on a same-page
                                   commit — 2026-09-06 fix, found live on SHP-8C7JZW
  navigationGuard.js               The editor registry (validation phase 3, §8.64): registerEditor, runNavigationGuard, trackSave,
                                   hasUnsavedChanges; hooks/useUnsavedChanges.js joins an editor to it (+ revealElement)
  shipmentServicePages.js          SERVICE_TYPES catalog + per-service dedicated-page nav/routing
                                   config (side x type page keys/hashes/labels) — Epic TKT-TBS7QD
  shipmentNavSequence.js           The shipment sidebar's tree as data: DEFAULT_SIDEBAR_ORDER +
                                   saved override, which service rows show, Booking & Routing /
                                   Accounting children; shipmentNavSequence() flattens it into the
                                   » bar's stops, nextNavStop() picks the next (§8.45)
  version.js                       VERSION, CODENAME, CHANGELOG
  AuthContext.jsx                  createContext + useAuth hook — provides user, activeRole,
                                   canEdit, isAdmin, isViewer to all components
  pages/
    LoginPage.jsx                  Centered login form; calls api.auth.login → onLogin(token, user)
    ShipmentsPage.jsx              Shipment list + filters + CSV export + real sea-port POL/POD columns
                                   (seaPol/seaPod, resolved server-side — see Recent changes v0.30.0)
    ShipmentFormPage.jsx           New/edit shipment form. Exports LegsTable (shared with
                                   ShipmentSchedulesPage; variant="pill" there only: pill fields,
                                   hairline rows, the live Save checks row, LegChecks, 2026-11-06)
                                   and ContainerTypeField/deriveHaulageNeeds.
                                   Section order: Parties → Cargo (Commodity) → Offices → Transport &
                                   References (Route Legs, Sailing search) → Containers → Contract.
    ShipmentDetailPage.jsx         Overview page — heavily shrunk this session: just the View Only
                                   banner (conditional) + ServicesPanel now. Still hosts and EXPORTS
                                   most shared sub-components used by other promoted sub-pages though:
                                   ContainerForm (Identity/Cargo/Measurements/DG + Compliance & Cutoffs/
                                   Demurrage-Detention sections, v0.30.0), CommodityDisplay,
                                   MessagesDrawer, EdiMessagesDrawer, MilestonePanel, cost-line
                                   components (CostLineHistoryModal etc.), ScheduleHistoryPanel
                                   (forceOpen prop as of v0.30.0), PendingRevalidationModal,
                                   RouteSummaryBar, relTime/fmtDateTime/EVENT_CONFIG/getEventSummary
                                   (consumed by ShipmentHistoryPage.jsx).
    ShipmentConditionsPage.jsx     "Conditions" nav page (v0.30.0) — Contract Type/ID, Incoterm,
                                   Booking Ref, B/L Number, conditional Commodity/Declared Value/Notes.
                                   Promoted out of Overview's old Contract & References card+modal.
                                   Trade Horizon Next since 2026-12-04 (§8.65): Terms, Transport document,
                                   Cargo and places frames; Edit conditions is the page's one glowing action.
    ShipmentContainersPage.jsx     "Cargo" nav page — container CRUD table with a Compliance column
                                   (stacked VGM/CY/Free-Time badges, v0.30.0) and a dynamic 📋
                                   lifecycle-events tooltip.
    ShipmentPartiesPage.jsx        "Parties & Offices" nav page. Trade Horizon Next since 2026-12-04 (§8.65):
                                   PartiesOfficesPanel (ShipmentDetailPage.jsx: pill nav, Parties and Offices
                                   frames, Edit parties glows) + AdditionalPartiesPanel's frame.
    ShipmentSchedulesPage.jsx      "Contracts & Schedules" nav page — staged-draft model (PoC,
                                   2026-09-06): Route Legs (LegsTable in its draft mode, not live-
                                   CRUD — every edit/Add Sailing/Remove Leg is local-only) plus a
                                   "Save route" button (was "💾 Save") that validates (POL/POD/carrier per sea leg,
                                   contract-vs-route match) before an id-based diff commits
                                   everything in one pass; failures open a bulleted error modal
                                   with Discard as the only way past besides fixing them.
                                   navigationGuard.js blocks leaving with an invalid draft and
                                   auto-saves a valid one. Locking (read-only schedule-linked
                                   legs) is gone entirely — legs are always directly editable,
                                   Save's validation is the safety net instead. Change Contract
                                   stays its own immediate-commit modal, disabled while dirty. A
                                   contract that no longer fits the draft (contracts/match with the
                                   legs' carrier and haulage; stillOnContract in useContractMismatch.js,
                                   shared with the header) no longer blocks Save: the same dialog warns
                                   and "Save and remove the contract" clears it, after the route and
                                   before the sailing (no booking on it). A change LegsTable refuses
                                   (second CH on a side, ETA before ETD) opens that dialog too
                                   (LegsTable onRefuse; other pages keep the toast).
                                   Removing any leg of a multi-leg (TSP) sailing cascades to
                                   remove the whole staged sailing (handleDraftLegsChange).
                                   Contract attach/change, Schedule History (button + Modal).
                                   Layout since 2026-11-06 (Trade Horizon next, ARCHITECTURE.md
                                   §8.47): pill nav, route hero (globe + figures), Route legs card
                                   (View = rail; ✎ Edit route = LegsTable variant="pill"; opens on
                                   the table with no legs or a dirty draft; the dirty bar is its
                                   footer, "Save route"; an empty route opens with one blank leg;
                                   Add/Change Sailing and History sit under it), contract card (no
                                   charges: Cost Entry has them; with a Lane Steering line the
                                   steering block, each option with its space; else the space
                                   panel), carrier office tiles (§8.53, were the line agent tiles), sailing card
                                   (mockup 402fb5b5 v5–v9).
    schedules/                     That page's parts: SchedulesParts.jsx (PillNav, RouteHero,
                                   EmptyRouteHero, RouteRail, RouteCard, ContractCard, SpacePanel,
                                   SpaceFigures/spaceBuckets (total, used, pending = awaiting + not
                                   booked, remaining), SteeringBlock (Where to book's answer),
                                   SailingCard, CarrierOfficeTile, ContractRemovedBanner (why the contract came off, phase 2b);
                                   styles are functions), RouteGlobe.jsx
                                   (canvas dotted globe from port coordinates), usePorts.js (cached
                                   api.ports.get). Tests: SchedulesParts.test.jsx.
    ShipmentMilestonesPage.jsx     "Milestones" nav page — MilestonePanel stepper.
    ShipmentAccountingCostsPage.jsx / ShipmentAccountingInvoicesPage.jsx / ShipmentAccountingGpPage.jsx
                                   "Accounting" nested nav (Cost Entry / Invoice Entry / GP Overview). Cost Entry is Trade Horizon
                                   Next since 2026-12-09 (K1, §8.70): pill nav, ＋ Add cost line glows, the Cost lines frame, Contract
                                   rates (Central); a line off the Charge Codes list is flagged and corrected on the line (CostLineRow
                                   onCorrect, here and on Invoice Entry), its dialogs keep their look.
    ShipmentTicketsPage.jsx        "Tickets" nav page — linked Integration Board tickets.
    ShipmentHistoryPage.jsx        "History" nav page (bottom of sidebar) — paginated shipment event
                                   log, global {results,total,limit,offset} contract.
    LoadingServicePage.jsx         "Export/Import Services > Loading/Unloading" dedicated page —
                                   per-container plan table (date+time) + carrier attachment/
                                   produced LP01/UP01 document; serviceType prop picks which.
    HaulageServicePage.jsx         "Export Services > Pickup" / "Import Services > Delivery" (§8.56, Trade Horizon
                                   Next, mockup 3d91c28a): the trucker (the service's vendor), the carrier's
                                   closing times, the stops (place picker: facilities, customers, GPS), times per
                                   container with the checks, own stops, the details pop-up, PU01/DL01
    GenericServicePage.jsx         Generic dedicated page for every other ordered service type
                                   (Fumigation, Storage, CY Storage, Warehousing, Customs Clearance)
                                   — notes + generic "OT" doc.
    DashboardPage.jsx              Overview + Contract Consumption + Margin (XLSX export) tabs; Steering = src/components/dashboard/
                                   SteeringViews.jsx (§8.73): pills over SteeringReport, UnsteeredBookings, CustomerPerformance
                                   (bars, 6-week trend, hover card, the D6 thresholds), CarrierCount; one lane picker;
                                   steeringViewParts.jsx (styles from the Dashboard's HZ, useSteeringView, tags, reason chips)
    SpaceConfigurationsPage.jsx    Standalone Space Configs page with Linked Shipments modal. The list
                                   is on the shared table system, CLIENT-side over the App-level
                                   `allocations` prop (no endpoint; the server's confirmed/pending/
                                   rejected/remaining figures pass through untouched): search, header
                                   checklists on Carrier / Name-Route / Origin / Destination / Contract /
                                   Status, and a sort-only Confirmed header (awarded TEU or consumption,
                                   each both ways). Trade Lane is split into Origin Trade + Destination
                                   Trade under one "Trade" heading; older rows with no stored lane derive
                                   it from the port (dashed pill = derived). Logic in
                                   src/utils/spaceConfigTable.js. See ARCHITECTURE.md §8.23. Add / Edit / Renew
                                   open the form as a PAGE in its place (contract first, TKT-PH7H6Y, §8.71):
                                   src/components/spaceConfig/ SpaceConfigurationForm.jsx (Contract box ·
                                   Customer and lines · Space on this contract · the folded Alerts, minimum
                                   and holds, Trade Horizon Next, the unsaved-changes guard),
                                   ContractField.jsx (type-ahead, taken only when
                                   picked), ContractFinder.jsx (the magnifier), CustomerField.jsx (+ lookup),
                                   AddRoutingModal.jsx (POL/POD are PortLookupField.jsx: a code or a
                                   place name, the ports listed, auto-resolution, the magnifier →
                                   PortPickerModal), WeekPlanner.jsx, scfStyles.js. Rules:
                                   src/utils/spaceConfigRules.js + spacePlan.js. A row notes a customer that
                                   isn't the named account, routings added here and the overbooking
    FreightAuditPage.jsx           Freight Audit & Payment (v0.69.0) — carrier invoice list,
                                   cross-shipment exceptions queue, invoice detail with
                                   Approve/Dispute; in the Financials nav group. New
                                   Carrier Invoice modal has an "Extract from document" upload
                                   (v0.70.0) — POST /api/ai/extract-document pre-fills the form.
                                   Both tabs are on the shared table system (fifth adopter): two
                                   useTableQuery instances (the tab badge still comes from the bare
                                   exceptions array, so it counts ALL open lines whatever the table
                                   is filtered to). An approve/dispute/create/delete calls reloadAll(),
                                   refreshing both tables and the badge; the old Status dropdown is gone
    QuotesPage.jsx                 Quoting/RFQ (v0.70.0) — in the Financials nav group, list + New Quote
                                   modal (customer/route/carrier, "Find Matching Contracts" as a
                                   pricing reference, line items) + lifecycle detail modal
                                   (Send/Accept/Decline/Convert to Shipment). The list is the PILOT
                                   for the shared table system (v0.91.5): TableToolbar + DataTable +
                                   useTableQuery, server-side filter/sort/search/paging — the old
                                   Status dropdown is gone, the Status column header filter replaces it
    OpportunitiesPage.jsx          CRM pre-sales pipeline (v0.85.0) — in the Financials nav group, beside
                                   Quotes (not nested). Page key/hash `opportunities` unchanged. List + New
                                   Opportunity modal (title required, everything else optional —
                                   customer via CustomerCombobox in its unresolved/name-only
                                   state) + lifecycle detail modal (Qualify/Mark Lost/Convert to
                                   Quote). Flat table, not a kanban board — see Recent Changes. The
                                   list is on the shared table system (TableToolbar + DataTable +
                                   useTableQuery, third adopter): header checklists on every column
                                   except Est. Value, search, sort, paging; the old Status dropdown is gone
    DashboardArchivePage.jsx       Expired allocations + renew flow
    FinancialsPage.jsx             Financials hub (#financials) — a card per page in the Financials sidebar
                                   group (Quotes, Opportunities, Reports, Freight Audit, Credit Overrides)
                                   with each page's own live count, built like Master Data → Finance. The
                                   list of pages comes in as a prop from App.jsx, decided once by
                                   src/utils/financialsNav.js and shared with the sidebar group so a card
                                   can never point at a link the sidebar hides. See ARCHITECTURE.md §8.25
    CreditOverridesPage.jsx        Credit Overrides queue (TKT-GLWMFP; in the Financials nav group) — every shipment blocked by a
                                   credit hold or over-limit customer; only the shipment's own lane
                                   trade manager gets Release/Approve (server-computed `canAct`). The
                                   sixth table-system adopter and the FIRST CLIENT-SIDE one: the
                                   unchanged GET /api/credit-overrides/queue is fetched once into a
                                   ref, and useTableQuery filters/sorts/pages it in the browser via
                                   src/utils/localTableQuery.js — rows and checklist options share
                                   that one response, and refresh() drops it after an action
    SchedulesPage.jsx              "Schedule Search" (nav) — a SEARCH TOOL, not a browse list: a structured
                                   form (contract #, carriers, account, POL/POD, Pick-up/Delivery (carrier-haulage door/CY points — renamed from "Via Origin/Destination", which now means the first/last transshipment port on a contract routing),
                                   routing term, as-of, status, container mix for rate estimates) whose
                                   results are grouped by contract number, expandable, and open an inline
                                   sailings panel; a BEST badge marks the cheapest Buy Rate. Seventh
                                   table-system adopter, deliberately the LIGHT touch (client-side tier):
                                   the search fetches up to RESULT_CAP (200) contracts in one request and
                                   header checklists (Contract #, Carrier, Account, Route, Status), a sort
                                   dropdown (incl. Cheapest first once containers are chosen) and paging
                                   then run in the browser; grouping, the sailings panel and BEST are kept.
                                   No search box — the form is the search. More than 200 matches shows a
                                   visible notice. Pure helpers live in src/utils/scheduleResults.js
    KanbanPage.jsx                 Integration board with drag-to-reorder
    AppSettingsPage.jsx            API Controls + Finance + Users (admin only) tabs
    AboutPage.jsx                  DB schema, features, changelog
    mdm/
      MdmCommoditiesPage.jsx       294 Maersk commodity codes
      MdmContractsPage.jsx         Carrier contracts with legs (incl. pol/pod loc type) and IMDG filters.
                                   The list is on the shared table system (TableToolbar + DataTable +
                                   useTableQuery, second adopter after Quotes): all nine data columns
                                   have a header checklist, plus search, sort and an "Active as of"
                                   date. The old carrier/status/DG/container-type
                                   dropdowns and the Search button are gone
      MdmCustomersPage.jsx         Customer registry + a tabbed detail modal (Profile / Billing Cycle /
                                   Contacts / Identifiers / Compliance / Documents). The list is on the
                                   shared table system (fourth adopter): header checklists on Company,
                                   Roles and City / Country (phone/email/website are search-only), plus
                                   search and sort. The All / Trading Customers / Service Providers
                                   segmented control is kept and is a VIEW onto the `role` param — its
                                   highlight is derived from `filters.role`, so Clear resets it
      MdmCountriesPage.jsx         Countries + port count + trade lane assignments
      MdmLinkedPortsPage.jsx       Linked port pairs
      MdmFacilitiesPage.jsx        Facilities (§8.56, Trade Horizon Next; under Port Locations): SMDG terminals
                                   (Update from SMDG / Upload the CSV, admin), depots by hand, port/kind/search filters
      MdmPortLocationsPage.jsx     14,269 UN/LOCODE ports
      MdmTradeLanesPage.jsx        Trade lanes + country assignments
      MdmVesselsPage.jsx           349 IMO vessels
      MdmCarriersPage.jsx          Carrier codes; a carrier's code opens its profile (src/components/carriers/
                                   CarrierProfileModal.jsx: Line agents = who covers what, read-only, + a route check (a name opens the
                                   agent on Line Agents), Our account numbers, Connection with "Book by e-mail"; §8.53, §8.77)
      MdmSuppliersPage.jsx         Master Data → Suppliers (§8.77, hub like Finance; page mdm-suppliers, Trade Horizon Next): Carriers and
                                   Line Agents, more suppliers later; the sidebar lists them under Suppliers
      MdmLineAgentsPage.jsx        Master Data → Suppliers → Line Agents (§8.77; page mdm-line-agents, Next): one profile per agency and
                                   carrier; a row opens src/components/lineAgents/LineAgentProfile.jsx as a page (company, desks and their
                                   uses, coverage edited here, services, hours, history; LineAgentForm.jsx edits). #mdm-carrier-agents opens it
      MdmRegionsPage.jsx           Regions
      MdmReasonCodesPage.jsx       Master Data → Reason Codes (TKT-JD3KC8, §8.72; page mdm-reason-codes, under Lane Steering, Trade
                                   Horizon Next): the codes, a filter by function, the dialog (functions as ticks, needs a note,
                                   retire; since 2026-12-21 an Active switch on each row + All · Active · Inactive, §8.76). Pickers read src/hooks/useReasonCodes.js (per function; reloadReasonCodes after a change)
      MdmLaneSteeringPage.jsx      Lane Steering (Epic TKT-ASIYFL): steered lanes in a client-side
                                   DataTable + an edit pop-up (trades, customer, validity, the
                                   no-answer switch, ordered carrier + contract options)
      MdmMarginRulesPage.jsx       Margin Rules (SPOT rates phase 4): rules in a client-side DataTable +
                                   an edit pop-up (customer, trades, container, fixed/percent, minimum)
                                   (MdmLaneSteeringPage.jsx also has the line note, each option's space
                                   and a Check dialog — Where to book for a shipment typed in, §8.39)
      MdmLoopCodesPage.jsx         Loop Codes registry (v0.90.1) — list + a drag-to-reorder
                                   port-rotation editor per loop, referencing port_locations
                                   directly rather than storing its own coordinates. As of v0.91.5
                                   ONE tabbed edit modal (Details + Rotation) and the rotation is
                                   two columns, Eastbound and Westbound, each independently
                                   ordered with its own transit days — a port may appear in both
      MdmChargeCodeListPage.jsx    Master Data → Finance → Charge Codes (K1, §8.70; page mdm-charge-code-list, Trade Horizon Next): the list
                                   (Edit in its own column), the code dialog (ChargeCodeForm: aliases, sides, group, the Active switch (each row too, Other locked on, §8.76), remove when
                                   unused), Names to correct (a row expands to its shipments → Cost Entry / Invoice Entry). The older
                                   MdmChargeCodesPage (page mdm-charge-codes) is "Automated Charges" in the sidebar and the Finance hub
      MdmHsCodesPage.jsx           HS Codes registry (v0.91.5) — its own nav item under Master Data.
                                   Search + 2-digit chapter filter, admin/operator CRUD, and a
                                   "Look up in EU TARIC" helper that queries tariffnumber.com live
                                   and lets the user copy a code in — the result is never stored
      LoopMapExplorerPage.jsx      World-spanning map browsing every registered carrier loop at
                                   once (Master Data → Loop Codes → Loop Map Explorer) — multi-
                                   select up to 5 loops at a time (readability cap, not a
                                   performance one), each drawn in its own color with hover-only
                                   port-name chips; selected loops also render inside a
                                   draggable/resizable/minimizable overlay box, grouped by carrier
                                   code, reusing LoopRouteModal.jsx's own Timeline component in
                                   full for each loop's Westbound/Eastbound bars — hovering a loop
                                   in the box cross-highlights it on the map. Shares its
                                   projection/pan-zoom/label building blocks with
                                   LoopRouteModal.jsx via mapCore.jsx
      MdmUNLocationCodesPage.jsx   UN location code browser
      DocumentTemplatesPage.jsx   Document Template Editor (v0.90.0) — list + free-form canvas
                                   editor for a per-office/carrier document layout, BL01 pilot
                                   only. Canvas dragging/resizing uses raw onMouseDown/mousemove/
                                   mouseup tracking (a genuinely new interaction for this
                                   codebase — every prior drag-and-drop here is native HTML5 DnD
                                   for list reordering, e.g. Kanban columns/admin sidebar order).
  components/
    primitives/
      ActionMenu.jsx   Btn.jsx Modal.jsx Form.jsx Badge.jsx Spinner.jsx
      ToastContainer.jsx DatePicker.jsx Pagination.jsx useResizableColumns.jsx
      PageSizeSelect.jsx           50/75/100 dropdown paired with Pagination.jsx — one shared
                                   `cargodesk_page_size` localStorage preference app-wide (v0.78.0)
    shared/
      WhereToBookDialog.jsx        Where to book, the pop-up (§8.72, Trade Horizon Next, portaled): the options with their space bar
                                   (SpaceBar.jsx), buy price + Lines and best rate, the pick, the verdicts, a reason code against
                                   the pick, "Don't use the steering" → a reason → the contract search; OverageWarning ("<carrier>
                                   may reject this booking", shared with the search and Send), ReasonPicker, RateLines. Opened by
                                   ContractPickerModal on a steered lane. Pure part: src/utils/steeringBooking.js
      ContractLookup.jsx           The contract lookup (§8.75, 2026-12-21, mockup AEzqoSoE…; Trade Horizon Next, portaled, 1,240 px): the
                                   contract search where no steering covers the lane and after "Don't use the steering", as one table:
                                   contract numbers → references → route lines (Use this routing, Confirm selection), Best buy rate,
                                   Rates USD, Remaining (space configurations in the rows), the skip reason only where another row has
                                   room, "Not this shipment's principal". ContractPickerModal renders it; rules in src/utils/contractLookup.js
      ActiveSwitch.jsx             Master Data codes switched on and off (§8.76, 2026-12-21): ActiveSwitch (role="switch", "Inactive since …",
                                   locked = "Always on"), ActiveFilter (All · Active · Inactive with counts), byActive. Reason Codes and Charge Codes
                                   (and Line Agents' switch, §8.77)
      BookingByEmail.jsx           Booking by e-mail (§8.77): EmailBookingSend (Carrier Booking → Details when the carrier has no DCSA connection:
                                   To = the booking agent's Bookings desk, changeable with a way back, Cc, the BR01 built by
                                   src/utils/bookingRequestDocument.js, the page's credit and space checks first) and EmailBookingAnswer (Booking &
                                   Review: Confirmed with the booking number, Rejected with the reason, Cancelled)
      AgentEmailModal.jsx          An e-mail to a line agent's desk (§8.77), proposed by the server and changeable: Freight Audit's "E-mail the
                                   dispute", the Arrival Notice page's "Ask for release"
      WhereToBook.jsx              Where to book (§8.39): WhereToBookPanel (Lane Steering's Check; the booking pop-up is WhereToBookDialog),
                                   steeringCheck + SteeringWarningDialog (a reason before booking against the
                                   steering), steeringChipOf (the Schedules page's verdict chip), spaceOf, allocFromOption
      SplitShipmentModal.jsx       Split a shipment (C1, §8.67): the containers (a locked row says why), the sailing (same / next /
                                   later), "What happens"; from Cargo's Split shipment… and Carrier Booking → Review's partial
                                   confirmation ("Book the other N separately", preselect). ShipmentHeaderBar's PartsStrip links the parts
      ChargeCodePicker.jsx         The cost line form's charge (K1, §8.70): type a name, code or alias, pick from the list (portaled); a
                                   typed alias is refused with the name one click away; without the list the text goes to the server.
                                   The list is src/hooks/useChargeCodes.js (fetched once, reloadChargeCodes after a change)
      CopyShipmentModal.jsx        Copy a shipment (C3, §8.69): the seven groups (what every shipment needs ticked and locked;
                                   containers and services optional), 1–10 copies; from the header's Copy icon and the Shipments
                                   list's row menu; portaled. copiesOf / copyButtonText exported for tests
      BookingNoticesFold.jsx       Carrier Booking → Details → "Told when the carrier answers" (C2, §8.68): the shipment's addresses
                                   (＋ Add, ×), the export office's switch in words (officeLine), the Cc, the last five sends
      OfficeBookingNotices.jsx     Organization → Offices → Email Settings → "When the carrier answers a booking" (C2): the switch and the six
                                   answers (each saves at once; Switch), the facts; Trade Horizon Next inside the classic dialog
      ConvertQuoteModal.jsx        Converting a quote (validation phase 2b, §8.64): what the quote gives (ticked), a field for each
                                   thing it lacks (GET /api/quotes/:id/conversion), the principal following the Incoterm, the
                                   offices (AUTO / QUOTE or a picker), "Still needed" beside Convert; then "Shipment created" with Open
      SpotOffers.jsx               SPOT rates (§8.38): SpotOfferCard (Schedules page), AddSpotOfferModal (type it in,
                                   pick one, get offers from the carrier), QuoteSpotOffer (buy/sell/margin, the margin
                                   rule), useShipmentSpotOffer, sellLinesFromRule, equipmentOfContainers/QuoteLines
      LegRoles.jsx                 The main vessel, marked one way everywhere (§8.37): LegRoleChip (MAIN/FEEDER),
                                   SailingLegs (a transshipment's legs in order), viaText ("via <hub>, feeder <vessel>")
      CarrierComparison.jsx        Requested (A) vs Carrier (B) on Booking & Review, with the decisions:
                                   accept the carrier's version, ask it to amend, escalate
      BookingEscalation.jsx        The escalation in the shipment (Epic TKT-ASIYFL): the panel on Booking &
                                   Review (default export), EscalateModal (OCC/BK picks the group) and
                                   BookAsInstructedModal. Trade Horizon styling, shared Modal
      CarrierResponsesPanel.jsx    Reports → Carrier Responses: per-carrier answers to booking requests
      ConsumptionBar.jsx           3-segment stacked TEU bar (Confirmed/Pending/Rejected,
                                   v0.85.0) — shared across SpaceConfigurationsPage's row + Linked
                                   Shipments modal, ShipmentSchedulesPage's Space Configuration
                                   panel, ShipmentFormPage's Contract Picker card
      PortCombobox.jsx             position:fixed dropdown (escapes modal overflow)
      ColumnFilter.jsx             Excel-style header checklist (search, Select all/Clear) — portaled to
                                   document.body. null = no filter, array = subset, [] = show nothing;
                                   selecting every option reports null. Shared by Dashboard, Shipments
                                   and DataTable
      DataTable.jsx                Presentational Shipments-style table shell (v0.91.5): resizable
                                   columns (useResizableColumns), ColumnFilter headers, ActionMenu row
                                   actions, Pagination + PageSizeSelect footer, loading/empty states.
                                   Owns no data state — useTableQuery does. Named export TableToolbar
                                   is the search box + sort select + Clear button above it. Opt-in extras
                                   (all off by default, no other table changes): column.group (shared
                                   two-row header), column.sortOptions (sort-only header control →
                                   ColumnSort), rowAccent(row) (3px left stripe), scrollX (scroll sideways
                                   instead of clipping), uppercaseHeaders (filterable headings inherit the
                                   uppercase — a header button doesn't)
      ColumnSort.jsx               Sort-only header control (v0.91.5+): a popover of choices (grouped, with
                                   an arrow and a marker like TEU / % shown beside the heading while active),
                                   Clear sort, Escape closes. Lit only while the table's sort is one of ITS
                                   options. Used by DataTable for columns with sortOptions
      LanePill.jsx                 A trade-lane code as a filled pill by LANE_BADGE_VARIANT; lanes the map
                                   leaves at "default" get a visible neutral fill (Badge's default paints the
                                   card's own colour). derived → dashed outline (worked out from a port, not
                                   stored). Used by Space Configurations' table and form
      HsCodeCombobox.jsx           HS Code lookup (v0.91.5) — typeahead + browse-all picker with
                                   chapter chips, backed by the HS Codes registry. Replaces the free-
                                   text HS Code inputs in ContainerForm's Cargo Details and the
                                   per-package override; a legacy free-text value not in the registry
                                   still renders as-is. Exports HsCodeCombobox, HsCodePickerModal,
                                   ChapterChip, CHAPTER_NAME. Dropdown is portaled (see Key patterns)
      CommodityCombobox.jsx        Typeahead with GradePill + CommodityPickerModal
      VesselCombobox.jsx           {VesselCombobox, VesselField} named exports
      EntityHistoryModal.jsx       Generic audit-log timeline viewer
      UserManagementPanel.jsx      Admin-only user CRUD table (name, email, role, status, last login)
      TestCaseStoryLinksPanel.jsx  Search+add UI for linking a Test Case ↔ Story ticket (bidirectional)
      ContainerEventsPanel.jsx     FCL container lifecycle log — self-fetching, opened in a Modal
                                   from the container list row's 📋 button in ShipmentDetailPage.jsx
      FoldSection.jsx              A foldable section in Trade Horizon Next (§8.54): FoldSection (header arrow + label, status,
                                   actions; folded, a FactsPills summary), useFolds(keys, userId) — open first, then the user's
                                   choice in localStorage cd_folds_<userId>. Carrier Booking → Details' offices and payment terms
      NextFacts.jsx                Trade Horizon Next frames and facts (§8.65): NextFrame (label, actions on the right, glow),
                                   Fact (mono label over the value, "—" when empty), RoleTag, GroundWash, factGridStyle.
                                   Parties & Offices, Conditions, Additional parties.
      ReeferSettingsPanel.jsx      The container form's reefer settings (§8.59, F4): humidity, air exchange, O₂/CO₂, six ticks; says when the
                                   set temperature is missing. Rules: src/utils/reeferSettings.js = lib/reefer-settings.js
      DgFactsPanel.jsx             The container form's dangerous goods facts (§8.59, TKT-L1QKHY): packing group, flash point, EmS,
                                   subsidiary risk, technical name, the nine DCSA yes/no facts (Not stated / Yes / No), the approval
                                   reference; the last line says what the booking request would do. Rules: src/utils/dangerousGoods.js
                                   = lib/dangerous-goods.js (dangerousGoods.parity.test.js)
      TransportDocumentCard.jsx    Carrier Booking → Details' "Transport document and loading" fold (§8.58): B/L or sea waybill,
                                   number of B/Ls, place of issue, partial loading, customs references; a choice saves on
                                   click, a typed field on blur; GET/PUT …/booking-request-options; the request's JSON preview
      AdditionalPartiesPanel.jsx   Extensible party-role assignment (Forwarder, Customs Broker Export/
                                   Import, Trucker Pre/On-carriage, Also Notify, Bank, Insurance
                                   Provider, Agent) — self-fetching, rendered below PartiesOfficesPanel
                                   on ShipmentPartiesPage.jsx — Epic TKT-5XFCAP
      mapCore.jsx                  Shared map-drawing building blocks behind both LoopRouteModal.jsx's
                                   per-shipment map and LoopMapExplorerPage.jsx's world map —
                                   ringToPath (antimeridian-safe path segmentation, fixes a real
                                   spurious-line-at-the-seam bug), PortHoverChip/stripPortPrefix
                                   (hover-only white-on-blue port labels, "Port of" stripped),
                                   RotatedLabel (nameOnly mode), usePanZoom/ZoomControls
                                   (cursor-anchored zoom — fixed a real StrictMode double-invoke
                                   drift bug, TKT-S5J5UP)
      LoopRouteModal.jsx           Opened by clicking a shipment header's Loop field (v0.90.1) — a
                                   linear rotation timeline resolved via GET /api/loop-codes/resolve,
                                   with the shipment's own matching POL/POD highlighted as a hub.
                                   Exports Timeline (dual Westbound/Eastbound pill-labeled bars,
                                   name-only port labels, direction-aware arrows — reused in full by
                                   LoopMapExplorerPage.jsx's own overlay box) and LoopMap (hover-only
                                   PortHoverChip labels via mapCore.jsx, replacing always-on ones)
      ShipmentHeaderBar.jsx        Persistent shipment header — mounted once in App.jsx, visible on
                                   Overview + every promoted sub-page (gated by SHIPMENT_SUBPAGE_LABELS[page]
                                   being truthy — the component itself has no page-awareness at all).
                                   horizonNext (App.jsx: the pages in src/utils/horizonNextPages.js — Contracts &
                                   Schedules, both Carrier Booking pages since 2026-11-18, Pickup and Delivery since 2026-11-20, Parties & Offices and Conditions since 2026-12-04, Cost Entry since 2026-12-09; first: Contracts & Schedules only, the user's decision
                                   2026-11-06, until the design is approved for every page) — Row 1: ID,
                                   screening, the route strip (POL + ETD/ATD, a track ETD → ETA with
                                   "via X · N days transit" under it, POD + ETA/ATA), the DG class with
                                   its meaning, days to ETA, containers "2×40HC" (or "6 containers")
                                   with the TEU; ATD/ATA from the sea legs' etdSource/etaSource
                                   (legChain.js ACTUAL_SOURCES). Folded row: Principal, Shipper,
                                   Consignee, Incoterm, Carrier (code), Vessel (main), Voyage, Service
                                   ("—" when empty), open tickets; no carrier pill, via or contract.
                                   Deliberately not a fixed count here — it's grown from 7 flat sections
                                   to include Accounting's 3 children, Carrier Booking's 2, and a variable
                                   number of dynamic Export/Import Services pages; add a label to that one
                                   map and any new promoted page picks the header up automatically.
      ServicesPanel.jsx            Dedicated Services Export/Import dashboard, embedded on Overview
                                   (see Recent changes)
      GenerateDocumentModal.jsx    "⚡ Generate Document" modal — doc type picker, calls
                                   dispatchDocBuilder (utils/documentBuilders.js), saves via
                                   api.documents.generate. Extracted from App.jsx, v0.87.0 (TKT-X14K0P)
      SendDocumentEmailModal.jsx   Send a generated document by email, always from the shipment's EMO; the line agent's desk first for BR01 (Bookings), MB01/DG01 (Documentation), with a Cc (§8.77)
      SendDocumentEdiModal.jsx     Send as a formal EDI transmittal (metadata + checksum, no attachment)
      SendDocumentWebhookModal.jsx Send via the shipment's EMO office's configured webhook
      DocumentsModal.jsx           Documents readiness list + the 4 send modals above +
                                   TrackedDocPreviewModal/EntityHistoryModal — standalone=true
                                   renders this as the "Documents" promoted sub-page's own body
      HealthModal.jsx              System Health check panel (HEALTH_CHECKS list, internal + external)
      ShipmentFormSidebar.jsx      New/Edit Shipment form's left sidebar (status, back nav)
      ShipmentDetailSidebar.jsx    Explorer sidebar for an existing shipment — the full promoted
                                   sub-page nav tree, admin-only drag-to-reorder; its order, service
                                   rows and group children come from src/shipmentNavSequence.js
                                   (shared with the » bar); rows carry data-testid
                                   "shipment-nav-<id>", data-nav-label, aria-current on the page's row
      ShipmentAdvanceBar.jsx       The » Advance bar (TKT-ACI6J1, ARCHITECTURE.md §8.45): right-edge
                                   rail on every shipment page; » / Alt+→ run navigate() (its guard
                                   saves) to the next row of shipmentNavSequence; none on the last row.
                                   On the pages in src/utils/horizonNextPages.js (data-variant="next", 2026-11-06; Carrier Booking 2026-11-18): a glass
                                   rail with an outlined pill, glowing on hover
      HaulageDetailsPanel.jsx      One container's run (§8.56): driver, ID, truck plate, instructions (printed on
                                   PU01/DL01), cost → auto BUY cost line; a gate time from before the stops,
                                   read-only — opened from HaulageServicePage.jsx's Times table
```
`src/utils/documentBuilders.js` — the 12 `buildXHtml` document template functions (BL01/MB01/BR01/
CI01/CI02/PL01/CO01/CD01/IC01/DG01/AN01/DO01) + `DOC_TYPES`/`docTypeLabel`/`dispatchDocBuilder`/
`getMissingDocRequirements`, extracted from App.jsx alongside the modals above (v0.87.0) — the same
kind of pure HTML-string builder `src/utils/invoiceGenerator.js` already houses for FR01/FR02/
LP01-family documents (which `dispatchDocBuilder` calls into for those codes).
`src/utils/localTableQuery.js` — the browser twin of `lib/tableQuery.js` (v0.91.5+): the same
`applyColumnFilters`/`filterOptions`/`applySearch`/`applySort`/`paginate`/`blanksLast` plus a
`queryRows(rows, params, { columns, searchText, sorters })` pipeline whose `params` and return value are
exactly what `useTableQuery` sends/receives, so a small bounded list can use the shared table with no
server changes. `src/utils/localTableQuery.test.js` runs every case through BOTH implementations and
requires identical answers (one intended difference, pinned: `null` means "no filter" client-side) — if
you change one file, change the other.
`src/utils/scheduleResults.js` — the pure logic behind Schedule Search's results table (what each column
filters on, incl. the multi-valued route; the sorters, where "Cheapest first" puts unpriced contracts LAST;
`bestRate`, judged against whatever the filters let through; `groupByContract`; `RESULT_CAP`), split out so it
is unit-tested (`scheduleResults.test.js`) without rendering the page.
`src/utils/contractLookup.js` — the contract lookup's rules (§8.75), pure: `buildLookup` (matches + space configurations →
contract numbers → references → route lines, the best rate, the routing counts, a configuration on every routing it covers, the
suggestion), `roomElsewhere` (when the skip reason is asked), `ratesOf` (Rates USD), `defaultOpen`, `routingText` ("2 of 3 routings
fit"), `notPrincipal`, `spaceOf`. Tested in `contractLookup.test.js` with `src/test/contractLookupFixtures.js` (the seeded demo contracts + the mockup's example).
`src/utils/financialsNav.js` — who sees which of the Financials group's five pages (`visibleFinancialsPages`, the
role matrix): the single rule the sidebar group and the hub's cards both use. Unit-tested in `financialsNav.test.js`.
`src/utils/spaceConfigTable.js` — the same split for Space Configurations: `buildSpaceRows` (row view-model:
consumption = confirmed ÷ awarded, status wording, alert level, MQC flag, stored-or-derived trade lanes),
`SPACE_COLUMNS`/`SPACE_FILTER_KEYS`/`SPACE_SORTERS`/`SPACE_SORT_OPTIONS`/`spaceSearchText`, and
`portLookupsNeeded` (which ports still need a name or a lane, so the page looks up only those). It never
recomputes the server's confirmed/pending/rejected/remaining. Unit-tested in `spaceConfigTable.test.js`.
`src/utils/templateRenderer.js` — the Document Template Editor's own renderer (v0.90.0):
`renderTemplateHtml(template, data)` walks a saved `document_templates` row's field array into a
real HTML string, `resolvePath(data, path)` does the dot-path lookup into the exact same resolved
data bag `GenerateDocumentModal.jsx` already assembles for `dispatchDocBuilder`. Deliberately
bypasses `_invShell`/`INV_CSS` — a template author designs the whole page themselves on the
canvas, so those would double-print a second header. `GenerateDocumentModal.jsx` resolves a
matching template (via `GET /api/document-templates/resolve`) before its existing
`dispatchDocBuilder` call — a match renders through `renderTemplateHtml` instead; no match falls
through to `dispatchDocBuilder` completely unchanged. `BL01` only for now.

## Route factory pattern
All route files use `module.exports = function domainRoutes(app, ctx) { ... }`.
The `ctx` object (built in server.js just before route registration) carries every shared
dependency: `db`, mapper functions, middleware factories, helpers, and state:

```js
// Key ctx fields — see server.js for the full object
{ db, uid, ok, err, isUniqueViolation,
  auth, requireRole,
  portLanesMap, portCountryMap, rebuildPortLanesMap, longestLane,
  applyShipmentAccessFilter,
  fxCache, getFxRates, toUsd,
  sanctionsMap, loadSanctionsIndex, syncOfacSdn, scheduleNextOfacSync,
  normSanctionName, EMBARGOED_COUNTRIES, getSettings,
  shipmentSubs, broadcastMessage, recomputeSpaceBadge, shipmentLoopCode, revalidateSpaceLoop,
  UPLOADS_DIR, SVC_ABBR, LEG_LOC_ABBR,
  VALID_ROLES, ROLE_RANK_SV, primaryRoleSV, parseUserRoles,
  SERVICE_CODE_MAP, importContractRates, computeCostLineReconciliation, applyReconciliation,
  mapShipment, mapShipmentLeg, mapCostLine, mapService, mapContainer, mapAllocation,
  mapCarrier, mapVessel, mapPortLocation, mapLinkedPort, mapTradeLane,
  mapScopeItem, mapAccessConfig, mapRegion, mapCountry, mapTicketLink, mapTicket,
  mapCustomer, mapCommodity, mapSystemMessage, mapMilestone, mapMilestoneTemplate,
  mapContract, mapLeg, mapRate,
  logEvent, logEntityEvent, TRACKED_FIELDS, TRACKED_CTR_FIELDS,
  syncShipmentFromLegs, screenShipmentById,
  FAK_COMMODITY, unknownCommodityCodes, commodityCodeError,
  bcrypt, jwt, JWT_SECRET, inverseLinkLabel, fs, path }
```

`shipmentSubs` (Map) is pre-declared at module top — `broadcastMessage` and
`recomputeSpaceBadge` close over it, so it must exist before those functions are defined.

Every API route lives in routes/ (the old inline copies in server.js are gone). server.js keeps two of
its own, both live: `POST /internal/dev/shutdown` (the dev stop, never a force-kill) and the last-registered
page fallback that serves `index.html` for every path outside `/api` and `/ws`. A new route goes in a
route file.

## Database — 88 tables listed below (152 total, remeasured 2026-12-19 after validation_issues; 151 on 2026-12-13 after reason_codes; 150 after allocation_weeks and allocation_own_routings; 148 after charge_codes; 147 after shipment_notify_recipients and booking_notices; 145 after shipment_put_backs; 144 on 2026-12-02 after carrier_call_errors and carrier_connection_health via `grep -c "CREATE TABLE IF NOT EXISTS" lib/schema.js`; plus the archive database's archived_records, lib/archive.js — see the About page's Architectural Details tab, or `ARCHITECTURE.md` §6, for the full domain-grouped list)
| Table | Purpose |
|---|---|
| shipments | Core shipment records (+ `imported_from`/`imported_meta`: imported from another system's QA export, §8.50 — such a shipment sends nothing; + `steering_line_id`/`steering_verdict`/`steering_rank`/`steering_pick`/`steering_reason`/`steering_checked_at`: whether its contract followed the Lane Steering, §8.39); `bl_number_source` (SERIES or TYPED) and `bl_to_order` for the House B/L, §8.40); `booking_request_options` (JSON: the transport document and loading stated for the DCSA booking, NULL = nothing stated, §8.58); `carrier_extensions` (JSON by extension name, a carrier's own booking fields beside the DCSA booking, §8.60); `split_from` / `split_part` (a part of a split order: the order's first shipment, the part's number, §8.67); `contract_removed` (JSON: why its contract came off while it is Pending, the Contracts & Schedules banner, §8.64 phase 2b, lib/contract-removed.js); `steering_reason_code` (the reason code given against or without the steering, §8.72) and `steering_mode` ('' | 'unsteered': booked from the contract search after "Don't use the steering", holds no space configuration) |
| shipment_put_backs | A split part going back into the order's first shipment (§8.67): part_id, into_id, container_ids, status amending / cancelling (open) → done / declined / stuck, into_booking_status (Pending = an update, Confirmed = an amendment). lib/shipment-split.js; moved on by the carrier's answers (onCarrierState in applyCarrierState) |
| shipment_notify_recipients | The addresses e-mailed when the carrier answers a shipment's booking (C2, §8.68): email, name, added_by; unique per shipment and LOWER(email). Typed on Carrier Booking → Details only (the user's answer 9 B: no customer-contact tick) |
| booking_notices | One row per carrier message e-mailed (C2, §8.68): edi_message_id UNIQUE (claimed before sending, so once per message), event, office_id, recipients (JSON), cc, subject, document_id (the BC01 attached), status sending / sent / failed, error. The office's switch is office_mail_settings.booking_notify_enabled + booking_notify_events ('' = the six usual answers; the seventh, changed after confirming, only when ticked) |
| containers | Container-level cargo detail, plus VGM/CY-cutoff/Demurrage-Detention compliance fields (v0.30.0); House B/L fields `number_of_packages`/`package_code`/`package_description` and `dg_un_number`/`dg_proper_shipping_name` (§8.40); `dg_details` (JSON, the DCSA DG facts, `lib/dangerous-goods.js`, §8.59); `is_shipper_owned` + `tare_weight_kg` (a SOC), `is_non_operating_reefer`, `reefer_settings` (JSON, `lib/reefer-settings.js`), F3/F4 2026-11-25; `dg_details.netWeightKg` (DCSA netWeight) and `carrier_extensions` (JSON, a carrier's own booking fields, §8.60), 2026-11-27 |
| allocations | Space configurations: one contract reference, a TEU pool shared by the ticked routing lines, plus `loop_code` ('' = All services, or any when the contract has none)/`customer_id`/`customer_name`/`commodity_code` (ARCHITECTURE.md §8.33) and `space_basis` (`period` or `week`; §8.39). Since 2026-12-12 (§8.71): `allocated_teu` = the typed Confirmed TEU; `week_reading` (`period` = spread over the ISO weeks, `week` = the same every week); `overbook_mode` ('' / pct / teu) + `overbook_value`; pol/pod are the configuration's own on a contract with no lines |
| allocation_weeks | The ISO-week planner (§8.71): allocation_id + week (the Monday) + teu, as planned; read through lib/space-plan.js, never `allocated_teu × weeks` |
| allocation_own_routings | Routings added to one space configuration only (§8.71): id ARTG-…, pol, pod; the contract untouched. Read back ORDER BY created_at, id; rows saved together get increasing created_at so they keep the order given (2026-12-21) |
| allocation_routings | Routing lines a space configuration ticks (allocation_id + routing_id, cascades on delete). A ticked line can't be removed from its contract (409 via `routingsInUse`) |
| carriers | Carrier MDM |
| vessels | Vessel MDM (IMO registry). `mmsi`/`ais_verified_at` (v0.55.0) — AIS-observed MMSI (structural link a PositionReport, MMSI-only, needs to resolve back to an IMO) and last-live-confirmed timestamp; blank means MDM-import-only, never seen live |
| port_locations | 14,269 UN/LOCODE ports (has last_synced_at). `timezone` = IANA zone name only (lib/timezones.js); offset, abbreviation and daylight saving are worked out at read time, never stored |
| linked_ports | Port equivalence pairs — conflict detection + route matching |
| trade_lanes | FIATA high-level trade lanes |
| country_trade_lanes | Country → lane assignments |
| regions | Region MDM |
| countries | ISO 3166-1 countries + portCount via JOIN |
| tickets | Kanban board cards (shipment_id FK, parent_id, assignee_id, due_date, version) |
| ticket_links | Cross-ticket dependency relationships (blocks / is blocked by / etc.) |
| shipment_events | Full audit log: FIELD_UPDATED, STATUS_CHANGED, CONTAINER_ADDED/REMOVED/UPDATED |
| shipment_messages | Per-shipment threaded messages with author, role, timestamp |
| shipment_legs | Multimodal legs: leg_type, movement_type, pol_loc_type, pod_loc_type, movement_by. `etd_source`/`eta_source` (v0.55.1, `'manual'\|'ais'\|''`) — AIS-confirmed departure/arrival updates `etd`/`eta` in place (an estimate becoming a known fact) rather than a separate ATD/ATA pair; idempotent-confirmation guard (`source==='ais'` means already-confirmed, don't re-fire), a manual edit always overwrites an AIS-confirmed value and clears the flag. Older `atd`/`ata`/`atd_source`/`ata_source` columns (v0.55.0's original, since-superseded design) are left in place, inert. `pol_name`/`pod_name` (v0.90.1) — the resolved port/place name, mirroring `contract_legs`' own columns; the frontend (`PortCombobox`'s `onChange`) had always sent `polName`/`podName` on every leg save, this table just never had anywhere to put them. A leg saved before this shipped falls back to `useResolvedPortName`'s live `api.ports.get(code)` lookup client-side. `pol_customer_id`/`pol_customer_name` ("Pick up at", a Carrier's Haulage Pick-up from a Door) and `pod_customer_id`/`pod_customer_name` ("Deliver at", a Delivery to one), 2026-11-25, §8.59: the customer at the carrier's door when it isn't the shipper/consignee; '' = them; cleared on any other leg |
| shipment_cost_lines | BUY/SELL cost lines per shipment with source tracking and FX. `adjusts_cost_line_id` — nullable, plain TEXT (same no-FK idiom as `shipment_documents.related_doc_id`), set only on a new `source:'adjustment'` posted line created via `POST .../cost-lines/:id/adjust`; the BUY-side equivalent of the SELL-side Invoice Reversal (v0.53.0). The entered amount is always the delta being applied, never a corrected total — the original posted line it points at is never edited. `vat_rate` applies to BOTH types (output VAT on SELL, reclaimable input VAT on BUY); `vat_treatment` is 'standard'\|'zero_rated'\|'reverse_charge'\|'exempt' — any non-standard treatment forces `vat_rate` to 0 server-side (`resolveVat()`, routes/shipment-ops.js), and a reversal copies the original's treatment |
| carrier_invoices | Freight Audit & Payment (v0.69.0) — a carrier's own submitted invoice per shipment, header only (carrier, invoice number/date, currency, rolled-up status); `issuing_office_id`/`issuing_office_name` = the carrier office that issued it (§8.53) |
| carrier_offices | A carrier's own offices and subsidiaries (§8.53), since 2026-12-23 a line agent's profile: one agency for one carrier (§8.77): name, own UN/LOCODE (any, e.g. ESMAD), address, `tax_number` (Same company), `desks` (JSON by desk; `contact_name/phone/email` = the General desk's copy), `creditor_code` (GL Export's Counterparty), capabilities, `is_active`; hours in `carrier_office_hours`; never customers |
| carrier_office_coverage | Which office acts where: `place_type` unlocode/country, `direction` export/import, `role` booking (export) / import (import) / billing (both); one row per carrier, direction, role and place; a port beats its country |
| carrier_account_numbers | Our customer number at a carrier per legal entity (branch), sent as the booking agent's DCSA identifyingCodes (ZZZ); `carrier_profile_settings` holds the code list name |
| shipment_carrier_offices | A shipment's copy of its carrier offices (booking, billing_origin, import, billing_destination; source auto/manual/migrated, reason); `shipments.carrier_offices_for` = the carrier and sea ports they were picked for |
| carrier_invoice_lines | Per-invoice charge lines (v0.69.0) — amount vs. an independently-resolved `expected_amount` (from an accrued `shipment_cost_lines` row, a live `contract_rates` row, or a Detention/Demurrage pre-audit computed from `containers`' free-time fields + `container_events`), variance, and pending/matched/variance/approved/disputed status. Approving posts into the existing cost-line accrual/actualized lifecycle |
| charge_default_setups | Charge Defaults (v0.91.8) — a predefined BUY/SELL charge-line bundle scoped by optional `principal_id`/`movement_type` + a location dimension (`location_global` boolean, or exactly one of origin/dest region/country/location, enforced on save) |
| charge_default_lines | The setup's own charge/cost lines (type, charge_code from the fixed vocabulary, description, currency, amount, sort_order) — copied into `shipment_cost_lines` (`source='principal_default'`) on first match, never referenced live afterward |
| shipment_charge_defaults_applied | One row per shipment (`shipment_id` PRIMARY KEY, FK'd, ON DELETE CASCADE) — idempotency marker so a shipment's defaults are computed and applied at most once, even from concurrent requests (claimed atomically via `INSERT ... ON CONFLICT DO NOTHING`, see `lib/charge-defaults.js`) |
| validation_issues | A shipment's problems under today's rules (validation phase 5, 2026-12-19, §8.74): record_type, record_id, issue_key (field:rule:leg), field, rule, page, message, cause (JSON { kind, key, label, text, by, at }), cause_kind (indexed, what the bell filters on), raised_at, cleared_at, cleared_cause. One open row per problem (partial unique index); cleared rows stay. Written only by lib/validation/issues.js; not in the committed sample data |
| reason_codes | Reason codes (TKT-JD3KC8, 2026-12-13, §8.72): code (PK), label, functions (JSON: steer_against, steer_without, space_skip), needs_note (Other), sort, retired_at. `shipments.steering_reason_code` / `space_skip_reason` carry a code; one in use is switched off, not removed (the Active switch, 2026-12-21, §8.76: retired_at = inactive since; the last active code of a function stays on) |
| charge_codes | The Charge Codes list (K1, 2026-12-09, §8.70): code (PK), name (unique, any case), sides both / BUY / SELL, grp, aliases (JSON: carriers' codes and other names), retired_at. A cost line stores the NAME in `shipment_cost_lines.charge_code`; a line whose name isn't on the list is flagged (worked out, no column) and can't be posted, invoiced, adjusted, put on a statement or sent to the GL until corrected on the line Since 2026-12-21 an Active switch (§8.76): retired_at = inactive since; Other (OTH) can't be switched off or removed |
| gl_account_mappings | GL Export (v0.91.9) — Charge Code + Type (BUY/SELL) → GL Account, `UNIQUE(charge_code, type)`. The 3 standing control accounts (AR/AP/Unmapped) live on `app_settings` instead — 3 fixed keys don't earn a table |
| gl_export_batches | One row per completed GL export run (v0.91.9) — permanent audit trail (date range, row count, total debit/credit, unmapped count); never deleted, a re-export of the same range is a new batch, not an overwrite |
| customer_statements | Consolidated Statement Billing (v0.91.9) — one billing document spanning several shipments for the same customer; `customer_id` plain TEXT, no FK (matches `shipments.principal_id`'s own convention). Carries its own `filename`/`stored_name`/`size_bytes` — `shipment_documents` is hard-FK'd to one shipment so couldn't be reused Since 2026-09-30: issued by ONE legal entity (`entity_id`/`entity_name`, TKT-1E55AR); `total_amount` = NET, plus `vat_amount` and `gross_amount`; GL stamp `gl_exported_at`/`gl_export_batch_id` and Mark-as-Paid FX trio `paid_amount_original`/`paid_currency`/`paid_exchange_rate` (TKT-02776W). Since 2026-10-09 (TKT-IRH7WX) chased like an invoice: `owner_id` (whoever confirmed it), `last_reminder_sent_at`, `collections_alerted_at`, `collections_escalated_at` |
| customer_statement_lines | Snapshot rows (`shipment_id`/`cost_line_id` plain TEXT, no FK — same soft-reference idiom as `shipment_documents.source_cost_line_ids`) so a later shipment/container edit never retroactively changes what an already-generated statement says it billed Each line snapshots `vat_rate`/`vat_treatment`/`vat_amount` (TKT-1E55AR) |
| quotes | Quoting/RFQ pre-booking stage (v0.70.0) — precedes and converts into a real shipment. Lifecycle Draft (editable) -> Sent (locked, needs `valid_until` + 1+ lines) -> Accepted \| Declined \| Expired (hourly `expireStaleQuotes()` sweep, mirrors `expireStaleContracts`) -> Converted (Accepted only). `contract_id`/`contract_ref` optional — set when a matched contract was used as a pricing reference, not a hard link. `office_id` (v0.91.1, User Management redesign) — bare, no FK (matches `shipments.emo_office_id`'s own convention); office-scopes visibility via `applyOfficeScopedAccessFilter`, previously had NONE at all. On conversion resolves to the new shipment's `emo_office_id`/`imo_office_id` per that office's `department`. `quote_lines.quantity` must be a positive finite number (v0.91.1) — `0`/negative used to silently coerce to `1` or flow straight into negative SELL revenue on conversion |
| quote_lines | The quote's own customer-facing SELL price per line — kept independent of the referenced contract's live rate (a quote commonly already has margin added). On conversion, each becomes a new `shipment_cost_lines` SELL row, `source='quote'`, while the BUY side still comes from `importContractRates()` unchanged if a contract was referenced |
| opportunities | CRM pre-sales pipeline (v0.85.0) — precedes and converts into a real quote. Lifecycle New (editable) -> Qualified (editable) -> Converted (to Quote, Qualified only) \| Lost (from New or Qualified). No line-item child table — pre-pricing, real line-item detail belongs on the Quote it converts into. Only `title` is required; `customer_id` is optional (the same unresolved-customer pattern `quotes.customer_id` already established). `office_id` (v0.91.1) — same convention/purpose as `quotes.office_id`, carried into the new quote on conversion |
| shipment_milestones | Per-shipment milestone steps (estimated date, completion, note) |
| shipment_schedules | Saved sailings: carrier, vessel (name + IMO), voyage, ETD/ATD, ETA/ATA, transit days, isMock, source (search/generated), savedBy. `shipment_id` is nullable (v0.54.0) — NULL means an ownerless Schedule Generator "template"; set means a real shipment's own copy, whose `template_id` (self-referential, ON DELETE SET NULL) records which template it was copied from, if any |
| schedule_legs | Per-leg detail (pol/pod/etd/eta/vessel/voyage/service, `leg_order`) for a genuine multi-leg/TSP `shipment_schedules` row — 2+ rows makes it TSP; 0-1 rows means direct, same convention the sailing-search `legs[]` shape already used (v0.54.0) |
| schedule_shipment_links | Legacy many-to-one from the pre-v0.54.0 shared-schedule model (v0.37.0) — no longer written to (Generator-created schedules are ownerless templates now, copied via `template_id` instead of linked); old rows are left in place, harmless |
| shipment_services | Dedicated Services (Export/Import): side, service_type, status lifecycle, vendor, office, dates — Epic TKT-A5LUPD |
| shipment_loading_plan_lines | Per-container loading plan (planned date, sequence, notes) for a Loading service — Epic TKT-TBS7QD |
| haulage_stops | A Pickup/Delivery service's stops in order (§8.56): `container_id` NULL = the shared route, set = one container's own stops (`shipment_haulage_records.own_stops`); `purpose` (EMPTY_PICKUP, LOAD, WEIGH, CUSTOMS, FULL_GATE_IN, FULL_PICKUP, UNLOAD, EMPTY_RETURN, OTHER); the place = `customer_id` (live profile), `facility_id`, GPS, a typed name (moved waypoints) or none; `legacy_waypoint_id` |
| haulage_stop_times | Planned in/out and typed actual in/out per container and stop, the stop's own wall-clock time "YYYY-MM-DDTHH:mm" (PK stop_id + container_id) |
| facilities | Master Data → Facilities (§8.56): `source` smdg (id FAC-SMDG-<UN/LOCODE>-<code>, from the SMDG Terminal Code List, imported at run time — downloaded once on the first start, §8.57 — never deleted by an import; `valid_to` closes one) or manual (depots, a BIC/SMDG `code` optional); `kind` TERMINAL/DEPOT/OTHER; local only |
| reference_data_loads | One row per reference dataset the server loaded from `data/` (§8.57): `version` (hash of the parsed file), `row_keys` (JSON: the keys that file held), `rows_in_file`, `rows_added`, `mode` auto/full, `loaded_at`. A changed file adds only keys not in `row_keys`, so a deleted row stays deleted |
| shipment_screenings | OFAC/SDN screening results and override records. Since v0.58.0 covers all 13 party-role slots (4 fixed + 9 `shipment_parties`), not just Shipper/Consignee/Principal — each hit's `field` corroborates by both name-match and `customer_id`-against-`customer_screenings` |
| shipment_documents | Uploaded documents metadata (filename, type, label). `bl_surrendered_at`/`_by`, `bl_released_at`/`_by` (v0.90.0, House B/L Lifecycle) — post-issuance facts on a confirmed `BL01` row, same sparse per-doc-type idiom `paid_at`/`paid_amount` (FR01/FR02-only) already established. Idempotent, set via `PATCH .../bl-surrender`/`.../bl-release`, logged through the existing `entity_events` mechanism |
| document_templates | Document Template Editor (v0.90.0) — a free-form canvas layout scoped by `(doc_type, office_id?, carrier_code?)`, `BL01` pilot only. `fields` is a JSON array of absolutely-positioned boxes (bound to a shipment value or free text) or `type:"table"` repeating regions bound to `containers`. No DB-level `UNIQUE` on the scope triple (Postgres treats `NULL <> NULL`, so two generic rows wouldn't collide at the constraint level anyway) — the create route enforces it itself via `IS NOT DISTINCT FROM` |
| loop_codes | Loop Codes MDM registry (v0.90.1) — a carrier's named service loop (e.g. "AL1") + frequency/round-trip metadata. Gives a shipment header's live-derived `loopCode` string (`deriveLoopCode`, still just `shipment_schedules[0].service`) somewhere real to resolve against via `GET /api/loop-codes/resolve?code=`; no FK from either side, a miss is the normal/expected case |
| loop_code_ports | Ordered rotation for a `loop_codes` row (v0.90.1) — `port_unlocode` references `port_locations` directly rather than storing its own lat/lng (that table already has it for all 14,269 ports), `sequence_order` + optional `transit_day_offset` per stop. `direction` (v0.91.5, `'EB'\|'WB'`, default `'EB'`) — which of the loop's two directional legs the stop belongs to; a port can legitimately exist in both. Full-replace on save (Eastbound rows then Westbound rows concatenated into one flat `sequence_order`), not row-by-row CRUD |
| hs_codes | HS Codes MDM registry (v0.91.5) — curated real HS-6 codes (`code` PK, 6 digits), `description`, `hs_chapter` (2-digit, matches `duty_rate_chapters`' shape but deliberately no FK). Separate from `commodities` (internal cargo-grade catalogue) and from the duty-rate tables (chapter-level duty %). Local-only, not mirrored to the MDM microservice |
| status_log | Shipment status transitions (legacy, kept for compat) |
| entity_events | Generic audit log for allocations, carriers, contracts, lane steering |
| booking_escalations | One per escalation of a shipment's booking (at most one `open`/`instructed` per shipment, partial unique index): trigger (rejected / changed / no_answer), `holder_role`, instructions, `sailing` (the sailing the carrier turned down or changed, kept because rebooking overwrites the shipment's), `automatic` |
| booking_escalation_steps | Every step of an escalation (escalated, hand_over, instructed, booked, carrier_rejected, carrier_changed, …) with its message and actor |
| lane_steerings | The carrier order on a trade lane (origin_lane → dest_lane), for everyone (`customer_id` '') or one customer, over valid_from–valid_to, with `auto_switch` (the no-answer switch) and a `note` |
| lane_steering_options | A steering's options in `rank` order: carrier_code + contract_id (+ contract_number, note) |
| commodities | 294 Maersk freight commodity codes (Grades M/K/E/S/Q) |
| customers | Customer records with full address and contact details. `credit_limit`/`credit_terms_days`/`credit_hold`/`credit_hold_reason` (v0.57.0) — `credit_hold` hard-blocks generating a NEW invoice for shipments where this customer is Shipper/Consignee/Principal/the linked contract's Named Account; `credit_limit` is a soft over-limit warning only, computed live against confirmed FR01/FR02 invoices, never a hard block. `parent_customer_id` (v0.59.0, self-referential, `ON DELETE SET NULL`) — branch/subsidiary rollup; read via the shared `resolveCustomerGroup(customerId)` helper (walks to the root ancestor then every descendant), never a write-path merge. `is_nvocc`/`fmc_number` (v0.71.0) — flags a customer eligible for the "NVOCC" party role and its FMC (or equivalent) license number; `fmc_number` only persists while `is_nvocc` is set, same gating idiom as `classified_location`/lat-lng. `dg_emergency_contact`/`_phone`/`_provider`/`_reference` (2026-10-29, §8.44) — the shipper's own 24-hour dangerous goods emergency contact (DCSA EmergencyContactDetails), the only source for a DG booking and DG01; written only when a save carries `dgEmergencyContact` (`dgContactOf`). Also fully duplicated (own schema) in `services/customers/` since v0.84.0 — Postgres-backed (ARCHITECTURE.md §13, Phase 2), not a SQLite db file — see that section below |
| customer_contacts | Named people at a customer (v0.56.0) — name/title/email/phone/department, one `is_primary` per customer; replaces the old free-text-notes-only workaround. Also in `services/customers/` since v0.84.0 |
| customer_roles | Which of `ALL_CUSTOMER_ROLES` (v0.56.0) a customer is eligible for — `CustomerCombobox`'s `roleFilter` prop narrows pickers against this (soft filter, never a hard block). Confirmed dead (derived live from `shipments`/`shipment_parties` elsewhere) — deliberately excluded from the v0.84.0 Customer Service extraction and its toggle |
| contracts | Carrier rate contracts with IMDG class filters. `commodity_types` = comma-separated codes from Master Data → Commodities (blank saved as FAK = `9999`); shipments/quotes/opportunities `commodity_code` must be registry codes too (server.js `commodityCodeError`, checked only when set and changed) — exact matching, no free text (2026-09-30) |
| contract_legs | Legs per contract line with linked-port flags + haulage columns + loc types. `routing_id` (v0.68.0, blank = ungrouped) optionally groups a leg into a named `contract_routings` bundle. `leg_type` ('Pick-up'/'SEA'/'Delivery', '' = untyped = SEA) and `movement_by` (2026-11-07, typed legs, ARCHITECTURE.md §8.33): a Pick-up leg's From is the carrier's pick-up places (`pol_haulage_locations`, several, blank = anywhere; `pol` mirrors the first) of a kind (`pol_loc_type`, the shipment's location types, "CY" stored as Container Yard) by a mode; a Delivery leg the same at the To end; `pol/pod_carrier_haulage` are derived flags |
| contract_rates | Rate entries per contract. `routing_id` (v0.68.0) same optional grouping as `contract_legs`; `applies_to` (2026-12-13, §8.72, S10a): '' every container, reefer, dg — which of a shipment's containers the row prices (also in the Contract Management Service) |
| contract_routings | Named, ordered routing bundles for a contract (v0.68.0) — a lane bookable via several distinct physical paths (e.g. 3 different transshipment hubs), each independently priced via its own `contract_rates`/`contract_legs` rows. A routing keeps its id across contract saves (saveRoutings updates rows sent back with their id, inserts new ones, deletes only removed ones — both routes/contracts.js and the Contract Management Service); it used to regenerate every id on every save, silently orphaning `shipments.contract_routing_id`. Removing a routing a non-cancelled shipment uses is refused with 409 (checked in the monolith in both local and remote mode). Every leg belongs to a routing and every routing is ONE line (one connected chain, single pick-up/delivery, no duplicate lines per contract): `lib/routingLines.js` `normalizeRoutingLines` runs on every contract create/update (monolith + service copy in services/contract-management/lib/) and over all stored contracts at startup (`migrateRoutingLines`, idempotent, also links shipments to their line). Contract-wide rates (no routing) stay contract-wide. A payload without `routings` keeps the stored ones; a duplicate line is a 400. ARCHITECTURE.md §8.33. Editor: `src/components/contracts/RoutingLinesEditor.jsx` (Option 1 layout) + `src/utils/routingLines.js` (its lineKey must stay identical to lib/routingLines.js — a Vitest test checks it). `contracts`/`contract_legs`/`contract_rates`/`contract_routings` are also fully duplicated (own schema) in `services/contract-management/` — Postgres-backed (ARCHITECTURE.md §13, Phase 4), not a SQLite db file — see that section below |
| milestone_templates | Reusable milestone step definitions grouped by template key/carrier/lane |
| system_messages | Operational notices with severity and active date range |
| sanctions_entries | Denied-party entity records. `source` (already generic pre-v0.69.0, just never populated with anything but `'OFAC-SDN'` until now) also holds 11 more list names from the free US Consolidated Screening List (v0.69.0) — BIS Denied Persons/Entity/Unverified/Military End User Lists, State Dept ITAR Debarred + Nonproliferation Sanctions, 5 more OFAC-family lists. Every CSL-sourced row's `id` is prefixed `CSL-` so its own sync can safely scope a delete-then-reinsert without enumerating list names |
| sanctions_syncs | Sync history (timestamp, source, count) — one row per sync JOB (`'OFAC-SDN'`, `'CSL'`), not per list; the CSL job populates many `sanctions_entries.source` values from one sync |
| app_settings | Key-value store for server-side config (API keys, toggles, recurrence). `sso_client_secret`/`ai_api_key`/`ais_api_key` are masked on the way out — `GET`/`PUT /api/settings` (routes/system.js) never return their raw value to any caller, only a companion `<key>_configured` boolean; a submitted blank value for these 3 keys leaves the stored secret untouched (matches `smtp_password`'s own established pattern elsewhere), a genuine clear needs JSON `null` instead of `""`. Fixed 2026-09-03 audit — previously returned in full plaintext to any authenticated user, viewer role included. `sso_enforce_exclusive` (v0.90.1, TKT-8P35S0, default `'0'`) — when on alongside `sso_enabled`, `POST /api/auth/login` rejects every account except the `BREAK_GLASS_EMAILS` set before any password compare; its own dedicated admin-only route (`PUT /api/settings/sso-enforce-exclusive`) and the generic settings route both refuse to enable it while `BREAK_GLASS_EMAILS` is empty, the one way this flag could otherwise lock every admin out |
| users | Authenticated users: id, email, name, password_hash, role (legacy single), roles (JSON array — `parseUserRoles()`), is_active, last_login, all_offices (global office-visibility bypass), can_view_finance |
| user_scope_items | Per-user, per-role scope restrictions. `item_type`: `trade_lane`/`pol`/`country` (shipment pol/pod/lane matching, `matchesScopeItem()`) or, since v0.91.1 (User Management redesign), `branch_office`/`country_office` — a Branch/Country **office-visibility grant** cascading to every office under it (`resolveEffectiveOfficeIds()`, server.js), dual-path on country (an office's own `country_code` OR its branch's — ~75% of real offices have no `branch_id` set). `excluded` (v0.91.1) carves a grant back down (only ever overrides a cascaded grant, never a direct `user_offices` row). A real server-side `itemType` whitelist now exists on `POST /api/users/:id/scope` (routes/auth.js) — previously any string was silently accepted and silently matched nothing. Grants are role-blind (matches `user_offices`' own role-blind nature) — see `USER-MANAGEMENT-REDESIGN.md` for the full model |
| test_items | Dedicated test-case repository (separate from `tickets`); optional `shipment_id` FK |
| test_case_links | Test Case ↔ Story links ("tests" / "is tested by") |
| carrier_call_errors | One row per failed carrier call (§8.62) under its reference `ref` (CE-XXXXXX): code, received (yes/no/maybe), carrier, connection_key, operation, area (booking/si/vgm/health), shipment_id, user, http_status, words, network_code, ms, request (method + path, never a secret), answer, tries, wait_until (a timed-out booking request), resolved_at/how. Moved to the archive database after 90 days |
| carrier_connection_health | Each carrier connection's state (§8.62): ok / failing (two failures in a row) / unknown, consecutive_failures, failing_since, last success/failure (code, ref), last check, recovered_at |
| edi_messages | Per-shipment carrier EDI log (direction out/in, raw/parsed payload, `is_mock`). `raw_payload` = the canonical DCSA message; `carrier_payload` + `carrier_format` = what a carrier with its own API received or answered (§8.60), NULL for a DCSA carrier |
| container_events | FCL container lifecycle log (event_type, location, occurred_at, recorded_by) — Epic TKT-A5LUPD |
| shipment_parties | Additional party roles beyond the 4 fixed shipper/consignee/notify/principal columns (role, customerId, customerName, UNIQUE(shipmentId, role)) — Epic TKT-5XFCAP |
| shipment_side_offices | Additional Export/Import offices beyond the primary `emo_office_id`/`imo_office_id` columns (`side` Export\|Import, `office_id`, `UNIQUE(shipmentId, side, officeId)`) — `GET`/`POST /api/shipments/:id/side-offices`, `DELETE /api/shipment-side-offices/:id` (`routes/shipments.js`), gated by the same `canEditOfficeSide` check the primary EMO/IMO reassignment uses. `office_id` references `offices(id)` (RESTRICT, no cascade) as of the 2026-09-03 audit — previously had no FK at all, letting a deleted office silently orphan a row here with no error and no visible trace (the list route's own `JOIN offices` hid it) |
| master_bl_custody | The carrier's Master B/L as sent to the forwarder (2026-11-10, ARCHITECTURE.md §8.49), one row per shipment: `form` (PAPER/EBL/SWB, '' = derived), `originals_total`, `ebl_platform`/`ebl_reference`/`ebl_issued_to`, `pdf_document_id` + `pdf_check` (JSON), `print_document_id`, `stage`, `released_at`, `release_ref` |
| master_bl_custody_events | Each step of the carrier's Master B/L chain (RECEIVED, SENT, ISSUED, TRANSFERRED, SURRENDERED, RELEASED) with its `detail` JSON; undone steps stay (`undone_at`, `undone_by`, `undo_reason`) |
| bl_terms | House B/L terms and conditions (2026-11-10, ARCHITECTURE.md §8.48): per legal entity (`branch_id`, NULL = the organisation default) and language, one row per version — `text` (≤ 50,000, the eBL's termsAndConditions), `title`, optional PDF (`pdf_stored_name`/`pdf_filename`/`pdf_pages`), `is_starter`, `retired_at`. An issued House B/L keeps its version (`transport_documents.terms_id`); offices pick a default (`offices.bl_terms_default`) |
| customs_filings | Simulated AES/EEI (export) + ISF/AMS (import) regulatory filings, UNIQUE(shipmentId, filingType) so both coexist independently — Epic TKT-XW6TQK. `carrier_code`/`vessel_name`/`voyage_number`/`export_date`/`cargo_snapshot` (v0.72.0) — a snapshot of routing + priced cargo captured at Submit time, compared against the shipment's live values to flag a Filed/Accepted filing as stale if either has since changed. `cancelled_at`/`cancelled_by`/`cancel_reason` (2026-10-09): a Filed or Accepted filing can be cancelled with a reason (`POST .../customs-filings/:filingId/cancel`, status `Cancelled`) and reset to Draft from there, like a Rejected one |

## Key patterns
- **What a shipment relies on reports its changes (validation phase 5, 2026-12-19, ARCHITECTURE.md §8.74)**: `lib/validation/dependencies.js`
  maps each dependency (office, charge code, a carrier's times, contract, customer) to the rules it can break and the shipments
  relying on it; `ctx.validationIssues.dependantsChanged(kind, key, { label, text, by })` re-checks them in the background and
  raises or clears their kept problems (`validation_issues`), which the bell's "Needs a fix" and the header's "N to fix" point at.
  **A new path that deactivates an office, changes the Charge Codes list or writes a carrier's time calls it** (or goes through
  PUT /api/offices/:id, lib/charge-codes.js, lib/track-trace.js setLegTime, which do); **a new rule bumps `RULES_VERSION`**
  (lib/validation/issues.js) so the hourly re-check takes what it finds on old shipments as a new baseline, not news for the bell.
- **The shipment's rules are one rule set, on every path (validation phase 2a, 2026-12-04, ARCHITECTURE.md §8.64, epic TKT-H2C02L)**: `lib/validation/shipment.js` `shipmentProblems` is what POST and PUT /api/shipments check; never add a shipment field rule to one path only. Required on every path (the user's answer A): ports, carrier, contract type, a Central shipment's contract, shipper, consignee, principal, Incoterm, commodity, an active SE export office and SI import office; refused (B): ETA before ETD, and cargo ready after ETD on create. **A fix always goes through** (the user, 2026-12-04): `saveVerdict` refuses an edit that adds a problem, or one on a broken shipment that fixes none; Cancelled is never refused. Refusal: 400 `{ code: "VALIDATION", error, problems: [{ field, rule, page, message, added }] }`. Exempt: the QA import (on purpose). Quote conversion runs the same rules since phase 2b (2026-12-06): `GET /api/quotes/:id/conversion` says what the quote gives and lacks, the conversion dialog (`src/components/shared/ConvertQuoteModal.jsx`) asks only for that, and `POST …/convert` takes the fills (they go on the shipment only, never the quote); tests that convert fill the offices the rule leaves empty with `officeFills` (tests/helpers/quotes.mjs). Phases 2c–2e (§8.64): every leg write (DELETE too) runs lib/route-rules.js with the same save rule (`routeVerdict`: legs meet, a SEA leg with a vessel names its carrier); saved sailings refuse ETA before ETD (lib/validation/schedule.js); the container import refuses a number already on the shipment; a service type must be in `SERVICE_TYPES`; document generation checks the Documents page's prerequisites (lib/validation/documents.js). Taking a contract off makes the shipment **Pending** (Contracts & Schedules' "Save and remove the contract", the cargo-date guard); BOOKING_WITH_CARRIER covers Pending too. Why it came off is kept in `shipments.contract_removed` (`lib/contract-removed.js` nextContractRemoved: reasons route / dates / carrier / edit; Save route sends `contractRemovedWhy`) and shown on Contracts & Schedules as a banner (`ContractRemovedBanner`) until a contract is picked or the type is SPOT or Customer Own; **a new path that takes a contract off or settles it calls nextContractRemoved** (the PUT, the escalation rebook, attaching a spot offer do). **Tests: every shipment a test creates is complete** (parties, Incoterm, commodity; a Central one gets a real contract from `ensureContract`, tests/helpers/contracts.mjs / cypress/support/contracts.js).
- **A split part copies the shipment row column by column (C1, 2026-12-08, ARCHITECTURE.md §8.67)**: `lib/shipment-split.js` copies every `shipments` column except `NOT_COPIED`, so **a new column is copied to a split part unless you add it there** (add it when it is a number, a state or a hold that belongs to one booking). A copy (C3, §8.69, lib/shipment-copy.js) skips NOT_COPIED plus its own COPY_SKIP (dates, sailing, space, steering verdict, quote, declared value): a new column is copied by a copy too unless listed in one of them. The part's sailing is saved through `ctx.saveSailingFor` (the body of POST …/schedules) and its sea legs through the escalation's `replaceSeaLegs`; a new path that saves a sailing uses them. Putting a part back sends the first shipment's booking through `ctx.sendBookingUpdate` (the body of Send update) and waits for the carrier in `ctx.shipmentSplit.onCarrierState`, called last in `applyCarrierState`: **a new path that sends a booking update uses `ctx.sendBookingUpdate`**, and Send update refuses while a put-back is open on the shipment (409 `PUT_BACK_OPEN`). `ctx.carrierSailings` (one carrier's sailings: escalations, the no-answer switch, a split part, the demo spot desk) always merges the catalog with the carrier's or demo sailings, the same voyage once (TKT-YX752L, 2026-12-21: the catalog alone, often just the shipment's own sailing, hid the others); the plain sailing search keeps the catalog first.
- **A booking through Where to book or the contract search says so (phase 2 of TKT-DSWSBQ, 2026-12-13, ARCHITECTURE.md §8.72)**:
  the save carries `bookedFrom` ("where-to-book" | "search") with `steeringReasonCode`/`steeringReasonNote` and
  `overageAcknowledged`, and `lib/steering-booking.js` checks the price, the reason and the space before writing. **A new screen
  that books a contract from the steering or the contract search sends them** (ContractField's `booking`, `bookingFields`; the
  contract lookup's booking, src/components/shared/ContractLookup.jsx, §8.75);
  other paths stay unchanged without them. Prices for a shipment are the server's (`lib/contract-price.js`: Where to book's
  `price`, /api/contracts/match with `shipmentId` or `containers`), never a sum of the contract's rate rows. Reasons are
  codes from Master Data → Reason Codes (`useReasonCodes(fn)`), never a hard-coded list; past a configuration's space and
  overbooking is a warning (`OverageWarning`), never a reason and never a block.
- **A configuration's space has one reader (TKT-PH7H6Y, 2026-12-12, ARCHITECTURE.md §8.71)**: `lib/space-plan.js` (browser
  twin `src/utils/spacePlan.js`, parity test). `allocated_teu` is the typed **Confirmed TEU**; allocated by ISO week the space is
  the planner's TEU per week (`allocation_weeks`, read 'period' = spread evenly, or 'week' = the same every week), and an
  overbooking is planned into the weeks; by Period an overbooking is room on top (`overbookTEU`). **A new place that reads how
  much space a configuration has uses `spaceTEU` (the API's figure for the week shown) or the space-plan helpers**, never
  `allocatedTEU` alone and never `allocatedTEU × weeks`; the server's own SQL paths use `ctx.spaceForDate`, and a report over a date range `ctx.spaceConfigsIn` (§8.73). Totals over a date
  range use `teuOverRange` / `periodTeuOf` (src/utils/isoWeek.js, which read the planned weeks). The form's rules mirror the
  server's: `src/utils/spaceConfigRules.js` findClashes = routes/allocations.js resolveConfig (All overlaps every service;
  scope = a ticked line, an added pair, or an open contract's POL/POD).
- **A charge is a name from the Charge Codes list (K1, 2026-12-09, ARCHITECTURE.md §8.70)**: `lib/charge-codes.js` (`ctx.chargeCodes`). **A new path where a person types or picks a charge calls `ctx.chargeCodes.checkTyped`** (refuses an alias with `suggest`, 400 `CHARGE_NOT_ON_LIST`); **a new automatic path names a charge through `ctx.SERVICE_CODE_MAP[code] || "Other"` or `fromCarrierCode`** (the map is refilled from the list); **a new path that posts, bills, reverses, puts on a statement or exports a line refuses lines off the list** (`offList` + `needNames`, 409 `CHARGE_NOT_ON_LIST`). A line keeps the name (GL mappings, Charge Defaults and `charge_code_sides` key by it), so a name can't be renamed while lines use it. Screens pick from `useChargeCodes` (never a hard-coded list); `src/utils/chargeCodes.js` = the pure part of lib/charge-codes.js (parity test). Tests name charges by the list's names; `ensureChargeNames` (tests/helpers/charge-codes.mjs) adds one a test needs.
- **The BC01 is built in two places (C2, 2026-12-08, ARCHITECTURE.md §8.68)**: `src/utils/documentBuilders.js` (Generate Document) and `lib/documents/booking-confirmation.js` (the e-mail when the carrier confirms, `lib/booking-notices.js`); **change both together**, `src/utils/bookingConfirmation.parity.test.js` fails otherwise. The e-mails are sent from the end of `applyCarrierState`, not awaited; **a new carrier answer path goes through `applyCarrierState`** (or calls `ctx.bookingNotices.onCarrierAnswer` with the carrier message's own `edi_messages` id, which keeps it to one e-mail per message). A carrier's booking notifications are applied one at a time per booking (`inLane`, routes/carrier-webhooks.js), the out-of-order check on a fresh read inside the turn (2026-12-08: two at once could both pass it, and a late "amendment received" undid an "amendment confirmed").
- **Only a refusal signs out (2026-12-03, the sanity test; ARCHITECTURE.md §8.9)**: the app's check of a stored token (`restoreSession`, `src/utils/sessionRestore.js`) deletes it only when the server refuses the session (`sessionRefused`: a 4xx other than 408/429); no answer or a 5xx keeps it and asks again, behind "Reaching the server…" and then the "Cannot reach the API server" screen. Keep it that way: a new place that clears `cargodesk_token` on an error must check the status first. On the server, `auth()` answers 401 only for the token itself; a failure of its own lookup is 503, never 401 (the app reads 401 as "sign in again").
- **Completed and Cancelled shipments are locked (TKT-SPXTGR, 2026-10-09)**: `server.js` `shipmentStatusLock` is an `app.param("id"|"shipmentId")` guard that refuses every write to `/api/shipments/:id/<section>` on a Completed/Cancelled shipment with 409 `{code: "SHIPMENT_LOCKED"}`, so a NEW shipment section is locked without touching its route. Open sections are listed once in `LOCK_OPEN_SECTIONS` (cost-lines, credit-override, documents, messages, milestones, container-events, edit-lock, share-token, screen, screening, qa-export, copy: the last two only read the shipment) plus `containers/:id/events` and the carrier's Master B/L panel's `master-bl/custody/steps|undo`, `master-bl/pdf(/check)`, `master-bl/print` (2026-11-12, kept for the record; the rest of `master-bl` stays locked); add a section there only if it must stay writable after close. Routes that reach the shipment through the body or a child id call `ctx.lockedShipmentError(shipmentId)` themselves (`POST /api/containers`, `DELETE /api/schedules/:id`). `PUT /api/shipments/:id` refuses any change, status included (Cancelled is final; Completed can't be left either). Client mirror: `src/utils/shipmentLock.js` `isShipmentLocked`, folded into `canEditShipmentSide` (every side-gated page) and checked by Parties & Offices, Conditions and the header (no Edit action, a "{status} · locked" badge, a banner on Overview).
- **Cancelling a shipment needs its booking and filings cancelled first (2026-10-09)**: `PUT /api/shipments/:id` with `status: "Cancelled"` is refused with 409 `{code: "ACTIVE_ITEMS", activeItems: [{kind: "booking"|"filing", id, label, status}]}` while the carrier booking is Pending/Confirmed or a customs filing is Filed/Accepted (`activeItemsBlockingCancel`, routes/shipments.js). A Rejected booking doesn't block; the cancellation closes it out. `src/api.js` now puts `.status`/`.code`/`.body` on the thrown Error, and `App.jsx` shows the list in a pop-up (`cancelBlocked`) from both `handleUpdateShipment` and the Edit Shipment form.
- **Space Exceeded badge counts pending (TKT-4JU8C8, 2026-10-09)**: `recomputeSpaceBadge` measures a shipment not yet confirmed against everything else in its configuration's pool (confirmed + pending, the contract picker's `availableTEU` rule) and a confirmed one against the other confirmed bookings only, so a later pending booking flags itself rather than the shipment already holding confirmed space. Because one shipment now moves its pool-mates' badges, container add/edit/delete/bulk import, quote conversion and booking confirm/cancel/carrier response call `recomputeSpacePool(shipmentId)` (the whole pool), not `recomputeSpaceBadge`.
- **Dashboard consumption counts every booking on an active configuration (TKT-8RC5E2, 2026-10-09)**: Contract Consumption's bars/breakdown and the Overview's TEU-by-Carrier chart take the configurations active in the selected range and ALL shipments booked on them, whatever their ETD — the Space Configurations page's and the picker's numbers. Only the weekly trend is by ETD.
- **Statements are chased like invoices (TKT-IRH7WX, decided 2026-10-09)**: a confirmed `customer_statements` row gets dunning reminders (`runDunningSweep`), collections alerts/escalation (`runInvoiceCollectionsSweep`) and a row in Billing Performance and Invoice Collections (`shipmentId: null`, `statementId`, `shipmentIds`, `docType: "STMT"`). Its office — mail account, thresholds, escalation manager — is `statementMainOffice` (server.js): the export office of its shipments, the one with the largest share of its value when they differ. Its owner is whoever confirmed it. An override (`POST /api/customer-statements/:id/status-override`, stored in `invoice_status_overrides` under the statement id) may be recorded by a trade manager of ANY of its shipments' lanes who can also see the statement (TKT-6T97DY: every one of its shipments in scope; decided 2026-10-10, before which the route skipped the visibility check and a TM could override an invisible statement by id) — otherwise 404, as on every statement route. Amount = `statementAmountUsd` (gross of its lines, the AR figure). A shipment billed through a confirmed statement is never "missing" an invoice (`STATEMENT_BILLED_SHIPMENTS_SQL`, lib/mappers.js).
- **Space holds expire (TKT-K1RODK, 2026-11-17, plan board https://claude.ai/artifact/1NxW2Na8KtWLVbvLTSwMSq)**: a shipment linked to a space configuration whose booking request hasn't reached the carrier (no booking, Created, or a send that failed) only HOLDS that space: until the earlier of 5 days after taking it and 7 days before its ETD, never before the day after it was taken (`lib/space-holds.js`, `ctx.spaceHolds`; the fixed days are `HOLD_DAYS`/`CUTOFF_DAYS`, mirrored in `src/utils/spaceHolds.js`, parity test). A configuration may switch on its own rule (`allocations.hold_own_rule`, `hold_days`, `hold_cutoff_days`, `hold_action` release|flag). The hourly sweep (`routes/space-holds.js`, also at startup, `POST /api/space-holds/sweep` for tests with `shipmentIds`) ends due holds: `shipments.space_hold_outcome` 'released' (no longer counts) or 'flagged' (still counts); sending the booking request takes it again (`retake`, routes/edi.js). The take is recorded by `spaceHolds.sync`, which `recomputeSpaceBadge` calls, so every path that links/changes/clears a shipment's space records it. **Any new place that adds up a configuration's TEU must leave out released holds**: `countsSql("s","cb")` in SQL, `releasedHold(s)` in the browser. A booking whose request failed to send (Pending with `last_response_status = 'send_failed'`) is not sent for holds: read a booking's status for holds through `holdStatus` / `holdStatusSql` (the browser: `bookingSendFailed` on the shipment), never `cb.status` alone; `retake` runs after the send and only once the carrier has it (audit TKT-6B9UK4). ARCHITECTURE.md §8.63. Sweeps leave Completed, Cancelled and imported shipments alone. Tests: tests/space-holds.test.js.
- **A Cancelled shipment uses no space, booked or not (TKT-SQVGJ2 audit)**: every consumption sum (`loadTeuBuckets`, `recomputeSpaceBadge`'s siblings, `contractConsumption.js` `shipmentBucketOf`, the Dashboard's `consumedMap`) leaves out `status = 'Cancelled'` shipments. A never-booked one has no carrier_bookings row and used to count as pending for good.
- **"Issued" billing document = `ISSUED_BILLING_DOC_SQL` (`lib/mappers.js`)**: an FR01/FR02/CN01 counts as issued if confirmed, OR voided WITH `related_doc_id` (properly reversed by a CN01 — the original and its CN01 must both count so they net to zero). A bare manual void (no `related_doc_id`) was never issued. GL Export and the VAT Liability report both use it; any new revenue/tax report should too — filtering on `status='confirmed'` alone drops the reversed original and leaves the CN01's negative amount standing alone (a real GL Export bug found while building VAT).
- **Tax registration numbers live in two places, by design**: the SUPPLIER's is per legal entity on `branches.tax_registration_number`; the CUSTOMER's is NOT a customers column — it's the existing `customer_identifiers` table (type VAT, `is_primary`, per country). `resolveInvoiceTaxInfo(shipment)` (`src/utils/invoiceGenerator.js`) resolves both (branch via EMO office else IMO; customer = principal else consignee; primary VAT → any VAT → Tax ID) and every FR01/FR02/CN01 builder takes the result as `taxInfo`; the block is omitted when neither number is known. A reverse-charged line adds the "to be accounted for by the customer" note.
- **Contract rate reconciliation only replaces what the contract owns** (`buildCostLineReconciliation`, server.js): a replaceable line is an ACCRUED BUY line with source `contract` or `manual` (plus an unposted, unbilled contract SELL line). Any other line — posted/actualized, or from Charge Defaults, Merchant's Haulage, a carrier invoice, an adjustment — makes its charge `locked`: Overwrite neither deletes nor regenerates it (regenerating would duplicate the protected line), and a posted amount is corrected with Adjust. A charge not on the contract whose lines never came from it (`rate_snapshot_id` empty — it survives an edit, so it's how an edited contract line is told apart from a hand-added one) is `kept`; only a from-contract line can be `removed`. Deletes go by line id, never by charge code alone — the old charge-code DELETE wiped posted and Charge Default lines. The Reconcile modal applies with `action: 'selected'` + `take: [chargeCode…]` (one keep/take choice per changed/manual/new/removed charge, "suggested" defaults in `src/utils/reconcileChoices.js`); `overwrite`/`ignore` remain as API shortcuts. Rate snapshots are looked up by shipment AND current `contract_id`, and a snapshot for the current contract is the "already applied" marker: `autoImportContractCosts` (server.js — run on cost-line reads and when the shipment's contract changes) imports a Central contract once, silently, only when none of its charges already has a line; otherwise Cost Entry opens the Reconcile modal until the user applies (even "Keep everything as is" records the snapshot).
- **Dashboard → Contract Consumption is per carrier + contract number** (logic `src/utils/contractConsumption.js`, charts `src/components/dashboard/ContractConsumptionCharts.jsx`; the Steering tab is `SteeringReport.jsx` over GET /api/reports/steering, §8.39): stacked vertical bars (confirmed / pending / available in `HZ.available` purple) sorted by utilisation, a 6-week confirmed trend (chart or centred table), and a Recharts Sankey breakdown contract → references → confirmed/pending/available with an "Over allocation" inflow (conservation-safe, like ShipmentGpSankey) plus a per-reference table. A shipment counts through its space configuration (`allocationId`) only — the trend too (it used to key off the shipment's own contractId). One page-level TEU/% switch (localStorage `cd_dashboard_consumption_unit`) drives everything except the bar tooltip (always TEU + %); % = share of the contract number's total allocation in the period. Chart tooltips are portaled to `<body>` (backdrop-filter cards break `position: fixed`). The contract number comes from the live contract (`contractMap`), not the allocation's stale copy.
- **Where to book (Epic TKT-KFGL81, ARCHITECTURE.md §8.39)**: one answer (`ctx.whereToBook`, lib/where-to-book.js) for contract assignment, Lane Steering's Check and the escalation alternatives — never a second copy of the waterfall. Space configurations stay the source of space; a steering option reads the configurations on its contract (customer's own first; on a customer's own line only theirs if they have some there; none = order only, no cap). Free space = allocated − confirmed − pending, in the ETD's ISO week for weekly space (`space_basis = 'week'`, else cargo-ready date). The verdict (`shipments.steering_*`) is worked out on the server whenever a contract or space is saved — never sent by a screen; a screen only sends `steeringReason` (required in the UI, never blocking on the server; a reason alone doesn't re-judge). Dashboards adding configurations up use `teuOverRange`/`periodTeuOf` (src/utils/isoWeek.js), never raw `allocatedTEU`.
- **`shipments.space_selection`** — how the space configuration was picked in the contract picker: `suggested` (the same-contract suggestion's "Use <ref>"; since 2026-12-21 a routing of the reference the contract lookup tags Suggested), `direct`, `overbooked` ("Book here anyway"; since 2026-12-21 Book anyway after the lookup's warning), `''` = not recorded (pre-existing). Set via `spaceSelection` on POST/PUT /api/shipments (validated); a new allocationId without a stated choice resets it to `''`, and clearing the allocation clears it. The Contract Consumption reference table counts it per reference (steered / direct / overbooked / not recorded).
- **Contract picker: same-contract suggestion + overbooking** (since 2026-12-21 in the contract lookup's rows, `ContractLookup.jsx` + `src/utils/contractLookup.js`, §8.75: a full reference's row names the other reference that fits with the buy difference, and that one is tagged Suggested; past the space only the warning, no overage reason; the skip reason only where another row has room. The rest of this bullet is the original card design; rules still in `src/utils/spaceSuggestions.js`): when a space configuration can't fit the shipment's TEU, the card lists other configurations from the same `/api/allocations/match` result under the same carrier + contract number, each with pass/fail checks (named account vs principal, container types, DG, space) and the ocean-freight difference for the shipment's container mix. Booking the full one anyway goes through a confirmation pop-up that requires an overage reason (saved as `spaceOverageReason`, as before). `/api/allocations/match` returns a `contract` object per result (number read live from the contract — `allocations.contract_number` is a stale-able copy — plus ref, named account, container types, DG, OF rates per type). Callers pass `cargo={{ principalId, principalName, containers, commodityCode }}` (ShipmentFormPage) and the match also takes `loopCode` once the shipment has a sailing (ContractAssignModal). A space configuration ticks routing lines of one contract reference; a duplicate is the same line + loop + customer + commodity with an overlapping period (`resolveConfig`, routes/allocations.js — decided 2026-09-30; `checkOverlap` is gone), so two references under one contract number can each hold space on the same lane; the suggestion is how a booking gets steered between them. Customer-specific configurations sort first in the match. Available = allocated − confirmed − pending (`availableTEU`).
- **Space configuration form + loop rules** (`src/components/spaceConfig/SpaceConfigurationForm.jsx`, pure rules in `src/utils/spaceConfigRules.js` mirroring `resolveConfig`): carrier → contract number → reference radio → one loop (chips, only when the ticked lines carry loop codes) → routing-line checkboxes → Trade cards (first ticked line, Override kept; editing keeps stored lanes while the first line is unchanged) → customer (locked to the reference's named account, else optional `CustomerCombobox`) → commodity (the contract's types) → period with a validity timeline and per-line duplicate verdicts. No length limit on the period (the 90-day cap was dropped 2026-10-09, TKT-3WX973); only the contract's validity bounds it, on both sides. Loop swap: `revalidateSpaceLoop` (server.js) runs after POST/PUT/DELETE `/api/shipments/:id/schedules` and drops the SPACE link (never the contract) when the new sailing's loop no longer fits, logging `SPACE_UNLINKED` and returning `spaceUnlinked` (the Schedules page toasts it). Sailing search: for a shipment on a configuration, `SailingPickerModal` gets `requiredService`/`requiredHub` (hard filter with a "Show all sailings" escape, `data-testid="sailing-space-filter"`).
- **DatePicker with time**: pass `withTime` to get a native time input alongside the calendar in the same popover — `value` becomes `"YYYY-MM-DDTHH:mm"` instead of a bare date (defaults the time to `09:00` the first time a day is picked; reopening lets the time be adjusted independently). The calendar/nav logic internally still operates on just the date part, so every other `DatePicker` call site in the app is unaffected by this prop existing. Used by `LoadingServicePage.jsx`'s per-container planned date field, for both Loading and Unloading — reuse the same prop for any future field that needs date+time rather than building a separate picker.
- **Leaving a page saves first, every way out (validation phase 3, 2026-12-04, TKT-A5T5YD, ARCHITECTURE.md §8.64)**: an editor holding unsaved edits joins the registry with `useUnsavedChanges({ id, label, isDirty, save, reveal, enabled })` (`src/hooks/useUnsavedChanges.js`, several per page); `save()` validates and saves as the editor's own Save does and answers `{ ok }` or `{ ok: false, error }` (`shown: true` when it already toasted the refusal). navigate(), onHash (Back/Forward, the command palette; every change of address), Sign Out and idle sign-out run `runNavigationGuard()`, which first takes the focus off the field that has it and waits for saves reported with `trackSave(promise)`; `beforeunload` warns while `hasUnsavedChanges()`. **A new editor with its own Save button uses the hook; a field that saves on blur wraps its save in `trackSave`**; never write `window.location.hash` to leave a page without going through onHash. Leaving never does something final (post, actualize, adjust, reverse, mark paid, issue, release, void, undo): those dialogs stay off the registry. The New/Edit Shipment form is on it (no discard confirm; `onSave(…, { leaving })` doesn't open the new shipment); dirty means what the user changed, not what the form fills in itself. **Idle sign-out keeps nothing on this computer** (the user, 2026-12-04: no local draft, no cache): `runNavigationGuard({ keepGoing: true })` saves what passes, the rest is discarded and the sign-in notice names it; never add a local copy of unsaved edits.
- **Re-check on open (validation phase 4, 2026-12-04, ARCHITECTURE.md §8.64)**: `GET /api/shipments/:id/check` (`lib/validation/check.js`) runs the save rules over the saved shipment (its own, its route's, its current sailing's) → problems with `field` and `page`; App.jsx asks it on every shipment page (`useShipmentCheck`) and shows `ShipmentCheckSummary` under the header; pages mark the field with `CheckMark fields={[…]} check={check}` (`data-check-field`, so the summary's links find it) and dialogs with `FieldProblem`. **A new rule goes in lib/validation/*, never only in the check**: the check reuses the save rules. A field a new rule reads must be in useShipmentCheck's RULE_FIELDS, or the summary won't refresh when it changes.
- **» Advance bar (TKT-ACI6J1, ARCHITECTURE.md §8.45)**: `ShipmentAdvanceBar` calls `navigate(nextPageKey, id)`; "save" is `runNavigationGuard()`, the editor registry above. `navigate()` resolves `false` when it stayed put (the bar flashes red), `true` otherwise. While the bar shows it sets `--cd-advance-bar-w` on the root: `main#app-scroll-main`'s right margin and the toast stack's offset use it. A dialog covers the bar (z-index 150 < Modal's 1000) and blocks Alt+→; only a page's prerequisite lock passes `Modal keepAdvanceBar` (Carrier Booking / Customs Filing gates), which lifts the bar above its backdrop.
- **Escape closes the topmost `Modal`; a popup inside one must consume its own Escape**: `Modal` (primitives) listens for Escape on `document` and calls the same `onClose` as its × button, so a caller's guard (`() => !busy && onClose()`) covers Escape too. It closes only the TOPMOST modal (a module-level stack — a picker opened from a form closes alone), ignores `hideClose` modals (non-dismissible on purpose: server shutdown, and "Demo Data Reset" whose `onClose` forces a logout), ignores IME composition, and ignores any Escape whose `defaultPrevented` is already set. That last rule is the contract for everything that pops up inside a modal: **on Escape, if you closed something, `e.preventDefault()`** — then the first Escape closes your dropdown/calendar and only the second closes the modal. Done in `CarrierCombobox`, `CommodityCombobox`, `HsCodeCombobox`, `PortCombobox`, `OfficeCombobox`, `ContainerTypePickerModal` (input `onKeyDown`) and `DatePicker` (capture-phase `document` listener while open). Do it only when the popup was actually open, so an Escape with nothing to close still reaches the modal. Like ×, Escape discards unsaved edits — there is no dirty-form check anywhere. `ColumnFilter` and `ActionMenu` do not consume Escape (they live in tables, not modals); add it there if one is ever placed inside a modal.
- **Dropdowns inside Trade Horizon cards must be portaled (v0.91.5)**: a `backdrop-filter`/`filter`/`transform` on ANY ancestor makes `position: fixed` resolve against that ancestor instead of the viewport, so a dropdown whose coordinates come from `getBoundingClientRect()` lands off-target inside a glass card (found live on Equipment Type). Render such dropdowns via `createPortal(..., document.body)` and make the outside-click handler check BOTH the trigger and the portaled list's own ref — `ColumnFilter.jsx`, `HsCodeCombobox.jsx`, `ContainerTypePickerModal.jsx`, `DatePicker.jsx` (2026-10-21: the SI Cutoff calendar opened at the bottom-right of the screen) are the precedents. `CustomerCombobox` too since 2026-11-25 (the leg's "Pick up at" puts it in a glass card). `CommodityCombobox`/`PortCombobox`/`CarrierCombobox`/`OfficeCombobox`/`ActionMenu` still use the non-portaled form and share the risk (none sits directly in a glass card today; ARCHITECTURE.md M12).
- **Shared table system (v0.91.5)**: a Shipments-style list is `useTableQuery` (state + fetching) + `DataTable`/`TableToolbar` (rendering) on the client and `lib/tableQuery.js` on the server (`applyColumnFilters → applySearch → applySort → paginate`, plus a `/filter-options` route registered BEFORE `/:id`). Conventions that fail silently if broken: filter params are repeated keys, never comma-joined; a present-but-empty param means show nothing; checklist options come from the whole access-filtered set, not the current page. Also keep `filterKeys` a module-level array. Adopters: Quotes (the pilot), Contracts, Opportunities, Customers and Freight Audit (two tables) — all server-driven — plus Credit Overrides, the first CLIENT-SIDE one (a small, bounded, unpaginated list whose server computation is expensive and authorization-bearing: fetch it once, filter it with `src/utils/localTableQuery.js`; pick this tier only when the whole set is small by nature, and note that it makes no further requests while filtering); Schedule Search is the second client-side adopter, and a deliberately LIGHT one (it keeps its grouped layout, inline panel and BEST badge; `DataTable` cannot express grouping, expansion or per-row emphasis, and forcing it would have been the largest, riskiest option — the user chose the light one). `TableToolbar` omits its search box when given no `onSearch`, for a page whose own form is the search. Space Configurations is the only queued page (**agree the column set with the user BEFORE starting** — they asked to decide which columns are reworked; see ARCHITECTURE.md §8.23 for the impact assessment) (Credit Overrides is small but its rows come from an expensive per-request computation with a remote-customer branch — extract that into a function first). After swapping a page's list, **exercise row click, create and delete in a browser**: the modals below the list still call the old `load`/`doLoad`, which is now a runtime `ReferenceError` the build cannot catch (found on Opportunities — the page rendered fine and only threw on the first row click); a scope-aware no-undef pass over the file (Babel parse + `scope.hasBinding`) also catches it. **A column whose cell is a `Badge` must declare `align: "center"`** (as Shipments does for Contract and Status): `Badge` sets `alignSelf: "center"`, which overrides `DataTable`'s left alignment, so a badge in a left-aligned column floats to the middle of its cell while its header stays left. If the list endpoint you are migrating already has other callers whose params mean something different (Contracts' `carrier` was a partial match and an empty `status=` meant "no filter"), add a `/table` sibling endpoint rather than changing it — Quotes could change in place only because nothing else depended on its params. Set explicit column widths whose sum (plus the actions column and 40px padding) fits the ~1150px available at a 1500px viewport: `useResizableColumns` builds a fixed-pixel grid, so an over-wide table is silently clipped, not wrapped.
- **Trade Horizon is dual-theme (v0.91.5)**: `HZ_DARK`/`HZ_LIGHT` in `shipmentDetailTheme.js` (Shipment Details) and `DashboardPage.jsx` (Dashboard), each a mutable `HZ` object swapped in place by `applyHzTheme(dark)` / `applyDashboardHzTheme(dark)` — the same mutable-object pattern as `T`/`applyTheme`, all three driven from `App.jsx`'s `isDark`/`toggleTheme`. Style through `HZ.*` tokens only (incl. `goodPillText`/`infoPillText`/`violetPillText`/`chipText` for text on tinted pills, `cardBlur`, and `cardShadow`, which light glass cards need on their `boxShadow`; floating tooltips/popovers use `popoverShadow` instead, since `cardShadow` is `"none"` in dark); never hardcode a dark literal — including a `rgba(0,0,0,…)` shadow, which reads as a smudge on a light page. A floating tooltip/popover sits on `HZ.surfaceSolid`, never a hand-picked dark hex. Neutral tints are `HZ.tint` (inset tile), `HZ.hoverBg` (row hover) and `HZ.neutralBg` (neutral pill such as DRAFT/UNSCREENED): they lighten in dark and darken in light, since a `rgba(255,255,255,…)` tint is invisible on a white surface (the Dashboard's own `HZ` has `tint`/`hoverBg`/`track`/`restFill`/`surfaceSolid`/`chipText` for the same reason). Text on a solid accent or status fill (`HZ.cyan`, `HZ.warn`, `HZ.gradCyan`, a milestone colour) is `HZ.chipText`, never `#06111f`/`#04121c`: those fills are dark in light mode. A highlight colour is `HZ.amber`, never `#fbc531` (about 1.6:1 on white). `HZ_LEGACY_THEME` uses getters so it stays live after a theme swap. Command Center: its own module-level `let` palette, synced per render from `isDark`; status colours via `CRIT`/`WARN`/`GOOD`/`BLUE`/`INFO`/`TINT`, never a literal `#f0526b`/`#fab219`/`#22c55e` (light uses `LIGHT_STATUS`, Trade Horizon light).
- **`T` follows the page (2026-11-05)**: `App.jsx` computes `horizonPage` (shipment pages, `dashboard`, `home` with the Command Center on, `ccActive` state) and calls `applyTheme(isDark, horizonPage)` in its render body, so `T` holds `HZ_DARK_T`/`HZ_LIGHT_T` (src/tokens.js) there and classic `DARK_THEME`/`LIGHT_THEME` elsewhere. Every shared primitive, the top bar, the footer and the left nav follow automatically. `T` values must stay opaque hex (code appends `55`/`22` alpha suffixes). Faint text is `T.textFaint`, never `T.border` as a text colour; shape differences branch on `T.hz` (Btn, Badge, Modal, toasts, `inputBase` border/radius). A module-level object reading `T` freezes classic dark (wrong in light mode, and on every Trade Horizon page), so it must be a function called at render (`const th = () => ({ … })`, `style={th()}`). As of 2026-11-05 no file has one (14 files converted; a scope-aware Babel scan over all 164 `T` importers finds 0). Keep it that way. Field focus ring: the `cd-field` class (`FIELD_CLASS`, Form.jsx) + one injected CSS rule on `body.cd-hz`. Badge text keeps its case (no text-transform: badge text is data that specs look up). `GpBreakdownPanel` takes `summaryAbove` (GP Overview's Profitability card holds the figures; Reports passes nothing) and exports `gpTotals`. Recharts legends use `formatter={legendLabel}` so labels are muted text, not each series colour.
- **SPOT rates (Epic TKT-SRQF8R, ARCHITECTURE.md §8.38)**: a SPOT shipment or quote is priced on a carrier's spot offer (`spot_offers`, `lib/spot-offers.js`). Attaching, replacing and removing go through `ctx.spotOffers` only, never direct writes. That's what keeps `shipments.contract_ref` = the offer's reference and the offer's accrued BUY lines (`source='spot_offer'`, `spot_offer_id`) in step. The booking sends the offer as DCSA `contractQuotationReference` and never beside a `serviceContractReference` (exactly one, per the spec). An expired *digital* offer is refused (attach and Send Booking Request); an expired *classic* quote only warns (the user, 2026-10-21). Once a booking is Pending or Confirmed with the carrier, its offer can't change; a rebook to another carrier / a contract / another departure (digital) releases it (`releaseIfStale`). Carrier spot offers come only through an adapter with the `spot-rates` capability (`getSpotOffers`/`getSpotOffer`; the demo carrier's spot desk stands in) — the list is never saved, taking one reads it back from the carrier. A cancellation or no-show fee is accrued only when the carrier confirms cancelling a *confirmed* booking. Margin rules (admin + trade_manager only) suggest and check, never block. Quotes are office-scoped: a test acting as a non-admin on a quote must send `X-Office-Id`.
- **The main vessel and the carrier's changes (Epic TKT-O3YBNE, ARCHITECTURE.md §8.37)**: the main vessel is the sea leg with the longest transit (`lib/mainLeg.js` + `src/utils/mainLeg.js`, keep them identical). A shipment's vessel/voyage/IMO come from its main SEA leg (`syncShipmentFromLegs`), never the first; schedule searches headline a transshipment by its main leg (`withMainVessel`, `mainLegIndex`); every UI that shows a transshipment uses `LegRoles.jsx` (MAIN/FEEDER, legs in sailing order). Changing a shipment's sailing for a booking replaces its SEA legs (`replaceSeaLegs` in lib/booking-escalations.js), then `ctx.syncShipmentFromLegs` — don't write `shipments.vessel/etd/eta` directly. The carrier's DCSA confirmation is kept in `carrier_bookings.carrier_confirmation`; the Requested (A) vs Carrier (B) rows come from `lib/carrier-confirmation.js` (a detail DCSA doesn't carry is "missing", never "changed").
- **Booking escalations (Epic TKT-ASIYFL, ARCHITECTURE.md §8.36)**: everything happens in the shipment (Booking & Review panel, the Shipments list's Booking column, the bell) — there is no Escalations section, by the user's decision. Who may act as a role on a shipment is `canActAs` (lib/booking-escalations.js): OCC/BK and OCC/AY by the export side, CCL/CO by the import side, Trade/AY and Trade by lane — never re-derive it in a route. Anything that changes a shipment's carrier/contract/sailing for a booking goes through `rebook` (withdraws a same-carrier request, supersedes another carrier's, then `ctx.sendBookingRequest`). A carrier answer reaches escalations only through `applyCarrierState` (routes/edi.js), which records `confirmationChanges` BEFORE calling `onCarrierState` — keep that order. The four `booking_*` App Settings are admin-only and validated on `PUT /api/settings`, and their tab saves only on Save. Lane steering is written ONLY by admin and trade_manager (the user: never OCC/BK, OCC/AY or CCL/CO). The Recommended sailing (shortest transit, earlier departure on a tie) is one rule in two places, `recommendedSailing` (lib) and `recommendedIndex` (BookingEscalation.jsx): change both. Arrival is compared with `carrier_bookings.requested_eta`, not the shipment's current ETA. Tests that shorten `booking_no_answer_hours` (e.g. to "0.0002") must restore it, and assert on their own shipments' state, since the 5-minute sweep may get there first.
- **The booking follows DCSA Booking 2.0.4's state diagram (ARCHITECTURE.md §8.61, checked 2026-12-01)**: `applyCarrierState` sets the status from EVERY state that changed in one message (DECLINED with AMENDMENT_DECLINED → Rejected; CANCELLED with CANCELLATION_CONFIRMED and AMENDMENT_CANCELLED → Cancelled), never from one branch; a repeated PENDING_UPDATE / PENDING_AMENDMENT with a new feedback message is a new ask (recorded, new task). Send update refuses a COMPLETED booking, one whose cancellation we asked, and an amendment while the latest Master B/L isn't DRAFT / ISSUED / PENDING_SURRENDER_FOR_AMENDMENT (`AMENDABLE_TD`); Cancel refuses a COMPLETED booking; the poll sweep skips COMPLETED. The demo carrier plays every use case (asks twice, decline with an amendment, the full UC14, COMPLETED on surrender for delivery); `tests/dcsa-booking-states.test.js`.
- **CarrierBooking API Hub (epic TKT-88BNTD, ARCHITECTURE.md §8.60, 2026-11-27)**: DCSA Booking 2.0.4 stays the one canonical booking for EVERY carrier (built, `validateOutbound`, Conditions, as before). A carrier with its own API gets a connector (an adapter with `prepareBooking`; today only `cmacgm-bookingrequest-v1`) and a namespaced extension beside the body for what DCSA can't say (`lib/carrier-integrations/extensions.js`; stored in `shipments/containers.carrier_extensions`; business values only, never a code the connector can look up). routes/edi.js calls `prepareBooking` before recording anything (`problems` refuse, `warnings` are named, never refused); `GET …/carrier-booking/preview` runs the same without sending. The booking's state stays in DCSA terms; `edi_messages.raw_payload` stays DCSA and `carrier_payload` keeps what the carrier got. Build a connection's config only with `configOf(row)` and sign in only with `authHeaders` (lib/carrier-integrations/auth.js). CMA's rules live in its mapper (checked again, independently, by the demo CMA CGM); a CMA test needs the demo connection (`POST /api/test-tools/cma-sim/connect`) and must remove it in `finally`: it decides how every CMDU shipment is booked. Its screens (H8, 2026-12-01): the CMA details fold edits a whole equipment line (`lines` from `ctx.bookingLinesFor`, the request's own grouping), the empty's operator defaults to the Pickup service's trucker, "Before you send" sits beside Send on Details and holds Send while something is needed.
- **Carrier connection errors (story TKT-CDKTEN, ARCHITECTURE.md §8.62, 2026-12-02)**: a new carrier call reports its outcome to
  `ctx.carrierConnections` (`failed({ integ, carrierCode, operation, area, shipmentId, result })` with the HTTP layer's `result.failure`,
  or `worked(...)`), so the user gets a cause code and a reference and the connection's health stays true. Make a new carrier HTTP
  call through `dcsaCall` / `cmaCall` / `authHeaders` (they attach `failure`), never a bare `fetch`. A connection problem is never a
  DCSA state: the booking keeps the carrier's. Send update answers 409 NOTHING_CHANGED unless something the carrier receives changed
  or the carrier asked or changed the booking: a test that sends an update must change the shipment first. A booking request that
  times out is `send_unknown` (waits 30 minutes; then `resendAfterTimeout`). An older carrier notification than the newest applied
  (`carrier_event_time`) is ignored. Archived records (`lib/archive.js`) are kept forever; never add a delete path to the archive.
  A new sending route on a shipment goes into `IMPORTED_SENDING_PATHS` (server.js) and reports to `ctx.carrierConnections` like the
  others (withdraw-amendment had been missed: audit TKT-VD7QO9). A connection's saved secret goes only to the address it was saved for:
  `PUT /api/carrier-integrations/:id` refuses a changed token URL or base URL with the matching secret left blank (400, naming it;
  audit TKT-N5L146); keep that for any new secret field. `archive.move` ages by `ageColumn` when given (audit TKT-JR5KTC).
- **DCSA everywhere (Epic TKT-G2J60Z, approved 2026-10-11; plan ~/.claude/plans/wiggly-kindling-castle.md)**: every carrier data exchange AND the internal model follow the DCSA standards (reference.dcsa.org) — Booking 2.0, Bill of Lading 3.0 (SI, TD, eBL issuance/surrender/PINT), VGM 1.0, Track & Trace 3.0, Commercial Schedules 1.0, OVS 3.0, Arrival Notice 1.0, Port Call 2.0. Foundation in `lib/dcsa/`: `specs/` holds the vendored public OpenAPI files (runtime files — the Docker image copies `lib`; sources and versions in `specs/README.md`); `validate.js` checks any payload against them (`validateRequest(key, method, path, body)`, `validateSchema(key, name, value)` → `{ ok, errors }`) — validate every message sent or received, refuse what fails. A message CargoDesk *sends* uses `validateOutbound` / `validateOutboundSchema`, which also fail on any field the spec doesn't define (DCSA's schemas allow extra properties, so a misspelt field otherwise passes); a carrier's message uses the lenient ones; `codes.js` is the only source of DCSA states and codes (booking/SI/TD states, T&T v3 event codes, party functions, units, ISO 6346 equipment) — never type a DCSA code inline. `tests/dcsa-standards.test.js` re-extracts the code lists from the specs and fails on drift; run it after replacing a spec. Being rolled out phase by phase (TKT-2OCZ9C … TKT-N0RIAH); phases 0–1 are built (ARCHITECTURE.md §8.35). **Built-in DCSA carrier** (`lib/dcsa-simulator/`): a carrier with no DCSA integration of its own is played by the simulator, which `carrierIntegrationFor` returns as the fallback (`row.is_simulator`). It is always on outside production, and in production only with App Settings → Demo carrier (`dcsa_demo_carrier_enabled`). It is reached over HTTP like a real carrier, its bookings are `is_mock` and badged DEMO CARRIER, and it answers only from Test Tools → DCSA Carrier (in tests, `tests/helpers/dcsa-sim.mjs`: `bookThroughCarrier`, `carrierActs`). There is NO manual booking confirmation and NO eAdapter any more: the carrier's CONFIRMED confirms a booking and deducts space. So a test that needs a confirmed booking must give the shipment containers, a SEA leg with ports, an ETD and a contract number or quote reference (`contractRef`) — the request is spec-validated, including Booking 2.0's "Condition" rules (`bookingConditionProblems`), before anything is recorded — send the request, then act as the carrier. **Since the 2026-10-27 review (§8.41)** Shipping Instructions (3.0) and VGM (1.0) are real DCSA sends through `carrierIntegrationFor(code, 'shipping-instructions' | 'vgm')`, with no fallback when there is no connection; Track & Trace is 3.0 (`GET /events`). The booking is placed with the carrier's local office: the shipment's carrier booking office goes as `documentParties.carrierBookingOffice`, located at its own UN/LOCODE (the user, 2026-10-27 and 2026-11-16, §8.53). `edi_messages.raw_payload` of an outbound message is the DCSA body as sent, `parsed_payload` CargoDesk's summary. `tests/dcsa-messages.test.js` checks every outbound body with `validateOutbound`. **Phases 4–6 (§8.42, 2026-10-28):** SI COMPLETED means the B/L was surrendered for delivery — the carrier *accepts* instructions by drafting its Master B/L (`transport_documents.role='MASTER'`, routes/master-bl.js; every House B/L query filters `role='HOUSE'`); transport-document notifications may carry only the document's reference and the spellings VOID / SURRENDER_FOR_* (normalised). VGM declarations live in `vgm_declarations` with their evidence (VG02) and VG01 linked by `shipment_documents.vgm_declaration_id`. Milestones complete through `ctx.milestoneEvents.onEvent` with DCSA events (never call `autoCompleteMilestone` directly for an event a carrier reports); container events carry their DCSA classification. Track & Trace and vessel times go through `ctx.trackTrace`; a `dcsa_actual` leg time is the carrier's and AIS never overwrites it. Test data persisted at the demo carrier (vessel calls, events) outlives a test run: give each run its own voyage numbers. **Remaining phases (§8.43, 2026-10-28):** phase 2 was skipped by the user (shipment terms stay CargoDesk values mapped at the wire). An issued Master B/L is corrected by an amendment (`POST …/master-bl/amend`, only what differs). A container's equipment is its ISO 6346 code (`containers.iso_equipment_code`; 45' allowed, 2 TEU) and its seals a DCSA list (`containers.seals`, `seal_number` = the first) — read them with `containerIso` / `dcsaSeals` (lib/dcsa/codes.js), never rebuild them from size+type or `seal_number`. Shipping Instructions carry no reefer settings (SI 3.0 has none; they're the booking's). Carrier pushes go through `signedPush` (routes/carrier-webhooks.js); Port Call's lives at `…/port-call/events`. The carrier's Arrival Notice is `ctx.arrivalNotices` (lib/arrival-notices.js).
- **DCSA carrier integrations (Epic TKT-KG4E49; lifecycle built 2026-10-09, ARCHITECTURE.md §8.34)**: every carrier path goes through `carrierIntegrationFor(carrierCode, capability)` (server.js; 'booking' | 'tracking' | 'schedules'), which also makes `isEdiBookable` true. The adapter (`lib/carrier-integrations/dcsa-bkg-v2.js`, with `dcsa-ebl-v3.js` and `dcsa-vgm-v1.js` merged in) follows the published specs (dcsaorg/Conformance-Gateway: Booking 2.0, Shipping Instructions 3.0, VGM 1.0, Track & Trace 3.0, Commercial Schedules 1.0) — never add a field from memory, check the spec. A carrier's answer (notification or poll) goes through `applyCarrierState` (routes/edi.js), which records only a change. A request the carrier refused or never got leaves the booking Pending with `last_response_status` `send_failed`; that one may be sent again (any other Pending booking is refused with 409), and the route answers 201 with `carrierError`, which a screen must show as a failure, never as "sent" (audit TKT-CJNFID). Store Door (SD) comes only from the route: a Carrier's Haulage leg from or to a Door or GPS point (`lib/booking-doors.js`, §8.55); the shipper's or consignee's customer profile gives the address and the contact (on the place and on the party), and a profile that can't is refused before sending (`doorMissing`). Away from a door the shipper and consignee still carry their profile's address, contact, identifyingCodes and taxLegalReferences (`lib/dcsa/parties.js`), never refused for a gap; a FAK shipment sends its cargo descriptions as commodityType; `references` CR = the shipment id; a missing account number or agent contact is a `bookingWarnings` warning, not a refusal; the transport document and loading are `lib/booking-request-options.js`, sent only when stated (TKT-JV1SF2, §8.58). Never read `service_type` for the booking. **Since the gap review fixes (§8.59, 2026-11-24):** the ports, the VGM vessel and every printed port are the sea legs' (`lib/sea-route.js`), never `shipments.pol/pod` (the route's ends) or `shipments.vessel` (the main leg); one equipment line per ISO code and reefer set point (`equipmentLineOf`: a reefer is ISO type group R, not type `RF`), each with its own commodities; a DG container must state the nine DCSA facts (`lib/dangerous-goods.js`) or the booking is refused, never sent as false; a booking stating a sea waybill against a Master B/L release type that says otherwise is refused (booking and SI); the SI carries no dangerous goods (SI 3.0.3 defines none on the shipper's side); the House B/L names no carrier service contract. A confirmed booking the carrier changes with the same three states (a roll) is caught by `carrierChangedConfirmation` and runs the confirmed-with-changes path; PENDING_UPDATE / PENDING_AMENDMENT keep the carrier's feedbacks in `carrier_state`; both open an export-side Kanban task (`ctx.carrierTasks`), closed by itself when someone acts. The demo carrier rolls a confirmed booking (`rollOver`) and says what its desk finds missing (`deskCheck`). Booking & Review's banner is `src/utils/bookingBanner.js`. Once confirmed, a booking is addressed at the carrier by its booking number (`carrierRefOf`, routes/edi.js; DCSA requires it for a cancellation request and an amendment's withdrawal, and the demo carrier enforces it); only an unconfirmed request is withdrawn under its request reference. A carrier's Pick-up from a Terminal, Container Yard or CFS goes as the place of receipt (PRE), a Delivery to one as PDE (`carrierPlaceLegs`, lib/booking-doors.js), receipt/delivery staying CY. A door leg may name whose door it is (`shipment_legs.pol_customer_id` "Pick up at" / `pod_customer_id` "Deliver at", the user's P2 option A, 2026-11-25): that customer's address goes on the place and the positioning, the shipper/consignee party keeps its own details (DCSA has no contact on a place); a door in another country than the address sent is refused, another town is a warning (`doorPlaceCheck`). A carrier that confirms fewer containers than asked keeps the booking Confirmed; `carrier_bookings.confirmed_teu` is what space counts (`partialConfirmation`, lib/carrier-confirmation.js; the demo carrier's `confirmPartially`). The booking's other parties go as `documentParties.other` (N1 notify, N2 Also Notify Party, NAC the Central contract's named account; F1, 2026-11-25); the service contract owner is who SIGNED the contract with the carrier, never the named account (`contracts.signed_by_*`, "Signed by"; else the booking agent's legal entity; Customer Own: the principal). **Everything sent follows the vendored specs to the letter, the prose Conditions too (the user, 2026-11-25: "for as long as the integration and changes respect the DCSA standardization 100%")**: a shipper-owned container is its own line with its number and tare (refused without the tare); a non-operating reefer sends no settings; settings need the set point (refused otherwise); the eBL platform (`sendToPlatform`) goes only in the SI (`isElectronic`, `issueTo` with our id, ≤ 1 original), never in a booking, which has no `isElectronic`; the arrival window never with a `routingReference`; `bookingConditionProblems` holds the Conditions a schema can't. Check a new field's Conditions in `lib/dcsa/specs/` before sending it. HS codes go as `extendedHSCodes` with the deprecated `HSCodes` beside them. **Whenever the built booking request changes shape, raise `REQUEST_FORMAT` (routes/edi.js) and list the reshaped fields in `FORMAT_KEYS`**: every request records its format, and "changed since sent" compares an older one's reshaped fields with a baseline (`carrier_bookings.drift_baseline`), so CargoDesk's own change isn't reported as the shipment's. What changed since the carrier got the request is `bookingDrift` (`carrier_bookings.drift`, 30-minute sweep); an amendment is withdrawn by `POST …/carrier-booking/withdraw-amendment` (AMENDMENT_CANCELLED); a withdrawn or declined amendment's message no longer counts as what the carrier holds. Cancel tells the carrier first and changes nothing if it refuses (502); a CONFIRMED booking is only *requested* to cancel and stays Confirmed (`cancellation_requested`, blocks the shipment's cancellation) until the carrier confirms. Track & Trace (`routes/carrier-tracking.js`, mapping `tnt-mapping.js`): Loaded only at the POL, Discharged only at the POD, departure from the POL → Sailed; events go through `ctx.recordContainerEvent` (routes/shipments.js) like manual ones. Sweeps: booking poll every 15 min, Track & Trace every 30 min; admin triggers `POST /api/carrier-bookings/poll-sweep`, `/api/carrier-events/sync-sweep`.
- **Scratch country codes in tests come from ISO 3166's user-assigned ranges (2026-10-09)**: QM–QZ (and XA–XZ except XK, plus the "XX" not-found sentinel) are never real countries. Tests create, rename and DELETE their scratch country, so a random `Z?`/`Y?` code that lands on a real one (ZA/ZM/ZW, YE) deletes it — one did delete Zimbabwe from the dev DB, and `mdm-service-toggle` used "TG" (Togo). Stop the test if the scratch create is refused rather than carrying on against an existing row.
- **Tests that create Lane Steering lines or space configurations remove them afterwards** (Epic TKT-KFGL81): both change what every other shipment on that lane is offered (Where to book, escalations), so they are lookup rows, not verification data to keep. Date them well clear of real data (tests/where-to-book.test.js and steering-verdict.test.js use 2028) — overlapping steering windows for the same lane and customer are refused (409). A line made through the screen starts today, so a shipment it must cover sails relative to today, never on a fixed date (cypress/e2e/lane-steering.cy.js broke CI #137 the day after its fixed ETD).
- **Cypress in Edge 158 (2026-11-21)**: Cypress 15.21's own `window:confirm` answer no longer reaches a confirm the page raises, and the open dialog hangs headless Edge for good. A spec that clicks through a `window.confirm` stubs it on the page (`cy.window().then(win => cy.stub(win, "confirm").returns(true))`, as `spot-offers.cy.js`). The multi-spec crash moving to the second spec ("* is not a valid URL", Chrome/Edge 158) was a Cypress bug, fixed in 15.21.2
  (cypress-io/cypress#35195; the repo needs `cypress` ^15.21.2): it is also what turned CI's Cypress job red from run #142 (the
  runner image got Chrome 158), dying after the first spec with no failed test and no screenshot. One run over every spec works again.
- **CI runs Cypress in two parallel jobs (2026-12-21)**: one job had reached about 15 of its 20 minutes (CI #151). Each job is
  its own runner with its own empty database and runs the specs `scripts/cypress-shards.cjs` gives it, from the times in
  `cypress/spec-timings.json`. So **a spec must pass on an empty database on its own**: never count on what another spec
  created, since it may run in the other job. A new spec needs nothing (it runs, counted as the median time); refresh the
  times from a run's logs now and then (`node scripts/cypress-shards.cjs --update <log>…`) so the jobs stay even, and add a
  job by adding a number to the matrix's `shard` list. The Run Cypress step has its own 17-minute limit under the job's 20,
  so a run that hangs still uploads its screenshots. The jobs test the **built app** (`npm run build` with NODE_ENV=production,
  served by `vite preview` on :5173; vite.config.js's `configurePreviewServer` gives it the same `/api` pipe as the dev server),
  measured 28% faster than the dev server with every test passing. A spec must pass against both, since locally it runs
  against `npm run dev`: never count on React StrictMode's second fetch, which only the dev server makes.
- **A test never fixes a date that lies ahead of today (TKT-WZ9QM1, 2026-12-03)**: once today passes it, the contract it ends is expired by the hourly sweep (`expireStaleContracts`), can't be published and no longer matches. Use `inDays(n)`, a `VALID_TO` of the year after next, or for a scenario written in a future year `scenarioDay("2028-…")` (same ISO week and weekday of a year still ahead; `tests/where-to-book.test.js`). Past dates are fine. tests/TEST-PLAN.md §0 has the rule and how to run the suite with the clock moved forward.
- **Every test that creates a shipment provisions its own offices (v0.91.5)**: a CI database starts with no offices, and `emoOfficeId`/`imoOfficeId` are required, so call `ensureOffices()` (`tests/helpers/offices.mjs`, `cypress/support/offices.js`) instead of looking one up. CI's backend job sets `LOGIN_RATE_MAX: '1000'` — the 73-file suite exhausts the old 200 cap around file 60; the Cypress job stays at 200.
- **Office-side write gating (Epic TKT-Z0LB0W, v0.91.7)**: every shipment carries a computed `myOfficeSide` field (`"export"`/`"import"`/`"unrestricted"`, from `officeSideOf` in server.js, relative to the requesting user's own office) — the one thing every write route on a fixed-side page (Schedules, Cargo, Carrier Booking, Shipping Instructions) checks via `blockIfWrongSide` before accepting an edit. `src/utils/officeSide.js`'s `canEditShipmentSide(auth, shipment, side)` is the single client-side mirror every consuming page imports — never reimplement this check locally, that's exactly the "two engines computing the same permission and drifting apart" bug class this codebase has hit before. Container Events, and Cost Lines' own writes, are deliberately NOT side-gated (shared/unrestricted by design); Export/Import Services and Customs Filing gate by the record's own side instead of the page as a whole. `tests/office-side-permissions.test.js` is the regression suite covering all of it.
- **Charge Defaults (v0.91.8)**: `lib/charge-defaults.js`'s `applyChargeDefaults(shipmentId)`, called once from the top of `GET /api/shipments/:id/cost-lines`. A setup scopes by optional Principal/Movement Type + a Location dimension (Global, or exactly one of Region/Country/Location per side — enforced server-side, and rendered as 3 dedicated fields per side with live mutual-exclusion, never one smart lookup, per direct request: "some people can barely turn on a computer"). Matching picks the most-specific-of-3-groups, ties broken by most-recently-updated; skips any type+charge_code the shipment already has from any source. Region comes from `port_locations.zone_code`, not `countries.region_code` (empty on every seeded country).
- **Idempotent-per-row side effect: claim atomically, don't check-then-act**: when a function must run its side effect at most once per key (row) even under concurrent callers, don't `SELECT` to check then `INSERT` to mark — two callers can both pass the check before either inserts. Instead `INSERT ... ON CONFLICT (key) DO NOTHING RETURNING key` first; only the caller that gets a row back proceeds, everyone else returns immediately. `applyChargeDefaults` is the precedent (claims `shipment_charge_defaults_applied.shipment_id`, a real primary key, before computing anything) — reuse this shape for the next "run once per X" requirement rather than a fresh SELECT-then-INSERT.
- **One SELL line, one live billing document** (`lib/billing-holds.js`, TKT-2F19XD, decided 2026-09-30): a charge line may be on at most one FR01/FR02/CN01 (draft or confirmed) or one non-voided statement. Every billing path asks `billingHolds(costLineIds)` — statement generate + eligible-lines, `POST /api/shipments/:id/documents/generate`, and the cost-lines list (each SELL line carries `billedOn`). Invoice Entry's `generateInvoices` bills only `billableSellLines` (keeps the lines of the draft a regenerate replaces). Both generate routes pre-check, render the PDF (network I/O), then lock the shipments `FOR UPDATE`, re-check and insert in one transaction. A CN01 must pass its reversal lines as `sourceCostLineIds` — GL Export and the VAT report net the reversal through them. Any new billing path must call `billingHolds` too.
- **A shipment's legal entity = `entityByShipment`** (`lib/legal-entities.js`): EMO office's branch, else IMO's; returns name, currency, tax number and `standardVatRate`. VAT Liability, statements (one entity per statement), reverse-charge self-assessment and GL VAT all use it — don't re-derive the branch join inline. **Once a shipment is split (§8.52) a LINE's entity is `ctx.officeSplit.entityOfLines(lines)`** (a charge its issuer's, a cost its office's; a document issued after the split its `issuing_office_id`'s; else `entityByShipment`) — every report that buckets by entity uses that, not the shipment's.
- **The office split (§8.52, 2026-11-14)**: a shipment's money is split between its offices once `shipments.payment_terms` is saved (the Carrier Booking's payment terms card, or the booking request — `activate`, which saves them as shown); NULL = billed as before (one entity, one invoice to the principal). Until saved, `termsOf` takes the ocean freight's term from Freight Terms (Collect / Payable at Destination → COL, else PRE) and the rest from the Incoterm (D1, §8.58), so the booking never overwrites Freight Terms. Freight Terms itself is one of three values (`freightTermsValue`; read it only with `freightTermOf`, never a regex of your own) and follows the Incoterm until someone picks it (`incotermFreightTerms` / `followFreightTerms`: E/F Collect, C/D Prepaid; POST/PUT shipments and quotes and both forms, while the terms are unsaved; audit TKT-T3QZ6Z). The booking request saves the terms only once every check has passed (`activate` after the DG, door and DCSA checks), and `mayEdit` is false on a Completed or Cancelled shipment. Rules in `lib/payment-terms.js` = `src/utils/paymentTerms.js` (parity test): never re-derive a line's category, office, issuer or billed party elsewhere — read `split` on GET …/cost-lines or call `lineSplit`. A billing document holds ONE issuing entity and ONE billed party (`billingSplitOf` refuses others, 409); Invoice Entry makes one per pair (`generateSplitInvoices`). Changes go through PUT …/payment-terms (the OCC/BK of the export side, admins, operators), which logs History. A new path that creates cost lines should set `charge_side` when it knows the side (a code that names none defaults to Origin; Arrival Notice lines are Destination) and call `ctx.officeSplit.syncLineMarks(shipmentId)` afterwards (a split shipment's `payment_indicator` is its category's term, never what was sent); a reversal or adjustment copies `charge_side`, `responsible_office` and `payment_indicator`. A credit note passes `relatedDocId` to generate and inherits its invoice's issuer and billed party; confirming an invoice draft re-checks its split (409 if the terms or offices moved its charges); a charge on an issued document or a posted cost keeps its side and office. Tests: tests/office-split.test.js.
- **Carrier offices (§8.53, 2026-11-16)**: a carrier's local offices are `carrier_offices` on its profile (Master Data →
  Carriers), never customers and never party roles — the Line Agent (Export/Import) roles, the Carrier Agents page and
  `/api/carrier-agents*` are gone. Which office acts where is `carrier_office_coverage`; read it only through
  `ctx.carrierOffices` (`candidatesFor`, `check`, `effective`, `forBooking`), never with your own query, so the rule (port
  beats country, linked ports last, billing falls back to the booking/import office) stays one. A shipment holds a copy
  (`shipment_carrier_offices`): a new path that creates a shipment calls `ctx.carrierOffices.determine(id)`, one that
  changes its carrier or ports goes through PUT /api/shipments/:id or `syncShipmentFromLegs` (which call `refresh`), and
  nothing rewrites a shipment's offices because Master Data changed (decision E). The booking sends the booking office at
  its own UN/LOCODE, our account number for the export office's legal entity (`identifyingCodes` ZZZ) and `invoicePayableAt`
  = the billing office of the side paying the freight, at its live location (`withLiveBilling`; the Shipping Instructions and
  the Carrier Booking preview, GET …/payment-terms `payableAt`, read the same). Tests that write coverage remove it (lookup rows) and use a carrier
  code of their own.
- **Haulage stops (§8.56, 2026-11-20)**: a Pickup or Delivery run's places and times are `haulage_stops` / `haulage_stop_times`
  through `ctx.haulage` only (lib/haulage-stops.js); never write `shipment_haulage_waypoints` (moved once at startup, its
  routes gone) or the record's gate times. Every stop route answers with the whole plan (`planFor`), checks included — a
  screen draws them and never re-derives a check. Times are the stop's own wall-clock time; checks compare instants and
  are warnings only. The trucker is the service's vendor: a new path that sets a Pickup/Delivery vendor or a Trucker
  party calls `syncTruckerParty` / `syncVendorFromParty`; one that cancels or removes such a service calls
  `releaseTruckerParty` (a typed, non-customer vendor clears the party). A shipment delete removes its services and what
  hangs off them by hand (shipment_services has no key to shipments; audit A4) — a new table under a service needs
  `ON DELETE CASCADE` on its service_id or a line there, and a place in lib/shipment-transfer.js PARTS. A path that keeps a carrier confirmation calls `fillCutOffs`
  (empty cut-offs only). The SMDG terminal list is imported at run time and must never be committed (no licence; decision
  D); tests import fictitious rows and remove them (facilities are lookup rows).
- **Reference data loads itself (§8.57, 2026-11-22; the user: "with the first deployment all this data is seeded so that
  people do not have to run scripts constantly or upload manually files")**: `lib/reference-data.js` runs in the startup
  chain before the port backfills and listen(), and rebuilds the port caches when it added rows. The user's decisions: a
  changed file adds only its NEW rows (never overwrite, never delete, a deleted row isn't brought back); the mock vessels
  load outside production only; the SMDG list is downloaded once (retried until one import succeeded, no refresh); the
  denied-party lists' first sync stays manual. New reference data goes into `data/` plus a dataset entry in
  `lib/reference-data.js` (rows, keyOf, a multi-row insert) — never a script someone has to run. CI no longer seeds: its
  tests run on what the first start loaded, with `REFERENCE_DOWNLOADS=off` (no SMDG download on CI). `npm run seed` is
  the explicit full restore. The MDM Service seeds its own copy from `services/mdm/mdm.sample-data.json` (seedIfEmpty);
  keep that file's rows in step with `data/` (tests/mdm-reference-data.test.js checks the ZA/ZM/ZW and SGSIN rows).
  Reset Demo Data keeps `hs_codes`, `facilities` and `reference_data_loads` (routes/admin-reset.js PRESERVE_TABLES, audit
  R1): a table the loader fills, and its record, must survive a reset together, or the next start puts deleted rows back.
  Offices, branches, carrier offices, lane steering, margin rules, charge defaults, GL mappings, templates, loop codes, B/L
  terms and carrier integrations count as demo data (the user, 2026-11-23): a reset wipes them; don't add them to
  PRESERVE_TABLES.
- **Statements: Gross, VAT, Net** — every place a consolidated statement shows its three amounts (document columns, VAT summary, totals, New Statement + detail modals) uses that order, the user's convention (2026-09-30). Invoices (FR01/FR02/CN01) keep Net then VAT; ask before changing them. A statement's document reuses the invoice's `vatCell` / `taxDetailsBlock` / `reverseChargeNote`.
- **VAT in finance reports** (Epic TKT-XV4UHD): a confirmed statement counts as an issued billing document in GL Export, VAT Liability and FX Revaluation, read from the cost lines it bills (same source as an invoice). FX values documents at GROSS. A reverse-charged PURCHASE is self-assessed at `branches.standard_vat_rate` (output + input VAT, net zero; no rate = base-only + `selfAssessRateMissing`). GL Export posts VAT to `gl_control_account_vat_output`/`_vat_input` with AR/AP at gross and AR/AP = sum of the rounded rows (every entry balances); its VAT uses the VAT report's formula so the two agree. **Receivables are GROSS** — `computeArExposure` (outstanding AR, aging, committed exposure), `docAmountUsd` (dunning, Billing Performance, Invoice Collections) and Invoice Entry's Mark-as-Paid default all apply `vatFactor` (server.js, via ctx); a confirmed statement is a receivable too (in AR + aging, its lines out of committed exposure). An FR01/FR02/CN01 is deletable only while draft and its status only moves forward (no confirmed → draft, no re-confirming a voided one) — routes/shipment-ops.js `BILLING_DOC_TYPES`. A SHIPMENT with a confirmed/voided invoice or charges on a non-voided statement can't be deleted (409 → cancel it instead); an allowed delete takes its remaining documents (rows + files) with it. Tests: shipments that billed a customer now stay after cleanup, so remove their scratch office/branch with `retireOffice`/`retireBranch` (tests/helpers/offices.mjs), which deactivates when delete is refused — a leftover ACTIVE office would be picked by every later test's `ensureOffices()`.
- **Conditional-UPDATE claim for batch exports** (`runGlExport`, TKT-OBCQH7): build the candidate rows, then `UPDATE … SET batch WHERE gl_exported_at IS NULL AND id IN (…) RETURNING id` inside the batch's transaction, and export only what came back — the multi-row form of the claim-atomically rule above. A race like this can't be reproduced against dev pglite (a request that only awaits pglite queries runs start to finish before the next request is read), so prove it with an interleaving fake-DB unit test (`tests/gl-export-claim.test.js`), and check the test fails on the old code.
- **Register a specific route before a `:id` wildcard on the SAME resource — every time, no exceptions**: Express matches by registration order; `app.get("/api/foo/:id", ...)` registered before `app.get("/api/foo/bar", ...)` swallows a request for literally `/api/foo/bar` as if `"bar"` were an id. This exact mistake has now been made and caught twice on two different resources (`/api/shipments/compliance-hits` vs `/api/shipments/:id`; `/api/customer-statements/eligible-lines` vs `/api/customer-statements/:id`, v0.91.9) — the second time, in code written specifically to avoid the first. When adding any literal-path route alongside an existing `:id` route on the same base path, register the literal one first, and say so in a comment right there, not just in a memory of the first incident.
- **GL Export / FX Revaluation / Consolidated Statement Billing (v0.91.9)**: three financial-integration features, none replacing an existing workflow. GL Export (`lib/gl-export.js`) turns confirmed SELL invoices (`shipment_documents`, recognized on **confirm** — no per-line "posted" concept maps as naturally to revenue recognition) and posted BUY cost lines (recognized on **post** — no wrapping document at all) into a generic journal-entry CSV, via an admin-maintained Charge Code+Type→GL Account mapping (`gl_account_mappings`) plus 3 standing control accounts riding the generic Application Settings. FX Revaluation (`routes/fx-revaluation.js`) reports unrealized gain/loss (booked value vs. `toUsd()` at today's live rate) and realized gain/loss, the latter needing Mark as Paid extended with 3 new, fully optional columns (`paid_amount_original`/`paid_currency`/`paid_exchange_rate`) capturing what was actually received in the invoice's own currency — omitted, the route/modal behave byte-identical to before. Consolidated Statement Billing (`customer_statements`/`customer_statement_lines`) bills a customer once across several shipments, issued by one legal entity and carrying VAT (TKT-1E55AR). Statements are scoped like shipments: visible only when the caller can see EVERY shipment on one (`applyShipmentAccessFilter`; admin/operator unrestricted; no finance gate — TKT-6T97DY). All three found real bugs via their own test suites or live verification, not review — see this version's own CHANGELOG entry for the full list.
- **A colour/style lookup built from `HZ`/`T` must be a function, never a plain object (v0.91.7)**: both are mutable objects swapped in place by the theme toggle (`applyHzTheme`/`applyTheme`, no reload) — `const STATUS_COLOR = { Requested: HZ.warn, ... }` at module scope reads `HZ.warn` exactly once, at import time, and silently keeps that value forever regardless of later theme switches. Write it as `const statusColor = status => ({ Requested: HZ.warn, ... }[status])` instead, so each call re-reads the live object. Found and fixed in `ServicesPanel.jsx`, `DocumentsModal.jsx`, `CarrierBookingsTable.jsx` and `ShipmentDetailPage.jsx`'s `CostLineRow` helpers; the Customs Filing Details/Review pages' own `STATUS_COLOR` already used the safe form (storing the token *name*, e.g. `"cyan"`, and resolving `HZ[name]` at render time) — match that shape when in doubt. The same applies to a shared **style object** (`const card = { background: HZ.surface, … }` → `const card = () => ({ … })`, used as `style={card()}` / `...card()`), and it bites even without a toggle: `App.jsx` applies the saved theme in its mount effect, after every module has been evaluated, so a module-level value is always the dark one. Fixed 2026-11-05 in `HouseBlPanel.jsx`, `ImportContainersModal.jsx`, `BookingEscalation.jsx`, `CarrierComparison.jsx`, `SpotOffers.jsx`, `ShipmentArrivalNoticePage.jsx`, `ShipmentSchedulesPage.jsx`, `ShipmentDetailPage.jsx` (`RESULT_STYLE`, `PRIORITY_COLOR`, `STATUS_DOT`) and `DashboardPage.jsx` (`chartColor(i)`).
- **PortCombobox dropdown**: always `position: fixed` with `getBoundingClientRect()` to escape modal `overflow:auto` — `CarrierCombobox` and `DatePicker` (as of v0.40.1; portaled to `<body>` since 2026-10-21, so tests reach its calendar as `#<field id>-calendar`, with `withinSubject: null` inside a `within()`) follow the same pattern; any *new* dropdown/popover primitive should too, rather than `position: absolute`, which breaks the moment it lands inside any scrolling/clipped container
- **Paginated responses**: `api.ports.search(...)` returns `{ results: [], total, limit, offset }` — always use `.results`
- **Page-size dropdown (v0.78.0)**: `<PageSizeSelect value={limit} onChange={setLimit} />` (primitives) rendered next to `<Pagination>` on every table that scales with real usage — 50/75/100, one shared `cargodesk_page_size` localStorage key (not per-table). `GET /api/shipments`/`/linked-ports` use the same opt-in shape: omit `limit`/`offset` entirely and get today's bare-array response (every existing zero-arg caller, e.g. App.jsx's own shared full-array load, is unaffected); pass them and get `{results,total,limit,offset}` with `status`/`carrier`/`search`/`sort` also opt-in on `/shipments`. Small/bounded tables (a shipment's own cost lines, containers, milestones; org headcount) deliberately stay unpaginated or get lighter client-side slicing — see ARCHITECTURE.md §8.18 for the full scope split.
- **mapCountry** includes `portCount: r.port_count ?? 0` from a LEFT JOIN in GET /api/countries
- **Migrations**: safe `try/catch` array in server.js startup — add new columns there
- **Backfill**: `backfillPortCountryCodes()` IIFE runs on startup
- **Toast**: `import { toast } from './toast'` → `toast.success/error/warning/info(msg)`
- **Version**: update `src/version.js` + `CLAUDE.md` + `README.md` + `package.json` on every release — `GET /api/health`'s own `version` field reads `package.json` directly, not `src/version.js`, so the two can silently drift if only the frontend-facing file is bumped
- **Before cutting a release** (version bump + CHANGELOG entry, before the batch push): ask the user whether they'd like a shipment-domain gap-and-dead-code audit pass first — see ARCHITECTURE.md's audit log for the ongoing practice and what it's already found (18 real bugs across the first extended pass, severity ranging from dead code to five CRITICAL findings — a systemic authorization bypass, a silent-orphan cascade-delete gap, an AI-agent tool-execution scope bypass, a live-reproduced Sankey-diagram crash on the GP Overview/Reports pages, and a plaintext-secret leak in Application Settings — sso_client_secret/ai_api_key/ais_api_key readable by any authenticated user, viewer role included). This is a real user decision each time, not something to decide silently either way.
- **Before starting a genuinely open-ended or ambiguous idea** (a new feature, a workflow change, anything with more than one reasonable shape — not a scoped bug fix or a one-line tweak, which don't need this) — iron out the details together first: ask a real round of clarifying questions, define one concrete example together, agree on the resulting workflow, *then* implement. Established 2026-09-05, direct request, after this exact pattern (real example > more prose, ask rather than guess) repeatedly proved out on this project's own features — see the TMS Playbook artifact's own Section 4/5 for the fuller writeup of why. Applying it to *everything* including trivial asks was explicitly considered and rejected — that would trade a real problem for a slower one.
- **Routing term**: computed in `syncShipmentFromLegs` from carrier-covered legs only — `legs.filter(l => l.movement_type !== "Merchant's Haulage" && l.movement_type !== "Customer Arranged")`; format `DR-CY`, `PT-PT`, `DR-DR`; `LEG_LOC_ABBR = { Door: DR, Terminal: PT, Container Yard: CY, CFS: CFS }`; stored as `routing_term` on shipments; `mapShipment` uses `r.routing_term || SVC_ABBR[r.service_type]`
- **Leg schema (shipment_legs)**: `leg_type` (Pick-up/SEA/AIR/RAIL/Feeder/Delivery), `movement_type` (Carrier's Haulage/Merchant's Haulage/SEA/Air Freight/Rail/Feeder), `pol_loc_type`/`pod_loc_type` (Door/Terminal/Container Yard/CFS), `movement_by` (Barge/Rail/Truck/Vessel/Air); `LEG_TO_MOT` in routes/shipments.js derives `mot` from `legType` (Pick-up/Delivery → ROAD, SEA → SEA)
- **A SEA leg runs terminal to terminal; a route meets end to end (2026-11-03)**: both ends of a shipment SEA leg are Terminal, always — the leg routes force it (`seaLegLocType`, routes/shipments.js; GPS Coordinates stays a 400), the legs table shows a fixed "Terminal" (`legLocType`, src/utils/legLocation.js), and `backfillSeaLegTerminals` (server.js) corrected open shipments at startup. A container yard, CFS or door is reached by its own Pick-up/Delivery leg. The routing term is one rule, `routingTermOf` (server.js). `legChainProblems` (src/utils/legChain.js) checks each leg starts where the previous one ended (same place AND location type) and no date runs backwards (ETD/ATD vs ETA/ATA; an actual is never judged against another actual): shown live under the legs table, and it blocks the Contracts & Schedules Save and the New/Edit Shipment form. Not enforced server-side — legs are saved one at a time. Shipment legs only: a contract's sea leg still carries Door/CY as its service term.
- **Contract search by routing term: carrier haulage on location AND type (2026-11-05)**: the routing term comes from the first and last location on both sides. A shipment's Pick-up/Delivery leg by Carrier's Haulage sends its location and type (`deriveHaulageNeeds` → `pkuLocType`/`delLocType`, GPS counts as Door; query built once by `haulageMatchParams`, ShipmentFormPage.jsx; server copy in lib/where-to-book.js `forShipment`), and a contract line must offer carrier haulage of that type there (`contract_legs.pol_loc_type`/`pod_loc_type` — one left at Terminal is a terminal pick-up, no special case). No carrier haulage on the shipment = POL/POD only, exact codes, whatever the line offers. `findMatchingContractLegs` (server.js AND services/contract-management — keep identical) also takes `allowLinked`: a Lane Steering line's `allow_linked_ports` widens its options' lines in Where to book; otherwise linked ports only where the contract line allows them. Schedule Search's DR/CY terms filter by the same type (GET /api/contracts, both copies). Sailings follow the contract line: its own transshipment ports in order plus direct sailings, others behind "Show all sailings" (`sailingFollowsLine`, src/utils/sailingRouting.js; `useContractLineHubs`; SailingPickerModal `routingHubs`). Tests: tests/contract-haulage-types.test.js, sailingRouting.test.js.
- **Contract leg loc types**: `pol_loc_type` / `pod_loc_type` columns on `contract_legs` (Terminal default); since 2026-11-07 they matter on a typed Pick-up leg's From / Delivery leg's To only (SEA legs are Terminal), in the shipment's names (Door, Container Yard, Terminal, CFS); persisted via `saveLegs` in routes/contracts.js
- **0.91.13 release audit fixes (TKT-YZ2EON, 2026-11-07)**: a Central shipment's contract can't be taken off while the carrier booking is Pending or Confirmed (PUT /api/shipments/:id 409 `BOOKING_WITH_CARRIER`; Contracts & Schedules' Save refuses in the "Can't save yet" dialog instead of offering the drop). POST /api/shipments and quote conversion store the creator's active office as `controlling_office_id` when it is neither EMO nor IMO and none was sent, so the creator still sees the shipment. A contract Pick-up leg needs its To, a Delivery leg its From (`lineProblems`). Dashboard contract chips use `legChipLabel`. Tests: tests/release-audit-0913.test.js, contract-typed-legs, routing-lines, schedules-route-dialogs.cy.js.
- **The principal follows the incoterm (2026-11-13, ARCHITECTURE.md §8.51)**: one rule, `lib/incoterm-principal.js` + its browser copy `src/utils/incotermPrincipal.js` (change both; the parity test runs them side by side): C/D terms → the shipper, E/F → the consignee, for a principal that is empty or the implied party; one someone chose never moves. The server applies it on create, on EVERY `PUT /api/shipments/:id` (the Conditions and Parties pages send the old principal back) and on quote conversion; the screens apply it too and send the result, and the server still records that as the rule's move (History `meta.reason`). Party names are in `TRACKED_FIELDS` (History). A principal change re-judges the steering verdict and returns `principalNotice` when the contract or space is named for another customer (App.jsx toasts it; never a block). The invoice's Bill To is `invoiceBillTo` (principal, else consignee — what `generateInvoices` bills); a credit/debit note goes to its invoice's `responsibleParty` via `shipmentBilledAs`, never the principal now. A new screen that edits the incoterm or the parties uses `withFollowedPrincipal`, not its own copy. Tests: tests/incoterm-principal.test.js.
- **An imported shipment sends nothing (QA export, 2026-11-13, ARCHITECTURE.md §8.50)**: `shipments.imported_from` <> '' marks a shipment imported from another system's export (real production contacts and carrier references). A NEW route that sends anything (email, EDI, webhook, a carrier or eBL platform call) must either go through `carrierIntegrationFor` / `sendViaOffice` (both refuse inside `importedShipmentContext`) or be added to `IMPORTED_SENDING_PATHS` (server.js) for a clear 409 `IMPORTED_SHIPMENT`; a NEW sweep (timer) must leave imported shipments out in its own query (`COALESCE(s.imported_from,'') = ''`), since sweeps run outside any request. A new table that hangs off a shipment belongs in `PARTS` (lib/shipment-transfer.js), in foreign-key order, or the QA export silently leaves it out. Tests: tests/shipment-transfer.test.js.
- **Terms + carrier's Master B/L audit fixes (TKT-GC05AS, 2026-11-12, ARCHITECTURE.md §8.48/§8.49)**: the carrier's Master B/L steps at origin are the export side's to record AND undo (`isOriginStep`, `atOrigin` on each `next` and event), as are its PDF, by-eye check and print. On a Completed/Cancelled shipment …/master-bl/custody/steps, …/undo, …/master-bl/pdf, …/pdf/check and …/print stay open (`isOpenOnLockedShipment`; the user: US document retention); PUT …/custody and routes/master-bl.js stay locked. Client side: `canActOnShipmentSide` (src/utils/officeSide.js) is the side rule WITHOUT the lock, for exactly those; everything else keeps `canEditShipmentSide`. A new carrier's PDF or copy voids the one it replaces; deleting or voiding the panel's MB01 calls `ctx.carrierMbl.onDocumentGone`. An uploaded BL01 is issued with the House B/L panel's terms pick (PATCH …/documents/:docId `termsKey`, else the office default; never the starter text; stored as `terms_id`). Stopping a terms language clears it from offices' defaults; the office PUT validates only a changed `blTermsDefault`. The template editor's "Terms reference" field = `blTermsReference`. Step dates: the user's own day, server allows UTC + 1.
- **Typed contract legs (2026-11-07, option D of mockup ff9c67cb)**: the contract editor's Leg column is a choice (Pick-up / SEA / Delivery; `applyLegType` puts it in the line's order and refuses a second Pick-up / Delivery); one rule for a line's order, `lineProblems` (lib/routingLines.js = src/utils/routingLines.js, the service copies the server file), refused on save with `lineProblemsError`. The shipment asks with its side's Carrier's Haulage leg WHEREVER it sits (`carrierPickUpLeg`/`carrierDeliveryLeg`, ShipmentFormPage.jsx; lib/where-to-book.js `forShipment`), now with `pkuMode`/`delMode`; `findMatchingContractLegs` (server.js + service, identical) walks SEA legs and judges the Pick-up leg before / Delivery leg after the run on place, kind (canonLocType) and mode. GET /api/contracts' POL/POD filter and the Contracts table's routes read SEA legs; Schedule Search's DR/CY terms read the typed legs. Old shapes are typed by the startup normalization (`typeLegacyRun`). ARCHITECTURE.md §8.33.
- **Trade lane column**: `longestLane(unlocode)` picks the most specific lane code (longest string) from `portLanesMap[unlocode]` Set; `tradeLane` in `mapShipment` = `polLane → podLane`; `SVC_ABBR` maps service_type to short codes: Port-to-Port→P2P, Door-to-Port→D2P, Port-to-Door→P2D, Door-to-Door→D2D
- **Theme**: `T.surface`, `T.bg`, `T.text`, `T.textMuted`, `T.accent`, `T.border`, `T.success`, `T.danger`, `T.warning`, `T.info`
- **VesselField**: named export `{ VesselField }` not default
- **EntityHistoryModal**: accepts `entityType`, `entityId`, `title`, `headerContent`, `onClose`; bridges to `shipment_events` for type="shipment", else uses `entity_events`
- **Route matching**: `allocationRouteMatch(s, a, contractsById, linkedPortIdx)` in tokens.js — defers to the allocation's contract legs (`polLinkedAllowed`/`podLinkedAllowed`) for linked-port expansion; falls back to exact pol/pod equality when no contract is loaded
- **contractMatch**: `contractMatch(s, a)` — priority: contractId exact > contractNumber/contractRef string > contractType === "Central Contract"
- **Contract legs loaded on demand**: SpaceConfigurationsPage fetches `api.contracts.get(id)` for each unique allocation contractId and caches in `contractsById` state
- **Shipment scope guard (2026-09-03 audit)**: every route with a `:id`/`:shipmentId` URL param is automatically scope-checked against `applyShipmentAccessFilter` via a global `app.param()` callback (`shipmentScopeParamCheck`, `server.js`, registered right after `applyShipmentAccessFilter`'s own definition) — a leading `SHP-` check makes it a no-op for every other entity's id (offices, contracts, customers, ...), so it's safe as a single app-wide registration despite this codebase having no per-file sub-routers to scope it to instead. Closed a real, confirmed gap where 70+ per-shipment sub-resource routes (cost-lines, documents, milestones, customs-filings, ...) never replicated the same check `GET /api/shipments/:id` always had. **A new route with a `:id`/`:shipmentId` param is covered automatically — nothing to add by hand.** Applies to every HTTP method, not just reads.
- **Auth token**: stored in `localStorage` under key `cargodesk_token`; decoded with `jwt.verify` in `auth()` middleware factory; `api.auth.login(email, password)` → `{ token, user }`
- **useAuth()**: `import { useAuth } from './AuthContext'` → `{ user, activeRole, canEdit, isAdmin, isViewer, isOccBk, isTradeManager, isSales, activeOffice, userOffices, allOffices }`; `canEdit = effectiveRole !== "viewer"` — use this single boolean to gate all write actions
- **Role hierarchy**: `{ viewer: 0, occ_bk: 1, trade_manager: 1, sales: 1, operator: 2, admin: 3 }` (`ROLE_RANK_SV`/`ROLE_RANK`, server.js/App.jsx) — occ_bk/trade_manager/sales are co-equal, non-hierarchical specialty roles tied at rank 1, not rungs on the admin/operator/viewer ladder; a multi-role user's `X-Active-Role` downgrade is membership-based (`jwtRoles.includes(requestedRole)`), not rank-based — a rank comparison silently fails to treat switching between two tied roles as a real downgrade (2026-09-12 fix, see User Management redesign below)
- **ActionMenu null guard**: ActionMenu returns `null` when `items` is empty — safe to always render it with conditional items spread: `...(canEdit ? [{ ...}] : [])`
- **Admin seed**: on first startup, if no users exist, server seeds a default admin: `admin@cargodesk.com` / `admin123` — warn users to change this
- **Fallback / test admin accounts**: this dev DB has diverged from the seeded default above (its password was changed at some point), so two standing accounts exist for recovery/verification — leave both alone otherwise: `fallback-admin@cargodesk.local` (break-glass admin — stable, not meant to be reset; password stored outside this repo — this file is committed to a public GitHub repo, so it never holds a real credential in plaintext) and `claudeagent@localhost` (role admin — Claude's own account for CDP/browser verification during sessions; safe to reset its password when needed for a verification pass)
- **bcryptjs**: password hashing uses `bcryptjs` (pure JS, no native deps); `POST /api/users` returns `{ ok: true }`, not the created record — reload the list after create/edit
- **Kanban ticket nesting**: `parent_id` self-referencing FK on `tickets` — Epic → Story → sub-task; parent picker in TicketModal; breadcrumb chip on TicketCard and TicketPreview; children list with progress bar in TicketPreview; clicking a child navigates the preview panel
- **Kanban Epic progress ring**: SVG ring on Epic cards showing X% of child tickets done; computed from `allTickets` prop passed down from KanbanPage
- **Kanban assignee**: `assignee_id` FK → `users.id`; `GET /api/tickets` LEFT JOINs users so `assignee_name` and `assignee_initial` are always in the response in local mode (`TICKET_JOIN` SQL fragment, routes/kanban.js) — in remote mode (`kanban_source='remote'`, v0.82.0+) the Kanban Service returns a raw `assigneeId` with no name attached (it owns no `users` table), and the monolith's new `resolveAssigneeNames()` helper (`server.js`, exported via ctx) batch-resolves the name/initial locally before responding, so the response shape is identical either way
- **Kanban due date**: `due_date` TEXT (YYYY-MM-DD); `isOverdue(d)` helper; overdue cards show red ⚠ badge
- **Kanban WIP limits**: per-column limit via ⚙; persisted to `localStorage` under key `cargodesk_wip_limits`; amber at limit, red when exceeded
- **Export — CSV**: `GET /api/export/shipments.csv` — server-side, 34 columns, joins port names + container counts + cost totals, respects `applyShipmentAccessFilter`; `api.export.shipmentsCSV()` fetches as blob → `<a>.click()` download
- **Export — XLSX programmatic**: `GET /api/export/dashboard/xlsx` — ExcelJS workbook, 4 sheets (Summary with KPI block + 6-week trend, By Carrier, By Lane, Shipment Detail with autofilter + frozen header), brand palette, formula-based totals; no charts (ExcelJS chart API unreliable)
- **Export — XLSX template**: `GET /api/export/dashboard/template` — loads `exports/dashboard-template.xlsx`, overwrites data ranges (WeeklySummary A11:E16, ByCarrier, ByLane), preserves any Excel charts pre-wired to those named ranges; `npm run export:template` regenerates the base file
- **Export api namespace**: `api.export.shipmentsCSV()`, `api.export.dashboardXlsx()`, `api.export.dashboardTemplate()` — all use direct `fetch` + `blob` → `<a>.click()` pattern (same as documents download)
- **Shipment section nav (the Explorer tree)**: `ShipmentDetailSidebar` renders the tree from `src/shipmentNavSequence.js` (admin-saved top-level order, ordered service rows, Booking & Routing / Accounting children) plus `shipmentSections.js` / `shipmentServicePages.js` for page keys and labels; each row routes via `navigate()`. A new row or group goes in those configs, not in the sidebar JSX — the » Advance bar walks the same data, so it follows automatically (ARCHITECTURE.md §8.45).
- **House B/L issue rules** (Epic TKT-C7EBU3 Story 1, ARCHITECTURE.md §8.40): an issued (confirmed) BL01 can't be deleted or set back to draft — it is voided with a `voidReason`; a voided one stays voided; one issued per shipment (PATCH check + partial unique index `ux_shipment_documents_one_issued_house_bl`); a regenerated BL01 draft replaces the earlier drafts and re-points `carrier_bookings.bl_document_id`. Plan: https://claude.ai/artifact/FF9eMZXXMLHdJkCk5abaoU
- **House B/L as a DCSA transport document** (same epic, §8.40; the nine high gaps' server side): `lib/house-bl.js` (`ctx.houseBl`: the `transport_documents` record kept in step with BL01 by the document routes, readiness checked on issue, shipped on board vs received for shipment, release checks with a finance override, the DCSA TransportDocument), `routes/house-bl.js` (GET summary/events/dcsa), `lib/ebl.js` + `lib/ebl-platform-simulator.js` + `routes/ebl.js` (eBL Issuance/Surrender 3.0, JWS manifest signed with the org signing key, `/api/ebl/v3/*` exempt from the JWT guard, Test Tools play the platform). Containers carry `number_of_packages`/`package_code`/`package_description` (kept when a save omits them); `branches.scac`. Tests build ready shipments with `tests/helpers/house-bl.mjs`. Screens (approved mockup https://claude.ai/artifact/Tr9cyqXe31HqYTxy63ap7Z): `HouseBlPanel.jsx` atop the Documents page (keyed by shipment, shares `docs` with `DocumentsModal`), `src/utils/houseBlDocument.js` (BL01 HTML + the `houseBl` claim, used by the panel and Generate Document), the BL01 print, Packages/Kind on the container form (separate from the `container_packages` manifest — the user's choice), Test Tools → `EblPlatformPanel.jsx`, Branch SCAC, customer identifier types LEI/FMC/eBL platform ids. Remaining gaps (2026-10-24, mockup https://claude.ai/artifact/CnuymDL2eUEnxnD8oDtj57): the office B/L number series (`offices.hbl_prefix`, `POST …/house-bl/number` takes the next number at issue — the panel calls it before printing; `shipments.bl_number_source` SERIES|TYPED; a voided series number is released, never reused; a blank number in a shipment save keeps an issued/series one), surrender for amendment → version + 1 under the same number (`supersedes_id`, `amendmentOf`, `changedSinceIssue`), to order (`shipments.bl_to_order`), originals/copies/with charges on the record, every sea leg + carrier on-carriage, reefer and DG (`containers.dg_un_number`/`dg_proper_shipping_name`) in the print and DCSA, the originals handover log, the telex release notice (Kanban task `telex_release_notice`), overdue-milestone tasks closed on completion (`resolveOpsTickets`/`onMilestoneCompleted`), and the carrier booking links the Master B/L (MB01) only. G25 (House B/Ls in the Master SI) waits on DCSA Phase 4
- **The carrier's Master B/L as sent to you (ARCHITECTURE.md §8.49, 2026-11-10)**: `lib/carrier-mbl.js` (`ctx.carrierMbl`), `routes/carrier-mbl.js`, `CarrierMasterBlPanel.jsx` under the House B/L on Documents (the draft review/approval stays on Shipping Instructions). `master_bl_custody` + `master_bl_custody_events`: the form (PAPER/EBL/SWB, derived until set, fixed after a step), the chain RECEIVED → SENT → SURRENDERED → RELEASED (or surrendered at origin), eBL ISSUED → TRANSFERRED → SURRENDERED → RELEASED (tracked, platform list, marked by hand), SWB RELEASED only; in order, dated forward, undo with a reason, History `MASTER_BL_<STEP>`. The carrier's PDF → MB01, read with pdf.js (`pdfjs-dist`, legacy build, dynamic import) for the number, containers and vessel; a scan is ticked by eye. The copy printed from the issued DCSA document (server-side `printHtml`, COPY · NOT NEGOTIABLE, the carrier's terms). **MB01 is never generated** (POST …/documents/generate refuses it, 409): a test that needs one uploads it (POST …/documents). The House B/L's `releaseChecks` returns `warnings` (`master_bl`), never a block.
- **House B/L terms and conditions (ARCHITECTURE.md §8.48, 2026-11-10)**: `bl_terms` (per legal entity and language, one row per version; `branch_id` NULL = the organisation default, English, seeded as CargoDesk's starter text), `lib/bl-terms.js` (`ctx.blTerms`), `routes/bl-terms.js`, Organisation → B/L Terms (`src/pages/org/BlTermsPage.jsx`, admins). An office picks its default (`offices.bl_terms_default` BRANCH:/ORG: + language; unset = English); the House B/L claim carries `termsKey`, the record `transport_documents.terms_id` (kept at issue; an amendment keeps the original's). The BL01 print is the face then the terms from a new page (`ctx.blTerms.printWithTerms`, pdf-lib, before signing; the face's `__BL_TERMS_PAGES__` token is filled server-side); the eBL's `termsAndConditions` is the text. The starter text is never issued, so a test that issues a House B/L needs its entity's own terms: `ensureIssuingEntity` (tests/helpers/house-bl.mjs) adds them.
- **House B/L audit fixes (epic TKT-J0SDVB, ARCHITECTURE.md §8.44, 2026-10-29)**: one title to the cargo. The originals log counts both ways (`ORIGINALS_HANDED_OVER` / `ORIGINALS_RETURNED` events, `ctx.houseBl.originalsOut(td)` → `{ out, back, outstanding, holder }`; `POST …/house-bl/originals-returned`). Voiding an issued House B/L goes through `ctx.houseBl.voidBlock(doc, user)`: admin only, refused while originals are out, for a live eBL, after surrender or release — never void an issued House B/L around it. An eBL isn't issued while paper is out (`lib/ebl.js`); `bl-surrender` refuses a live eBL and, at origin, outstanding originals. Shipped on board = every container loaded (`onBoardFacts`, the last one's date in the POL's local day via `localDay`); the issue date is the office's local day. Readiness asks for the issuer's SCAC and address and `prepareIssue` refuses an invalid DCSA document, so a test that issues a House B/L must provision a complete legal entity (`ensureIssuingEntity` in `tests/helpers/house-bl.mjs`, called by `readyHouseBlShipment`). Also: `POST …/on-board-notation` (`transport_documents.on_board_notation_*`), `houseVsMaster` (GET house-bl `.houseVsMaster`, master-bl `.houseCheck`; warns only), the shipper's approval (`POST …/approval/send|answer`, `approval_*` columns, STALE once the draft changes), extra clauses (`extra_clauses`, ≤10, DCSA `carrierClauses`, BL01 prints `houseBl.clauses` and `houseBl.onBoardNotationDate`). Screens wait for mockup https://claude.ai/code/artifact/12f412e9-21fb-4f1d-b9f5-a9940db68c44.
- **0.91.12 release audit fixes (TKT-KT4QIC, §8.44, 2026-10-29)**: a shipment with a House B/L that isn't a draft or voided (or a live eBL) can't be deleted — cancel it instead; a test that issues one can't clean up its shipment (leave it). The demo carrier's own API (`/dcsa-sim/*`, outside the `/api` login guard) needs `Authorization: Bearer <dcsaSimulator.accessToken()>`; a test that calls it directly reads `accessToken` from `GET /api/dcsa-simulator/status` as admin. A carrier push reaches only that carrier's shipments (Arrival Notice: `shipments.carrier_code`, or a demo booking for the demo carrier — as Track & Trace) and never a Completed/Cancelled one (Arrival Notice, Port Call, Track & Trace). The home-made VGM Simulator is gone: `vgm_status` is set Pending/Submitted only; don't bring back an "Accepted" path.
- **Dangerous goods in the DCSA booking + the shipper's emergency contact (§8.44, 2026-10-29)**: `dcsaBookingExtras` (routes/edi.js) returns `dangerousGoods` (per ISO line), `dgEmergencyContact` and `dgMissing`; a non-empty `dgMissing` refuses both the send and the update (400). The emergency contact is ONLY the shipment's shipper's (`shipper_id`) `customers.dg_emergency_*` (the user's call: no fallback, not the forwarder's, not a hotline) — the same for DG01 (`buildDGDeclHtml` reads `shipper.dgEmergencyContact`). Customer writes go through `dgContactOf(body)` in BOTH `routes/customers.js` and `services/customers/server.js` (keep them identical): absent key = keep, null/blank = clear, name + 24-hour phone together. The old App Settings `dg_compliance_*` keys are retired (not seeded, not read; the Compliance tab is gone) — don't reintroduce them. The screen is Customers → Profile → Dangerous goods (`MdmCustomersPage.jsx` ProfileTab; the checkbox isn't stored, unticking sends null).
- **Every design and build uses the latest design patterns (the user's rule, 2026-11-18)**: today Trade Horizon Next. A new mockup draws Proposed in it, and a page built from one joins `src/utils/horizonNextPages.js` (`isHorizonNextPage`), which turns on the Next header and the » pill for it; pages nobody changes keep their look until their next change. Carrier Booking (both tabs) joined on 2026-11-18 (§8.54): `PillNav` takes `items`/`testIdPrefix`/`onJump`, foldable sections are `FoldSection` + `useFolds`, one glowing action per page (`ctaStyle`), the rest `pillBtnStyle`. Parties & Offices and Conditions joined on 2026-12-04 (§8.65): frames are `NextFrame`, facts `Fact`, categories `RoleTag`, the page's light `GroundWash` (src/components/shared/NextFacts.jsx); a restyle keeps every id and data-testid (the specs select by them).
- **Trade Horizon next: Contracts & Schedules, the header, the » pill (2026-11-06, mockup 402fb5b5, ARCHITECTURE.md §8.47)**: the new header (`ShipmentHeaderBar horizonNext`) and the » pill (`data-variant="next"`) showed on Contracts & Schedules only until the user approved the design for more pages (since 2026-11-18 the list in `horizonNextPages.js`); every other page keeps the classic header (`ChipRowClassic`, the route block, the DG badge with its meaning). the route table stays the routing editor (the user: a change of routing must be possible after entry); the rail is only its read view. `LegsTable variant="pill"` is Contracts & Schedules only (the New/Edit Shipment form stays classic); its live checks are the Save checks (`validateDraft`): From and To on every sea leg, legs meet and dates in order (`legChainProblems`), a carrier wherever a leg has a vessel or voyage. `PortCombobox`/`CarrierCombobox` take an optional `fieldStyle` (shape only). On a shipment with a space configuration (`allocationId`) the contract card leads with `SpacePanel` (the `/api/allocations` buckets for the shipment's week or period) and folds the charges; `pendingTEU` is split server-side into `awaitingCarrierTEU` (booking status Pending: sent, no answer) and `notBookedTEU` (Created or no booking), which add up to it. The header's facts and order are the user's: Principal, Shipper, Consignee, Incoterm, container count + DG flag, POL + ETD/ATD, POD + ETA/ATA. Specs click a leg row on its left edge (`click("left")`): with the pill widths a row can be wider than the table's visible area. **The user's golden rule (2026-11-06, "non-negotiable"): PKU, SEA, DEL — a Pick-up leg never after a SEA leg, a Delivery never before one; on the pick-up side Merchant's Haulage before Carrier's Haulage, on the delivery side Carrier's before Merchant's (Customer Arranged ranks with Merchant's: confirmed), at most one Carrier's Haulage leg per side, any number of Merchant's Haulage legs, either side optional; dates forward. Non-negotiable: the server refuses a write that leaves the route breaking them (lib/route-rules.js; 400 code ROUTE_RULES with problems + help, the order it should have), routes stored out of order are left as they are (the user's call). Every multi-leg write goes through `PUT /api/shipments/:id/legs` (`api.legs.saveRoute`, the whole route in order, one transaction): Contracts & Schedules' Save, the edit form's live route table, `applySailingToLegs`, New Shipment's create; POST /legs takes an optional `legOrder` position, PUT /legs/:legId moves a leg when `legOrder` differs from its stored one. The route table refuses a second Carrier's Haulage leg on a side on screen (toast + revert) and gives a new pick-up/delivery Merchant's Haulage when that side has its CH leg.** `journeyOrder` (src/utils/legChain.js) is the one ordering helper (LegsTable's `orderLegs`, the Schedules draft on load and when a sailing is staged); `commitDraft` writes every leg's position as `leg_order` (the server gives a new leg MAX+1, so before this a pick-up added in front of a saved SEA leg was stored after it: SHP-IOJNTD); `legChainProblems` flags kind `order`, and a leg departing before the previous one departed when that one has no arrival date (a pick-up dated after the ETD). The pill look's `<option>`s carry a solid `T.surfaceSolid` background: the tinted select made the open list white on white in dark mode.
- **EMO/IMO fill themselves from the ports (decided 2026-11-06, mockup f7b10beb)**: one rule, `lib/office-resolution.js` — an active SE office at the POL (SI at the POD), else one in that port's country; your own active office (the validated `X-Office-Id`) only breaks a tie between several; several or none = the user chooses. `ctx.resolveShipmentOffices(req, { pol, pod, prefer })` loads its inputs. The New Shipment form's EMO/IMO are `OfficeCombobox` lookups (with `fitIds`: the route's offices first, tagged FITS) filled from `GET /api/offices/resolve` on every POL/POD change, tagged AUTO, with the rule's reason underneath; a pick of your own sticks (YOUR PICK) until "Use automatic", and an office the form opened with counts as picked. Create only: an existing shipment never switches on its own, the field just says what the rule would pick now. `POST /api/shipments` fills a side sent empty (a sent office is never replaced; 400 naming the side and the reason when nothing fits); quote conversion keeps the quote office on its side, fills the rest (quote office, then the user's, break ties) and returns `officeWarning` when a side stays empty. The Controlling Office is a lookup too, by hand. The old defaults (EMO = your own office if SE; the IMO "✦ Use" chip) are gone. Tests: `tests/office-resolution.test.js`.
- **Document system**: `DOC_TYPES` in App.jsx (~line 56: BL01/MB01/CI01/CI02/FR01/FR02/PL01/CO01/CD01/IC01/DG01/OT) — `MB01` (Master Bill of Lading, v0.71.0) is the vessel-operator-to-NVOCC document, a genuinely separate build from `BL01` (NVOCC-to-shipper House B/L), not a mode flag on it — a full document-tracking system with draft/confirmed status per doc type, opened via the "📄 Documents" sidebar button (App.jsx:1484/2382) → `docsOpen` modal, generates HTML docs server-uploaded through `api.documents.upload` (base64 JSON, `shipment_documents` table). (The earlier client-side-jsPDF `DocumentsMenu` component this note used to distinguish from was removed as dead code — it had zero references anywhere in the app.)
- **Lifecycle-stage stepper precedent**: no dedicated stepper component exists yet; `MilestonePanel` (ShipmentDetailPage.jsx 1593-~1870) is the closest analog — linear progress bar (1734-1738, `width: ${progress}%`) plus per-step state coloring via `milestoneState()`/`stateColor()` (1666-1676: completed/overdue/current/upcoming) driven by `shipment_milestones` rows (`id, label, estimatedDate, note, completedAt, completedBy`, fixed step keys `booking_confirmed, si_submitted, cargo_gated_in, vessel_departed, bl_issued, vessel_arrived, customs_cleared, cargo_released, delivered`). Any new per-container lifecycle/stage UI should reuse this state-coloring pattern rather than inventing a new visual language
- **Drawer pattern** (MessagesDrawer/EdiMessagesDrawer, ShipmentDetailPage.jsx 954-1578): fixed backdrop + fixed right panel (width 420) with header/close/list/composer; WS-subscribe-while-open with 10s polling fallback (`ws.onerror` → `setInterval(loadRef.current, 10_000)`, cleared on `ws.onclose`/unmount); trigger buttons are adjacent icon buttons in the page header (✉️/📩 messages, 📡 EDI). Reuse this exact shape for any new slide-out panel (e.g. a Tickets drawer)

## Recent changes (v0.91.25 "Husbandry")
Everything since v0.91.24: three unversioned pushes (5451205 the board's bugs and CI running every suite; 5a6f08d the contract lookup,
Cypress in two jobs on the built app, the idle sign-out; acd9d3f Reason Codes and Charge Codes on and off) and the line agents work,
committed with this release, plus the pre-release audit TKT-MKZ0B4 (six findings fixed, §11).
- **Line agents (TKT-IIL321, §8.77)** — Master Data → Suppliers (hub: Carriers, Carrier Integrations, Line Agents). A carrier office is a
  line agent's profile, one agency for one carrier: `tax_number` (Same company) and `desks` (lib/line-agent-desks.js = src/utils/
  lineAgentDesks.js); `MdmLineAgentsPage`, `components/lineAgents/` (profile page, form), /api/line-agents*; the carrier's profile
  read-only. Desks used: the DCSA booking office's contact, Send by e-mail by document (+ Cc), Freight Audit's dispute e-mail and the
  Arrival Notice's release request (lib/agent-mail.js, AgentEmailModal.jsx). 69 test agent customers deleted (backup first); the
  sample data filtered in place.
- **Booking by e-mail (§8.77)** — no DCSA connection → `carrier_bookings.channel` 'email': the BR01 (built by
  src/utils/bookingRequestDocument.js) to the booking agent's Bookings desk, changeable and kept (`emailed_to`); GET/POST
  …/booking-request/email, …/email/answer (a person records the answer → applyCarrierState); cancellation by e-mail in
  `cancelCarrierBooking` (every path, audit A2). "Book by e-mail" on the carrier (`carrier_profile_settings.book_by_email`): outside
  production the demo carrier otherwise answers every carrier with no connection.
- **The contract lookup (TKT-1LR1NQ, §8.75)** and **Reason Codes / Charge Codes on and off (TKT-Z5Y7NK, §8.76)** — pushed before, released here.
- **Board and CI** — TKT-YX752L (one carrier's sailings: stored AND the carrier's), TKT-57BVA1 (role order), TKT-4PWPNA, TKT-6ZIWPB;
  TKT-F13Z84 CI runs every suite; Cypress in two jobs on the built app (scripts/cypress-shards.cjs).
- **Audit TKT-MKZ0B4** — A2 the e-mail cancellation in the shared helper; A1 the answers each state can take; A3 only a BR01 attached;
  A4 the imported-shipment guard for the new e-mails; A5 the banner for an e-mailed booking; A6 the no-connection refusal names e-mail.
  `tests/release-audit-0925.test.js`.
- **Tests** — new tests/line-agents (27), booking-by-email (31), release-audit-0925 (19); Vitest lineAgentDesks.parity (7),
  MdmLineAgentsPage (8), BookingByEmail (11), bookingBanner +1; Cypress carrier-offices.cy.js rewritten for Line Agents.
- Verified: backend 190/190 files in CI's order on one start; Vitest 945/945 in 94 files; Cypress job 1 200/200 and job 2 157/157 on the built app in Edge (production bundle 4,128 KiB). Audit test 19/19 and the cancel-helper suites (Book as instructed 23, split 37) on the replica.

## Recent changes (v0.91.24 "Soundings")
Everything built since v0.91.23, uncommitted until this release: phase 3 of the space configuration epic TKT-DSWSBQ (the Dashboard
views, TKT-9EH01S, ARCHITECTURE.md §8.73), validation phase 5 (dependants, TKT-YQA22N, §8.74) and the pre-release audit TKT-YDVK9J
(five findings fixed, §11). Every phase of TKT-DSWSBQ is now built; open in TKT-H2C02L: phases 6 and 7.
- **Phase 3, the Dashboard views (TKT-9EH01S, §8.73)** — Dashboard → Steering is `src/components/dashboard/SteeringViews.jsx`: pills
  over SteeringReport (now counting "Without steering"), UnsteeredBookings, CustomerPerformance (bars, 6-week trend, hover card, the D6
  thresholds as app settings `dashboard_low_use_pct` / `dashboard_cancel_pct`) and CarrierCount (one row per contract); one lane
  picker. Rules: `lib/steering-dashboard.js` (GET /api/reports/steering/unsteered|customers|carriers, PUT …/thresholds); space through
  `ctx.spaceConfigsIn` (routes/allocations.js, the Contract Consumption rule over a date range); `ctx.whereToBook.priceForShipment`.
- **Phase 5, dependants (TKT-YQA22N, §8.74)** — `validation_issues` (152 tables) kept by `lib/validation/issues.js` (one background
  queue, `dependantsChanged`, the after-save middleware in server.js, the hourly re-check with its baseline and `RULES_VERSION`, stop +
  drain on shutdown) from `ctx.shipmentProblems` (the check on open's loader, shared); `lib/validation/dependencies.js` (office, charge
  code, a carrier's times; contract and customer kept for phase 6); routes/validation-issues.js; hooks in PUT /api/offices/:id,
  lib/charge-codes.js create/update, lib/track-trace.js setLegTime. Screens: the header's "! N TO FIX" (`CheckCountPill`) and the
  bell's Needs a fix, both pointing at the field (`goToCheckProblem`, `requestCheckFocus`).
- **Audit TKT-YDVK9J** — A1 the carrier count one row per contract (the unsteered TEU once, bookings outside the space counted); A2 the
  shutdown waits for the background re-check, the admins' run goes through the queue; A3 an opened problem takes a dependency's cause;
  A4 `cause_kind` for the bell; A5 the contract entry, the sample-data export, the views' pure parts tested.
  `tests/release-audit-0924.test.js`.
- **Tests** — new tests/steering-dashboard (33), validation-dependants (23), release-audit-0924 (20); Vitest SteeringViews (9),
  ShipmentCheck +3; Cypress steering-dashboard (5), validation-dependants (3).
- Verified: backend 163/163 files on the CI replica (Node 22, TZ=UTC, in three starts), Vitest 868/868 in 87 files, Cypress all 50 specs 352/352 in Edge before the audit and the four specs it touched 17/17 after it, vite build; the released v0.91.23's own chain also green on Linux (docker node:22, 160/160), CI #149's red not reproducible.

## Recent changes (v0.91.23 "Allotment")
Everything built since v0.91.22, uncommitted until this release: the space configuration epic TKT-DSWSBQ's phases 1 and 2
(ARCHITECTURE.md §8.71, §8.72; mockup "Space configuration, contract first", edition 3l), the reason codes (TKT-JD3KC8), the stale
dev instances fix, and the pre-release audit TKT-OUGJ89 (five findings fixed, §11). Next in the epic: phase 3, the Dashboard views
(TKT-9EH01S).
- **Phase 1, contract first (TKT-9BG2J9, §8.71)** — Add / Edit / Renew open the form as a page (`src/components/spaceConfig/`):
  ContractField (taken only when picked) + ContractFinder, CustomerField, WeekPlanner (`allocation_weeks`, `lib/space-plan.js` =
  `src/utils/spacePlan.js`), overbooking (`overbook_mode`/`overbook_value`), routings added to one configuration
  (`allocation_own_routings`, AddRoutingModal with PortLookupField: a code or a place name, auto-resolution, the magnifier →
  PortPickerModal), open contracts; `GET /api/allocations/contracts`, `/customer-group`; `ctx.spaceForDate`.
- **Phase 2, steering on the shipment (TKT-H1RG0U, §8.72)** — `lib/where-to-book.js` statuses and the S6 pick, `lib/contract-price.js`
  (the buy price for the shipment's own containers, `contract_rates.applies_to`, pegged currencies), `lib/steering-booking.js` (the
  save's checks with `bookedFrom`), `GET /api/shipments/:id/space-check`; WhereToBookDialog + SpaceBar, OverageWarning at Send;
  Master Data → Reason Codes (`reason_codes`, `lib/reason-codes.js`, `useReasonCodes`); booked unsteered (`steering_mode`).
- **Stale dev instances (audit A5)** — Shutdown Dev Server and `/internal/dev/shutdown?stack=1` stop every service and Vite first
  (`lib/dev-stack.js`; each service's `POST /internal/dev/shutdown` + SIGINT/SIGTERM close its database, `lib/db.js close()`; Vite's
  `/__cargodesk/dev-shutdown`), then the monolith; the plain route still stops the monolith alone.
- **Audit TKT-OUGJ89** — A1 a shipment's own TEU is no longer counted against it (`allocationFigures(…, { exceptShipmentId })`,
  `ownConfirmedTEU`/`ownPendingTEU`); A2 an overbooking change re-checks the badges; A3 a copy is never unsteered (COPY_SKIP); A4 the
  escalation's rebook ends an unsteered booking; A5 the stale instances. `tests/release-audit-0923.test.js`, `tests/dev-stack.test.js`.
- **Tests** — new tests/space-config-contract-first, where-to-book-phase2, contract-price, reason-codes, contract-applies-to,
  release-audit-0923, dev-stack; Vitest spacePlan.parity, steeringBooking, WhereToBookDialog, MdmReasonCodesPage, PortLookupField;
  Cypress space-config-form, where-to-book-dialog.
- Verified on the CI replica's emptied databases: backend 168/168 files (167/168 in the full run:
  where-to-book.test.js still expected a saved shipment counted against itself, audit A1, then 23/23; release-audit-0923 15/15,
  dev-stack 7/7); Vitest 856/856 in 86 files; Cypress 344/344 in one run of all 48 specs in Edge; vite build OK; the whole-stack
  stop live on the replica (three services, Vite and the monolith exit 0; a service's database reopens).

## Recent changes (v0.91.22 "Tariff")
Everything built since v0.91.21, uncommitted until this release: validation phase 2b and K1 (epic TKT-H2C02L, ARCHITECTURE.md §8.64,
§8.70), C1–C3 of the carrier booking gap review (epic TKT-K7ICYT, §8.67–§8.69), R6/R7 of the 0.91.12 audit, the webhook lane
(TKT-OM8V4W) and the pre-release audit TKT-T391WX (six findings fixed, §11). Still open in TKT-H2C02L: phases 5–7.
- **Phase 2b (TKT-VP6HMB)** — quote conversion runs the shipment's rules: `GET /api/quotes/:id/conversion` says what the quote gives
  and lacks, `ConvertQuoteModal` asks only for that, the fills go on the shipment only; why a contract came off is kept
  (`shipments.contract_removed`, `lib/contract-removed.js`) and shown as `ContractRemovedBanner` on Contracts & Schedules.
- **R6/R7** — Test Tools' demo-carrier lists by the user's shipment access (`lib/test-tools-scope.js`); two unused exports removed.
- **C1, splitting a shipment and putting a part back (TKT-7ZSQ0F, §8.67)** — `lib/shipment-split.js` (copyRow + NOT_COPIED, locks,
  the sailing same/next/later; put-back through `ctx.sendBookingUpdate`, `shipment_put_backs`, `onCarrierState`);
  `SplitShipmentModal`, `PutBackModal`, the header's parts strip.
- **C2, e-mails when the carrier answers (TKT-0AOCS3, §8.68)** — `lib/booking-notices.js` from the end of `applyCarrierState`, the
  BC01 built on the server (`lib/documents/booking-confirmation.js`, parity test), `OfficeBookingNotices`, `BookingNoticesFold`; the
  seventh answer (a change after confirming) only when ticked.
- **C3, copying a shipment (TKT-2MNSST, §8.69)** — `lib/shipment-copy.js` (COPY_SKIP, CONTAINER_SKIP), `CopyShipmentModal` from the
  header and the Shipments list; "copy" is open on a locked shipment.
- **TKT-OM8V4W** — a carrier's booking notifications are applied one at a time per booking (`inLane`, routes/carrier-webhooks.js).
- **K1, the Charge Codes list (TKT-ZHPZ3B, §8.70)** — `lib/charge-codes.js` (`ctx.chargeCodes`, the table `charge_codes`, 22 codes
  seeded once), `routes/charge-code-list.js`, the line correction `PUT …/cost-lines/:id/charge-code`, `lib/validation/cost-lines.js`,
  `ChargeCodePicker` + `useChargeCodes`, Master Data → Finance → Charge Codes; Cost Entry in Trade Horizon Next.
- **Audit TKT-T391WX** — A1 put-back on an imported shipment → 409 IMPORTED_SHIPMENT; A2 a BC01 that can't be rendered no longer stops
  the e-mail; A3 GL Export's held-back report per run; A4 a name a Charge Default line or GL mapping uses can't be renamed; A5 an office
  save without `enabled` keeps the switch; A6 recipient names cleaned for the To header. `tests/release-audit-0922.test.js`.
- **Tests** — new tests/booking-notices, charge-codes, contract-removed, shipment-copy, shipment-put-back, shipment-split,
  test-tools-scope, release-audit-0922 (+ helpers/charge-codes.mjs, helpers/quotes.mjs); Vitest BookingNoticesFold, ConvertQuoteModal,
  CopyShipmentModal, PutBackModal, SplitShipmentModal, MdmChargeCodeListPage, chargeCodes.parity, bookingConfirmation.parity.
  tests/definitions-registries.test.js adds its labels to the list first (the full run found it still creating off-list ones).
- Verified on the CI replica's emptied databases: backend 161/161 files (159/161 in the full run: definitions-registries, not updated for K1, and the audit test's own check, both fixed, then 28/28 and 20/20) (tests/office-side-permissions.test.js, outside the chain,
  52/52); Vitest 783/783 in 81 files; Cypress 339/340 in one run of all 46 specs (the one failure: every request answered 502 for a moment late in the run; leave-page-registry alone 10/10); vite build OK.

## Recent changes (v0.91.21 "Survey")
Validation phases 3 and 4 (epic TKT-H2C02L, ARCHITECTURE.md §8.64), Parties & Offices and Conditions in Trade Horizon Next (§8.65) and
the pre-release audit TKT-T9YOX9 (A1 fixed, §11). Still open in the epic: 2b (quote conversion's dialog, mockup 664CkMaM…), K1 (the
user's), phases 5–7.
- **Phase 3, leaving a page saves first (TKT-A5T5YD)** — the editor registry (`src/navigationGuard.js`: registerEditor,
  `useUnsavedChanges`, trackSave, commitFocusedField) on every way out (navigate, Back/Forward and links via onHash while signed in, Sign
  Out, the » bar, the tab's close warning) and on every shipment-page editor, the New/Edit Shipment form included (its discard confirm
  gone; when leaving it doesn't open the new shipment). Leaving never does anything final; the Master B/L records a custody step, the
  House B/L generates its draft (their only saves). Idle sign-out (`keepGoing`): saves what passes, discards the rest, keeps nothing
  on the computer, names what was discarded (the user's decision).
- **Phase 4, re-check on open (TKT-80GV6C)** — `GET /api/shipments/:id/check` (`lib/validation/check.js`: the save rules over the
  saved shipment, its route, its latest sailing); `useShipmentCheck` + `ShipmentCheckSummary` under the header; `CheckMark` /
  `FieldProblem` on Parties & Offices, Conditions, Contracts & Schedules; a "has problems to fix first" refusal lists them all.
- **Trade Horizon Next (§8.65)** — mockup 2DgaCBJh approved: `src/components/shared/NextFacts.jsx` (NextFrame, Fact, RoleTag,
  GroundWash); Conditions in Terms / Transport document / Cargo and places; Parties with each party's place; Offices as one frame,
  Export and Import side by side; Additional parties as a frame. Every id and test id kept. The User Manual's three Parties & Offices
  screenshots retaken (a fresh replica database).
- **Audit A1 TKT-T9YOX9** — a save refused for a problem it adds turned the summary into "fix one of these first" (over an empty list,
  or the shipment's older problems): only the "has problems to fix first" refusal does now (`refusalFrom`).
- **Tests** — new `src/navigationGuard.test.jsx`, `src/components/shared/ShipmentCheck.test.jsx`,
  `src/pages/shipments/PartiesConditionsNext.test.jsx`, `tests/validation-check.test.js`, `cypress/e2e/leave-page-registry.cy.js`,
  `cypress/e2e/recheck-on-open.cy.js`.
- Verified on the CI replica's emptied databases: backend 153/153 files (and tests/office-side-permissions.test.js, outside the chain, 52/52); Vitest 736/736 in 73 files; Cypress 340/340 in Edge (one full run 339/340: a save answered after 10 s late in the run; recheck-on-open alone 5/5, its save waits 30 s now); vite build OK.

## Recent changes (v0.91.20 "Tally")
Validation is constant (epic TKT-H2C02L, ARCHITECTURE.md §8.64): phases 2a and 2c–2e (TKT-VP6HMB), the session check, the stale-dated
tests and the pre-release audit TKT-90NLYC (A1 fixed, §11). Phase 2b (quote conversion's dialog, the "route changed" banner) waits on
the mockup https://claude.ai/artifact/664CkMaMuv7Tz3FTRaXJqc; K1 (the charge code list) is the user's decision.
- **2a, the shipment** — `lib/validation/shipment.js` on POST and PUT /api/shipments: required fields (the user's answer A), ETA not
  before ETD and cargo ready not after ETD on create (B), the save rule "a fix always goes through", Cancelled never refused. Taking a
  contract off makes the shipment Pending (Save and remove the contract, the cargo-date guard, the escalation rebook with no record).
- **2c, the route and sailings** — `lib/route-rules.js` adds handover and carrier and `routeVerdict`; every leg write (DELETE too) runs
  it; `lib/validation/schedule.js` on the three schedule routes.
- **2d** — the container import refuses a number already on the shipment; `SERVICE_TYPES` on service create and type change.
- **2e** — `lib/validation/documents.js` (= getMissingDocRequirements, parity test) on POST …/documents/generate; a templated House
  B/L skips it (`ctx.resolveDocumentTemplate`).
- **Audit A1 TKT-OXFS22** — PUT …/schedules/:scheduleId moved the sea legs without the route rules; it runs the save rule now (a call that
  moves no leg isn't judged). By design, not judged: the carrier's facts (its version, the escalation rebook, AIS, Track & Trace).
- **The session check** — only a refusal signs out (`src/utils/sessionRestore.js`); `auth()` answers 503 when its own lookup fails.
- **PDF signing** — `lib/pdf-signing.js` reads the signature by its DER length (one ending in a zero byte was cut short).
- **Stale dates (TKT-WZ9QM1)** — tests use dates relative to the run day; `tests/helpers/fake-clock.cjs` moves "now" to check.
- **vite build** — `vite.config.js` sets `root` with an upper-case drive letter: a `c:\…` working directory failed every build.
- **Tests** — every test shipment is complete (`ensureContract` for Central ones); new `tests/validation-shipment.test.js`,
  `tests/validation-routes.test.js`, `src/utils/docRequirements.parity.test.js`, `src/utils/sessionRestore.test.js`.
- Verified on the CI replica's empty databases: backend 152/152 files (and tests/office-side-permissions.test.js, outside the chain, 52/52); Vitest 708/708 in 70 files; Cypress 44/44 specs, 325/325 tests in one Edge run; vite build OK from c:\ and C:\.

## Recent changes (v0.91.19 "Laytime")
Release of the user's e47f0c6 (space holds TKT-K1RODK, the shipment-not-found guard, Cypress CI fixes) and 0b418a1 (the carrier
booking gap review, the CarrierBooking API Hub with CMA CGM, carrier connection errors and the archive; ARCHITECTURE.md §8.59–§8.62),
with the pre-release audit TKT-7BDUTC (A–D fixed, §11). Space holds are now written up in ARCHITECTURE.md §8.63 (with §6 and §14).
- **A TKT-VD7QO9** — withdraw-amendment reports to `ctx.carrierConnections` (operation `amendment-withdrawal`; 502 with the cause code and
  reference) and is in `IMPORTED_SENDING_PATHS`.
- **B TKT-N5L146** — `PUT /api/carrier-integrations/:id`: a changed token URL needs the client secret again, a changed base URL the
  credential and the API key (a trailing slash is the same address); the form marks those fields "enter it again".
- **C TKT-6B9UK4** — `holdStatus` / `holdStatusSql` (lib/space-holds.js; the browser's `bookingSendFailed`, mapped from
  `cb.last_response_status`): a Pending booking whose send failed is not sent for holds; `retake` after the send.
- **D TKT-JR5KTC** — `archive.move({ ageColumn })`: carrier failures age by `last_try_at`.
- **tests/contract-improvements.test.js** — the scratch contracts run to the start of the year after next (a fixed 2027-01-01 no
  longer covered today + 30 days); about 25 more files mix fixed dates with today (TKT-WZ9QM1).
- Verified on the CI replica's empty databases with no seed step: backend 150/150 files (149 in the full run; tests/contract-improvements.test.js, its dates out of date, 39/39 after the fix); Vitest 686/686 in 68 files; vite build; Cypress space-holds.cy.js 4/4 and carrier-booking-fixes.cy.js 12/12 in Edge (the specs these changes reach; all 44 specs ran on 0b418a1 after the rebase).

## Recent changes (v0.91.18 "Notation")
The booking request's six points (story TKT-JV1SF2), D1 (TKT-ML3GRC), the House B/L panel's audit screens 1–4 (TKT-J0SDVB),
the SMDG leading-zeros warning, and the pre-release audit TKT-T3QZ6Z (A–E fixed); ARCHITECTURE.md §8.58.
- **The booking request** — the shipper and consignee carry their profile (`lib/dcsa/parties.js`, shared with the House B/L);
  FAK sends the cargo descriptions; `references` CR = the shipment id; `bookingWarnings`; Transport document and loading
  (`lib/booking-request-options.js`, `shipments.booking_request_options`, `TransportDocumentCard.jsx`, sent only when stated).
- **D1 and audit A/D** — until saved, the freight follows Freight Terms; Freight Terms is one of three values and follows the
  Incoterm until picked (`freightTermOf`, `freightTermsValue`, `incotermFreightTerms`, `followFreightTerms`, both copies).
- **The booking send (audit B)** saves the payment terms only after its checks; `mayEdit` is false on a locked shipment (C).
- **The House B/L panel** — originals returned, the on-board notation, House vs Master (+ a line on the Master B/L card), the
  shipper's approval of the draft, clauses; Void and the telex surrender disabled with the reason.
- **SMDG import** — `leadingZeros` warning, `zeroTwinOf` keeps the existing terminal.
- Verified on the CI replica's empty databases with no seed step: backend 140/140 files (138 in the full run; its 2 freight-audit files, failing on a name clash in routes/carrier-invoices.js, pass 96/96 after the fix); Vitest 610/610 in 58 files; vite build; Cypress 42/42 specs, 308 of 309 tests (1 pending by design) in Edge, one spec per run.

## Recent changes (v0.91.17 "Gazetteer")
The reference data a new installation needs, loaded by the server itself (§8.57, story TKT-J54D47), and its pre-release
audit TKT-QXISZ8 (R1–R3 fixed, R4 kept and documented) with the spreadsheet-dates fix TKT-5OGR56.
- **lib/reference-data.js** — datasets from `data/` (new `data/countries.json`), recorded in `reference_data_loads`; in the
  startup chain before listen(); `GET /api/reference-data`; `npm run seed` = full restore; `npm run setup` only boots and stops.
- **SMDG first-start download** — `lib/facilities.js` firstStartImport (retries 1 h … 24 h; `REFERENCE_DOWNLOADS=off`);
  parseSmdg reads a spreadsheet's M/D/Y or D/M/Y dates by the file's own order.
- **CI and Docker** — no seed step in either CI job; the image no longer copies db/cargodesk.sample.db.
- **Reset Demo Data** keeps `hs_codes`, `facilities`, `reference_data_loads` (R1).
- **The MDM Service's seed** gained ZA/ZM/ZW (lane SAF) and SGSIN.
- Verified on the CI replica's empty databases with no seed step: backend 138/138 files (4,601 checks); Vitest 597/597; vite build; Cypress A_smoke, lane-steering, shipment-form, transit-suggestion 40/40 in Edge (the full 42-spec run was not repeated: no screen changed beyond wording and one message); a real Reset Demo Data, restarts, production mode and a tampered database checked by hand. The user's real database started with it twice: nothing added, nothing lost (backup backups/pgdata-2026-11-22-pre-reference-data).

## Recent changes (v0.91.16 "Gatehouse")
Release of 885e6c5 and 04c53d1 (pushed unversioned on 2026-11-17), the local commit fddbec4 and this commit. Three audits
ran (ARCHITECTURE.md §11): TKT-IFZANU on carrier offices (9 findings), TKT-CJNFID on the Carrier Booking's folds (B1–B5
fixed; D1, Freight Terms against the freight row before the payment terms are saved, waits on a mockup) and TKT-YQQWJR on
the trucker's run and the carrier's door (6 findings); all the others were fixed.
- **Carrier offices** (§8.53) — lib/carrier-offices.js (`ctx.carrierOffices`), routes/carrier-offices.js,
  CarrierProfileModal (Master Data → Carriers), CarrierOfficeTile on Contracts & Schedules; `carrier_offices`,
  `carrier_office_coverage`, `carrier_office_hours`, `carrier_account_numbers`, `carrier_profile_settings`,
  `shipment_carrier_offices`, `carrier_invoices.issuing_office_id`. They replace the Carrier Agents list and the Line Agent parties.
- **Carrier Booking in Trade Horizon Next** (§8.54) — src/utils/horizonNextPages.js, FoldSection/FactsPills/useFolds,
  PillNav `items`; the payment terms panel shows the carrier's live billing location.
- **The carrier's haulage at a door** (§8.55) — lib/booking-doors.js: SD and the door's address and contact, from the
  shipper's or consignee's customer profile, only for a Carrier's Haulage leg from or to a Door or GPS point.
- **The trucker's run and Facilities** (§8.56) — lib/haulage-stops.js (`ctx.haulage`), lib/facilities.js (`ctx.facilities`),
  `haulage_stops`, `haulage_stop_times`, `facilities`; HaulageServicePage (Pickup and Delivery), MdmFacilitiesPage;
  PU01/DL01 from `buildHaulagePlanHtml`; the waypoint routes are gone.
- **Cypress in Edge 158** — one spec per run locally; `spot-offers.cy.js` stubs the page's `window.confirm`.
- Verified on fddbec4 (the release commit changes only documents, version files and one Cypress spec): the CI replica on an empty database 137/137 backend files (4,550 checks); Vitest 597/597; Cypress (CI's job on the replica, Edge 158, one spec per run) 307 of 308 tests in 42 specs, 1 pending by design.

## Recent changes (v0.91.15 "Collect")
Release of 88af8e8 (pushed unversioned the same day) and this commit. Two audits ran (ARCHITECTURE.md §11): TKT-KL28KB on
the QA export/import (4 findings) and TKT-E9ZOIR on the office split before its release (5 findings); all were fixed.
- **The office split** (§8.52) — lib/payment-terms.js = src/utils/paymentTerms.js (parity test), lib/office-split.js
  (`ctx.officeSplit`), routes/payment-terms.js, PaymentTermsCard + CostsAndChargesModal (Carrier Booking, Cost Entry),
  `shipments.payment_terms` / `billing_office_id`, `offices.billing_office_id`, `shipment_cost_lines.charge_side` /
  `responsible_office`, `shipment_documents.issuing_office_id` / `bill_to_customer_id`; the booking request sends the
  DCSA payment terms; `generateSplitInvoices`, `billingSplitOf`, `entityOfLines` in VAT/GL/statements/margin.
- **Each line's Prepaid/Collect follows its category** — `markFor` / `syncLineMarks`; Cost Entry's CPI read-only once split.
- **Credit notes follow their invoice** — the CN01 passes `relatedDocId`; a stale invoice draft is refused on confirm.
- Verified on 88af8e8 (the release commit only changes version files): CI replica on an empty database 136/136 backend files; Vitest 576/576; Cypress (CI's job on the replica, Edge) 302 passed + 1 skipped by design; Edge pass of the Carrier Booking card, the Costs and charges pop-up, Cost Entry (read-only CPI), Parties and GP Overview.

## Recent changes (v0.91.14 "Telex")
Bundled release of everything built since v0.91.13 (local commits 4979350, b9b01d9, 85fbff4 and the release fixes). Two
pre-release audits ran (ARCHITECTURE.md §11): TKT-GC05AS on the terms and the carrier's Master B/L (8 findings) and
TKT-E1GOI6 on the incoterm principal rule (5 findings); all were fixed before the release.
- **House B/L terms and conditions** (§8.48) — `bl_terms`, lib/bl-terms.js, routes/bl-terms.js, Organisation → B/L Terms,
  `offices.bl_terms_default`, the terms pages after the BL01 face, the eBL's termsAndConditions.
- **The carrier's Master B/L as sent to you** (§8.49) — lib/carrier-mbl.js, routes/carrier-mbl.js, `master_bl_custody` (+ events),
  CarrierMasterBlPanel; MB01 is only ever the carrier's (CargoDesk's own builder retired).
- **Shipment messages signed by the user** — POST …/messages ignores a sent author/role.
- **Export for QA / Shipment Import** (§8.50) — lib/shipment-transfer.js, routes/shipment-transfer.js, an imported shipment
  never sends (`IMPORTED_SENDING_PATHS`, `importedShipmentContext`, every sweep).
- **The principal follows the incoterm** (§8.51) — lib/incoterm-principal.js = src/utils/incotermPrincipal.js (parity test),
  party names on the History, `principalNotice`, the invoice's Bill To (`invoiceBillTo`, `shipmentBilledAs`).
- **Verified before the release:** CI replica on an empty database 135/135 backend files; Vitest 560/560; Cypress (CI's job on the replica, in Edge) 302 passed + 1 skipped by design (no Central contract on an empty database); an Edge pass on the user's database. Cypress caught one regression from the QA export: the Shipments list's ID cell gained a wrapper, so shipment-edit-delete couldn't reach the row's menu; the row now has `data-testid="shipments-list-row-<id>"`.

## Recent changes (v0.91.13 "Drayage")
Bundled release of everything built since v0.91.12 (local commit ddd9f70 and the release fixes). The pre-release audit
(TKT-YZ2EON, ARCHITECTURE.md §11) ran; its four findings were fixed before the release.
- **Contracts & Schedules next** (§8.47) — `src/pages/shipments/schedules/` (SchedulesParts, RouteGlobe, usePorts),
  `ShipmentHeaderBar horizonNext` (this page only for now), the blank first leg, no charges, `SpaceFigures`/`SteeringBlock`.
- **Route rules** (§8.47) — `lib/route-rules.js` = `src/utils/legChain.js` (parity test), PUT /api/shipments/:id/legs (whole
  route), `ProblemsDialog` + LegsTable `onRefuse`, the contract drop on Save (`stillOnContract`).
- **Typed contract legs** (§8.33) — `contract_legs.leg_type`/`movement_by`, `lib/routingLines.js` (+ service copy), the
  matcher on place, kind and mode, the shipment's CH leg wherever it sits, `RoutingLinesEditor` Leg dropdown.
- **EMO/IMO from the ports** (§8.46) — `lib/office-resolution.js`, GET /api/offices/resolve.
- **Release audit fixes** (TKT-YZ2EON) — the contract stays while the carrier has the booking (409 BOOKING_WITH_CARRIER);
  the creator's office as controlling office; a Pick-up leg needs its To; Dashboard `legChipLabel`.
- Verified locally on 2026-11-07: backend 130/130 files (CI rate-limit settings; distribution, contract and pdf-render services up), Vitest 514/514, Cypress 303/303 (41 specs, first run), build OK; the pre-release audit TKT-YZ2EON ran and its four findings were fixed.

## Recent changes (v0.91.12 "Endorsement")
Bundled release of everything built since v0.91.11 (ec6ab0b, d26ae3a and the release fixes). The pre-release audit
(TKT-KT4QIC, ARCHITECTURE.md §8.44) ran; its five main findings were fixed before the release, two low ones stay open.
- **House B/L** (Epic TKT-C7EBU3, §8.40) — `transport_documents` (role HOUSE), `lib/house-bl.js` (`ctx.houseBl`), `routes/house-bl.js`,
  `HouseBlPanel.jsx`; the office number series; eBL issuance and surrender (`lib/ebl.js`, the built-in eBL platform).
- **DCSA message review + phases 4–6 + remaining phases** (§8.41–§8.43) — SI 3.0, VGM 1.0 (`vgm_declarations`), T&T 3.0
  (`carrier_events`, `lib/track-trace.js`, `lib/milestone-events.js`), the Master B/L (`routes/master-bl.js`, amendments),
  OVS vessel times, ISO equipment and seals, Arrival Notice (`lib/arrival-notices.js`), Port Call (`lib/port-calls.js`).
- **House B/L audit fixes + DG** (TKT-J0SDVB, §8.44) — one title to the cargo (originals both ways, `voidBlock`, every
  container aboard, issuer SCAC); DG per equipment line in the booking; the shipper's `dg_emergency_*` contact (Profile →
  Dangerous goods), App Settings' Compliance tab removed.
- **Release audit fixes** (TKT-KT4QIC, §8.44) — shipment delete refused with an issued House B/L; `/dcsa-sim` token;
  Arrival Notice scoped to the carrier; closed shipments left alone by Arrival Notice and Port Call; VGM Simulator removed.
- backend 116/116 files (CI rate-limit settings, all services up), Vitest 383/383, Cypress 295/295 (38 specs, first run), locally, on 2026-10-29; the pre-release audit TKT-KT4QIC ran and its five main findings were fixed before the release.

## Recent changes (v0.91.11 "Helmsman")
Bundled release of the four epics built since v0.91.10, all uncommitted until this release. No pre-release audit was
run (the user chose to release without one, 2026-10-21).
- **Booking escalations** (Epic TKT-ASIYFL, ARCHITECTURE.md §8.36) — `booking_escalations` + `booking_escalation_steps`,
  `lib/booking-escalations.js`, `routes/booking-escalations.js`; roles `occ_ay`, `ccl_co`, `trade_ay` (`canActAs`);
  raised on reject, confirmed-with-changes or no answer (`sweepNoAnswer`, every 5 minutes); Book As Instructed; the
  Shipments list's Booking column; App Settings → Bookings; Reports → Carrier Responses.
- **Lane Steering** (§8.36) — `lane_steerings` + `lane_steering_options`, `routes/lane-steering.js`,
  `MdmLaneSteeringPage.jsx`; `ctx.steeringFor` (the customer's own line first, then everyone's).
- **Main vessel + Requested (A) vs Carrier (B)** (Epic TKT-O3YBNE, §8.37) — `lib/mainLeg.js` / `src/utils/mainLeg.js`,
  `LegRoles.jsx`; `lib/carrier-confirmation.js` + `CarrierComparison.jsx`; accept the carrier's changes.
- **SPOT rates** (Epic TKT-SRQF8R, §8.38) — `spot_offers` + `spot_offer_lines`, `lib/spot-offers.js`,
  `routes/spot-offers.js`, `SpotOffers.jsx`; the demo carrier's spot desk (`lib/dcsa-simulator/spot-desk.js`,
  `lib/carrier-integrations/demo-spot-v1.js`); `margin_rules` + `MdmMarginRulesPage.jsx`; the booking sends
  `contractQuotationReference`.
- **Where to book** (Epic TKT-KFGL81, §8.39) — `allocations.space_basis` (`lib/iso-week.js` / `src/utils/isoWeek.js`);
  `lib/where-to-book.js` = `ctx.whereToBook`, `routes/where-to-book.js` (`GET /api/where-to-book`,
  `GET /api/reports/steering`); `WhereToBook.jsx` in the contract picker; the six `shipments.steering_*` columns;
  `SteeringReport.jsx` on the Dashboard.
- **Fix** — `DatePicker` portals its calendar to `<body>` (glass cards broke `position: fixed`); `DatePicker.test.jsx`.
- **Verification** — backend 107/107 files, Vitest 339/339, Cypress 280/280 (none skipped) locally on 2026-10-21;
  services not re-run (no service code changed).

## Recent changes (v0.91.10 "Plimsoll")
Bundled release of everything pushed since v0.91.9 without a version (d127c72, 8c7f625, 476485e, be90890, 4c4040f,
0815581, 35b3b7a). The pre-release audit for it (TKT-SQVGJ2, 2026-10-09) found 11 issues, all fixed below.
- **Contract routing lines** (`lib/routingLines.js`, mirrored in `services/contract-management`) — one unique line per
  routing, ids stable across saves (upsert), 409 when removing a line a live shipment uses; a startup migration splits
  connected leg runs into lines. Option 1 legs editor (`RoutingLinesEditor.jsx`). ARCHITECTURE.md §8.33.
- **Space configurations on routing lines** (`allocation_routings`) with loop, customer and commodity; duplicate = same
  line + loop + customer + commodity + overlapping period; a loop swap drops only the space link
  (`revalidateSpaceLoop`); the sailing picker filters by loop and first origin TSP.
- **Contract consumption dashboard** — stacked bars per contract number, Sankey, weekly trend; pending counts against
  space; steering marker (`shipments.space_selection`), same-contract suggestion, overbook confirmation. §8.31–§8.32.
- **MDM commodity codes** (FAK = 9999) on contracts, shipments, quotes, opportunities (`commodityCodeError`).
- **Finance** (Epic TKT-XV4UHD + TKT-1V9GYU) — VAT per charge line, reverse-charge self-assessment, VAT liability panel
  (§8.29); statements snapshot VAT, carry one legal entity (`lib/legal-entities.js`) and count as issued everywhere; one
  SELL line per live billing document (`lib/billing-holds.js`); atomic GL Export claim, AR/AP at gross; gross
  receivables incl. confirmed statements; FR01/FR02/CN01 deletable only while draft; a shipment that billed its customer
  can't be deleted. Statements show Gross, VAT, Net.
- **Audit TKT-SQVGJ2 fixes** — consumption buckets, FX part-payments, Invoice Collections per invoice, statement-billed
  shipments, space badge counts pending, 90-day cap dropped, statements chased like invoices (TKT-IRH7WX), ZA/ZM/ZW +
  SGSIN master data, contract-service routing guard. Shipment status lock (Completed/Cancelled) and the cancel rule
  (carrier booking and submitted filings first), TKT-SPXTGR.
- **Time zones** (476485e) — `lib/timezones.js` + `data/port-timezones.json`; every location has a correct IANA zone;
  Port Locations shows zone, UTC offset and DST.
- **DCSA carrier lifecycle** (Epic TKT-KG4E49, §8.34) — Booking 2.0 adapter rebuilt to the published spec; update,
  amendment and cancel at the carrier; polling; Track & Trace 2.2 and Commercial Schedules pulls.
- **DCSA everywhere, phases 0–1** (Epic TKT-G2J60Z, §8.35) — vendored specs + `lib/dcsa/validate.js` + `codes.js`; the
  built-in DCSA carrier (`lib/dcsa-simulator/`, Test Tools → DCSA Carrier, App Settings → Demo carrier); the carrier's
  CONFIRMED confirms and deducts space; manual Confirm Booking, the old message simulator and eAdapter removed.
- **Fixes** — stable screening id on re-screen; shipment delete with a linked B/L; `SailingPickerModal` applies only its
  newest search and `mockSailings()` has a fixed transit per sailing; Test Tools lists only bookings CargoDesk still
  holds; `vite.config.js` pipes `/api` itself; tests independent of dev-database data (statement entity, offices,
  Charge Defaults), and `containers.cy.js`'s Central-contract block runs again.
- **Verification** — backend 95/95 files, services 19/19, Vitest 311/311, build, Cypress 250/250 (none skipped)
  locally; CI green on each pushed commit.

## Recent changes (v0.91.9 "Reckoning")
Bundled release — three new financial-integration features, none replacing an existing workflow.
- **GL Export** (`lib/gl-export.js`, `routes/gl-account-mappings.js`, `routes/gl-export.js`,
  Master Data → Finance + Financials → GL Export) — an admin-maintained Charge Code + Type
  (BUY/SELL) → GL Account mapping (a charge code with no mapping falls into a standing
  Unmapped/Suspense control account); 2 more standing control accounts (AR, AP), all 3 riding the
  generic Application Settings rather than a dedicated table. SELL recognized on invoice
  **confirm** (`shipment_documents`, FR01/FR02/CN01); BUY recognized on cost-line **post**. Every
  exported item is marked (`gl_exported_at`/`gl_export_batch_id`) so re-running a date range only
  picks up what's new; `gl_export_batches` is the permanent run-history audit trail. Output is a
  plain, generic journal-entry CSV — importable anywhere, not a live push to one specific system.
- **FX Revaluation** (`routes/fx-revaluation.js`, Reports → FX Revaluation tab, finance-only) —
  unrealized gain/loss (booked value at generation vs. today's live rate) and realized gain/loss.
  Realized needed **Mark as Paid** extended first (`ShipmentAccountingInvoicesPage.jsx`,
  `routes/shipment-ops.js`) — 3 new, fully optional columns capturing what was actually received
  in the invoice's own currency and that day's rate; left blank, byte-identical to before. Report
  only — no journal entries; that's GL Export's job.
- **Consolidated Statement Billing** (`customer_statements`/`customer_statement_lines`,
  `routes/customer-statements.js`, `CustomerStatementsPage.jsx`, Financials → Statements) — bill a
  customer once across several shipments instead of one invoice per shipment. Eligible-lines
  preview excludes anything already on a confirmed per-shipment invoice/credit-debit note or
  another live (non-voided) statement; same credit-hold/over-limit gate every other billing path
  enforces. Manual, on-demand only. A confirmed statement can't yet be voided/reversed (real,
  disclosed v1 limitation) and only accepts a single currency per statement.
- **Three real bugs, two found by the new test suite, one by live verification after tests
  passed** — an `eligible-lines` route registered after the resource's own `:id` wildcard was
  silently swallowed by it (the exact "specific route before `:id`" mistake this codebase has hit
  before, this time in code written for this same release — now a named Key pattern above so it
  stops recurring); a `$3,$4`-offset placeholder string built for one query was mistakenly reused
  in a second query binding only 2 values (Postgres/pglite can't type-infer the unreferenced
  `$1`/`$2`); the realized-gain/loss loop didn't skip a document whose cost lines could no longer
  be resolved (its shipment had been deleted — `shipment_documents` has no cascade relationship
  with `shipments`), fabricating a full "gain" against a $0 booked value.
- **Verification** — every touched file `node --check`ed, clean `vite build`; 96 new assertions
  across 3 new suites (`gl-export` 24, `fx-revaluation` 22, `customer-statements` 27) all passing,
  plus 114 adjacent regression assertions re-run clean. Live browser pass confirmed all 4 new
  pages render real data with no console errors, and is what caught the third bug above.

## Recent changes (v0.91.8 "Bastion")
Bundled release — a new Charge Defaults engine, seven newly-editable Shipment Conditions fields, a
Carrier Booking contract-number-vs-reference fix reaching the wire, and a 16-finding self-audit of
the prior two days' commits, all fixed.
- **Charge Defaults** — see the Key patterns and Database entries above for the mechanism. Admin UI:
  `src/pages/mdm/MdmChargeDefaultsPage.jsx` (Master Data → Finance). `tests/charge-default-setups.test.js`:
  33 assertions. A dedicated QA pass (create/edit/remove setups, shipment-level applicability) found
  and fixed 2 real bugs before ship: Region matching was dead on all real data (`countries.region_code`
  empty on every seeded country, fixed to read `port_locations.zone_code`); the "already covered" skip
  check was keyed on charge code alone, so a manual BUY line could wrongly block an unrelated SELL
  default of the same code (now keyed on type+code together).
- **Shipment Conditions, 7 fields now editable** — Incoterm, Commodity, Declared Value (+currency),
  Place of Receipt, Place of Delivery, B/L Number, B/L Release Type all get an Edit button/modal on
  `ShipmentConditionsPage.jsx`, matching the established edit-modal pattern; zero backend changes
  needed, the shipment PUT route already accepted these fields.
- **Carrier Booking contract number vs. reference** — Contract Number tile gets a violet/cyan
  contract-type pill (matching Contracts & Schedules' own styling); Reference tile now shows the
  *contract's own* real reference for Central bookings instead of `shipment.contractRef` (a copy of
  the contract's number made at assignment time, silently duplicating the tile above it). Reaches
  the wire too: the carrier booking-request payload (`routes/edi.js`) now fetches the linked contract
  directly and sends its genuinely distinct `contractNumber`/`contractRef`, instead of the same
  shipment-copied value under both names — some carriers match bookings on the number alone, others
  need both fields genuinely distinct, per direct account-manager testing.
- **Self-audit, 16 findings, all fixed** — `/code-review` across the prior release's commits plus this
  session's own uncommitted diff (8 parallel background review agents + 1 direct pass, cross-verified
  before any fix began). 2 security: cost-line writes and document/invoice writes (generate/confirm/
  reverse/mark-paid/BL surrender+release) had zero office-side check despite their own GET/list routes
  already filtering by the same rule — a wrong-side user could write, or discover-then-delete, a line
  their own list view correctly hid them from; closed via the same `blockIfWrongSide` primitive every
  other gated route uses. 7 correctness: the Charge Defaults race condition (see Key patterns); the
  "Your Side" badge read `activeOffice.department` instead of the server-computed `shipment.myOfficeSide`;
  Carrier Booking Review/Customs Filing Review never got migrated to `canEditShipmentSide` when their
  Details siblings did; 2 more theme-frozen colour objects; a NaN amount silently passed Charge
  Defaults' non-negative validation; `chargeCodeSide()` now normalizes to only ever return
  `"Export"`/`"Import"`/`null`. 3 efficiency: `resolveOfficeSideAccess` no longer re-derives checks
  `resolveOfficeAccess` already makes; the cost-line side filter batches its charge-code lookup into
  one query instead of one per row; Parties & Offices' two independent `shipmentParties.list` fetches
  collapse into one shared fetch (`ShipmentPartiesPage.jsx`). 2 simplification: `dashedBtn` duplicated
  across the Costs/Invoices Accounting tabs is now one `makeDashedBtn` (`shipmentDetailTheme.js`); 5
  pages now pass `useAuth()`'s own result straight through to `canEditShipmentSide` instead of
  reconstructing it by hand.
- **Verification** — every touched file `node --check`ed, clean `vite build`; 384 regression
  assertions green across 8 suites (`charge-default-setups`, `office-side-permissions`,
  `customs-filing`, `multi-entity-accounting`, `invoice-reversal`, `carrier-booking`,
  `document-signing`, `house-bl-lifecycle`), including 2 stale pre-existing assertions caught and
  fixed along the way (one literally asserted the write-gating gap as "by design"). Live browser
  check via a real Central shipment with a genuinely distinct contract number/reference confirmed
  the Reference tile fix and that both migrated Review pages render without error.

## Recent changes (v0.91.7 "Landfall")
Bundled release — closes out the Office-Side Permissions Epic and completes the Trade Horizon
restyle across every remaining Shipment Details page. Not run: an additional shipment-domain gap
audit (direct decision — two full QA passes this session already covered the surface touched).
- **Office-Side Permissions Epic (TKT-Z0LB0W), Phases 0-5, all Released** — per-shipment relative
  office-side scoping (`officeSideOf`/`resolveOfficeSideAccess`/`sideFromAccess`, server.js)
  computes a `myOfficeSide` field on every shipment; fixed-side write gates on Schedules, Cargo,
  Carrier Booking and Shipping Instructions; Container Events stay deliberately ungated (shared,
  not side-owned); Export/Import Services gate by the service's own side, not a fixed section;
  Parties gates role-based (Customs Broker/Trucker are side-bound, Forwarder isn't); Customs
  Filing splits its gate per filing type; Cost Lines get a line-level read filter by a new
  `charge_code_sides` table while writes stay ungated; a new `vessel_arrived` milestone trigger
  opens an ops-automation Kanban ticket addressed to the import office's manager.
  `src/utils/officeSide.js`'s `canEditShipmentSide` is the one client-side mirror every consuming
  page now shares. `tests/office-side-permissions.test.js`: 50 assertions, permanent regression
  suite.
- **Trade Horizon "New Style" restyle, the rest of Shipment Details** — a stat strip above a real
  `<table>` on Cargo (replacing the old sidebar tree), History and Accounting's Invoice/Cost
  Entry; Involved Offices flattens to one card per side with Manager/Line Agent inline plus a
  Your Side/Read-only badge wired to `myOfficeSide`; Export/Import Services gets the same
  Export=cyan/Import=violet card treatment (also finishes Overview, whose only real content this
  is); GP Overview gets a new header/stat-strip only — `GpBreakdownPanel` is shared with
  ReportsPage.jsx, so forking it was declined, the same call already made once for this exact
  tradeoff. Shipping Instructions, Documents, Carrier Booking (Details+Review) and Customs Filing
  (Details+Review) are forms/workflows, not lists, so they get a straight token migration in
  their existing layout instead; Documents' own doc-type readiness list did get a real table,
  since that part IS a genuine list. `SailingPickerModal` is deliberately left on the base theme
  — shared with the New Shipment form, which stays out of scope; migrating it would only move the
  seam, not remove it.
- **Fixed: theme-toggle-stale colour lookups** — see the new pattern bullet above. Found in 4
  files, all fixed the same way.
- **Fixed: Carrier Booking / Customs Filing Details↔Review tab could go stale (pre-existing, not
  part of the restyle)** — `ShipmentCarrierBookingPage.jsx`/`ShipmentCustomsFilingPage.jsx` each
  seed their tab via `useState(initialTab)`, which only runs once; App.jsx renders the same
  component instance for both the `-details` and `-review` page keys (no `key` prop, so no
  remount), just with a different `initialTab`. Navigating the hash between them while already
  mounted — the notification bell and Test Tools' "Open Review Page" both do this — left the tab
  strip and content stuck on whichever tab was active at first mount. Fixed with
  `useEffect(() => setActiveTab(initialTab), [initialTab])` in both files.
- **Verification** — two full QA passes, both via a real running browser and a freshly created,
  fully realistic shipment (kept, not deleted, per this project's own verification-artifact
  convention): one end-to-end pass driving all ~18 Shipment Details pages with real interactions
  on the highest-risk change (the dropdown-to-icon-button conversion on Invoice/Cost Entry rows,
  confirmed to target the correct row, not just the first one); one focused pass stress-testing
  the tab-sync fix from every real trigger path (direct hash change both directions on both page
  pairs, real sidebar-click navigation, in-page tab-button clicks as a regression check). Both
  passed clean.

## Recent changes (v0.91.6 "Concourse")
Bundled release — the shared table system reaches every list page, Space Configurations gets an Origin/Destination
Trade split, five pages move into a Financials sidebar group, and a shipment-header modal that could not be closed is
fixed. Rolls up the unversioned commit 37e4d13. Not run: a shipment-domain gap audit.
- **Shared table system, all list pages** — Contracts and Customers via `/table` siblings, Opportunities and Freight
  Audit in place, and a client-side tier (`src/utils/localTableQuery.js`) for Credit Overrides, Schedule Search and Space
  Configurations. See ARCHITECTURE.md §8.23 for each adopter's decisions.
- **Space Configurations** — Origin Trade / Destination Trade columns under one "Trade" heading (missing lanes derived from
  ports, dashed pill); search, header checklists, sort-only Confirmed header (awarded TEU / consumption); scrolls sideways when
  narrow; form Trade panel as two cards. New: `ColumnSort`, `LanePill`, `src/utils/spaceConfigTable.js`, and opt-in DataTable
  features (`column.group`, `column.sortOptions`, `rowAccent`, `scrollX`, `uppercaseHeaders`).
- **Financials sidebar group + hub** — `FinancialsPage.jsx` (`#financials`), `src/utils/financialsNav.js` (one role rule for
  sidebar and cards), group after Dashboard, unfolds by itself for its own pages, Opportunities beside Quotes, Freight Audit no
  longer under Dashboard. Every page keeps its address. See ARCHITECTURE.md §8.25.
- **Fixed: overlays inside the shipment header** — `#shphdr` has `backdrop-filter`, which makes it the containing block for
  `position: fixed`, so the Loop route modal (and the compliance, contract-mismatch and tracking-link modals and the Messages
  and Tickets drawers) laid out against the header card and could not be closed. They now render as siblings of the card;
  `ShipmentHeaderBar.test.jsx` guards it. **Rule: never render an overlay inside an element that sets `backdrop-filter`,
  `filter` or `transform`.**
- **Fixed: Edit overwrote a chosen trade lane** — the space-configuration form's lane loader tested the source text of a state
  setter, never true, so opening Edit replaced a non-primary lane with the port's primary. It now keeps the stored lane.
- **Modal closes on Escape** — topmost only, never a `hideClose` modal, IME-safe; popups inside a modal consume their own first
  Escape. Like ×, it discards unsaved edits.
- **Test-mock lesson** — a vitest mock of `../api` must copy names from `src/api.js` (a mocked `api.portLocations`, real
  `api.ports`, let tests pass while the real page came up empty). The App-shell tests mirror the real object for this reason.
- **Tests** — 194 frontend tests in 13 files (was 87 at the end of the table-system rollout); backend contracts-table, customers-table,
  freight-audit-table and opportunities suites. Mutation-checked; every page driven in a real browser.

## Recent changes (v0.91.5 "Chartroom")
Bundled release — Master Data gains a real Eastbound/Westbound loop editor and an HS Codes
registry, the Trade Horizon design system gets a light theme, Quotes becomes the pilot for a
shared Shipments-style table system, and the CI pipeline goes green again after being red since
v0.91.3. Three of the four commits landed unversioned (a1b52ef, 45b8bee, 7c9015a); this bump
rolls them up.
- **Loop Codes MDM: Eastbound/Westbound editor** — "Edit" and "Edit Rotation" are now one tabbed
  modal (Details / Rotation). The rotation is two independently-ordered columns backed by a real
  `loop_code_ports.direction` column (`'EB'|'WB'`, default `'EB'`, idempotent `ADD COLUMN IF NOT
  EXISTS`); a port may legitimately appear in both. On save the two columns are concatenated
  Eastbound-first into the flat `sequence_order`, so no other consumer had to change. Convention:
  transatlantic Europe→US is Westbound, transpacific Asia→US is Eastbound. `LoopRouteModal` (the
  shipment header's Loop field) used to guess direction from port longitude and now reads the
  stored value; it also renders a genuine single-port leg instead of hiding it behind "No
  eastbound ports registered". AL1 carries the real Hapag-Lloyd Gemini rotation (Southampton →
  Rotterdam → Hamburg → Wilhelmshaven → New York → Norfolk → Philadelphia → Saint John, sourced
  from Kuehne+Nagel's public schedule page). **The other five loops (AL5, ME9, PL2, PL7, TP3) got
  correct directional splits but their port lists are NOT yet verified against a public source** —
  that research is still open.
- **HS Codes MDM + registry-backed lookup** — new `hs_codes` table, `routes/hs-codes.js`,
  `MdmHsCodesPage`, and a curated 48-entry real HS-6 set (`data/hs-codes.json`, seeded by
  `import-mdm-data.js`). Deliberately separate from `commodities` (CargoDesk's internal
  cargo-grade catalogue) and `duty_rate_chapters`. `GET /api/hs-codes/eu-lookup` proxies
  tariffnumber.com's free endpoint live and never persists the result, because its terms forbid
  storing or caching. The free-text HS Code inputs in `ContainerForm`'s Cargo Details and the
  per-package override became `HsCodeCombobox`; a pre-existing free-text value still displays.
  The draft container row on `ShipmentFormPage` (classic-themed, not Trade Horizon) is still free
  text.
- **Trade Horizon light theme** — Dashboard and Shipment Details now follow the app's dark/light
  toggle. `HZ_DARK`/`HZ_LIGHT` + `applyHzTheme`/`applyDashboardHzTheme` (see Key patterns), new
  pill-text/chip-text tokens so tinted pills stay legible on white, and a card blur/shadow retrofit
  so light glass cards separate from a light background. Command Center already supported light.
- **Dropdowns rendering off-target inside glass cards** — Equipment Type (and the new HS Code
  combobox, which had the same flaw) opened far from its input: a Trade Horizon card's
  `backdrop-filter` redefines the containing block for `position: fixed` descendants. Both now
  render through a portal to `document.body` (see Key patterns for the rule and its remaining
  exposure in the other comboboxes).
- **Shared table system, Quotes as the pilot** — `lib/tableQuery.js` (server), `useTableQuery`
  (state), `DataTable`/`TableToolbar` (rendering); `GET /api/quotes` now does server-side
  filter/sort/search/paging and `GET /api/quotes/filter-options` feeds the header checklists.
  Quotes' old Status dropdown was removed — the Status column header filter replaces it rather
  than leaving two possibly-disagreeing ways to filter one column. The other operational lists
  are not migrated yet; `routes/shipments.js` still has its own inline copy of the same logic.
- **Shipment Details sidebar, forms and contract fixes** — the sidebar gains a collapsible icon
  rail and per-group folding (personal, `localStorage` only) plus a milestone-driven vitals
  card; "+ Add Leg" opens a Pick-up / SEA / Delivery type menu. Three contract-path fixes:
  the v0.91.4 CRD-vs-ETD guard fix was incomplete — it gated on the request *containing*
  `cargoReadyDate`/`etd`, but `ContractAssignModal.finish()` always PUTs the full shipment object,
  so both were always present and a stale mismatch kept wiping `contractId` (re-confirmed live on
  SHP-RN2X5O); the guard now compares the effective values to the stored ones. A stale
  "Requires Review" left by a past firing now auto-clears to Active when a fresh contract is
  assigned after the dates are fixed (narrow: never overrides a status the caller sent). Contract
  match results are de-duplicated by `id::routingId`, and `/api/allocations/match` treats `etd` as
  optional (a blank ETD used to return `[]`, so the space-configuration search looked dead during
  shipment creation).
- **CI green again** — CI had been red since v0.91.3, which made `emoOfficeId`/`imoOfficeId`
  required at shipment creation. ~75 tests looked up "the first active SE/SI office", which only
  ever existed in the long-lived local dev database, so on CI's empty database the first backend
  file failed and — because `npm test` is a `&&` chain — ~65 files never ran, and 19 of 26 Cypress
  specs died in their `before` hook. Every affected test now calls `ensureOffices()` (see Key
  files). That fix exposed a second one: the backend job's `LOGIN_RATE_MAX` of 200 was sized for 29
  test files and ran out around file 60 of 73, so it is now 1000 (Cypress job unchanged).
  Verified against a throwaway clone with no `pgdata/`: backend 73/73, Cypress 26/26.
- Tests: `tests/quoting-rfq.test.js` +15 assertions (repeated params, comma-in-name, route filter,
  AND semantics, empty selection, case-insensitive search, newest/oldest, paging, filter-options);
  new `src/hooks/useTableQuery.test.jsx` and `src/components/shared/DataTable.test.jsx` (23 tests);
  frontend suite 5 files / 33 tests. Clean `vite build`. No shipment-domain gap audit was run for
  this release — the last (2026-09-18) was clean and nothing here touches the shipment lifecycle.

## Recent changes (v0.91.4 "Ratify")
Fix wave — three real bugs found via direct user testing of the Contract Picker (Shipments >
Schedules > Change Contract), plus one they led to: a data-corruption-style bug that could
silently and permanently block a shipment from ever having a contract set again.
- **Contract Picker UX fixes** — reopening "Change Contract" showed the shipment's own
  already-assigned Central contract as a plain, still-clickable card; clicking it re-ran the
  full pick flow (including the Schedules page's chained sailing search) for a no-op reselection.
  `ContractPickerModal` now accepts a `currentSelection` prop (from `ContractAssignModal.jsx`)
  and renders that card with a "Currently selected" badge, disabled from being re-picked; its
  grouped-routing card auto-expands so it isn't hidden. A card click also no longer commits
  immediately — it stages the pick ("Selected — confirm below") behind an explicit Confirm
  Selection / Cancel bar, so a misclick can't fire onSelectContract/onSelectAllocation by
  accident; Cancel discards the staged pick without closing the modal.
- **Background scroll leak, app-wide** — the shared `Modal` primitive had no scroll lock, so a
  wheel-scroll over any open modal fell through to `App.jsx`'s own `<main id="app-scroll-main">`
  (not `document.body`) behind it. Fixed with a reference-counted lock so stacked modals don't
  unlock prematurely.
- **CRD-vs-ETD guard silently and permanently blocking a shipment's contract** (found live on
  SHP-S0Z326) — the guard that auto-clears a shipment's contract when Cargo Ready Date falls
  after ETD (`routes/shipments.js`) read both dates through a partial-update helper that falls
  back to the already-stored value whenever a request doesn't send one — so once a shipment ever
  drifted into a stale `cargoReadyDate > etd` state, EVERY later, unrelated save (including a
  plain contract pick) re-wiped `contractId` back to blank forever. Fixed by gating the guard on
  the request actually sending `cargoReadyDate` or `etd`. Also wired the backend's own
  `scheduleDropped: true` response flag — carried since v0.90.1 specifically for this — to an
  actual frontend warning toast, which had never been connected to one.
- New regression coverage in `tests/contract-carrier-mismatch.test.js` (13 new assertions, 33/33
  total). Clean `vite build` throughout.

## Recent changes (v0.91.3 "Horizon")
Bundled release — the Trade Horizon visual language (first shipped on the Dashboard) now covers
Command Center and the full Shipment Details experience, plus a shipment-integrity fix wave.
Batched per this project's own bundling precedent (v0.85.0/v0.90.0/v0.90.1/v0.90.3/v0.91.0).
- **Command Center restyle + Excel-style column filters** — Command Center gets the same
  page-scoped Trade Horizon treatment already on the Dashboard (no shared token/primitive
  changes), real per-carrier brand colors on carrier badges, an expand/collapse control for
  Recent Shipments, and data-testid coverage. Shipments + Dashboard both gain Excel-style
  per-column filter popovers backed by a new `GET /api/shipments/filter-options` endpoint and
  multi-value query params, replacing the old single-select carrier dropdown and status chip row.
  Also fixes the bell's expiring-contract items opening the plain Contracts page instead of the
  specific contract's edit modal.
- **Shipment Details restyle** — the persistent header (`ShipmentHeaderBar`) and Explorer sidebar
  (`ShipmentDetailSidebar`), plus Overview/Conditions/Parties & Offices/Contracts &
  Schedules/Cargo/Milestones & Events, all move to Trade Horizon via a new shared
  `src/pages/shipments/shipmentDetailTheme.js` module (mirrors Command Center's own token values).
  The header's minimized state gained a real divided-segment info strip (incoterm, carrier+vessel/
  voyage, contract, cargo summary, cargo value, shipper, open tickets); ETD/ETA now render grouped
  under each POL/POD code; a DG shipment shows its IMDG class badge beside the route block with
  the class's real regulatory meaning (`IMDG_CLASSES`) captioned underneath. Two seams are
  deliberate and disclosed: the Route Legs table and `ContractPickerModal` both live in
  `ShipmentFormPage.jsx` (out of this pass's scope) and keep their prior styling wherever they
  render inside an otherwise-restyled page. Purely visual — zero behavior/state/prop changes.
- **Shipment integrity fix wave (`TKT-FH5Q94` and adjacent)** — `emoOfficeId`/`imoOfficeId` are now
  hard-required on `POST /api/shipments`; container numbers are enforced unique per shipment on
  create and edit (`409` on collision, plus matching frontend validation in `ContainerForm`);
  `declaredValue` rejects a negative number with a clean `400`; `CustomerCombobox` now explains
  when a role-filtered search matches nothing (with a one-click "browse all" fallback) instead of
  going silent; fixed a `Form.jsx` `Sel` bug where an error state's `borderColor` was silently
  overridden by the field's own unconditional `border` shorthand.
- Every test file touching a changed route/component re-run green, including 18 Cypress specs
  updated to supply the newly-required `emoOfficeId`/`imoOfficeId`. Clean `vite build` throughout.

## Recent changes (v0.91.1 "Bulkhead")
Hotfix — a User Management/access-scoping redesign plus a deep-dive QA pass on shipment
creation/editing that it prompted. 8 real findings across both passes, all fixed same day.
- **User Management redesign** — `user_scope_items` gains `branch_office`/`country_office` item
  types (a Branch/Country office-visibility grant cascading to every office under it, dual-path
  country matching since ~75% of real offices have no `branch_id`) plus an `excluded` flag to
  carve a narrower exception back out. Grants are role-blind and widen which offices a user can
  switch *into* one at a time — the existing single-active-office model is unchanged, not made a
  simultaneous union. `quotes`/`opportunities` gain `office_id` and now run through a new
  `applyOfficeScopedAccessFilter` (`server.js`) — previously neither had ANY access scoping. New
  `sales` role (rank 1, tied with `occ_bk`/`trade_manager`) owns the quoting pipeline with
  deliberately no booking authority. See `USER-MANAGEMENT-REDESIGN.md` for the full model.
- **3 bugs found by this redesign's own pre-ship QA pass**: `requireRole` never respected a
  deliberate `X-Active-Role` downgrade (a `sales`+`occ_bk` user switched to "Sales" could still
  create a real shipment) — fixed with membership-based downgrade logic after a rank-based first
  attempt silently failed for co-equal-rank roles specifically; login/`/api/auth/me` never learned
  about the new grants, so a grant-only user got an empty office picker and either saw everything
  or nothing depending on the route — fixed by merging grant-derived offices into both endpoints;
  the office backfill migration matched almost none of the real dataset (no real account has a
  default office marked) — widened to fall back to a user's earliest assignment.
- **5 bugs found by the shipment creation/editing deep-dive this prompted** (2 pre-existing,
  unrelated to the redesign itself, surfaced by the same pass): the generic
  `PUT /api/shipments/:id` accepted EMO/IMO/Controlling office reassignment with zero
  authorization check, department validation, or audit trail — the ordinary Edit Shipment form
  could silently do what the dedicated `reassign-office` endpoint correctly blocked; now enforces
  the identical checks. The same route was a silent full-replace — omitting any of ~30 fields
  blanked it as though deliberately cleared; now a true partial update. `POST /api/shipments`'s
  create response and quote-conversion's `shipment` field both skipped the shared enrichment other
  shipment responses already had (blank port/office names, zeroed margin/teu) — both now share one
  fragment via `ctx`. Quote-line `quantity` had no validation (`0` silently became `1`, negatives
  flowed into real negative revenue) — now rejected with a clean 400.
- Full 73-file backend suite (2452 assertions) and frontend Vitest suite (10/10) re-run green
  after every fix in both passes; clean `vite build` throughout.

## Recent changes (v0.91.0 "Interchange")
Bundled release — several previously-uncommitted features plus a gap-closing audit wave, batched
into one version per this project's own bundling precedent (v0.85.0/v0.90.0/v0.90.1/v0.90.3).
- **DCSA Multi-Carrier Integration (Epic `TKT-KG4E49`, Stories 1-5)** — real per-carrier API
  connectivity behind a registry pattern (`lib/carrier-integrations/registry.js`), so a second or
  third carrier needs only a new `carrier_integrations` row, never new route code. One generic
  adapter ships, `dcsa-bkg-v2.js` (DCSA Booking API v2.0.5) — builds a spec-shaped booking request,
  verifies an inbound HMAC-signed webhook, maps CONFIRMED/REJECTED/anything-else to
  confirmed/rejected/confirmed_with_changes (never silently confirms an unrecognized status). New
  `routes/carrier-webhooks.js` is the single shared inbound entry point; needs the raw request
  bytes ahead of the global JSON parser for signature verification. Credentials are write-only
  (`hasCredential`/`hasWebhookSecret` booleans, mirroring `carrier_eadapter_configs`), deliberately
  not the generic `app_settings` pattern (which already leaks `ai_api_key` in plaintext). Master
  `api_carrier_integrations_enabled` kill switch falls back to the existing simulator byte-for-byte
  when off. New `MdmCarrierIntegrationsPage.jsx`. 30 assertions in
  `tests/carrier-integrations.test.js`. Story 6 (a real carrier sandbox signup) is a business/ops
  task, left to the user.
- **Shipping Instructions** (2026-09 FCL export gap analysis, finding #1) — one row per shipment,
  mirroring `routes/customs-filing.js`'s Draft→Submitted→Confirmed/Rejected shape exactly
  (simulated/mock only). New `ShipmentShippingInstructionsPage.jsx`; a new Test Tools tab exposes
  the cross-shipment `GET /api/shipping-instructions` search endpoint, which existed with no UI
  consumer until this pass. Same gap-analysis wave also closed VGM method/simulator, AES/EEI
  fields, the BC01 document, and Sailed/Discharged milestones.
- **Space Configuration & Allocation Consumption gap-closing wave** — closed all 9 gaps from a
  dedicated spec (three independently-computed, sometimes-disagreeing TEU-consumption engines):
  the per-shipment space badge (`recomputeSpaceBadge`) is now wired to a real "Space
  Exceeded"/"Space Warning" chip on the shipment header + list row, firing on allocation
  link/change/clear, sibling delete, and booking cancellation; the Consumption Dashboard now
  matches shipments to allocations by the real `allocationId` (was a carrier+contract+lane
  heuristic that could disagree with the real figures); cancelling a shipment now cascades to
  cancel its linked carrier booking; `shipments.allocation_id`/`allocations.contract_id` are now
  real FKs (previously `''`-defaulted text) with clean 400s on violation; retyping away from
  Central auto-clears the allocation with a `SPACE_ALLOCATION_AUTO_CLEARED` audit event; the
  originally-designed overage/skip auto-chat messages now actually post; dead `coverage_scope`
  column removed; `container_type_definitions.teu` is now the real source of truth for TEU math
  end-to-end (falls back to the standard 20ft=1/40ft=2 rule). Along the way, fixed a SQL
  correlation bug in the new shared `TEU_EXPR` helper (an unqualified column inside a correlated
  subquery resolved to the subquery's own table), FK violations leaking as raw 500s, and two
  separate read-modify-write regressions that turned a genuine `NULL` allocation into `''` against
  the new FK (`syncShipmentFromLegs`'s leg roll-up, and `routes/quotes.js`'s conversion insert —
  the latter traced to the live database's own column `DEFAULT` still being `''`, since a
  schema-string edit alone doesn't retroactively alter an already-created column). Verified via a
  13-assertion live script plus the full 71-file suite, zero regressions, clean `vite build`.
- **Also**: `KanbanPage.jsx` (3820 lines) split into 18 focused components under
  `src/pages/kanban/`, no functional change. Full version history extracted from README.md into
  `CHANGELOG.md`; README's Features section reorganized into named categories.

## Recent changes (v0.90.3 "Ledger's Edge")
Closes out the Shipment-Domain Gap & Dead-Code Audit (started 2026-09-02) — all 37 route files
now have at least one dedicated, live-verified audit pass — plus one new feature (Rate
Reconciliation) built off a direct bug report found while wrapping up the audit. See
`src/version.js`'s own CHANGELOG entry for the full writeup; summary here:
- **5 real audit findings, 2 CRITICAL**: `routes/shipments.js`'s second-order
  `shipmentScopeParamCheck` bypass recurred across 12 more routes (containers/events/packages/
  parties/side-offices, `TKT-YXKPCS`); `GET /api/containers` leaked the entire company's
  container manifest to every logged-in user on every login — not dormant behind a toggle like
  most other gaps this audit found (`TKT-TZ5PR9`); `routes/carrier-invoices.js` had **zero**
  shipment-scope enforcement anywhere in the file — a scoped user could read/dispute/create
  carrier invoices on any shipment company-wide (`TKT-Z6C81S`, the most severe finding of the
  whole audit); `DELETE /api/offices/:id` and `DELETE /api/allocations/:id` were both missing
  delete-guards, silently orphaning `shipment_services`/`scheduled_reports`/`shipments.allocationId`
  references (`TKT-PQ89VW`, `TKT-V5ELDA`); `GET /api/allocations/conflicts` had the same
  recurring `mdm_source` bypass already fixed 6+ times this audit (`TKT-8IYCMQ`).
- **Rate Reconciliation** (`TKT-NU524E`) — `SERVICE_CODE_MAP`'s `DOC` no longer aliases to the
  same `'B/L Fee'` label as `BL`/`BLF` (a real, distinct charge type was silently collapsing
  into the wrong name). `PUT .../cost-lines/:id` now flips a line's `source` from `'contract'`
  to `'manual'` on any real edit, so a dispatcher's own correction can no longer be silently
  destroyed by a later "Update Carrier Costs"/"Import from Contract" refresh. Both of those
  actions now open a shared "Reconcile Carrier Costs" modal (new `GET .../cost-lines/
  reconcile-preview?mode=import|update`, new `computeCostLineReconciliation`/
  `applyReconciliation` in `server.js`) showing a diff (Match / Contract rate changed / Manual
  override / New on contract / Removed from contract) with three outcomes: Overwrite All
  (deliberately reaches manual overrides too), Ignore & Add Missing Only (purely additive,
  touches nothing existing), Discard (true no-op). The Contracts & Schedules page's "Rate ID"
  field now shows the shipment's own single latest rate snapshot id instead of joining every
  rate line on the assigned contract (which legitimately carries several).
- Every fix live-reproduced before/after with scratch fixtures (SHP-WKX04E itself left
  untouched, verified read-only). New `tests/rate-reconciliation.test.js` (27 assertions); every
  test file touching a changed route re-run green, zero regressions. Clean `vite build`. Full
  writeup in `ARCHITECTURE.md`'s audit log; a Kanban ticket per fix under Epic `TKT-E25769`.

## Recent changes (v0.90.2 "Ol' Scratch")
Hotfix — a real, reproducible database-corruption bug, found and fixed the same day it was
reported live against a customer's fresh clone.
- **The bug**: pglite (the embedded WASM Postgres this app falls back to for local dev whenever
  `DATABASE_URL` is unset) tolerates exactly ONE process holding `pgdata/` open at a time. Running
  `npm run seed` in a second terminal while the server was still up in the first silently
  corrupted the WAL — with no error at the time. The corruption only surfaced later, on the
  server's NEXT restart, as an opaque `RuntimeError: Aborted(). Build with -sASSERTIONS for more
  info.` out of `lib/schema.js`'s `initSchema`, with nothing in the error pointing back to the
  actual cause. Two days of misdirected investigation (macOS 26/Apple Silicon WASM compatibility,
  Node 26 vs Node 24, IT-governance-blocked workarounds) turned out to be chasing a coincidence —
  confirmed only once the user described the exact repro sequence, which reproduced byte-for-byte
  on an unrelated Windows machine on the first try.
- **The fix, at the layer it actually belongs**: `lib/db.js` now acquires a real OS-level
  exclusive lock (`pgdata/.cargodesk.lock`, PID-stamped) the moment it opens a pglite connection —
  a second process now gets an immediate, loud, actionable error naming the conflicting PID,
  instead of a silent corruption discovered days later. Stale locks from a crashed process are
  detected automatically (`process.kill(pid, 0)` liveness check) and reclaimed rather than
  permanently blocking future starts. Real Postgres (`DATABASE_URL` set) needs none of this — the
  lock only ever engages on the pglite path. `scripts/import-mdm-data.js` also gained its own
  upfront port-3001 check as a friendlier first line of defense before the deeper lock has to fire.
- **New `npm run setup`** (`scripts/setup.js`) — automates the correct one-time sequence (boot →
  wait for healthy → clean shutdown, releasing the lock → seed) so nobody has to get the ordering
  right by hand; now the recommended first-run path.
- **Also fixed**: README.md/CLAUDE.md were both still describing the pre-Postgres-migration
  SQLite auto-copy mechanism (dead for months) in several places, including one README line that
  told readers to do the exact opposite of what's safe ("run npm run seed with the server already
  running") — the most direct plausible source of the incident. Rewrote every stale onboarding
  reference in both files; added a real Troubleshooting entry for this exact crash signature.
- Verified: the lock blocks a concurrent second connection (tested directly, bypassing every
  script-level guard) and allows normal sequential use; `npm run setup` runs clean end-to-end; the
  original bug was reproduced before the fix and confirmed clean after it, same machine, same
  sequence. A full 71-file regression pass run twice — once under Node 24, once under a portable
  Node 26.8.1 binary — confirmed zero Node-version-related regressions in this codebase; the one
  failing file (`billing-performance.test.js`, pre-existing, unrelated) failed identically under
  both versions.

## Recent changes (v0.90.1 "Bulwark")
Two new features plus a bundled fix wave — a continuous session's output, same bundling call as
v0.90.0/v0.85.0's own precedent.
- **Loop Codes MDM registry** — a shipment header's Loop field has always been a bare derived
  string (`deriveLoopCode`, `shipment_schedules[0].service`) with nothing behind it to click
  into. New `loop_codes`/`loop_code_ports` tables back a new Master Data → Loop Codes page (list,
  create/edit, a drag-to-reorder rotation editor) and a `GET /api/loop-codes/resolve?code=`
  lookup returning `null` rather than 404 on a miss — a shipment's derived loop string has no FK
  into this registry, so a miss is the expected, normal case. Clicking a Loop field (now only
  clickable when a loop string actually exists) opens `LoopRouteModal` — a linear rotation
  timeline with the shipment's own matching POL/POD highlighted as a hub, built from a real
  carrier Service Explorer screenshot supplied mid-session, which favored exactly this
  linear-timeline view over a full map for a single already-known loop. Verified live end-to-end
  against a real shipment whose actual derived loop code matched a newly-registered loop.
- **Danger Zone "Shutdown Dev Server" button** — direct follow-up to a recurring real question
  ("if I ctrl+c this may trigger failures, any other way?"): Windows can't reliably deliver a
  real, catchable signal to a background/detached process (`taskkill`, cross-process
  `process.kill` both force-terminate rather than letting the shutdown handler close the database
  connection first). New admin-gated, dev-only `POST /api/admin/dev-shutdown` (404s in
  production) calls the same `gracefulShutdown()` the existing loopback-only
  `/internal/dev/shutdown` route already uses; `GET /api/health` now reports `devMode` so the
  button never renders against a production deployment. Caught live: the shared `ConfirmModal`
  component's confirm button was hardcoded to "Confirm Delete" — fixed with a new optional
  `confirmLabel` prop (defaults to the old text, every other caller unaffected). README gains a
  "Stopping the Server" section and an updated `EADDRINUSE` entry that tries the graceful route
  before a forced kill.
- **Fix wave**: ETA/ETD were never sea-leg-only in `syncShipmentFromLegs` — `first.etd`/`last.eta`
  used whatever legs sat at array position 0/-1, breaking once a Delivery leg (whose own eta is
  essentially never filled in) existed; root cause on a real shipment (SHP-WKX04E) traced to a
  Delivery leg's stale legacy `mot='SEA'` matching ahead of the real SEA legs. Fixed via a new
  `isSeaLeg` helper trusting `leg_type` first. Sailing search (`catalogSailings`) could show the
  same physical sailing 2-3x — deduped nothing before its own `LIMIT 20`; fixed by over-fetching
  and deduping on `schedule_key` first. Admin-set passwords bypassed the password policy entirely
  (TKT-JJMD2A) — self-service change-password always enforced it, admin-created/reset passwords
  never did; both `POST`/`PATCH /api/users` now enforce it, frontend gained a live
  `PasswordStrengthMeter`. New `sso_enforce_exclusive` (TKT-8P35S0, see `app_settings` above).
  User country-scope only ever checked the POL side (TKT-M7XHLA) — fixed to match either end,
  same as `trade_lane` scoping already did. A fresh login could render blank (the post-login
  redirect never moved the hash off the literal `#login`) — now explicitly redirects to `#home`.
  `shipment_legs` never persisted a resolved port name despite the frontend already sending one
  (see `shipment_legs` above). Shipment header gained a foldable/minimized-by-default chip-row
  summary and a location-name reformat (resolved name + country code primary, UN/LOCODE demoted
  to a caption), plus a redesigned crane/warehouse-door pill icon set sized for 4K legibility.
- 339 assertions re-confirmed green across every directly affected suite, plus a clean production
  build. `document-templates.test.js`/`house-bl-lifecycle.test.js` (shipped in v0.90.0) were found
  never wired into the `npm test` chain — added.

## Recent changes (v0.90.0 "Blueprint")
Two features plus a fix wave, bundled into one release rather than three incremental version
bumps for what was really one continuous working session's output (same call as v0.85.0's own
bundling).
- **House B/L Lifecycle Status Tracking** — informed by sourced CargoWise research (Consol/
  Shipment model, eHBL lifecycle language "create/issue → publish/distribute → update/amend"),
  closing a real gap: CargoDesk had no way to record whether a generated House B/L had actually
  been issued, surrendered at origin, or released at destination — `shipments.bl_release_type`
  only ever classified WHAT KIND of release applies, never the real-world temporal state. Direct
  scoping decision: EDI/electronic-transfer explicitly deferred, ships as document generation
  plus the existing print/email distribution only.
- "Issued" reuses the existing `draft→confirmed` transition on a `BL01` document — no new state
  needed — and now also auto-completes the previously-dormant `bl_issued` milestone step (seeded
  since the milestone sequence existed, never wired to any trigger before this). Two new manual
  actions, Mark Surrendered and Mark Released (new `shipment_documents` columns, see table above),
  idempotent, logged via the existing `entity_events` mechanism so they show up in the document's
  existing history modal for free.
- **Document Template Editor** — direct request: let staff define their own document layout per
  office/carrier using a free-form visual drag-and-drop canvas (explicitly chosen over a simpler
  reorderable-field-list alternative), so a layout change no longer means editing JS code. `BL01`
  pilot only — see `document_templates` in the table above and `src/utils/templateRenderer.js` in
  Key files. Canvas dragging/resizing needed a genuinely new interaction for this codebase (every
  prior drag-and-drop here is native HTML5 DnD for list reordering) — plain `onMouseDown`/
  `mousemove`/`mouseup` tracking instead, no new dependency.
- A real Express route-ordering bug was caught by the feature's own test suite:
  `/api/document-templates/:id` was registered before `/resolve`, so `:id` greedily captured the
  literal string "resolve" — fixed by reordering the route registrations.
- **Fix wave**: a real regression in the shipment Edit form — editing ANY field (even something
  unrelated like Booking Reference) on a shipment with zero `shipment_legs` rows (e.g. one
  created directly via API/import, never through the New Shipment form's own leg-creation flow)
  silently cleared `pol`/`pod`, since the save payload always sent leg-derived values with no
  fallback to the shipment's own already-correct current `pol`/`pod` when no legs exist to derive
  from. Server-side validation correctly rejected the resulting empty `pol`/`pod` with a 400,
  surfacing as an uncaught promise rejection in the UI. Fixed in `ShipmentFormPage.jsx`'s
  `handleSave` to fall back to the shipment's existing values in edit mode.
- Also fixed 3 failing/flaking Cypress specs found in CI: `carrier-agents.cy.js` (a
  fullwidth-plus-vs-ASCII-plus button-text mismatch — every "add" button app-wide renders `＋`,
  U+FF0B, not a plain `+`; and a raw `cy.request` missing its own auth header), and
  `pending-revalidation.cy.js` (a stale expected-keys assertion that never accounted for the
  already-shipped `commodityTypes` contract field).
- New `tests/document-templates.test.js` (16 assertions) and `tests/house-bl-lifecycle.test.js`
  (23 assertions), both green; full regression pass across `carrier-booking.test.js` (171),
  `invoice-reversal.test.js` (20), `document-signing.test.js` (16),
  `nvocc-carrier-identity.test.js` (21), `customs-filing.test.js` (39),
  `pagination-standardization.test.js` (24) — all clean, clean build. Both features verified live
  end-to-end via CDP; the `ShipmentFormPage.jsx` fix verified live by reproducing the exact
  failing scenario and confirming the PUT now succeeds with `pol`/`pod` preserved. Cypress itself
  couldn't be run locally to re-confirm the 3 spec fixes (the binary doesn't launch in this
  sandbox, a known pre-existing environment limitation) — each fix was instead verified through
  a direct equivalent (a live HTTP check for the key-shape fix, a live CDP reproduction of the
  exact failing scenario for the regression fix, and direct source confirmation of the button-text
  and missing-header fixes).
- README gains a fifth screenshot (Contracts & Schedules page).

## Recent changes (v0.89.0 "Arbiter")
- **Line Agent auto-resolve/ambiguity picker** — direct follow-up to this session's Carrier
  Agents restructure. `resolveCarrierAgent` already auto-assigns a single Line Agent silently,
  but couldn't distinguish "no match" from "silently picked one of several equally-valid
  candidates." A direct UN/LOCODE or country-level match is exclusivity-enforced at write time
  (only one `carrier_agents` header can claim a port/country per carrier), so real ambiguity can
  only arise from the **linked-ports fallback** — a port linked to 2+ others, each with its own
  independent agent for the same carrier.
- New `resolveCarrierAgentCandidates(carrierCode, portUnlocode)` (server.js) returns every tied
  candidate (tagged `matched_via`) instead of guessing; `resolveCarrierAgent` becomes a one-line
  `candidates[0] || null` wrapper, so its two existing callers need no change for the common
  unambiguous case. Both copies of `maybeAssignLineAgents` (`routes/shipments.js`,
  `routes/quotes.js`'s own duplicate) now only auto-assign on exactly 1 candidate; 2+ is left
  unassigned rather than guessed. MDM Service's `/internal/carrier-agents/resolve` gained a
  parallel `all=1` flag, kept in parity with the monolith.
- **UX mirrors Pending-Contract-Revalidation, not Contract-Mismatch** — an unresolved Line Agent
  already behaves like one with none registered, so nothing is forced. `ShipmentHeaderBar.jsx`
  shows a dismissible-elsewhere badge (new read-only `GET /api/shipments/:id/line-agent-candidates`)
  instead of a blocking modal; the actual picker (`LineAgentCandidatesModal`, new, in
  `AdditionalPartiesPanel.jsx`) lives on the Parties & Offices page with its own independent
  re-detection, and resolves a pick through the **already-existing**
  `POST /api/shipments/:id/parties` — no new write endpoint needed.
- 18 new assertions (`tests/line-agent-candidates.test.js`). `tests/carrier-agents.test.js` (41),
  `tests/quoting-rfq.test.js` (39), and the MDM service's own resolver/toggle suites all
  re-confirmed green. Verified live via CDP end-to-end. ARCHITECTURE.md §8.1 and the Carrier
  Agents User Manual subsection both updated. Clean build.

## Recent changes (v0.88.0 "Custody")
- **Shipment edit-locking** — direct request: two edit-capable users on the same shipment at the
  same time can produce conflicting writes, and this app has no field-level merge/conflict
  resolution anywhere. A coarser, first-come-first-served pessimistic lock scoped to the **whole**
  shipment: whoever opens it first for edit keeps every Save button and edit control on every one
  of its pages (including the full edit form) until they leave; everyone else sees the same
  read-only experience a Viewer role already gets, for as long as the lock holds.
- New `shipment_edit_locks` table (one row per currently-locked shipment). Two new routes,
  `POST`/`DELETE /api/shipments/:id/edit-lock` (`routes/shipments.js`), gated by the same role
  check every other shipment-write route already uses. POST is acquire-or-renew-or-report: the
  current holder calling again is a silent renewal (no broadcast, `lockedAt` unchanged); anyone
  else gets `{ownedByMe:false, lockedByName, ...}` back with **no error status** — a normal 200 the
  caller renders as read-only, not a rejection to handle. DELETE is a safe no-op for a non-holder.
  **No manual force-unlock** — a stale lock (crashed tab, lost connection) self-clears after 30
  minutes with no renewal, a deliberate, discussed decision (not tied to `idleTimeoutMinutes`,
  v0.85.0's unrelated idle-logout setting, even though they happen to share the same 30-minute
  figure today).
- **Reuses the existing per-shipment WebSocket subscription** (`shipmentSubs`) via a new
  `broadcastEditLockChange` helper, sibling to `broadcastMessage` — a locked-out viewer's badge
  clears live the instant the holder leaves, no reload needed, no new WS infrastructure.
- **Frontend wiring lives in `App.jsx`**, not any one page component — the lock is whole-shipment
  (every sub-page plus the full edit form, and `ShipmentHeaderBar` isn't mounted on the edit form)
  so it's keyed off `selectedId` directly. Acquires on open, renews every 5 minutes, releases on
  cleanup (navigating away, or losing edit-capability mid-session). **Downgrades
  `canEditShipments` itself** (the `AuthContext` value) rather than threading a second prop through
  the ~30 files that already check that one flag ad hoc — guarded on `shipmentLock.shipmentId ===
  selectedId` so it can never leak into an unrelated page. New `ShipmentHeaderBar` lock pill
  ("🔒 Locked by {name}"); the existing role-based View Only banner on Overview
  (`ShipmentDetailPage.jsx`) grew a second branch so a lock-caused read-only state gets accurate
  wording instead of the pre-existing "contact an admin for permissions" copy, which would have
  been actively wrong for an edit-capable user who's simply locked out.
- **A real bug found only through live two-browser CDP verification, not the standalone HTTP test
  suite**: the first pass, using two Puppeteer pages in the same browser context, appeared to show
  the release-on-navigate path silently failing — a lock stayed attributed to the original holder
  no matter what. Root cause was in the verification harness, not the app: two pages sharing one
  browser context share `localStorage` per-origin, so the second simulated user's page load
  silently overwrote the first user's auth token in the one shared store, making the first user's
  own release call authenticate as the second user instead. Fixed by using
  `browser.createBrowserContext()` for genuinely isolated storage per simulated user — the real
  two-context repro then passed cleanly end to end, including the live badge appearing/clearing
  with no page reload.
- New `tests/shipment-edit-lock.test.js` (20 assertions: acquire/renew/release, non-holder-release
  is a no-op, re-acquire after release, 404 on an unknown shipment). Full build clean. Verified
  live via CDP with two isolated browser sessions. The 30-minute real-clock expiry itself isn't
  exercised automatically — the same accepted gap this codebase already has for other short-of-
  an-hour time-based rules with no backdating endpoint.
- ARCHITECTURE.md §8.22 (new) and the User Manual's new "Concurrent Editing" reference topic both
  document the feature. In passing, corrected a stale User Manual claim (from the same session's
  earlier Carrier Agents work) that the Capabilities checklist already gates bookings against a
  mismatch — it doesn't yet; only the data exists today.

## Recent changes (v0.87.0 "Consortium")
- **Kanban board cleanup** — a fresh audit of what's still open, cross-checked against real code
  rather than trusted at face value. Found two tickets genuinely shipped long ago but left at "In
  Testing": Scheduled/emailed reports (TKT-IXAR9G — full route file, table, UI, 25/25 tests
  re-confirmed passing) and Document distribution channels (TKT-SLIRP9 — its own standalone
  microservice since v0.64.0). Also found the NVOCC epic's two remaining "logged backlog"
  children were themselves already resolved by earlier work, just never closed out: the
  structural dual-carrier/shipper split (TKT-9O2B3T, via the existing NVOCC party-role
  mechanism) and the two-stage destination release (TKT-IB5IEX, via the already-shipped
  independent `masterBlReleaseType` field). All four flipped to Done after verifying each claim
  against real code.
- **NVOCC co-loading / cross-tariff reference (TKT-UR1X17)** — the epic's one remaining
  genuinely-unbuilt item, closing Epic TKT-Q52B38 in full. Real-world gap: one NVOCC occasionally
  has no direct contract with the vessel operator for a given lane and instead tenders cargo
  through ANOTHER NVOCC's own tariff. New "Co-Loading NVOCC" party role (resolves via the
  existing extensible `shipment_parties` mechanism, zero new party infrastructure) plus a
  free-text `coloadTariffReference` column on shipments (mirrors `contractRef`'s own nature —
  there's no real registry of another NVOCC's tariff in this system).
- `buildMasterBillOfLadingHtml` now resolves the Co-Loading NVOCC, when assigned, as the real
  Shipper on the Master B/L instead of the primary NVOCC — it's the one that actually holds the
  direct Master B/L relationship with the vessel operator. Two additive detail rows ("Co-Loaded
  Via," naming the underlying NVOCC, and the tariff reference itself) appear only when a
  Co-Loading NVOCC party exists; byte-identical to today's direct case otherwise. New field
  editable on `ShipmentFormPage.jsx`, displayed on `ShipmentConditionsPage.jsx`, tracked in the
  existing field-diff audit log.
- 21 new assertions in `tests/nvocc-carrier-identity.test.js`. Since the Master B/L logic is
  client-side JS, verified live via a full CDP pass: assigned both an NVOCC and a Co-Loading
  NVOCC party on a real scratch shipment, drove the actual Generate Document UI end-to-end, and
  inspected the client-built HTML (intercepted before it reaches the server's signing step) to
  confirm the Shipper swap and both new detail rows render with the correct data. Clean build.

## Recent changes (v0.86.0 "Slate")
- **Admin "Reset Demo Data" panel** — direct ask: a way to wipe all demo/business data back to a
  clean slate while keeping MDM reference data intact, so the `.db` file could eventually be
  committed and a fresh clone (or a repeat demo run) starts from a known-good baseline instead of
  needing `npm run seed` or manual cleanup. The natural in-place sibling of Zero-Script Onboarding
  (`db/cargodesk.sample.db`, v0.79.0) — that one seeds a clean database only on first boot when
  none exists yet; this resets an already-running one on demand, no restart needed.
- **19 tables preserved, the rest wiped** — computed dynamically as `(live schema) −
  PRESERVE_TABLES` (`routes/admin-reset.js`), not a hand-maintained mirror of the reset list, so a
  future new table defaults to being wiped unless explicitly added to the preserve set. Preserved:
  MDM core (carriers/vessels/ports/linked-ports/regions/countries/country-trade-lanes/trade-lanes/
  commodities), admin-maintained registries (charge codes, pack/container type definitions, duty
  rate chapters, milestone templates, invoice status reason codes), compliance reference data
  (sanctions entries + sync history), and app-level config (`app_settings`, `system_email_settings`).
  Everything else — all 66 remaining tables, `users`/`org_signing_certs` included — is deleted.
- **`users` is wiped then immediately reseeded, not preserved as-is** — direct answer to "I do not
  want to expose my user account": keeping the acting admin's real account in a shareable baseline
  would defeat the point; leaving `users` empty would lock everyone out. `seedAdmin()`/
  `seedTestFixtureAdmin()`/`seedSigningCert()` (`server.js`) were refactored from three anonymous
  boot-time IIFEs into named, reusable functions — called once at boot exactly as before, and
  again by the new reset route right after the wipe, landing the database in exactly the state a
  fresh boot would produce.
- New `GET /api/admin/reset-demo-data/preview` (admin-only) returns the live preserve/reset table
  lists; `POST /api/admin/reset-demo-data` requires `{confirm: "RESET"}` (exact, case-sensitive)
  as a misclick guard, wraps the delete sweep in `PRAGMA foreign_keys=OFF`/`BEGIN...COMMIT`/
  `PRAGMA foreign_keys=ON` (same bracketing idiom this codebase's own table-rebuild migrations
  already use), then re-seeds and logs one `RESET_DEMO_DATA` row via the existing `logAdminEvent`.
- New admin-only **"Danger Zone"** tab (`AppSettingsPage.jsx`) — a red-tinted warning card naming
  exactly what's preserved vs. reset (including "your own account"), two live scrollable preview
  lists from the preview endpoint, a "type RESET to confirm" gate, and a success modal showing the
  fresh generic credentials before forcing a logout via the existing `cargodesk:logout` mechanism.
- **Deliberately not exercised end-to-end in the automated suite** — same class of decision this
  codebase already made for `POST /api/sanctions/sync*` (v0.72.2: "destructively replaces the live
  synced dataset other tests depend on"). `tests/admin-reset.test.js` (13 assertions) covers only
  the safe guardrails; the real wipe-and-reseed path was instead verified directly against the
  real dev database — backed up first (`cargodesk.db`/`-shm`/`-wal` copied aside), baselines
  recorded (71 carriers / 16 users / 160 shipments), a real reset triggered and confirmed correct
  (carriers still 71, users collapsed to the two generic seeded accounts, shipments at 0,
  `app_settings` intact), then the original database restored and every original count confirmed
  back exactly (71/16/160).
- Clean build, 13/13 guardrail assertions green from a fresh restart.

## Recent changes (v0.85.0 "Approach")
Four pieces of work, bundled into one unified release rather than four incremental version bumps
for what was really one continuous working session's output.
- **Idle-timeout auto-logout, multi-tab aware** — direct request: after 30 minutes of no activity
  anywhere, log the operator out, redirect to login with a clear reason, and return them to their
  own last screen on the next sign-in. Multi-tab awareness was explicit in the ask, since
  shipments already open in new tabs — activity in any tab keeps the whole session alive, and an
  idle timeout in one tab cleans up every other open tab too.
- **New `config/app-settings.yaml`** + **`lib/staticConfig.js`** — the 30-minute threshold is
  deliberately hardcoded, not exposed through the in-app Settings UI (unlike `app_settings`, the
  DB-backed runtime-editable table); read once at boot (new `js-yaml` dependency), falls back to
  the same default with a warning if the file is missing/malformed. Merged into the existing
  `GET /api/settings` response (`server.js`'s `getSettings()`) as `idleTimeoutMinutes` — the
  frontend already fetches that response after login, so no new endpoint was needed.
- **New `src/hooks/useIdleLogout.js`** — every tab writes one shared `localStorage` activity
  timestamp; when one tab's timer crosses the threshold it clears the shared auth token exactly
  like a 401 already does (`src/api.js`'s existing forced-logout precedent), which fires a native
  `storage` event in every *other* open tab automatically — the browser's own cross-tab signal,
  no polling or custom channel. A real gap caught before shipping: a plain manual "Log out" and a
  401 also clear that same token, which would otherwise mislabel other tabs' banners — fixed with
  a second shared key only the idle path sets, cleared on every login so a stale flag can never
  survive to mislabel a later, unrelated logout.
- Each tab remembers its own last screen via `sessionStorage` (per-tab, unlike `localStorage`),
  captured the instant it logs itself out and restored after that same tab's next login —
  deliberately scoped to the idle path only, so a deliberate manual logout still lands on the
  default home screen. New amber/info banner on `LoginPage.jsx`, distinct from its existing red
  wrong-password banner.
- No backend route changes beyond the one-line settings merge. Full frontend Vitest suite
  re-run green, clean build. Verified live via CDP with two real tabs on the same session against
  a temporarily-lowered threshold: both logged out together with the correct banner, and logging
  back in on one tab returned only that tab to its own last screen.

- **Consumption Dashboard follow-up** — direct audit request after the Space Consumption Split
  (below): `DashboardPage.jsx` (the page literally titled "Consumption Dashboard") never read an
  allocation's `confirmedTEU`/`pendingTEU`/`rejectedTEU` at all — it re-derives its own TEU totals
  entirely client-side from shipments+containers, matched to allocations by its own carrier/route
  heuristic, with zero regard for `carrier_bookings.status`. Six surfaces (Overview's KPI tiles,
  "TEU by Carrier" chart, and 6-week trend; Contract Consumption's bars, per-contract header, and
  its own 6-week trend) still lumped every booking status into one green "Consumed" number; the
  Carrier Volumes tab was confirmed **not** a gap — it's explicitly an all-status raw-volume
  metric, untouched. Gap analysis published as an artifact before planning:
  https://claude.ai/code/artifact/338f5c10-2464-430a-bdfd-87703ea414e6
- **"Consumption" on this dashboard now means Confirmed**, matching `remainingTEU = allocated −
  confirmed` shipped everywhere else — Pending/Rejected surface as inline "+N pending · +N
  rejected" captions under every headline figure, never folded back in. Zero new fetches, zero
  schema changes — `shipment.bookingStatus` and the allocation's own bucket fields were already on
  props this page receives.
- Contract Consumption's hand-rolled single-fill bar was replaced with the shared
  `ConsumptionBar` component (new below) — the two pages now render pixel-identical bar semantics
  instead of two implementations quietly disagreeing on what red/amber/green mean. Both
  shipment-row tables gained a small Booking Status badge next to the existing shipment-status
  badge.
- No backend changes. Clean build. Verified live via CDP with a 3-shipment mixed-status fixture
  (Confirmed/Pending/Rejected under one allocation): both tabs showed the correct 2/1/1/8 TEU
  split, matching the Space Configurations page's own visual language exactly.

- **Space Consumption Split** — direct report of a real calculation gap: an allocation's
  `consumedTEU` lumped every linked shipment together regardless of `carrier_bookings.status`, so
  a `Created`-but-unsent booking, one still awaiting a carrier reply, and a genuinely `Confirmed`
  one all counted identically. `routes/allocations.js`'s `loadConsumedTeuMap()` became
  `loadTeuBuckets()` — one `LEFT JOIN carrier_bookings`, grouped by allocation + status, reduced
  into `confirmedTEU`/`pendingTEU`/`rejectedTEU` per this rule: `Confirmed` (the **operator's own
  Confirm click**, not the carrier's raw `last_response_status`) is the only bucket that deducts
  from `remainingTEU`; `Created`/`Pending`/no-booking-row-yet fold into Pending; `Rejected` is its
  own visible segment; `Cancelled` is excluded entirely. All four response sites
  (`GET`/`POST`/`PUT /api/allocations`, `GET /api/allocations/match`) updated. **Zero schema
  migrations** — every field involved was already a plain TEXT column with no CHECK constraint.
- New shared `ConsumptionBar.jsx` (3-segment stacked bar, proportionally compresses + shows a
  "+N over" caption when demand exceeds capacity) replaces the old single-fill bar at all four
  places it appears (see `src/components/` table above). Dashboard's Contract Consumption tab
  computes its own independent, date-ranged figure and never touched these fields — confirmed via
  its own pre-existing code comment — left untouched, a candidate follow-up if ever reconciled.
- **New third EDI outcome: "Confirmed with Changes"** — a real carrier routinely confirms with a
  different vessel/voyage/ETD than requested; this didn't exist as a concept before. The three
  simulated-response builders (`routes/edi.js`) now all start from the last outbound
  booking-request payload (new `getLastOutboundPayload()`) instead of each synthesizing their own
  thin ~6-field subset, so the inbound message's `raw_payload` always carries the full field set
  — the new outcome overrides only what the carrier actually changed. Confirming afterward still
  only flips `carrier_bookings.status` — it does **not** auto-rewrite the shipment's schedule with
  the carrier's proposed vessel/voyage, preserving the deliberate `carrier_bookings`/
  `shipment_schedules` decoupling from v0.35.0. New Sent-vs-Received comparison table on the
  Carrier Booking Review tab (`ShipmentCarrierBookingReviewPage.jsx`), one row per payload field
  with column headers, styled on the existing Equipment-table grid pattern — built entirely
  client-side from data the page already fetches, no new endpoint. Test Tools' EDI Message
  Simulator gained a third "Simulate Confirmed (Changes)" button with Proposed Vessel/Voyage/ETD
  override fields.
- 48 new assertions (`tests/carrier-booking.test.js`, `tests/allocations-crud.test.js`, a two-line
  rename in `tests/contract-improvements.test.js`). Full backend chain re-verified standalone per
  file, zero regressions, clean build. Verified live via CDP end-to-end: a Confirmed-with-Changes
  simulation with a real vessel/voyage/ETD override rendered the comparison table's diff
  correctly; a 3-shipment mixed-status allocation rendered the exact green/amber/red split with
  correct percentages on the real Space Configurations page.

- **CRM / pre-sales pipeline** (`TKT-WW8THL`, Epic `TKT-GTGM6R` Competitive Gap Analysis) — every
  named competitor (CargoWise Opportunity Manager, Magaya CRM, Descartes' forwarder-CRM) bundles
  a lead/opportunity-tracking layer ahead of the shipment lifecycle; CargoDesk's `customers` table
  was a trading-partner record, not a pipeline. New `opportunities` entity precedes and converts
  into a Quote, the same way a Quote already precedes and converts into a Shipment — closes a
  dependency the ticket itself named back when Quoting/RFQ (v0.70.0) hadn't shipped yet.
- **Lifecycle**: New (editable) → Qualified (editable) → Converted (to Quote, Qualified only) |
  Lost (from New or Qualified). No separate "Won" status — Converted **is** the win condition;
  whether the resulting quote then actually closes is that quote's own already-shipped lifecycle
  to own from there, not re-derived on the opportunity. Deliberately no line-item child table —
  an opportunity is pre-pricing, real line-item detail belongs on the Quote it converts into.
  Only `title` is required; customer is captured via the existing `CustomerCombobox` in its
  already-supported unresolved (name-only, no real `customers` row) state, exactly as Quotes
  already does — no new "prospect" customer concept anywhere in the schema.
- **Built entirely from the Quoting/RFQ feature as a structural template** — new
  `routes/opportunities.js` mirrors `routes/quotes.js`'s route-factory shape and lifecycle-
  transition pattern; `POST /api/opportunities/:id/convert` mirrors quote→shipment conversion
  (creates a real Draft quote copying only the fields the opportunity actually has —
  `contractId`/`contractRef`/`incoterm`/`serviceType`/`cargoReadyDate` have no opportunity
  equivalent and are left at the quote's own defaults). One deliberate guard worth naming:
  `estimatedCloseDate` is never written into the new quote's `cargoReadyDate` — "when we expect
  to close this deal" and "when cargo is ready to ship" are unrelated concepts that happen to
  both be dates near a quote's creation, and conflating them would silently corrupt the new quote.
- New `OpportunitiesPage.jsx` mirrors `QuotesPage.jsx` — sidebar places Opportunities directly
  above Quotes, matching the real funnel order. **Flat table + modal, not a kanban-style pipeline
  board** — explicitly chosen after confirming no reusable stage/column component exists anywhere
  in the codebase (`KanbanPage.jsx`'s own board is a single 4358-line file, zero reusable pieces,
  hardcoded ticket-workflow columns, native HTML5 drag-and-drop) — a genuine drag-and-drop board
  remains real, valuable, explicitly-scoped future work, not silently deferred.
- 36 new assertions (`tests/opportunities.test.js`, mirrors `tests/quoting-rfq.test.js`'s shape),
  covering the full lifecycle including both delete guards (blocked only once Converted, same as
  Quotes), both Lost-from-New and Lost-from-Qualified paths, and — the most important case — the
  full opportunity→quote→shipment chain proving the two features compose cleanly rather than just
  asserting the conversion response shape. `tests/quoting-rfq.test.js` re-confirmed unaffected.
  Clean build. Verified live end-to-end via CDP in a real browser: created an opportunity with
  just a title and an unresolved customer name, qualified it, converted it, confirmed the
  resulting quote opened correctly on the Quotes page.

## Recent changes (v0.84.0 "Capstone")
- **Customer/Organization Service extraction (Epic 5)** — the fifth and final planned
  database-per-domain cut (Contract Management v0.68.0, MDM v0.80.0, Screening v0.81.0, Kanban
  v0.82.0), completing the 5-epic Organization Model roadmap begun at v0.56.0. New
  `services/customers/` (port 3008) owns `customers`/`customer_identifiers`/`customer_contacts`/
  `customer_screenings`; new `app_settings.customer_source` toggle (`'local'` default |
  `'remote'`), same one-way-cutover shape as the four toggles before it. `customer_documents`
  (local-only, no cross-service blob storage exists in this codebase) and `customer_roles`
  (confirmed dead — derived live from `shipments`/`shipment_parties` elsewhere) are deliberately
  excluded from the toggle.
- **The screening write/match split** — the hardest technical problem in this cut. The sanctions
  MATCH decision (`screenCustomer()`) can never leave the monolith (depends on the in-memory
  `sanctionsMap`, itself sourced from the Screening Service); only the already-decided result's
  WRITE branches on `customer_source` (new `PUT /internal/customers/:id/screening`). New
  `getCustomerScreeningResult(id)` backs `screenShipmentById`'s own customer-level cross-reference
  read. `screenShipmentById` becoming `async` rippled through every call site across `server.js`,
  `routes/customers.js`, `routes/shipments.js`, `routes/quotes.js`, `routes/shipment-ops.js`, and
  `routes/sanctions.js` — each converted and directly verified.
- **A real gap found and fixed while implementing it**: `screenCustomer()` read the customer row
  directly from the LOCAL table even in remote mode — a customer created after cutover would
  silently never get screened at all. Fixed by routing through `getCustomerRow` (the same shared
  helper backing every credit-hold/over-limit site), which also closed two gaps Stage 2 had left
  explicitly open: `POST`/`PUT /api/customers`'s remote branches now actually call
  `screenCustomer` instead of skipping it.
- **One shared `getCustomerRow(id)` helper** (`server.js`) backs every credit-hold/over-limit read
  site. `resolveCustomerGroup` became `async` with a remote branch calling the service's own
  `GET /internal/customers/:id/group`; `routes/finance.js`'s `rootOf()` (called synchronously
  inside a `.map()`) pre-warms a cache via one `Promise.all` up front rather than going async in
  place. `routes/mdm.js`'s `attachAgentNames()` now batches customer names through
  `callCustomerService`'s own `ids=` filter — a new combined `mdm_source=remote` AND
  `customer_source=remote` test covers the one place two extracted services actually interact.
  `routes/reports.js`'s billing-performance/invoice-collections reports batch every referenced
  customer's credit-terms/deadline fields into one call instead of N-per-row.
- **A second, unrelated real bug found and fixed**: `routes/customers.js` used `getCustomerRow`
  throughout the file but never actually destructured it from `ctx` — crashed the entire monolith
  process the moment the credit-hold-release remote-mode test exercised that path.
- **Also surfaced, not by this cut's own code**: `npm test`'s 53-file chain is `&&`-chained, so
  the first non-zero-exit file (`carrier-booking.test.js`, 5 known PDF-Render-service-dependent
  failures, present long before this session) silently stops everything after it — every "full
  suite green" claim in this project's history was, in practice, only ever confirming that first
  handful of files. Starting the three services that happened to be unavailable this session (PDF
  Render, Document Distribution, Contract Management — all work fine here) let the chain run to
  completion for the first time; logged as a real gap in the test-runner script itself, not fixed
  as a side effect of this cut.
- New `scripts/migrate-customers-to-service.js` (one combined-payload POST to
  `/internal/customers/bulk-import`, INSERT OR IGNORE, idempotent, doesn't flip the toggle).
- 230+ new assertions across `services/customers/tests/`, `tests/customer-service-toggle.test.js`.
  Every directly relevant existing suite re-run green in local mode.
- Full architecture writeup: `ARCHITECTURE.md` §8.1 (extended a fifth and final time).

## Recent changes (v0.83.0 "Berth")
- **eAdapter is now scoped per office, not just per carrier** — direct follow-up: a real carrier
  EDI relationship is negotiated per country/branch, not once globally, and a low-volume office
  is exactly the one a carrier is least inclined to bother giving EDI access to.
  `carrier_eadapter_configs` moves from a bare `carrier_code UNIQUE` key to
  `UNIQUE(carrier_code, office_id)` — a carrier can now hold several configs, one per office it's
  actually set up for. `country_iso2` is always derived server-side from whichever office is
  picked (never trusted from the request body), so the two can never drift apart.
- **`isEdiBookable(carrierCode, officeId)`** (`server.js`) now requires both — a shipment with no
  Export Managing Office assigned can never match a scoped config. `GET /api/eadapter/bookable-
  carriers` gained an `officeId` query param (no param = built-in 3 only); both Carrier Booking
  pages pass the shipment's own `emoOfficeId`. `offices.js`'s delete-guard gained a matching
  check for a referencing eAdapter config. A guarded, one-time table rebuild (same create-copy-
  swap shape as the `shipment_schedules.shipment_id` nullable migration) re-scopes the table;
  any pre-existing carrier-only row is deactivated with an explanatory note rather than guessing
  an office.
- **`EadapterConfigModal`** gained Country/Office selects (Country narrows Office, both required,
  both immutable once saved). Found along the way: the shared `Sel` primitive
  (`components/primitives/Form.jsx`) never supported a `disabled` prop at all — fixed there (same
  class of gap as the pre-existing `hint`-forwarding bug from v0.39.1) so every `Sel` consumer
  benefits.
- **Two real, unrelated test-hygiene bugs found and fixed** while regression-testing this:
  `tests/invoice-collections.test.js` and `tests/billing-performance.test.js` had both been
  silently leaking their own scratch customers/shipments/offices/users on every run — 198 rows
  had quietly accumulated in the dev DB and started polluting other reports' count-sensitive
  assertions. Both fixed; the existing backlog was removed as a one-time correction.
- 47 new/updated assertions (`tests/eadapter.test.js`, fully rewritten around the office-scoped
  shape). Full backend chain green from a fresh restart (same 5 unrelated pre-existing PDF-
  Render-service-dependent failures as the last several releases), clean build. Verified live via
  CDP: opened the real Settings modal, added a draft config, picked a real country, confirmed the
  Office select populated with exactly that country's real active offices.
- Full architecture writeup: `ARCHITECTURE.md` §8.12 (extended).

## Recent changes (v0.82.0 "Gantry")
- **Kanban/Testing Service extraction** — the third and final planned database-per-domain cut
  (MDM v0.80.0, Screening v0.81.0), same local/remote toggle pattern. New `services/kanban/`
  (port 3007) owns `tickets`/`ticket_links`/`test_items`/`test_case_links`/`kb_projects`/
  `kb_versions`/`kb_columns` — every route from `routes/kanban.js`/`routes/testcases.js` ported
  to `/internal/*` verbatim, minus `TICKET_JOIN`'s `LEFT JOIN users` (the service owns no `users`
  table). New `app_settings.kanban_source` toggle (`'local'` default | `'remote'`), same
  one-way-cutover-lever shape as the three sources before it.
- **New shared `resolveAssigneeNames(rows)`** (`server.js`, exported via ctx) batch-resolves
  `assignee_id` → `assigneeName`/`assigneeInitial` after the remote service returns raw ids —
  same batch-`IN` pattern `routes/shipments.js`'s own `resolveSeaPorts()` already established for
  sea-port names. Applied on `GET /api/tickets`/`GET /api/test-items`'s remote branches; the
  frontend's existing assignee-avatar rendering needed zero changes either way.
- **`ensureOpsTicket()` got a real atomicity fix, remote-mode only.** The ops-automation sweep's
  dedupe-on-`(sourceType, sourceId)` check was a plain check-then-insert — a narrow race under
  concurrent sweeps. The Kanban Service's own schema adds a real `UNIQUE(source_type, source_id)`
  constraint `tickets` never had in the monolith, backing a new atomic
  `POST /internal/tickets/ensure` (`INSERT OR IGNORE`) that closes the race outright in remote
  mode; the local path keeps its original behavior, unchanged. `ensureOpsTicket()` and
  `runOpsAutomationSweep()` both became `async` to support this — rippled into the startup call,
  the hourly `setInterval`, and the dev-only `/api/test/run-ops-automation-sweep` trigger route.
- **Two things needed zero special-casing**: Story↔TestCase links (`tickets` and `test_items`
  move to the same service, so the live cross-table JOIN stays entirely server-side there exactly
  like it does locally) and the Command Center's `TicketAlertCard` (already calls
  `api.tickets.list()` over HTTP through the monolith's own `/api/tickets` proxy).
- **New `scripts/migrate-kanban-to-service.js`** migrates all 7 tables in one POST to a new
  `/internal/kanban/bulk-import` route (mirrors MDM's own per-table-array bulk-import shape),
  each table keeping its own original id as an `INSERT OR IGNORE` natural key.
- 60 new assertions (`services/kanban/tests/{kanban-crud,testcases-crud}.test.js`,
  `tests/kanban-service-toggle.test.js` — the last covering toggle admin-gating, full
  local/remote CRUD, assignee-name resolution in remote mode, the story-link JOIN surviving
  remotely, ops-sweep atomicity across two consecutive runs, and the independent-datastore
  proof). Full backend chain green in local mode from a fresh restart (same 5 unrelated
  pre-existing PDF-Render-service-dependent failures as v0.80.0/v0.81.0), clean build. Verified
  live with all four extracted services plus the monolith running together, and via CDP against
  the real Settings UI toggle control.
- **This completes the three-cut database-per-domain extraction plan** (MDM → Screening →
  Kanban/Testing) proposed this session as three published design docs
  (`documentation/splitting-mdm-first.html`, `splitting-sanctions-next.html`,
  `splitting-kanban-out.html`).
- Full architecture writeup: `ARCHITECTURE.md` §8.1 (extended again, third and final time).

## Recent changes (v0.81.0 "Warden")
- **Screening Service extraction** — second of three planned database-per-domain cuts, following
  MDM (v0.80.0) with the same local/remote toggle pattern. New `services/screening/` (port 3006)
  owns `sanctions_entries`/`sanctions_syncs` plus both sync jobs (OFAC SDN, the US Consolidated
  Screening List) and their self-scheduling auto-sync timers, ported wholesale into its own tiny
  settings table — no admin UI for its schedule knobs yet, config + CRUD only this pass, same
  scoping precedent every other extraction has used. A new `app_settings.screening_source`
  toggle (`'local'` default | `'remote'`) selects per-request, same one-way-cutover-lever shape
  as `contract_source`/`mdm_source`.
- **New `routes/sanctions.js`** — the 5 `/api/sanctions/*` routes, which unlike MDM had never had
  a dedicated route file of their own (they'd lived inside `routes/customers.js` since day one),
  were extracted out as the first step, gaining an `isRemote()` branch. `screenCustomer()`/
  `rescreenShipmentsForCustomer()` stayed in `customers.js`, unchanged — they only ever read the
  shared `sanctionsMap` cache, never `sanctions_entries` directly.
- **Real pre-existing bug found and fixed**: `loadSanctionsIndex()` used to do
  `sanctionsMap = new Map()` — a *reassignment* of the module `let`, not an in-place mutation.
  `routes/customers.js` destructures `sanctionsMap` from `ctx` once at module-load time, so its
  captured reference silently never saw a reload after boot (a manual sync, a CSL sync, a CSV
  import, either scheduled timer) — `screenShipmentById` (closes over the variable directly)
  always saw the fresh map; `screenCustomer()`/`GET /api/customers/:id`'s `screeningResult` did
  not. Fixed to `sanctionsMap.clear()` + refill in place, verified with a dedicated regression
  test (sync twice, confirm both paths see the second sync).
- **`syncOfacSdn()`/`syncConsolidatedScreeningList()`** gained a remote-mode branch (POST to the
  service, then locally reload the cache + re-screen active shipments) — the manual "Sync Now"
  button gives the same immediate feedback either way. The two auto-sync schedulers retask
  themselves in remote mode: instead of the elaborate "is a sync due" math (irrelevant once the
  service owns that decision), they become a plain 15-minute cache-refresh poll.
- **New `scripts/migrate-sanctions-to-service.js`** (chunked at 2,000 rows — 25,865 real entries
  migrated in 13 batches in this dev environment) deliberately does **not** carry over
  `sanctions_syncs` — a service that's never independently verified a sync shouldn't claim a
  copied timestamp saying otherwise.
- 25 new assertions (`services/screening/tests/sanctions-sync.test.js`,
  `tests/screening-service-toggle.test.js` — the latter proving local/remote are genuinely
  independent datastores, same as MDM's own toggle test, plus the reassignment-bug regression).
  Full 53-file backend chain green in local mode from a fresh restart (same 5 unrelated
  pre-existing PDF-Render-service-dependent failures as v0.80.0), clean build. Verified live with
  all three extracted services plus the monolith running together: 73 assertions across every
  new toggle/service-scoped test file, all green.
- Full architecture writeup: `ARCHITECTURE.md` §8.1 (extended again).

## Recent changes (v0.80.0 "Atlas")
- **MDM Service extraction** — the first of three planned database-per-domain cuts (proposed as
  design docs this same session: `documentation/splitting-mdm-first.html`,
  `splitting-sanctions-next.html`, `splitting-kanban-out.html`) to actually get built, following
  the exact pattern `services/contract-management/` proved at v0.68.0: a new standalone process
  (`services/mdm/`, port 3005) owns its own SQLite file and a straight port of
  `carriers`/`vessels`/`port_locations`/`linked_ports`/`trade_lanes`/`country_trade_lanes`/
  `regions`/`countries`/`commodities`/`carrier_agents`, reached via a new `callMdmService()`
  helper and a new `app_settings.mdm_source` toggle (`'local'` default | `'remote'`) — same
  one-way-cutover-lever shape as `contract_source`. Every one of `routes/mdm.js`'s ~48 routes
  gained an `isRemote()` branch; the local path is untouched.
- **Two real cross-cutting risks, both resolved rather than glossed over.** `portLanesMap`/
  `portCountryMap` (`server.js`) are read synchronously on every shipment mapped — these stay
  in-memory caches in either mode, rebuilt from one bulk `GET /internal/port-lanes-index`/
  `-country-map` call in remote mode, never a live per-request fetch. `lib/ais-listener.js`'s
  persistent AIS connection writes `vessels` and reads `port_locations` inside its hot per-frame
  `PositionReport` loop — in remote mode, vessel writes fire-and-forget a
  `POST /internal/vessels/upsert` (never awaited, matching this module's own "never block on
  network I/O" rule), and a port-coords cache miss returns `null` for just that one frame while a
  background bulk fetch repopulates the cache.
- **`resolveCarrierAgent` became async** — its remote branch calls the MDM Service's own new
  `GET /internal/carrier-agents/resolve` (does its own linked-port fallback server-side, since it
  owns both `carrier_agents` and `linked_ports`), then the monolith attaches the agent's name via
  one local `customers` lookup (the service owns no `customers` table). Rippled into
  `maybeAssignLineAgents` (`routes/shipments.js`, `routes/quotes.js`) and one previously
  non-async `PUT /api/shipments/:id` handler, all now properly `await`ed.
- **New `services/mdm/mdm.sample.db`** (committed, additive — `db/cargodesk.sample.db` is
  untouched), seeded via `scripts/import-mdm-data.js`'s new `--db=<path>` flag plus the
  monolith's own full 208-country/182-country-trade-lane lists, deliberately excluding
  `carrier_agents` (every row points at a `customers` record a fresh install doesn't have yet).
  Auto-copied to `mdm.db` on first boot with no database yet, same zero-script pattern as the
  monolith's own onboarding.
- **Named, accepted gap**: 11 secondary read sites (`routes/reports.js`, `allocations.js`'s own
  linked-port matching, `shipment-ops.js`, `command-center.js`, `customers.js`, `export.js`,
  `organization.js`, `system.js`, `ais.js`'s Simulator, `scripts/checkdb.js`) still read MDM
  tables directly from the monolith's local schema regardless of `mdm_source` — mostly read-only
  display JOINs, staleness post-cutover is cosmetic not data-loss, flagged in `ARCHITECTURE.md`
  §8.1 rather than chased in this pass. Don't flip `mdm_source=remote` in an environment
  exercising those surfaces until it's closed.
- 44 new assertions (`services/mdm/tests/mdm-crud.test.js`, `mdm-resolvers.test.js`,
  `tests/mdm-service-toggle.test.js` — the last proving local/remote are genuinely independent
  datastores, not a live sync). Full 53-file backend chain green in local mode from a fresh
  restart (5 unrelated pre-existing failures in `carrier-booking.test.js`, fully explained by the
  PDF Render service not running in this pass), clean build. Verified live end-to-end via direct
  HTTP: toggle admin-gating/validation, full CRUD in both modes, the `portLanesMap` cache
  resolving correctly through remote-backed data, and the independent-datastore proof.
- Full architecture writeup: `ARCHITECTURE.md` §8.1 (extended).

## Recent changes (v0.79.0 "Keel")
- **eAdapter** — first story of the carrier-communication-via-EDI epic, direct request: "a
  feature toggle that has a configuration icon, and when clicking on the configuration icon,
  open a pop-up window that supports tabbing... 'Add carrier config' button in the top right."
  Generalizes the hardcoded `BOOKABLE_CARRIERS` Set (`MAEU`/`SAFM`/`MCPU`) into
  `isEdiBookable(carrierCode)` (server.js), unioning the built-in three with any carrier holding
  an *active* row in a new `carrier_eadapter_configs` table (`transport_type` REST API/AS2/SFTP,
  `endpoint_url`, `auth_header_name`, `credential`) — modeled directly on `office_mail_settings`'
  own shape and secret-hygiene convention: `mapEadapterConfig` (`lib/mappers.js`) never returns
  the raw credential, only a `hasCredential` boolean.
- **One master toggle governs the whole surface** (`app_settings.api_eadapter_enabled`, default
  on) — per direct clarification, turning it off must collapse *every* carrier, built-in three
  included, to **manual mode** uniformly, not just gate new carriers on top of an always-on
  legacy three. Manual mode reuses the existing non-EDI-carrier lifecycle as-is (Send/EDI UI
  hidden, operator confirms via a typed `bookingRef`) rather than building a second flow, since
  document generation + email already exist as a separate, always-available tool independent of
  the booking flow. New `routes/eadapter.js`: CRUD on `/api/eadapter/configs`
  (admin/operator-gated) plus a public `GET /api/eadapter/bookable-carriers` — both Carrier
  Booking pages now poll this live effective set instead of importing the static
  `BOOKABLE_CARRIERS` Set directly. **Config + CRUD only this pass** — no live outbound HTTP
  call is attempted yet; a real per-carrier send (mirroring the deleted Maersk `fetch()` pattern
  from v0.72.1) is a clean, separately-scoped follow-up.
- **New `EadapterConfigModal`** (`src/components/shared/`) — a hand-rolled tab bar inside
  `Modal.jsx` (which has no built-in tab support), one tab per configured carrier, "+ Add
  Carrier Config" in the header — same pattern `MdmCustomersPage.jsx`'s `CustomerDetailModal`
  already established. Reached via a new `EadapterCard` (Settings → API Controls → External
  APIs, ahead of the generic `EXTERNAL_APIS` list, since this needs N per-carrier sub-configs
  rather than one scalar key).
- **Billing Performance bar charts fixed**, direct report: a hardcoded `maxBarSize={64}` left
  large empty gaps whenever a chart had few categories in a wide container — worst on the By
  Month view, where two months left the chart mostly blank on both sides. Removed the cap
  entirely so bars size off the available band width instead (Recharts' own `barCategoryGap`).
- **A full Cypress run surfaced three unrelated issues, none of them app bugs** — all found and
  fixed live rather than guessed at: the login rate limiter (20/15min/IP) exhausting partway
  through ~30 spec files that each log in fresh (known issue, CI already sets `LOGIN_RATE_MAX`
  for exactly this — the plain `npm run cy:run` script doesn't); two Carrier Booking specs
  failing because the eAdapter master toggle had been left off in the live dev DB from an
  earlier verification pass, not a code defect; and one genuinely flaky
  `schedule-generator.cy.js` test whose own cleanup only captured a schedule's id for deletion
  *after* its success-toast assertion passed — every past flake permanently orphaned one more
  blank schedule in the catalog, and 167 had silently accumulated. Fixed by capturing the id
  straight off the real `POST /api/schedules` network response (`cy.intercept`/`cy.wait`)
  instead of parsing it out of toast text, decoupling cleanup from an unrelated UI assertion's
  success. All 167 orphaned rows (plus their now-unreferenced `sailing_legs`/
  `schedule_leg_refs`) deleted.
- **Zero-script onboarding** — following a DB-architecture discussion (a senior architect's own
  DSV/Kuehne+Nagel/CEVA-style push for clear DB-per-domain splits ahead of an eventual AWS
  migration; see the published proposal, `documentation/splitting-mdm-first.html`, recommending
  MDM as the lowest-risk first cut and Users/Auth as deliberately *not* first, since it sits
  behind literally every request). Direct audit found the project's own previously-documented
  "copy `sampleDB/cargodesk.db` to get started" path was aspirational, not real — that file was
  referenced in README.md/CLAUDE.md and even had its own changelog entry (v0.18.1) but was never
  actually committed; `git ls-files` showed zero tracked `.db` files in this repo's history.
- **New `db/cargodesk.sample.db`** (committed, ~2.5MB) replaces it: real ports/carriers/vessels/
  commodities/regions/trade lanes plus the full 208-country list and 182-row country↔trade-lane
  mapping (both had accumulated through the admin UI over time with zero backing script, unlike
  the seed script's own 4-of-each minimum) — deliberately zero shipments/contracts/customers/
  users, matching direct instruction that those are for a real install to create itself.
  `server.js` copies this file to `cargodesk.db` automatically on first boot if none exists yet
  — verified end-to-end (fresh boot, watched it copy, seed its own admin + test-fixture accounts
  and a unique signing cert, come up clean). `users` and `org_signing_certs` are deliberately
  left OUT of the committed file despite being non-empty on a running instance — both already
  have their own idempotent startup bootstrap, and baking a shared private signing key into a
  file every clone gets identically would be actively worse than redundant.
- **`seedAdmin()` genericized**, caught in the same pass — it had hardcoded the maintainer's own
  personal email/name as the seeded admin account, both leaking personal identity into this
  public repo's source and already stale against what README.md documented as the default. Now
  reads `ADMIN_EMAIL`/`ADMIN_PASSWORD` (optional, e.g. via `.env`), falling back to that
  documented generic default (`admin@cargodesk.com`/`admin123`) — same disclosed-insecure-default
  idiom as `JWT_SECRET`.
- 29 new assertions (`tests/eadapter.test.js`). Full 53-file backend chain, both service-scoped
  chains, frontend Vitest, and a clean build all verified green from a fresh restart. Verified
  live via CDP end-to-end for eAdapter (toggle, modal, credential masking, master-off blocking)
  and directly reproduced/confirmed for the DB auto-copy mechanism.
- Full architecture writeup: `ARCHITECTURE.md` §8.12 (deepened) and §8.19 (new).

## Recent changes (v0.78.0 "Tonnage")
- **Table pagination standardized app-wide** — direct request prompted by a real scaling
  concern: "if we have 1000 shipments a week, the list is going to be absolutely insane to
  scroll, and it will overload in the RAM for the browser." Confirmed true: `ShipmentsPage.jsx`
  received the full shipment list as one fully-loaded prop and did all filtering/sorting/
  pagination client-side over the complete in-memory array. New shared
  `PageSizeSelect.jsx` (50/75/100, one global `cargodesk_page_size` localStorage preference)
  pairs with the existing `Pagination.jsx` everywhere it now matters — see "Key patterns" above.
- **`GET /api/shipments` real server-side filter/sort/pagination** — the one change that
  actually fixes the RAM concern. New opt-in `status`/`carrier`/`search`/`sort` params (a
  verbatim port of what was `ShipmentsPage.jsx`'s own client logic) plus a real `teu` column
  (fourth `LEFT JOIN SUM` subquery, mirrors the existing margin buy/sell subqueries).
  `ShipmentsPage.jsx` now self-fetches its own page instead of slicing the shared array, while
  still reading that shared array for account-wide totals (header subtitle, status-chip counts,
  CSV-export-disabled check). A genuine out-of-order-response race (two requests in flight
  resolving in the wrong order, overwriting a newer filter's result with a stale one) was caught
  live and fixed with a request-generation counter (`loadSeqRef`).
- **Linked Ports and Carrier Agents were mislabeled as paginated** — both pages already imported
  `Pagination` and looked converted, but both backend routes (`routes/mdm.js`) had zero
  `WHERE`/`LIMIT` support and were silently client-slicing an entirely unbounded fetch. Both
  routes now support the same opt-in `limit`/`offset`/`search` shape `GET /api/shipments` does.
- **Quotes and Freight Audit's invoice list had working backend pagination the frontend never
  called** — a real bug, not a style gap: anything past the backend's own default 50-row page
  was silently invisible. Wired up.
- **Billing Performance and Invoice Collections** replace a hard `.slice(0, 200)` client cutoff
  (real data loss past row 200) with actual pagination over the same already-filtered array.
- **User Management, Dashboard's "Shipments in Period," Space Configurations, and the Archive
  page** get client-side pagination — deliberately lighter than the Shipments-list conversion,
  since none of these datasets scale with shipment volume.
- **Notification bell dropdown had no max-height** — an account with several active alert
  sections grew the panel as tall as its content instead of scrolling ("ended up in an infinite
  type of scroll situation"). Now bounded with an internal scroll wrapper; two sections that
  rendered fully unbounded lists (Contract Expiry, Invoicing Overdue) are capped to 5 rows like
  every other bell section already was.
- **`api.js`'s `req()` now distinguishes a network failure from a server error** — `fetch()`
  itself rejecting (offline, DNS failure, server down) now rethrows a clear "Network error —
  check your connection and try again" instead of a cryptic raw browser string, fixing
  `ForgotPasswordPage.jsx`/`ResetPasswordPage.jsx`'s vague "Something went wrong" fallback for
  every page using `req()`, not just those two.
- 24 new assertions (`tests/pagination-standardization.test.js`). Full 43-file backend chain,
  both service-scoped chains, frontend Vitest, and a clean build all verified green from a fresh
  restart. Verified live via CDP: Shipments-list filter/sort/page-size round-trip through the
  server (including the race-condition fix), an MDM page's dropdown, Billing Performance's real
  pagination, and the bell's bounded scroll.
- Full architecture writeup: `ARCHITECTURE.md` §8.18. The `routes/*.js` table in that doc's §5
  was also fully remeasured this pass (25→31 files, several genuinely missing) while in there.

## Recent changes (v0.77.0 "Overwatch")
- **Command Center — Quality & Exception Management** (Epic `TKT-IBHB0K`) — a sourced gap
  analysis of Cargo iQ (IATA's air-cargo quality-management interest group)'s Master Operating
  Plan / Freight Status Update model against the Command Center's existing volume-only
  analytics. Every planned-vs-actual signal Cargo iQ's model runs on already existed
  per-shipment (`shipment_milestones`, `shipment_legs`' AIS-confirmation provenance) but nothing
  aggregated it across the fleet — the only exception signal was one blunt "Overdue" tile with
  no differentiation of *why*. Ocean/FCL scope only; real IATA EDI formats, formal MOP
  membership, and cross-company benchmarking are named as structurally out of reach.
- **New `routes/command-center.js`**, four endpoints, all scoped per-caller via the same
  `applyShipmentAccessFilter()` every shipment-list read already uses (no separate role gate):
  `GET /api/milestones/overdue-summary` (fleet-wide milestone-breach KPI + per-milestone-key
  breakdown, backs a new 6th Command Center KPI card + a new "Milestone Alerts" bell section
  using the exact shape Invoicing Overdue/Carrier Bookings already established), `GET
  /api/exceptions/queue` (root-cause classified: `scheduleSlip`/`unconfirmedBooking`/
  `stalledMilestone`, replacing the old blunt Overdue count with a tabbed queue), `GET
  /api/command-center/carrier-scorecard` (AIS-confirmed-only on-time % as a new column on the
  existing Carrier Consumption ranking — note the `/command-center/` path, not `/carriers/`:
  `routes/mdm.js`'s pre-existing `GET /api/carriers/:code` would swallow the natural-seeming
  `/api/carriers/on-time-scorecard` path, a real collision caught live), `GET
  /api/command-center/transit-time-trend` (planned vs. AIS-confirmed-actual transit days per
  trade lane over time, a new "Transit-Time Variance by Lane" card).
- **`CommandCenterView.jsx`'s font sizes reset** — unchanged since v0.34.4, running 30-100%
  larger than every other page (18px section labels, 40px KPI numbers vs. the rest of the app's
  10-13px/18-22px). Reset to the same scale `BillingPerformancePanel` and other current pages
  use, both for existing UI and everything new added this pass.
- 38 new assertions (`tests/command-center.test.js`), including a fixture driven through the
  real AIS simulator. Two real bugs caught while writing it: the AIS listener correlates a
  position report via `Number(vessel.mmsi)` — a base36 test id silently produced `NaN`; and a
  lane-contamination test fragility from an intentionally-kept persistent verification shipment
  sharing a trade lane with a fresh fixture — fixed by asserting internal consistency instead of
  a hardcoded expected value. Full 44-file backend chain, both service-scoped chains, frontend
  Vitest, and a clean build all verified green. Verified live via CDP across all five new UI
  surfaces plus the notification bell, using one persistent seeded shipment kept in place for
  future reference.
- Full architecture writeup: `ARCHITECTURE.md` §8.17.

## Recent changes (v0.76.0 "Remittance")
- **The Billing Performance report itself** (`TKT-B4VBDH`, Epic `TKT-KR6ZBT`) — new
  `GET /api/reports/billing-performance` returns every FR01/FR02 invoice, row-level and
  enriched (status, sent, payment status + days overdue, office/customer/lane/carrier), so the
  frontend can filter/slice by any combination at once rather than one groupBy at a time.
- Joins GP by Trade Area as a second tab on the existing Reports page (same tab-bar pattern
  Dashboard already uses) — 5 stat cards, filter chips (Status/Sent/Payment/Overdue), and facet
  dropdowns populated live, all driving the same filtered table + CSV export. Same
  `canViewFinance` gate the rest of Reports already uses.
- Real layout bug caught live and fixed before shipping: the OUTSTANDING column header
  collided with OFFICE next to it — fixed-width flex columns had no floor under space pressure.
  Fixed with `flexShrink:0` everywhere, re-verified with a fresh screenshot.
- 12 new assertions (`tests/billing-performance.test.js`, 46 total). Full backend + frontend
  suites and a build verified green. Verified live via CDP against real data.
- 4 of 5 Epic stories shipped; only Story 5 (configurable per-customer reminder cadence)
  remains, next up.

## Recent changes (v0.75.1 "Remittance")
- **Per-customer invoice-generation deadline** (`TKT-YC7PZP`, Epic `TKT-KR6ZBT`) — direct
  follow-up: "some clients may pay the same day, but some ... at the end of the month" —
  notifications need to be configurable per customer, not one fixed schedule. New
  `customers.invoice_deadline_days` mirrors `credit_terms_days` exactly (nullable, per-customer).
  Anchored to the shipment's own "delivered" milestone; soft/informational only, never a block.
  New `GET /api/invoice-deadlines/overdue` (bounded, server-scoped) flags a delivered shipment
  with no confirmed FR01/FR02 yet, once past its deadline.
- Surfaced via the same lightweight pattern the notification bell already uses for expiring
  contracts — a new "Invoicing Overdue" bell section, 60s self-poll, click-to-navigate to
  Invoice Entry, dismiss-until-tomorrow. New "Invoice Generation Deadline (days, optional)"
  field on the customer Profile/Billing tab, next to Credit Limit/Credit Terms.
- 10 new assertions (`tests/billing-performance.test.js`, 34 total). Full backend + frontend
  suites and a build verified green. Verified live via CDP — a shipment delivered 12 days ago
  with a 5-day deadline correctly shows "7d over" in the real bell.
- 3 of 5 Epic stories shipped; the Billing Performance report and configurable reminder cadence
  remain queued.

## Recent changes (v0.75.0 "Remittance")
- **Invoicing Discipline & Billing Performance (Epic `TKT-KR6ZBT`), first pass** — direct
  follow-up after Credit Control Depth shipped: the app tracked AR aging on the receiving end
  but had zero control on the generating end (days since a shipment earned the right to be
  invoiced) or on actual payment receipt — `outstandingAr` literally just meant "confirmed,
  non-voided invoice," not "unpaid." Ships the 2 foundational primitives of 5 planned stories.
- **Mark as Paid** (`TKT-NQ87D3`) — the app's first real payment-receipt record. New
  `paid_at`/`paid_amount`/`transaction_id` on `shipment_documents`. Both `paidAt` and
  `paidAmount` are required (never auto-defaulted to "now" — a financial controller enters the
  real payment date, often reconciled a few days late); `transactionId` is optional reference
  data. A partial payment reduces `outstandingAr` without resetting its aging clock — the
  remainder still ages from the original `confirmed_at`. Gated to `postGate` (admin/operator,
  same tier as Confirm/Reverse). New "Mark Paid" action on `ShipmentAccountingInvoicesPage.jsx`.
- **Denormalized `first_sent_at`** (`TKT-PLAVEK`) — "was this ever sent" used to require joining
  `entity_events` (email) and the document-distribution service's own tables (EDI/webhook),
  neither of which write back to the monolith. Written once by whichever channel sends first —
  a fast read-side signal for the upcoming Billing Performance report; the full multi-channel
  history is untouched.
- 24 new assertions (`tests/billing-performance.test.js`, added to the 46-file main chain). Full
  backend + frontend suites and a build verified green. Verified live via CDP.
- Stories 3-5 (per-customer invoice-generation deadline, the Billing Performance report,
  configurable per-customer reminder cadence reviving `TKT-SUEDWH`) queued for later passes.

## Recent changes (v0.74.0 "Solvency")
- **Credit Control Depth, third and final pass (TKT-GLWMFP)** — closes Epic `TKT-6XFJQM`.
  Explicit business rule: credit-hold and over-limit override authority belongs EXCLUSIVELY to
  the trade_manager responsible for a shipment's own trade lane — never admin, operator, or an
  out-of-lane trade_manager. Reuses `user_scope_items`' `trade_lane` scope + `matchesScopeItem()`
  (the same mechanism that already scopes shipment visibility) via two new helpers,
  `userOwnsLaneForShipment`/`userOwnsLaneForCustomer`.
- **Releasing a hold** is now a dedicated action (`POST /api/customers/:id/credit-hold/release`,
  reason required) gated by the lane check — the SAME check was also added to the generic
  `PUT /api/customers/:id` route (only for the true→false transition) to close the direct-API
  bypass the dedicated endpoint alone would have left open.
- **Over-limit is now a real, server-enforced hard block** (`POST .../documents/generate`,
  FR01/FR02 only) for the first time — v0.57.0's original scope said this needed a proper
  AR-aging view; v0.73.0 shipped it. The only way past it is a `credit_overrides` row approved
  by the shipment's own lane trade_manager (`POST .../credit-override/approve`), valid for a
  60-minute grace window (not strict single-use — a per-container split invoice run calls the
  generate route once per container for one logical action). `ShipmentAccountingInvoicesPage.jsx`'s
  old "Generate Anyway" soft warning is gone, replaced by a real no-bypass `OverLimitBlockModal`.
- **New "Credit Overrides" page** (top-level nav, deliberately not nested under Accounting,
  which stays hidden from trade_manager per v0.29.0) lists every blocked shipment, server-scoped
  per viewer: admin/operator see the full queue for visibility only, a trade_manager sees and
  can act on exactly the shipments their own lane covers.
- **Real pre-existing bug caught while testing this pass**: the over-limit projection
  (`resolveCreditGate` and its new server mirror) double-counted the current invoice's own
  amount on top of `committedExposure`, which already includes it — harmless while the block was
  a soft warning (since v0.73.0), a real correctness bug now that it's a hard block. Fixed on
  both sides.
- 24 new assertions (`tests/customer-credit-control.test.js`, 83 total in that file) — full
  45-file backend chain, both service-scoped chains, frontend Vitest, and a clean build all
  verified green from a fresh restart. Verified live via CDP: the queue and approval flow for
  an in-lane trade_manager, and the hard-block modal's figures/messaging for an unapproved
  over-limit shipment.

## Recent changes (v0.73.1 "Solvency")
- **Credit Control Depth, second pass** — ships the earlier trigger points (`TKT-Q00WHF`)
  explicitly deferred from v0.73.0. Shipment creation stays soft/informational by design (a
  held Shipper/Consignee/Principal never blocks creating the shipment, but the response carries
  `creditWarning.onHold` and `App.jsx` mirrors it into a toast right next to the existing
  sanctions-screening one). Carrier booking send is a real, server-enforced 409 block instead
  (`routes/edi.js`) — a booking request is a genuine external commitment, checked both
  server-side (unbypassable) and client-side (`ShipmentCarrierBookingDetailsPage.jsx`, via
  `resolveCreditGate`). New shared `CreditHoldModal` (`src/components/shared/`) — extracted
  from what used to be a component local to `ShipmentAccountingInvoicesPage.jsx` — now backs
  both the invoice-generation gate and this new booking-send gate, parametrized by an `action`
  string so the wording matches the call site.
- 7 new assertions in `tests/customer-credit-control.test.js` (59 total in that file). Full
  45-file backend chain, both service-scoped chains, frontend Vitest, clean build all green from
  a fresh full-stack restart. Verified live via CDP: the booking-send `CreditHoldModal` renders
  correctly against a real held customer. The shipment-creation toast's wiring was confirmed by
  direct code review instead of a full click-through — the New Shipment form's interdependent
  Commodity/Route-Leg pickers proved too brittle to drive reliably via scripted automation in
  the time available; the toast itself is a 6-line addition structurally identical to the
  already-shipped, already-verified sanctions-screening toast in the same function — a
  disclosed scope boundary on the verification method, not a skipped check on the code.

## Recent changes (v0.73.0 "Solvency")
- **Credit Control Depth (Epic `TKT-6XFJQM`), first pass** — a sourced gap analysis of the
  existing Credit Control feature (Epic 2, v0.57.0) against CargoWise One and Magaya Supply
  Chain, published as an artifact + 7 Kanban stories. This release ships the 4 stories that all
  extend `GET /api/customers/:id/credit-status` and `customers.currency`, as one bundled
  backend pass: **AR aging** (`TKT-O4DNFX`, real Current/1-30/31-60/61-90/90+ buckets from
  each confirmed invoice's `confirmed_at` + `credit_terms_days`, not a flat total — confirmed
  Magaya gap); **committed exposure** (`TKT-AJAEDO`, a new `committedExposure` figure sums
  accrued SELL cost lines never invoiced at all, kept visibly separate from `outstandingAr`);
  **parent/group rollup** (`TKT-IA7I7J`, wires the existing `resolveCustomerGroup()` — already
  used for margin rollup since v0.59.0 — into an additive `groupOutstandingAr`); **currency**
  (`TKT-O5I4NK`, direct follow-up request — `credit_limit` was hardcoded USD regardless of
  `customers.currency`; a new customer now defaults its currency from country, e.g. ES→EUR,
  scoped to the 8 currencies the app's picker already supports, never applied retroactively to
  an existing customer; `credit-status` converts to `creditLimitUsd` via the exact `toUsd`/FX
  machinery every cost line already uses).
- **Explicitly deferred, named not silently dropped**: earlier trigger points at shipment/
  booking-creation time (`TKT-Q00WHF`) and the trade-lane-scoped override exclusive to that
  lane's own trade manager (`TKT-GLWMFP`) — both real, both logged, queued as the next pass.
  Dunning emails (`TKT-SUEDWH`) logged lowest-priority.
- 52 new/extended assertions in `tests/customer-credit-control.test.js` (90 total) — full
  45-file backend chain + both service-scoped chains + clean build all verified green from a
  fresh full-stack restart. One disclosed coverage gap: AR aging bucket *boundaries* can't be
  exercised through pure HTTP (no endpoint backdates `confirmed_at`) — only the "current"
  bucket is integration-tested; the day-threshold math itself is simple, reviewed, not faked
  into a false-confidence test.

## Recent changes (v0.72.3 "Clearance")
- **Real CI failure fixed at the source, not papered over**: `services/pdf-render/server.js`'s
  Puppeteer browser launch was fully lazy (by design, so a machine with no browser installed
  still boots fine) — the first document-generation call anywhere in a run paid the full
  cold-start cost inside `lib/pdf-signing.js`'s 30s per-call timeout. On a loaded CI runner this
  timed out at exactly 30.0s (`carrier-booking.test.js`'s B/L-document test, early in the
  45-file chain). Fixed by firing one `getBrowser()` call inside the service's own
  `app.listen()` callback at boot — non-fatal if it fails, a real render call still retries the
  launch itself exactly as before. Confirmed live: the previously-timing-out test file now
  completes, document generation included, in well under 4 seconds. Also bumped the monolith
  side's own timeout 30s→45s as defensive headroom on top of the real fix.
- Full 45-file backend chain + both service-scoped chains + frontend Vitest + build all verified
  green from a fresh full-stack restart.

## Recent changes (v0.72.2 "Clearance")
- **Backend test coverage pushed from 76.56% to 90.15%** (real V8 line coverage, measured via a
  temporarily-installed `c8` — this repo has no coverage tooling committed). 17 new test files,
  631 new assertions, all against live endpoints. Full list and rationale in `src/version.js`'s
  own changelog entry; highlights: `export.js`/`organization.js`/`mdm.js`/`kanban.js` went from
  ~20-55% to 100%, and `routes/shipment-ops.js`'s entire cost-line accrual/actualize/post/
  post-batch state machine plus Dedicated Services CRUD got their first-ever direct HTTP-level
  test despite being core to the app.
- **A recurring gotcha worth remembering**: a route with no per-route `auth()` call is NOT
  necessarily public — `server.js` has a single global `/api/*` gate (`auth() unless /auth|
  /health|/share`) that most individual route files never re-state. Several new tests initially
  assumed "no `auth()` in this file = public" and had to be corrected.
- **Deliberately not chased**: `ai.js`'s real LLM tool-execution loop (needs a live provider),
  `auth.js`'s SSO callback success path (needs a real Microsoft tenant), and
  `POST /api/sanctions/sync|sync-csl|import-csv` (destructively replaces the live synced OFAC/CSL
  dataset other tests depend on — matches `tests/customer-compliance-screening.test.js`'s own
  already-documented reason for the same decision). Also deliberately did not chase the
  frontend's own Vitest number (14.9%, 2 files) — this project's real frontend safety net is 24
  Cypress E2E specs, and inflating the Vitest number with shallow component tests would fight
  that architecture, not serve it.
- All 17 files wired into the permanent suite — 15 into the main `npm test` chain (now 45 files),
  2 needing a second process appended to the existing `test:document-distribution`/
  `test:contract-service-toggle` scripts (both already run as their own CI steps). Three more
  rate-limit env vars added to `ci.yml` (`AI_EXTRACT_RATE_MAX`, `AI_CHAT_RATE_MAX`) for the same
  recurring reason as every prior one: real per-user budgets exhausted before a 45-file suite
  finishes against one continuous process.

## Recent changes (v0.72.1 "Clearance")
- **Removed the obsolete Maersk developer-tools integration** — Maersk's own developer.maersk.com
  portal it depended on is obsolete; the app still carried its leftover App Settings configs.
  Removed the live-API code entirely (`routes/system.js`'s `maerskSchedules()`,
  `routes/edi.js`'s `maerskBookingRequest()`) rather than just hiding the Settings UI, since
  leaving them would mean unreachable dead code once `maersk_api_key` had no UI left to set it
  — matches this codebase's own v0.65.0 dead-code-removal precedent.
- **Schedule search is now catalog-then-demo only** — the live tier is gone; behavior is
  unchanged for every environment (none of them had a working key, since the booking-side
  integration's own code comment admitted its contract was an unverified placeholder). Carrier
  booking requests were already effectively simulated-only in practice (v0.35.0) — now
  explicit, with the dead live-attempt branch removed from the send route.
- Removed the two now-purposeless Settings → API Controls → External APIs cards ("Maersk
  Schedules", "Maersk Booking (EDI)"); rewrote the "demo sailings" banners on `SchedulesPage.jsx`/
  `MdmContractsPage.jsx` that pointed at configuring the now-gone key.
- **Deliberately left untouched**: `MAEU`/`SAFM`/`MCPU` as literal carrier codes (real carriers,
  still used as reference data and for `BOOKABLE_CARRIERS` — a different, still-live "EDI
  booking eligibility" concept, unaffected by this cleanup), the 294-code Maersk commodity
  registry (unrelated MDM reference data), and historical CHANGELOG entries mentioning the old
  integration (left as accurate history).
- Full 30-file backend suite + frontend Vitest suite green, clean build.

## Recent changes (v0.72.0 "Clearance")
- **Two-phase direct request.** Phase one: a Help Section / User Manual chapter teaching sea-freight
  fundamentals — Ro-Ro vs Lo-Lo, Master B/L vs House B/L issuance and their interlink — grounded in
  real external references (docshipper.com, Höegh Autoliners) rather than invented. New **"Ocean
  Freight Basics"** entry, first in `UserManualPage.jsx`'s reference list, ties back to CargoDesk's
  own `BL01`/`MB01` documents (v0.71.0).
- **Phase two — full integration of Epic `TKT-6A7J45`** ("The Missing Manifest" gap analysis: Export
  Filing ↔ Pickup Service), 10 stories, all shipped this pass.
- **Filing staleness detection.** `customs_filings` gains `carrier_code`/`vessel_name`/
  `voyage_number`/`export_date`/`cargo_snapshot` — captured at Submit time via a new
  `cargoSnapshotFor(shipmentId)` helper (`routes/customs-filing.js`, reads `container_packages`).
  New `stalenessOf(filing, shipment)`/`mapWithStaleness()` compares a Filed/Accepted filing's
  stored snapshot against the shipment's current values and flags drift — a "May be stale" badge
  on the filing card names exactly which fields changed.
- **USPPI (Shipper) / Ultimate Consignee gate** — both are legally required EEI fields; the filing
  create gate (`CustomsFilingGateModal`, `ShipmentCustomsFilingPage.jsx`) and the backend create
  route both now also require `shipment.shipperName`/`consigneeName`.
- **Pickup cross-reference** on the AES/EEI (export-side only) filing card — Pickup service status
  + a "View Pickup Service →" link, plus a non-blocking warning on Submit if Pickup isn't yet
  ordered/confirmed.
- **Pre-departure filing deadline** — a 24h-before-ETD indicator (`deadlineInfo()`), amber under
  48h, red once passed; a reasonable placeholder, not a precise per-mode legal citation.
- **Export Filing ITN on carrier documents** — the booking-request payload (`routes/edi.js`) and
  both the House (`BL01`) and Master (`MB01`) Bills of Lading now carry the AES/EEI filing's
  confirmation number once Accepted, as an additive detail row.
- **Two roadmap errors caught and corrected during implementation**: the published roadmap said to
  wire AES/EEI Accepted to the `customs_cleared` milestone — direct inspection of the
  `shipment_milestones` sequence (`customs_cleared` sits AFTER `vessel_arrived`, the
  destination/import-clearance step) showed this was backwards; wired ISF/AMS instead. The
  roadmap's story 9 said to move Pickup into Booking & Routing — `App.jsx`'s own code comment
  showed this would reverse a deliberate v0.45.0 decision; implemented as a cross-link only.
- Verified live via CDP across all 10 stories in one continuous session; full 30-file backend
  suite + frontend Vitest suite green, clean build. Six existing test fixtures (2 Cypress specs,
  2 Node test files) proactively updated with shipper/consignee data ahead of the new gate, to
  avoid regressing the CI pipeline stabilized in this same release window.

## Recent changes (v0.71.0 "Docket")
- **NVOCC (Non-Vessel Operating Common Carrier) readiness audit**, direct request off a detailed
  mechanics brief: "cover ALL gaps regarding the NVOCC." Core finding, confirmed by direct code
  read rather than assumed: an NVOCC is legally both a carrier (to its own customer, on the
  House B/L) and a shipper (to the real vessel operator, on the Master B/L) for the identical
  physical movement — `shipments.master_bl_number`/`bl_release_type` already existed (an earlier
  migration's own comment literally references NVOCC) but were only a caption field on the single
  `BL01` document, never a real House/Master split; zero FMC/tariff-license concept existed
  anywhere; the outbound carrier booking-request payload's `shipperName` always reflected the real
  underlying cargo owner, never an assigned NVOCC. Published as an artifact (7 findings) plus a
  real Kanban Epic (`TKT-Q52B38`, 7 stories) — 4 findings closed this pass (below, one of them —
  the Master B/L document — initially scoped as backlog and pulled forward on direct follow-up
  request); 3 larger ones (a full structural dual-carrier/principal field split, a two-stage
  destination release workflow, NVOCC co-loading/cross-tariff reference) remain logged as scoped
  backlog rather than rushed through in one pass. Explicitly **not** the same gap as
  LCL/consolidation (still deliberately deferred, FCL-first roadmap) — the brief's own wording
  confirms the House/Master split is real "even a single-shipper FCL container with zero
  consolidation involved," so this proceeded independently of that decision.
- **New "NVOCC" party role** (`ADDITIONAL_PARTY_ROLES`, server.js + tokens.js) — resolves via the
  existing `shipment_parties` mechanism exactly like Forwarder/Agent/Line Agent already do. New
  `customers.is_nvocc`/`fmc_number` columns, checkbox-reveals-field UI on the customer Profile tab
  (mirrors the `classified_location` pattern, v0.63.0).
- **Booking-request shipper-of-record fix**: `POST .../edi-messages/booking-request`
  (`routes/edi.js`) now prefers an assigned NVOCC party's name for the outbound `shipperName` —
  the NVOCC, not the underlying cargo owner, is the real shipper of record to the vessel operator.
  Falls back to today's exact behavior when no NVOCC party is assigned.
- **NVOCC identity surfaced on the generated Bill of Lading** (`buildBillOfLadingHtml`, App.jsx) —
  an additive detail row next to the existing Master B/L Number caption, populated only when an
  NVOCC party is assigned.
- **True independent Master B/L document** (`TKT-ABO0TA`, pulled forward from backlog on direct
  follow-up) — new `MB01` "Master Bill of Lading" `DOC_TYPES` entry, own `buildMasterBillOfLadingHtml`
  builder (App.jsx, not a mode flag on the House B/L builder — the two documents' party
  resolution differs too much to share cleanly). Shipper = the assigned NVOCC party; Consignee
  renders as standard trade language, `TO ORDER OF {NVOCC}`, rather than fabricating an
  NVOCC-destination-agent party this pass doesn't model; Notify Party is left blank rather than
  misattributing the House-side notify onto a document it has no role on. Each B/L document
  cross-references the other's number. Gated in `getMissingDocRequirements` same as every other
  doc type (NVOCC party, Master B/L Number, ≥1 container, both ports).
- Verified live via CDP and direct API checks: a scratch NVOCC-flagged customer's `is_nvocc`/
  `fmc_number` round-tripped through the real Profile tab save; a real outbound booking-request
  payload correctly showed the NVOCC's name instead of the real shipper's; the actual client-built
  House B/L HTML (intercepted via a wrapped `fetch`, before the server's signing step) contained
  the new NVOCC row; a second scratch shipment's actual generated Master B/L HTML carried the
  right title, NVOCC-as-Shipper, `TO ORDER OF` Consignee, real Master B/L number, and a correct
  cross-reference to the House B/L number. Full 30-file backend suite plus the frontend Vitest
  suite both green, clean build. All scratch data deleted after each pass.

## Recent changes (v0.70.0 "Waypoint")
- **AI-driven document extraction** (TKT-44PRSK) — new `POST /api/ai/extract-document`
  (`routes/ai.js`), a single-shot vision call deliberately kept generic (not carrier-invoice-
  specific) so future document-in/structured-data-out features can reuse it. Provider-agnostic
  like `/api/ai/chat`: Anthropic gets a native image/document content block (PDF support is
  Anthropic-only — the OpenAI-compatible Chat Completions shape has no native PDF handling, and
  a PDF upload against a non-Anthropic endpoint returns a clean 400, not a silently wrong-shaped
  request); every other configured endpoint gets an `image_url` block. Own tighter rate limiter
  (`aiExtractRateLimit`) than chat's, since a vision payload is meaningfully more expensive per
  call. Wired into `FreightAuditPage.jsx`'s New Carrier Invoice modal as an "Extract from
  document" upload that pre-fills the form for review before saving.
- **Quoting / RFQ pre-booking stage** (TKT-H8VOOW) — new `quotes`/`quote_lines` tables,
  `routes/quotes.js`, `QuotesPage.jsx` (new top-level nav item, before Shipments). Lifecycle
  Draft -> Sent -> Accepted | Declined | Expired -> Converted; pricing reuses the existing
  `GET /api/contracts/match` engine as a reference ("Find Matching Contracts"), but the quote's
  own lines are the real offer, kept independent of the live contract rate. Converting creates a
  real shipment (BUY side via the existing `importContractRates` path if a contract was
  referenced; SELL side from the quote's own lines, `source='quote'`) and returns the full
  mapped shipment object inline — required because the SPA's local `shipments` array (App.jsx)
  needs the record pushed in before it can navigate to a detail page it doesn't otherwise know
  about yet; this exact gap caused a real blank-page bug caught only via live CDP verification,
  since fixed.
- **CargoDesk Field Guide** — the user-facing manual rewritten from the existing topic-organized
  in-app reference (`UserManualPage.jsx`, left unchanged) into a step-by-step, illustrated
  walkthrough: 12 chapters in the real required workflow order (quote → shipment → cargo →
  schedule → booking → parties → customs → documents → tracking → money), following one example
  shipment through its whole lifecycle with live-captured screenshots. Chapter order corrected
  mid-build on a real discovery: Carrier Booking is hard-gated behind a schedule/contract being
  assigned first. Published as a standalone artifact for review, not merged into the in-app page.
- **`ARCHITECTURE.md` refresh** — the doc had gone stale since v0.30.0 (self-flagged, but worse
  on direct inspection: three different wrong `server.js` line counts across its own sections, a
  direct self-contradiction on whether FK constraints are enforced, five "known debts" already
  resolved, and an entire microservice plus several major subsystems missing). Rewritten from a
  direct, measured pass against the live code — see that file's own header for specifics.
  `dev/architecture.html` (a separate visual diagram, dated v0.20.0) was explicitly left
  untouched, out of scope for this pass.
- **CI gap fix, found in passing**: the document-action rate limiter (20/60s,
  `routes/shipment-ops.js`) gets exhausted by the full test suite's cumulative document-
  generation calls across files — the same class of bug the login limiter had before v0.66.0.
  Added `DOC_ACTION_RATE_MAX` to `ci.yml`'s backend job, mirroring the existing `LOGIN_RATE_MAX`
  fix exactly.

## Recent changes (v0.69.0 "Custodian")
- **Competitive gap analysis** — direct request to compare CargoDesk against other freight-
  forwarding software and act on the findings. 8-agent parallel research sweep (CargoWise One,
  Magaya, Descartes, project44/FourKites/GoComet, Flexport/Freightos/WebCargo, CargoSphere/
  Freightos Terminal & Procure, real AES/ISF/ACE filing requirements, multi-list denied-party
  screening) cross-checked against a direct, verified audit of CargoDesk's own code. Full
  writeup + prioritized roadmap published as an artifact; a 10-story Epic logged in Kanban.
  Gaps that are structurally out of reach (carrier networks, market-data indices, marketplaces —
  these need years of partnerships/a data business, not code) are named explicitly rather than
  treated as an engineering backlog. LCL/consolidation/Master-House B/L is the single largest
  real gap found — deliberately **not** scheduled, governed by the standing FCL-first sequencing
  decision. Two highest-value stories executed this pass (below); 8 more logged as scoped
  backlog (quoting/RFQ, customer self-service portal, AI document extraction, scheduled reports,
  external rate benchmarking, multi-entity accounting, CRM, LCL/consolidation).
- **Freight Audit & Payment** — carrier invoice reconciliation against contracted rates/accrued
  costs, plus a Detention & Demurrage pre-audit. New `carrier_invoices`/`carrier_invoice_lines`
  tables; the matching engine prefers an already-accrued `shipment_cost_lines` row over the live
  contract rate, respects the `contract_source` toggle (v0.68.0), and independently computes the
  expected D&D charge from `containers`' free-time fields + `container_events` before comparing
  it to what the carrier billed. Approving a matched line actualizes the existing cost line in
  place; an unmatched line creates a new one, tagged `source:'carrier_invoice'`. New
  `FreightAuditPage.jsx` (nav: Dashboard → Freight Audit) — invoice list, cross-shipment
  exceptions queue, per-line container/free-time-side entry, Approve/Dispute actions.
- **Multi-list denied-party screening** — extends OFAC-SDN-only screening to the free, public US
  Consolidated Screening List (11 more lists: BIS Denied Persons/Entity/Unverified/Military End
  User, State Dept ITAR Debarred + Nonproliferation Sanctions, 5 more OFAC-family lists).
  `sanctions_entries.source`/`sanctions_syncs.source` were already fully generic — zero schema
  change needed. New `syncConsolidatedScreeningList()` mirrors `syncOfacSdn()`'s exact shape,
  additive only. `screenShipmentById`/`ComplianceModal` already threaded `hit.source` through —
  zero screening-logic or hit-display changes needed, only the data feeding it grew. New Settings
  card mirrors the existing OFAC one.
- Full 28-file regression green, clean build, live CDP verification end-to-end for both features
  (including confirming, via a direct backend check, that an "Approve" click in the real UI
  genuinely actualizes the underlying cost line, not just a UI-only state change).

## Recent changes (v0.68.0 "Junction")
- **Multi-Routing-Per-Contract.** A carrier contract can now cover one lane via several distinct
  physical routings (e.g. HLCU/Kuehne+Nagel CNCKG->SEGOT bookable via three different
  transshipment hubs — DEHAM, NLRTM, Wilhelmshaven — each independently priced/timed), researched
  against SeaRates/CargoSphere/CargoWise/Freightos before building. New `contract_routings` table;
  `contract_legs`/`contract_rates` gain an optional `routing_id` (blank = today's exact ungrouped
  behavior). `findMatchingContractLeg` → `findMatchingContractLegs` — groups legs by routing,
  returns every matching routing instead of stopping at the first, so `GET /api/contracts/match`
  emits one comparable result per (contract, routing) pair, each with rates scoped to that routing
  (plus contract-wide `routing_id=''` rows). A leg/rate correlates to its routing by array index
  into the current save's `routings[]` payload (`routingIndex`) — the only identity that survives
  a save, since routing ids regenerate every save exactly like legs/rates already do. MdmContractsPage
  leg editor is routing-grouped; ContractPickerModal shows each routing as its own pickable option;
  `useContractMismatch`/`RateBenchmarkPage` key on routing id, not just contract id. Allocations
  stay contract-level-only by design (space config books lane capacity, not a specific path).
- **Standalone Contract Management Service** (`services/contract-management/`, port 3004) —
  CargoDesk's third extracted microservice, and its first that runs ALONGSIDE the monolith's own
  local tables rather than replacing them (own schema, Postgres-backed since ARCHITECTURE.md
  §13 Phase 4 — a faithful port of `routes/contracts.js`'s full route surface as `/internal/*`
  endpoints). New admin-only
  `app_settings.contract_source` toggle (`'local'` default | `'remote'`, Application Settings →
  API Controls → External APIs) decides per-request which is authoritative. Every local read that
  touches contract data got the same toggle branch: `routes/contracts.js`, `routes/allocations.js`'s
  match endpoint, `server.js`'s `createRateSnapshot`/`importContractRates`, `routes/shipment-ops.js`'s
  credit-hold check, `routes/shipments.js`'s `checkDgPolicy`, and the AI Assistant's `get_contract`
  tool. New shared `callContractService(method, path, body)` helper (server.js, exposed via ctx —
  unlike `callDistributionService`, needed by 4+ files, not just one) mirrors the clean-503-on-
  unreachable pattern already established for the other two services. The service owns no
  `linked_ports`/`shipments`/`allocations` data — linked-port pairs are resolved by the caller and
  passed explicitly; the shipment/allocation delete/withdraw reference guards are replicated in the
  monolith's proxy layer against its own local tables before ever calling the remote route. New
  `scripts/migrate-contracts-to-service.js` (CLI-only, never automatic) is the explicit, admin-
  triggered one-way cutover step — flipping the toggle alone never copies data.

## Recent changes (v0.67.0 "Drydock")
- **Four more architect-review fixes.** Two ARCHITECTURE.md claims driving this round (C1 "no
  transactions", H5 "no indexes") turned out stale/inaccurate — re-verified against the live
  codebase first, found the real narrower gap each one actually had.
- **Indexes**: 14 already existed. Added the real gap — `shipment_cost_lines`, `containers`,
  `entity_events`, `shipment_documents` (all queried by `shipment_id`/`entity_type`+`entity_id`
  on every shipment-detail load, none indexed). `shipment_parties` skipped — already covered by
  its own `UNIQUE(shipment_id, role)` constraint's implicit index.
- **Transactions**: 9 already existed. Fixed the real gap — `routes/contracts.js`'s
  `saveLegs`/`saveRates`, the contract-rate re-import overwrite path, and invoice reversal —
  all delete-then-regenerate or multi-insert sequences on `shipment_cost_lines` with zero
  wrapping before this.
- **Money rounding**: new `roundCents()` helper (`lib/mappers.js`, exported via `ctx`) fixes a
  real, verified float-precision bug in the `Math.round(x*100)/100` pattern (12 occurrences
  across 6 files) — adopted in `mapCostLine`, `toUsd`, and 3 more route files.
- **Production deployment**: `NODE_ENV=production`-gated static-file serving + SPA fallback in
  `server.js` (the monolith couldn't serve its own frontend before this); 3 Dockerfiles +
  `docker-compose.yml` (none build-tested — no Docker available here, documented plainly as a
  first draft); new `.env.example`.

## Recent changes (v0.66.0 "Bulkhead")
- **Four platform-hardening epics**, tracked as real Kanban epics/stories: CI Pipeline,
  Frontend Test Coverage, Runtime Lifecycle Separation, SQLite Ceiling.
- **CI**: `.github/workflows/cypress.yml` had zero actual runs ever (pull_request-only trigger,
  this project commits directly to main) — renamed to `ci.yml`, added a push trigger, added a
  `backend-tests-and-build` job (full monolith + distribution-service suites + build). Fixed two
  bugs the never-run workflow had been hiding: seed-before-server-exists ordering, and the login
  rate limiter (20/15min/IP) tripping across 23+ test files in one continuous run — now
  configurable via `LOGIN_RATE_MAX` (default unchanged; CI sets 200).
- **Frontend tests**: Vitest + Testing Library wired up (`npm run test:frontend`, its own
  parallel CI job). `src/App.test.jsx` (auth gating), `src/pages/KanbanPage.test.jsx` (Add
  Ticket flow). Mocks `./api` by mirroring its real shape via `vi.importActual`, not a hand-kept
  method list.
- **PDF Render Service** — CargoDesk's second extracted microservice (`services/pdf-render/`,
  port `3003`, stateless). `lib/pdf-signing.js`'s `renderHtmlToPdf(html)` kept its exact
  name/signature; only its implementation moved from a local Puppeteer launch to an HTTP call.
  Cert lookup + signing stay in the monolith — the signing key never leaves it. Full runtime-
  lifecycle audit (AIS listener, OFAC sync, WS broadcast, PDF rendering) in `ARCHITECTURE.md` §12.
- **SQLite ceiling**: design doc + honestly-blocked PoC in `ARCHITECTURE.md` §13 (no Postgres
  available in this environment — not skipped by choice). Recommends sequencing an eventual
  Postgres migration with the already-planned Epic 5 (Customer/Organization service extraction).
- `ARCHITECTURE.md` (root) was found even more stale than `src/dev/architecture.html` (v0.30.0)
  — staleness banner added, three Known Debts items marked resolved that are now directly false.

## Recent changes (v0.65.1 "Ballast")
- **Row-mapper extraction.** `server.js`'s "Map functions" section mixed genuine pure row-mappers
  with real business logic (`syncShipmentFromLegs` writes to the DB; `applyShipmentAccessFilter` is
  the role/office/scope authorization filter) sharing one section header. Extracted only the true
  mappers (`mapShipment`, `mapContainer`, `mapCustomer`, and 45 others) into new `lib/mappers.js` via
  a `createMappers({ portLanesMap, CUTOFF_WARNING_DAYS })` factory — same pattern as
  `createAisListener({ db, ... })`. `syncShipmentFromLegs`/`applyShipmentAccessFilter`/the party-role
  constants deliberately stayed in `server.js` rather than being swept in for a bigger line-count
  win. `server.js`: 3230 → 2984 lines. No behavior changed — full suite green, clean build, live CDP
  pass across 4 mapper-heavy pages. The larger remaining piece of the file-breakdown proposal
  (splitting `KanbanPage.jsx`'s ~20 components) was scoped but not executed this pass.

## Recent changes (v0.65.0 "Ballast")
- **Dead-code audit and removal.** `server.js`'s entire tail (144 `app.*` registrations, everything
  after the last `require('./routes/ais')` call) was an exact duplicate of routes already registered
  by `routes/*.js` — proven unreachable via Express's first-match routing, not just suspected-unused.
  Removed via a character-level statement parser (paren-depth tracking, skips string/template-literal/
  comment content) rather than a line-range heuristic. Also removed: 10 helper functions/constants
  interleaved in that same dead zone, each independently re-implemented in its live `routes/*.js`
  counterpart (`checkDgPolicy`, `TICKET_JOIN`, `saveLegs`, `saveRates`, `LEG_TO_MOT`,
  `resolveLegPointDead`, `parseCSVLine`, `parseOfacCsv`, `STALE_EVENTS`/`mapDoc`, `MAERSK_CODES`,
  `mockSailings`, `maerskSchedules`); `server.js` is now 3230 lines, down from 5300 (39% smaller).
  Elsewhere: `src/old - no refactor/` (a full legacy pre-refactor app copy, zero references) deleted;
  `src/utils/documentGenerator.js` (client-side jsPDF generation, zero references, superseded by the
  server-uploaded `DOC_TYPES` tracker) deleted, letting `jspdf`/`jspdf-autotable` drop from
  `package.json`; three complete dead component definitions inside `DashboardPage.jsx`
  (`CarriersPage`/`ShipmentsPage`/`ShipmentDetailPage` — a whole second, never-rendered
  carrier/shipment UI) removed (330 lines). No behavior changed anywhere — every removal was proven
  unreachable/unreferenced before deletion. Full 20-file monolith suite + 3 distribution-service
  suites green (600+ assertions), clean build, live CDP pass confirming zero regressions. A
  structural survey of the largest remaining files (`KanbanPage.jsx` 4358 lines, `App.jsx` 3977,
  `ShipmentDetailPage.jsx` 2816, etc.) found most are already composed of many independent,
  self-contained components concatenated into one file — a low-risk file-split candidate, logged as
  a proposed follow-up rather than executed in this pass.

## Recent changes (v0.64.0 "Relay")
- **TKT-SLIRP9 — Document Distribution: EDI + Webhook channels, and CargoDesk's first extracted
  microservice.** New `services/document-distribution/` — a genuinely separate deploy unit (own
  `package.json`, port `3002`, SQLite file, same Express+`node:sqlite` stack) owning
  `webhook_configs`/`edi_transmittals`/`webhook_deliveries`. It never touches the monolith's
  database — only the opaque ids the monolith hands it via `/internal/*` routes, authenticated by
  a shared bearer secret (`DISTRIBUTION_SERVICE_SECRET`). Email stays in the monolith (proven,
  shipped, no reason to migrate for architectural purity alone) — only the two brand-new channels
  get a service boundary from birth.
- **EDI** means a formal transmittal record (metadata + SHA-256 checksum, not embedded bytes) —
  this app's EDI messaging has always been simulated/structured-JSON, with zero attachment concept
  anywhere in `edi_messages`. **Webhook** is a real outbound HTTPS POST, HMAC-signed
  (`X-CargoDesk-Signature`), gated by a new SSRF guard (`services/document-distribution/lib/
  webhookSender.js` — https-only, blocks loopback/link-local/private-range literal hosts including
  the cloud-metadata address). New `lib/shareToken.js` (extracted from `routes/share.js`, pure
  move) backs a new `GET /api/share/document/:token` — a signed, expiring download link the
  monolith mints so an external webhook receiver can fetch the file without a CargoDesk login.
- **Two real bugs found live during verification**: the webhook handler's error path
  double-inserted the same delivery id (once in its `try` block on any non-2xx response, again in
  `catch`), surfacing as a UNIQUE constraint violation — fixed to exactly one `INSERT` regardless
  of outcome. A never-configured webhook defaulted `isActive` to `false` (Email's own
  `DEFAULT_SETTINGS` defaults `true`) — since the frontend always sends an explicit value seeded
  from the GET response, a brand-new webhook silently saved as inactive; fixed to match Email's
  default.
- New internal channel registry (`services/document-distribution/lib/channels.js`) —
  `registerChannel()`/`distribute()` — is the actual "add a channel = one new registration, not a
  new route" decoupling property, achieved without any new infrastructure (no message broker
  between the two processes — a direct authenticated HTTP call is the right size for two services).
- Document rows gain **"📡 EDI"** and **"🔗 Webhook"** buttons alongside the existing **"✉ Send"**,
  plus a **"🕐"** history icon wired to the already-generic (but until now unused for documents)
  `EntityHistoryModal` — closing a real gap where every send, Email included, wrote an audit event
  nobody could ever see again. Test Tools gains a **Webhook Simulator** tab (a real dev-only mock
  receiver plus client-side signature verification), mirroring the Message/Filing/AIS Simulator
  precedent. `src/dev/architecture.html` (stale since v0.22.0, otherwise untouched) gets one new,
  clearly-marked box for the split — see its own header note.
- 54 new test assertions across 3 files (2 service-level on `:3002`, 1 monolith-level exercising
  the real proxy-to-service round trip — the first test requiring two processes running). Full
  20-file regression suite still green, clean build. Verified live via CDP end-to-end: saved a
  real office webhook, sent a document via EDI and confirmed the transmittal in the History modal,
  sent via webhook to a real non-2xx host and got the same clean-failure toast the automated tests
  already proved — now confirmed over a real network call to a genuinely separate process.

## Recent changes (v0.63.0 "Beacon")
- **GPS-Coordinate Pickup/Delivery for Classified-Location Customers** — some customers' sites
  (military/government/restricted) can only be identified by GPS coordinates, never a UN/LOCODE.
  Strict either/or per leg endpoint (per direct clarification), not a hybrid: `shipment_legs`'
  existing `pol_loc_type`/`pod_loc_type` (`Door`/`Terminal`/`Container Yard`/`CFS`) gains a 5th
  value, `"GPS Coordinates"`, reusing the existing per-endpoint selector rather than a parallel
  mode column. New nullable `pol_latitude`/`pol_longitude`/`pod_latitude`/`pod_longitude` carry the
  location when set, with the corresponding `pol`/`pod` blanked — gated to Pick-up/Delivery legs
  only (a SEA leg always needs a real port), enforced both client- and server-side.
- New `customers.classified_location`/`latitude`/`longitude` — Profile tab checkbox reveals Lat/Lng
  fields when checked (mirrors the `credit_hold`/`credit_hold_reason` pattern). New `validCoord`
  helper (server.js) — the first lat/lng range validation (-90..90/-180..180) in this codebase,
  since `port_locations`' own coordinates are trusted import data, never user-typed.
- **Real bug fixed, found live via CDP verification**: the SEA-leg gate initially checked a leg's
  `mot` field, but the Leg Type selector (`ShipmentFormPage.jsx`) only updates `legType`/
  `movementType` on change, never `mot` — a leg just switched from SEA to Pick-up/Delivery still
  carried its old `mot='SEA'` in the same save, wrongly blocking a legitimate GPS-mode switch.
  Fixed by gating on `legType` instead. Also fixed: `syncShipmentFromLegs` now falls back to the
  real SEA leg's port for the shipment's own `pol`/`pod` when the bookending Pick-up/Delivery leg
  is GPS-blanked (it already did this for vessel/voyage/carrier, just not pol/pod).
- New shared `src/utils/legLocation.js` (`formatLegPoint`) renders `"GPS: {lat}, {lng}"` with a
  "Classified location" caption everywhere a leg's From/To is shown. `routes/share.js`'s public,
  unauthenticated tracking endpoint strips the 4 coordinate fields (keeping the loc-type label) —
  a classified site's exact coordinates must not leak through a token-only link.
- 30 new test assertions (`tests/classified-locations.test.js`), full 20-file suite green, clean
  build. Verified live via CDP: flagged a customer classified with real coordinates via the
  Profile tab; switched a shipment's Pick-up leg to GPS Coordinates with typed lat/lng, confirmed
  save/display (including the "GPS-PT" routing badge and header card) alongside a real SEA leg
  whose own port still correctly populated the shipment header.

## Recent changes (v0.62.1 "Waypoint")
- **Schedule-correction route (`PUT /api/shipments/:id/schedules/:scheduleId`) wired into the new
  leg-key system** — found live during an end-to-end manual test (simulating a carrier response
  with a different vessel/voyage via this route). It updated the schedule's flat columns fine but
  left `scheduleKey`/`sailing_legs`/`schedule_leg_refs` stale on the ORIGINAL sailing, since this
  route predates the Waypoint rework. Fixed by rebuilding legs from `schedule_leg_refs`, applying
  the correction on the first leg (carrier/vessel/voyage/etd) and last leg (eta), then re-saving via
  `saveScheduleLegs`. A real vessel substitution now correctly produces a new `leg_key`; a same-
  vessel ETD bump still lands as a normal `upsertLeg` update. 7 new test assertions, full 24-file
  suite green.

## Recent changes (v0.62.0 "Waypoint")
- **Content-Keyed Sailing Legs** — `schedule_legs` gave every schedule its own fresh leg rows with
  zero dedup, even when two schedules described the exact same physical dated sailing segment. New
  `sailing_legs` table is the canonical, deduplicated catalog instead — one row per distinct leg,
  keyed by a deterministic content key (`computeLegKey`: carrier+vesselImo+voyageNumber+pol+pod+etd,
  `routes/shipment-ops.js`). New `schedule_leg_refs` join table is the ordered composition — every
  schedule now has 1+ refs (a "direct" sailing is simply one ref). New `schedule_key` column (the
  ordered concatenation of leg keys) lets two independently-created schedules be recognized as the
  same sailing via string equality. `mapSchedule`'s external shape is unchanged, so the existing
  frontend and the 50-assertion `schedule-catalog.test.js` suite needed zero changes.
- **`upsertLeg` is a real upsert with an audit trail**, per direct feedback — a leg's descriptive
  fields (`eta`/`vesselName`/`service`) can be revised later by an external source, and every
  revision logs one `entity_events('sailing_leg', ...)` row per changed field, the same
  field-level diff-and-log idiom the schedule PUT route already used. Surfaced in the existing
  `ScheduleHistoryPanel` — `GET /api/shipments/:id/schedule-events` now unions in `sailing_leg`
  events for whichever legs back that shipment's own schedules, with a "Leg POL→POD:" prefix.
- **Real bug fixed along the way**: `POST /api/shipments/:id/schedules` never read a posted
  `legs[]` array even though the frontend's `commitSailing()` already sent one for multi-leg picks
  — a shipment picking a TSP sailing silently lost its transshipment-leg breakdown on save. Fixed
  by wiring the same leg-saving path into that route; no frontend change needed.
- One-time backfill gives every pre-existing schedule a uniform leg-backed representation;
  idempotent (verified via two consecutive restarts). 13 new test assertions, full 19-file suite
  green, clean build. Verified live via CDP: a second shipment reusing an existing schedule's leg
  with a revised ETA correctly shows up as a leg-level update (old→new diff) in the first
  shipment's own Schedule History.

## Recent changes (v0.61.0 "Liaison")
- **Carrier Line Agents** — modeled the CargoWise-baseline relationship between an ocean carrier
  and its local representative, who differs by port (Maersk's Rotterdam agent isn't its New York
  agent) — distinct from a Forwarder's own overseas correspondent network, which this doesn't
  model. New `carrier_agents` table (`carrier_code` x `port_unlocode` -> agent `customer`, no
  denormalized name — live-joins to `customers` like `CUST_JOIN` already does for
  `parent_customer_name`) plus `MdmCarrierAgentsPage.jsx`, modeled directly on
  `MdmLinkedPortsPage.jsx`. `agent_customer_id` has no `ON DELETE` clause (neither CASCADE nor
  SET NULL fits) — customer delete is blocked by a new app-level guard in `routes/customers.js`,
  mirroring `offices.js`'s own "referenced by shipments — deactivate it instead" pattern.
- **Resolves onto the existing `shipment_parties` mechanism**, not a parallel system — two new
  roles, `"Line Agent (Export)"`/`"Line Agent (Import)"`, mirroring how `"Customs Broker"` was
  already split Export/Import for the identical one-shipment-two-ends reason. New
  `resolveCarrierAgent(carrierCode, portUnlocode)` (server.js, beside `linkedPortCodes`) falls back
  through linked ports the same way `findMatchingContractLeg` already does.
  `maybeAssignLineAgents` (routes/shipments.js) fires on shipment create (before
  `screenShipmentById`, so compliance screening never misses a sanctioned agent on day one) and on
  carrier/POL/POD change — `UNIQUE(shipment_id, role)`'s own insert-conflict IS the "only fill an
  empty slot, never overwrite" mechanism, so a manual assignment is never clobbered and a carrier
  change with no registered agent simply leaves the existing party untouched.
- **Everything else picks it up for free**: compliance screening, and the customer
  role-derivation/segmented list (v0.60.0) — both new roles land under Service Providers
  automatically. One deliberate new UI surface: a read-only Line Agents card on the shipment's
  Carrier Booking → Details tab, next to the existing Carrier/Route/Vessel card.
- New `tests/carrier-agents.test.js` (24 assertions) — full 19-file suite green, clean build.
  Live browser-screenshot verification of the two new UI surfaces was inconclusive due to
  intermittent dev-proxy connectivity in this environment (backend itself responded correctly to
  every direct request throughout) — thoroughly verified instead via the automated suite and
  direct API checks against the exact data those surfaces render.

## Recent changes (v0.60.0 "Census")
- **Customer roles reworked from a hand-maintained 13-checkbox editor into a derived, read-only
  signal.** Direct concern: nothing kept a checked role honest against actual usage — classic
  staleness bug waiting to happen. `routes/customers.js` gained `CUSTOMER_ROLE_USAGE_SQL`, a
  UNION over `shipments`' 4 fixed role columns + `shipment_parties` (the same 13-role vocabulary
  `screenShipmentById`, Epic 3, already screens). `GET /api/customers/:id/roles` now reads it
  directly — `PUT /api/customers/:id/roles` is gone, there's nothing to set. `customer_roles`
  itself is left in place, unused, per this codebase's standing no-schema-drop-migration
  precedent.
- **`GET /api/customers?role=` now accepts comma-separated multi-role values**, resolved against
  the same derived UNION, and the list response batch-attaches a `roles: string[]` to each row.
- **Considered and rejected: splitting customers from vendors into separate tables** — would
  reintroduce the duplicate-company-record problem CargoWise's unified Organization-with-role-
  flags model exists to avoid. Built a segmented view instead: `CUSTOMER_ROLE_CATEGORIES`
  (`src/tokens.js`, frontend-only) groups the 13 roles into Trading Customers (5) / Service
  Providers (8); `MdmCustomersPage`'s list gained an All/Trading Customers/Service Providers
  segmented control and a color-coded Roles column. The Profile tab's checkbox editor was deleted
  and replaced with the same read-only badge list.
- Two interactive HTML mockups (matching the app's real theme tokens) were built and walked
  through with the user before writing any code, per explicit request.
- Verified live via CDP against real data: switching to "Trading Customers" correctly narrowed
  18 customers to 9, excluding every customer whose only real usage is a Service Provider role.

## Recent changes (v0.59.1 "Lineage")
- **Fixed a real bug found live on SHP-XXGOJ1** (direct user report: "the container invoice does
  not include the VAT"): the generated freight invoice PDF (FR01/FR02, and the credit/debit note
  reversing one) completely omitted VAT — a $10,000 line with a real 19% VAT rate ($1,900)
  produced a signed PDF showing just $10,010 total. `ShipmentAccountingInvoicesPage.jsx`'s own
  in-app summary bar had been computing/showing VAT correctly the whole time; the gap was purely
  in the document actually generated and sent to the customer.
- `buildFreightInvoiceHtml`/`buildCreditDebitNoteHtml` (`src/utils/invoiceGenerator.js`) both now
  render a VAT column per charge line and a Subtotal/VAT/Total(incl. VAT) breakdown per currency
  — collapsing back to the original plain Total row for a currency group with no VAT on any
  line, so a shipment with `vat_rate=0` everywhere renders byte-identical to before this fix.
- Verified live: regenerated the real draft invoice on SHP-XXGOJ1 and confirmed the signed PDF
  now shows SUBTOTAL $10,010.00 / VAT $1,900.00 / TOTAL (incl. VAT) $11,910.00.

## Recent changes (v0.59.0 "Lineage")
- **Organization Model Enhancement, Epic 4: Customer Hierarchy & Named-Account Unification.**
  New nullable, self-referential `customers.parent_customer_id` (`ON DELETE SET NULL`, actually
  enforced since `foreign_keys=ON` is set globally) — a plain `ADD COLUMN`, no table rebuild
  needed since it's a brand new nullable column. New shared `resolveCustomerGroup(customerId)`
  (server.js) — walks to the root ancestor then every descendant, so a rollup gets the same
  group regardless of which member's id the caller started from. Deliberately read-side only —
  the 3 independent customer-pointer mechanisms (shipment fixed FKs, `shipment_parties`,
  `contracts.named_account_id`) keep writing plain denormalized `customer_id`/`customer_name`
  pairs exactly as before; this reads across them for reporting, doesn't unify the write path.
- New Parent Customer picker on the customer Profile tab (`CustomerCombobox`, unrestricted) with
  server-side cycle detection (rejects self-parenting and deeper A→B→A loops, which would
  otherwise make `resolveCustomerGroup`'s walk infinite).
- **`GET /api/margin/summary` gains a `byCustomer` breakdown** (grouped by each shipment's
  Principal, falling back to Consignee) with a `groupByParent=true` query param — the Dashboard
  Margin tab's new "Roll up by parent" toggle (off by default) remaps every line to its
  hierarchy's root customer before aggregating.
- Carrier Booking's "Client" field gains a small "Part of {parent}" caption when the Named
  Account customer has a parent — single-shipment context, not a rollup (nothing to aggregate
  on one shipment's own client display).
- New `tests/customer-hierarchy.test.js` (17 assertions) — full suite green (18 files), clean
  build. Verified live via CDP: Parent Customer resolves correctly, and the rollup toggle
  correctly collapses two customer rows into one combined row under the parent's name.

## Recent changes (v0.58.0 "Sentinel")
- **Organization Model Enhancement, Epic 3: Unified Compliance Screening** — the highest
  compliance-risk gap from the original CargoWise analysis: 9 of a shipment's 13 possible
  party-role slots were previously invisible to sanctions screening entirely.
- **`screenShipmentById`** (server.js) broadened from Shipper/Consignee/Principal only to all
  13: the 4 fixed columns (adding Notify Party) plus every `shipment_parties` row. Assigning/
  reassigning/removing an additional party now auto-triggers a re-screen (`routes/shipments.js`'s
  new `maybeRescreen` helper, reused across all 3 `shipment_parties` CRUD routes and the
  shipment `PUT` route, which also gained `notify_name` to its own re-screen-trigger check) —
  honoring the same don't-overwrite-a-compliance-officer's-override guard every path already used.
- **Customer-level and shipment-level screening now cross-reference.** `screenCustomer`
  (`routes/customers.js`) calls a new `rescreenShipmentsForCustomer` that immediately re-screens
  every shipment referencing that customer via any of its 13 role slots. This surfaced a real,
  deeper bug: shipment-level screening only checked each party's denormalized NAME copy — a
  customer rename updates `customers.company_name` but never touches any shipment's already-
  stored copy of the old name, so a pure name-match re-screen stayed permanently blind to the
  rename. Fixed by also corroborating each party's `customer_id` (where set) against
  `customer_screenings` directly, alongside the name match, not instead of it.
- After any sanctions list update (OFAC sync, scheduled auto-sync, or manual CSV import), a new
  `rescreenActiveShipments` sweep re-screens every not-Completed/Cancelled shipment.
- The existing `ComplianceModal` (already the app's one unified compliance view, reachable from
  every shipment sub-page via the persistent header) was extended, not replaced: Notify Party
  joins the 4-role Phase 1, and a new Phase 1b lists every assigned additional party with its
  live screening status.
- New `tests/customer-compliance-screening.test.js` (25 assertions, deliberately reusing a real
  already-synced sanctioned entity name rather than importing new sanctions data, which would
  destructively replace the live OFAC dataset) — full suite green (17 files), clean build.
  Verified live via CDP: a sanctioned Notify Party and a sanctioned Bank additional party both
  correctly show as HIT with real matched OFAC program details.

## Recent changes (v0.57.0 "Covenant")
- **Organization Model Enhancement, Epic 2: Credit Control.** New `credit_limit`/
  `credit_terms_days`/`credit_hold`/`credit_hold_reason` on `customers`, surfaced in the
  Profile tab's Billing section alongside Currency — ties directly into the already-shipped
  invoicing infrastructure (`generateInvoices`, `ShipmentAccountingInvoicesPage.jsx`) rather
  than needing a new page.
- **`credit_hold` is a hard block on generating a NEW invoice** for shipments where the held
  customer is the Shipper, Consignee, Principal, or the linked contract's Named Account —
  existing cost lines/documents stay fully visible and editable, only Generate Invoice/
  Generate Per-Container Invoices are blocked, via a modal naming exactly which party and why
  (no way to proceed from it — mirrors `CarrierBookingGateModal`'s forced-modal shape, but
  scoped to one action rather than the whole page).
- **New `GET /api/customers/:id/credit-status`** resolves outstanding AR by summing every
  CONFIRMED (non-voided) FR01/FR02 invoice on shipments where the customer is Principal or
  Consignee, resolving each invoice's real dollar total via `source_cost_line_ids` (the same
  field the v0.53.0 invoice-reversal feature introduced) with the identical live-container-
  scoped fallback for older invoices predating that column.
- **Over-limit is a soft warning only** (`resolveCreditGate`, `src/utils/invoiceGenerator.js`)
  — Cancel/Generate Anyway, never a hard block, per this epic's own explicit scope (a real hard
  block needs a proper AR-aging view this app doesn't have yet). Computed as *outstanding AR +
  the invoice about to be generated* against the limit, not outstanding AR alone — a real gap
  caught during CDP verification: checking only prior confirmed invoices would never catch the
  very first invoice that actually pushes a customer over their limit.
- New `tests/customer-credit-control.test.js` (28 assertions) — full suite green (16 files),
  clean build. Verified live via CDP: the blocking modal correctly names the held customer and
  reason and produces zero documents; clearing the hold and lowering the limit below an
  uninvoiced line's amount correctly shows the projected-total warning modal instead.

## Recent changes (v0.56.0 "Roster")
- **Organization Model Enhancement, Epic 1 of a 5-epic roadmap** drawn up from a direct
  CargoWise One gap analysis: CargoWise's Organization record carries its own role flags and
  multiple named contacts; this app's `customers` table had neither — a company was only ever
  "a shipper" or "a bank" by whichever shipment-level slot it was dropped into, and the only
  place to record a contact person was `CustomerCombobox`'s free-text Notes field.
- **New `customer_contacts` table** (name/title/email/phone/department, one `is_primary` per
  customer) — new **Contacts** tab on the Customers MDM page, mirrors the existing
  `customer_identifiers` CRUD pattern almost exactly (`routes/customers.js`).
- **New `customer_roles` table** tags a customer against `ALL_CUSTOMER_ROLES` — a new combined
  vocabulary (the 4 fixed shipment roles Shipper/Consignee/Notify Party/Principal, plus the
  existing 9 `ADDITIONAL_PARTY_ROLES` from Epic `TKT-5XFCAP`, both sides — server.js and
  `src/tokens.js` — keep their own copy, same split `ADDITIONAL_PARTY_ROLES` already used). A
  checkbox multi-select on the customer Profile tab saves each toggle immediately via its own
  endpoint (`PUT /api/customers/:id/roles`, full-set replace) rather than folding into the main
  Save Profile button, since roles live in a separate table.
- **`CustomerCombobox` gains an optional `roleFilter` prop**, threaded through to a new
  `GET /api/customers?role=` subquery filter — wired into `AdditionalPartiesPanel` (filtered by
  whichever role is being assigned) and `PartiesEditForm`'s Shipper/Consignee/Principal/Notify
  Party fields. Deliberately a **soft filter, never a hard block**: `CustomerPickerModal` shows a
  checkbox ("Only show customers eligible for {role}", defaults on) so an operator can always
  reach an unflagged customer by unchecking it — verified live via CDP, toggling it correctly
  reveals/hides a non-eligible customer in the same result list.
- New `tests/customer-contacts-roles.test.js` (28 assertions: contacts CRUD including the
  single-primary-per-customer invariant, roles get/set as a full-replace not a merge,
  invalid-role rejection, the role search filter, orphan-free cleanup on customer delete) — full
  suite green (15 files), clean build.
- **This is Epic 1 of a larger roadmap** — Epics 2-4 (not yet built): credit control (limit/
  terms/hold gating invoice generation), unified compliance screening across all 13 party-role
  slots (today only 3 of 13 are screened), customer hierarchy/rollup reporting. Epic 5 (a real
  Customer/Organization service extraction) is deliberately sequenced last, after the data model
  settles — a same-process second SQLite file was considered and rejected as the mechanism, since
  it achieves neither of the two real drivers raised for it (future shared-service consumption,
  data-compliance controls); both need a genuine separate service with its own datastore and API,
  not a file split.

## Recent changes (v0.55.1 "Transponder")
- **Direct design correction to v0.55.0's AIS feature**: the original design showed AIS-detected
  departure/arrival as a separate, always-visible ATD/ATA pair alongside ETD/ETA — corrected per
  direct feedback to instead update `etd`/`eta` **in place** on confirmation (an estimate
  becoming a known fact), matching how the Route Legs table is meant to read. New
  `shipment_legs.etd_source`/`eta_source` replace `atd`/`ata`/`atd_source`/`ata_source` as the
  write model (old columns left inert, not dropped — standing no-migration-cleanup precedent).
  The write guard changed from a blank-fill check (etd/eta are almost always already populated
  with an estimate, so that would never fire) to an **idempotent-confirmation** check
  (`source==='ais'` means already-confirmed, don't re-fire) — the first AIS confirmation
  legitimately overwrites the prior estimate, and a later manual correction legitimately
  overwrites an AIS-confirmed value right back, clearing the flag. A small ship-icon indicator
  on the ETD/ETA cells marks a confirmed value. `lib/ais-listener.js`, the leg CRUD routes,
  `routes/ais.js`'s open-legs query, and the Test Tools AIS Simulator were all reworked to
  match; `tests/ais-integration.test.js` rewritten around the corrected model (30 assertions).
- **Four unrelated live bugs found and fixed in the same feedback pass**: (1) the Route Legs
  Carrier column could visually overlap Movement By — a CSS flexbox `min-width:auto` gotcha
  (`CarrierCombobox`'s root div had no explicit `min-width`, so it refused to shrink below its
  selected chip's intrinsic width inside a fixed-width cell); fixed at the shared-component
  source (`minWidth:0`) plus `overflow:hidden` on the cell wrapper. (2) Header/row column
  misalignment — the locked/read-only leg row rendered a variable-width leading lock-icon
  column the header had no matching placeholder for, while the editable row rendered no leading
  column at all; fixed with one shared `LEG_LEAD_COL_W=40` constant reserved identically across
  the header and both row states. (3) The Sailing Search modal's apparent "duplicate" schedule
  entry was three compounding gaps, not real duplicate data: a stale pre-fix `transit_days=0` on
  an already-committed `source='search'` copy (backfill migration broadened beyond
  `source='generated'`), and `vesselImo` never carried through `catalogSailings()`'s results nor
  `POST .../schedules`' commit route (both fixed). (4) A module-level `LEG_TYPE_COLOR` object in
  `ShipmentFormPage.jsx` captured `T.accent`/`T.info`/`T.textMuted` once at import time — since
  `T`'s colors mutate in place on theme toggle rather than the object rebuilding, "Delivery" was
  permanently stuck in the dark theme's blue-gray `textMuted` even in light mode. Fixed by
  converting it to a function evaluated at render time.
- **Vessels MDM polish** (same session's earlier AIS vessel-import work): Flag cell always
  reserves two stacked lines regardless of whether a vessel has flag data (fixes inconsistent
  row heights); Actions column header right-aligned to match its button content; Flag badge's
  caption text gets the same 9px left inset `Badge.jsx`'s own padding gives the badge above it
  (fixes an optical, not layout, misalignment).
- Full `npm test` green (14 files), clean `vite build`. Verified live via CDP: the header/row
  alignment fix confirmed via a fresh screenshot (separator bars now land exactly on column
  boundaries); the separately-reported "remove leg doesn't unlink the schedule" issue was
  reproduced on a disposable clone of the real reference shipment's exact leg/schedule shape
  (not the real shipment itself) and worked correctly end-to-end — the cascade logic itself was
  not broken.

## Recent changes (v0.55.0 "Transponder")
- **AIS Integration (Epic `TKT-ZFO2OM`)**, following two spike tickets (`TKT-R7S25A`,
  `TKT-1Q59BF`) evaluating live AIS vessel-tracking data for (a) keeping the Vessels registry
  fresh — resolving unknown IMOs automatically and catching renames/reflags — and (b)
  auto-detecting a shipment's actual departure/arrival (`atd`/`ata`), previously manual-entry
  only. Provider comparison landed on **aisstream.io** as the default (free, WebSocket, no
  hardware) — AISHub was directly considered and rejected as the default since it requires
  operating physical AIS receiver hardware and streaming to them before granting API access, not
  a signup-and-get-a-key API. Settings stay provider-pluggable (new `ais_provider`/`ais_api_key`
  App Settings card, same pattern as `maersk_api_key`) so a client with their own AIS access can
  supply different configuration later.
- **New `lib/ais-listener.js`** — one persistent outbound WebSocket connection (the first
  persistent-outbound-connection precedent in this codebase) feeds two independent write
  behaviors from the same handler: `ShipStaticData` resolves/refreshes `vessels` (new `mmsi`/
  `ais_verified_at` columns; a differing name for a known IMO logs a `RENAMED` `entity_event`),
  `PositionReport` proposes `atd`/`ata` on a tracked SEA leg when nav-status/position near the
  leg's POL/POD indicates a real departure or arrival.
- **ATD/ATA lives on `shipment_legs`** (new `atd`/`ata`/`atd_source`/`ata_source` columns,
  `_source` is `'manual'|'ais'|''`), rolled up onto `shipments.atd`/`.ata` the same first-leg/
  last-leg bookend way `etd`/`eta` already are via `syncShipmentFromLegs` — **not**
  `shipment_schedules`, since tracing every write path found `shipment_schedules.vessel_imo`/
  `atd`/`ata` are only ever populated by the Schedule Generator's ownerless template rows, never
  the everyday Add Sailing flow, so matching against it on a real shipment would essentially
  never hit. The auto-fill is strictly non-destructive — structurally identical to the existing
  `autoCompleteMilestone` guard (only ever writes a still-blank field) — with a visible
  provenance flag so an AIS-detected value is never mistaken for a manual one (small ship-icon
  indicator on the Route Legs table, `ShipmentFormPage.jsx`'s `LEG_COLS`).
- **New Test Tools "AIS Simulator" tab** (mirrors the existing Message/Filing Simulator
  precedent) injects synthetic `ShipStaticData`/`PositionReport` messages through the exact same
  `ctx.ingestAisMessage` the live connection calls — no parallel "simulate an update" code path
  — making the whole feature verifiable end-to-end without a real aisstream.io API key.
- **Two real bugs caught during verification, both fixed**: (1) disconnecting a socket that
  hadn't finished connecting yet (e.g. toggling the feature off moments after enabling it)
  emitted an internal 'error' event that `removeAllListeners()` had just stripped the handler
  for, **crashing the entire Node process** — fixed by no longer removing listeners before
  `terminate()`. (2) the live listener's tracked-leg cache only refreshes every 60s (fine for a
  real feed pushing hundreds of msg/sec, not fine for a leg a developer just created moments ago
  via the simulator) — the simulator now force-refreshes it before injecting a position.
- New `tests/ais-integration.test.js` (30 assertions, added to `npm test`) — full suite green
  (11 files), clean build. Verified live end-to-end via the real simulator/API: unknown-IMO
  resolve, rename detection with no duplicate event on a re-observed unchanged name, ATD/ATA
  blank-fill with correct provenance and shipment-level rollup, and — the single most important
  case — a manually-set ATD surviving a subsequent AIS departure simulation untouched. Also
  confirmed live: the reconnect/backoff loop retries indefinitely on a bad key without ever
  taking the server down, and a settings toggle/key change applies immediately with no restart.

## Recent changes (v0.54.3 "Catalog")
- **A fourth live bug on the same feature**: transit time showed "0d" for a real 2-leg TSP
  catalog match with an 8-day door-to-door span. `POST /api/schedules` (the Schedule
  Generator's create route) hardcoded `transit_days` to the literal value `0` at insert time —
  never derived from the schedule's own etd/eta, unlike `mockSailings()`/`maerskSchedules()`,
  which both compute it correctly from real date math. Fixed by computing it as the
  whole-journey ETD→ETA span in days — this naturally folds in any transshipment hub dwell
  time between legs instead of undercounting it (a TSP with a multi-day layover at the hub is
  the full door-to-door span, not the sum of each leg's own transit). Added a one-time startup
  backfill for schedules already created with this bug (`source='generated'`, `transit_days`
  still 0, real etd/eta present) — safe to re-run.
- **Separately investigated a reported Route Legs table formatting inconsistency** between the
  Contracts & Schedules page and the shipment Edit form (both render the shared `LegsTable`
  component). Direct side-by-side comparison via automated browser testing found no actual
  discrepancy — both already render identically with no overlaps on a fresh shipment; a fixed
  footer briefly appeared to overlap a leg row in an early screenshot, but that turned out to be
  a Puppeteer `fullPage`-screenshot artifact (fixed-position elements can render at the wrong
  offset during full-page capture), not a real rendering bug — confirmed via a real,
  non-fullpage scrolled screenshot showing clean separation.

## Recent changes (v0.54.2 "Catalog")
- **A third live bug on the same feature**, reported right after v0.54.1 shipped: "having the
  data filled in the modal does not propagate anything to the main schedule gen page, generation
  is prevented." `generate()`'s validation in `TestToolsPage.jsx` only ever checked the top-level
  Vessel/Carrier/POL/POD fields, never `legRows` — so a TSP built entirely inside the Configure
  Legs modal (main form deliberately left blank) was wrongly blocked even though the backend's
  own `POST /api/schedules` derivation (`finalCarrier`/`finalVesselName`/`finalPol`/`finalPod`
  from leg 1/leg N) already fully supported this exact case. Fixed by making `generate()`'s
  validation read `legRows[0]`/`legRows[legRows.length-1]` whenever `legRows.length >= 2`,
  mirroring the backend's own effective-value logic rather than duplicating a narrower one.
  New `closeLegsModal()` mirrors leg 1's pol/carrier/vessel and leg N's pod back onto the main
  form's visible fields on Done (not the unrelated Clear action), so a modal-only TSP is visibly
  reflected afterward instead of looking like nothing happened.
- **New regression test** in `cypress/e2e/schedule-generator.cy.js` reproduces the exact scenario
  end-to-end. Along the way, hit a Cypress-only artifact worth remembering: since the main form is
  deliberately left blank in this scenario, its own (still-empty) Carrier search input stays in
  the DOM too, just visually hidden behind the modal overlay — an unscoped page-wide selector can
  grab that one by accident instead of the modal's own. Fixed via `.within()` scoping from the
  modal's own `<h2>`, same pattern already established elsewhere in this suite for `Modal.jsx`'s
  header/content nesting.
- **Verified independently via a direct CDP/Puppeteer script**, not Cypress — the Cypress binary
  would not launch in this session's sandboxed shell (`Cypress.exe: bad option: --smoke-test`),
  confirmed unrelated to this fix via a full cache-clear-and-reinstall. The script drove a real
  browser through the exact regression scenario end-to-end: the modal-built TSP correctly
  propagated onto the main form and a real schedule generated successfully.

## Recent changes (v0.54.1 "Catalog")
- **Two real bugs found live on v0.54.0, both direct user reports against a real shipment
  (SHP-W942AJ).** (1) `GET /api/schedules/search`'s new catalog query had no `is_mock` exclusion,
  so it resurrected old `shipment_schedules` rows saved back when Add Sailing always inserted a
  row for any picked sailing, including synthetic "DEMO ..." ones — confirmed live, 4 stale rows
  ("DEMO DULCIMER"/"DEMO CADENZA") were surfacing tagged `source:catalog` as if real. Fixed with
  `AND is_mock=0` on the catalog query. (2) The Configure Legs modal's Vessel field was a plain
  text input with zero connection to the real vessel registry, and there was no per-leg carrier
  at all — real TSP sailings routinely change carrier at a transshipment hub. Vessel column now
  reuses the existing `VesselCombobox` (real `/api/vessels/search` typeahead) with a compact
  selected-vessel chip; new `schedule_legs.carrier` column + a `CarrierCombobox` per row — the
  schedule's own top-level carrier now derives from leg 1's carrier when set, same fallback
  pattern already used for vessel/voyage/service. `tests/schedule-catalog.test.js` gained 7 new
  assertions (stale-mock-exclusion regression, per-leg carrier/vesselImo round-trip) — full suite
  green (13 files, 546 assertions), clean build. Verified live via CDP/Cypress.

## Recent changes (v0.54.0 "Catalog")
- **Schedule Generator (Test Tools) decoupled from shipments, direct request.** Previously `POST
  /api/schedules` required `initialShipmentIds` to be non-empty — `shipment_schedules.shipment_id`
  was `NOT NULL`, so a generated schedule literally couldn't exist without a shipment attached at
  creation time (plus a secondary manual link/unlink UI in the same tab). Generate is now a plain
  "create and store" action with no shipment picker at all, create-time or post-hoc.
- **Add Sailing search now checks the stored catalog first.** `GET /api/schedules/search`
  (`routes/system.js`) previously always synthesized either live Maersk results or fully
  synthetic "DEMO ..." sailings (`mockSailings()`) — the search and the catalog were two
  completely disconnected write paths into the same table. It now queries `shipment_schedules`
  for a match on POL, POD, and an ETD window (mirroring the existing `weeks` semantics), joins in
  any `schedule_legs` for TSP detail, and only falls back to live/demo data when nothing real
  matches. Picking a catalog result flows through the exact same commit path as any other
  sailing (`applySailingToLegs`, unchanged) — it just also stamps the new `template_id` column on
  the shipment's own freshly-created row for provenance.
- **New `template_id` self-referential column** (nullable, `ON DELETE SET NULL`) replaces the old
  shared-ownership model for the search-and-copy flow: a shipment picking a catalog template gets
  its own `shipment_schedules` row (same as always), with `template_id` recording which template
  it was copied from — not a link to a shared row. The old `schedule_shipment_links` table and its
  `POST`/`DELETE .../link...` routes are gone (no caller once manual linking left the UI); `GET
  /api/schedules/:id/usage` (replacing `linked-shipments`) derives "used by N shipments" from
  `template_id` matches instead.
- **A guarded, one-time table-rebuild migration** (`server.js`) makes `shipment_schedules.shipment_id`
  nullable — SQLite can't drop `NOT NULL` via `ALTER TABLE`, so this is a real create-copy-swap,
  gated by checking the column's own `notnull` flag first (idempotent, runs once). Accepted
  despite this codebase's usual aversion to that migration class (see v0.41.0's additive
  `carrier_booking_archive` workaround for a similar constraint) since the blast radius here is
  narrow — nothing else joins on the column expecting non-null, and the everyday Add Sailing save
  path is completely untouched by the migration (it keeps writing shipment-owned rows exactly as
  before; only the Generator's new ownerless rows exercise the null case).
- **Real TSP/multi-leg support in the Generator**, previously entirely absent from both the tool
  and the schema. A new "Configure Legs" modal — a leg-rows table styled after the existing Route
  Legs add/remove-row interaction (direct request, simpler than bespoke inline multi-field TSP
  controls) — builds a genuine multi-leg sailing, backed by a new `schedule_legs` child table
  (mirrors the existing `shipment_legs`/`contract_legs` multi-leg pattern: one row = direct
  sailing, 2+ rows = TSP). The parent row's own summary fields (pol/vessel/voyage/etd from the
  first leg, pod/eta from the last) are derived automatically, falling back to the main form's
  top-level fields when a leg's own value is blank — every existing consumer of a schedule
  (`ShipmentHeaderBar`'s Loop field, etc.) is unaffected.
- **New `demo_schedules_enabled` setting** (App Settings → API Controls → External APIs, default
  **on**) gates the synthetic mock fallback specifically — live carrier API results are untouched,
  since they're real, not demo. Defaulting on means sailing search and existing test coverage keep
  working with zero setup; an admin turns it off once real generated schedules exist in the
  catalog and synthetic "DEMO ..." placeholders are no longer wanted.
- **Gap found and fixed while writing tests**: with no owning shipment, the existing per-shipment
  `DELETE /api/shipments/:id/schedules/:scheduleId` route (scoped `WHERE shipment_id=?`) could
  never reach an ownerless template at all — there was no way to remove a generated schedule once
  created. Added a dedicated `DELETE /api/schedules/:id` route, plus a delete button in the
  now-read-only catalog browser.
- `tests/schedule-catalog.test.js` rewritten around the new contract (50 assertions: ownerless
  creation, TSP leg derivation and the single-leg-array-is-still-direct edge case, usage/template
  provenance, the old link routes returning 404, catalog-first search priority over live/demo,
  and the toggle's on/off behavior) — full suite green (13 files, 516 assertions), clean build.
  Verified live end-to-end via a temporary Cypress spec: built a real 2-leg TSP schedule through
  the Configure Legs modal, confirmed it in the read-only catalog browser, found it via Add
  Sailing search on a real shipment tagged "Catalog", picked it and confirmed both SEA legs were
  created correctly with the right POL/hub/POD chain and `template_id` provenance, and confirmed
  the Settings toggle renders checked by default.

## Recent changes (v0.53.0 "Voucher")
- **TKT-O4B0IB (Office-Level Email Distribution) verified already shipped, closed rather than rebuilt.** Cross-checking the Kanban pipeline against actual code found every piece of this epic's 3-story scope already live from earlier releases: per-office SMTP config (`office_mail_settings`, `lib/mailer.js`, `routes/office-mail.js`, `OfficeMailSettingsModal` in `OfficePage.jsx`), a test-send route, and the embedded compose-and-send-with-signed-PDF flow (`POST .../documents/:docId/send-email`, `SendDocumentEmailModal` in `App.jsx`) — all already covered by `tests/office-mail.test.js` (31 assertions, re-run and confirmed green as the actual verification step). Epic + 3 stories (`TKT-R7UZT5`, `TKT-B8K7ZL`, `TKT-LRZTEJ`) marked Done.
- **Invoice Reversal / Debit-Credit Note workflow (`TKT-DUADU3`)**, logged since v0.49.0 — SELL-side only, a direct scoping decision that also happens to be the only thing structurally possible: a generated FR01/FR02 invoice is already built exclusively from SELL cost lines (`generateInvoices()`), so reversing one can only ever reverse SELL lines. A new "↩ Reverse" action on a **confirmed** FR01/FR02 invoice (Invoice Entry page) does three things: creates negative-amount, already-`posted` adjusting SELL cost lines mirroring the original charge lines (`source: 'reversal'`, a new `CostLineRow` badge — a reversal is a final, already-recorded accounting event, not something needing a separate manual posting step afterward); marks the original invoice `status: 'voided'` (struck-through label + gray "Voided" pill, the Reverse action itself hidden once already reversed); and generates a new, dedicated `CN01` "Credit / Debit Note" `DOC_TYPES` entry — deliberately **not** a reuse of `FR02` ("Amendment" and "Reversal" are different documents with different accounting meaning) — linked back to the original via a new symmetric `shipment_documents.related_doc_id`.
- **Precise reversal scoping via a new `source_cost_line_ids` column**: `generateInvoices()` previously had no record of exactly which cost-line IDs a given FR01/FR02 was built from — it just re-filtered live SELL lines by `containerId` at generation time. Now every FR01/FR02 generation captures and persists that exact id list (JSON array), so a later reversal negates precisely the lines that were actually invoiced rather than re-deriving from whatever SELL lines happen to still exist. An invoice generated **before** this shipped (no value in the new column) falls back to a live container-scoped SELL-line filter — the same "no migration, old rows get a sensible fallback" precedent this codebase uses throughout (VGM/CY cutoff fields, sequence floor, etc.).
- **New `POST /api/shipments/:shipmentId/documents/:docId/reverse`** (`routes/shipment-ops.js`, gated `admin`/`operator` — same tier as the cost-line `postGate`, since this creates locked financial records and voids a confirmed invoice) does the cost-line creation + original-doc voiding; `PATCH /api/documents/:docId` gained a `voided` status value and an independent `relatedDocId` field. The `CN01` document itself is built and uploaded **client-side** (`ShipmentAccountingInvoicesPage.jsx`'s new `handleReverse`, chaining `reverse` → `buildCreditDebitNoteHtml` → `documents.generate` → two `documents.patch` calls to complete the symmetric link) — matching this codebase's established client-builds-HTML/server-signs-and-stores split for every other generated document, not a new pattern.
- New `tests/invoice-reversal.test.js` (20 assertions: full reverse flow, draft/non-invoice/already-voided rejection paths, the `source_cost_line_ids` fallback) added to the `npm test` chain — full suite green, clean `vite build`. Verified live end-to-end via a temporary Cypress spec: generated and confirmed a real invoice, reversed it, confirmed the voided styling, the new `CN01` row with its "Reverses FR01-..." caption, and the negative `Reversal`-tagged posted cost line, all in the real UI.
- `TKT-DUADU3` marked Done.

## Recent changes (v0.52.0 "Manifest")
- **Completes epic `TKT-OYQFMB` (CargoWise-Aligned Carrier Booking Requirements)** — the
  outbound `POST /api/shipments/:id/edi-messages/booking-request` payload (`routes/edi.js`)
  was thin relative to what CargoWise/UN-EDIFACT IFTMBF actually expect, even though most of
  the missing data already existed on the `shipments` row this route already loads. Two of
  five child tickets shipped earlier (`TKT-0H9TSP` equipment summary, v0.39.0; `contractRef`/
  `rateSnapshotId`, v0.41.0) — this ships the remaining four (`TKT-5UNMUD`, `TKT-O57N94`,
  `TKT-U7T2QU`, `TKT-LAK8P4`), all in the exact same object literal.
- **New payload fields** (one-line additions, all pre-existing `shipments` columns): `vesselImo`,
  `cargoReadyDate`, `shipperName`/`consigneeName`/`notifyName`, `commodityCode`,
  `placeOfReceipt`/`placeOfDelivery` — null when unset, matching the existing
  `vessel`/`voyage`/`etd` convention.
- **New `dgCargo` DG declaration** — same size+type grouping the equipment summary already
  uses, plus IMDG class, sourced from **container-level** `is_dg`/`dg_class` only (consistent
  with every other DG signal in the app — the `ShipmentHeaderBar` DG badge, the
  `ShipmentContainersPage` contract-conflict chip — deliberately not also reaching into
  `container_packages`' independent, unsynced pack-level DG flags; that's a separately-scoped
  gap, not fixed here). **Corrected the ticket's own stated precedent along the way**: it said
  to mirror "ComplianceModal" for a DG warning — verified directly that's actually the
  OFAC/sanctions-screening modal, unrelated to DG. Used the real closer precedent instead
  (`ShipmentContainersPage.jsx`'s inline DG-conflict warning chip). Also reframed "warn if no
  DG declaration is included" — once this ships, `dgCargo` is **always** included automatically
  (same as `equipment` always is, never conditionally), so there's no real on/off state to gate.
  `ShipmentCarrierBookingDetailsPage.jsx` now shows a plain awareness chip ("N container(s)
  with DG cargo will be declared to the carrier") instead of a fabricated missing-declaration
  warning.
- **New booking-to-B/L traceability**: `carrier_bookings.bl_document_id` (nullable FK to
  `shipment_documents`) + `PATCH /api/shipments/:id/carrier-booking/link-bl-document`. Confirmed
  `shipments.bl_number` is free-text with zero connection to any generated document, and a
  shipment can have multiple `BL01` document rows (drafts, amendments) with no "current" flag —
  linking needs a real pick-one UI, not an auto-link. New "Link B/L Document" picker on
  `ShipmentCarrierBookingReviewPage.jsx`; the linked filename (with a download link) surfaces in
  `CarrierBookingsTable.jsx`'s shared expanded-detail view, visible from both Details and Review
  since that component is already shared between them.
- `tests/carrier-booking.test.js` gained 30 new assertions (129 → 158) covering all four
  tickets — including a real bug caught in the **test itself**, not the route: a wrong-shipment
  link attempt correctly returns 404 ("not found in this scope"), the test had wrongly asserted
  400 (that code is reserved for a right-shipment-wrong-doc-type rejection). Full suite green
  (797 assertions across 12 files), clean build.
- Epic `TKT-OYQFMB` and its 5 child tickets (`TKT-0H9TSP`, `TKT-5UNMUD`, `TKT-O57N94`,
  `TKT-U7T2QU`, `TKT-LAK8P4`) marked Done.

## Recent changes (v0.51.0 "Signet")
- **Signed PDF Document Generation (`TKT-YOFYFZ`)** — prerequisite for the coming Office-Level Email Distribution epic (`TKT-O4B0IB`), and valuable standalone. Every generated document (Bill of Lading, Commercial Invoice, Packing List, loading/service docs, freight invoices, ...) was built as an HTML string entirely **client-side** and uploaded as-is (`mimeType: "text/html"`) — no proof a file actually came from CargoDesk beyond trusting the filename.
- **Document generation now happens server-side**: `lib/pdf-signing.js` (new) renders the same client-built HTML string to a PDF via `puppeteer-core` driving a real installed browser (`executablePath` resolved via `PDF_BROWSER_PATH` env var first, then an OS-appropriate fallback list — never a hardcoded dev-machine path), then signs it with a genuine, tamper-evident **CAdES-detached CMS/PKCS#7 signature** (`node-forge` for the self-signed cert/keypair, `@signpdf` + `pdf-lib` for the actual signing). Realistic ceiling for a self-signed cert is basic B-B (not PAdES-LT, which needs OCSP/CRL/timestamp infra tied to a real CA) — shows as valid-but-untrusted-issuer in a reader's own signature panel, the accepted tradeoff.
- **New `org_signing_certs` table** holds the signing key — deliberately **not** `app_settings`, which `GET /api/settings` already returns in full plaintext to any authenticated user (confirmed: that's how `ai_api_key` leaks today). Bootstrapped once at server startup (same IIFE idiom as `seedAdmin`); only one `active` row at a time.
- **`verifySignedPdf` (new, in `lib/pdf-signing.js`)**: `node-forge`'s own `pkcs7` module can *build* CMS signatures but throws `"PKCS#7 signature verification not yet implemented"` on verify — confirmed directly, not assumed. Reimplements the two checks a real verifier does: the RSA signature over the DER-serialized `authenticatedAttributes` SET (re-tagged from the storage `[0] IMPLICIT` wrapper per RFC 2315, mirroring forge's own `sign()` internals in reverse), and that SET's `messageDigest` attribute matching a fresh SHA-256 of the actual signed byte range (`@signpdf/utils`'s `extractSignature`) — the second is what actually proves tamper-evidence; the signature itself stays "valid" for the original attributes even after the content changes.
- **New additive route** `POST /api/shipments/:id/documents/generate` (`routes/shipment-ops.js`) — the existing plain `POST .../documents` upload route is untouched, still used by the 3 raw-file-attachment call sites (`App.jsx` `handleUpload`, `GenericServicePage.jsx`, `LoadingServicePage.jsx`), which are **intentionally never signed** — signing a file CargoDesk didn't author would misrepresent who generated it.
- All **4 real HTML-generation call sites** switched to `api.documents.generate` (new `src/api.js` method): `App.jsx`'s `GenerateDocumentModal.handlePreview` (all `DOC_TYPES`), `LoadingServicePage.jsx`, `GenericServicePage.jsx`, `invoiceGenerator.js`'s `upload` closure. Generated filenames now end `.pdf` instead of `.html` (server does the swap); already-stored `.html` documents are left alone, no retroactive reprocessing.
- **Fixed stale UI copy** found in the process: `GenerateDocumentModal` still said *"Opens in a new window — use your browser's Print dialog to save as PDF"* and had a "Preview / Print →" button — both leftover from the old client-side-only flow. Now: *"Generates a digitally signed PDF and saves it to Documents"* / "Generate →".
- New `tests/document-signing.test.js` (16 assertions: generation, `.html`→`.pdf` filename swap, download, full signature verification including a real tamper test — flip one byte in the signed content, confirm `integrity` flips from `true` to `false` — and confirms the plain upload route is unaffected). Full suite green. Verified live via CDP end-to-end: generated a real Bill of Lading through the actual UI, downloaded it through the real endpoint, and independently verified its signature — genuinely valid, and genuinely broken by tampering.
- New dependencies: `puppeteer-core`, `node-forge` (pinned `>=1.4.0` — real disclosed CVEs in ≤1.3.1), `pdf-lib`, `@signpdf/signpdf` + `@signpdf/signer-p12` + `@signpdf/placeholder-pdf-lib` + `@signpdf/utils`.
- Two real pre-existing bugs found and fixed live before this epic (user-reported, unrelated to signing): **(1)** the New Shipment draft form's SEA leg row never visually updated after "Apply sailing to SEA leg" — `LegsTable`'s internal `legs` state only synced from the `draftLegs` prop once at mount, so an external mutation (Apply Sailing, the contract-driven bulk carrier-code sync) never reached the table's render state; fixed by adding `draftLegs` to the sync effect's own dependencies. **(2)** the Schedules tab flashed "No legs yet" instead of a loading spinner while its initial fetch was in flight; `LegsTable` had no distinct loading state — added one. See v0.50.1/v0.50.2 below.
- Also found (not fixed — out of scope, flagged only): two harmless **dead-code duplicates** in `server.js` — an old inline `/api/shipments/:id/events` handler (line ~2930, bare-array shape) shadowed by the real one in `routes/shipments.js` (paginated `{results,...}` shape, actually reachable), and similarly for the old inline `/api/shipments/:id/documents` / `/api/documents/:docId/download` handlers (shadowed by `routes/shipment-ops.js`'s versions). Neither executes; both are leftover from when these routes were extracted into dedicated route files.
- Epic `TKT-YOFYFZ` marked Done. Logged, not yet started: `TKT-O4B0IB` Office-Level Email Distribution (per-office SMTP config, embedded compose-and-send with the now-signed PDF auto-attached) — explicitly depends on this epic, 3 stories already logged (`TKT-R7UZT5`, `TKT-B8K7ZL`, `TKT-LRZTEJ`).

## Recent changes (v0.50.2 "Declaration")
- Fixed a real gap found live while testing the New Shipment form: the Schedules tab's Route Legs table had no distinct loading state — while its initial `GET .../legs` fetch was in flight, it showed the exact same "No legs yet — add one below." placeholder as a genuinely empty shipment. Added a `loading` state gated on that fetch, rendering the existing `Spinner` component. Verified via CDP with the network throttled: spinner shows correctly, no empty-state flash.

## Recent changes (v0.50.1 "Declaration")
- Fixed a real bug found live while testing the New Shipment form, direct user report: after picking a sailing and clicking "Apply sailing to SEA leg", the toast reported success but the SEA leg row never visually updated. `LegsTable` (`ShipmentFormPage.jsx`) keeps its own internal `legs` state for rendering, only synced from the `draftLegs` prop once at mount (effect keyed on `shipmentId`, which never changes during draft creation) — any external draft mutation updated the parent's `draftLegs` but never reached the table's own render state. Fixed by adding `draftLegs` to the sync effect's own dependencies (safe from feedback loops — the table's own edits pass the same array reference back down, which the effect correctly ignores).

## Recent changes (v0.50.0 "Declaration")
- **Epic 3 of the FCL-completeness roadmap — and its final epic: Customs & Regulatory Filing (`TKT-XW6TQK`)**, completing the sequence started with Party/Organization Model (v0.48.0) and Structured Commodity/Cargo Line Items (v0.49.0). Previously `CD01` "Customs Declaration" was a static generated document — no filing entity, status, or confirmation-number tracking existed anywhere; it was paperwork, not a filing.
- **New `customs_filings` table** mirrors `carrier_bookings`/`routes/edi.js` closely, minus the archive/supersede machinery — not needed here, since a shipment can independently need one AES/EEI export filing and one ISF/AMS import filing (two things that coexist, not something a carrier change supersedes). `UNIQUE(shipmentId, filingType)`, not `UNIQUE(shipmentId)` alone, lets both live as independent rows. **Reuses the existing `edi_messages` table** for submission/response messages rather than a new one — every row this epic inserts sets `correlation_id = filing.id` so two filings sharing one physical table still get independently filterable threads; `EdiMessageList.jsx` works unchanged for the new thread type (one additive `EDI_STATUS_COLOR` key, `accepted`).
- **SCOPE IS EXPLICITLY SIMULATED/MOCK ONLY** — no real government EDI integration, matching the carrier-booking Test Tools precedent exactly; a direct scope decision made up front and not revisited.
- **New Customs Filing page** (Details/Review tabs, nested in the shipment sidebar's "Booking & Routing" group next to Carrier Booking) renders **two side-by-side cards** — AES/EEI (Export) and ISF/AMS (Import), not a type-switcher, since a shipment may only ever need one. Each card sources its broker from the Epic 1 `shipment_parties` data and its cargo rollup from the Epic 2 `container_packages` value data. **Nav-gated** (`CustomsFilingGateModal.jsx`, mirrors `CarrierBookingGateModal.jsx`'s exact blocking pattern — `hideClose`, no dismiss path) until the shipment has at least one Customs Broker role assigned **and** one priced cargo line; each card's own "Create Filing" button additionally requires *that card's own* specific broker role (disabled + inline hint otherwise).
- **Lifecycle**: Draft (explicit "Create Filing" — deliberately no auto-materialization the way `ensureBookingCreated` auto-creates carrier bookings, since a shipment may only ever need one filing type and auto-creating both the instant preconditions are met would be presumptuous) → Filed (Submit action on the Details card, generates a `filing_reference`) → Accepted/Rejected (Test Tools' new **"Filing Simulator"** tab, mirroring the Message Simulator's exact shape — pick a Filed item, Accept with an optional confirmation number or Reject with an optional reason). A Rejected filing can **Reset to Draft** on the Review card for resubmission, generating a genuinely new reference on the next Submit (not reusing the rejected one).
- New `tests/customs-filing.test.js` (39 assertions: full Draft→Filed→Accepted/Rejected lifecycle, duplicate-filing-type rejection, two filing types coexisting independently on one shipment, reset-then-resubmit produces a new reference, 409s on every invalid status transition, cross-shipment listing) — full suite green, zero regressions. Verified live via CDP end-to-end, twice: once through Draft→Filed→Accepted with a real confirmation number correctly displayed on the Review tab, once through Draft→Filed→Rejected→Reset with a custom rejection reason, confirming the gate itself blocks/unblocks correctly as broker/cargo preconditions change.
- Epic `TKT-XW6TQK` and its 3 stories (`TKT-QRNGK9`, `TKT-AMXWYL`, `TKT-F109XI`) marked Done — this completes the full FCL-completeness roadmap (Epics 1-3, v0.48.0 → v0.50.0).

## Recent changes (v0.49.0 "Appraisal")
- **Epic 2 of the FCL-completeness roadmap: Structured Commodity / Cargo Line Items (`TKT-P3ASH1`)**, second of the 3-epic sequence (Party model → Cargo line items → Customs filing). Cargo detail was container-level only — one HS code + free-text description per container, plus the v0.46.0/v0.47.0 pack-tree with no value/currency/per-item HS code. Confirmed via direct read: `buildCommercialInvoiceHtml` rendered one row per container with `Declared Value` **hardcoded to a literal em-dash** — no real value anywhere in that document, just a placeholder.
- **`container_packages` gains `unit_value`/`currency`/`hs_code`** (a per-item override of the container's own HS code — blank means inherit) **and a write-time-precomputed `unit_value_usd`** — same `amount_usd`-at-write-time idiom already used for `contract_rates` (`saveRates`/`toUsd`), so the cargo value rollup and generated documents are pure sums over already-USD numbers, no live FX call at read time. `unit_value` stays `NULL` (not `0`) when nothing's entered — "$0" and "not priced yet" stay distinguishable. New shared `CURRENCIES` list (`src/tokens.js`).
- **`PackageDetailForm`** (`ContainerPackagesPanel.jsx`) gains Unit Value / Currency / HS Code fields — HS Code placeholder shows the container's own code (`"Container default: 8471.30"`) when left blank.
- **Cargo value rollup** (sum of `quantity × unitValueUsd`, same any-depth flattening the shipped Description of Goods rollup already uses) surfaces two places: a badge next to "Description of Goods" on the Cargo page, and a new **"Cargo Value"** field on the persistent `ShipmentHeaderBar` (visible on every sub-page).
- **Commercial Invoice (CI01/CI02) and Packing List (PL01) now render one row per pack item** (any depth, real Declared Value, real grand total) when a container has a pack-tree breakdown — falling back to today's exact single-row-per-container output when it doesn't (verified byte-identical on a container with zero pack items in the same shipment).
- **Bug found and fixed during CDP verification**: `ShipmentHeaderBar` is mounted once in `App.jsx` and never remounts on navigation, so its Cargo Value fetch only ever fired once at mount and never noticed a pack item being priced afterward on an already-known container (adding an item live left the header stuck showing "—" until a hard reload). New `src/cargoValueBus.js` (same pub-sub shape as `servicesBus.js`) lets `ShipmentContainersPage` signal the header to refetch immediately after every package save/delete.
- `tests/container-packages.test.js` extended with 11 new assertions (value/currency/HS round-trip, null-not-zero when unpriced, clearing a value back to blank, negative-value rejection) — 46 total, full suite green, zero regressions. Verified live via CDP end-to-end: added a priced item with an HS override, confirmed the container badge and the header's Cargo Value field both update immediately (the exact bug above, confirmed fixed), generated a real Commercial Invoice and Packing List and confirmed real per-line rows plus the byte-identical fallback row for an untouched container on the same shipment.
- Epic `TKT-P3ASH1` and its 3 stories (`TKT-PV5P5L`, `TKT-NSTDKF`, `TKT-LUNODU`) marked Done. Also logged (not yet scoped into a version): `TKT-DUADU3` invoice reversal/debit note workflow, `TKT-SLIRP9` document distribution channels (email/EDI/API) — both captured from a direct request, deliberately left unversioned pending prioritization.

## Recent changes (v0.48.0 "Muster")
- **Epic 1 of the FCL-completeness roadmap: Flexible Party / Organization Model (`TKT-5XFCAP`)**, first of a 3-epic sequence (Party model → Structured Commodity/Cargo Line Items → Customs & Regulatory Filing), per direct prioritization. A shipment previously had exactly 4 hardcoded party-role columns (`shipper_id/name`, `consignee_id/name`, `notify_id/name`, `principal_id/name`) — no way to record a Forwarder, Customs Broker, Trucker, Bank, Insurance Provider, or Agent without adding a new column per role. New `shipment_parties` table (`role`, `customer_id`, `customer_name`, `UNIQUE(shipment_id, role)`) adds a generic, extensible mechanism **alongside** the existing 4 (untouched — high blast radius, not broken, not in scope).
- **Fixed, curated role list** (`ADDITIONAL_PARTY_ROLES` — two copies, `src/tokens.js` + `server.js`, same split as `BOOKABLE_CARRIERS` since frontend/backend don't share a module): Forwarder, Customs Broker (Export), Customs Broker (Import), Trucker (Pre-carriage), Trucker (On-carriage), Also Notify Party, Bank, Insurance Provider, Agent. Customs Broker is deliberately split Export/Import — each shipment can only hold one party per role, and the two are routinely handled by different brokers; also a direct setup for the upcoming Customs & Regulatory Filing epic.
- **Backend**: `GET/POST/PUT/DELETE` on `/api/shipments/:id/parties` and `/api/shipment-parties/:id` (`routes/shipments.js`), mirroring the existing `container_packages` CRUD pattern exactly — the `UNIQUE(shipment_id, role)` constraint is enforced server-side (`isUniqueViolation`), not just filtered out of the picker UI client-side.
- **New `AdditionalPartiesPanel.jsx`** (`src/components/shared/`), rendered below the existing 4-card `PartiesOfficesPanel` on the Parties & Offices page — a dashed "＋ Add Party" affordance reveals a role picker (limited to unassigned roles) + `CustomerCombobox`, each row gets inline reassign (✎) and remove (×). Follows `ContainerEventsPanel.jsx`'s idiom (a variable-length list with add/remove per row) rather than either of the two existing party sub-patterns on that page — a fixed-set modal doesn't fit a variable-length list, and a bare inline `<select>` can't search customers.
- **Document surfacing is additive-only** — every touch point falls back to today's exact behavior when no matching role is assigned: **Insurance Certificate (IC01)** now prefers the assigned Insurance Provider over the Shipper for "Assured / Insured Party"; **Customs Declaration (CD01)** surfaces Customs Broker (Export)/(Import) as conditional detail rows; **Pickup/Delivery Plans (PU01/DL01)** surface the matching Trucker party (`buildLoadingPlanHtml`, gated on `planLabel` so Loading/Unloading Plans render byte-identical to before). `GenerateDocumentModal.handlePreview` (`App.jsx`) and `LoadingServicePage.jsx`'s own generate action both now fetch `api.shipmentParties.list()` unconditionally alongside their existing shipper/consignee fetches.
- New `tests/shipment-parties.test.js` (20 assertions, added to `npm test`): create/list, invalid-role rejection, duplicate-role rejection enforced server-side (not just client-side), reassign, delete-then-recreate-the-same-role, 404s on bogus ids. Full suite green with zero regressions. Verified live via CDP end-to-end on a real shipment: added an Insurance Provider party, confirmed it survives a full page reload, reassigned a second (Agent) party to a different customer, removed it, then generated a real Insurance Certificate through the Documents UI and confirmed it shows the assigned Insurance Provider instead of falling back to the Shipper.

## Recent changes (v0.47.2 "Consignment")
- **Fixed a real gap in `ServicesPanel.jsx`** (Overview page's Export/Import Services dashboard), direct user report with a screenshot: once a service (VGM, Pickup, Loading, ...) was requested, there was no way to add or change its vendor/office afterward — `ServiceRow` only ever offered Confirm/Complete, Cancel, and Delete. Since the Office picker in the Request Service form is optional, a service left blank at request time (very common — "No vendor set" shown in the row) stayed that way forever with no path to fix it. The backend (`PATCH /api/shipments/:shipmentId/services/:id`, `routes/shipment-ops.js`) already supported updating `vendorId`/`vendorName`/`officeId`/`notes` generically — this was purely a missing frontend entry point. Added an Edit (pencil) button to every service row that reopens `ServiceForm` (previously create-only) now also in an edit mode — accepts an `init` prop, pre-fills every field from the existing service (including falling back to the "Other" option + prefilling the specify-service field if the saved `serviceType` is a free-text value not in the current dropdown list), title/save button read "Edit ... Service"/"Save Changes", and saves via `api.services.update` instead of `create`. Verified live via CDP: edited a VGM service showing "No vendor set", picked the Rotterdam office, saved, confirmed it persisted via the API.

## Recent changes (v0.47.1 "Consignment")
- **Fixed a real layout bug on the redesigned Containers page**, direct user report: "we're missing the buttons and controls at the bottom of the page, outside of the table container." The two-panel tree+detail box (`ShipmentContainersPage.jsx`) had a fixed `height: 560` with the right detail panel getting its own `overflowY: auto` — `ContainerForm`'s own Save/Cancel buttons and the Description of Goods section's "+ Add Package" button sat at the *end* of that panel's content, so they were buried inside a small nested scroll box rather than reachable by the page's own scroll. Fixed: the outer two-panel box no longer has a fixed height; only the left tree gets a capped `maxHeight: 640` with its own internal scroll (for the many-containers edge case), while the right panel has no scroll of its own and just flows naturally in the page, matching how every other page in the app already behaves. Verified live via CDP — scrolling the actual page (not a nested box) now reaches Cancel/Update Container and + Add Package correctly.

## Recent changes (v0.47.0 "Consignment")
- **Cargo Manifest & Container Details Redesign (TKT-OTKNJN)**, from a user-drawn concept sketch (containers as a tree fanning out into pallets, a detail panel with Marks & Nos. and Description of Goods). `ShipmentContainersPage.jsx` rebuilt from a flat container table + a separate "Cargo Manifest" modal-per-container into one page: left tree spans every container in the shipment as root nodes, fanning out into each one's typed pack breakdown (`container_packages`, however many pallets/cartons the operator configures — not fixed to one); right panel shows either the full `ContainerForm` (container selected) or the pack detail form (pallet/carton selected). `ContainerPackagesPanel.jsx` was trimmed down to just its reusable building blocks (`NavRow`, `PackageDetailForm`, both now named exports) — its old single-container tree/default-export component is gone, absorbed into the new page's own multi-container tree.
- **Marks & Nos.** — a real packing-list/BOL field that never existed on `containers` (new `marks_and_numbers` column) — added to `ContainerForm`'s Cargo Details section, next to Cargo Description.
- **Description of Goods** is *not* a new field — it's a read-only rollup of the selected container's own pack items (`container_packages.description`, already meant "what's on/in this pack" per v0.46.0), shown as "Item 1", "Item 2", ... on the container's detail panel so the full manifest reads at a glance without drilling into the tree. A "+ Add Package" button there starts a new root pack item under that container.
- **DG classification extended from the container level down to the individual pack item** (`TKT-9VAD6R`) — `container_packages` gains `is_dg`/`dg_class` (mirrors the container's own fields exactly), surfaced in `PackageDetailForm` as a DG toggle + IMDG class picker (same `IMDG_CLASSES` list, same `BtnToggle` pattern as `ContainerForm`'s own DG section) and a small red "DG" badge in the tree row. A single DG pallet inside an otherwise clean container no longer forces the whole container to be flagged.
- **DG Compliance Address** (`TKT-DPLQTV`) — one reusable org-wide emergency-contact/compliance record (confirmed: FCL means one is enough, no per-office variant), plain `app_settings` keys (`dg_compliance_contact_name/phone/email/address`). New **Compliance** tab in Application Settings (`AppSettingsPage.jsx`, `TABS_BASE`), mirrors `SecuritySettingsPanel`'s exact shape. Pulled onto the DG01 Dangerous Goods Declaration's emergency-contact line (`buildDGDeclHtml`, `App.jsx`) in place of a hand-filled blank — falls back to the old generic CHEMTREC/CANUTEC text if the org hasn't filled in its own address yet. _(Status 2026-10-29: superseded — the emergency contact is now the shipper's own, on its customer profile, with no fallback; the `dg_compliance_*` keys are retired. ARCHITECTURE.md §8.44.)_
- `tests/container-packages.test.js` extended with `marksAndNumbers`, `isDg`/`dgClass`, and `dg_compliance_*` settings round-trips (12 new assertions, 35 total in that file). Verified live via CDP: added a Pallet flagged DG Class 3 through the real unified tree, confirmed the DG badge + Description of Goods rollup, confirmed the Compliance settings tab saves and persists across reload.
- Epic `TKT-OTKNJN` and its Stories (`TKT-PI01TZ`, `TKT-9VAD6R`, `TKT-DPLQTV`) — logged in the app's own Kanban ahead of this work, per direct request — marked Done now that it's shipped.

## Recent changes (v0.46.1 "Stowage")
- **Three linked bugs, all reported live on SHP-JFULNY while a schedule was already assigned to it.** (1) **A freshly-added leg ("+ Add leg") was immediately locked/uneditable** — it defaults to `legType: "SEA"` (`ShipmentFormPage.jsx`'s `addLeg`), and `LegsTable` locked *any* leg typed SEA once a schedule existed (`locked={lockedSeaLegs && leg.legType === "SEA"}`), not just the schedule's own leg — so a brand new leg's Leg Type dropdown was disabled the instant it was created, and could never be switched to Pick-up/Delivery. Fixed: a SEA leg is only locked once it actually carries real vessel/voyage data (populated by `applySailingToLegs`) — `locked={lockedSeaLegs && leg.legType === "SEA" && !!(leg.vessel || leg.voyage)}`, same refinement applied to the confirm-remove modal's `isCascade` check.
- (2) **Removing that stuck, unconfigured leg cascaded into wiping the ENTIRE real schedule.** `ShipmentSchedulesPage.jsx`'s `handleLegsChange` compared raw SEA-leg *counts* before/after (`prevSeaLegCountRef`) — it couldn't tell a schedule-linked leg (real vessel/voyage) from a brand new blank one, so removing either tripped the same "unlink the schedule" cascade. Fixed: now tracks the actual leg *ids* that carry schedule data (`prevScheduledLegIdsRef`, a `Set`) and only cascades when one of those specific ids disappears — adding/removing an unrelated blank leg no longer touches the real schedule.
- (3) **Once a schedule really is unlinked, the header kept showing the stale vessel/ETD/routing forever**, for two independent reasons, both fixed: `syncShipmentFromLegs` (`server.js`) returned early (`if (!legs.length) return;`) when 0 legs remained, leaving the shipment row's `etd`/`eta`/`vessel`/`vessel_imo`/`voyage`/`routing_term` exactly as they were before every leg was removed — now clears them (`pol`/`pod`/`carrier_code` are left untouched, since those are shipment-level fields set independently at creation, not purely leg-derived). Separately, neither cascade path in `ShipmentSchedulesPage.jsx` ever called `onRefresh()` afterward — even with the backend now correctly cleared, the already-rendered `shipment` prop stayed stale until an unrelated reload. Both cascade sites now `await onRefresh?.()`. (Caught and fixed a related self-inflicted bug during this same pass: the `handleLegsChange` ref rename left one stale reference to the old `prevSeaLegCountRef` name in the `ContractAssignModal` carrier-change cascade, which would have thrown at runtime — renamed consistently.)
- **Carrier Booking stayed fully accessible with no schedule attached** — `ShipmentCarrierBookingPage.jsx`'s gate only ever checked "does a `carrier_bookings` row exist" (`booking === null`), which is correct for the create-time gate but was never re-checked afterward: a booking created while a schedule existed stayed permanently visible even after that schedule was later removed (deliberately, or via bug 2 above). Broadened per direct decision ("block entirely, with a message") to `if (booking === null || !hasSchedule)` — `hasSchedule` (same broadened SEA-leg-with-etd definition `ensureBookingCreated` uses server-side) is now re-evaluated on every render, not just once at booking-creation time.
- New `cypress/e2e/schedule-leg-cascade.cy.js` covers all three bugs end-to-end in a single spec, per direct request ("a dedicated test that would basically verify all 3 issues in one go") — add a leg while scheduled → assert it's editable → remove it → assert the real schedule survives → remove the real schedule leg → assert it correctly cascades, the header clears, and Carrier Booking is now gated. Also verified live via CDP against a real shipment scenario. (Note: the Cypress binary itself would not launch in this session's sandboxed environment even after a clean reinstall — `Cypress.exe: bad option: --smoke-test`, consistent with the sandbox rather than the spec; the spec is real, committed regression coverage for a normal environment/CI.)
- Also logged in the app's own Kanban (direct request): Epic `TKT-OTKNJN` "Cargo Manifest & Container Details Redesign" (scoping the next unified Containers+Cargo-Manifest page, per-pallet DG classification, and a DG compliance address setting — not yet implemented) with Stories `TKT-PI01TZ`/`TKT-9VAD6R`/`TKT-DPLQTV`, plus a retroactive Story `TKT-26C70U` under the existing `TKT-A5LUPD` epic for the v0.46.0 pack-types work.

## Recent changes (v0.46.0 "Stowage")
- **Container cargo manifest now supports a typed pack hierarchy**, direct request: "let's improve the cargo details by allowing the users to configure the details to deeper level where it can add for example pallets, and add boxes to the pallets... a container that loads 4 different pallets, 2 are topped with boxes, 1 is with metal sheets, and 1 is with bottles." The existing `container_packages` feature (arbitrary-depth self-referencing tree, TKT-EMFIBR) already handled the nesting but only via a free-text `description` field — no real "this node is a Pallet vs a Carton" distinction. Follow-up guidance pointed at two concrete references: "something with a tree structure... similar to how we have the test case repository. Look also at cargowise, [which] is supporting the pallets, and whatever is loaded on them."
- **New admin-maintained Pack Types registry** — `pack_type_definitions` table (`id, code, label, icon, sort_order, is_active, created_at`), seeded via migration with 9 defaults (Pallet 🟫, Carton 📦, Case 🗄️, Crate 🪵, Drum 🛢️, Box 📦, Bag 🛍️, Bundle 🎋, Other 📄). New `routes/pack-types.js` mirrors `routes/charge-codes.js`'s CRUD structure exactly (`GET /api/pack-type-definitions` public-read, `POST`/`PUT`/`DELETE` gated to `admin`/`operator`/`trade_manager`). New `src/pages/mdm/MdmPackTypesPage.jsx` mirrors `MdmChargeCodesPage.jsx`'s form/list pattern, registered in `App.jsx` at every touch-point Charge Codes already shows (`MDM_PAGES`, breadcrumb label map, `NavBtn` under Master Data, routing switch). Per direct answer to "where should the list of pack types live — a fixed default list, or admin-configurable?": **both** — sensible defaults out of the box, fully editable via Master Data on top.
- **`container_packages` gains one new nullable `pack_type_id` column** (plain `ADD COLUMN`, no backfill — existing rows simply show no icon, exactly as before). `description`'s meaning is now documented as *what's on/in the pack* (e.g. "Metal sheets", "Bottles of olive oil") rather than the pack's type — the type is `pack_type_id`. The three existing container-package routes (`POST /api/containers/:id/packages`, `PUT /api/container-packages/:id`, and their `DELETE` cascade — `routes/shipments.js`) gained a `packTypeId` passthrough; nothing else about their validation or cascade-delete behavior changed.
- **`ContainerPackagesPanel.jsx` rebuilt from an always-expanded boxed-card list into a two-panel tree + detail view**, deliberately mirroring `TestCasesPage.jsx`'s own folder tree (`NavRow`/`NavFolderNode`: collapsible ▾/▸ chevrons, per-node icon via the existing `AnyIcon` helper, quantity badge, selection highlight) rather than inventing a new interaction pattern. Left panel is the collapsible tree (with a "+" to add a root package); right panel is the selected node's detail form (Pack Type dropdown, Description, Quantity, Save/Add Sub-Package/Delete, or an empty-state prompt when nothing's selected). Per direct answer to "should selecting a node open a two-panel layout like the test case tree, or just expand/edit inline like today?": **two-panel**, full mirror. The hosting modal (`ShipmentContainersPage.jsx`'s Cargo Manifest button) widened from 520px to 820px to fit both panels comfortably.
- New `tests/container-packages.test.js` (23 assertions, added to `npm test`): Pack Types registry CRUD (seeded defaults present, create/update/delete a custom one), a typed Pallet+Carton tree round-trips `packTypeId`/`parentId` correctly through `GET .../packages`, and deleting the parent still cascade-deletes the child exactly as before typing existed. Verified live via CDP: added a Pallet root + Carton child through the real UI, confirmed collapse/expand and the Add Sub-Package/Delete actions work, confirmed the new Master Data page lists and manages the seeded defaults.

## Recent changes (v0.45.1 "Manifest")
- **Fixed a real loading-delay bug, direct user report** — "in the involved offices, there are loading delays, until the data is retrieved block the page with the loading spinner." `PartiesOfficesPanel` (`ShipmentDetailPage.jsx`, backs the "Parties & Offices" nav page) initialized its `offices` list to `[]` instead of `null` — during however long `api.offices.list()` took, every `OfficeInlineSelect` dropdown (EMO/IMO/Controlling) showed *only* its placeholder option, no real candidates at all, reading as "no offices configured" rather than "still loading" (the same `[]`-vs-`null` gap already fixed for `ServicesPanel`/the sidebar's Export-Import group in earlier releases). Now gated behind `if (offices === null) return <Spinner/>...`.
- **Generalized to the two other places already returning a bare `null`** (a blank flash, not a spinner) while loading, per the user's own framing ("generalize that behavior across the app... always displaying the information [complete], not having the user wait for bits and pieces"): `ShipmentCarrierBookingDetailsPage.jsx` and `ShipmentCarrierBookingReviewPage.jsx` now render a visible `Spinner` + label instead of nothing.
- **Deliberately did NOT touch `ShipmentSchedulesPage.jsx`**, despite it having the same `useState([])` pattern (`schedules`) feeding several derived values (`hasSchedule`, `canSearch`, `lockedSeaLegs`) directly off `schedules.length` in many places throughout an already-large, tightly-coupled component. Attempted the same null-gate fix, found it would require moving a `return` before hooks that are declared *after* `schedules` in source order (a real rules-of-hooks violation risk) and auditing every one of ~8 scattered `schedules.length`/`schedules.map` call sites for null-safety — reverted rather than risk a crash under time pressure. This is the one shipment sub-page still worth a dedicated pass if the same premature-render symptom shows up there.

## Recent changes (v0.45.0 "Manifest")
- **Pickup Service moved out of "Booking & Routing" and back into Export Services** as a regular child (direct request) — `genericExportTypes` (`App.jsx`) no longer filters `"Pickup"` out, and `bookingRoutingChildren`/`BOOKING_ROUTING_ROUTES` no longer special-case it. Delivery/Import Services are unchanged (still grouped under Booking & Routing) — only Pickup was asked to move. Verified live on the real shipment SHP-JFULNY: Pickup now renders under Export Services (labeled just "Pickup", matching its sibling generic service children), Booking & Routing shows only Schedules + Carrier Booking.
- **Sequence (Pickup/Delivery/Loading/Unloading's per-container plan, `LoadingServicePage.jsx`/`routes/shipment-ops.js`) now has a hard floor of 1** — a physical loading/pickup/delivery plan has no "0th" or negative position. Enforced server-side in the `PUT .../loading-plan/:containerId` route (`Math.max(1, parseInt(...) || 1)`, applied regardless of what the client sends — this route is shared by exactly these 4 service types, nothing else, so no per-type branching needed) with a one-time migration backfilling the 6 rows already saved as 0 before this rule existed. `mapLoadingPlanLine`'s own "no row yet" default also moved from `?? 0` to `?? 1` to match.
- **Client-side, correcting an out-of-range value is never fought or interrupted** — `LoadingPlanRow`'s `commitSequence` only clamps on blur/commit (the `onChange` handler still just tracks the raw typed string, so mid-edit the field can be cleared/retyped freely) and surfaces the correction via `toast.warning` rather than silently rewriting what the user typed. A real risk found during review and fixed in the same pass: the row's local `seq` display previously only resynced when switching to a different row (`useEffect` keyed on `line.containerId` alone) — after a clamped save round-tripped to the server, the input kept showing the user's original, now-stale entry instead of the corrected value. The effect now also depends on `line.sequenceOrder`/`line.notes`, so the display always reflects whatever's actually persisted once a save completes, without disrupting active typing (the prop only changes after blur, never mid-keystroke).
- Re-verified the v0.41.3 sequence→document propagation fix is still intact using **real CDP-simulated typing** (`Input.insertText` + real focus/blur, not synthetic DOM events, which don't reliably trigger React's handlers in headless testing) — confirmed a set sequence correctly propagates into both the generated document's displayed value and its row sort order end-to-end.

## Recent changes (v0.44.2 "Wayfinder")
- **`DEFAULT_SIDEBAR_ORDER` (App.jsx) updated to match the admin's own already-saved sidebar order** — confirmed by opening the real shipment SHP-JFULNY and reading its actual rendered order, cross-checked against `GET /api/settings`'s `shipment_sidebar_order` value: `shp-documents, shp-overview, shp-milestones, shp-conditions, shp-parties, shp-cargo, shp-booking-routing, shp-export-services, shp-import-services, shp-accounting, shp-history`. No visible change today (the saved `app_settings` override already took priority over the old hardcoded default via `reconcileSidebarOrder`) — this only matters for a fresh install or a cleared setting, which now starts from the intended order instead of the original v0.44.0 default.

## Recent changes (v0.44.1 "Wayfinder")
- **Carrier Booking — Details/Review cleanup**, direct user request with an annotated screenshot: the status badge + `BKG-` id shown next to each page's own heading was redundant with the identical info already on the current row of the new "Bookings on this Shipment" table (`CarrierBookingsTable`) sitting directly above it — removed from both `ShipmentCarrierBookingDetailsPage.jsx` and `ShipmentCarrierBookingReviewPage.jsx` (their now-unused local `StatusBadge`/`STATUS_COLOR` were dead code and deleted too — the Details page's "Awaiting carrier response" Pending banner, the one other consumer of that color, now just inlines the specific hex value it needs). The heading's font size (was 20px/800) is now matched to the table's own "Bookings on this Shipment" heading (14px/700) so the two read as one visual hierarchy instead of the page heading looking like an unrelated, bigger title floating above it.
- **New Contract & Customer card** on Carrier Booking — Details, between the route/vessel summary and the Equipment section: **Contract Number** (from the linked contract record via `api.contracts.get(shipment.contractId)` — Central only, since SPOT/Pending/Customer Own never have a linked record), **Reference** (the shipment's own `contractRef`, always present regardless of contract type), **Client** (the contract's own Named Account field — deliberately *not* the shipment's Shipper/Consignee, which are separate parties — falling back to an explicit `"No Customer"` string, per direct instruction, whenever there's no linked contract at all or a Central contract with no named account set), and **Commodity** (reusing the existing `CommodityDisplay` component, exported from `ShipmentDetailPage.jsx`, for visual consistency with the rest of the app rather than a bespoke lookup). Verified live via CDP against both cases (a SPOT shipment showing "No Customer", a Central contract showing its real named account) with no console errors.

## Recent changes (v0.44.0 "Wayfinder")
- **Admin-only drag-and-drop sidebar reordering** (`ShipmentDetailSidebar`, `App.jsx`, direct user request — "the current order of items is a bit wonky"). A new "⇅ Reorder" button next to the "EXPLORER" label (visible only when `isAdmin`, from `useAuth()`) toggles reorder mode: a flat, 11-item draggable list of every **top-level** nav block — `DEFAULT_SIDEBAR_ORDER` (module-scope const, above the component): `shp-overview, shp-conditions, shp-parties, shp-booking-routing, shp-cargo, shp-export-services, shp-import-services, shp-milestones, shp-documents, shp-accounting, shp-history`. Dragging and hitting Save persists the new order for **every user**, not just the admin doing the reordering. Deliberately scoped to only the top-level sequence — children within a group (Booking & Routing's Schedules/Carrier Booking/Pickup-Delivery, Accounting's Invoice/Cost/GP, each Export/Import Services type) stay in their existing fixed relative order and are hidden entirely while in reorder mode (only the 11 parent rows show, collapsed) — keeps the drag interaction to a simple flat list rather than an arbitrary tree, and prevents a child ever floating out to become a meaningless top-level item on its own (e.g. "Cost Entry" isn't a thing outside of Accounting).
- **Reuses the exact native HTML5 drag-and-drop pattern KanbanPage.jsx's column reorder already established** (`draggable`/`onDragStart`/`onDragOver`/`onDragEnd`, splice-and-reinsert on drop) rather than adding a DnD library — this codebase has no DnD dependency and didn't need one.
- **New admin-only `PUT /api/settings/shipment-sidebar-order`** (`routes/system.js`) — a dedicated, more tightly-gated route rather than folding into the existing `PUT /api/settings` (which also allows `operator`/`occ_bk`); stores the order as a JSON array under a new `shipment_sidebar_order` `app_settings` key (migration seeds it to `'[]'` — empty means "no override, use the default"). Reads go through the existing `GET /api/settings` every user already fetches once at the top-level `App` component (`appSettings` state) — passed down to `ShipmentDetailSidebar` as a prop rather than a second independent fetch.
- **`reconcileSidebarOrder(stored)`** (module-scope, `App.jsx`) reconciles a saved order against `DEFAULT_SIDEBAR_ORDER` on every render: keeps only ids that still exist today (drops anything since-removed), then appends any current id missing from the saved list at its normal default position — so a future new nav block introduced by other work always appears rather than silently vanishing just because an admin's saved order predates it.
- **Live nav rendering refactored from a hardcoded slice-and-splice sequence to a lookup-driven one**: a new `blockRenderers` map (one render function per `DEFAULT_SIDEBAR_ORDER` id) replaces the old `sectionsBeforeServices.slice(0,-1)` / booking-routing-insert / `.slice(-1)` / services-insert / `sectionsAfterServices` chain — the final render is just `effectiveOrder.map(id => blockRenderers[id]?.())`. Each block's own conditional visibility (Export/Import Services empty, Accounting hidden for `isTradeManager`) is unchanged, just relocated into its own renderer function.
- Verified end-to-end via CDP: default order renders identically to before this feature (no visual regression for anyone who hasn't used it), a simulated drag-and-save correctly reorders (moved "History" to the top), and the new order persists correctly across a full page reload (re-fetched from the server, not just local state).

## Recent changes (v0.43.0 "Reroute")
- **Carrier booking supersede rule broadened, direct user request.** `supersedeIfCarrierChanged` (server.js, renamed from `archiveIfSuperseded`) previously only auto-replaced an already-Cancelled/Rejected booking on a carrier change. Now it fires for **any not-yet-Confirmed booking**, `Pending` included — a real booking-request already sent, awaiting the carrier's response, gets auto-cancelled the moment the carrier changes, no manual Cancel/Reject step required first. The old booking is transitioned to `Cancelled` (forced, even if it was `Rejected`), a real cancellation EDI message goes out to it (same "notify only if something was actually transmitted" rule the manual Cancel action already follows — keyed off the OLD booking's own `carrier_code`, not the shipment's new one), then it's archived under its own `BKG-` id and a fresh `Created` booking takes its place under the new carrier. A **same-carrier** edit (new contract ref, a corrected sailing) explicitly persists the exact same `bookingID` forever — nothing archived, nothing new created; this is the other half of the rule and has its own dedicated test (`testSameCarrierPersistsId`). `ensureBookingCreated` now also broadcasts `booking_status_changed` whenever it creates a booking (previously silent at creation) — matters far more now that a carrier change can swap the live booking's own id out from under an already-open Details/Review tab.
- **The standalone History tab (v0.41.0) is gone** — folded back into a single new shared `CarrierBookingsTable` (`components/shared/`), embedded directly **above** both `ShipmentCarrierBookingDetailsPage.jsx`'s and `ShipmentCarrierBookingReviewPage.jsx`'s own existing content (not a third tab to click into). Lists every booking ever made on the shipment — the current live row pinned to the top with a "Current" badge, every archived row below it — self-fetching both `GET .../carrier-booking` and `GET .../carrier-booking-history` and merging them, with its own WS subscription (`booking_status_changed`/`new_edi_message`) so it refreshes live regardless of which page triggered the change. Click any row to expand inline: a superseded/cancelled row's expanded detail is pure read-only display ("Superseded — read-only record, nothing here can be edited") since there's nothing to act on — the current row's own Send/Confirm/Cancel actions are never duplicated inside the table, they're the content directly below it.
- Verified end-to-end against the exact scenario described: an HLCU booking auto-cancelled and archived, an MSCU booking created in its place, both visible in the same table on both tabs, confirmed live via CDP.

## Recent changes (v0.42.1 "Compass")
- **Removed "Haulage" from `SERVICE_TYPES` entirely** (user follow-up on v0.42.0: "Haulage is already covered by pickup and delivery and has a clear separation based on origin and destination") — rather than also restricting it to one side like VGM/Loading/Pickup or Unloading/Delivery, it was dropped outright: it was a generic, ambiguous both-sides duplicate of a distinction Pickup/Delivery already make directly (Pickup *is* the origin-side/export haulage arrangement, Delivery *is* the destination-side/import one, each with its own Merchant's-vs-Carrier's-Haulage `RoutingCard` awareness). Same no-migration precedent as the Loading/Unloading and Pickup/Delivery splits: the two real `shipment_services` rows already saved with `serviceType: "Haulage"` are untouched in the DB and keep displaying exactly where they always did (Overview's `ServicesPanel` reads `services` directly with no `SERVICE_TYPES` membership check — confirmed live via CDP, still shows vendor/office/status correctly) — they just no longer get a dedicated sidebar nav page/route now that `"Haulage"` isn't in the canonical list or `SERVICE_TYPE_ICON`.

## Recent changes (v0.42.0 "Compass")
- **Export/Import Services now restrict which service types can be ordered per side** (user-requested rework: "delivery and unloading are on the import side only, vgm only on the export side etc.") — previously the Request Service dropdown (`ServiceForm`, `ServicesPanel.jsx`) offered the identical full `SERVICE_TYPES` catalog regardless of `side`, so an operator could order "Delivery" under Export or "VGM" under Import, combinations that don't correspond to anything real. New `SERVICE_TYPE_SIDES` map (`shipmentServicePages.js`): `VGM`/`Loading`/`Pickup` → `["Export"]` (origin-side: weighing/loading the cargo, picking it up for the carrier); `Unloading`/`Delivery` → `["Import"]` (their destination-side mirror). Every other type — `Haulage` (pre- vs on-carriage), `Storage`/`CY Storage`/`Warehousing` (either end), `Customs Clearance` (export vs import declarations), `Fumigation` (either end depending on commodity/route), and the free-text `Other` — has no entry in the map and stays valid on both sides. New `serviceTypesForSide(side)` helper filters `SERVICE_TYPES` accordingly; `ServiceForm`'s dropdown options and its default-selected type both now derive from it instead of the unfiltered list. Nothing else needed to change — `App.jsx`'s `orderedTypesFor` only ever displays what's *already been ordered* (not what's orderable), so it correctly continues to work unmodified; `ALL_SERVICE_PAGES`'s full side×type combinatorial page-key set is deliberately left unrestricted too (a stray/legacy row under a since-restricted side, if one ever existed, should still be viewable, not lose its route). No data migration — matches the exact precedent the Loading/Unloading and Pickup/Delivery splits already established for this file.

## Recent changes (v0.41.3 "Logbook")
- **Fixed a real bug on the Pickup/Delivery/Loading/Unloading service pages** (`LoadingServicePage.jsx`, reported: the per-container Sequence value not being saved/propagated into the generated document) — traced to `handleGenerate` building the document from the component's own in-memory `lines` React state. A row's Sequence/Notes/Planned Date fields each save on blur via an async `PUT .../loading-plan/:containerId`; clicking "⚡ Generate {Plan}" immediately after editing a field could fire before that save's round-trip resolved and `setLines` applied the response, baking a stale value into the produced document even though the correct value would land in the database moments later. Confirmed both the backend PUT/GET round-trip and `buildLoadingPlanHtml`'s own rendering were already correct in isolation (verified directly) — the gap was purely this stale-closure race, not a persistence bug. Fixed two ways: (1) `handleGenerate` now calls `api.loadingPlan.list(...)` fresh immediately before building the document (`freshLines`, also written back via `setLines`) instead of trusting whatever `lines` happened to hold at click time; (2) the Generate button is now also `disabled` while `savingId !== null` (any row's save still in flight), closing the race at its source — a user physically cannot click Generate mid-save, not just get a document that recovers from it.

## Recent changes (v0.41.2 "Logbook")
- **Fixed a real misalignment on the New Shipment form** (`ShipmentFormPage.jsx`, Cargo section, Declared Value / Currency row) — `Currency` was a hand-rolled `<div>` + `<select>`, not the shared `Sel` primitive (`Inp`/`Sel`/`DatePicker`/`Textarea`, `components/primitives/Form.jsx`) every other field in the form uses. Two consequences: its label rendered as plain lowercase text instead of the standard uppercase/bold `Field` label style, and — since `Field`'s hint line only renders when a `hint` prop is actually passed — it had no hint at all, leaving its input shorter and vertically misaligned next to `Declared Value` (which does have one: "Customs / insured value of the goods"). Fixed by switching to `Sel` with a matching hint ("Currency the declared value is expressed in") — same component, same label styling, same label+hint-on-its-own-line structure (the v0.39.1 fix) as its sibling. Also cleaned up `tests/carrier-booking.test.js`: 4 of its 9 test functions (`testConfirmedPath`, `testRejectedPath`, `testManualPath`, `testAutoCreate` — the last creates 4 shipments) were missing their `DELETE` cleanup call entirely, alongside `testEquipmentSummary` from the same gap; all five now clean up after themselves. Also swept and deleted 65 already-orphaned scratch shipments this same gap had left behind in the dev DB across the session.

## Recent changes (v0.41.1 "Logbook")
- **Two more real gaps in the 0.41.0 carrier-booking-history fix**, found by re-checking the actual reported shipment (SHP-Y9E98X) after that release shipped — the fix worked, but only for the one trigger path it covered.
- **Gap 1 — Send/Confirm bypassed the archive check entirely.** `archiveIfSuperseded(shipment, existing)` (server.js) — the supersede check that used to live only inline inside `ensureBookingCreated` — is now a shared helper (exposed via `ctx`) applied at **three** call sites: `ensureBookingCreated` itself, `upsertPendingBooking` (`routes/edi.js`'s Send Booking Request handler), and the manual Confirm route. Both of those did a raw `UPDATE carrier_bookings SET ... WHERE id=?` on whatever row already existed, regardless of status — exactly what let a Cancelled/Rejected booking's own carrier/history still get silently overwritten the moment Send or Confirm was clicked again after the shipment's carrier changed. `upsertPendingBooking`'s update-in-place branch also now clears `cancelled_at`/`cancelled_by`/`cancel_reason` on a legitimate same-carrier resend (previously left stale, confusingly showing a "cancelled" reason on an active Pending booking). New test `testSupersedeViaSendBypass` (`tests/carrier-booking.test.js`, 12 assertions) covers both bypass points directly, including via a carrier-only `PUT /api/shipments/:id` edit that deliberately does NOT touch contract fields (so `ensureBookingCreated` never even runs) — the exact gap that let the original bug resurface.
- **Gap 2 — a contract/carrier change never touched an already-assigned schedule.** `ShipmentSchedulesPage.jsx`'s "Change Contract" flow (`ContractAssignModal`'s `onDone`) only ever auto-chained into the sailing search when `!hasSchedule` — if a schedule/SEA leg was already assigned and the operator picked a contract for a **different** carrier, the old leg's `carrierCode`/`vessel`/`voyage`/`contractRef` were left completely untouched, so Route Legs kept showing the old carrier forever, permanently disagreeing with the shipment's own (now-updated) one. Fixed: when the newly-picked contract's carrier differs from the shipment's current one and `hasSchedule` is true, auto-unlink the stale schedule first (same SEA-leg-removal-cascades-to-remove-the-schedule mechanism `handleLegsChange` already uses for a manual leg removal — every SEA leg, then every `shipment_schedules` row), toast `"Previous schedule unlinked — it was booked with a different carrier. Pick a new sailing below."`, then chain into the sailing search exactly like the no-schedule case already does. Verified live via CDP (Route Legs correctly clears to 0 rows, "Add Sailing" re-enables). This is frontend-only state logic — no backend route changes.
- Both fixes were applied directly to SHP-Y9E98X's own stale data as a one-time correction (cleared its booking's leftover `cancelled_at`/`cancelled_by`/`cancel_reason`, removed its stale CMDU leg + `shipment_schedules` row) so the real shipment reflects what either fix would have produced automatically.

## Recent changes (v0.41.0 "Logbook")
- **Carrier booking history** — fixes a real bug (SHP-Y9E98X): a shipment's schedule was changed to a new carrier and the old booking cancelled, but the booking kept showing the original carrier forever. Root cause: `carrier_bookings.shipment_id` is `UNIQUE` — once a row exists for a shipment it's the *only* record, permanently, regardless of status; `ensureBookingCreated`'s `if (existing) return;` never revisited it. Rewriting that row's carrier in place would be wrong anyway — a cancelled booking's carrier is a fact about what it actually was when cancelled. Right fix: let a **new** booking (own surrogate key) get created once the old one is Cancelled/Rejected and the shipment's carrier has actually moved on, while the old one survives as real, viewable history.
- **Additive data model, not a table rebuild.** SQLite can't drop a `UNIQUE` constraint via `ALTER TABLE` — a genuinely riskier migration class than anything else in this codebase's ~155 `ADD COLUMN`/`CREATE TABLE` migrations. Avoided entirely: new `carrier_booking_archive` table (same shape as `carrier_bookings` minus the uniqueness, plus `archived_at`/`archived_reason`). `carrier_bookings` itself, and every existing route touching it (send/simulate/confirm/cancel), is **completely untouched**.
- **`ensureBookingCreated` (server.js)** now checks, before its existing "row already exists, do nothing" guard: if the existing booking is `Cancelled`/`Rejected` **and** the shipment's current carrier no longer matches what that booking was created under, `archiveBooking()` copies it into `carrier_booking_archive` (keeping its own `BKG-` id, status, carrier, dates exactly as they were), deletes it from `carrier_bookings`, and falls through to create a fresh `Created` booking under the new carrier. Deliberately narrow — a same-carrier edit after cancellation (e.g. a date correction) does not spawn a new booking, and a **Confirmed** booking is never touched no matter what the carrier does afterward (a confirmation is a real commitment, not something to silently supersede).
- **New `GET /api/shipments/:id/carrier-booking-history`** (`routes/edi.js`) returns archived rows newest-first, through the same `mapCarrierBooking` (extended with `archivedAt`/`archivedReason`). New third **History** tab on `ShipmentCarrierBookingPage.jsx` (new `ShipmentCarrierBookingHistoryPage.jsx` — table of past attempts, click a row to expand full detail), alongside the existing Details/Review tabs; both of those now also show the current booking's own `BKG-` id next to its status badge (previously surfaced nowhere in the UI).
- **Booking-request payload** (`routes/edi.js`, already extended with an equipment summary in v0.39.0) gains `contractRef` and `rateSnapshotId` — the latter resolved via the exact same `shipment_rate_snapshots` lookup `importContractRates` already performs (`SELECT id ... ORDER BY generated_at DESC LIMIT 1`), reused rather than reinvented. `null` for SPOT/manual-contract shipments (which never get a snapshot — `createRateSnapshot` also returns `null` if the contract has zero `contract_rates` rows), a real id for a Central shipment that's had rates imported.

## Recent changes (v0.40.1 "Haulier")
- **Fixed `DatePicker`'s popover positioning** (`src/components/primitives/DatePicker.jsx`) — found while building the Pickup Service page: its calendar rendered `position:absolute` (relative to its own nearest positioned ancestor), so a `DatePicker` inside an `overflow`-clipped/scrolling container (the per-container plan table's horizontal scroller) got visually clipped to that container instead of floating over the page. Every other dropdown in this app (`PortCombobox`, `CarrierCombobox`) already uses `position:fixed` off the trigger's own `getBoundingClientRect()` for exactly this reason (see "Key patterns" below) — `DatePicker` was just never updated to match. Fixed the same way, recomputed on open and on scroll/resize while open. Also: the calendar keeps a fixed 272px width regardless of a narrow trigger's own width (previously would have inherited it had width been carried over — a table-cell date field is much narrower than a day grid needs), and right-aligns instead of left- when it would otherwise overflow the viewport's right edge.

## Recent changes (v0.40.0 "Haulier")
- **"Pickup/Delivery" split into "Pickup" and "Delivery"** (`src/shipmentServicePages.js`), same non-migration precedent Loading/Unloading's own split used — both now get `LoadingServicePage.jsx`'s bespoke page (`BESPOKE_SERVICE_TYPES`) instead of the generic placeholder. That component needed no structural change — already fully generic over `serviceType` — just two new label-map entries (`DOC_CODE_BY_TYPE`/`PLAN_LABEL_BY_TYPE`: `PU01`/`DL01`) and one new conditional card. `shipment_loading_plan_lines` and its routes (`routes/shipment-ops.js:416-455`) needed zero changes — already keyed by `service_id`/`container_id` with nothing Loading-specific baked in.
- **New Routing card** (Pickup/Delivery only, not Loading/Unloading): finds the shipment's own Pick-up (or last Delivery) leg via `findRoutingLeg` (new, `src/utils/carrierBooking.js` — shared rather than one page importing from another) and shows its door location, planned date, and whether it's **Merchant's Haulage** ("arranged by us" — the case this exists for) or **Carrier's Haulage** (a muted note that the carrier's already covering it, so the service may not be needed). `ServicesPanel.jsx`'s "Request Service" form also pre-selects Pickup/Delivery when that side's leg is Merchant's Haulage (a nicety, not required for correctness).
- **Sidebar reorganized: new "Booking & Routing" group.** Contracts & Schedules (previously a flat `SHIPMENT_SECTIONS` entry) and Carrier Booking (previously its own standalone promoted row) are now children of one new parent — same `NavRow` parent+children idiom Accounting already established, not new nav machinery. Pickup/Delivery join as children too, but only once actually ordered (mirrors Export/Import Services' own "only show if ordered" rule) — and are correspondingly *excluded* from the generic "Export Services"/"Import Services" groups (`genericExportTypes`/`genericImportTypes` in `App.jsx`, filtering out Pickup/Delivery specifically), which stay otherwise untouched (VGM, Haulage, Fumigation, Storage, CY Storage, Warehousing, Customs Clearance). Carrier Booking's Pending/Rejected sidebar badge moved down to its child row, logic unchanged.

## Recent changes (v0.39.1 "Tally")
- **Fixed a systemic form misalignment at its root** (reported: the VGM Weight/VGM Status row in the Add/Edit Container modal, `ContainerForm`, `ShipmentDetailPage.jsx`). The shared `Field` primitive (`src/components/primitives/Form.jsx`, underlying `Inp`/`Sel`/`DatePicker`/`Textarea` — used across essentially every form in the app) rendered its label and hint on one shared flex line; two side-by-side fields in a grid row with different combined label+hint text lengths would wrap to a different number of lines, pushing their inputs to different heights. Fixed by giving label and hint each their own line — hint length still varies the total height, but the label and hint no longer compete for the same line's width, which was the actual source of the unpredictable per-field height difference. Also fixed in the same pass: `Sel` never destructured or forwarded its `hint` prop to `Field` at all — every `Sel` field's hint text anywhere in the app was silently dropped before this fix (confirmed via VGM Status, which visibly gained its hint text after the fix). Both fixes apply automatically everywhere these primitives are used; not a per-modal patch.

## Recent changes (v0.39.0 "Tally")
- **Booking-request payload gains an equipment summary** (`routes/edi.js`, TKT-0H9TSP off the new CargoWise-Aligned Carrier Booking Requirements epic, `TKT-OYQFMB`) — previously `{pol, pod, carrierCode, etd, vessel, voyage, contractType}`, now also `containerCount` and `equipment: [{type, count, totalWeightKg, totalVolumeCbm}]`, grouped by `${size}${type}` (matching the "40HC"/"20GP" display convention used everywhere else) from the shipment's own `containers` table. `ShipmentCarrierBookingDetailsPage.jsx` shows the identical grouped breakdown next to the existing route/ETD card, so what the operator sees before clicking Send matches what's actually transmitted. `api.containers.list` (`src/api.js`) gained an optional params argument (`{shipmentId}`) to support this — existing no-arg callers unaffected.
- **Epic correction**: an earlier pass on `TKT-OYQFMB` flagged missing CargoWise-style consolidation (multiple shipments/customers combined onto one carrier booking) as a gap. That was wrong — this system deliberately does not use consolidations; what it has, correctly, is schedule sharing (`schedule_shipment_links`, v0.37.0), which is a solved and sufficient model here. The consolidation child ticket was deleted rather than left on the board to mislead a future pass.

## Recent changes (v0.38.1 "Waybill")
- **Bug fix: "has a schedule" was too narrow.** A real shipment (SHP-VSB0Z2) had a genuine contract and a fully-detailed 3-leg route (real POL/POD/ETD per SEA leg), but its legs had been filled in by hand directly in the Route Legs table rather than through Add Sailing/Schedule Generator — so no `shipment_schedules` row ever existed, and `ensureBookingCreated` (v0.38.0) never fired. Fixed by treating a SEA leg with a real `etd` as "has a schedule" too, not just a formal saved-sailing row (deliberately still requires `etd` specifically, not bare leg existence — `ShipmentFormPage.jsx` defaults every new leg to `legType SEA`, so nearly every shipment would otherwise qualify the instant a contract is added). `ensureBookingCreated` is now also called from `routes/shipments.js`'s leg create/update routes, not just the schedule-specific ones. A one-time startup backfill (`backfillCarrierBookings`, same idempotent-IIFE convention as `backfillPortCountryCodes`) swept every shipment against the corrected rule on first boot after this fix — created 19 bookings retroactively for shipments that already qualified.
- **`ShipmentCarrierBookingPage.jsx` no longer re-derives booking-readiness itself.** The bug above was really a symptom of duplication: the frontend and `ensureBookingCreated` each had their own definition of "has a schedule", and they quietly drifted apart. The page now gates purely on whether `GET .../carrier-booking` returns a row — trusting the backend as the single source of truth — and only computes its own contract/schedule checks to word the gate modal's message (getting that wrong shows an off explanation, never a wrong gate).

## Recent changes (v0.38.0 "Waybill")
- **Carrier bookings auto-create once contract + schedule both exist.** New `ensureBookingCreated(shipmentId)` helper in `server.js` (same shape as `autoCompleteMilestone` — idempotent, never overwrites an existing row) creates a `carrier_bookings` row in a new **`Created`** status the moment a shipment has both a contract (`contract_id` or `contract_ref`) and a schedule (`shipment_schedules` row), whichever lands second. Called from `routes/shipments.js`'s `PUT /api/shipments/:id` (contract assignment) and three spots in `routes/shipment-ops.js` (a normal schedule save, and both Schedule Generator paths — initial link and `POST /api/schedules/:id/link`). Sending a real booking request afterward still transitions `Created → Pending` through the pre-existing `upsertPendingBooking` — that function already treated "does a row exist" generically, so it needed zero changes.
- **`Created` replaces the old `Draft` fallback.** `booking?.status || "Draft"` used to be purely cosmetic — a frontend-only label with no real row behind it. Now a real row (and a real `BKG-` id) exists from the moment both preconditions are met, so `Created` is an actual persisted status, not a guess. Renamed in `ShipmentCarrierBookingDetailsPage.jsx`, `ShipmentCarrierBookingReviewPage.jsx`, and `TestToolsPage.jsx`'s `STATUS_COLOR` maps.
- **New `CarrierBookingGateModal`** (`src/components/shared/CarrierBookingGateModal.jsx`) blocks `ShipmentCarrierBookingPage.jsx` entirely (no tabs, no content) until both a contract and a schedule exist — modeled directly on the forced `ChangePasswordModal` pattern (`hideClose`, no backdrop dismiss — `Modal`'s backdrop has no `onClick` at all, so `hideClose` alone is sufficient — a single action button in place of Cancel/Close) rather than inventing a new blocking-modal convention. Its one button navigates to `shipment-schedules` (Contracts & Schedules).

## Recent changes (v0.37.1 "Almanac")
- **Carrier Booking is now in-page tabs, matching the original requirement** (which asked for tabs, not nav-bar children — v0.35.0 shipped it as a promoted parent nav row with two child rows, mirroring Accounting's pattern, which was the wrong shape). New `src/pages/ShipmentCarrierBookingPage.jsx` wraps the two existing, unchanged page components (`ShipmentCarrierBookingDetailsPage`, `ShipmentCarrierBookingReviewPage`) behind an in-page Details/Review tab row (same underline style as Test Tools' Message Simulator/Schedule Generator tabs). The sidebar (`App.jsx`) now renders a single "Carrier Booking" row — `bookingChildren` and its two child `NavRow`s are gone.
- **The two page keys and two-segment hash routes stay** (`shipment-carrier-booking-details`/`-review`, `shipments/:id/booking/(details|review)`) — not for the nav (which no longer needs them) but because the notification bell's Carrier Bookings section and Test Tools' "Open Review Page" button both still navigate straight to `shipment-carrier-booking-review`. `App.jsx`'s single render block now passes `initialTab` (`"review"` vs `"details"`) based on which key routed there; the merged page resolves that once on mount into local `activeTab` state. Switching tabs afterward does **not** rewrite the hash (matching Test Tools' tabs) — only the initial deep-link/nav-click target is hash-driven.

## Recent changes (v0.37.0 "Almanac")
- **`shipment_schedules` field completeness**: gained `vessel_imo` (a real IMO, resolved from the `vessels` registry — previously only free-text `vessel_name` existed, even though `shipments`/`shipment_legs` already had a proper `vessel_imo` column) and `atd`/`ata` (actual departure/arrival, alongside the existing `etd`/`eta` estimates). `mapSchedule` (`routes/shipment-ops.js`) extended accordingly.
- **Schedules can now be shared across shipments.** `shipment_schedules.shipment_id` still means exactly what it always has — "the shipment that originally saved this row" — so every existing owned-schedule flow (`ShipmentSchedulesPage.jsx`'s remove-then-save `commitSailing`, the PUT lockstep route, the CRD-vs-ETD guard that force-deletes a schedule on an unrelated field edit, Schedule History) is **completely untouched**. A new `schedule_shipment_links` table (`schedule_id`, `shipment_id`, `linked_at`, `linked_by`) lets *additional* shipments link to that same schedule without duplicating it — the deliberately additive alternative to a full ownership-model rewrite (which would have meant moving the FK onto `shipment_legs` and rewriting every one of those existing consumers). New routes: `POST /api/schedules` (standalone create, not nested under a shipment — takes `initialShipmentIds`, first becomes the owner, the rest become links), `GET /api/schedules` (catalog browse), `GET /api/schedules/:id/linked-shipments` (owner + links, same column shape as Space Configurations' existing Linked Shipments modal — `Shipment ID / POL → POD / ETD / Contract / TEU / Status` — reused rather than inventing a new one), `POST`/`DELETE /api/schedules/:id/link[/:shipmentId]`.
- **New Test Tools tool: Schedule Generator.** `TestToolsPage.jsx` gained its first tab row (Message Simulator | Schedule Generator, same underline style as `AppSettingsPage.jsx`'s tabs) now that it hosts two tools. Schedule Generator builds a schedule from the real Vessels/Ports/Carriers MDM registries (`VesselField`, `CarrierCombobox`, `PortCombobox` — no new picker components needed) instead of `mockSailings()`'s synthetic "DEMO ALLEGRO" placeholders, and can link the result to multiple real shipments in one action — each linked shipment's SEA leg is synced immediately server-side (`pushScheduleToLeg` in `routes/shipment-ops.js`), creating one from scratch if the shipment doesn't have a SEA leg yet (guards against the exact routing-table bug fixed in v0.35.1, reintroduced-and-caught in this new code path during implementation).
- **New header shortcut icon** (`src/App.jsx`'s `Header`, next to the Home button) jumps straight to Test Tools — reuses `IconBaseStation` (same icon as the Integration Board sidebar entry) rather than a new icon language. The sidebar entry stays; this is an additional fast path, not a replacement.
- **Incidental cleanup**: `applySailingToLegs` — already duplicated between `ShipmentSchedulesPage.jsx` and `ShipmentFormPage.jsx` — was extracted (the live-shipment version only) to `src/utils/applySailingToLegs.js`. `ShipmentFormPage.jsx`'s own draft-legs version stays local since it operates on an unsaved shipment's client-side state, a genuinely different case.

## Recent changes (v0.36.0 "Beacon")
- **Startup migration failures are no longer silent.** `server.js`'s migration loop wraps ~155 statements (109 `ALTER TABLE ADD COLUMN`, which SQLite has no `IF NOT EXISTS` guard for) in a single `try/catch` — "duplicate column name" on every restart after the first is the expected, harmless case, but any genuine failure (syntax error, wrong type, locked db) used to vanish into that same silent catch. Now only the duplicate-column case is swallowed; anything else is `console.error`'d immediately and collected into `ctx.migrationFailures`, exposed via `GET /api/health`'s new `migrations: {failed, details}` field and rendered as a red banner in the System Health modal (`HealthModal`, `App.jsx`) when non-zero.
- **Notification bell gains a Carrier Bookings section** (`Header` component, `App.jsx`): a Rejected booking, or a Pending one with no carrier response after a fixed 48h (`STALE_BOOKING_HOURS` — not yet a configurable setting), now shows up the same way an over-threshold allocation does, sorted worst-first, with its own dismiss-until-tomorrow control. Clicking a row navigates straight to that shipment's Carrier Booking Review page. No new fetch — reuses the already-loaded `shipments` list, which gained `bookingRequestedAt` (alongside the `bookingStatus` added in v0.35.1) via the same `carrier_bookings` LEFT JOIN on `GET /api/shipments`.
- **`KanbanPage.jsx` is now `React.lazy()`-loaded** instead of a static top-level import in `App.jsx` (wrapped in `<Suspense fallback={<FullPageSpinner />}>` at its one render site) — it's the only file that imports `mermaid`, whose core plus its own already-lazy diagram-renderer sub-chunks were nonetheless being pulled into the main bundle eagerly, since nothing lazy-loaded the *page* itself. Cuts the initial JS payload from 629 kB to 458 kB gzipped (main chunk 2.55 MB → 1.81 MB raw) — confirmed via `dist/index.html` carrying no `modulepreload` for the new `KanbanPage`/mermaid chunks, so they genuinely defer until Integration Board is opened.

## Recent changes (v0.35.1 "Charter")
- **`applySailingToLegs` silent no-op bug fixed** — found via a real bug report (a shipment had a schedule + contract assigned but an empty Route Legs table). The closure that copies a picked sailing's vessel/voyage/ETD onto the shipment's legs is duplicated in `ShipmentSchedulesPage.jsx` and `ShipmentFormPage.jsx` (the latter operates on client-side draft legs, the former on live `api.legs.*` calls); both used to silently `return`/no-op when `seaLegs.length === 0` instead of creating one — masked entirely because the caller still showed a "Sailing saved" success toast. Root cause: nothing in shipment creation (`POST /api/shipments`) auto-seeds an initial leg, so any shipment whose contract/schedule was assigned before its first SEA leg existed hit this. Both now build the missing leg(s) from the sailing data instead (one leg for a direct sailing, one per segment for a TSP sailing), using `shipment.contractType`/`contractRef` as fallbacks.
- **`BOOKABLE_CARRIERS` centralized.** v0.35.0 shipped this `Set(["MAEU","SAFM","MCPU"])` as three independent copies (`routes/edi.js` plus both new Carrier Booking sub-pages) — now a single `ctx.BOOKABLE_CARRIERS` on the backend and a new `src/utils/carrierBooking.js` on the frontend (two copies total, one per side, since frontend/backend don't share a module — but no longer three). Deliberately kept separate from `routes/system.js`'s `MAERSK_CODES` (adds `CMDU`) — that's the broader "carriers you can search schedules for" concept, a different domain rule from "carriers you can send a booking request to".
- **Booking-status badges.** The Carrier Booking sidebar nav entry (`ShipmentDetailSidebar` in `App.jsx`) and the Shipments list (`ShipmentsPage.jsx`) both now show a small Pending/Rejected badge next to a shipment with an outstanding or rejected carrier booking — `GET /api/shipments` gained a `LEFT JOIN carrier_bookings` for the list view (no subquery needed, one row per shipment already); the sidebar self-fetches `api.carrierBooking.get` once per shipment/page-change with no WebSocket subscription, matching the existing Tickets-count badge idiom rather than Messages/EDI's live-subscribe one. `NavRow` (`App.jsx`) gained an optional `badgeColor` prop (default `T.accent`) to support the badge's status-dependent color without touching its one pre-existing caller (the Cargo count badge).

## Recent changes (v0.35.0 "Charter")
- **Carrier Booking is now its own shipment sub-page family** (`ShipmentCarrierBookingDetailsPage.jsx` + `ShipmentCarrierBookingReviewPage.jsx`), structured exactly like Accounting (`shipments/:id/booking/:child` two-segment hash, `CARRIER_BOOKING_SUBPAGES`/`CARRIER_BOOKING_SUBPAGE_HASHES` local maps in `App.jsx`, unconditional Explorer sidebar entry — **not** gated behind Accounting's `!isTradeManager` finance guard). Replaces the old `EdiMessagesDrawer` (`ShipmentHeaderBar.jsx`'s `ediOpen` state + icon tile, and the drawer component itself in `ShipmentDetailPage.jsx`) entirely — both removed. The message-thread rendering was lifted into a new shared `src/components/shared/EdiMessageList.jsx` so Details/Review/Test Tools all reuse it instead of duplicating the JSX.
- **New `carrier_bookings` table** (`BKG-` surrogate key, real FK to `shipments` with `ON DELETE CASCADE` — `edi_messages` itself still lacks this same FK, deliberately not retrofitted against live rows). One row per shipment: a derived "current state" projection over `edi_messages` (which remains the full historical ledger), not a second history table. `status` and `last_response_status` are tracked separately **on purpose** — a confirmed carrier response no longer auto-finalizes the booking (the old drawer did this instantly); it only sets `last_response_status='confirmed'` and the booking stays `Pending` until the operator's own **Confirm** action, which is also the new trigger point for `shipments.booking_ref` and the `booking_confirmed` milestone auto-complete (moved off the automatic per-response path). A **rejected** response has nothing to lock in, so it auto-advances `status` straight to `Rejected` — no gate needed. **Cancel** sends an outbound `booking_cancellation` EDI message when the carrier is EDI-bookable and something was actually transmitted; doesn't clear `booking_ref` or un-complete the milestone. Non-EDI carriers get a full Confirm/Cancel lifecycle too via a manual `bookingRef` entry with no request ever sent — "consolidating all the carrier booking information" shouldn't only apply to the 3 EDI-bookable carriers (`MAEU`/`SAFM`/`MCPU`).
- **`POST .../edi-messages/booking-request` no longer auto-fabricates a response.** Previously, with no live `maersk_api_key` configured, this endpoint always synthesized an immediate `"confirmed"` reply (`mockBookingResponse()`) — meaning a rejection could never actually be tested. It now just sends the request and stops (`{pending:true}`) unless a real API call succeeds. New **Test Tools** page (Integration Board's 5th child, `TestToolsPage.jsx`) closes that gap: an EDI Message Simulator lets a developer pick a pending booking and inject either outcome (`POST .../edi-messages/simulate-response`) — writes a real `edi_messages` row through the real WebSocket broadcast path, so a Review page open elsewhere sees it exactly like a genuine carrier reply.
- **Fixed while in this code**: `occ_bk` users have `canEditShipments:true` on the frontend and saw an enabled Send button that 403'd on click — the backend `write` gate on every booking-related route (`routes/edi.js`) excluded `occ_bk`; widened to `["operator","admin","occ_bk"]` to match.
- **Confirmed, not changed**: `shipment_schedules` already had a proper surrogate key (`SCHED-`, real FK) before this release — no migration needed there. Deliberately left fully decoupled from `carrier_bookings` (no auto-populate-schedule-from-confirmed-booking button or side effect), per explicit direction — the carrier response payload doesn't carry `service`/`eta`/`transitDays` the way a real schedule search does, so an automatic write would leave a visibly-incomplete row next to fully-populated searched ones.

## Recent changes (v0.34.5 "Ledger")
- **Security review response** — see `src/version.js` CHANGELOG for the full writeup. Highlights: Mermaid stored-XSS fix (`KanbanPage.jsx`'s `escLabel`), `token_version` now bumps on role change not just password/deactivation (`routes/auth.js`), per-IP login rate limit, and a full password-expiry policy (see below).
- **Password expiry policy**: new `password_expiry_days` setting (default 90, `0` disables — Security Settings panel, `AppSettingsPage.jsx`), new `users.password_changed_at` column (migration backfills to `created_at`, not "now" — an old account correctly shows as already due). Self-service `POST /api/auth/change-password` (`routes/auth.js`, `auth()`-gated, any user their own account) verifies the current password, enforces a 12-char/3-of-4-character-class minimum (`passwordMeetsPolicy` server-side, mirrored in `src/utils/passwordPolicy.js`'s `scorePassword` client-side — two copies since the route is CommonJS and the frontend is ESM, keep both in sync if the policy changes), bumps `token_version`, and returns a fresh token so the user isn't logged out by changing their own password. `passwordExpired` is checked and returned by **both** `POST /api/auth/login` and `GET /api/auth/me` — the latter matters because a still-valid JWT restores the session silently on mount, bypassing the login endpoint entirely; checking only at login would let an already-logged-in session dodge the policy indefinitely.
- **New components**: `PasswordStrengthMeter.jsx` (primitives) and `ChangePasswordModal.jsx` (shared) — the modal takes a `forced` prop (`hideClose`, warning banner, "Sign out instead" instead of Cancel) used when `passwordExpired` is true, wired into `App.jsx`'s `changePwOpen`/`changePwForced` state from both the login handler and the mount-time token-restore effect. Reachable any time via the user menu's new "Change Password" item.
- **Two bugs this surfaced, both fixed**: (1) the existing office-picker modal (`App.jsx`, z-index 9000) painted over the forced password modal instead of deferring to it — now suppressed while `changePwOpen && changePwForced`. (2) change-password's "wrong current password" originally returned 401; `api.js`'s global `req()` treats **any** 401 as "session dead" and force-clears the token + logs out — wrong for a business-logic rejection where the caller IS authenticated. Moved to 400. Worth remembering: no other endpoint should use 401 for anything other than an actually-invalid/expired/revoked token, or it'll hit this same interceptor.
- **fallback-admin@cargodesk.local rotated**: its password was committed to this file in plaintext (this repo is public) — rotated through the new self-service endpoint (not a raw DB write) and redacted from here; see whoever holds it out-of-band.
- **`npm audit fix` applied** (non-forced — only patch-level bumps within existing package.json ranges: body-parser, brace-expansion, dompurify, postcss, shell-quote). Four findings remain, all requiring a major bump (Vite 5→8 skipping two majors, ExcelJS major) — deliberately not forced through; a dedicated follow-up.
- **Pre-existing, unrelated to the above**: `tests/*.test.js` hardcoded `claudeagent@localhost / admin` — permanently incompatible with the new password policy (too short/weak), so all four test files were updated to a policy-compliant fixture password. Also found (not fixed, out of scope): `GET /api/shipments/:id/events` returns `{results: [...]}` but `shipment-crud.test.js`/`container-events.test.js` expect a bare array — pre-existing shape mismatch, unrelated to anything in this wave.

## Recent changes (v0.34.4 "Ledger")
- **Second icon family (Remix Icon, Apache-2.0) added alongside MingCute** in `Icon.jsx` — MingCute has no anchor, search/magnifier, or messaging (mail/EDI/send/upload/download) icons; Remix's same 24x24 filled-line style mixes freely via the existing `AnyIcon` helper. Eight new icons: `IconAnchor`, `IconSearch`, `IconMail`, `IconMailUnread`, `IconBaseStation` (EDI), `IconSendPlane`, `IconUpload`, `IconDownload` (source SVGs vendored under new `remixicon-main/icons/`, same reference-only convention as `mingcute-icons-main/`).
- **Anchor** now covers every occurrence app-wide, including the app's own wordmark/logo (header sidebar, login page, landing greeting, full-page spinner, About page hero, footer) — the same cross-platform-consistency rationale the icon migration started on in v0.34.1 applies equally to the brand mark. Also: Contracts & Schedules nav icon, Add Sailing buttons, vessel-arrived status/milestone map entries, `CommandCenterView`'s Port Locations tile, `TrackingPage`'s public milestone timeline (its own standalone `STEP_ICONS` map, restructured off template-literal string interpolation to real JSX via `AnyIcon` so a component can sit in the same map as emoji).
- **Search** covers every combobox browse button (Carrier/Customer/Commodity/Port/Container-type pickers — both the collapsed-chip and typeahead-input variants), empty-search-result states (Dashboard/Space Configurations contract picker, Schedules page, Test Cases preview pane), and the Kanban parent-ticket picker.
- **Messaging/EDI cluster**: `ShipmentHeaderBar.jsx`'s icon tile (messages/unread messages/EDI), the EDI Messages drawer (header + sent/received badges + Send Booking Request button) in `ShipmentDetailPage.jsx`, and the Export/Import Services group icons in `App.jsx`'s shipment sidebar. `AboutPage.jsx`'s EDI Messaging feature card icon updated to match.

## Recent changes (v0.34.3 "Ledger")
- **Icon replacement pass three** — the sub-pages v0.34.2 disclosed as left out: `ShipmentSchedulesPage.jsx` (mismatch warning, Space config/Expired badges), `ShipmentAccountingCostsPage.jsx` + `ShipmentAccountingInvoicesPage.jsx` (toolbar buttons, status pills, Preview), `LoadingServicePage.jsx`/`GenericServicePage.jsx` (empty states → `IconFolder`, ⚡ Generate → `IconFlash`), `SpaceConfigurationsPage.jsx` (conflict banners, contract picker, lane override, copy chip, Archive button, `ActionMenu` items now component refs, inline ⚙ hint → `IconSettings`), `DashboardArchivePage.jsx` (Renew/delete), `ShipmentContainersPage.jsx` (DG badges, events/manifest/delete buttons), and the `ServicesPanel`/`ContainerEventsPanel`/`ContainerPackagesPanel` shared panels. Seven new icons in `Icon.jsx`: `IconDoor`, `IconReceipt`, `IconCoin`, `IconTime`, `IconFile`, `IconFileCertificate` (+ vendored sources under `mingcute-icons-main/svg/`). `shipmentSections.js` Explorer entries Conditions/Documents/History and App.jsx's `accountingChildren` (Invoice Entry → `IconReceipt`, Cost Entry → `IconCoin`) are now components — only the ⚓ anchor (Contracts & Schedules) stays emoji, MingCute has no anchor. `ContainerEventsPanel`'s `EVENT_ICON` lifecycle map is all components (door/package/arrows/ship/refresh) rendered via `AnyIcon`.
- **Nav fold persistence**: the four fold groups now use a tiny `useFoldState(storageKey)` hook in App.jsx persisting to `localStorage` (`cd_navfold_mdm|org|dashboard|kanban`, same idiom as `cd_theme`); absent key = collapsed, so a fresh browser still gets the all-minimized default. Verified live via CDP: expand → reload → stays expanded.

## Recent changes (v0.34.2 "Ledger")
- **Main nav scroll + collapse-by-default fix**: the sidebar `<aside>` had no explicit height, only `flexShrink: 0`, so on a viewport shorter than its full content (e.g. a MacBook's reduced usable height) it just grew taller than the window instead of scrolling internally — the last nav item was pushed below the fold with no way to reach it. Fixed by giving the sidebar an explicit `height: "100vh"` + `position: "sticky"` + `overflow: "hidden"` (same fix applied to `ShipmentDetailSidebar`'s Explorer sidebar, which had the identical gap) so the inner `<nav>`'s pre-existing `overflowY: "auto"` actually has a bounded height to scroll within. `NavBtn` gained an optional `foldable`/`open`/`onToggleFold` prop (a chevron rendered inside the button, `stopPropagation`d so it doesn't also trigger navigation) — Dashboard and Integration Board now collapse/expand their children the same way Master Data and Organization already did, and all four groups now default to **collapsed** (`useState(false)`) instead of expanded.
- **Icon replacement continued past v0.34.1's sidebar/settings-only scope**: shipment entry (`ShipmentFormPage.jsx`), shipment details (`ShipmentDetailPage.jsx` and its exported sub-components, `ShipmentHistoryPage.jsx`), the Dashboard (`DashboardPage.jsx`), the persistent `ShipmentHeaderBar.jsx`, and the shipment detail Explorer sidebar (`shipmentSections.js`) had their recurring close/warning/package/edit/check/clipboard/refresh/ship emoji swapped for the existing MingCute icon set. Six new icons were added to `Icon.jsx`: `IconLock`, `IconUnlock`, `IconEye`, `IconArrowUp`, `IconArrowDown`, `IconForbid` (source SVGs vendored under `mingcute-icons-main/svg/system/` and `svg/arrow/`). `ActionMenu.jsx`'s per-item `icon` field and `ShipmentHeaderBar.jsx`'s `IconTile` row both now render via `AnyIcon` (string-or-component), so every existing `items`/tile array in the app can upgrade one entry at a time without a full rewrite. A few icons were searched for and not found in MingCute (anchor, magnifying-glass/search) and are intentionally left as emoji, along with the messaging/EDI icon cluster and several page-specific one-off glyphs — a disclosed scope boundary, not every emoji in these files was converted.
- **Two standing recovery/test admin accounts**: `fallback-admin@cargodesk.local` (break-glass admin, created via the normal `POST /api/users` flow, meant to stay stable) and `claudeagent@localhost` (Claude's own account for CDP/browser verification — safe to reset its password between sessions). Documented next to the existing default-seed-admin note.

## Recent changes (v0.34.1 "Ledger")
- **Sidebar icon set** replaced with real SVG icons from MingCute (Apache-2.0) instead of emoji, via a new `components/primitives/Icon.jsx` (`Icon` wrapper + one small component per icon, e.g. `IconDashboard`, `IconShip` — `currentColor` fill so they inherit the nav item's text color, `size`/`color` override props). `NavBtn` (`App.jsx`)'s `icon` prop is now a component reference (`icon={IconShip}`), not an emoji string — instantiated internally as `<IconComp size={fs+3} color={iconColor} .../>`, where `iconColor` is a rare per-item override (used once, for the always-red Sanctioned Customers icon). Also fixed everywhere the ⚙ settings glyph appeared: `ActionMenu.jsx`'s shared trigger button (used across Shipments/Carriers/Contracts/Space Configurations/etc.), the header's Application Settings menu item, the command palette, and the Kanban board's WIP-limit/Board Settings buttons — all now render MingCute's actual gear-shaped `settings_3_line` icon rather than its sliders-style `settings_2_line` alternate, since "cog/wheel" means an actual gear, not sliders. A new `AnyIcon` helper (`Icon.jsx`) renders either a plain emoji string or an icon component from the same object slot, so lists that mix upgraded and still-emoji entries (`MenuItem`, the command palette, `AboutPage`'s feature cards) only needed their settings-related entry touched, not a full rewrite. Scoped to the sidebar and the settings icon only this pass; the many smaller inline emoji elsewhere (edit/delete/warning glyphs, status badges) are unchanged. The vendored `mingcute-icons-main/` reference folder was trimmed from ~24MB/3,324 SVGs down to just the ~30 files actually used (plus LICENSE/README) — the workspace tooling (`packages/`, `react/`, `scripts/`, `update/`, lockfiles) was removed since the icon paths are now self-contained in `Icon.jsx` and don't depend on that folder at runtime.

## Recent changes (v0.34.0 "Ledger")
- **Accrual/posting state machine + GP variance** (`TKT-83O41G`, Epic `TKT-A5LUPD` phase 2 of `TKT-6QT30S`): `shipment_cost_lines` gains a `status` lifecycle (`accrued` → `actualized` → `posted`) plus `actual_amount`/`actual_exchange_rate`/`actualized_at`/`actualized_by`/`posted_at`/`posted_by`. New routes `PATCH .../cost-lines/:id/actualize`, `PATCH .../cost-lines/:id/post`, `POST .../cost-lines/post-batch` (`routes/shipment-ops.js`); the existing `PUT`/`DELETE` cost-line routes now 409 once a line is `posted` ("add a new adjusting line instead"). `mapCostLine` computes `actualAmountUsd`/`varianceUsd`. `CostLineRow` shows a status pill (Actualized/Posted, variance in the tooltip) and gates Edit/Delete/Actualize/Post in its `ActionMenu` by status; new `CostLineActualizeModal`. `ShipmentAccountingGpPage.jsx` rewritten around Estimated (every line's original accrual) vs Actual (actualized/posted lines use their real amount, still-accrued lines fall back to the estimate) vs Variance, by charge code — "by office" is a shipment-level EMO/IMO context line, not a real per-line dimension, since cost lines carry no `office_id`.
- **Per-container invoicing + automated charge codes** (`TKT-OK5H34`): per-container invoice generation (`splitPerContainer` in `generateInvoices()`, `src/utils/invoiceGenerator.js`) already existed from an earlier pass; this wave adds the "automated charge codes registry" — new `charge_code_definitions` table (`code`, `label`, `trigger`, `amount`, `currency`, `unit`, `is_active`) managed via a new **Master Data → Charge Codes** page (`MdmChargeCodesPage.jsx`, gated on `canManageConfigs`). Only trigger today is `per_container_split`: when an Invoice Entry split-per-container generation runs, every active definition with that trigger auto-injects a matching SELL `shipment_cost_lines` row (`source: 'automated'`, new `Badge` color) into every container that doesn't already have one from that definition — e.g. a $10/container "Containerized Invoicing" fee — reusing the existing `generateInvoices()`/FR01 pipeline rather than a parallel one. **Caught mid-implementation**: the Invoice Entry page's `runGenerate()` only refreshed the document list (`loadDocs()`) after generating, not the cost-line list (`load()`) — a second "Generate Invoice, split per container" click on the *same page instance* (no reload) still saw the stale pre-injection `lines` state and re-injected duplicate automated charges. Fixed by also calling `load()` after `generateInvoices()` resolves.
- **Container cargo manifest — pallet/box breakdown** (`TKT-EMFIBR`): new self-referencing `container_packages` table (`container_id`, `parent_id` nullable, `description`, `quantity`, `position`) — arbitrary nesting depth, not a fixed Pallet→Box model, per the 2026-07-17 scoping decision. `description`+`quantity` only; weight/HS code deliberately stay on the container itself (`containers.cargo_description`/`gross_weight_kg`/`volume_cbm` are unchanged and remain the source of truth for VGM/cost lines/compliance elsewhere — this is a supplementary detail view, not a rollup). New `GET`/`POST /api/containers/:id/packages`, `PUT`/`DELETE /api/container-packages/:id` (delete cascades to the whole sub-tree). New recursive `ContainerPackagesPanel.jsx`/`PackageNode` component (first recursive-tree UI in this codebase — closest prior analog, Kanban's `parent_id` ticket nesting, isn't deeply recursive in its own UI) opened via a new 📦 button per row on the Cargo page.
- **CPI (Carrier Payment Indicator) + milestone automation** (`TKT-OZD4V8`, unblocked this wave — CPI data model resolved as **per-cost-line**, not per-shipment, since a shipment can mix Prepaid/Collect charges): `shipment_cost_lines` gains `payment_indicator` (`Prepaid`/`Collect`, default `Prepaid`); editable in `CostLineForm`, shown as a small badge in `CostLineRow` (only when `Collect`, matching the existing VAT-badge "only show the exception" idiom), and broken out as a new "By Payment Indicator (CPI) — who pays where" table on `ShipmentAccountingGpPage.jsx` alongside the existing by-charge-code one. New shared helper `autoCompleteMilestone(shipmentId, milestoneKey, note)` (`server.js`) wires three external events into the existing `shipment_milestones` lifecycle instead of requiring a manual click — no-ops if the step is already completed (a manual completion is never silently overwritten) or doesn't exist yet (init hasn't run): (1) a successful EDI carrier booking confirmation (`routes/edi.js`) completes `booking_confirmed`; (2) every container on the shipment logging the same `container_events` type completes `cargo_gated_in` (all "Gate In") / `cargo_released` (all "Gate Out") (`routes/shipments.js`); (3) every container reaching `vgm_status='Submitted'` completes `si_submitted` — VGM is declared alongside Shipping Instructions in real booking workflows, so this reuses that existing step rather than inventing an untracked one.
- **Parties & Offices — default-edit-mode redesign** (`TKT-PNFO5O`, per explicit user direction: *don't* drop the modal for Parties): Offices (EMO/IMO/Controlling) are now **inline-editable** `<select>`s directly on the page (new `OfficeInlineSelect`, commits immediately via a full-shipment-record `PUT`) — no modal. Parties (Shipper/Consignee/Notify/Principal) **keep** the existing "✎ Edit" → modal flow (`PartiesEditForm`, trimmed from the old combined `PartiesOfficesForm` which handled both sections). `PartiesOfficesPanel` now self-fetches `offices` directly rather than receiving Offices-section state from a parent modal.
- **Auto-validate/auto-save on section switch** (`TKT-OJYO71`, first example: Cargo page's Add/Edit Container modal): new `src/navigationGuard.js` — a tiny single-slot pub-sub (`setNavigationGuard`/`clearNavigationGuard`/`runNavigationGuard`) an open in-page form registers itself against. `ContainerForm` (`ShipmentDetailPage.jsx`) converted to `forwardRef` + `useImperativeHandle` exposing `trySave()`: on an invalid attempt it surfaces the existing inline `FieldErr` markers (via `setTouched`) *and* returns a toast-ready message naming exactly which fields are incomplete/conflicting; on success it saves and lets navigation proceed. The root `navigate()` in `App.jsx` is now `async` and calls `runNavigationGuard()` **before** the pre-existing dirty-form-discard confirm — deliberately scoped to the primary `navigate()` call path only, not the browser back/forward `hashchange` handler (a documented, intentionally incremental limit, not an oversight).
- **Services loading-state fix, div `id` instrumentation, Hermes Agent research**: `ServicesPanel`/`ShipmentDetailSidebar`'s services nav both briefly rendered "nothing ordered" during their first `shipment_services` fetch (same `[]`-vs-`null` gap fixed elsewhere before) — both now track loading as `null` until resolved. Stable `id` attributes added across every shipment sub-page's fields/rows/buttons (`{page-prefix}-{field}` convention, e.g. `shpcond-*`, `shpctr-${c.id}-row`) — five shared primitives (`Btn`/`Inp`/`Sel`/`Textarea`/`DatePicker`) gained `id` passthrough support to make this possible without hand-wrapping every instance. `TKT-A354CH` (Hermes Agent spike): confirmed real (MIT-licensed, Nous Research, native Windows/Linux/macOS/WSL2 installers, no admin rights required) via `WebSearch`/`WebFetch`; full install instructions documented in a new **AI Agent** section of the in-app User Manual, but the actual install attempt was blocked by Claude Code's own auto-mode classifier as unattended remote-script execution (a second layer of protection independent of prior user approval) — end-to-end verification against a running instance is left for the user to complete. `TKT-43W2WA` (Hermes Agent Integration epic) assessed as needing **no new code**: the AI Agent's existing OpenAI-compatible "Custom Local" provider preset (`routes/ai.js`'s `isAnthropicEndpoint()` gate) already covers exactly this integration shape.

## Recent changes (v0.33.0 "Gangway")
- **Unloading Service page** (`TKT-130OSZ`, reuses `LoadingServicePage.jsx`): Unloading is structurally identical to Loading (same per-container planned date/time + sequence + notes, same carrier-attachment-or-generate document flow), so it shares the component rather than duplicating it — `LoadingServicePage` now takes a `serviceType` prop (`"Loading"` or `"Unloading"`) that drives everything type-specific: the doc-type code (`DOC_CODE_BY_TYPE = { Loading: "LP01", Unloading: "UP01" }`), the plan label (`PLAN_LABEL_BY_TYPE`), the service-matching filter, empty-state text, and filenames. The underlying `shipment_loading_plan_lines` table needed **no schema change** — it was already keyed generically by `service_id`, not hardcoded to Loading. `BESPOKE_SERVICE_TYPES` in `shipmentServicePages.js` (renamed from `BUILT_SERVICE_TYPES`/`isBuiltServiceType` → `isBespokeServiceType`) now lists both types; App.jsx's routing-switch block picks `LoadingServicePage` for either. A new `DOC_TYPES` entry, `UP01` "Unloading Plan", sits alongside `LP01`; `buildLoadingPlanHtml` (`src/utils/invoiceGenerator.js`) gained an optional `planLabel` param (default `"Loading Plan"`) so the same builder produces either document's title/section-label text — `dispatchDocBuilder`'s `"UP01"` case just calls it with `planLabel: "Unloading Plan"`.
- **Generic service detail page** (`TKT-XBSF86`, `src/pages/GenericServicePage.jsx`, new): replaces the WIP placeholder for the other 7 service types (VGM, Haulage, Fumigation, Storage, CY Storage, Warehousing, Pickup/Delivery, Customs Clearance) — deliberately **not** tailored per type. Same vendor/status/dates recap header as `LoadingServicePage`; a bigger `Textarea` (gained an optional `disabled` prop, previously missing on that shared primitive) bound to the **same** `shipment_services.notes` column `ServicesPanel` already shows on Overview — no new table, just more room to write; and a generic produced document (`buildGenericServiceDocHtml`, `invoiceGenerator.js`) saved under the existing catch-all **`OT`** (Other) doc type. Reusing "OT" rather than minting a new tracked type per service type was a deliberate call — a shared type per service would either collide across services that share one global doc-type slot, or (if made per-side-per-type like `LP01`/`UP01`) require statically pre-registering ~16 more rows on **every** shipment's Documents readiness page regardless of whether that shipment ordered any of them. `ServiceWipPage.jsx` is now fully dead code (no service type routes to it anymore) and was deleted.
- **DatePicker `withTime`** (`src/components/primitives/DatePicker.jsx`): optional prop — a native `<input type="time">` rides alongside the calendar in the same popover; `value` becomes `"YYYY-MM-DDTHH:mm"` instead of a bare date. The calendar/nav logic internally still operates on just the date part (`datePart`/`timePart` derived from `value`), so every other existing `DatePicker` call site across the app is unaffected — the prop defaults to `false`. Picking a day defaults the time to `09:00` the first time; reopening lets the time be adjusted independently via the time input without re-picking the date. Used by `LoadingServicePage`'s planned date/time field; old date-only values (10-char strings, no `T`) still render fine everywhere that reads `plannedDate` — no migration needed, it's just a `TEXT` column either way.
- **Services loading-state fix** (found right after shipping the above): `ServicesPanel` (Overview) and `ShipmentDetailSidebar`'s Export/Import Services nav rows each self-fetch `shipment_services` independently, and both started from `useState([])` — indistinguishable from "confirmed, nothing ordered" during the fetch's first second or two, so a shipment with real services briefly rendered as if it had none. Both now init to `null` and track `loading = services === null` until the first fetch resolves: `ServicesPanel`'s `ServiceColumn` shows a small `Spinner` (`size="sm"`) instead of the "No X services ordered yet" text; the sidebar shows a one-line "Loading services…" placeholder with a spinner exactly where the Export/Import Services group renders once loaded, instead of silently omitting it. Neither resets to `null` on a post-mutation reload (only the true initial fetch) — creating/advancing/deleting a service still feels instant, no flicker.

## Recent changes (v0.32.0 "Stevedore")
- **Export/Import Services dedicated pages** (new Epic `TKT-TBS7QD`, sits alongside — not nested under — the FCL epic `TKT-A5LUPD`, linked via a "Relates to" ticket-link): ordering a service from `ServicesPanel` (Overview) now makes a dedicated nav entry for that specific service type appear in the shipment sidebar, under new "Export Services" / "Import Services" parent rows that are only visible once at least one service is ordered on that side. `src/shipmentServicePages.js` (new, mirrors `shipmentSections.js`'s export shape) holds `SERVICE_TYPES` (now canonical — `ServicesPanel.jsx` imports it rather than defining its own copy), `BUILT_SERVICE_TYPES` (`["Loading"]` so far), and precomputes the full side×type page-key/hash/label combinatorial set (20 entries: 10 types × 2 sides, "Other" excluded — it's free text per instance, never a catalog page) even though only a subset is ever visible on one shipment. This is a genuinely **dynamic per-shipment** nav shape (unlike the fixed `shipmentSections.js` array), so `ShipmentDetailSidebar` (`App.jsx`) self-fetches `shipment_services` (own `useEffect`, refetches on `shipment.id`/`currentPage` change) purely to decide which rows to show — a new tiny pub-sub `src/servicesBus.js` (same shape as `toast.js`) lets `ServicesPanel` (Overview, cousin component, not parent/child) signal an immediate nav refresh right after ordering, instead of only updating on the next navigation. Routing: a new two-segment hash `shipments/:id/services/:side/:type` parsed by its own regex in `parseHash` (parallel to Accounting's existing two-segment pattern) resolving through `SERVICE_SUBPAGES`; the routing switch handles it with **one generic block** (reads side+type from `SERVICE_PAGE_INFO[page]`, renders `LoadingServicePage` if `isBuiltServiceType(type)` else the shared `ServiceWipPage`) rather than one hardcoded JSX block per type. `SHIPMENT_SUBPAGE_LABELS` absorbs `SERVICE_SUBPAGE_LABELS` so the breadcrumb, page title, and persistent `ShipmentHeaderBar` mount gate (all keyed off that one object's truthiness) pick up service pages automatically with no separate changes needed.
- **"Loading/Unloading" split** (`TKT-6292VK`): the old combined `ServicesPanel` type is now two separate types, "Loading" and "Unloading" — existing `shipment_services` rows saved with the old combined label are free text and keep displaying it unchanged; no data migration.
- **Shared WIP placeholder** (`TKT-S0W8S4`, `src/pages/ServiceWipPage.jsx`): every ordered service type without a dedicated page yet (all of them except Loading, for now) renders this — same visual language as the pre-existing `UnderConstructionPage` (org pages) but a separate component, since threading org-specific props into that one wasn't worth it for ~20 lines.
- **Loading Service page** (`TKT-TR6OBR`/`TKT-X3SA2E`, `src/pages/LoadingServicePage.jsx`): the first real dedicated page. Self-resolves the matching `shipment_services` row (side + `serviceType === "Loading"`, non-cancelled) then fetches its per-container loading plan from a new `shipment_loading_plan_lines` table (`PRIMARY KEY (service_id, container_id)` — no synthetic id needed, a container only ever has one plan line per service). `GET`/`PUT /api/shipments/:id/services/:serviceId/loading-plan[/:containerId]` (`routes/shipment-ops.js`) — GET always `LEFT JOIN`s every current container so the table shows one row per container even before any plan data exists (same "list what should exist, backed by a maybe-absent row" idiom `cutoffState()` already uses for compliance badges); PUT is a manual check-then-insert-or-update (no `ON CONFLICT` precedent elsewhere in this codebase, so matched existing style rather than introducing one). Each row: planned loading date **and time** (`DatePicker` with the new `withTime` prop — see below), sequence order, notes — inline-edited, saved on change/blur via a small per-row `LoadingPlanRow` component (local draft state so typing doesn't fire a save per keystroke). `planned_date` stores `"YYYY-MM-DDTHH:mm"`; older date-only rows (10 chars, no `T`) still render fine everywhere (`LoadingServicePage`, `buildLoadingPlanHtml`) — no migration needed, both formats are just a `TEXT` column. A new tracked `DOC_TYPES` entry, `LP01` "Loading Plan" (`App.jsx`), gets populated two ways, both landing in the same `shipment_documents` slot: uploading the carrier's own emailed plan (reuses the existing generic upload endpoint, same as `DocumentsModal`'s "Upload External Document") or a "⚡ Generate Loading Plan" button that builds an HTML doc from the structured table via a new `buildLoadingPlanHtml` builder. That builder lives in `src/utils/invoiceGenerator.js` (not `App.jsx`) alongside `buildFreightInvoiceHtml`, for the exact same reason: `LoadingServicePage.jsx` needs to call it, and `App.jsx` imports that page, so keeping it `App.jsx`-private would be circular. `dispatchDocBuilder`'s `"LP01"` case also uses it for the generic Documents-page "⚡ Generate" picker, minus `loadingPlanLines` (that picker has no concept of "service") — still renders a sensible template with blank planned dates rather than nothing.

## Recent changes (v0.29.0 "Bearing")
- **Persistent Shipment Header**: `src/components/shared/ShipmentHeaderBar.jsx` mounts once in `App.jsx` (above the page switch, guarded by `(page === "detail" || SHIPMENT_SUBPAGE_LABELS[page]) && selectedShipment && isEnabled(page)`) so it's visible on Overview and all 8 promoted sub-pages. Row 1: ID (📋 copy-to-clipboard) · FCL/LCL · POL→POD · ETD/ETA · DG badge (only when a container is flagged). Row 2: Incoterm, Routing (`routingTerm`), Vessel/Voyage, Shipper, Consignee, Contract, TEU, Loop (`shipment_schedules[0].service` — self-fetched, no dedicated `loopCode` field exists). Row 3: a Door → POL ──carrier── POD → Terminal journey bar reusing `CommandCenterView`'s existing node visual language (same `LOC_FULL`/routingTerm-split parsing) rather than a new one — location type (Door/CY/CFS) labeled above the dot only for inland extensions, full location names primary with UNLOCODE demoted to a caption. Self-fetches `shipment_legs` to resolve the actual first/last **SEA** leg for the Port nodes and carrier caption — `shipment.pol`/`pod` are the journey's overall bookends (`legs[0]`/`legs[-1]`), not the same thing when there's a Door pickup or a multi-leg TSP journey.
- **Dedicated Services** (Epic `TKT-A5LUPD` → Story `TKT-9DGDNP`): new `shipment_services` table (`side` Export/Import, `service_type`, `status` Requested→Confirmed→Completed/Cancelled, `vendor_id`/`vendor_name`, `office_id`, `requested_date`/`confirmed_date`/`completed_date`, `notes`) with `GET`/`POST`/`PATCH`/`DELETE /api/shipments/:id/services` in `routes/shipment-ops.js`, `mapService` joining `office_code`/`office_name`. `src/components/shared/ServicesPanel.jsx` — self-fetching, embedded directly on the Overview page (deliberately **not** a promoted sub-page, per explicit user direction — it's meant to stay visible as a dashboard, unlike everything else that got promoted this session) — renders two columns (Export/Import), each with a "+ Request Service" modal (service type, vendor via `CustomerCombobox`, office defaulted to `shipment.emoOfficeId`/`imoOfficeId` per side via the same `offices.filter(o => o.department === 'SE'|'SI' && o.isActive)` pattern already used in `ShipmentFormPage.jsx`, requested date, notes) and inline Confirm/Complete/Cancel status buttons. Status transitions stamp `confirmed_date`/`completed_date` server-side and log through `logEntityEvent('service', ...)` — same generic audit mechanism as cost lines/documents. Deliberately **not** linked to `shipment_legs` (a leg tracks physical routing, a service tracks commercial ordering/vendor/status) and vendor rows are **not** sanctions-screened (`screenShipmentById` only checks shipper/consignee/principal by a hardcoded field list) — both documented as known follow-ups in `TKT-E64LKG`.
- **Schedules page overhaul** (`ShipmentSchedulesPage.jsx`): now shows **Route Legs** (`LegsTable`, imported from `ShipmentFormPage.jsx` — the exact same live-editing component used in the full shipment form, `showContractCols={false}` hides Contract Type/No. here), **Schedule History**, then `RouteSummaryBar` (relocated from Overview — see below). Two real bugs fixed: (1) legs now **auto-order** Pick-up-first/SEA-middle/Delivery-last on every `addLeg`/`saveLeg` (`orderLegs()` helper, stable sort by `LEG_TYPE_RANK`, re-stamps `legOrder` and persists via `Promise.all(api.legs.update(...))`) — previously a new leg always appended at the end regardless of type, landing after an existing Delivery leg; (2) **"Add Sailing" is TSP-aware** — `applySailingToLegs()` (now living in `ShipmentSchedulesPage.jsx`, not `SchedulesPanel`) mirrors `ShipmentFormPage`'s own `applySailingToLegs` but operates via live `api.legs.*` calls against an **existing** shipment's already-persisted legs instead of local draft state; a multi-leg (`sailing.legs.length > 1`) sailing updates the first SEA leg and replaces any trailing ones with fresh legs per remaining segment, while a direct sailing collapses back to one SEA leg **and resets pol/pod** (previously left pod stuck on a stale TSP transshipment hub if a direct sailing was picked after a TSP one). "Add Sailing" button moved next to the Route Legs section header. The old always-expanded Sailings box is renamed `ScheduleHistoryPanel` (still exported from `ShipmentDetailPage.jsx`) — now a **read-only** SAVED/REMOVED audit trail (`GET /api/shipments/:id/schedule-events` reads `entity_events WHERE entity_type='schedule'`, unmapped/snake_case rows same as `cost-line-events`) instead of the add/remove UI, which moved to `ShipmentSchedulesPage.jsx` itself. Follow-up ticket `TKT-E64LKG` tracks renaming the page to "Contracts & Schedules", adding contract attachment here, and converting history to a button-opens-modal pattern.
- **`RouteSummaryBar`** (`ShipmentDetailPage.jsx`, exported): the old grid-based Pick-up/POL/POD/Delivery route panel, extracted out of the Overview page entirely (self-fetches `shipment_legs` + contract carrier fallback) and relocated to the Schedules page only.
- **Overview page consolidation**: `ShipmentDetailPage.jsx` shrunk to just the View Only banner + `ServicesPanel` — everything else (Messages/Share/Refresh/EDI/Edit actions, header identity/status, space config, route summary, cost/schedule/milestone/ticket pointer links, history, and — as of v0.30.0 — Contract & References and Cargo Details) was relocated to `ShipmentHeaderBar.jsx`, a dedicated sub-page, or removed as a redundant pointer link. `ShipmentHeaderBar.jsx` Row 1 also carries an iOS App-Library-style `IconTile` icon cluster (Messages/Share/Refresh/EDI/Edit, max 2 rows, custom hover tooltips — not native `title`) plus two mutually-exclusive badges: `⚠ Contract Mismatch` (Central contracts whose route no longer matches) and `🔄 Contract Match Found` (Pending contracts whose free-text `contractRef` now string-matches a real Active contract). Shipment history was promoted to its own page (`ShipmentHistoryPage.jsx`, bottom of the sidebar nav, `GET /api/shipments/:id/events` rewritten to the global `{results,total,limit,offset}` pagination shape).
- **Badge-vs-modal split pattern**: both `ContractMismatchModal` and `PendingRevalidationModal` follow the same shape — `ShipmentHeaderBar.jsx` (mounted once, remounts on every sub-page nav) shows only a lightweight clickable badge that navigates to Contracts & Schedules; the actual interactive modal (with Accept/Change/Dismiss actions) renders only on `ShipmentSchedulesPage.jsx`, which duplicates the same cheap revalidation `useEffect` rather than sharing state, so the fix UI never re-pops on every header remount. `PendingRevalidationModal` is exported from `ShipmentDetailPage.jsx` alongside `ScheduleHistoryPanel`. `ShipmentSchedulesPage.jsx` also restores a **Space Configuration** panel (carrier/pol→pod, contract number, validity, consumed/allocated TEU progress bar) for Central shipments with a linked `allocationId`, sourced from `GET /api/allocations/match` (already computes `consumedTEU`/`remainingTEU` server-side) filtered to the matching `id` — this had been silently dropped during the Overview consolidation above until a follow-up code review caught it.

## Recent changes (v0.31.0 "Ballast")
- **TKT-E64LKG's remaining sibling bugs**: `TKT-MS7WCD` (sailing search after contract selection doesn't scope to the contract's own routing) — `ContractAssignModal.pickContract`'s `matchedRoute` now also carries `hub` (the TSP transshipment port, when `matchedLegs.length > 1`) and `service` (`contract_legs.vessel_service`, already exposed per-leg via `mapLeg` — no backend change needed). Threaded through `ShipmentSchedulesPage.jsx`'s `routeOverride` into two new optional `SailingPickerModal` props, `expectedHub`/`expectedService` — when set, renders an info line and **sorts/badges** matching sailings first rather than hard-filtering (a hard filter would dead-end the mock/demo data, which generates hubs unrelated to any real contract). `TKT-T0HUIF` (interrupting the flow at schedule selection leaves a committed contract with no confirmation) — found already resolved by the `confirmCloseSailing` dialog shipped in v0.29.0; no code change, ticket just corrected on the board. `TKT-UONN72` (manual contract types only offer a bare reference field) — SPOT/Pending/Customer Own now collect a `CarrierCombobox` and Valid From/To (`DatePicker`) alongside the existing free-text reference; two new nullable `shipments` columns, `contract_valid_from`/`contract_valid_to`; an amber "⚠ Expired" badge shows next to the contract ref on `ShipmentSchedulesPage.jsx` once `contractValidTo` has passed (Central contracts excluded — they don't carry these fields).
- **Schedule History staleness fix** (found via a live test, no pre-existing ticket): `shipment_schedules` had no update path at all (`GET`/`POST`/`DELETE` only), and `syncShipmentFromLegs` — which keeps `shipments.etd`/`eta` in sync with `shipment_legs` on every leg change — has zero awareness the table exists. A carrier-driven ETD/ETA correction on an already-scheduled SEA leg therefore updated the shipment/header/legs table everywhere except the "Saved Sailing" audit record shown in Schedule History, which silently kept the stale original values with no warning the two disagreed. New `PUT /api/shipments/:id/schedules/:scheduleId` (`routes/shipment-ops.js`) updates the schedule row **and** the backing SEA leg(s) (first leg gets vessel/voyage/etd/carrier, last leg gets eta — handles both direct and TSP sailings) in one call, then calls `syncShipmentFromLegs`. Logs one `logEntityEvent('schedule', id, 'UPDATED', field, oldVal, newVal, ...)` per changed field, reusing the exact field/old_value/new_value diff mechanism `CostLineHistoryModal` already used for cost lines — schedule events previously only ever logged whole-row `SAVED`/`REMOVED` snapshots, never a diff. A new pencil (✎) action appears on the locked SEA leg row in `LegsTable`/`LegRow` (`ShipmentFormPage.jsx`, only when a new `onUpdateSchedule` prop is passed — only `ShipmentSchedulesPage.jsx` passes it) opening a lightweight "Update Schedule" modal, replacing the only previous option of removing the SEA leg entirely (cascades: deletes the schedule, unlocks everything, forces a full re-search) for what's usually just a minor date correction. `ScheduleHistoryPanel` (`ShipmentDetailPage.jsx`) now branches on `ev.event_type === 'UPDATED'` to render a real red-old/green-new diff instead of the vessel/pol-pod snapshot layout used for `SAVED`/`REMOVED`.
- **Cargo Ready Date guard** (new business rule, user-requested): in the live `PUT /api/shipments/:id` handler, when the incoming `cargoReadyDate` now falls after the effective `etd` **and** the shipment actually has something booked (`contractId` set or a `shipment_schedules` row exists — a plain mismatch on an unbooked shipment is a no-op), the request clears `contractId`/`contractRef`/`allocationId` (`contractType` is deliberately left as-is — lands on the same "contract type set, no ref yet" empty state `ShipmentSchedulesPage.jsx` already renders for a fresh shipment), deletes any `shipment_schedules` row with an audited `REMOVED` event (`reason: 'CRD updated past ETD'`), and forces `status` to the existing `Requires Review` value. Response carries `scheduleDropped: true` for a frontend warning toast.
- **Kanban ticket version backfill**: 78 tickets had their `version` field filled in or corrected by cross-referencing titles against `src/version.js`'s `CHANGELOG`, version-tagged comments in `server.js`'s migration array (e.g. `// v0.20.0 — shipment form Phase 1: missing operational fields`), and `AboutPage.jsx`'s per-column schema notes (e.g. `"Added v0.9.0"`) — including correcting four tickets mistagged `0.17.1` (a one-line FX-hotfix release) that actually belonged to `0.17.0`/`0.18.0`, and eight route-extraction sub-tickets under `TKT-VC28ND` that carried the literal placeholder string `"next"` instead of the `0.23.0` release they actually shipped in. ~54 smaller internal/infra tickets (Kanban housekeeping, AI-agent sub-tasks, Cypress test suites) were deliberately left blank rather than guessed — no confident match found in any of the three sources.

## Recent changes (v0.30.0 "Fairway")
- **FCL container compliance trio** (Epic `TKT-A5LUPD`: `TKT-FT8S9F` Demurrage/Detention, `TKT-5L6NS6` VGM, `TKT-4KQ9OL` CY cutoff): six new nullable columns on `containers` (`vgm_weight_kg`, `vgm_status` default `'Pending'`, `vgm_cutoff`, `cy_cutoff`, `origin_free_time_days`, `dest_free_time_days`) — no new tables, `container_events` already covers the event-log dependency. `cutoffState()` in `server.js` (used inline in `mapContainer`) computes VGM/CY badge state (`none|ok|amber|red|closed-ok`) purely from the row + today, no join needed; `closed-ok` once `vgmStatus === 'Submitted'` regardless of date. `deriveFreeTime()`/`freeTimeWindow()`/`groupContainerEvents()` in `routes/shipments.js` compute demurrage/detention state from a **batched** `container_events` join across `GET /api/containers` (one query for the whole list, not N+1) — **`[ASSUMPTION]`**: origin window anchors on `Gate In`, closes at `Sailed`; destination anchors on `Discharged`, closes at `Gate Out` — this follows the ticket's literal wording, not necessarily the classical trade definition (origin = `Empty Pickup → Gate In`); flagged for correction if wrong. `POST`/`PUT /api/containers` apply the same derivation to the single affected row so a freshly saved container doesn't show a stale badge until the next list reload. `ContainerForm` gains two new numbered sections (⑤ Compliance & Cutoffs, ⑥ Demurrage & Detention — Free Time, finally using the already-imported-but-unused `DatePicker`). `CUTOFF_STATE_VARIANT`/`COMPLIANCE_STATE_LABEL`/`worstState`/`worstComplianceState` in `tokens.js` map a state string to a `Badge` variant/label and pick the worst of a list — `ShipmentContainersPage.jsx` stacks up to 3 badges (VGM/CY/combined-Free-Time) in a new Compliance column; the Overview compact Cargo preview (before it was removed, see below) used a single worst-of-all-four badge instead, since that row has no room for three.
- **Contracts & Schedules polish** (`TKT-E64LKG` remaining scope — items 1/2, rename + contract attachment, already shipped in v0.29.0): Schedule History collapsed from an always-expanded box into a small `⏱ History` button that opens the **same** `ScheduleHistoryPanel` inside a `Modal` — the panel gained a `forceOpen` prop that skips its own header/toggle/card chrome and renders just the existing event-card body, so the underlying fetch/render logic is untouched, only where it mounts changed. Contract and Space Configuration render side-by-side (`gridTemplateColumns: "1fr 1fr"`) when a space config is linked, full-width otherwise. The page's outer wrapper no longer caps at `maxWidth: 1100` — the Route Legs table now renders at essentially the same width as the persistent header bar above it (~5px difference in practice) with no column-width changes needed. `RouteSummaryBar` was briefly added to the top of this page in-session and then removed again — it duplicated the persistent header's own Row 3 journey bar, which is visible on this page too since the header mounts on every promoted sub-page.
- **Shipments list / export POD accuracy fix**: `shipment.pol`/`pod` are door-to-door bookends (see the Persistent Header entry below) — for a shipment with a Door pickup or trucked final Delivery leg, the real sea Port of Loading/Discharge can differ (e.g. shipment.pod showing an inland city like Chicago when the actual sea discharge port is New York). `resolveSeaPorts()` in `routes/shipments.js` (`GET /api/shipments`) and a duplicate in `routes/export.js` (`queryShipmentRows`, feeds both the CSV export and the XLSX dashboard export) batch-resolve each shipment's real first/last SEA leg POL/POD in one query across the whole list, exposed as `seaPol`/`seaPod`/`seaPolName`/`seaPodName` alongside the existing raw `pol`/`pod`. `ShipmentsPage.jsx`'s POL/POD columns show the resolved sea port as primary with a small `Door: {pol}` / `→ {pod}` caption when it differs from the door-to-door value (not discarded); the search filter matches against both. CSV export gets dedicated `Door Pickup`/`Door Delivery` columns. **Known remaining gap, not yet fixed**: the margin-by-lane grouping in `routes/export.js` (`buildMarginSummary`) still joins `shipment_cost_lines.pol`/`pod` raw from `shipments` — same underlying issue, different surface, out of scope for this pass.
- **New-shipment form sailing-search + validation fixes** (`ShipmentFormPage.jsx`): the same door-to-door-vs-real-SEA-leg gap above also existed here independently — `const seaLeg = legs.find(l => l.legType === "SEA")` only ever found the **first** SEA leg of a multi-leg TSP journey, so the Route Summary's Port of Discharge, the sailing-search target port, and `LegsTable`'s own footer summary line ("N legs POL → POD") could all show a mid-journey hub instead of the true final port. Fixed by replacing `seaLeg` with `seaLegs`/`firstSeaLeg`/`lastSeaLeg` (mirrors `RouteSummaryBar`'s existing pattern) and reusing the page's own `cLegsForMatch` filter (excludes Merchant's Haulage/Customer Arranged legs) for `derivedPol`/`derivedPod` instead of raw `legs[0]`/`legs[last]`. `applySailingToLegs()` now drops every SEA leg **after** the first before applying a newly-picked sailing's legs (previously only spliced new legs in after the first, leaving stale pre-existing trailing SEA legs — e.g. from a contract's own multi-leg routing — still in the array); the non-TSP branch also now resets pol/pod like the `ShipmentSchedulesPage.jsx` version already did. Separately: a **Customer Arranged** Pick-up/Delivery leg — explicitly the customer's own responsibility, not ours — left incomplete (no POL/POD) no longer blocks `valid`/Create Shipment; `derivedPol`/`derivedPod` skip past it to the next leg inward via the same `cLegsForMatch` filter.
- **Overview further consolidated**: the Contract & References and Cargo Details cards (and their "Show all details" modal) are gone from Overview entirely. Contract & References is promoted to a new dedicated page, `ShipmentConditionsPage.jsx` ("Conditions" in the sidebar, right after Overview) — same read-only content (Contract Type/ID, Incoterm, Booking Ref, B/L Number, conditional Commodity/Declared Value/Notes), now a full page instead of a card-behind-a-modal; `CommodityDisplay` was exported from `ShipmentDetailPage.jsx` for reuse there. Cargo Details (the container preview card) was dropped outright since it duplicated the dedicated Cargo page. Removing both cards left the "Add/Edit Container" and "Containers list" modals on `ShipmentDetailPage.jsx` with zero reachable triggers (their only entry points), so that dead code — `ctrModal`/`ctrListOpen`/`ctrFromList`/`eventsCtr`/`confirmCtr`/`dgPolicy` state, `closeCtrModal`, three `Modal` blocks, and the now-permanently-`false` `isDirty`/beforeunload effect — was removed too. The redundant **Services** sidebar entry was also removed (it anchor-scrolled to the same `ServicesPanel` Overview already shows in-page) — `ServicesPanel` itself is unchanged, still embedded directly on Overview.
- **New div `id`s on `LegsTable`/`LegRow`** (`ShipmentFormPage.jsx`): every cell (`leg-${legId}-${field}`, e.g. `leg-draft_123-pol`) and the Route Summary's POL/POD/transit/PKU/DEL cells (`shpform-route-*`) now carry stable ids for easier DevTools inspection/bug reporting — no behavior change.
- **`PortCombobox.jsx`**: the unselected search-input wrapper gained `paddingTop/paddingBottom: 5` — purely cosmetic, doesn't affect dropdown positioning since `positionDrop()` measures the `<input>` itself via `getBoundingClientRect()`, not the padded wrapper.

## Recent changes (v0.27.0 "Lookout")
- **FCL container lifecycle events** (first piece of the FCL shipment-management push, Epic `TKT-A5LUPD`): `container_events` table logs per-container movement (`Empty Pickup → Gate In → Loaded → Sailed → Discharged → Gate Out → Empty Return`), replacing shipment-level-only milestones as the foundation for demurrage/detention tracking. Routes in `routes/shipments.js` — `GET`/`POST /api/containers/:id/events`, `DELETE /api/container-events/:id`; POST validates `eventType` against the fixed list and logs a `CONTAINER_EVENT_ADDED` row to `shipment_events` (audit trail, same as `CONTAINER_ADDED`/`CONTAINER_UPDATED`). Frontend: new shared `ContainerEventsPanel.jsx` (self-fetching, chronological list + inline log-event form that suggests the next unused event type), opened via a 📋 button on each row in the container list modal (`ShipmentDetailPage.jsx` ~4181). Also fixed a data-entry gap found while building this: `seal_number` existed in the `containers` schema and backend routes but was never exposed in `ContainerForm` — added as a field next to Container Number. Remaining Epic stories (demurrage/detention, VGM, CY cutoff/empty equipment, sequential detail-page reorg) are logged and in Ready.
- **EDI Messaging (carrier booking communication)**: `edi_messages` table stores every outbound/inbound EDI exchange per shipment (`direction`, `message_type`, `status`, raw/parsed payload, `is_mock`); `routes/edi.js` — `GET /api/shipments/:id/edi-messages` + `POST .../booking-request`; `maerskBookingRequest()` mirrors `maerskSchedules()`'s real/mock-fallback shape exactly (reads `maersk_api_key`, `Consumer-Key` header, `AbortSignal.timeout(10s)`, returns `null` on any failure → falls back to `mockBookingResponse()`, tagged `is_mock=1`); confirmed bookings do a targeted `UPDATE shipments SET booking_ref=?`; broadcasts `{type:"new_edi_message"}` over the existing `shipmentSubs` WS infra. Frontend: `EdiMessagesDrawer` in `ShipmentDetailPage.jsx` (mirrors `MessagesDrawer`'s WS+polling-fallback shape; rows show a direction badge + status pill + raw/parsed payload toggle instead of chat bubbles), triggered by a 📡 icon in the shipment header. Settings: `maersk-booking` entry in `AppSettingsPage.jsx`'s `EXTERNAL_APIS` (shares the `maersk_api_key` setting with Maersk Schedules). Tracked under Kanban Epic `TKT-R2NCQJ`.
- **Test-case repository separation + Story links**: test-case items live only in `test_items` (own repository, not mixed into `tickets`); `test_case_links` provides a bidirectional "tests" / "is tested by" link between a Test Case and a Story ticket, surfaced via the shared `TestCaseStoryLinksPanel.jsx` component (used in both `TestCasesPage.jsx` and `KanbanPage.jsx`'s ticket preview). `test_items` carries an optional `shipment_id` so a test case can be linked directly to a shipment.
- **Sailing management hardening**: `applySailingToLegs` sets ETA + carrierCode; TSP multi-leg support splices draft SEA legs for each voyage segment; edit-mode replace-not-append fixed (`Promise.all` deletes all existing schedules before saving new); active sailing highlighted green in `SailingPickerModal` (`✓ Active` badge, `voyageNumber` or `vesselName+etd` match) — applied in both `ShipmentFormPage` and `ShipmentDetailPage`; replace confirmation uses proper `<Modal>` overlay
- **Negative transit days**: `transitDays < 0` renders `⚠ dates` amber badge with tooltip instead of a negative number (both ShipmentFormPage and ShipmentDetailPage)
- **ShipmentsPage refresh**: background poll every 90 s detects new IDs not yet in view; `↻` button with orange badge showing unloaded count; `_overdue` pseudo-status filter chip ("⏰ Overdue") filters `etd < today && not Completed/Cancelled`
- **ShipmentDetailPage refresh**: `↻` button in page header; calls `api.shipments.get(id)` and merges into app state via `onRefresh` prop; `RefreshBtn` component with CSS spin animation
- **Dashboard Contract Consumption**: three-tier fallback (`contractMap → alloc → group.contractRef`) for `contractNumber` and `carrierCode` — contracts with no space config allocation now always resolve correctly
- **Command Center — KPI filtering**: cards (Active / Pending / Review / TEU / Overdue) toggle local `activeFilter` state; shipments list filters and shows all matches; active card shows `✓` highlight + count header with `✕ clear`; `onNavigate` no longer called from cards
- **Command Center — routing bar**: `ShipmentPreviewModal` parses `routingTerm` (e.g. `DR-PT`) to render `Door → POL ──carrier──  POD → Terminal` journey nodes; vessel/voyage + routing term in sub-row
- **Command Center — Integration Board card**: `TicketAlertCard` component fetches `api.tickets.list()` on mount; tabs Overdue / Due This Week; rows show priority dot, ticket ID, title, status badge, days-late counter, assignee avatar; "View board ↗" navigates to Kanban; card only renders when there are overdue or due-soon tickets
- **Command Center — layout**: wrapper changed to `position: fixed` (`top:46, bottom:36, left:240`) escaping `<main>`'s scroll container; CC uses `height: 100%` (dynamic, scales to any viewport); right panel gets `overflow: hidden` — AI chat composer stays visible at all resolutions
- **AI chat drawer**: `overflow: hidden` on drawer panel + `minHeight: 0` on messages div — composer anchored at bottom of right panel
- **api.shipments.get(id)**: `get: (id) => req("GET", \`/shipments/${id}\`)` added to shipments namespace in `api.js`
