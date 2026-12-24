# ⚓ CargoDesk

> Freight management application for tracking ocean shipments, carrier space utilisation, contracts, and maritime master data.

[![CI](https://github.com/alex-mitroiu/CargoDesk/actions/workflows/ci.yml/badge.svg)](https://github.com/alex-mitroiu/CargoDesk/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-0.91.25-blue)](.)
![Node](https://img.shields.io/badge/node-22.5%2B-green)
![License](https://img.shields.io/badge/license-custom-lightgrey)

Free for personal and internal non-commercial use. Commercial use — including
offering it as a service or reselling it — requires a separate written
license from the copyright holder. See [LICENSE](LICENSE) and the in-app
End-User License Agreement for full terms.

---

## Screenshots

| | |
|---|---|
| ![Contract Consumption](.github/screenshots/01-consumption-dashboard.png) **Contract Consumption** — allocated space per contract number, split into confirmed, pending and available, with a 6-week confirmed trend | ![Contract breakdown](.github/screenshots/02-consumption-breakdown.png) **Contract breakdown** — how one contract's space flows across its references to confirmed, pending and still free, plus how each booking was steered there |
| ![Space Configurations](.github/screenshots/03-space-configurations.png) **Space Configurations** — TEU pools on contract routing lines, per loop and customer, with consumption, over-allocation and minimum-commitment (MQC) alerts | ![Shipments](.github/screenshots/04-shipments.png) **Shipments** — server-side filter, sort and pagination across the fleet, with real sea POL/POD and trade lanes |
| ![Shipment Detail](.github/screenshots/05-shipment-detail.png) **Shipment Detail** — persistent header with routing term, trade lane, vessel, loop and transit, plus export and import services | ![Contracts & Schedules](.github/screenshots/06-contracts-schedules.png) **Contracts & Schedules** — the route on a globe, its legs as a rail (✎ Edit route opens the routing table with live checks), and the Central contract with the space it books against |
| ![Carrier Booking](.github/screenshots/07-carrier-booking-review.png) **Carrier Booking** — EDI booking lifecycle with the carrier's reply compared field by field against what was sent | ![Loop Map Explorer](.github/screenshots/08-loop-map-explorer.png) **Loop Map Explorer** — carrier service loops and their port rotations on one world map |
| ![Port time zones](.github/screenshots/09-port-time-zones.png) **Port Locations** — 14,269 UN/LOCODEs, each with its IANA time zone, current UTC offset and daylight-saving status | ![Financials](.github/screenshots/10-financials.png) **Financials** — quotes, opportunities, freight audit, credit overrides, statements, GL export and reports in one hub |

---

## Features

### Shipments & Cargo
- **Shipment lifecycle tracking** — container-level cargo detail (commodity, weight, volume, IMDG DG class), Shipper/Consignee/Principal parties, and a Requires Review status stage.
- **Persistent shipment header** — ID, route, dates, vessel, contract, TEU, and a Door→POL→POD→Terminal journey bar visible across every sub-page, correct even for Door pickups and multi-leg transshipment routings.
- **» Advance bar** — a rail down the right edge of every shipment page: » (or Alt+→) saves what the page has unsaved and opens the next item of the shipment's sidebar, in the admin-set order, read-only and locked pages included; a save that fails keeps you on the page with the reason. Every other way out (sidebar, Back, command palette, Sign Out) saves first too; an idle sign-out saves what passes and keeps nothing on the computer.
- **Re-check on open** — opening a shipment page checks the saved shipment against today's rules and marks what no longer passes at its field, with links to fix it there.
- **Needs a fix** — when something a shipment relies on changes (an office is deactivated, the Charge Codes list changes, a carrier sends new times), its shipments are checked again in the background: the bell's *Needs a fix* lists the ones you can see with the cause, the shipment header counts what there is to fix, and both open the page at the field. An hourly re-check catches the rest.
- **Parties & Offices and Conditions in Trade Horizon Next** — framed sections with a section nav and one highlighted action (Edit parties, Edit conditions); each party shows where it is, the offices sit side by side.
- **Multimodal route legs** — a 14-column leg table (Pick-up/SEA/Feeder/Rail/Air/Delivery) with auto-derived carrier fields and a routing-term engine (e.g. `DR-CY`) computed from the carrier-covered legs.
- **Full audit trail** — every field change, status transition, and container edit logged as a colour-coded timeline on the shipment history page.
- **Threaded messages** — a real-time (WebSocket, polling fallback) per-shipment message panel with unread badges and role/timestamp display.
- **Quick container setup** — configure count, equipment type (visual TEU picker), weight, volume, and DG flag directly on the New Shipment form.
- **Declared value** — customs/insurance value with a 10-currency select, surfaced on every relevant generated document.
- **New-tab workflow** — open a shipment in its own tab with an unsaved-changes guard before closing.

### Scheduling & Booking
- **Sailing search & booking** — search live or demo sailings by a 2/4/8/12-week window and attach one to a shipment's schedule with one click.
- **Schedule History** — a read-only audit trail of every sailing added or removed, including transshipment (TSP) multi-leg detail.
- **Sailing management safeguards** — the active sailing is highlighted in the picker, replacing one requires confirmation, and inconsistent ETD/ETA surfaces a warning badge.
- **Editable Route Legs on the Schedules page** — legs auto-order Pick-up-first/Delivery-last; "Add Sailing" updates every affected leg on a multi-leg pick, not just the first.
- **Dedicated Services** — an Export/Import services dashboard (VGM, Pickup, Delivery, Loading, Fumigation, Storage, Customs Clearance, and more), each with a vendor, office, and a fully audit-logged status lifecycle.
- **The trucker's run** — with merchant's haulage, Pickup and Delivery plan the stops (empty depot, door, terminal, or any other), a planned gate in and out per container in each stop's local time, the carrier's cut-offs with checks, and print it all on the trucker's Pickup / Delivery Plan; the trucker is the service's vendor.
- **DCSA carrier messages** — every booking goes to the carrier as a DCSA Booking 2.0 message, placed with the carrier's local office (the shipment's carrier booking office, at its own location, with our customer number at the carrier); Shipping Instructions go as DCSA Shipping Instructions 3.0 (with any issued House B/L inside), and the carrier's Master B/L drafted from them is reviewed against what was sent and approved in CargoDesk, and once issued is corrected by a DCSA amendment of only what differs; each container's equipment is its ISO 6346 code (45' units too) and its seals a list with who applied each; each container's VGM goes as DCSA VGM 1.0, every declaration kept with its evidence and a VG01 VGM Declaration; the carrier's Track & Trace 3.0 events (pulled or pushed) and vessel schedules (OVS 3.0) drive container events, vessel times and milestones, with AIS as the fallback; the carrier's Arrival Notice (DCSA 1.0) moves the ETA, fills free time and lists its charges to add as accruals, and Port Call 2.0 berth times move the legs. Dangerous goods are declared on the booking (UN number, name, class, weight, packages) with the shipper's own 24-hour emergency contact from its customer profile. Every message is checked against the published spec, including fields the spec doesn't define, before it's sent. A carrier without its own integration is played by the built-in demo carrier (badged DEMO CARRIER), and only the carrier confirms.
- **The main vessel** — a transshipment is listed under its main vessel (the longest-transit leg, marked MAIN) everywhere a sailing is picked, with feeders in order; the shipment's vessel follows it.
- **Requested vs Carrier** — Booking & Review compares every detail requested with the carrier's confirmation (vessel, dates with day deltas, legs, equipment, cut-offs, parties, charges), then accept the carrier's version, ask it to amend, or escalate.
- **Booking escalations & Lane Steering** — a rejected, changed or unanswered booking goes to OCC/AY or CCL/CO (and on to Trade/AY) for an alternative, guided by the carrier order per trade lane, and OCC/BK books as instructed — all inside the shipment.
- **Where to book** — when a contract is assigned on a steered lane, a pop-up shows each carrier option in order with its space configuration and the buy price for the shipment's own containers (reefer, DG and per-B/L rows included, in USD); the pick is the first option with room for the whole shipment. Booking a lower option asks a reason code; past a configuration's space and overbooking a warning says the carrier may reject it (never blocked, and again at Send); a contract that can't price a container type can't be booked from there; "Don't use the steering" asks a reason and opens the contract search, where a booking is unsteered and counts against no space. Reasons come from Master Data → Reason Codes. The Dashboard's Steering tab gives the steering rate by lane and carrier.
- **Contract lookup** — on a lane with no steering (and after "Don't use the steering"), picking a Central contract opens one table: a row per contract number with how many routings fit, the named account (marked when it isn't the shipment's principal), services, validity, the ocean freight rate for each of the shipment's container types, the reference, the best buy rate for its containers and the space a configuration has left; rows open into references and route lines (pick-up, POL, transshipment, POD, delivery) and "Use this routing" books one. A contract with no configuration while another still has room asks why.
- **Steering on the Dashboard** — Dashboard → Steering has four views on its dates, carriers and lane: the steering rate (now with the bookings made without steering), unsteered bookings by contract beside the contract's space configuration with the reasons and the buy against the steering's pick, customer performance (the space held for each customer against what they used, with bars, a 6-week trend, the contracts their TEU went on, and amber under 70 % used or over 10 % cancelled, thresholds admins and Trade Managers change), and a carrier count (each carrier's TEU split steered / unsteered / spot / customer own, and what the carrier counts against each allocation).
- **Weekly space** — a space configuration holds its TEU per period or per ISO week: the Confirmed TEU spread over the weeks (or the same every week), each week planned as the trade sees fit up to the confirmed TEU plus any overbooking, counted in each shipment's ETD week everywhere it's shown.

### Contracts & Space Allocation
- **Carrier contracts** — rate contracts with route legs, POL/POD location type, validity, and IMDG class filters, MDM-managed.
- **Contract matching** — resolves eligible contracts from a shipment's route/dates/routing term, with inclusive carrier-haulage logic.
- **Space configurations** — set up contract first: type the contract number or reference (or find it by port, customer or carrier) and the carrier, reference, lines, service and customer fill in; All services or one, routings added to one configuration, contracts with no fixed POL/POD, another customer than the named account (noted), and an overbooking as a percentage or TEU on top. The list has conflict detection, utilisation sparklines, an alert-threshold badge, a trade split into Origin and Destination Trade, search, column filters and a sort by awarded TEU or consumption, plus a renewal archive for expired configs.
- **Linked Shipments & consumption tracking** — see every shipment consuming a config's space (contract-aware, resolves linked-port equivalents), and a Dashboard view of Allocated vs. Consumed TEU per contract.
- **Requires Attention** — a landing-page section surfacing over-threshold allocations and shipments needing review, worst-first.

### Spot Rates & Margins
- **Spot offers** — a carrier's spot price (a classic quote or an instant digital offer) with its quotation number, charges, validity and penalty terms, typed in, picked, or taken from the carrier (one offer per departure; the demo carrier stands in), attached to a quote or a SPOT shipment, whose BUY lines it becomes and whose booking it goes on.
- **Guardrails** — an expired digital offer can't be booked; cancelling a confirmed spot booking shows the cancellation or no-show fee first and accrues it as a cost line; freight audit checks invoices against the offer.
- **Margin Rules** — the margin a quote adds (USD per container or % of the buy) by customer, lane and container, with a minimum that flags, never blocks.

### Accounting & Reporting
- **Financials hub** — Quotes, Opportunities, Reports, Freight Audit and Credit Overrides share one sidebar group and a hub page of cards with live counts; each page keeps its own address and access rules.
- **Operational accounting** — per-shipment BUY/SELL cost lines named from one Charge Codes list (with the carriers' codes for each; a line named off the list is flagged and corrected on the line before it can be posted, invoiced or exported; a charge the company doesn't use is switched off, not deleted, and so is a reason code), multi-currency FX, per-container assignment, and a full change-history modal.
- **Margin & GP reporting** — Buy/Sell/Gross Profit/Margin KPIs with a 6-week trend and carrier/trade-lane breakdowns, computed server-side in USD.
- **Billing Performance report** — every invoice, enriched and filterable by status/office/customer/lane/carrier.
- **CSV & XLSX export** — a one-click shipments CSV, plus a 4-sheet Excel dashboard workbook (programmatic or chart-enabled template-based).

### Compliance & Documents
- **Denied-party screening** — sanctions screening across every party role on a shipment, with a roll-up compliance status view.
- **Document Readiness Overview** — a coverage bar showing confirmed/draft/missing status across every required document type.
- **Signed PDF generation** — every generated document (B/L, invoices, packing lists, and more) is a real, tamper-evident signed PDF.
- **House Bill of Lading** — issued only when complete, under the issuing office's number series; shipped on board or received for shipment, to order, originals and copies, charges or "as arranged", every vessel; an originals log, telex release notices, corrections as version 2 under the same number, and release only once collect charges are paid. Also issued and surrendered as an eBL (DCSA eBL Issuance and Surrender 3.0). One title to the cargo: the originals are logged out and back, an issued B/L is voided only by an admin and never while originals are out, for a live eBL, or after surrender or release; "shipped on board" needs every container loaded.
- **Freight Audit & Payment** — reconcile carrier invoices against contracted rates and accrued costs, with a Detention & Demurrage pre-audit.

### Master Data
- **Carriers, vessels & ports** — a 349-vessel IMO registry and a 14,269-record UN/LOCODE port directory with linked-port relationships and trade-lane assignment.
- **Customers** — full CRUD with address/contact detail, searchable typeahead used across every party-picker in the app.
- **Loop Codes** — a carrier service-loop registry with separate Eastbound and Westbound port rotations (a port can appear in both), a rotation-timeline viewer, and a world map of every loop, linkable from any shipment's derived loop code.
- **HS Codes** — a curated registry of real 6-digit Harmonized System codes with chapter filtering, used by a typeahead picker on cargo forms, plus a live (never stored) EU tariff lookup.
- **Facilities** — terminals from the SMDG Terminal Code List (imported by an admin at run time, never shipped with CargoDesk) and depots added by hand: the places a haulage stop picks.

### Collaboration & Operations
- **Integration Board** — a 6-column Kanban (Ready→Released) with drag-to-reorder, Epic→Story→sub-task nesting, and per-shipment ticket linking.
- **Command Center** — a full-screen operational dashboard with live KPIs, an exception queue, a carrier on-time scorecard, and a transit-time trend chart.
- **Entity audit log & notifications** — a generic CREATED/UPDATED/DELETED history for master-data records, plus a notification bell combining threshold alerts and system messages.
- **AI Agent chat** — a tool-calling assistant that can look up shipments, contracts, and allocations on request.

### Platform
- **Authentication & RBAC** — JWT login with nine roles (admin, operator, OCC/BK, OCC/AY, CCL/CO, Trade/AY, Trade Manager, Sales, viewer), office and trade-lane scoping, whole-shipment edit-locking, and an admin role-switcher for testing lower-privilege views.
- **Security hardening** — per-IP login rate limiting, a configurable password-expiry policy, and optional Azure AD/Entra SSO.
- **Landing page** — fleet KPIs, a weather widget, and a live FX currency converter.
- **Light/dark theme (including the Trade Horizon Dashboard and shipment pages), Excel-style column filters and resizable columns on the main lists, and a built-in User Manual** covering Incoterms 2020 and IMDG dangerous goods classes.
- **System Health** — a one-click check across every internal route and external service dependency.

---

## Tech Stack

| Layer      | Technology |
|------------|-----------|
| Frontend   | React 18, Vite, custom design system (inline styles via design tokens) |
| Backend    | Node.js 22.5+, Express |
| Database   | SQLite via `node:sqlite` (built-in, no ORM) |
| Real-time  | WebSocket via `ws` package (shared HTTP server, `/ws` path) |
| Charts     | Recharts |
| Diagrams   | Mermaid (Kanban Epic diagram view) |
| PDF Export | jsPDF + jsPDF-AutoTable (document builders) |
| XLSX Export | ExcelJS (server-side workbook generation + template population) |
| Auth       | JSON Web Tokens (`jsonwebtoken`), `bcryptjs` password hashing |
| FX Rates   | Frankfurter / ECB API (free, no key required) |
| Weather    | Open-Meteo API (free, no key required) |

---

## Getting Started

### Prerequisites

- **Node.js 22.5 or later.** The database itself is Postgres-compatible — a real `postgres://`
  connection via `DATABASE_URL` in production, or an embedded `@electric-sql/pglite` instance
  with zero setup for local dev when `DATABASE_URL` is unset.

  Check your version: `node --version`

  If you use [nvm](https://github.com/nvm-sh/nvm) or [fnm](https://github.com/Schniz/fnm), the `.nvmrc` at the project root pins Node 22 — run `nvm use` or `fnm use` before installing.

### Install

```bash
git clone https://github.com/alex-mitroiu/CargoDesk.git
cd CargoDesk
npm install
```

### First-Time Setup

Nothing to run. On its first start the server creates its schema and a default admin account, then
loads its reference data from the committed files in `data/`: 14,270 ports, 68 carriers, 211 countries
with their trade lanes, regions, commodities, HS codes and, outside production, a sample list of 350
(retired, mock) vessels. That takes a few seconds. In the background it then downloads the SMDG Terminal
Code List once (1,259 terminals at 735 ports; it is never committed because its repository states no
licence) and tries again later if it can't reach GitHub. A later release whose data files gained rows
adds only those rows at its next start; nothing you edited or removed is touched. Admins can see what
was loaded at `GET /api/reference-data`. (`npm run setup` still works: it now only starts the server
once and stops it cleanly.)

Optionally, `npm run seed:sample-data` also loads a committed snapshot of realistic demo business
data (shipments, customers, contracts, tickets) instead of starting from an empty shell. Neither
step carries any real user accounts — those are yours to create.

### Run

```bash
# Start the API + WebSocket server (port 3001) and Vite dev server (port 5173) together
npm run dev
```

Open [http://localhost:5173](http://localhost:5173)

### Stopping the Server

> ⚠️ **Don't force-kill the server** — Task Manager, `taskkill /F`, or closing a detached
> terminal can end the process before it closes its database connection, risking a corrupted
> database that then needs manual recovery.

`npm run dev` runs the API server, Vite, and every microservice as child processes under
`concurrently`. Whether a plain Ctrl+C in that terminal cleanly reaches all of them (especially
on Windows, where cross-process signal delivery is unreliable — a `taskkill` or a scripted
`process.kill` against the API server commonly force-terminates it outright rather than letting
its shutdown handler run) isn't guaranteed. The reliable way to stop the API server cleanly,
regardless of how it was started, is its dev-only graceful-shutdown route — it closes the HTTP
server and the database connection before exiting, then the process exits on its own:

```bash
# macOS / Linux
curl -X POST http://localhost:3001/internal/dev/shutdown
```

```powershell
# Windows PowerShell
Invoke-WebRequest -Uri http://localhost:3001/internal/dev/shutdown -Method POST
```

It only answers on `localhost`, and only outside `NODE_ENV=production`. Use it before closing a
terminal window, restarting after a code change, or killing a stuck port (see Troubleshooting
below) — it's the same clean shutdown a signal handler runs, just reachable over HTTP so it
works even for a detached or background process.

That route stops the API server alone (for a restart). **To stop everything `npm run dev` started**,
add `?stack=1`, or use **Shutdown Dev Server** in the app (Settings → Danger Zone, or the header's
⏻ for an admin): each microservice and Vite are asked to stop first (every service closes its own
database on the way out, and so does Ctrl+C), the API server waits until their ports are closed,
then stops itself, and `npm run dev` ends. Its log line names anything still running.

```powershell
Invoke-WebRequest -Uri "http://localhost:3001/internal/dev/shutdown?stack=1" -Method POST
```

Want every reference row back exactly as the files have it (rows someone deleted included, ports
refreshed from `data/seaports.csv`)? That is `npm run seed`, a full restore. **Stop the server first**
(see above): it writes to the database directly, and with the embedded pglite database (no
`DATABASE_URL` set), running it while the server is still up will silently corrupt it; the corruption
only shows up the next time the server restarts. The script refuses to run if it detects the server
still listening on :3001, but stop it properly regardless of that guard, then restart once it finishes:

```bash
npm run seed             # full restore: ports, carriers, countries + lanes, regions, commodities, HS codes, vessels
```

Adding sample carrier contracts to poke around with is the opposite — `npm run seed:contracts`
talks to the live API over HTTP, so it needs the server **running**, not stopped:

```bash
npm run seed:contracts   # seeds sample carrier contracts (optional) — server must be running
```

### Default Login

On first startup, if no users exist, the server seeds a default admin account:

| Field | Value |
|-------|-------|
| Email | `admin@cargodesk.com` |
| Password | `admin123` |

> **Change the password immediately** in Application Settings → Users after your first login.

### NPM Scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | Start API server (port 3001) + Vite dev server (port 5173) concurrently |
| `npm run setup` | Optional: boots the server once (schema + reference data) and shuts it down cleanly. The server loads its reference data by itself |
| `npm run seed` | Full restore of the reference data from `data/` (deleted rows come back, ports refreshed; server must be **stopped**) |
| `npm run seed:contracts` | Seed sample carrier contracts |
| `npm run checkdb` | Inspect DB schema and row counts |
| `npm run export:template` | Regenerate `exports/dashboard-template.xlsx` |
| `npm run build` | Production Vite build |
| `npm run test` | Run API integration tests |

### Notes

- `pgdata/` (the embedded pglite database directory, used whenever `DATABASE_URL` is unset) is
  created automatically on the first server start and excluded from version control (see
  `.gitignore`). The reference data the server loads into it lives in `data/` (`seaports.csv`,
  `carriers.csv`, `countries.json`, `commodities.json`, `hs-codes.json`, `vessels.json`).
- Schema changes are applied via safe `ALTER TABLE`-style migrations at startup — no manual DB intervention needed.
- `npm run seed` (a full restore, never needed for a new install) needs the server **stopped** first (see Troubleshooting); `npm run seed:contracts` is the opposite — it talks to the live API, so it needs the server **running**.
- The FX converter and weather widget use free public APIs — no API keys required.
- The WebSocket server shares port 3001 with the Express API (`/ws` path). The Vite dev server proxies WebSocket connections automatically.

---

## Deployment

CargoDesk is 8 backend processes (the monolith plus 7 extracted microservices —
`services/document-distribution/`, `services/pdf-render/`, `services/contract-management/`,
`services/mdm/`, `services/screening/`, `services/kanban/`, `services/customers/`) plus a static
frontend build. `npm run dev` runs all of this in dev mode (Vite's own dev server + proxy). Each
microservice runs alongside the monolith's own local tables, not in place of them, until an admin
flips the matching `app_settings.*_source` toggle in Application Settings (see
ARCHITECTURE.md §8.1/§13). The monolith and every microservice are Postgres-backed
(`DATABASE_URL`), falling back to an embedded `@electric-sql/pglite` instance with no persistence
across a container recreation when it's unset. For anything else, there's a Docker path:

```bash
mkdir -p docker-secrets
openssl rand -hex 32 > docker-secrets/jwt_secret
openssl rand -hex 32 > docker-secrets/distribution_service_secret
openssl rand -hex 32 > docker-secrets/pdf_render_service_secret
openssl rand -hex 32 > docker-secrets/contract_service_secret
openssl rand -hex 32 > docker-secrets/mdm_service_secret
openssl rand -hex 32 > docker-secrets/screening_service_secret
openssl rand -hex 32 > docker-secrets/kanban_service_secret
openssl rand -hex 32 > docker-secrets/customer_service_secret
cp .env.example .env          # non-secret config (LOGIN_RATE_MAX, etc.) — see below
mkdir -p docker-data/uploads
docker compose up -d --build
```

**What has actually been verified (2026-09-21, Docker Desktop 4.91 on WSL2, v0.91.6):** all eight
images build; `docker compose up` starts the whole stack on the embedded pglite databases and the
monolith's `/api/health` reports all seven services reachable; the monolith boots in ~6 seconds, serves
the frontend and API, survives a hard kill and restart, and can be fully seeded (below); pdf-render
renders a real PDF through its in-container Chromium; `docker compose down` stops everything.
**Not verified:** running against a real Postgres (`*_DATABASE_URL`), any orchestrator, or the
authenticated monolith-to-service calls that only begin once an admin flips an `app_settings.*_source`
toggle.

Things to know before running it:

- **A fresh container seeds itself.** Its first start loads the reference data (14,270 ports, 68
  carriers, 211 countries and their trade lanes, regions, commodities, HS codes; the mock vessels are left
  out under `NODE_ENV=production`, which the images set) and then downloads the SMDG terminal list in the
  background — the container needs outbound HTTPS to raw.githubusercontent.com for that, and keeps
  retrying (1 h, 2 h, … at most a day apart) until it gets through; an admin can upload the CSV meanwhile.
  `REFERENCE_DOWNLOADS=off` switches the download off. No seed step:
  ```bash
  docker run -d --name cargodesk -v cargodesk-pgdata:/app/pgdata -p 127.0.0.1:3001:3001 \
    -e JWT_SECRET="$(openssl rand -hex 32)" cargodesk-monolith
  ```
  Without a volume on `/app/pgdata` the data disappears when the container is recreated. Always stop
  it with `docker stop`, never `docker kill`.
- **Set `ADMIN_EMAIL` and `ADMIN_PASSWORD`.** The first admin account is otherwise the published default
  `admin@cargodesk.com` / `admin123`. Under `docker compose` they are read from `.env`; with a bare
  `docker run` pass them with `-e`. (Under `NODE_ENV=production`, which the images set, `ADMIN_EMAIL` is
  also the default SSO break-glass account, and the test-fixture admin `claudeagent@localhost` is never
  created.) They only take effect on a fresh database — an already-seeded one keeps its existing admin.
- **Behind antivirus HTTPS scanning or a corporate proxy** (Avast "Web/Mail Shield" was the cause
  here), `npm ci` inside the build fails with `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, because the container
  doesn't trust the interceptor's certificate. Export that root certificate to
  `docker-secrets/extra_ca.crt` (gitignored, and a public certificate, not a key) and build with
  `docker build --secret id=extra_ca,src=docker-secrets/extra_ca.crt -t cargodesk-monolith .` (every
  service Dockerfile has the same optional hook: `-f services/<name>/Dockerfile -t cargodesk-<name>`).

### Secrets management

The 8 processes share 8 secrets — one per process (`JWT_SECRET` for the monolith, plus one
`<NAME>_SERVICE_SECRET` per microservice — see `docker-compose.yml`'s own `secrets:` block for the
current list, which is the source of truth this section is kept in sync with). Running via
`docker compose`, they're passed using Compose's native file-based `secrets:` mechanism — mounted
at `/run/secrets/<name>` inside each container, never exposed via `docker inspect` or a
process-env dump the way a plain `environment:` value is. Each process reads its own secret via a
`<NAME>_FILE` env var pointing at the mounted path (`lib/dockerSecret.js`, duplicated per-service
since there's no shared module between independent processes — same reasoning as
`roundCents()`'s own duplication), falling back to a plain `<NAME>` env var and then an insecure
dev default if neither is set — so `npm run dev` and a bare `docker run -e JWT_SECRET=...` both
still work unchanged. `docker-secrets/*` (the actual secret files) and `.env` are both gitignored;
`.env.example` documents the plain-env-var fallback path for anything not going through Compose
secrets.

Beyond "generate real random values and keep the files/env out of version control," there is
no actual secrets-management story here: no vault, no rotation, no per-environment separation.
That's a real, honestly-acknowledged gap for anything beyond a single-operator self-hosted
deployment — a legitimate future ask once this deployment path itself exists and has actually
been used, not solved here.

---

## Troubleshooting

**`Cannot find module 'mermaid'` (or any other missing package)**
You probably skipped `npm install`. Run it before `npm run dev`:
```bash
npm install
npm run dev
```

**`RuntimeError: Aborted(). Build with -sASSERTIONS for more info.` out of `@electric-sql/pglite`, usually inside `initSchema`**
The embedded pglite database tolerates exactly **one** connection to `pgdata/` at a time.
Running `npm run seed` (or any other direct-DB script) in a second terminal while the server is
still up in the first will silently corrupt it — with no error at the time it happens. The
corruption only surfaces later, on the server's *next* restart, as this exact opaque abort.
`npm run seed` now refuses to run at all while it detects the server on :3001, specifically to
prevent this — but if you already hit it: stop the server, delete `pgdata/` (there's no repair
tool for pglite specifically — a real Postgres data directory can sometimes be recovered with
`pg_resetwal`, pglite cannot), and restart the server: it reinitializes a clean schema and loads
the reference data again by itself. If this happens on a **first ever** boot with no prior `pgdata/` at all
(nothing to have raced against), you've likely hit a different, platform-specific pglite WASM
bug (confirmed to occur on very new macOS/Apple Silicon builds as of writing) — try
`npm install @electric-sql/pglite@<an older version>`, or set `DATABASE_URL` to a real local
Postgres instance instead (`lib/db.js` supports both transparently).

**`Error: listen EADDRINUSE :::3001` or `:::5173`**
A previous server process is still running on that port. If it's port 3001 (the API server), try
the graceful shutdown route first — it closes the database connection cleanly instead of just
ending the process (see [Stopping the Server](#stopping-the-server) above):
```bash
curl -X POST http://localhost:3001/internal/dev/shutdown
```
If that doesn't respond (a genuinely hung process) or it's port 5173 (Vite, which has no such
route — just a dev static server, nothing to corrupt), fall back to killing it directly:
```bash
# Windows
netstat -ano | findstr :3001
taskkill /PID <pid> /F

# macOS / Linux
lsof -ti:3001 | xargs kill
```

**App starts but Master Data is empty**
The server loads its reference data by itself before it answers its first request, so empty port,
carrier or country lists mean that load failed: the server log says why (look for "Reference data").
In production the vessel list starts empty on purpose (the shipped list is mock data); ships arrive with
AIS vessel tracking, or add one on Master Data → Vessels. Empty Facilities mean the SMDG download hasn't got through yet (the log says
when it retries; Update from SMDG or Upload the CSV brings it in now). To put every reference row back
as the files have it, stop the server first (see [Stopping the Server](#stopping-the-server) above), then:
```bash
npm run seed            # full restore: ports, carriers, countries + lanes, regions, commodities, HS codes, vessels
npm run seed:contracts  # sample carrier contracts (optional, server must be running)
```

**XLSX template export returns 404**
The base template has not been generated yet. Run:
```bash
npm run export:template
```
Then optionally open `exports/dashboard-template.xlsx` in Excel, add charts referencing the named ranges `WeeklySummary`, `ByCarrier`, or `ByLane`, and save.

---

## Project Structure

```
CargoDesk/
├── server.js                  # Entry point: Postgres/pglite schema, startup migrations, shared
│                              #   helpers, WebSocket server. HTTP routes live in routes/.
├── routes/
│   ├── auth.js                # /api/auth/*, /api/users/*, /api/access-configs/*, /api/scope-items/*
│   ├── shipments.js           # /api/shipments/* (CRUD, events, status-log, containers, messages, legs)
│   ├── allocations.js         # /api/allocations/* (CRUD, match, conflicts)
│   ├── mdm.js                 # carriers, vessels, ports, linked-ports, trade-lanes, countries,
│   │                          #   regions, unlocodes, commodities
│   ├── kanban.js              # /api/tickets/*, /api/ticket-links/*
│   ├── customers.js           # /api/customers/*, /api/sanctions/*, /api/fx/*
│   ├── contracts.js           # /api/contracts/*, /api/entity-events/*
│   ├── shipment-ops.js        # screening, cost-lines, milestones, documents
│   ├── finance.js             # /api/margin/summary
│   ├── system.js              # /api/health, system-messages, settings, schedules
│   └── export.js              # /api/export/shipments.csv, /xlsx, /template
├── vite.config.js             # Vite config: /api piped to :3001, /ws proxied
├── exports/
│   └── dashboard-template.xlsx  # Base XLSX template with named ranges (WeeklySummary, ByCarrier, ByLane)
├── scripts/
│   ├── import-mdm-data.js        # Full restore of the reference data (npm run seed); the server loads it by itself (lib/reference-data.js)
│   ├── seed-contracts.js         # Seeds sample carrier contracts (npm run seed:contracts)
│   ├── checkdb.js                # Dev utility — inspects DB schema and row counts (npm run checkdb)
│   └── create-export-template.js # Generates exports/dashboard-template.xlsx (npm run export:template)
├── data/
│   ├── seaports.csv           # 14,270 UN/LOCODE records
│   ├── carriers.csv           # 68 carrier records
│   ├── countries.json         # 211 countries and their trade lanes
│   ├── commodities.json       # 294 commodity codes
│   ├── hs-codes.json          # 48 HS-6 codes
│   └── vessels.json           # 350 vessels (mock: retired ships; loaded outside production only)
│                               #   all loaded by the server itself on its first start (lib/reference-data.js)
├── db/
│   └── cargodesk.sample.db    # Older SQLite copy of the reference data (data/countries.json was taken from it);
│                               #   no longer read at run time
└── src/
    ├── api.js                 # All fetch wrappers (api.shipments, api.export, api.costLines…)
    ├── tokens.js              # Design tokens, theme system, route-matching helpers
    ├── version.js             # VERSION, CODENAME, CHANGELOG
    ├── toast.js               # Pub-sub toast emitter
    ├── App.jsx                # Routing, navigation, top-level state, auth guards, role switcher
    ├── AuthContext.jsx        # createContext + useAuth hook — user, activeRole, canEdit, isAdmin, isViewer
    ├── main.jsx
    ├── dev/
    │   ├── CargoDesk.postman_collection.json   # All API routes in 18 resource folders
    │   └── CargoDesk.postman_environment.json  # {{baseUrl}} = http://localhost:3001
    ├── components/
    │   ├── primitives/
    │   │   ├── ActionMenu.jsx
    │   │   ├── Badge.jsx
    │   │   ├── Btn.jsx
    │   │   ├── DatePicker.jsx
    │   │   ├── Form.jsx
    │   │   ├── Modal.jsx
    │   │   ├── Pagination.jsx
    │   │   ├── Spinner.jsx
    │   │   ├── ToastContainer.jsx
    │   │   └── useResizableColumns.jsx   # Drag-to-resize hook, widths -> localStorage
    │   └── shared/
    │       ├── CommodityCombobox.jsx     # Typeahead with GradePill + CommodityPickerModal
    │       ├── CountryCombobox.jsx
    │       ├── CountryLocationsModal.jsx
    │       ├── CustomerCombobox.jsx      # Typeahead + full-picker modal for parties
    │       ├── EntityHistoryModal.jsx    # Generic audit-log timeline viewer
    │       ├── IncotermsModal.jsx
    │       ├── PortCombobox.jsx          # position:fixed dropdown (escapes modal overflow)
    │       ├── SailingPickerModal.jsx    # Shared sailing search modal (selectLabel prop)
    │       ├── UserManagementPanel.jsx   # Admin-only user CRUD (name, email, role, status, last login)
    │       └── VesselCombobox.jsx        # {VesselCombobox, VesselField} named exports
    └── pages/
        ├── LoginPage.jsx                # Centered login form; calls api.auth.login → onLogin(token, user)
        ├── LandingPage.jsx              # Fleet KPIs, weather, FX, calendar week, system messages
        ├── ShipmentsPage.jsx            # Shipment list + filters + ⬇ CSV export + ShipmentForm
        ├── ShipmentFormPage.jsx         # New/edit shipment form; LegsTable (shared with Contracts & Schedules)
        ├── ShipmentDetailPage.jsx       # Overview — View Only banner + ServicesPanel; ContainerForm, MessagesDrawer (WebSocket)
        ├── ShipmentConditionsPage.jsx   # Contract Type, Incoterm, Booking Ref, B/L, commodity, declared value
        ├── ShipmentContainersPage.jsx   # Cargo — container CRUD, VGM/CY-cutoff/Demurrage Compliance column
        ├── ShipmentPartiesPage.jsx      # Parties & Offices
        ├── ShipmentSchedulesPage.jsx    # Contracts & Schedules — route hero, Route legs (rail / route table), contract + space, Schedule History
        ├── schedules/                   # That page's parts: SchedulesParts.jsx, RouteGlobe.jsx (canvas globe), usePorts.js
        ├── ShipmentMilestonesPage.jsx   # Milestone stepper
        ├── ShipmentAccounting{Costs,Invoices,Gp}Page.jsx  # Cost Entry / Invoice Entry / GP Overview
        ├── ShipmentTicketsPage.jsx      # Linked Integration Board tickets
        ├── ShipmentHistoryPage.jsx      # Paginated shipment event log
        ├── DashboardPage.jsx            # Overview + Contract Consumption + Margin (⬇ XLSX) tabs
        ├── SpaceConfigurationsPage.jsx  # Standalone Space Configs page with Linked Shipments modal
        ├── DashboardArchivePage.jsx     # Expired allocations + renew flow
        ├── FinancialsPage.jsx           # Hub for the Financials sidebar group (Quotes, Opportunities, Reports, Freight Audit, Credit Overrides)
        ├── KanbanPage.jsx               # Ticket board with drag-to-reorder, nesting, WIP limits
        ├── AppSettingsPage.jsx          # API Controls + Finance + Users (admin only) tabs
        ├── UserManualPage.jsx           # Incoterms 2020 + IMDG reference
        ├── AboutPage.jsx                # DB schema, features, changelog
        └── mdm/
            ├── MdmCarriersPage.jsx
            ├── MdmCommoditiesPage.jsx       # 294 Maersk commodity codes
            ├── MdmContractsPage.jsx         # Contracts with legs (loc type selectors) and IMDG filters
            ├── MdmCountriesPage.jsx         # Countries + port count + trade lane assignments
            ├── MdmCustomersPage.jsx         # Customer records with address + contact fields
            ├── MdmLinkedPortsPage.jsx
            ├── MdmPortLocationsPage.jsx     # 14,269 UN/LOCODE ports
            ├── MdmRegionsPage.jsx
            ├── MdmTradeLanesPage.jsx        # Trade lanes + country assignments
            ├── MdmUNLocationCodesPage.jsx
            └── MdmVesselsPage.jsx           # 349 IMO vessels
```

---

## Database Schema

152 tables in the monolith (plus the archive database's archived_records, lib/archive.js) — schema declared in `lib/schema.js` at startup, migrations applied automatically. See the About page's **Architectural Details** tab for the full domain-grouped list; the table below covers the core/most-referenced ones.

| Table | Purpose |
|---|---|
| `shipments` | Core shipment records with party fields (shipper, consignee, principal) |
| `containers` | Container-level cargo detail, plus VGM/CY-cutoff/Demurrage-Detention compliance fields (v0.30.0) |
| `allocations` | Space configurations (TEU per carrier / route / contract, per period or per week) |
| `carriers` | Carrier MDM |
| `vessels` | Vessel MDM (IMO registry) |
| `port_locations` | 14,269 UN/LOCODE ports (has `last_synced_at`) |
| `linked_ports` | Port equivalence pairs — used for conflict detection and route matching |
| `trade_lanes` | FIATA high-level trade lanes |
| `country_trade_lanes` | Country → lane assignments |
| `regions` | Region MDM |
| `countries` | ISO 3166-1 countries + `portCount` via LEFT JOIN |
| `carrier_offices` | A carrier's own offices and companies, kept as line agents under Master Data → Suppliers (one profile per agency and carrier, with desks: an address per kind of message); with `carrier_office_coverage` (port or country, direction, role: booking, import, billing) they give each shipment its carrier offices (`shipment_carrier_offices`). A carrier with no DCSA connection is booked by e-mail to the booking agent's Bookings desk |
| `facilities` | Terminals (SMDG Terminal Code List, downloaded once on the first start, then by an admin) and depots added by hand: the places a haulage stop picks |
| `reference_data_loads` | One row per reference dataset the server loaded from `data/` (file version, the keys it held, rows added): a later release's changed file adds only its new rows |
| `haulage_stops` | A Pickup or Delivery service's stops in order (shared route or one container's own), with `haulage_stop_times` per container: planned and actual gate in/out |
| `tickets` | Kanban board cards (`shipment_id`, `parent_id`, `assignee_id`, `due_date`, `version`) |
| `ticket_links` | Cross-ticket dependency relationships (blocks / is blocked by / etc.) |
| `shipment_events` | Full audit log: `FIELD_UPDATED`, `STATUS_CHANGED`, `CONTAINER_ADDED/REMOVED/UPDATED` |
| `shipment_messages` | Per-shipment threaded messages with author, role, and timestamp |
| `shipment_legs` | Multimodal legs: `leg_type`, `movement_type`, `pol_loc_type`, `pod_loc_type`, `movement_by` |
| `shipment_cost_lines` | BUY and SELL cost lines per shipment with source tracking (`source`, `modified_at`) |
| `shipment_milestones` | Per-shipment milestone steps with estimated date, completion timestamp, and note |
| `shipment_schedules` | Per-shipment saved sailings: carrier, vessel, voyage, ETD, ETA, transit days, isMock flag, saved by |
| `shipment_services` | Dedicated Services (Export/Import): service type, status lifecycle, vendor, office, dates |
| `shipment_screenings` | OFAC/SDN screening results and manual override records |
| `shipment_documents` | Uploaded document metadata (filename, type, label, path) |
| `status_log` | Shipment status transitions (legacy, kept for compatibility) |
| `entity_events` | Generic audit log for allocations, carriers, and contracts |
| `test_items` | Dedicated test-case repository (Test Folder/Plan/Run/Case) — separate from `tickets`, optional `shipment_id` FK |
| `test_case_links` | Test Case ↔ Story links, bidirectional "Tests" / "Is tested by" relationship |
| `edi_messages` | Per-shipment carrier EDI log — direction (out/in), message type, raw/parsed payload, `is_mock` flag |
| `container_events` | Per-container FCL lifecycle log — event type, location, occurred at, recorded by |
| `commodities` | 294 Maersk freight commodity codes (Grades M/K/E/S/Q) |
| `customers` | Customer records with full address and contact details, and a shipper's dangerous goods emergency contact |
| `contracts` | Carrier rate contracts with IMDG class filters and validity window |
| `contract_legs` | Origin / destination port pairs per contract with linked-port flags, haulage columns, and loc types |
| `contract_rates` | Rate entries per contract |
| `milestone_templates` | Reusable milestone step definitions grouped by template key, carrier, and trade lane |
| `system_messages` | Operational notices with severity and minute-precision active date/time range |
| `sanctions_entries` | OFAC SDN entity records |
| `sanctions_syncs` | OFAC sync history (timestamp, source, record count) |
| `app_settings` | Key-value store for server-side config (API keys, feature toggles, recurrence) |
| `users` | Authenticated users: email, name, `password_hash`, roles (one or more of the nine, see Platform), `is_active`, `last_login` |
| `carrier_bookings` | One carrier booking per shipment: DCSA state, the carrier's confirmation (for Requested vs Carrier), requested ETA |
| `booking_escalations` | Escalated bookings and their steps (who holds it, instructions, the outcome) |
| `lane_steerings` | The carrier order per trade lane, for everyone or one customer, with a note; Where to book reads it, and each shipment keeps its steering verdict |
| `validation_issues` | A shipment's problems under today's rules, kept with what caused them and cleared when fixed; the bell's Needs a fix reads it |
| `reason_codes` | The reasons given against or without the steering, or for skipping a space configuration; each code says where it can be picked |
| `spot_offers` / `spot_offer_lines` | Carrier spot offers: reference, kind, validity, penalty terms, and their charges |
| `margin_rules` | The margin a quote adds, by customer, lane and container, with a minimum |
| `user_scope_items` | Per-user shipment scope restrictions (carrier, POL, POD, trade_lane filters) |

See the built-in **About** page (i in the sidebar) for the full interactive schema reference with column descriptions and migration history.

---

## Changelog

Recent releases below; full version history (back to v0.1.0) lives in [CHANGELOG.md](CHANGELOG.md).

| Version | Codename | Summary |
|---------|----------|---------|
| 0.91.25 | Husbandry | Line agents under Suppliers, and booking by e-mail — Master Data gets a Suppliers section with Carriers and Line Agents: the carriers' local agents, one profile per agency and carrier (Same company when two share a tax number), each with desks (Bookings, Documentation & B/L, Import & release, Equipment & D&D, Accounts, General) that CargoDesk fills in when it writes to the agent, and the ports and countries it covers, edited on the profile; the carrier's profile shows who covers what. A carrier with no DCSA connection is booked by e-mail: the BR01 goes to the booking agent's Bookings desk (shown, and changeable), the carrier's answer is recorded on Booking & Review, and updates and cancellations go the same way; Freight Audit e-mails a dispute to the agent that issued the invoice, and the Arrival Notice page asks the import agent for release. The agent records old tests left in Customers are gone. Also since 0.91.24: the contract lookup on lanes without steering as one table (the best buy rate, rates per container type, the space left, the routings), Reason Codes and Charge Codes switched on and off instead of deleted, the idle sign-out ending at the timeout, the board's bugs fixed, and CI running every suite with Cypress in two jobs. Plus the pre-release audit (six findings fixed, among them the e-mail cancellation on every path that cancels a booking). |
| 0.91.24 | Soundings | Steering on the Dashboard, and shipments re-checked when what they rely on changes — Dashboard → Steering gets three views beside the steering report (which now counts the bookings made without steering): unsteered bookings by contract, beside the contract's space configuration, with the reasons given and the buy against the steering's pick for the same containers; customer performance (the space held for each customer against what they used, bars, a 6-week trend, the contracts their TEU went on, amber under 70 % used or over 10 % cancelled, thresholds admins and Trade Managers change); and a carrier count (each carrier's TEU split steered, unsteered, spot and customer own, and per contract what the carrier counts against the allocation). A shipment's problems under today's rules are now kept and found when the cause happens: an office deactivated, a Charge Codes list change or a carrier's new time re-checks the shipments that rely on it in the background, an hourly re-check catches the rest, the bell's Needs a fix lists the shipments with what happened, and the shipment header says how many things there are to fix; both open the page at the field. Plus the pre-release audit (five findings fixed: the carrier count one row per contract, a clean shutdown of the background re-check, and three smaller ones). |
| 0.91.23 | Allotment | Space configuration contract first, and steering on the shipment — a space configuration starts from the contract (type its number or reference, or find it by port, customer or carrier) and the carrier, reference, lines, service and customer fill in; space held per period or by ISO week with a planner, an overbooking (% or TEU), routings added to one configuration only (POL and POD looked up by code or place name, resolved as you leave the field) and open contracts; Where to book is a pop-up with each option's space and its buy price for the shipment's own containers, the steering's pick, a reason code from Master Data → Reason Codes when booking against or without the steering, and a warning, never a block, past the space and its overbooking, again at Send; Shutdown Dev Server stops the whole dev stack, each service closing its database; the pre-release audit TKT-OUGJ89 (five findings, all fixed). |
| 0.91.22 | Tariff | Split, copy, and one list of charges — a shipment splits into parts that sail on their own (the containers that can still move, on the same, the next or a later sailing) and a part goes back into the order with the carrier's amendment; a shipment copies into one to ten new ones (what every shipment needs ticked and locked, containers and services optional); an export office can e-mail a shipment's addresses when the carrier answers its booking (confirmed with the Booking Confirmation attached, with changes, partly, rejected, an update asked, a cancellation confirmed, and a change after confirming when ticked); charges are names from the Charge Codes list (Master Data → Finance): a typed code or alias is refused with the name to use, a line named off the list is flagged and corrected on the line before it is posted, invoiced, put on a statement or exported, and a carrier's unknown code lands as Other. Converting a quote asks only for what the quote lacks; Contracts & Schedules says why a contract came off; Test Tools lists only the user's own shipments; a carrier's notifications apply one at a time per booking; plus the pre-release audit (TKT-T391WX, six findings) fixed. |
| 0.91.21 | Survey | Leaving a page saves first, and a shipment says what no longer passes — every shipment-page editor saves before you leave it (Back and Forward, the command palette, a link, Sign Out, the » bar), or keeps you on the page with the reason; the field still in focus saves itself; idle sign-out saves what passes and discards the rest, keeping nothing on the computer, and the sign-in page names what was discarded; the New/Edit Shipment form saves on the way out instead of asking to discard. Opening a shipment page re-checks the saved shipment against today's rules: a red summary under the header lists what no longer passes on that page, each a link to its field (outlined with the reason), the other pages' problems as links, and a save refused for older problems lists them with links to fix them there. Parties & Offices and Conditions move to Trade Horizon Next: a section nav with one highlighted action (Edit parties, Edit conditions), framed sections, each party with where it is, the offices side by side; plus the pre-release audit (TKT-T9YOX9, one finding) fixed. |
| 0.91.20 | Tally | One rule set on every path — a shipment's required fields (ports, carrier, contract type and a Central shipment's contract, shipper, consignee, principal, Incoterm, commodity, an active export and import office, dates in order), the route (legs that meet, a carrier for every sea leg that names a vessel, dates in order, removing a leg included), saved sailings, container numbers on import, service types and a document's prerequisites are now refused by the server exactly as the screens refuse them, and a save that fixes a problem always goes through; taking a contract off makes a shipment Pending. Opening the app while the server is down keeps you signed in ("Reaching the server…", then "Cannot reach the API server") and only a refused session signs out. A PDF signature ending in a zero byte is read whole, the tests no longer age out with the calendar, vite build works from a lower-case drive letter, and the pre-release audit's finding (editing a saved sailing moved the sea legs past the route's rules) is fixed. |
| 0.91.19 | Laytime | Every carrier, one booking, and a clear answer when a carrier call fails — the carrier booking gap review is closed (reefer set points and settings per equipment line, shipper-owned and non-operating reefers, the nine DCSA dangerous goods facts, the request's ports and vessel from the sea legs, a roll or vessel swap on a confirmed booking kept, the carrier's requests for an update or an amendment as tasks, what changed since the carrier got the request, withdrawing an amendment, and the booking following DCSA Booking 2.0.4's state diagram, completed bookings included); the CarrierBooking API Hub keeps DCSA Booking 2.0.4 as the one booking for every carrier and connects a carrier with its own API through a connector and a namespaced extension, starting with CMA CGM (Booking Request 1.12.0, OAuth2 sign-in, its shipment API polled for the answer, the CMA details per equipment line, Before you send, and a demo CMA CGM in Test Tools); a failed carrier call names one of six causes and a CE- reference the server log shares, each carrier connection's health shows in System Health with one alert to admins when it fails, a booking request with no answer in time waits for the carrier before it can go again, Send update goes only when something changed, and the errors move to an archive database after 90 days, kept for good; a shipment's space on a space configuration is only held until its booking request reaches the carrier (at most 5 days, never later than 7 days before its ETD, or the configuration's own rule), then released or flagged by an hourly sweep; a missing or hidden shipment gets one clear answer and the app goes back to the list; pre-release audit TKT-7BDUTC: a saved carrier secret goes only to the address it was saved for, a booking request whose send failed no longer holds its space for good, withdrawing an amendment reports like every other carrier call, and a failure that keeps coming back stays live until 90 days after its last try. |
| 0.91.18 | Notation | The booking request sends what the carrier needs, and the House B/L panel gets its audit screens — every DCSA booking now carries the shipper's and consignee's own profile (address, contact, LEI/DUNS, VAT/EORI), a FAK shipment's real cargo descriptions and our shipment number as the customer's reference, and a missing account number or agent contact is reported instead of passing silently (TKT-JV1SF2). Carrier Booking → Details gains Transport document and loading: B/L or sea waybill, how many B/Ls, the place of issue, partial loading, customs references, each sent only when stated. Until the payment terms are saved the ocean freight follows Freight Terms and the rest the Incoterm, and Freight Terms itself follows the Incoterm until someone picks it (D1, TKT-ML3GRC). The House B/L panel records originals coming back, adds the on-board notation, compares the House with the carrier's Master, takes the shipper's approval of the draft and added clauses (TKT-J0SDVB). The SMDG import warns when a spreadsheet dropped a code's leading zeros. Pre-release audit TKT-T3QZ6Z: 5 findings, all fixed — a booking request refused before it goes saves nothing, Freight Terms takes only its three values, a locked shipment's cards are read-only. |
| 0.91.17 | Gazetteer | A new installation seeds itself — on its first start the server loads its reference data from its own files (14,270 ports, 68 carriers, 211 countries with their trade lanes, regions, commodities, HS codes and, outside production, the mock vessel list) before it answers any request, and downloads the SMDG terminal list once in the background, retrying until it gets through: no npm run setup or seed, no upload, and Docker containers no longer start empty. A later release adds only new rows; nothing edited or deleted is touched. Admins see each load at GET /api/reference-data; npm run seed is now a full restore. CI runs on what the first start loaded, with no seed step. The MDM Service's seed gained South Africa, Zambia, Zimbabwe and SGSIN. An SMDG CSV re-saved in a spreadsheet keeps its dates. The pre-release audit's fixes: Reset Demo Data keeps facilities, HS codes and the load record; one failing dataset no longer stops the rest. |
| 0.91.16 | Gatehouse | Carrier offices and the trucker's run — carrier offices replace the Carrier Agents list and the Line Agent parties: each carrier's booking, import and billing offices per port or country, picked for every shipment from its sea legs, with our account number per legal entity and the issuing office on carrier invoices; the Carrier Booking in Trade Horizon Next with foldable carrier offices and payment terms; a carrier's haulage leg from or to a door sends the door's address and contact from the shipper's or consignee's customer profile in the DCSA booking; Pickup and Delivery plan the trucker's stops (empty depot, door, terminal, from the new Master Data → Facilities with the SMDG terminal list) with a planned gate in and out per container, the carrier's cut-offs and their checks, printed on the trucker's plan; plus the findings of three audits (TKT-IFZANU, TKT-CJNFID, TKT-YQQWJR) fixed. |
| 0.91.15 | Collect | The office split — on the Carrier Booking the OCC/BK sets the payment terms (CPI) per DCSA charge category, each Prepaid or Collect with its responsible office, defaulted from the Incoterm and sent with the booking request; every cost and charge belongs to its category's office (the Costs and charges pop-up moves one), is billed to the party its term names and counts for its office's legal entity; an office's billing office issues every invoice of its shipments; one invoice per issuing entity and billed party, with VAT, GL Export, statements, reminders, collections and receivables following them, and GP by office; each line's own Prepaid/Collect follows its category; plus the findings of the QA export/import audit (TKT-KL28KB) and of the office split's pre-release audit (TKT-E9ZOIR) fixed. |
| 0.91.14 | Telex | Bundled release — House B/L terms and conditions per legal entity and language, printed after the face and carried by the eBL; the carrier's Master B/L as sent to you: printed from the carrier's DCSA data or its PDF read and checked against the shipment, its paper originals or eBL tracked until the carrier releases the cargo, and CargoDesk's own MB01 retired; shipment messages signed by whoever is signed in; Export for QA, a production shipment as one JSON file that a test system imports as an IMPORTED shipment that never sends anything; the principal set by the incoterm on every screen, through the API and on quote conversion, kept once someone chooses one, every party change on the History, and the invoice's Bill To naming who pays (a credit note the party its invoice billed); and the findings of the two pre-release audits (TKT-GC05AS, TKT-E1GOI6) fixed. |
| 0.91.13 | Drayage | Bundled release — Contracts & Schedules on the Trade Horizon next design (the header's facts, one blank leg to start a route, the space and the Lane Steering line instead of the charges); the route's rules on every save (pick-up, sea and delivery legs in that order, one Carrier's Haulage leg per side, dates that run forward), the whole route saved at once and refused with what's wrong and the order it should have; route problems in one dialog, and a contract that no longer fits the route taken off on Save after a warning, never while the carrier has the booking on it; typed contract legs (Pick-up, SEA, Delivery, with several places, the kind of place and the mode, so a barge pre-carriage can be priced) and the contract search reading the shipment's Carrier's Haulage leg wherever it sits (a container-yard pick-up never matched a contract before); the export and import offices filled from the ports, the creator's own office kept as the controlling office; and the four findings of the pre-release audit (TKT-YZ2EON) fixed. |
| 0.91.12 | Endorsement | Bundled release — the House B/L becomes a DCSA transport document (issue rules, the office number series, amendments as version 2, to order, originals and copies, every vessel, reefer and DG, the originals log, telex release, release checks) and can be issued and surrendered as an eBL; every carrier message is DCSA (Booking 2.0 conditions, Shipping Instructions 3.0, VGM 1.0, Track & Trace 3.0, the carrier's Master B/L reviewed, approved and amended, VGM declarations with evidence, carrier events driving milestones, OVS vessel times, Arrival Notice 1.0 with free time and charges as accruals, Port Call 2.0 berth times); equipment by ISO 6346 code with 45' units and seals listed with who applied them; one title to the cargo (originals logged out and back, void admin-only and never while a title is out, shipped on board only once every container is loaded); dangerous goods declared on the booking with the shipper's own 24-hour emergency contact from its customer profile; and the five main findings of the pre-release audit (TKT-KT4QIC) fixed. |
| 0.91.11 | Helmsman | Bundled release — booking escalations: when a carrier rejects a booking, confirms it with changes or doesn't answer in time, the shipment escalates to the new OCC/AY, CCL/CO and Trade/AY roles (routed by office and lane), who instruct an alternative that OCC/BK books as instructed, with a Booking column on the Shipments list and Lane Steering in Master Data setting each trade lane's carrier order; the main vessel (the longest-transit sea leg) heads every sailing and sets the shipment's vessel, and a Requested (A) vs Carrier (B) table shows what the carrier changed and lets it be accepted; SPOT becomes a priced carrier spot offer (entered by hand or taken from the demo carrier) with expiry guardrails, BUY lines, margin rules and the DCSA quotation reference on the booking; Where to book adds weekly space configurations, the steering waterfall with each option's free space in the contract picker, an out-of-order verdict that asks for a reason, and a Steering report on the Dashboard; and the date picker's calendar no longer opens off-screen inside glass cards. |
| 0.91.10 | Plimsoll | Bundled release — contracts are built from unique routing lines that space configurations tick and a new consumption dashboard tracks (bars per contract number, Sankey, steering); MDM commodity codes (FAK = 9999); VAT per charge line with reverse-charge self-assessment, and seven finance-integration gaps closed (statements carry VAT and one legal entity, receivables at gross, issued invoices can't be deleted); the 11 findings of the pre-release audit (TKT-SQVGJ2) fixed; Completed/Cancelled shipments locked and cancellation gated on the carrier booking and filings; correct time zones for all 14,270 locations; and DCSA everywhere begins: every booking goes to a DCSA carrier — its own integration or the built-in DCSA carrier (Test Tools → DCSA Carrier) — whose CONFIRMED confirms it, with manual confirmation and eAdapter retired and every DCSA message checked against the published specs. |
| 0.91.9 | Reckoning | Bundled release — three new financial-integration features: GL Export produces a generic journal-entry CSV (Charge Code → GL Account mapping, SELL recognized on invoice confirm, BUY on cost-line post, idempotent re-runs) for any accounting system; FX Revaluation reports unrealized gain/loss (booked value vs. today's live rate) and realized gain/loss (a new, fully optional Mark as Paid capture of what was actually received in the invoice's own currency); Consolidated Statement Billing lets a customer be billed once across several shipments instead of one invoice per shipment, excluding anything already invoiced individually or on another live statement. Two real bugs (a route-ordering collision, a placeholder-numbering mistake) were found and fixed by the new test suite itself; a third (a fabricated "gain" on an orphaned document) was caught by live browser verification after the tests already passed. |
| 0.91.8 | Bastion | Bundled release — adds a Charge Defaults engine (Master Data → Finance) so a Trade Manager can predefine BUY/SELL charge lines that auto-apply once per matching shipment by Principal/Movement Type/Region-Country-Location (most-specific-wins, contract lines always take precedence); makes seven Shipment Conditions fields directly editable; fixes Carrier Booking's Contract Number/Reference tiles and the carrier booking-request payload to carry the contract's own real, distinct number and reference instead of a duplicate; and closes a 16-finding self-audit of the prior two days' commits — most importantly, cost-line and document/invoice write routes are now gated by office side (a wrong-side user could previously write, or discover-then-delete, a line their own list view correctly hid them from), and a check-then-act race in the new Charge Defaults auto-apply is now atomic. |
| 0.91.7 | Landfall | Bundled release — closes out the Office-Side Permissions Epic (TKT-Z0LB0W, all 6 phases Released: per-shipment relative office-side scoping, fixed-side write gates, a vessel-arrived import-office-handoff Kanban trigger, and a 50-assertion regression suite) and completes the Trade Horizon restyle across every remaining Shipment Details page — Cargo and History get a stat strip and a real table, Involved Offices and Export/Import Services flatten to one card per side with a Your Side/Read-only badge, Invoice Entry/Cost Entry/GP Overview round out Accounting, and Shipping Instructions, Documents, Carrier Booking and Customs Filing move onto the same tokens in their existing layout; fixes a real bug where several new colour lookups didn't follow the app's live light/dark toggle, and a separate pre-existing bug where the Carrier Booking/Customs Filing Details↔Review tab strip could go stale when navigated to while the page was already mounted. |
| 0.91.6 | Concourse | Bundled release — the shared Shipments-style table system (column-header checklists, search, sort, paging) now runs on every list page: Quotes, Opportunities, Contracts, Customers, Freight Audit (both tabs), Credit Overrides, Schedule Search and Space Configurations; Space Configurations splits Trade Lane into Origin Trade and Destination Trade; Quotes, Opportunities, Reports, Freight Audit and Credit Overrides move into a new Financials sidebar group with a hub page of live counts; the shared Modal closes on Escape; and the shipment header's Loop route modal, which could not be closed, is fixed along with every other overlay that header opens. |
| 0.91.5 | Chartroom | Bundled release — Master Data gains a real Eastbound/Westbound loop-rotation editor (Loop Codes, one tabbed edit modal, a port allowed in both directions, AL1 now the real Hapag-Lloyd rotation) and a new HS Codes registry with a live, never-stored EU classification lookup, and the free-text HS Code inputs on cargo forms become a registry-backed picker; the Trade Horizon design (Dashboard, Shipment Details) now has a full light theme that follows the app toggle; dropdowns that opened far from their input inside glass cards (Equipment Type, HS Code) are now portaled; Quotes is rebuilt on a new shared Shipments-style table system (column-header checklists, search, sort, server-side paging) as the pilot for the other list pages; the Shipment Details sidebar gains a collapsible icon rail, group folding and a milestone vitals card; the CRD/ETD contract guard, contract-match dedup and space-configuration search get real fixes; and CI is green again after being red since v0.91.3 — every backend test and Cypress spec now provisions its own offices and the backend login cap is raised to 1000. |
| 0.91.4 | Ratify | Fix wave — Contract Picker no longer lets a re-opened "Change Contract" silently reselect the already-assigned contract, and a card click now stages behind an explicit Confirm/Cancel step; fixed an app-wide modal background-scroll leak; fixed a real data bug where a stale Cargo Ready Date/ETD mismatch could permanently block a shipment from ever having a contract set again. |
| 0.91.3 | Horizon | Command Center restyled to Trade Horizon with Excel-style column filters (Shipments + Dashboard) and a bell contract-deep-link fix; the full Shipment Details experience (header, sidebar, Overview/Conditions/Parties & Offices/Contracts & Schedules/Cargo/Milestones & Events) restyled to match; shipment-integrity fix wave (required EMO/IMO offices, container-number uniqueness, non-negative declared value). |
| 0.91.1 | Bulkhead | Hotfix — User Management/access-scoping redesign (Branch/Country office-visibility grants, a new `sales` role, Quotes/Opportunities office scoping) plus a shipment creation/editing deep-dive; 8 real findings across both QA passes fixed same day, including an office-reassignment authorization bypass and a silent full-replace on shipment edits. |
| 0.91.0 | Interchange | Real multi-carrier API integration (DCSA Booking v2.0.5, adapter-registry pattern); added Shipping Instructions and closed 4 more FCL export gaps; closed all 9 Space Configuration & Allocation Consumption gaps (badge UI, Dashboard/allocation-engine reconciliation, cascading cancel, real FKs); Kanban page split into focused components; changelog history extracted to CHANGELOG.md. |
| 0.90.3 | Ledger's Edge | Closed out the 37-route-file Shipment-Domain Gap & Dead-Code Audit — 5 real findings fixed (2 critical scope bypasses); shipped Rate Reconciliation for carrier cost import/update conflicts. |
| 0.90.2 | Ol' Scratch | Fixed a real pglite database-corruption bug (concurrent `npm run seed` + a live server) with an OS-level exclusive lock; added `npm run setup` to automate the correct one-time onboarding order. |
| 0.90.1 | Bulwark | Added a Loop Codes MDM registry with a rotation-timeline viewer and a graceful dev-server shutdown button; fix wave covering ETA/ETD leg-ordering, duplicate sailing results, and an admin-password-policy bypass. |
| 0.90.0 | Blueprint | Added House B/L lifecycle status tracking (Issued/Surrendered/Released) and a free-form Document Template Editor (BL01 pilot); fixed a shipment-edit regression that could silently clear POL/POD. |
| 0.89.0 | Arbiter | Added a Line Agent ambiguity picker — surfaces every tied candidate instead of silently guessing when a port has more than one registered agent for a carrier. |
| 0.88.0 | Custody | Added whole-shipment edit-locking so two concurrent editors can't produce conflicting writes; a stale lock self-clears after 30 minutes. |
| 0.87.0 | Consortium | Closed 4 Kanban tickets found already shipped on re-audit; added NVOCC co-loading/cross-tariff reference, the last gap in that epic. |
| 0.86.0 | Slate | Added an admin "Reset Demo Data" panel — wipes business data back to a clean slate on demand while preserving MDM/config data, with a preview and a typed confirmation gate. |
| 0.85.0 | Approach | Bundled release: a CRM pre-sales pipeline (Opportunities), a Confirmed/Pending/Rejected TEU consumption split (replacing one lumped total), and multi-tab-aware idle-timeout auto-logout. |

---

(c) 2026 CargoDesk
