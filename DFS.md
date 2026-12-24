# CargoDesk — Design & Functional Specification (DFS)

**Status**: first pass, top-down; last updated 2026-10-21 (v0.91.10 "Plimsoll" plus the unreleased
work after it — DCSA booking with the built-in demo carrier, booking escalations and lane steering,
the main vessel and Requested-vs-Carrier comparison, SPOT rates and margin rules; §5.12 brought up to
date 2026-10-27 for the DCSA message review: Shipping Instructions and VGM as DCSA, the carrier's local
office on the booking; and 2026-10-28 for the carrier's Master B/L, VGM declarations with their evidence, and
the carrier's events and vessel times; 2026-10-29 for the House B/L audit's rules (§5.9), dangerous goods in
the booking (§5.12) and the shipper's DG emergency contact (§5.8); 2026-11-02 for the » Advance bar on shipment
pages (§5.2); 2026-11-06 for the managing offices from the ports, the shipment header's facts and routing after
entry (§5.2), and the space position on Contracts & Schedules (§5.3); 2026-11-17 to 2026-11-20 for carrier offices, the Carrier
Booking's folds, the carrier's door in the booking and the trucker's stops (§5.12) and Master Data → Facilities (§5.6),
all released in v0.91.16 "Gatehouse" on 2026-11-21); 2026-11-22 for the reference data a new installation loads by
itself on its first start (§5.6), released in v0.91.17 "Gazetteer" on 2026-11-22; 2026-11-23 for the booking request's
parties, references and transport document, the freight following Freight Terms until the payment terms are saved (§5.12),
and the House B/L panel's audit controls (§5.9), released in v0.91.18 "Notation" on 2026-11-24; 2026-12-19 for the Dashboard's
Steering views: unsteered bookings, customer performance and the carrier count (§5.3), and for the problems a change elsewhere leaves on
a shipment, kept and pointed at from the bell and the header (§5.2). **Scope**:
whole application, at the level of its major
functional domains and system-to-system data flows — not an exhaustive per-route specification.
**Companion documents**: [`ARCHITECTURE.md`](ARCHITECTURE.md) (technical architecture, module
maps, per-subsystem implementation detail — the authoritative reference for *how* something is
built), [`CLAUDE.md`](CLAUDE.md) (contributor-facing patterns and conventions). This document
answers a different question than either: *what does the system do, for whom, and how does data
move through it* — the classic Design & Functional Specification pair of concerns, DFDs included.

An offline, self-contained HTML copy (same content, diagrams baked in as static SVG — no network
dependency at all) lives at [`documentation/cargodesk-dfs.html`](documentation/cargodesk-dfs.html)
— open it directly in a browser. It is generated from this file: after changing `DFS.md`, run
`node scripts/build-dfs-html.cjs` to rebuild it (diagrams re-rendered offline). The live artifact
version linked from `documentation/README.md` is an older snapshot.

---

## Table of Contents

1. [Purpose & Audience](#1-purpose--audience)
2. [System Overview](#2-system-overview)
3. [Actors & Roles](#3-actors--roles)
4. [Data Flow Diagrams](#4-data-flow-diagrams)
   - 4.1 [Level 0 — System Context](#41-level-0--system-context)
   - 4.2 [Level 1 — Major Process Decomposition](#42-level-1--major-process-decomposition)
5. [Functional Specification by Domain](#5-functional-specification-by-domain)
6. [Design Specification Summary](#6-design-specification-summary)
7. [Data Stores](#7-data-stores)
8. [Glossary](#8-glossary)

---

## 1. Purpose & Audience

This document specifies CargoDesk's functional scope and data flow, domain by domain, for anyone
who needs to reason about the system without reading its source: onboarding, a design review
before a major change, or an external audit. It is deliberately **top-down** — the first pass
covers every major domain at a consistent level of detail, rather than one domain in exhaustive
depth. Where a domain needs deeper treatment later, that becomes its own Level 2 DFD and
functional appendix, added incrementally.

## 2. System Overview

CargoDesk is a single-tenant freight-forwarding operations system covering the full commercial
lifecycle of a sea-freight shipment: quoting, booking, container/cargo management, operational
accounting, space allocation against carrier contracts, multi-list compliance screening, customs
filing, and an AI assistant over all of it. It runs as one Express monolith plus seven extracted
microservices (§6), each independently toggleable between "local" (monolith-owned data) and
"remote" (its own service) per domain — a deliberate, incremental extraction strategy rather than
a single big-bang rewrite.

## 3. Actors & Roles

| Role | Typical user | Scope |
|---|---|---|
| **admin** | System administrator | Full access, including user management, app settings, secrets |
| **operator** | Day-to-day operations staff | Full shipment/contract/booking read-write, no admin config |
| **occ_bk** | Operations/booking desk | Shipment and booking read-write, narrower than operator on admin-adjacent actions; books as instructed after an escalation; attaches spot offers to shipments |
| **occ_ay** (2026-10-20) | Booking escalation desk, export side | Finds an alternative carrier or sailing for an escalated booking and instructs OCC/BK |
| **ccl_co** (2026-10-20) | Booking escalation desk, import side | The same as OCC/AY, from the shipment's import office |
| **trade_ay** (2026-10-20) | Trade analyst for a lane | Takes escalations OCC/AY or CCL/CO pass up: gives an alternative, marks the booking impossible, or sends it back |
| **trade_manager** | Trade-lane owner | Read-write scoped to their trade lane/office; owns credit-hold override authority; maintains Lane Steering and Margin Rules (with admin) |
| **sales** (v0.91.1) | Quoting/pipeline owner | Read-write on Quotes and Opportunities only; deliberately no booking authority (not granted on shipment/booking/EDI/customs-filing writes) |
| **viewer** | Read-only stakeholder | Read access only, scope-limited the same way as other roles |

A user can hold more than one role; `occ_bk`/`occ_ay`/`ccl_co`/`trade_ay`/`trade_manager`/`sales` are
co-equal, non-hierarchical specialty grants (same rank), not rungs on the admin/operator/viewer ladder. Access is further
scoped by office and/or trade lane (`allOffices`/`userOffices`, `scopeItems`) independent of role —
two `operator`s can see disjoint sets of shipments. Since v0.91.1, office scoping also supports a
**Branch or Country grant** — a single admin action that cascades to every office under it
(inheriting new offices added later), with an optional narrower exclusion carved back out —
instead of only ever assigning one office at a time; this same office-scoping mechanism now also
governs Quotes/Opportunities visibility, which had none before. See `USER-MANAGEMENT-REDESIGN.md`
for the full model and ARCHITECTURE.md §8.9 for the underlying mechanics (JWT, idle-timeout, SSO).

## 4. Data Flow Diagrams

### 4.1 Level 0 — System Context

The whole system as one process, with every genuinely external actor and system around it.

```mermaid
flowchart TB
    Users(["Operations Users\n(Admin · Operator · OCC/BK · OCC/AY ·\nCCL/CO · Trade/AY · Trade Manager ·\nSales · Viewer)"])
    Carriers(["Ocean Carriers\n(DCSA Booking · Shipping Instructions ·\nVGM · Track & Trace · spot offers;\nthe built-in demo carrier stands in)"])
    SSO(["Azure AD / Entra ID"])
    SMTP(["Per-Office SMTP\nMail Servers"])
    AI(["Anthropic API"])
    AIS(["aisstream.io\n(live AIS feed)"])
    FX(["Frankfurter FX API"])
    SANC(["US Treasury OFAC +\ntrade.gov CSL"])
    ACC(["External Accounting\nSystem (any)"])

    SYS(("CargoDesk\nSystem"))

    Users -->|credentials / SSO login| SYS
    SYS -->|shipments, contracts,\nreports, documents| Users
    SYS -->|"GL journal-entry CSV\n(downloaded, imported by the user)"| ACC
    SYS -->|DCSA booking requests, Shipping\nInstructions, VGM declarations,\nspot offer requests| Carriers
    Carriers -->|confirmations, notifications,\ntracking events, spot offers| SYS
    SSO -->|ID token / claims| SYS
    SYS -->|outbound email| SMTP
    Users -->|chat queries, document uploads| AI
    AI -->|responses, extracted data| SYS
    AIS -->|vessel position / static data| SYS
    FX -->|daily exchange rates| SYS
    SANC -->|sanctions list sync| SYS
```

**Reading this diagram**: a circle is a process (here, the whole system as one box); a rounded
rectangle is an external entity — something CargoDesk exchanges data with but does not control.
Every arrow is a real, code-traceable data flow (§6 names the exact call sites); none are
aspirational. The accounting-system flow is the only one a person carries by hand: CargoDesk
produces a generic journal-entry file and the user imports it; there is no live connection to any
specific accounting product (§5.11).

### 4.2 Level 1 — Major Process Decomposition

The system broken into its major functional processes and the data stores behind them. Dashed
arrows mark a **toggle boundary** — five of these processes can run against either the monolith's
own local tables or a standalone microservice, per an `app_settings` flag, with no other code path
change (ARCHITECTURE.md §8.1).

```mermaid
flowchart TB
    Users(["Operations Users"])
    Carriers(["Ocean Carriers"])
    Ext(["SMTP · Anthropic AI ·\naisstream.io · FX · Sanctions sources"])
    Acc(["External Accounting System"])

    P1["P1 · Shipment & Cargo\nManagement"]
    P2["P2 · Pre-Booking / Quoting"]
    P3["P3 · Commercial —\nContracts & Space Allocation"]
    P4["P4 · Compliance Screening"]
    P5["P5 · Freight Audit & Payment"]
    P7["P7 · Operations — Kanban/Testing"]
    P8["P8 · Customer / Organization"]
    P9["P9 · Document Generation\n& Distribution"]
    P10["P10 · Platform —\nAuth, Settings, AI Agent, WebSocket"]
    P11["P11 · Finance —\nBilling, GL Export, VAT & FX"]

    D1[("D1 · Monolith DB")]
    D2[("D2 · Contract Service DB")]
    D3[("D3 · MDM Service DB")]
    D4[("D4 · Screening Service DB")]
    D5[("D5 · Kanban Service DB")]
    D6[("D6 · Customer Service DB")]
    D7[("D7 · Doc Distribution DB")]

    Users --> P1
    Users --> P2
    Users --> P3
    Users --> P4
    Users --> P5
    Users --> P7
    Users --> P8
    Users --> P11

    P2 -->|quote converted,\nwith its spot offer| P1
    P1 <-->|DCSA booking,\nspot offers| Carriers
    P1 <-->|space match, where to book\n& steering verdict, consumption,\ncontract costs| P3
    P1 -->|charge lines,\nissued invoices| P11
    P11 -->|GL journal CSV| Acc
    P11 --> D1
    P1 --> P4
    P1 --> P5
    P1 -->|generate B/L, invoice,\npacking list| P9
    P9 -->|email / webhook| Ext
    Ext -->|live data, AI responses| P10

    P1 -.->|reference data,\nmdm_source=remote| D3
    P3 -.->|contract_source=remote| D2
    P4 -.->|screening_source=remote| D4
    P7 -.->|kanban_source=remote| D5
    P8 -.->|customer_source=remote| D6
    P9 --> D7

    P1 --> D1
    P2 --> D1
    P3 --> D1
    P5 --> D1
    P1 <--> P8

    P10 -.->|RBAC + session gate| P1
    P10 -.->|RBAC + session gate| P3
    P10 -.->|RBAC + session gate| P4
    P10 -.->|RBAC + session gate| P7
```

**Reading this diagram**: a rectangle is a process; a cylinder is a data store. `P1`–`P5`, `P7`,
`P8`, `P10`, `P11` are logical processes hosted in the monolith today; five of them (`P3`, `P4`, `P7`,
`P8`, and the MDM lookups every process makes) can be re-pointed at a standalone service and its
own database (`D2`–`D6`) without any other process's code changing — the dashed lines are exactly
that seam. `P9` (document generation) is always split across two real, always-on services
(PDF Render + Document Distribution) regardless of any toggle.

## 5. Functional Specification by Domain

Each domain below: **Purpose**, **Key Functions**, **Roles**, **Primary Data**, and one or two
**Business Rules** worth knowing before touching it. Deep implementation detail lives in
ARCHITECTURE.md §8 (cross-referenced per domain).

### 5.1 Pre-Booking / Quoting & Pipeline (P2)
**Purpose**: capture and price freight demand before a real shipment exists — a two-stage funnel,
an `opportunity` (lead-tracking, pre-pricing) that converts into a `quote` (priced, customer-facing).
**Key functions**: track a lead through New → Qualified → Converted (to Quote)/Lost; create a quote
against a matched contract or spot rate; Draft → Sent → Accepted/Declined/Expired lifecycle;
convert an accepted quote into a real shipment, carrying parties, containers, and cost lines across. The shipment's rules
hold here too (validation phase 2b, ARCHITECTURE.md §8.64): the conversion dialog shows what the quote gives and asks only
for what a shipment still needs (the consignee, Incoterm, commodity, carrier, or an office the office rule can't pick); the
principal follows the Incoterm when the quote names none. What is filled in goes on the shipment only: the quote stays as
the customer accepted it, and the shipment's History lists what was filled in at conversion.
A quote can be **bought on a carrier's spot offer** (§5.13): the quote then takes the offer's carrier
and reference, shows buy / sell / margin, applies the customer's margin rule, and flags a margin under
the rule's minimum. The quote and opportunity lists are filterable the way the Shipments list is: an Excel-style checklist
on each column header, free-text search, sort, and server-side paging (the shared table system,
ARCHITECTURE.md §8.23 — Quotes is its pilot; other lists follow).
**Roles**: operator, occ_bk, sales, admin (write); all roles (read, scope-permitting). `sales`
(v0.91.1) is this domain's dedicated role — owns both objects, no booking authority elsewhere.
**Primary data**: `opportunities`, `quotes`, `quote_lines`; `spot_offers` (a quote's buy side).
**Business rules**: an expired quote cannot be accepted; conversion splits BUY (from the matched
contract, or from the quote's spot offer — a SPOT shipment on the offer's reference) and SELL (from
the quote's own price) cost lines — they are independent figures, not derived from each other. A
quote on a spot offer can't change its carrier, route or contract until the offer is removed. Since v0.91.1 both objects carry an `office_id` and are office-scoped the
same way shipments are (previously neither had any access scoping at all) — the office and any
trade-lane restriction on the acting user's scope both apply. See ARCHITECTURE.md §8.2 and
`USER-MANAGEMENT-REDESIGN.md`.

### 5.2 Shipment & Cargo Management (P1)
**Purpose**: the operational core — everything about moving one shipment from booking to delivery.
**Key functions**: shipment CRUD; multimodal route legs and routing-term derivation; container/
cargo manifest with DG classification; parties (shipper/consignee/principal + flexible additional
roles); milestones; carrier booking lifecycle (DCSA, §5.12); shipment messaging; audit history. A
shipment's vessel, voyage and IMO are its **main** sea leg's (the longest transit), and every place a
sailing is picked or shown marks the main vessel and its feeders (§5.12). A SPOT shipment can carry a
carrier's **spot offer** under its contract (§5.13).
**Roles**: operator, occ_bk (write, scoped by office/trade lane); trade_manager (write within their
lane); viewer (read only).
**Primary data**: `shipments`, `shipment_legs`, `containers`, `shipment_parties`,
`shipment_milestones`, `carrier_bookings`, `shipment_messages`, `shipment_events`.
**Business rules**: one rule set for the shipment on every path (2026-12-04, ARCHITECTURE.md §8.64): a shipment
needs its ports, carrier, contract type (Central: the contract itself), shipper, consignee, principal, Incoterm and
commodity, an active export office and import office, and an ETA not before its ETD; a new one also has its cargo
ready no later than the ETD. An edit runs the same rules: a save that fixes a problem always goes through, other
saves on a shipment with problems wait until it's fixed, and cancelling is never refused. Taking a contract off makes
the shipment Pending (no contract decided). The same save rule holds for the route on every leg change, removing a leg
too: the legs keep their order and dates, each leg starts where the one before it ends, and a sea leg that names a
vessel or voyage names its carrier. A saved sailing arrives after it departs; a container number is on a shipment
once; a service is one of the known service types; and a document is generated only when the shipment has what the
Documents page asks for it (a House B/L laid out by a template excepted). A shipment's space badge (Confirmed/Warning/Exceeded) is recomputed on every
container, booking, or allocation-link change — never a stale, on-demand-only calculation.
Cancelling a shipment cascades to cancel its carrier booking (and, on a confirmed spot booking, accrues
the offer's cancellation or no-show fee, §5.13). Since v0.91.7, write authority on a
shipment's own sub-pages is **per-shipment relative to the acting user's office**, not a blanket
role permission: Schedules/Cargo/Carrier Booking/Shipping Instructions are fixed export-side;
Export/Import Services, Customs Filing and Cost Lines gate by the record's own side; an office on
neither side of a given shipment, or an admin/operator, is unrestricted either way. See
ARCHITECTURE.md §8.6, §8.10, §8.12, §8.26.
**Working through a shipment**: a shipment's pages form one tree (the Explorer sidebar), in an order an
admin sets for everyone. A bar down the right edge of every shipment page (») saves what the page has
unsaved and opens the next item of that tree — the viewer's own tree (no Accounting for a trade manager,
service pages only once ordered), read-only and prerequisite-locked pages included; Alt+→ does the same.
It never skips: after ordering a service on Overview, » goes to the next item, not to the service. A
save that fails keeps the user on the page with the reason; there is no bar on the last item
(ARCHITECTURE.md §8.45). Every other way off a page does the same (validation phase 3, §8.64): the sidebar, the
browser's Back and Forward, the command palette, Sign Out, and the New/Edit Shipment form's way out; a form nobody
touched never holds the page, and leaving never does anything final (posting, reversing, issuing, voiding). Closing
the tab gets the browser's own warning. Signing out after inactivity saves what passes and discards the rest: nothing
is kept on the computer, and the sign-in page names what was discarded. Opening a shipment page re-checks the saved
shipment against today's rules (validation phase 4, §8.64): what no longer passes shows at the field that holds it,
with links to the field and to the other pages that fix the rest; a refused save lists them all. Since 2026-12-19 (validation
phase 5, ARCHITECTURE.md §8.74) the problems are also kept, with their cause, and found when the cause happens: an office
deactivated, a Charge Codes list change or a carrier's time re-checks the shipments that rely on it in the background, and an
hourly re-check catches the rest. The bell's *Needs a fix* lists the shipments a user can see that a change left with something to
fix (what changed, who, when); the shipment header shows "N to fix"; both open the page at the field. Problems old shipments
already had (the first re-check's baseline) show on opening, not in the bell. Parties & Offices and
Conditions are drawn in Trade Horizon Next (§8.65): framed sections with a section nav and one highlighted action (Edit
parties, Edit conditions); Conditions in Terms, Transport document, and Cargo and places; the parties with where each
is, the offices with Export and Import side by side.
**The shipment header** on Contracts & Schedules (for now; every shipment page once the design is approved) always
shows the Principal, Shipper, Consignee and Incoterm, the container count with a dangerous-goods flag beside it, and
the port of loading with its ETD and the port of discharge with its ETA. Once the carrier or AIS reports a departure
or arrival, ETD reads ATD and ETA reads ATA.
**Routing after entry**: the route of an existing shipment is configured on Contracts & Schedules, in the route
table: add, change or remove legs, ports, dates, carrier, vessel and voyage, at any time, not only on the New Shipment
form. The legs read as a rail (main vessel and feeders, sailed or planned, whether they meet); Edit route opens the
table, which runs the Save checks live: a port of loading and discharge on every sea leg, legs that meet end to
end, dates in order, a carrier wherever a leg has a vessel (ARCHITECTURE.md §8.47). Pick-up legs always come before
the sea legs and Delivery legs after them, on screen and as saved, and within each side the merchant's haulage comes
first on a pick-up (then the carrier's to the port) and last on a delivery (after the carrier's from the port); a leg can't leave before the leg before it, so a
pick-up dated after the sailing's ETD has to be corrected before the route saves. Each side has at most one
carrier's haulage leg, and the server refuses any change, from any screen or through the API, that would break the
order or the dates, saying what is wrong and what the order should be. Routes stored before these rules are left as
they are until they are next saved. A change the table refuses is explained in the page's dialog, and the row keeps
what it had. When the route no longer fits the shipment's contract (other ports, another carrier, haulage the contract
doesn't offer), saving says so in the same dialog and, once confirmed, takes the contract off; the shipment then asks
for a contract that fits: a banner on Contracts & Schedules says why the contract came off (the route, the cargo date, a
rebooking with another carrier), who saved it and when, for everyone who opens the shipment, with "Pick a contract that
fits" (straight to the contract search) and "Make it SPOT". It goes when a contract is picked or the type is set to SPOT
or Customer Own (validation phase 2b, ARCHITECTURE.md §8.64). Not while the carrier has the booking (sent or confirmed) on that contract: then the route
can't be saved until the booking is amended with the carrier.
**Splitting a shipment**: some of a shipment's containers can become a part of their own (ARCHITECTURE.md §8.67): a new
shipment, linked to the order's first one and numbered ("Part 2 of SHP-…"), with its own booking, sailing and documents,
since a carrier booking and a B/L each cover one sailing. The part copies the parties, offices, Incoterm, payment terms,
commodity, contract and space configuration, the route and the ordered services, and sails on the same sailing, the
carrier's next one, or one picked later; never the documents, the booking, the Shipping Instructions, VGM, customs filings
or messages. The contract's charges are worked out again on both; lines entered by hand stay on the original. A container
already picked up, or whose VGM went to the carrier, stays, and none moves once the Shipping Instructions or the House B/L
are out. The original's booking then shows it changed since sent (an update, or an amendment once confirmed). When a
carrier confirms fewer containers than asked, Carrier Booking offers to book the rest the same way. Every part links to
the others from the shipment header, and the Shipments list shows "1 of 2". A part can be put back into the order's
first shipment while its containers can still move: the carrier is told first (the first shipment's booking updated, or
amended once confirmed), the part's booking is cancelled once the carrier confirms, and the part becomes Cancelled, "Put
back into SHP-…". If the carrier declines, nothing moves and both bookings stand.
**Copying a shipment**: a repeat order starts from an earlier shipment (ARCHITECTURE.md §8.69), from the Copy icon in the
shipment header or "Copy…" in the Shipments list, one to ten copies at once, each a new shipment with its own number. A copy
always takes what every shipment needs (the parties, the route and carrier without vessel or dates, the Incoterm and commodity,
the offices and the contract) and, when ticked, the containers without numbers, seals or weights (the cargo description, HS
codes and packages stay) and the services as Requested. Never the dates, the sailing, the booking, B/L numbers, documents, the
space configuration or what happened to the original; the contract's charges come in again, charges entered by hand don't.
A completed shipment can be copied. The copy opens on Contracts & Schedules to pick its sailing.
**E-mails when the carrier answers a booking**: an office can e-mail the carrier's answers on its export shipments
(ARCHITECTURE.md §8.68). It is off for every office until an admin switches it on in Organization → Offices → Email Settings and picks
the answers that send one: confirmed, confirmed with changes, rejected or declined, asks for an update, cancellation
confirmed, partly confirmed, and, only if the office opts in, the carrier changing a booking it had confirmed (a roll,
another vessel or new dates). The addresses are typed on each shipment (Carrier Booking → Details, "Told when the carrier
answers"); a shipment with none sends nothing. The e-mail goes from the export office's mail account, with a copy to whoever
sent the booking request, says what the carrier answered (the changes, or its reason) with the vessel, dates and parties, and
on a confirmation carries the Booking Confirmation (BC01), generated then and saved on the shipment's documents. Each carrier
message is e-mailed once; the fold lists the last few sent and any that failed.
**Managing offices**: every shipment has an Export (EMO) and an Import (IMO) managing office. On a new
shipment they fill themselves from the ports: the export office at the port of loading (the import office at the
port of discharge), otherwise the one in that port's country; the user's own office only breaks a tie, and with
several or none the user chooses. An office the user picks is never replaced; an existing shipment changes office
only by hand (Reassign Office). The same rule fills a side left empty when a shipment is created through the API
or converted from a quote (ARCHITECTURE.md §8.46); a side it can't fill on a quote is asked for in the conversion dialog. When the creator's own office is neither managing office, it
becomes the shipment's controlling office, so the creator keeps seeing the shipment they created.
**The principal**: the customer the shipment is billed to. The Incoterm decides it while nobody has chosen one: under a
C or D term (CFR, CIF, CPT, CIP, DAP, DPU, DDP) the seller pays the main carriage, so the shipper is the principal;
under an E or F term (EXW, FCA, FAS, FOB) the buyer does, so the consignee is. A new shipment, one created through the
API and one converted from a quote take that principal when none is given, and it moves with the Incoterm, the
shipper or the consignee on every screen (the New/Edit form, Conditions, Parties & Offices) as long as it is still the
party the Incoterm implied. A principal someone chose (a parent company, a third party, the shipper under FOB) never
moves. Every change of shipper, consignee, notify party or principal is on the shipment's History, and one the
Incoterm made says so. When the new principal is on a contract or space configuration named for another customer,
saving warns (never blocks), and the steering verdict is worked out again (ARCHITECTURE.md §8.51).

### 5.3 Commercial — Contracts & Space Allocation (P3 / P3a)
**Purpose**: the commercial terms a shipment books against, and the physical capacity a carrier has
actually committed.
**Key functions**: contract CRUD (legs, rates, routings, container-type/IMDG filters); contract
matching by route/date/routing-term; space configuration — the TEU a carrier has committed on one
contract record (contract number + reference) for a route and period — with conflict detection;
real-time Confirmed/Pending/Rejected consumption tracking against each configuration. When a
shipment's chosen space is full, the contract picker (since 2026-12-21 the contract lookup's table) suggests another reference under the same
contract number that fits (checking named account, container types, DG and space, and showing the
price difference), or lets the user book anyway after a warning that the carrier may reject it (since 2026-12-13 no
overage reason is asked); how the space was picked (suggested / direct / overbooked) is recorded on the shipment. The Dashboard's
Contract Consumption view groups consumption per carrier + contract number — a bar per contract,
a six-week confirmed trend, and a breakdown per reference showing confirmed, pending, available and
over-allocated space plus how many bookings followed the steering suggestion — in TEU or % of the
allocation. The contracts list is filterable the way the Shipments list is — a checklist on every
column header, free-text search, sort, an "active as of" date, and server-side paging (the shared
table system, ARCHITECTURE.md §8.23). Schedule Search finds contracts for a lane (POL/POD, carrier-haulage
Pick-up / Delivery points — renamed from "Via Origin / Via Destination", a name kept free for the first / last
transshipment port in a planned contract-routing rework — as-of date, carrier, account, routing term) and lets the user request sailings on any result; its results can be
narrowed by column and sorted (including cheapest-first once a container mix is chosen), in the browser.
**Carrier haulage on a contract** (since 2026-11-07): each leg of a contract line is a Pick-up, SEA or Delivery leg,
the same leg types as a shipment's route. A Pick-up leg is the carrier's pre-carriage to the port of loading: it
collects from its places (several, or anywhere), from a kind of place (Door, Container Yard, Terminal, CFS), by a mode
(barge, rail, truck, or any). A Delivery leg is the same after the port of discharge. A line has at most one of each,
the Pick-up first and the Delivery last. A shipment whose route has the carrier collect (its Carrier's Haulage
pick-up leg, wherever it sits in the route) is offered only contract lines whose Pick-up leg serves that place, kind
and mode; the same for the delivery. For example, a barge from a door in Ho Chi Minh City to the Vung Tau terminal
before the sea leg to Savannah is a Pick-up leg VNSGN Door → VNVUT Terminal by Barge.
The Space Configurations list shows each configuration's trade as an Origin Trade and a Destination Trade
(lanes not stored on an older configuration are worked out from its ports and marked as such), and can be
searched, filtered by carrier / route / trade / contract / status, and sorted by awarded TEU or consumption.
**Setting one up, contract first** (since 2026-12-12, ARCHITECTURE.md §8.71): the form opens as a page. Type the contract
number or reference and pick it from the list (or find it with the magnifier by port, customer, carrier or date; a
linked port finds it too); the carrier, reference, routing lines, service and customer fill in from the contract.
- **Service**: when the contract has several, the service is All (booking looks at every service the contract supports) or
  one, which ticks its lines.
- **Customer**: defaults to the contract's named account but can be another, which is noted on the form and the list.
- **Routings**: one can be added to this configuration only (a POL and POD, the contract untouched). A contract with no
  routing lines takes the POL and POD typed on the configuration.
- **Overbooking**: switched on, a percentage of the Confirmed TEU or a number of TEU on top.

A space configuration holds its TEU **per period** or **per ISO week** (Monday to Sunday; a shipment counts in the week of its
ETD, or of its cargo-ready date until it has one). By ISO week the Confirmed TEU is spread evenly over the weeks (or read as the
same figure every week), and any week can be changed as long as the weeks add up to no more than the confirmed TEU plus the
overbooking. Weekly ones show their week everywhere, and the Dashboard counts each week's planned TEU over its dates.
**Space on Contracts & Schedules** (the tab shows no charges: Cost Entry has them): a shipment whose lane and customer
have a Lane Steering line sees the line's options in order, each with its space in the shipment's week (total, used,
pending, remaining), which one it is booked on and whether that followed the steering. Otherwise, a shipment that books
against a space configuration shows that space ahead of the
contract's charges (which stay one click away): allocated, used (confirmed by the carrier), awaiting the carrier's
answer, not booked yet, rejected, remaining, what stays free once every open booking is confirmed, and which of these
the shipment itself is in (ARCHITECTURE.md §8.47).
**Where to book** (a pop-up since 2026-12-13, ARCHITECTURE.md §8.72): when a contract is assigned on a lane a Lane Steering
line covers (the New Shipment form's contract step, or Contracts & Schedules' Where to book / Change Contract), CargoDesk shows
the line's options in order. Each option shows its space configuration with a bar (confirmed, pending, the overbooking zone) and
the buy price for the shipment's own containers, with its lines and the best rate. Each is available, in its overbooking, full,
can't be booked (the contract doesn't price a container type the shipment has) or skipped (with the reason). The steering's pick
is the first option with real space for the whole shipment; only when none has any, the first that fits inside its overbooking.
- **Against the steering**: booking a lower option while a higher one has space asks for a reason code and is recorded as *out
  of order*. Booking the first option while it is full is not against the steering.
- **The overbooking**: booking into a configuration's overbooking is allowed with no warning (History says so). Past it, or past
  the space with overbooking off, a pop-up says the carrier may reject the booking; Book anyway books it, and Send Booking
  Request warns again while it is still over. Never blocked.
- **Without the steering**: "Don't use the steering" asks a reason code, then opens the contract search (every contract that
  fits, the steered ones too, each priced for the containers). A contract taken there is booked *unsteered* and counted
  against no space configuration; History logs "Booked without steering".
- **A contract that can't price** the shipment's containers can't be booked from Where to book or the contract search ("The
  contract does not support the following container types: …").
- **The contract lookup** (2026-12-21): where no steering line covers the lane, and after "Don't use the steering", the contract
  search is one table. A row per contract number shows how many routings it has ("2 of 3 routings fit" when only some fit the
  shipment), the carrier, the named account (marked when it isn't the shipment's principal), commodity, services, validity, the
  ocean freight rate for each of the shipment's container types, the reference, the best buy price for the shipment's containers
  and the space left on a space configuration. It opens into its references and route lines (pick-up, POL, transshipment ports,
  POD, delivery); "Use this routing", then Confirm. Booking on a configuration's routing books into it (the carrier-may-reject
  warning when it doesn't fit); booking a contract with no configuration while another has room asks why (a space_skip reason).
  After "Don't use the steering" the space column and that question are left out.
- **Reasons** are codes from Master Data → Reason Codes, each assigned to where it can be picked (against the steering,
  without the steering, skipping a space configuration on a lane with no steering); Other needs a note. Each code has an Active
  switch (2026-12-21): a company switches off the reasons it doesn't use instead of deleting them, and the shipments that carry
  them keep them; the last active reason of a kind can't be switched off, so a booking that needs a reason can always get one.

A contract or SPOT picked any other way still asks why when a higher steered option has space, and is recorded as *off the
steering*. Lane Steering's Check shows the same answer for a shipment typed in. The Dashboard's **Steering** tab counts, for its
dates, how many shipments followed the steering (the steering rate), by trade lane and carrier, with the ones
that didn't and why. Since 2026-12-19 (ARCHITECTURE.md §8.73) it has three more views on the same dates, carriers and lane:

- **Unsteered bookings**: the bookings made without the steering, by contract, beside the contract's space configuration (they
  never count against it), with the reasons given (listed, not counted) and the buy against the steering's pick for the same
  containers.
- **Customer performance**: per principal, the space held on their own configurations against what they used, their bookings,
  how they followed the steering, cancellations and carrier rejections, the weekly plan; bars, a 6-week trend and, per customer,
  the contracts their TEU went on. Amber under a low-use threshold (70 %) or over a cancelled one (10 %), settings admins and
  Trade Managers change.
- **Carrier count**: each carrier's booked TEU split steered / unsteered / spot / customer own, and per space configuration what
  the carrier counts against the allocation (its steered bookings plus the unsteered ones on the same contract) against its
  Confirmed TEU and overbooking.

**Space holds** (since 2026-11-26, ARCHITECTURE.md §8.63): a shipment booked on a space configuration only holds that space until
its booking request reaches the carrier: at most 5 days from taking it, and never later than 7 days before its ETD (but always
until the day after it was taken). An hourly check then gives the space back to the pool (the shipment keeps its link but no
longer counts) or, where the configuration has a rule of its own (its own days, release or flag), flags the shipment instead.
Sending the booking request takes the space again; with no room the shipment shows Space Exceeded. A request that failed to send
never reached the carrier, so its hold still ends. Contracts & Schedules says until when the shipment holds its space, Space
Configurations counts the holds, and the bell lists the holds of the export offices the user handles.
**Roles**: admin, operator, trade_manager (write); all roles (read).
**Primary data**: `contracts`* , `contract_legs`* , `contract_rates`* , `allocations`, `lane_steerings`, `reason_codes`, `shipments` (the steering verdict, its reason code and whether it was booked unsteered).
*(owned by the Contract Management Service when `contract_source=remote`, monolith-local
otherwise.)*
**Business rules**: every consumption view buckets bookings the same way — *Confirmed* (the
carrier's DCSA confirmation; the operator's own Confirm click was retired on 2026-10-11), *Pending* (no booking yet, created but not
sent, or sent and awaiting the carrier), *Rejected* (shown, never subtracted), *Cancelled* (excluded) — and a shipment counts against
a configuration only through its own link to it, never by matching carrier/route/contract. From
those buckets come two deliberate figures: *Remaining* (allocated − confirmed) is the
configuration's own number; *Available* (allocated − confirmed − pending) is what booking decisions
use — the contract picker and the Dashboard's Contract Consumption — so space already waiting on a
carrier reply isn't sold twice. Disagreement between views has been a recurring, actively hunted bug
class in this codebase. A configuration is unique per contract record, route and period: two
references under one contract number may each hold space on the same lane, which is what makes
steering between them possible. Where to book follows the Steering & Allocation rules: a customer's own
line first, else the line for everyone; a customer's own space is theirs only; the first option
with real space for the whole shipment is the pick, then the first that fits in its overbooking, then the first that can be
booked at all; an option the contract can't price for the shipment's containers is never the pick. A contract's price for a
shipment is its rate rows for the shipment's own container types (a reefer at its dry type plus the reefer rows when it has no
rate of its own, a non-operating reefer as dry, dangerous-goods rows only on DG containers, per B/L once), in USD, valid on the
ETD. A steered contract with no space configuration counts as order only (no cap); a booking made without the steering
counts against no space configuration. The
verdict is worked out by the server whenever a contract or space is saved, not by the screen, and the server checks a booking
from Where to book or the contract search again (the price, the reason, the space). See ARCHITECTURE.md §8.6, §8.31, §8.32,
§8.39, §8.72.

### 5.4 Compliance Screening (P4 / P4a)
**Purpose**: screen every shipment party and customer against denied-party lists before/while a
shipment proceeds.
**Key functions**: 12-list sanctions screening (OFAC SDN + Consolidated Screening List) across
every party role on a shipment; auto-re-screen on any party change; a company-wide compliance
roll-up view; customs filing (simulated AES/EEI, ISF/AMS).
**Roles**: operator, occ_bk (act on hits); admin (manage screening config); all roles (read status).
**Primary data**: `shipment_screenings`, `sanctions_entries`* , `customs_filings`.
*(owned by the Screening Service when `screening_source=remote`.)*
**Business rules**: a screening hit blocks nothing automatically — it surfaces for manual officer
review and override, logged. See ARCHITECTURE.md §8.4.

### 5.5 Freight Audit & Payment (P5)
**Purpose**: reconcile what a carrier actually invoices against what was contracted and accrued.
**Key functions**: carrier invoice import/matching against contract rates and accrued cost lines
(a spot offer's BUY lines are matched as "vs. spot offer", §5.13);
Detention & Demurrage pre-audit; a Reconcile Carrier Costs modal — the shipment's existing lines
against the contract, charge by charge, with a keep-or-take choice per charge (pre-set to a
suggested choice, or "take all" / "add missing only") — behind Import Contract Costs, Update Carrier
Costs and Reset to Contract. A Central contract's costs are imported automatically, once per
contract, when nothing on the shipment clashes with them; otherwise Cost Entry opens the Reconcile
modal and the user decides (including after a contract swap). Both the invoice list
and the open-exceptions queue are filterable the way the Shipments list is — header checklists, search,
sort, paging (the shared table system, ARCHITECTURE.md §8.23). Since v0.91.8, a **Charge Defaults**
setup (Master Data → Finance) can pre-populate a matching shipment's BUY/SELL cost lines once,
scoped by Principal/Movement Type/Region-Country-Location, so recurring charges never need
re-entering shipment by shipment.
**Roles**: operator, admin, trade_manager (with `canViewFinance`).
**Primary data**: `shipment_cost_lines`, `carrier_invoices`, `charge_default_setups`,
`charge_default_lines`. A carrier invoice records the carrier office that **issued** it (filled from the shipment's
carrier billing office, changeable until a line is approved); GL Export puts that office's creditor code on the cost's
AP row (ARCHITECTURE.md §8.53).
**Business rules**: a contract refresh may only ever replace an *accrued* contract or manual BUY
line. Posted, actualized or invoiced lines, Charge Default lines (labelled **CCD**, "Charge Cost
Default"), haulage, carrier-invoice and adjustment lines are never touched — a charge that has one
is shown as locked, and a posted amount is corrected with an adjustment instead. A line the user
deletes after the automatic import stays deleted; bringing it back is a deliberate Import Contract
Costs click. A cost line's `source` must survive a rate refresh correctly, or a dispatcher's manual
correction gets silently destroyed — a real, previously-shipped bug. See ARCHITECTURE.md §8.3,
§8.30. A Charge Default only ever fills a gap: it never overrides a line the shipment already has
from a contract or a manual entry, and it applies at most once per shipment, even if a
better-matching setup is created afterward. See ARCHITECTURE.md §8.27.

### 5.6 Master Data Management (P6a)
**Purpose**: the shared reference data every other domain depends on.
**Key functions**: carriers, vessels, ports (14,270 UN/LOCODEs) with linked-port equivalence, trade
lanes, countries, commodities, charge codes, pack types, **carrier profiles** (a carrier's own offices at any
UN/LOCODE, which office books, handles imports and bills per port or country, our customer number at the carrier per
legal entity, the creditor code of each office; ARCHITECTURE.md §8.53), carrier service **loop codes** with a directional (Eastbound/Westbound)
port rotation, an **HS Codes** registry of real 6-digit Harmonized System codes that cargo
forms pick from instead of typing free text, and **Facilities** (terminals from the SMDG Terminal Code List, imported at
run time and never shipped with CargoDesk, and depots added by hand; the places a haulage stop picks;
ARCHITECTURE.md §8.56).
**Loaded by itself (2026-11-22, ARCHITECTURE.md §8.57)**: a new installation needs no script and no upload. On its first
start the monolith loads ports, carriers, countries with their trade lanes, regions, commodities and HS codes from its own
data files (and, outside production only, a mock vessel list), before it answers any request; then it downloads the SMDG
terminal list once in the background, retrying until it gets through. A later release whose files gained rows adds only
those rows: what a user edited, switched off or deleted stays so. An admin sees each load at `GET /api/reference-data`;
`npm run seed` is the explicit full restore. The denied-party lists' first sync stays an admin's action (§5.4).
**Roles**: admin (write; HS Codes writes also allow operator); every domain (read, as a dependency,
not a direct user-facing action).
**Primary data**: owned by the MDM Service when `mdm_source=remote`, monolith-local otherwise.
Loop Codes (`loop_codes`, `loop_code_ports`) and HS Codes (`hs_codes`) are always monolith-local —
they are not part of the MDM Service's data set.
**Business rules**: port-lane and port-country lookups are hot-path, read on every shipment mapped
— they stay as in-process caches regardless of which mode is active, never a live per-request
fetch. See ARCHITECTURE.md §8.1. A loop's rotation is two independent lists (each stop tagged
Eastbound or Westbound, a port allowed in both) that a shipment header's Loop field resolves and
draws. The HS Codes page can look a classification up live from the EU's public tariff service, but
that result is shown and copied by hand, never stored — the service's terms forbid caching it.
See ARCHITECTURE.md §8.24. Shipments, quotes, opportunities and contracts name their commodity by its
code in this registry, and codes are compared exactly. A contract lists the commodities it covers;
9999 (FAK, Freight All Kinds) covers all of them and is what a contract with none gets. A space
configuration may hold space for one of its contract's commodities: a shipment counts against it, and
Where to book offers it, only when it is for the shipment's commodity or for FAK. The commodity's
description goes on the carrier booking.

### 5.7 Operations — Kanban / Testing (P7 / P7a)
**Purpose**: internal engineering/ops ticket tracking and manual test-case management, linked to
shipments where relevant.
**Key functions**: a 6-column Kanban board with Epic→Story→sub-task nesting; a separate test-case
repository with test runs; an automated ops-sweep that opens real tickets for detected operational
gaps (e.g. a stale booking).
**Roles**: admin, operator (write); all roles (read).
**Primary data**: owned by the Kanban/Testing Service when `kanban_source=remote`.
**Reproducing a production issue** (2026-11-13): an admin exports any shipment as one JSON file (Export for QA on the
shipment's header), with what went wrong and the steps, and every record, customer and document as stored. On a test
system an admin imports it (Test Tools → Shipment Import) as a new shipment marked IMPORTED: offices are matched by code
(a missing export or import office is chosen, never created), customers by VAT/LEI/EORI or name (else created). An
imported shipment sends nothing (no emails, EDI, webhooks or carrier messages) and the automatic sweeps skip it. A
server in production mode imports only while an admin has App Settings → Shipment imports on.

### 5.8 Customer / Organization Management (P8 / P8a)
**Purpose**: the counterparties CargoDesk transacts with, and their internal grouping.
**Key functions**: customer CRUD with identifiers/contacts; credit control (AR aging, exposure,
hold/override authority scoped to the trade lane's own trade manager); customer hierarchy
(parent/subsidiary rollup); derived roles (shipper/consignee/etc. computed from actual usage, not
hand-maintained checkboxes). The customer list is filterable the way the Shipments list is — checklists
on company, role and city/country, free-text search, sort, server-side paging — with an All / Trading
Customers / Service Providers switch on top (the shared table system, ARCHITECTURE.md §8.23). A Credit
Overrides queue lists every shipment currently blocked by a credit hold or an over-limit customer, with
the same filtering, search and sort applied in the browser; only the shipment's own lane trade manager
can release or approve. A shipper of dangerous goods carries its own 24-hour **DG emergency contact** on
its profile (2026-10-29): the contact, the 24-hour phone, and optionally its provider (e.g. CHEMTREC) and
its reference number with that provider. It is sent with every dangerous goods booking and printed on
the DG Declaration (DG01); it replaces the org-wide DG Compliance Address, and App Settings no longer has a
Compliance tab. It is entered under Profile → Dangerous goods ("Ships dangerous goods"); a name and a
24-hour phone are needed together, and unticking clears it.
**Roles**: operator, admin (write); trade_manager (credit override, within their lane).
**Primary data**: owned by the Customer/Organization Service when `customer_source=remote`.
**Business rules**: credit-hold/over-limit override authority belongs exclusively to the
shipment's own lane trade manager — not a blanket admin power. See ARCHITECTURE.md §8.1.

### 5.9 Document Generation & Distribution (P9 / P9a / P9b)
**Purpose**: produce and deliver every generated document (B/L, invoices, packing lists, and more)
as a real, tamper-evident signed PDF.
**Key functions**: server-side rendering (headless Chromium) with CAdES/PKCS#7 signing; a
per-office/carrier free-form Document Template Editor (BL01 pilot); outbound delivery via email or
webhook with its own retry/failure handling, decoupled from the request/response cycle that
triggered generation. An issued House B/L (BL01) only moves forward: it is voided with a reason, never
deleted or set back to draft, and a shipment has at most one issued (ARCHITECTURE.md §8.40). Behind it is a
DCSA transport document record: issue is refused until the B/L is complete (parties with addresses, sealed
containers with packages and HS codes, a confirmed booking, loading for a shipped-on-board B/L); release at
destination waits for the originals, paid collect charges and no credit hold (a finance override with a reason);
and the House B/L can be issued and surrendered as an eBL (DCSA eBL Issuance and Surrender 3.0). Its number comes
from the issuing office's series (e.g. RTMHBL2600123), taken when it is issued and never reused, unless one was typed
for a B/L already issued on paper. Its terms and conditions (2026-11-10) are the issuing legal entity's, per language (a PDF for print, the same terms as text for an eBL), else the organisation's English default: printed from a new page after the face, every page numbered, and kept with the B/L in the version it was issued with (an amendment keeps them). Each export office picks the terms its House B/Ls start with (a language that stops being offered moves its offices to English); the face stays in English; CargoDesk's starter text is never issued. A House B/L uploaded from another system is issued with the terms picked on the House B/L panel (else the office's default), which its eBL carries; the uploaded file must print the same terms (2026-11-12). A correction is a surrender for amendment followed by version 2 under the same
number. The B/L can be issued to order, in a chosen number of originals and copies, with the charges or "freight as
arranged"; it prints every vessel and the on-carriage, a reefer's temperature and dangerous goods. The originals
handed over are logged, and a telex release surrendered at origin sends the import office a task. All of it is run
from the House B/L panel at the top of the shipment's Documents page; Test Tools plays the eBL platform.
**One title to the cargo** (the House B/L audit, 2026-10-29): the originals are logged going out and coming back; an
issued House B/L is voided only by an admin, and never while originals are out, for a live eBL, or after it was
surrendered or the cargo released, and a shipment holding one can't be deleted (it is cancelled instead); no eBL is
issued while paper originals are out; a live eBL is surrendered only on
its platform; a telex release at origin needs every original back. "Shipped on board" needs every container loaded and
is dated by the last, in the port's own date; a received-for-shipment B/L gets a dated on-board notation once all are
aboard. The issuer's legal entity needs a SCAC and address. The House is compared with the carrier's Master (seals,
weights, packages; a warning), the draft can go to the shipper for approval (an answer belongs to the draft it was sent
with; issuing an unapproved draft asks to confirm), and clauses can be added to it. The House B/L panel has the controls
for each since 2026-11-23 (ARCHITECTURE.md §8.58): originals returned and how many are still out, the on-board notation,
a House vs Master card (one line on the Master B/L card too), the approval and clauses boxes, and Void or a telex release
disabled with the reason.
**Roles**: operator, occ_bk (generate/send); all roles (view/download, scope-permitting).
**Primary data**: `shipment_documents`; delivery state owned by the Document Distribution Service.
**Business rules**: PDF Render is stateless by design — no document content is ever persisted
there, only rendered and handed off. See ARCHITECTURE.md §8.1, §12.

### 5.10 Platform (P10)
**Purpose**: the cross-cutting concerns every other domain relies on.
**Key functions**: authentication (JWT + optional Azure AD/Entra SSO) and 9-role RBAC (§3); app-wide
feature toggles; system messages; live FX rates; per-shipment WebSocket subscriptions (not blanket
broadcast); the AI Agent (tool-calling chat + document extraction); GP-by-trade-area reporting
(the finance reports — FX Revaluation, VAT Liability — belong to §5.11).
**Roles**: admin (settings, secrets, user management); all roles (auth, as a precondition for
everything else).
**Primary data**: `users`, `app_settings`, `system_messages`.
**Business rules**: a secret setting (SSO client secret, AI API key, AIS key) is never returned in
plaintext to any role via the generic settings read — a real, previously-shipped vulnerability
class, now closed with a masked-boolean pattern. See ARCHITECTURE.md §8.8, §8.9, §8.13.

### 5.11 Finance — Billing, GL Export, VAT & FX (P11)
**Purpose**: turn a shipment's charges into customer bills, and hand the resulting figures to the
company's accounting and tax processes.
**Key functions**: per-shipment invoices (FR01/FR02) and credit/debit notes (CN01), showing the
supplier's VAT number (per legal entity / branch) and the customer's (from its identifiers), with a
VAT treatment per charge line — standard, zero-rated, reverse-charged or exempt — on both customer
(output VAT) and vendor (input VAT) lines; Mark as Paid, optionally recording the amount received in
the invoice's own currency; **Consolidated Statements** — bill one customer once across several
shipments (draft → confirmed → paid); **GL Export** — a generic journal-entry file built from an
admin-maintained charge code → GL account mapping, picking up only what is new each run, with a
permanent run history; **FX Revaluation** — unrealized and realized exchange gain/loss on non-USD
invoices; **VAT Liability** — output minus input VAT per legal entity for a period, with
zero-rated, reverse-charged and exempt amounts shown separately.
**Roles**: admin, operator (generate statements, run GL exports, mark invoices paid);
trade_manager also maintains GL account mappings; FX Revaluation and VAT Liability need admin or
finance access; the GL Export page is shown to admin, operator or finance access; the Statements
page is shown to every role.
**Primary data**: `shipment_documents`, `shipment_cost_lines`, `charge_codes`, `customer_statements`,
`customer_statement_lines`, `gl_account_mappings`, `gl_export_batches`; tax numbers on `branches`
and `customer_identifiers`.
**Business rules**: an invoice or credit note counts as *issued* if it was confirmed, or voided by
a proper credit note (the original and its credit note both count and net to zero) — a bare manual
void never counted; every revenue and tax figure uses this one definition. An invoice is billed to the
shipment's principal, else its consignee, and its Bill To box names that party (with its VAT number); a credit or
debit note goes to the party its invoice billed, even if the principal has changed since (ARCHITECTURE.md §8.51).
**Split between offices** (§8.52): once a shipment's payment terms are set on the Carrier Booking (§5.12), each cost and
charge belongs to its responsible office and counts for that office's legal entity; a charge is billed to the party its
payment term names (Prepaid: the seller's side; Collect: the buyer's; the side that pays the main carriage through the
principal). The shipment's billing office, when it has one, issues every invoice; otherwise each office invoices its own
charges. An invoice holds one issuing entity and one billed party, so Generate makes one per pair; VAT, GL Export,
statements, reminders and receivables follow the issuing entity and the billed party. Each line's Prepaid/Collect mark
(House B/L charges, cargo release) follows its category's term; charges already issued keep theirs, their office and
side. A credit note goes from the office that issued its invoice to the party the invoice billed; an invoice draft whose
charges have moved since is refused on confirm and made again. There is no settlement between offices. Shipments billed
before their terms were set stay as they were. Revenue is recognised
when a billing document is confirmed, cost when a vendor line is posted. A non-standard VAT
treatment always means 0% on the line itself; the three kinds are kept apart because a VAT return
reports them in different boxes. A charge line is billed once: a statement skips lines already on
an issued invoice or another live statement, and an invoice skips lines on a live statement. The gaps
once listed here (statement scope, statements in the GL / VAT / FX figures and reports, VAT on
statements and in GL export, GL-export atomicity, reverse-charge self-assessment) were closed under
Epic TKT-XV4UHD on 2026-09-30; issued invoices can no longer be deleted or un-voided. See
ARCHITECTURE.md §8.28, §8.29, §11 M15.
**One list of charges** (§8.70, 2026-12-09): every cost and charge line takes its name from the Charge Codes list (Master
Data → Finance), which admins and trade managers keep: a code, a name, whether it is for buy lines, sell lines or both, a
group, and the other names it goes by (the carriers' codes, so a carrier's OF or THC-O on an invoice or a spot offer lands under
the right name; a code the list doesn't know lands as Other and Freight Audit warns). A person picks a name; typing another
name for it (OFR) is refused with the name to use. A charge the company doesn't use is switched off (its Active switch, 2026-12-21),
not deleted: no new line takes it, the lines that have it keep it; Other is always on. A line named before the list existed, or with a name taken off it since,
is flagged where it is shown (Cost Entry for buy lines, Invoice Entry for sell lines) and in the shipment's check: until
someone picks a name from the list on that line, it can't be posted, invoiced, adjusted, put on a statement, reversed or
sent to the GL. Correcting it changes only the name, posted and invoiced lines too; History keeps the old name and an issued
invoice stays as it was. The Charge Codes page lists every such name with its lines and shipments.

### 5.12 Carrier Booking — DCSA, Escalations & the Carrier's Changes (P1 / P3)
**Purpose**: get every booking to the carrier in the industry standard, and keep it moving when the
carrier says no, says "yes, but", or says nothing.
**Payment terms (CPI)** (ARCHITECTURE.md §8.52): before the booking goes, the OCC/BK sets, per charge category (origin
haulage, port and other charges; ocean freight; destination port, haulage and other charges), Prepaid or Collect and the
responsible office from the shipment's offices; the Incoterm sets the defaults. The Costs and charges pop-up shows every
line with its side, category, office and billed party, and lets the OCC/BK move a line. The booking sends the terms and
where the freight is payable; sending it saves the terms as shown if nobody did. Until they are saved, the ocean freight
follows the shipment's Freight Terms and the rest the Incoterm (D1, ARCHITECTURE.md §8.58, 2026-11-23), and the booking card
says so: the booking never overwrites Freight Terms. Freight Terms is Prepaid, Collect or Payable at Destination, and on a new
shipment or quote it follows the Incoterm until someone picks it (FOB, FCA, FAS, EXW → Collect; C and D terms → Prepaid; the
0.91.18 audit, 2026-11-24). A booking request refused before it goes saves nothing. A shipment's billing office (from its export
office's settings, changeable on Parties & Offices) issues its invoices.
**Carrier offices** (ARCHITECTURE.md §8.53): a shipment gets the carrier's booking office and origin billing office from
its port of loading, and its import office and destination billing office from its port of discharge (the carrier's
coverage; a port beats its country; with no billing row the booking or import office bills), picked again only when its
carrier or a port changes. The export side can pick another office for the first two, the import side for the other
two. The booking goes to the booking office, named at its own location, with our customer number at the carrier for the
export office's legal entity; the freight is payable at the billing office of the side that pays it.
**Line agents** (ARCHITECTURE.md §8.77, 2026-12-23): the carrier offices are kept as line agents in Master Data → Suppliers →
Line Agents, one profile per agency and carrier, never customers. Each has desks (Bookings, Documentation & B/L, Import & release,
Equipment & D&D, Accounts, General as the fallback), and CargoDesk fills in the right one when it writes to the agent: the
booking request's booking office contact, Send by e-mail by document, Freight Audit's dispute e-mail, the release request from
the Arrival Notice page. A carrier with no DCSA connection is booked by e-mail: the BR01 goes to the booking agent's Bookings desk
(shown, changeable), and a person records the carrier's answer on Booking & Review, which then counts as a DCSA answer.
**The Details page** (ARCHITECTURE.md §8.54, 2026-11-18): drawn in Trade Horizon Next, like Contracts & Schedules: the
booking card (the carrier's answer, the references, Freight Terms), then the carrier offices and the payment terms, each
foldable (open the first time, then as the user left it, in their browser), the contract and the booking request (equipment,
checks, Send). Folded, the offices read as one line and the payment terms keep their status, a line per group of charges and
Save. The "Payment terms in the booking request" preview shows "payable at" as the booking sends it: the carrier's
billing office of the side paying the freight, else the port. A request the carrier didn't receive reads "Not received", with
the carrier's reason, and can be sent again.
**What the booking request says** (ARCHITECTURE.md §8.58, 2026-11-23, the user's review of a real request): the shipper and
the consignee with their address, contact and registration numbers (LEI, DUNS, VAT, EORI…) from their customer profiles,
whatever the route (a profile without them still books: DCSA asks only for the name); for a FAK shipment, the containers'
cargo descriptions as what the goods are; our shipment number as the customer's reference (CR). A missing customer number
at the carrier, or a booking agent with no e-mail or phone, is reported when the request goes, not refused. The **Transport
document and loading** section states what the carrier should know before drafting its B/L: a bill of lading or a sea
waybill, how many B/Ls, the place of issue, partial loading, customs references. Each one is optional; one not stated isn't
sent.
**Door pick-up and delivery** (ARCHITECTURE.md §8.55, 2026-11-20): when the route has a Carrier's Haulage pick-up leg from a
door or a GPS point (DR-CY, DR-PT), the booking tells the carrier it collects at the door (DCSA "store door") and where: the
shipper's name, address and contact from its customer profile (on the shipper and on the place), and, from the Loading
service's plan, when the containers should be there. A Carrier's Haulage delivery leg to a door does the same with the
consignee's. Anything else (merchant's haulage, a carrier's leg from a yard or a terminal) is booked port to port with no
address: with merchant's haulage the trucker we choose is told by the Pickup / Delivery service. The Service Type field
doesn't decide it. A profile with no address (for a classified location, no GPS coordinates) or no contact stops the
request, saying what to add. The printed booking request (BR01) shows the same: the shipper's (consignee's) address and
contact and the door when the carrier hauls from (to) it, else "at the terminal (CY)". When the goods are collected
somewhere else, "Pick up at" under the Pick-up leg (and "Deliver at" under a Delivery leg to a door) names that place from
any customer profile (ARCHITECTURE.md §8.59, 2026-11-25): its name and address go as the place of receipt (delivery) and
the containers' positioning, the shipper (consignee) keeps its own details, and the carrier calls the shipper, since the
DCSA booking has no contact for a place. A door in another country than the address sent stops the request; another town
is a warning. A carrier's pick-up from an inland terminal, container yard or CFS goes as the place of receipt (receipt
stays CY). A carrier that confirms fewer containers than asked keeps the booking confirmed, and the space configuration
counts only what it confirmed. Since 2026-11-25 the booking also carries what CargoDesk already holds (F1, F2, F5): the
notify party and the Also Notify Party, the named account of the contract booked on, each equipment line's volume, its HS
codes in DCSA's current extended form, Schedule B numbers and whether an export licence is needed, how the carrier's own
pre- and on-carriage moves (truck, rail, barge), when it takes the goods at an inland place of receipt, and the routing
reference of a sailing picked from the carrier's schedules. The screens state the rest (F1–F4, ARCHITECTURE.md §8.59
fifth round, 2026-11-25), each field checked against the DCSA specs before it is sent:
- **The container form:** whose container it is (the carrier's, or shipper-owned with its tare weight, booked on an equipment
  line of its own). A reefer either runs or travels as a dry box (non-operating). An operating reefer's settings beyond its
  temperature can be stated: humidity, air exchange, O₂ and CO₂ for a controlled atmosphere, and six settings to tick, such as
  pre-cooling or a generator set. Only what is filled in or ticked is sent, and only with the set temperature.
- **Carrier Booking → Details:** the transport document and loading section also states whether the carrier may substitute
  equipment, the arrival window wanted, purchase order numbers for the shipper and the consignee, and an eBL platform with
  our id on it. The eBL settings go with the Shipping Instructions only; the booking names us as the party the B/L is issued to.
- **The empty pick-up:** the Pickup service's empty depot goes per equipment line.
- **The contract:** its "Signed by" names the legal entity that signed it, sent as the service contract owner beside the
  contract number.

The Shipping Instructions, the House B/L and the VGM carry the same container facts, as far as their own DCSA versions
define them.
**The booking's life against DCSA's state diagram** (ARCHITECTURE.md §8.61, checked 2026-12-01): every use case of DCSA
Booking 2.0.4's diagram is followed. Four rules came from that check:
- **The carrier asks again.** It may ask a second time for an update or an amendment, with something new to say. Each ask is
  recorded and gets its own task.
- **A decline takes a waiting amendment with it.** If the carrier declines a confirmed booking while an amendment waits, the
  booking is rejected, with the amendment.
- **A cancellation stops changes.** Once we asked to cancel a confirmed booking, no update or amendment goes until the carrier
  answers.
- **The Master B/L decides on amendments.** An amendment through the booking may go only while the carrier's Master B/L is a
  draft, issued, or waiting to be surrendered for amendment.

When the Master B/L is surrendered for delivery, the carrier marks the booking completed. It can't be updated or cancelled
any more, and CargoDesk stops asking the carrier for its status. Booking & Review then says "Completed by <carrier>" and offers no
booking actions.

**When a call to the carrier fails** (ARCHITECTURE.md §8.62, 2026-12-02): every failed call (the booking request, an update, a
cancellation, a status check, the Shipping Instructions, a VGM declaration) is kept under a reference such as CE-7K3QXM, with one of
six causes:
- **No answer in time** (CARRIER-TIMEOUT): the carrier may have it. A booking request then waits to hear from the carrier: its later
  answer is matched by our own reference, and Send again is possible only after 30 minutes, with a warning about a second booking.
- **Not reached** (CARRIER-UNREACHABLE): the carrier doesn't have it; send it again.
- **Sign-in refused** (CARRIER-AUTH): the admin fixes the credentials in Carrier Integrations.
- **Refused by the carrier** (CARRIER-REFUSED): its own words are shown; correct them and send again.
- **The carrier's system down** (CARRIER-DOWN): try again later.
- **An unreadable answer** (CARRIER-BAD-ANSWER): the admin raises it with the carrier.

The user sees what didn't work, briefly, with the code and the reference, beside the booking's own status (a confirmed booking
stays confirmed). The admin looks the reference up in Carrier Integrations → Connection errors; the server log line starts with the
same reference. Each carrier connection has a health state in System Health → Carriers: failing after two failures in a row, when
admins get one alert; while CargoDesk can't sign in to or reach a carrier, Send update and Cancel wait. Send update goes only when
something the carrier receives has changed, or when it answers the carrier's ask or change. The errors move to the archive database
after 90 days and are kept there for good; the lookup still finds them. A failure that keeps coming back stays live until 90 days
after its last try. Withdrawing an amendment reports the same way. A carrier connection's saved secret (credential, API key, client
secret) goes only to the address it was saved for: when the connection's address changes, the secret is entered again.

**A carrier with its own booking API** (CMA CGM, ARCHITECTURE.md §8.60): CargoDesk still builds the DCSA booking; Carrier Booking →
Details adds the few things the carrier asks for that DCSA can't say, per equipment line (the partner code of the customer we book
for, the empty's operator, a reefer's vents, the IMDG amendment), and "Before you send" lists what's still needed, what the carrier
has no field for, and the request it will receive.
**Pickup and Delivery: the trucker's run** (ARCHITECTURE.md §8.56, 2026-11-20): with merchant's haulage, the Pickup
(export) or Delivery (import) service plans the run as stops in order, shared by every container unless one gets its own:
export the empty depot, the shipper's door, the terminal; import the terminal, the consignee's door, the empty depot; any
weighing, customs or other stop in between. A stop is a customer (its address and contact from its profile), a terminal
or depot from Master Data → Facilities, or a GPS point. Each container has a planned gate in and out at each stop, in the
stop's own local time; actual times come from its container events. The carrier's cut-offs, kept from its confirmation,
show on the page (and fill each container's empty CY and VGM cut-off); the trucker's plan prints the CY cut-off, the
earliest delivery when given and the VGM cut-off for a container weighed on the way, never the documentation cut-off.
Checks warn when a gate-in is after the CY cut-off, a weighed container is late for the VGM cut-off, or (import) the full
pick-up or the empty return falls outside the free time. The trucker is the service's vendor, which the Trucker party
follows (a name typed instead of a customer can't be the party, and the page says so; cancelling or removing the service
releases it). The Pickup / Delivery Plan (PU01 / DL01) carries all of it per container: where, whom to ask for, when, which
goods, and the booking or B/L to quote. Pickup is ordered on the Export side only and Delivery on the Import side only.
**Key functions**: Send Booking Request as a **DCSA Booking 2.0** message — to the carrier's own
integration, or, where it has none, to CargoDesk's built-in **demo carrier** (always on outside
production; in production only when an admin turns it on), which answers like a real carrier and is
marked DEMO CARRIER; only the carrier confirms (no manual confirmation). **Booking escalations**: a
booking the carrier rejects, confirms with changes, or leaves unanswered past the no-answer time can be
escalated by OCC/BK to OCC/AY (export office) or CCL/CO (import office), who find an alternative from
**Lane Steering** (the carrier order per trade lane, for everyone or one customer, with an optional
no-answer switch to the next option; the same order Where to book shows when a contract is assigned, §5.3)
or the contract search, hand it over, or pass it to Trade/AY;
OCC/BK then books as instructed. It all happens in the shipment (Booking & Review) and the Shipments
list's Booking column — no separate section. **The main vessel**: the sea leg with the longest transit
headlines every schedule search and the shipment, and every sailing list marks MAIN and FEEDER legs in
order. **Requested (A) vs Carrier (B)**: Booking & Review compares every detail of what was requested
with the carrier's confirmation (vessel, dates with day deltas, legs, equipment, cut-offs, parties,
the quotation reference and, when the carrier states them, its charges); the user accepts the carrier's
version (legs, dates and cut-offs onto the shipment), asks the carrier to amend, or escalates.
**After the booking** (2026-10-27): the **Shipping Instructions** go to the carrier as DCSA Shipping
Instructions 3.0 once the carrier has confirmed the booking. The carrier receives them, asks for an update
(with its reason; the user corrects them and resends them as an update under the same reference) or
completes them. Each container's **VGM** goes as a DCSA VGM 1.0 declaration when it is marked Submitted. It
is declared again when it changes, and retracted when it goes back to Pending. The carrier's tracking
events arrive as DCSA Track & Trace 3.0.
**The carrier's Master B/L** (2026-10-28): the carrier accepts the Shipping Instructions by drafting its Master
B/L from them. The export side reviews the draft against what was sent: differences first, then the key
facts, with the full field list behind a button. It approves the draft, or corrects the shipment and sends an
update. The carrier issues it (B/L Issued completes), and its surrender for delivery completes the
instructions. An issued House B/L travels in the Master's instructions where the destination's advance
filing needs House-level data (EU ICS2, US AMS, Mercosur).
**The Master B/L as sent to you** (2026-11-10): the Documents page keeps the carrier's Master B/L in whichever form it
arrives. From the carrier's data, CargoDesk prints a copy word for word (marked COPY · NOT NEGOTIABLE, with the carrier's
terms); the carrier's PDF is read for its B/L number, containers and vessel (a scan is checked by eye). Where it is
until the carrier releases the cargo is recorded step by step: paper originals received, sent to destination,
surrendered, released (or surrendered at origin for a telex release); an eBL issued, transferred, surrendered, released,
marked by hand from the platform; a sea waybill's release. CargoDesk no longer builds a Master B/L of its own. Releasing
the House B/L at destination notes a Master the carrier hasn't released yet; it doesn't block. The export side prints,
uploads and checks the document and records (and undoes) the steps at origin; either side records the surrender at
destination and the release. All of it stays open on a Completed or Cancelled shipment, for the record (2026-11-12);
only the form is fixed. A new PDF or copy voids the one it replaces.
**Amending the issued Master B/L** (2026-10-28): after the carrier has issued it, a correction to the shipment
(a seal replaced at an inspection, a changed notify party) goes to the carrier as an amendment of the issued
B/L. The user first sees what differs; nothing is sent when nothing does. The carrier declines it (a task, with
its reason) or accepts it: the originals go back (a task until they do) and it issues the amended B/L under the
same number, with the changes on record. Until the carrier works on it, the request can be withdrawn.
**Equipment and seals** (2026-10-28): each container carries its ISO 6346 equipment code (45G1, L5G1…) — the code
the booking, the instructions, the VGM and the B/L send — and 45' containers are allowed (2 TEU). A container
holds several seals, each with who applied it (carrier, shipper, customs, veterinary).
**The carrier's Arrival Notice** (2026-10-28, import side): it lands on the shipment whose Master or House B/L
it names, every version kept. It moves the ETA, fills the containers' empty free days and shows where they
differ (the user keeps theirs or takes the carrier's), and lists the carrier's destination charges, which the
user adds as accruals with one click (one that looks entered starts unticked). AN01 is built from it. The
vessel's berth arrival and departure can also come as DCSA Port Call events; they move the legs' times.
**VGM declarations** are kept, every one, each with its evidence (the weighbridge ticket for Method 1, the
weight calculation for Method 2) and a generated VG01 VGM Declaration. A declaration with no evidence is
flagged.
**The carrier's events** are kept with what CargoDesk did with each. Container events and milestones follow
from them, and the sea legs' times are marked as confirmed by the carrier, its estimate, or AIS (which only
fills in). The carrier's vessel schedules (DCSA OVS 3.0) can be asked for the same.
**Roles**: occ_bk, operator, admin (send, accept, amend, escalate, book as instructed); occ_ay, ccl_co,
trade_ay, trade_manager (escalation steps by side and lane); admin and trade_manager only (Lane
Steering); admin only (the escalation settings).
**Primary data**: `carrier_bookings` (with the carrier's DCSA confirmation), `edi_messages`, `shipping_instructions`,
`transport_documents` (the Master B/L, its amendment), `vgm_declarations`, `carrier_events`, `arrival_notices`,
`port_call_events`, `containers` (ISO code, seals),
`booking_escalations`, `booking_escalation_steps`, `lane_steerings`, `lane_steering_options`,
`dcsa_sim_bookings`.
**Business rules**: a detail DCSA doesn't carry is "Not stated", never "changed". Rebooking elsewhere
replaces the shipment's sea legs from the chosen sailing (feeder, main, feeder). When the carrier,
contract or (for a digital offer) departure changes, it takes the old spot offer off. A rebook to another
carrier drops the old carrier's contract and quote, so instructions for another carrier must name its contract (the booking then goes on that contract number).
- **Contract or quote.** A booking names exactly one contract number or carrier quote reference.
- **Sailing.** A booking names an ETD, or a vessel and voyage.
- **The carrier's local office.** The booking goes to the carrier's local office: the shipment's Line
  Agent (Export).
- **Refusals.** Nothing is sent that isn't valid DCSA, including a field the standard doesn't define;
  the user is told what's missing.
- **No connection.** Shipping Instructions and VGM need a DCSA connection to the carrier (its own, or
  the demo carrier); there is no manual path.
- **What a carrier's push may change** (2026-10-29). A carrier's events, Arrival Notices and port call
  times change only open shipments (never a Completed or Cancelled one), and an event or Arrival Notice
  only that carrier's shipments. The demo carrier's own API answers only CargoDesk. A VGM is Submitted
  to the carrier and isn't "accepted": DCSA VGM has no such answer.
- **Dangerous goods** (2026-10-29). A booking declares its dangerous goods on the equipment line they
  travel in: UN number, proper shipping name, IMO class, weight, packages and the shipper's 24-hour
  emergency contact. A DG container missing any of them, or a shipper with no emergency contact on its
  profile, refuses the booking, saying what's missing. There is no fallback contact.

See ARCHITECTURE.md §8.34–§8.37 and §8.41–§8.44.

### 5.13 Spot Rates & Margins (P2 / P3)
**Purpose**: price a shipment the carrier sells at the day's market rate — what was bought, on which
terms — and the margin a quote adds on top.
**Key functions**: a **spot offer** — the carrier's quotation number or price id, its kind (a *classic
quote*, days to weeks, surcharges often "subject to" at shipment; or a *digital spot* offer such as
Maersk Spot, Hapag-Lloyd Quick Quotes Spot or CMA CGM SpotOn, hours to a day, priced per departure),
route, containers, validity, price-lock point, charges (per container or per B/L, any currency, in the
price or subject to) and penalty terms (cancellation fee and notice, no-show fee, amendment fee, roll
compensation). Offers are typed in, picked from those already entered, or **taken from the carrier**
("Get offers": the carrier's own spot connection, or the demo carrier, answering with one priced offer
per departure; the sailing picker shows the same price per departure on a SPOT shipment). An offer is
attached to a quote (sales) or straight to a shipment (the booking desk, e.g. when the contract has no
space): the shipment becomes SPOT on the offer's reference and its charges become BUY cost lines; the
booking carries the reference to the carrier as DCSA `contractQuotationReference`. **Guardrails**: an
expired digital offer can't be attached or booked; an expired classic quote only warns; cancelling a
confirmed booking shows the fee first and accrues it as a BUY line once the carrier confirms the
cancellation. **Margin Rules** (Master Data): the margin a quote adds — USD per container on the
freight, or a percentage of the buy — by customer, trade lane and container, with a minimum; the most
specific valid rule applies; a quote below the minimum is flagged and recorded when sent, never blocked.
**Roles**: admin, operator, occ_bk, sales (offers, quotes); admin, operator, occ_bk (offers on
shipments, export side); admin and trade_manager only (Margin Rules); all roles (read).
**Primary data**: `spot_offers`, `spot_offer_lines`, `margin_rules`, `dcsa_sim_spot_offers`;
`shipment_cost_lines.spot_offer_id`.
**Business rules**: no DCSA standard covers rates, so each carrier connection is its own adapter
(none live yet: Hapag-Lloyd Quick Quotes and the Maersk Offers API wait on carrier access). Once the
carrier holds the booking (Pending or Confirmed), its offer can't change. Plan and research:
https://claude.ai/artifact/Y61PAmXZfgFxTLtpt7GiAZ. See ARCHITECTURE.md §8.38.

## 6. Design Specification Summary

- **Stack**: React 18 + Vite frontend; Express + Node backend; Postgres (via `pg`, or embedded
  `@electric-sql/pglite` with no `DATABASE_URL`) for every service's own data.
- **Topology**: one monolith (port 3001) + seven independently deployable services — Document
  Distribution (3002), PDF Render (3003), Contract Management (3004), MDM (3005), Screening
  (3006), Kanban/Testing (3007), Customer/Organization (3008).
- **Extraction pattern**: five of the seven follow one repeatable shape — a per-domain
  `app_settings` toggle (`*_source: 'local' | 'remote'`), a CLI migration script to move existing
  data across, and zero code duplication at call sites (a single `getSettings()` branch, not two
  parallel implementations). The other two (PDF Render, Document Distribution) were extracted for
  operational reasons (retry isolation, a heavy bursty operation) and have no local/remote toggle
  — they are always-on, dedicated services.
- **Real-time**: per-shipment WebSocket subscriptions push message/badge/status updates to open
  clients; nothing polls on a fixed interval for data that has a real push path.
- **Security**: JWT (8-hour token) + optional SSO; 9-role RBAC scoped further by office/trade lane;
  secrets are write-only through the API (masked booleans on read). Opening the app with a stored session signs out
  only when the server refuses it; a server that can't be reached is asked again until it answers, and the user stays
  signed in meanwhile (ARCHITECTURE.md §8.9).
- **Visual design**: the Dashboard, Command Center and Shipment Details use the "Trade Horizon"
  glass-card design language, which follows the app's dark/light toggle (a dual-theme token set
  swapped in place, ARCHITECTURE.md §4). Other pages use the classic theme. Lists that adopt the
  shared table system (§8.23) behave identically to the Shipments list.
- **Quality gates**: a backend test chain (`npm test`), a frontend Vitest suite and a Cypress suite
  all run in CI against a database that starts empty — the reference data in it is what the server's own first start
  loaded (no seed step since 2026-11-22), and every test provisions the business data it needs (e.g. offices) rather
  than assuming a developer's long-lived local data (ARCHITECTURE.md §10).

Full technical detail (module maps, request lifecycle, ID formats, the complete data model) is in
ARCHITECTURE.md §§2–7 and is intentionally not duplicated here.

## 7. Data Stores

| ID | Store | Owner | Representative tables |
|---|---|---|---|
| D1 | Monolith DB | `server.js` + `routes/*.js` | `spot_offers`, `spot_offer_lines`, `margin_rules`, `booking_escalations`, `lane_steerings`, `dcsa_sim_bookings`, `shipments`, `containers`, `carrier_offices`, `shipment_carrier_offices`, `haulage_stops`, `facilities`, `reference_data_loads`, `shipment_cost_lines`, `shipment_parties`, `shipment_milestones`, `carrier_bookings`, `quotes`, `allocations`, `shipment_documents`, `customer_statements`, `gl_export_batches`, `users`, `app_settings` |
| D2 | Contract Service DB | `services/contract-management/` | `contracts`, `contract_legs`, `contract_rates`, `contract_routings` |
| D3 | MDM Service DB | `services/mdm/` | `carriers`, `vessels`, `port_locations`, `linked_ports`, `trade_lanes`, `countries`, `commodities` (and the legacy `carrier_agents`, read once by the move to carrier offices) |
| D4 | Screening Service DB | `services/screening/` | `sanctions_entries`, `sanctions_syncs` |
| D5 | Kanban Service DB | `services/kanban/` | `tickets`, `ticket_links`, `test_items`, `kb_projects` |
| D6 | Customer Service DB | `services/customers/` | `customers`, `customer_identifiers`, `customer_contacts`, `customer_screenings` |
| D7 | Doc Distribution DB | `services/document-distribution/` | webhook configs, delivery attempts |

PDF Render (P9a) is stateless and owns no data store.

D1 also holds master-data registries that are deliberately *not* mirrored into D3: `loop_codes`
and `loop_code_ports` (carrier service loops and their directional rotations), `hs_codes`
(curated HS-6 classification codes), `charge_codes` (the Charge Codes list, §5.11), `reason_codes` (the reasons given against or without the steering, §5.3) and the carrier profiles (`carrier_offices`, `carrier_office_coverage`,
`carrier_account_numbers`: company-specific settings, like Carrier Integrations).

## 8. Glossary

| Term | Meaning |
|---|---|
| **DFD** | Data Flow Diagram — the notation used in §4: processes (circles), external entities (rectangles), data stores (cylinders), labeled flows (arrows). |
| **TEU** | Twenty-foot Equivalent Unit — the standard unit for container/space capacity (20ft = 1 TEU, 40ft = 2 TEU, admin-overridable per container type). |
| **EDI** | Electronic Data Interchange — the carrier booking request/response protocol; DCSA is the specific industry-standard EDI schema this app targets for real carrier integrations. |
| **DCSA** | Digital Container Shipping Association — the carriers' interface standards (Booking 2.0, eBL, Track & Trace…). Every CargoDesk booking goes out as DCSA Booking 2.0, Shipping Instructions as DCSA Shipping Instructions 3.0, and each container's VGM as DCSA VGM 1.0; carriers without an integration are played by the built-in demo carrier. |
| **Master B/L** | The carrier's own bill of lading for the shipment, drafted from the Shipping Instructions; CargoDesk reviews and approves the draft, the carrier issues it, and CargoDesk keeps it (a copy from its data, or its PDF) and where its originals or eBL are until the carrier releases the cargo (§5.12). |
| **VGM evidence / VG01** | What a VGM declaration rests on (weighbridge ticket, weight calculation) and the printable VGM Declaration CargoDesk generates for it. |
| **Carrier office** | One of a carrier's own offices or companies (e.g. Hapag-Lloyd's Madrid office, its Barcelona company). Per port or country it books (export), handles the arrival (import) or bills us; a shipment gets four: booking, origin billing, import office, destination billing. Replaced the "Line Agent (Export / Import)" parties in November 2026. |
| **Line agent** | Since December 2026 the name for a carrier office in Master Data → Suppliers → Line Agents: one agency's profile for one carrier, with its desks (an address per kind of message) and the ports and countries it covers. |
| **Desk** | One of a line agent's addresses: Bookings, Documentation & B/L, Import & release, Equipment & D&D, Accounts, General (used when the desk needed has no e-mail). |
| **Booking escalation** | Handing a rejected, changed or unanswered booking to OCC/AY or CCL/CO (and on to Trade/AY) for an alternative, which OCC/BK then books as instructed (§5.12). |
| **Lane steering** | The carrier order per trade lane (for everyone or one customer), shown as Where to book when a contract is assigned and tried first by escalations (§5.3, §5.12). |
| **Where to book** | The Lane Steering line for a shipment with each option's status and free space, and the pick: the first option with space (§5.3). |
| **Weekly space** | A space configuration held per ISO week (Monday to Sunday): its Confirmed TEU spread over the weeks, or the same every week, each week planned up to the confirmed TEU plus the overbooking (§5.3). |
| **Confirmed TEU / overbooking** | The space the carrier confirmed to you on a configuration / the room allowed above it, as a percentage of the Confirmed TEU or TEU on top (§5.3). |
| **Order only** | A steered contract with no space configuration: it can be booked with no cap. |
| **Out of order / steering rate** | Booking a lower steered option while a higher one has space (recorded with the reason) / the share of shipments that followed the steering, on the Dashboard's Steering tab (§5.3). |
| **Main vessel** | The sea leg with the longest transit in a transshipment; the shipment and every sailing list are headlined by it, feeders marked (§5.12). |
| **Requested (A) vs Carrier (B)** | Booking & Review's detail-by-detail comparison of the booking request with the carrier's confirmation (§5.12). |
| **Spot offer** | A carrier's priced offer for one shipment at the day's market rate: reference, charges, validity, penalty terms (§5.13). |
| **Classic quote / digital spot** | The two kinds of spot offer: a carrier's quote valid days to weeks (expired → a warning) and an instant, per-departure offer valid hours (expired → can't be booked). |
| **Quotation reference** | A spot offer's reference, sent on the booking as DCSA `contractQuotationReference` in place of a contract number. |
| **Subject to** | A charge outside the offered price, billed at its level on the shipment date. |
| **No-show fee** | The penalty for cancelling a confirmed spot booking inside the notice period (otherwise the cancellation fee applies). |
| **Margin rule** | The margin a quote adds on top of what was bought, by customer, lane and container, with a minimum (§5.13). |
| **SDN / CSL** | Specially Designated Nationals (OFAC) / Consolidated Screening List (trade.gov) — the two primary US sanctions/denied-party data sources this app screens against. |
| **B/L** | Bill of Lading — the core transport document; House B/L and Master B/L are both modeled. |
| **INCOTERM** | International Commercial Terms — defines which party bears cost/risk at each point in the shipment's journey. |
| **AIS** | Automatic Identification System — the maritime vessel-tracking protocol this app consumes live via aisstream.io. |
| **RBAC** | Role-Based Access Control — this app's 9-role permission model (§3). |
| **HS Code** | Harmonized System code — the international goods-classification number; the first 6 digits are common worldwide (chapter = the first 2). CargoDesk's registry holds real 6-digit codes; national extensions (e.g. the EU's 8-digit CN) are looked up live, never stored. |
| **Loop code** | A carrier's named recurring service rotation (e.g. `AL1`) — the ordered list of ports one vessel string calls at, out and back. |
| **Eastbound / Westbound (EB / WB)** | The two directional legs of a loop. By convention transatlantic Europe→US is Westbound and transpacific Asia→US is Eastbound; each stop in a loop's rotation carries one of the two. |
| **Contract number / contract reference** | One carrier contract number can have several contract records, each with its own reference (and optionally a named account, validity and rates). Space is committed per record; the Dashboard adds records up per contract number. |
| **Space configuration** | The TEU a carrier has committed on one contract record for a route and period (stored as an `allocation`). |
| **Steering (same-contract suggestion)** | Directing a booking to another reference under the same contract number that still has space, via the contract picker's suggestion; recorded per shipment as suggested / direct / overbooked. Not to be confused with Lane steering. |
| **Remaining / Available** | Remaining = allocated − confirmed; Available = allocated − confirmed − pending. Booking decisions use Available (§5.3). |
| **CCD** | Charge Cost Default — a cost line added automatically from a Charge Defaults setup (Master Data → Finance). |
| **GL / journal entry** | General Ledger — the company's accounting books. A journal entry is a balanced set of debits and credits; GL Export produces them as a file (§5.11). |
| **AR / AP** | Accounts Receivable (owed by customers) / Accounts Payable (owed to vendors) — the two control accounts GL Export posts invoice and cost totals against. |
| **Output / input VAT** | VAT charged to customers on sales / VAT paid to vendors on purchases (normally reclaimable). The VAT owed for a period is output minus input. |
| **Zero-rated / reverse charge / exempt** | Three different reasons a line carries 0% VAT: taxable at 0%; the customer accounts for the VAT instead of the supplier; outside the scope of VAT. Reported separately. |
