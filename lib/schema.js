"use strict";
// Full Postgres schema for the monolith, reconstructed directly from the live cargodesk.db's own
// sqlite_master (the true, final, currently-running schema) rather than manually reconciling the
// ~1,600-line historical migrations array that produced it — that array is now retired entirely.
// Boolean columns (INTEGER 0/1 in SQLite) become real BOOLEAN throughout; every application-side
// read/write site that did `!!row.col` or `col ? 1 : 0` needs the matching fix during the route
// file conversion pass. CHECK constraints, foreign keys, and composite/unique keys are carried
// over as-is (Postgres syntax is compatible). `DEFAULT (datetime('now'))` becomes `DEFAULT
// now()::text` — a minor, harmless format difference (SQLite's own datetime() emits
// 'YYYY-MM-DD HH:MM:SS', Postgres's now()::text emits a slightly different but still valid
// timestamp string) that only matters for the rare row relying on the DB-level default instead of
// the application's own explicit ISO-8601 created_at.
async function initSchema(query) {

await query(`CREATE TABLE IF NOT EXISTS admin_events (
  id          TEXT PRIMARY KEY,
  actor_id    TEXT NOT NULL DEFAULT '',
  actor_email TEXT NOT NULL DEFAULT '',
  action      TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT '',
  target_id   TEXT NOT NULL DEFAULT '',
  details     TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL DEFAULT (now()::text)
)`);

await query(`CREATE TABLE IF NOT EXISTS allocations (
  id              TEXT PRIMARY KEY,
  carrier_code    TEXT NOT NULL,
  allocated_teu   INTEGER NOT NULL DEFAULT 0,
  effective_date  TEXT NOT NULL DEFAULT '2025-01-01',
  end_date        TEXT NOT NULL DEFAULT '2025-12-31',
  trade_lane      TEXT DEFAULT '',
  notes           TEXT DEFAULT '',
  alert_threshold INTEGER DEFAULT 80,
  pol             TEXT DEFAULT '',
  pod             TEXT DEFAULT '',
  origin_lane     TEXT DEFAULT '',
  dest_lane       TEXT DEFAULT '',
  contract_id     TEXT DEFAULT NULL,
  contract_number TEXT DEFAULT '',
  minimum_teu     INTEGER DEFAULT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS branches (
  id           TEXT PRIMARY KEY,
  code         TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  country_code TEXT NOT NULL,
  city         TEXT,
  address      TEXT,
  timezone     TEXT,
  phone        TEXT,
  email        TEXT,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TEXT NOT NULL DEFAULT (now()::text),
  locode       TEXT,
  currency     TEXT DEFAULT NULL,
  tax_registration_number TEXT DEFAULT ''
)`);

await query(`CREATE TABLE IF NOT EXISTS customers (
  id           TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  address1     TEXT DEFAULT '',
  address2     TEXT DEFAULT '',
  city         TEXT DEFAULT '',
  state        TEXT DEFAULT '',
  postal_code  TEXT DEFAULT '',
  country_iso2 TEXT DEFAULT '',
  phone        TEXT DEFAULT '',
  fax          TEXT DEFAULT '',
  email        TEXT DEFAULT '',
  website      TEXT DEFAULT '',
  notes        TEXT DEFAULT '',
  created_at   TEXT NOT NULL,
  currency               TEXT DEFAULT 'USD',
  credit_limit           REAL DEFAULT NULL,
  credit_terms_days      INTEGER DEFAULT NULL,
  credit_hold            BOOLEAN NOT NULL DEFAULT FALSE,
  credit_hold_reason     TEXT DEFAULT '',
  parent_customer_id     TEXT REFERENCES customers(id) ON DELETE SET NULL,
  classified_location    BOOLEAN NOT NULL DEFAULT FALSE,
  latitude               REAL DEFAULT NULL,
  longitude              REAL DEFAULT NULL,
  is_nvocc               BOOLEAN NOT NULL DEFAULT FALSE,
  fmc_number             TEXT DEFAULT '',
  invoice_deadline_days  INTEGER DEFAULT NULL,
  reminder_enabled       BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_interval_days INTEGER DEFAULT NULL,
  billing_by_day         INTEGER DEFAULT NULL,
  payment_settlement_day INTEGER DEFAULT NULL,
  holiday_unlocode       TEXT DEFAULT ''
)`);

await query(`CREATE TABLE IF NOT EXISTS countries (
  iso2        TEXT PRIMARY KEY CHECK(length(iso2) = 2),
  name        TEXT NOT NULL,
  un_member   BOOLEAN DEFAULT TRUE,
  region_code TEXT,
  invoice_alert_business_days      INTEGER DEFAULT NULL,
  invoice_escalation_business_days INTEGER DEFAULT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS port_locations (
  unlocode       TEXT PRIMARY KEY CHECK(length(unlocode) = 5),
  name           TEXT NOT NULL,
  latitude       REAL,
  longitude      REAL,
  country_code   TEXT,
  zone_code      TEXT,
  last_synced_at TEXT DEFAULT NULL,
  timezone       TEXT
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_port_locations_country ON port_locations(country_code)`);
await query(`CREATE INDEX IF NOT EXISTS idx_port_locations_name ON port_locations(name)`);

// carrier_agents / carrier_agent_locations / carrier_agent_schedule_rows (the Line Agents) are no longer created: they
// became carrier offices on 2026-11-16 (lib/carrier-offices.js, §8.53). A database that has them keeps them as they
// were, read once by migrateFromCarrierAgents, with their foreign keys dropped.

await query(`CREATE TABLE IF NOT EXISTS shipments (
  id             TEXT PRIMARY KEY,
  pol            TEXT NOT NULL,
  pod            TEXT NOT NULL,
  carrier_code   TEXT NOT NULL,
  contract_type  TEXT NOT NULL,
  contract_notes TEXT DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'Active',
  created_at     TEXT NOT NULL,
  etd TEXT DEFAULT '', eta TEXT DEFAULT '', booking_ref TEXT DEFAULT '', bl_number TEXT DEFAULT '',
  vessel TEXT DEFAULT '', voyage TEXT DEFAULT '', incoterm TEXT DEFAULT '', vessel_imo TEXT DEFAULT '',
  contract_id TEXT DEFAULT '', commodity_code TEXT DEFAULT '',
  shipper_id TEXT DEFAULT '', shipper_name TEXT DEFAULT '',
  consignee_id TEXT DEFAULT '', consignee_name TEXT DEFAULT '',
  principal_id TEXT DEFAULT '', principal_name TEXT DEFAULT '',
  contract_ref TEXT DEFAULT '',
  allocation_id TEXT DEFAULT NULL, space_skip_reason TEXT DEFAULT '', space_overage_reason TEXT DEFAULT '', space_badge TEXT DEFAULT '', space_selection TEXT DEFAULT '',
  freight_terms TEXT DEFAULT 'Prepaid', movement_type TEXT DEFAULT 'FCL', service_type TEXT DEFAULT 'Port-to-Port',
  place_of_receipt TEXT DEFAULT '', place_of_delivery TEXT DEFAULT '', cargo_ready_date TEXT DEFAULT NULL,
  notify_id TEXT DEFAULT '', notify_name TEXT DEFAULT '',
  declared_value REAL DEFAULT NULL, declared_value_currency TEXT DEFAULT 'USD',
  routing_term TEXT DEFAULT NULL,
  emo_office_id TEXT DEFAULT NULL, imo_office_id TEXT DEFAULT NULL, controlling_office_id TEXT DEFAULT NULL,
  contract_valid_from TEXT DEFAULT NULL, contract_valid_to TEXT DEFAULT NULL,
  atd TEXT DEFAULT '', ata TEXT DEFAULT '',
  contract_routing_id TEXT DEFAULT '',
  bl_release_type TEXT DEFAULT '', master_bl_number TEXT DEFAULT '', master_bl_release_type TEXT DEFAULT '',
  coload_tariff_reference TEXT DEFAULT '',
  source_quote_id TEXT DEFAULT ''
)`);

await query(`CREATE TABLE IF NOT EXISTS containers (
  id                TEXT PRIMARY KEY,
  shipment_id       TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  container_number  TEXT NOT NULL,
  size              TEXT NOT NULL CHECK(size IN ('20','40','45')),
  type              TEXT NOT NULL,
  hs_code           TEXT DEFAULT '',
  gross_weight_kg   REAL DEFAULT NULL,
  volume_cbm        REAL DEFAULT NULL,
  is_dg             BOOLEAN NOT NULL DEFAULT FALSE,
  dg_class          TEXT DEFAULT '',
  seal_number       TEXT DEFAULT '',
  commodity         TEXT DEFAULT '',
  cargo_description TEXT DEFAULT '',
  vgm_weight_kg     REAL DEFAULT NULL,
  vgm_status        TEXT DEFAULT 'Pending',
  vgm_cutoff        TEXT DEFAULT NULL,
  vgm_method        TEXT DEFAULT '',
  vgm_rejection_reason TEXT DEFAULT '',
  cy_cutoff         TEXT DEFAULT NULL,
  origin_free_time_days INTEGER DEFAULT NULL,
  dest_free_time_days   INTEGER DEFAULT NULL,
  marks_and_numbers TEXT DEFAULT '',
  origin_detention_free_days INTEGER DEFAULT NULL,
  dest_detention_free_days   INTEGER DEFAULT NULL,
  set_temperature_c REAL DEFAULT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_containers_shipment ON containers(shipment_id)`);

await query(`CREATE TABLE IF NOT EXISTS container_events (
  id               TEXT PRIMARY KEY,
  container_id     TEXT NOT NULL,
  shipment_id      TEXT NOT NULL,
  event_type       TEXT NOT NULL,
  location         TEXT DEFAULT '',
  occurred_at      TEXT NOT NULL,
  recorded_by      TEXT DEFAULT '',
  notes            TEXT DEFAULT '',
  created_at       TEXT NOT NULL,
  condition_notes  TEXT DEFAULT '',
  damage_flag      BOOLEAN NOT NULL DEFAULT FALSE,
  chassis_provider TEXT DEFAULT ''
)`);

await query(`CREATE TABLE IF NOT EXISTS container_packages (
  id             TEXT PRIMARY KEY,
  container_id   TEXT NOT NULL REFERENCES containers(id) ON DELETE CASCADE,
  parent_id      TEXT DEFAULT NULL,
  description    TEXT NOT NULL,
  quantity       INTEGER NOT NULL DEFAULT 1,
  position       INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL,
  pack_type_id   TEXT DEFAULT NULL,
  is_dg          BOOLEAN NOT NULL DEFAULT FALSE,
  dg_class       TEXT DEFAULT '',
  unit_value     REAL DEFAULT NULL,
  currency       TEXT DEFAULT '',
  hs_code        TEXT DEFAULT '',
  unit_value_usd REAL DEFAULT NULL,
  schedule_b_number TEXT DEFAULT '',
  eccn              TEXT DEFAULT '',
  license_type      TEXT DEFAULT '',
  license_value     TEXT DEFAULT ''
)`);

await query(`CREATE TABLE IF NOT EXISTS container_type_definitions (
  id          TEXT PRIMARY KEY,
  code        TEXT NOT NULL,
  size        TEXT NOT NULL,
  type        TEXT NOT NULL,
  teu         INTEGER NOT NULL DEFAULT 1,
  label       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS pack_type_definitions (
  id         TEXT PRIMARY KEY,
  code       TEXT NOT NULL,
  label      TEXT NOT NULL,
  icon       TEXT NOT NULL DEFAULT '📦',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS contracts (
  id                TEXT PRIMARY KEY,
  contract_number   TEXT DEFAULT '',
  carrier_code      TEXT DEFAULT '',
  named_account_id  TEXT DEFAULT '',
  named_account     TEXT DEFAULT '',
  movement_type     TEXT DEFAULT 'FCL',
  container_types   TEXT DEFAULT '[]',
  dg_allowed        BOOLEAN NOT NULL DEFAULT FALSE,
  imdg_classes      TEXT DEFAULT '[]',
  valid_from        TEXT DEFAULT '',
  valid_to          TEXT DEFAULT '',
  currency          TEXT DEFAULT 'USD',
  status            TEXT DEFAULT 'Active',
  notes             TEXT DEFAULT '',
  created_at        TEXT NOT NULL,
  contract_ref      TEXT DEFAULT '',
  commodity_types   TEXT DEFAULT ''
)`);

await query(`CREATE TABLE IF NOT EXISTS contract_legs (
  id             TEXT PRIMARY KEY,
  contract_id    TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  leg_order      INTEGER DEFAULT 0,
  pol            TEXT DEFAULT '',
  pol_name       TEXT DEFAULT '',
  pod            TEXT DEFAULT '',
  pod_name       TEXT DEFAULT '',
  transit_days   INTEGER DEFAULT 0,
  vessel_service TEXT DEFAULT '',
  pol_linked_allowed    BOOLEAN NOT NULL DEFAULT FALSE,
  pod_linked_allowed    BOOLEAN NOT NULL DEFAULT FALSE,
  pol_carrier_haulage   BOOLEAN NOT NULL DEFAULT FALSE,
  pod_carrier_haulage   BOOLEAN NOT NULL DEFAULT FALSE,
  pol_haulage_locations TEXT DEFAULT '',
  pod_haulage_locations TEXT DEFAULT '',
  pol_loc_type          TEXT DEFAULT 'Terminal',
  pod_loc_type          TEXT DEFAULT 'Terminal',
  routing_id            TEXT DEFAULT ''
)`);
// Typed contract legs (2026-11-07, lib/routingLines.js): 'Pick-up' | 'SEA' | 'Delivery', and the mode of a Pick-up
// or Delivery leg. The type defaults to '' (not 'SEA') on purpose: a row stored before typed legs reads as untyped,
// so the startup migration (routes/contracts.js migrateRoutingLines) turns its old haulage flags into typed legs;
// readers treat '' as SEA.
await query(`ALTER TABLE contract_legs ADD COLUMN IF NOT EXISTS leg_type TEXT DEFAULT ''`);
await query(`ALTER TABLE contract_legs ADD COLUMN IF NOT EXISTS movement_by TEXT DEFAULT ''`);

await query(`CREATE TABLE IF NOT EXISTS contract_rates (
  id             TEXT PRIMARY KEY,
  contract_id    TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  service_code   TEXT DEFAULT '',
  description    TEXT DEFAULT '',
  amount         REAL DEFAULT 0,
  currency       TEXT DEFAULT 'USD',
  amount_usd     REAL DEFAULT 0,
  unit           TEXT DEFAULT 'per_container',
  container_type TEXT DEFAULT '',
  sort_order     INTEGER DEFAULT 0,
  notes          TEXT DEFAULT '',
  valid_from     TEXT DEFAULT '',
  valid_to       TEXT DEFAULT '',
  routing_id     TEXT DEFAULT ''
)`);

// ─── Charge Defaults (mockup: https://claude.ai/artifact/15DeP2Lcx9qmQbyQAUEwWd) ───────────────
// Predefined BUY/SELL cost lines a Trade Manager wants to appear automatically on a matching
// shipment's Accounting tabs — e.g. "ABC Trading Co, NLRTM->US, FCL always needs a Chassis Usage
// Fee line". Same 1->N shape as contracts/contract_rates above rather than a new pattern.
// principal_id/movement_type blank = "any"; the location side is a single Region-XOR-Country-
// XOR-Location choice per column (enforced in the route, not the DB) unless location_global is
// set, in which case all six location columns are cleared server-side regardless of what was
// posted — never trust the client for the one flag that decides how broadly a setup fires.
await query(`CREATE TABLE IF NOT EXISTS charge_default_setups (
  id                TEXT PRIMARY KEY,
  principal_id      TEXT DEFAULT '',
  principal_name    TEXT DEFAULT '',
  movement_type     TEXT DEFAULT '',
  location_global   BOOLEAN NOT NULL DEFAULT FALSE,
  origin_region     TEXT DEFAULT '',
  origin_country    TEXT DEFAULT '',
  origin_location   TEXT DEFAULT '',
  dest_region       TEXT DEFAULT '',
  dest_country      TEXT DEFAULT '',
  dest_location     TEXT DEFAULT '',
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TEXT NOT NULL,
  created_by        TEXT DEFAULT '',
  updated_at        TEXT DEFAULT NULL,
  updated_by        TEXT DEFAULT ''
)`);

await query(`CREATE TABLE IF NOT EXISTS charge_default_lines (
  id           TEXT PRIMARY KEY,
  setup_id     TEXT NOT NULL REFERENCES charge_default_setups(id) ON DELETE CASCADE,
  type         TEXT NOT NULL,
  charge_code  TEXT NOT NULL,
  description  TEXT DEFAULT '',
  currency     TEXT NOT NULL DEFAULT 'USD',
  amount       REAL NOT NULL DEFAULT 0,
  sort_order   INTEGER DEFAULT 0
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_charge_default_lines_setup ON charge_default_lines(setup_id)`);

// One row per shipment the instant applyChargeDefaults() first resolves it (see
// lib/charge-defaults.js) — whether or not a setup actually matched, so "apply once, never
// re-sync even if a better-matching setup is created later" needs no extra bookkeeping elsewhere.
await query(`CREATE TABLE IF NOT EXISTS shipment_charge_defaults_applied (
  shipment_id TEXT PRIMARY KEY REFERENCES shipments(id) ON DELETE CASCADE,
  setup_id    TEXT REFERENCES charge_default_setups(id) ON DELETE SET NULL,
  applied_at  TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS contract_routings (
  id           TEXT PRIMARY KEY,
  contract_id  TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  name         TEXT DEFAULT '',
  sort_order   INTEGER DEFAULT 0,
  transit_days INTEGER DEFAULT 0,
  notes        TEXT DEFAULT '',
  created_at   TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_contract_routings_contract ON contract_routings(contract_id)`);

await query(`CREATE TABLE IF NOT EXISTS contract_container_types (
  id             TEXT PRIMARY KEY,
  contract_id    TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  container_type TEXT NOT NULL
)`);
await query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_contract_container_types_uniq ON contract_container_types(contract_id, container_type)`);

await query(`CREATE TABLE IF NOT EXISTS contract_imdg_classes (
  id          TEXT PRIMARY KEY,
  contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  imdg_class  TEXT NOT NULL
)`);
await query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_contract_imdg_classes_uniq ON contract_imdg_classes(contract_id, imdg_class)`);

await query(`CREATE TABLE IF NOT EXISTS trade_lanes (
  code         TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  description  TEXT DEFAULT '',
  transit_days INTEGER DEFAULT 0
)`);

await query(`CREATE TABLE IF NOT EXISTS country_trade_lanes (
  iso2      TEXT NOT NULL REFERENCES countries(iso2) ON DELETE CASCADE,
  lane_code TEXT NOT NULL REFERENCES trade_lanes(code) ON DELETE CASCADE,
  PRIMARY KEY (iso2, lane_code)
)`);

await query(`CREATE TABLE IF NOT EXISTS regions (
  code        TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT DEFAULT ''
)`);

await query(`CREATE TABLE IF NOT EXISTS linked_ports (
  id               TEXT PRIMARY KEY,
  primary_unlocode TEXT NOT NULL REFERENCES port_locations(unlocode) ON DELETE CASCADE,
  linked_unlocode  TEXT NOT NULL REFERENCES port_locations(unlocode) ON DELETE CASCADE,
  note             TEXT DEFAULT '',
  UNIQUE(primary_unlocode, linked_unlocode),
  CHECK(primary_unlocode != linked_unlocode)
)`);

await query(`CREATE TABLE IF NOT EXISTS commodities (
  code        TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  grade_code  TEXT NOT NULL DEFAULT 'E',
  grade_name  TEXT NOT NULL DEFAULT 'General Cargo'
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_commodities_desc ON commodities(description)`);

await query(`CREATE TABLE IF NOT EXISTS carriers (
  code       TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  short_name TEXT
)`);

await query(`CREATE TABLE IF NOT EXISTS vessels (
  imo             TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  asset_type      TEXT,
  flag_iso2       TEXT,
  flag_name       TEXT,
  build_year      INTEGER,
  gross_tonnage   INTEGER,
  mmsi            TEXT DEFAULT '',
  ais_verified_at TEXT DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_vessels_name ON vessels(name)`);

await query(`CREATE TABLE IF NOT EXISTS tickets (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  section     TEXT DEFAULT '',
  description TEXT DEFAULT '',
  priority    TEXT DEFAULT 'Medium',
  status      TEXT DEFAULT 'Ready',
  position    INTEGER DEFAULT 0,
  created_at  TEXT NOT NULL,
  shipment_id TEXT DEFAULT NULL,
  type        TEXT DEFAULT 'Task',
  version     TEXT DEFAULT '',
  parent_id   TEXT DEFAULT NULL,
  assignee_id TEXT DEFAULT NULL,
  due_date    TEXT DEFAULT NULL,
  test_notes  TEXT DEFAULT NULL,
  project_id  TEXT DEFAULT NULL,
  version_id  TEXT DEFAULT NULL,
  source_type TEXT DEFAULT NULL,
  source_id   TEXT DEFAULT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_tickets_source ON tickets(source_type, source_id)`);

await query(`CREATE TABLE IF NOT EXISTS ticket_links (
  id         TEXT PRIMARY KEY,
  from_id    TEXT NOT NULL,
  to_id      TEXT NOT NULL,
  link_type  TEXT NOT NULL,
  created_at TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS test_items (
  id           TEXT PRIMARY KEY,
  type         TEXT NOT NULL,
  title        TEXT NOT NULL,
  description  TEXT DEFAULT '',
  priority     TEXT DEFAULT 'Medium',
  status       TEXT DEFAULT 'Ready',
  position     INTEGER DEFAULT 0,
  created_at   TEXT NOT NULL,
  shipment_id  TEXT DEFAULT NULL,
  parent_id    TEXT DEFAULT NULL,
  assignee_id  TEXT DEFAULT NULL,
  due_date     TEXT DEFAULT NULL,
  test_notes   TEXT DEFAULT NULL,
  project_id   TEXT DEFAULT NULL,
  version_id   TEXT DEFAULT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS test_case_links (
  id         TEXT PRIMARY KEY,
  case_id    TEXT NOT NULL,
  ticket_id  TEXT NOT NULL,
  created_at TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS kb_projects (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  key         TEXT NOT NULL,
  color       TEXT DEFAULT '#6366f1',
  description TEXT DEFAULT '',
  created_at  TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS kb_versions (
  id           TEXT PRIMARY KEY,
  project_id   TEXT NOT NULL REFERENCES kb_projects(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  description  TEXT DEFAULT '',
  status       TEXT DEFAULT 'Planning',
  release_date TEXT DEFAULT NULL,
  created_at   TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS kb_columns (
  id         TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES kb_projects(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  position   INTEGER NOT NULL DEFAULT 0,
  color      TEXT DEFAULT '#6366f1',
  wip_limit  INTEGER DEFAULT NULL,
  created_at TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_events (
  id          TEXT PRIMARY KEY,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  event_type  TEXT NOT NULL,
  field       TEXT DEFAULT NULL,
  old_value   TEXT DEFAULT NULL,
  new_value   TEXT DEFAULT NULL,
  actor       TEXT NOT NULL DEFAULT 'user',
  occurred_at TEXT NOT NULL,
  meta        TEXT DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_shp_events ON shipment_events(shipment_id, occurred_at)`);

await query(`CREATE TABLE IF NOT EXISTS status_log (
  id          TEXT PRIMARY KEY,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  from_status TEXT NOT NULL,
  to_status   TEXT NOT NULL,
  changed_at  TEXT NOT NULL,
  changed_by  TEXT NOT NULL DEFAULT 'system'
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_status_log_shipment ON status_log(shipment_id, changed_at)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_messages (
  id          TEXT PRIMARY KEY,
  shipment_id TEXT NOT NULL,
  body        TEXT NOT NULL,
  author      TEXT NOT NULL,
  role        TEXT DEFAULT '',
  created_at  TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_shp_msgs ON shipment_messages(shipment_id, created_at)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_legs (
  id            TEXT PRIMARY KEY,
  shipment_id   TEXT NOT NULL,
  leg_order     INTEGER NOT NULL DEFAULT 0,
  mot           TEXT NOT NULL DEFAULT 'SEA',
  pol           TEXT NOT NULL DEFAULT '',
  pod           TEXT NOT NULL DEFAULT '',
  etd           TEXT DEFAULT NULL,
  eta           TEXT DEFAULT NULL,
  carrier_code  TEXT DEFAULT '',
  vessel        TEXT DEFAULT '',
  vessel_imo    TEXT DEFAULT '',
  voyage        TEXT DEFAULT '',
  contract_type TEXT DEFAULT '',
  contract_ref  TEXT DEFAULT '',
  created_at    TEXT NOT NULL,
  leg_type      TEXT DEFAULT 'SEA',
  movement_type TEXT DEFAULT 'SEA',
  pol_loc_type  TEXT DEFAULT 'Terminal',
  pod_loc_type  TEXT DEFAULT 'Terminal',
  movement_by   TEXT DEFAULT '',
  atd TEXT DEFAULT '', ata TEXT DEFAULT '',
  atd_source TEXT DEFAULT '', ata_source TEXT DEFAULT '',
  etd_source TEXT DEFAULT '', eta_source TEXT DEFAULT '',
  pol_latitude REAL DEFAULT NULL, pol_longitude REAL DEFAULT NULL,
  pod_latitude REAL DEFAULT NULL, pod_longitude REAL DEFAULT NULL,
  pol_name TEXT DEFAULT '', pod_name TEXT DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_shp_legs ON shipment_legs(shipment_id, leg_order)`);

await query(`CREATE TABLE IF NOT EXISTS system_messages (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  body        TEXT DEFAULT '',
  severity    TEXT DEFAULT 'info',
  active_from TEXT DEFAULT '',
  active_to   TEXT DEFAULT '',
  created_at  TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS entity_events (
  id          TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  event_type  TEXT NOT NULL,
  field       TEXT,
  old_value   TEXT,
  new_value   TEXT,
  meta        TEXT,
  created_at  TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_entity_events_lookup ON entity_events(entity_type, entity_id)`);

await query(`CREATE TABLE IF NOT EXISTS sanctions_entries (
  id               TEXT PRIMARY KEY,
  source           TEXT NOT NULL,
  ref_id           TEXT DEFAULT '',
  entity_name      TEXT NOT NULL,
  entity_name_norm TEXT NOT NULL,
  entity_type      TEXT DEFAULT '',
  program          TEXT DEFAULT '',
  aliases_norm     TEXT DEFAULT '[]'
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_sanctions_norm ON sanctions_entries(entity_name_norm)`);

await query(`CREATE TABLE IF NOT EXISTS sanctions_syncs (
  source      TEXT PRIMARY KEY,
  synced_at   TEXT NOT NULL,
  entry_count INTEGER DEFAULT 0
)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_screenings (
  id              TEXT PRIMARY KEY,
  shipment_id     TEXT NOT NULL,
  screened_at     TEXT NOT NULL,
  result          TEXT NOT NULL,
  hits            TEXT DEFAULT '[]',
  overridden_at   TEXT,
  override_reason TEXT,
  UNIQUE(shipment_id)
)`);

await query(`CREATE TABLE IF NOT EXISTS users (
  id                  TEXT PRIMARY KEY,
  email               TEXT UNIQUE NOT NULL,
  name                TEXT NOT NULL DEFAULT '',
  password_hash       TEXT NOT NULL,
  role                TEXT NOT NULL DEFAULT 'viewer',
  is_active           BOOLEAN NOT NULL DEFAULT TRUE,
  created_at          TEXT NOT NULL DEFAULT (now()::text),
  last_login          TEXT,
  roles               TEXT DEFAULT NULL,
  failed_attempts     INTEGER NOT NULL DEFAULT 0,
  locked_until        TEXT NOT NULL DEFAULT '',
  token_version       INTEGER NOT NULL DEFAULT 0,
  can_view_finance    BOOLEAN NOT NULL DEFAULT FALSE,
  all_offices         BOOLEAN NOT NULL DEFAULT TRUE,
  password_changed_at TEXT NOT NULL DEFAULT '',
  reset_token_hash    TEXT NOT NULL DEFAULT '',
  reset_token_expires TEXT NOT NULL DEFAULT ''
)`);

// offices must exist before user_offices below (FK) — created here, right after users, rather
// than in its original reading-order position further down (moved during the Postgres migration
// to fix a real create-order bug: Postgres enforces FK target existence at CREATE TABLE time,
// unlike SQLite's original migrations array, which never hit this ordering issue since ADD
// COLUMN/CREATE TABLE statements there never declared real FK constraints this strictly).
await query(`CREATE TABLE IF NOT EXISTS offices (
  id           TEXT PRIMARY KEY,
  code         TEXT UNIQUE NOT NULL,
  country_code TEXT NOT NULL DEFAULT '',
  unlocode     TEXT NOT NULL DEFAULT '',
  department   TEXT NOT NULL DEFAULT 'SE',
  name         TEXT NOT NULL DEFAULT '',
  is_active    BOOLEAN DEFAULT TRUE,
  created_at   TEXT NOT NULL DEFAULT (now()::text),
  branch_id    TEXT REFERENCES branches(id),
  manager_user_id TEXT DEFAULT '',
  invoice_alert_business_days      INTEGER DEFAULT NULL,
  invoice_escalation_business_days INTEGER DEFAULT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS user_offices (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  office_id  TEXT NOT NULL REFERENCES offices(id) ON DELETE CASCADE,
  is_default BOOLEAN DEFAULT FALSE,
  created_at TEXT NOT NULL DEFAULT (now()::text),
  UNIQUE(user_id, office_id)
)`);

await query(`CREATE TABLE IF NOT EXISTS user_scope_items (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL DEFAULT '',
  item_type  TEXT NOT NULL,
  value      TEXT NOT NULL,
  label      TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (now()::text)
)`);

await query(`CREATE TABLE IF NOT EXISTS org_countries (
  country_code     TEXT PRIMARY KEY,
  default_currency TEXT,
  timezone         TEXT,
  branch_id        TEXT REFERENCES branches(id),
  compliance_notes TEXT,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  added_at         TEXT NOT NULL DEFAULT (now()::text)
)`);

await query(`CREATE TABLE IF NOT EXISTS office_mail_settings (
  id            TEXT PRIMARY KEY,
  office_id     TEXT NOT NULL UNIQUE REFERENCES offices(id) ON DELETE CASCADE,
  smtp_host     TEXT NOT NULL DEFAULT '',
  smtp_port     INTEGER NOT NULL DEFAULT 587,
  secure_mode   TEXT NOT NULL DEFAULT 'starttls',
  smtp_username TEXT NOT NULL DEFAULT '',
  smtp_password TEXT NOT NULL DEFAULT '',
  from_address  TEXT NOT NULL DEFAULT '',
  from_name     TEXT NOT NULL DEFAULT '',
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS system_email_settings (
  id            TEXT PRIMARY KEY,
  smtp_host     TEXT NOT NULL DEFAULT '',
  smtp_port     INTEGER NOT NULL DEFAULT 587,
  secure_mode   TEXT NOT NULL DEFAULT 'starttls',
  smtp_username TEXT NOT NULL DEFAULT '',
  smtp_password TEXT NOT NULL DEFAULT '',
  from_address  TEXT NOT NULL DEFAULT '',
  from_name     TEXT NOT NULL DEFAULT '',
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS org_signing_certs (
  id                 TEXT PRIMARY KEY,
  cert_pem           TEXT NOT NULL,
  private_key_pem    TEXT NOT NULL,
  p12_base64         TEXT NOT NULL,
  p12_passphrase     TEXT NOT NULL,
  fingerprint_sha256 TEXT NOT NULL,
  subject            TEXT NOT NULL,
  not_before         TEXT NOT NULL,
  not_after          TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'active',
  created_at         TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_org_signing_certs_status ON org_signing_certs(status)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_side_offices (
  id          TEXT PRIMARY KEY,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  side        TEXT NOT NULL,
  office_id   TEXT NOT NULL REFERENCES offices(id),
  added_at    TEXT NOT NULL,
  added_by    TEXT NOT NULL DEFAULT '',
  UNIQUE(shipment_id, side, office_id)
)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_edit_locks (
  shipment_id       TEXT PRIMARY KEY REFERENCES shipments(id) ON DELETE CASCADE,
  locked_by_id      TEXT NOT NULL,
  locked_by_name    TEXT NOT NULL,
  locked_at         TEXT NOT NULL,
  last_heartbeat_at TEXT NOT NULL,
  expires_at        TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_parties (
  id            TEXT PRIMARY KEY,
  shipment_id   TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  role          TEXT NOT NULL,
  customer_id   TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  UNIQUE(shipment_id, role)
)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_cost_lines (
  id            TEXT PRIMARY KEY,
  shipment_id   TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  type          TEXT NOT NULL,
  charge_code   TEXT NOT NULL,
  currency      TEXT NOT NULL DEFAULT 'USD',
  amount        REAL NOT NULL DEFAULT 0,
  exchange_rate REAL NOT NULL DEFAULT 1,
  notes         TEXT DEFAULT '',
  created_at    TEXT NOT NULL,
  container_id  TEXT DEFAULT '',
  source        TEXT DEFAULT 'manual',
  modified_at   TEXT,
  vat_rate      REAL NOT NULL DEFAULT 0,
  rate_snapshot_id TEXT DEFAULT '',
  status        TEXT DEFAULT 'accrued',
  actual_amount REAL DEFAULT NULL,
  actual_exchange_rate REAL DEFAULT NULL,
  actualized_at TEXT DEFAULT NULL,
  actualized_by TEXT DEFAULT '',
  posted_at     TEXT DEFAULT NULL,
  posted_by     TEXT DEFAULT '',
  payment_indicator TEXT DEFAULT 'Prepaid',
  adjusts_cost_line_id TEXT DEFAULT NULL,
  gl_exported_at TEXT DEFAULT NULL,
  gl_export_batch_id TEXT DEFAULT NULL,
  vat_treatment TEXT NOT NULL DEFAULT 'standard'
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_cost_lines_shipment ON shipment_cost_lines(shipment_id)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_documents (
  id           TEXT PRIMARY KEY,
  shipment_id  TEXT NOT NULL,
  filename     TEXT NOT NULL,
  stored_name  TEXT NOT NULL,
  mime_type    TEXT NOT NULL DEFAULT '',
  size_bytes   INTEGER NOT NULL DEFAULT 0,
  doc_type     TEXT NOT NULL DEFAULT 'Other',
  uploaded_by  TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL,
  status        TEXT DEFAULT 'draft',
  confirmed_at  TEXT DEFAULT NULL,
  confirmed_by  TEXT DEFAULT '',
  container_id  TEXT DEFAULT '',
  responsible_party TEXT DEFAULT '',
  related_doc_id TEXT DEFAULT NULL,
  source_cost_line_ids TEXT DEFAULT NULL,
  paid_at TEXT DEFAULT NULL,
  paid_amount REAL DEFAULT NULL,
  transaction_id TEXT DEFAULT '',
  first_sent_at TEXT DEFAULT NULL,
  last_reminder_sent_at TEXT DEFAULT NULL,
  container_event_id TEXT DEFAULT '',
  invoice_owner_id TEXT DEFAULT '',
  collections_alerted_at TEXT DEFAULT NULL,
  collections_escalated_at TEXT DEFAULT NULL,
  bl_surrendered_at TEXT DEFAULT NULL,
  bl_surrendered_by TEXT DEFAULT '',
  bl_released_at TEXT DEFAULT NULL,
  bl_released_by TEXT DEFAULT '',
  paid_amount_original REAL DEFAULT NULL,
  paid_currency TEXT DEFAULT '',
  paid_exchange_rate REAL DEFAULT NULL,
  gl_exported_at TEXT DEFAULT NULL,
  gl_export_batch_id TEXT DEFAULT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_shipment_documents_shipment ON shipment_documents(shipment_id)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_haulage_records (
  id                 TEXT PRIMARY KEY,
  service_id         TEXT NOT NULL,
  container_id       TEXT NOT NULL,
  gate_in_at         TEXT DEFAULT '',
  gate_out_at        TEXT DEFAULT '',
  driver_name        TEXT DEFAULT '',
  driver_id_number   TEXT DEFAULT '',
  instructions       TEXT DEFAULT '',
  cost_amount        REAL DEFAULT NULL,
  cost_currency      TEXT DEFAULT 'USD',
  cost_exchange_rate REAL DEFAULT 1,
  cost_line_id       TEXT DEFAULT '',
  created_at         TEXT NOT NULL,
  updated_at         TEXT,
  UNIQUE(service_id, container_id)
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_haulage_records_service ON shipment_haulage_records(service_id)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_haulage_waypoints (
  id                TEXT PRIMARY KEY,
  haulage_record_id TEXT NOT NULL REFERENCES shipment_haulage_records(id) ON DELETE CASCADE,
  sequence_order    INTEGER NOT NULL DEFAULT 1,
  loc_type          TEXT NOT NULL DEFAULT 'Door',
  location          TEXT DEFAULT '',
  latitude          REAL DEFAULT NULL,
  longitude         REAL DEFAULT NULL,
  notes             TEXT DEFAULT '',
  created_at        TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_haulage_waypoints_record ON shipment_haulage_waypoints(haulage_record_id)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_loading_plan_lines (
  service_id     TEXT NOT NULL,
  container_id   TEXT NOT NULL,
  planned_date   TEXT DEFAULT '',
  sequence_order INTEGER DEFAULT 0,
  notes          TEXT DEFAULT '',
  created_at     TEXT NOT NULL,
  updated_at     TEXT,
  PRIMARY KEY (service_id, container_id)
)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_milestones (
  id             TEXT PRIMARY KEY,
  shipment_id    TEXT NOT NULL,
  milestone_key  TEXT NOT NULL,
  label          TEXT NOT NULL,
  sequence_order INTEGER NOT NULL DEFAULT 0,
  estimated_date TEXT NOT NULL DEFAULT '',
  completed_at   TEXT NOT NULL DEFAULT '',
  completed_by   TEXT NOT NULL DEFAULT '',
  note           TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS milestone_templates (
  id             TEXT PRIMARY KEY,
  template_key   TEXT NOT NULL DEFAULT 'FCL',
  carrier_code   TEXT NOT NULL DEFAULT '',
  trade_lane     TEXT NOT NULL DEFAULT '',
  milestone_key  TEXT NOT NULL,
  label          TEXT NOT NULL,
  sequence_order INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL
)`);

// Document Template Editor — free-form canvas layout per (doc type, office?, carrier?), BL01
// pilot only. No DB-level UNIQUE on the scope triple: Postgres treats NULL <> NULL, so two
// generic (office/carrier both NULL) rows for the same doc_type wouldn't collide at the
// constraint level anyway — the create route enforces uniqueness itself via an
// IS NOT DISTINCT FROM check instead.
await query(`CREATE TABLE IF NOT EXISTS document_templates (
  id           TEXT PRIMARY KEY,
  doc_type     TEXT NOT NULL,
  office_id    TEXT DEFAULT NULL REFERENCES offices(id),
  carrier_code TEXT DEFAULT NULL,
  name         TEXT NOT NULL DEFAULT '',
  page_size    TEXT NOT NULL DEFAULT 'A4',
  fields       TEXT NOT NULL DEFAULT '[]',
  is_active    BOOLEAN DEFAULT TRUE,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  created_by   TEXT DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_document_templates_lookup ON document_templates(doc_type, office_id, carrier_code)`);

// Loop Codes MDM registry — a carrier's named service loop (e.g. "AL1") and its ordered port
// rotation. `loopCode` on a shipment header has always been derived live from
// shipment_schedules[0].service (src/utils/scheduleLoop.js), a free-text string with no backing
// master data — this table gives that string somewhere real to resolve against (routes/loop-codes.js's
// GET /api/loop-codes/resolve?code=), it doesn't replace the derivation itself.
await query(`CREATE TABLE IF NOT EXISTS loop_codes (
  id              TEXT PRIMARY KEY,
  code            TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL,
  carrier_code    TEXT DEFAULT NULL,
  frequency_days  INTEGER DEFAULT NULL,
  round_trip_days INTEGER DEFAULT NULL,
  is_active       BOOLEAN DEFAULT TRUE,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_loop_codes_carrier ON loop_codes(carrier_code)`);

// Ordered rotation — references port_locations rather than storing its own coordinates
// (port_locations already carries latitude/longitude for all 14,269 ports).
await query(`CREATE TABLE IF NOT EXISTS loop_code_ports (
  id                 TEXT PRIMARY KEY,
  loop_code_id       TEXT NOT NULL REFERENCES loop_codes(id) ON DELETE CASCADE,
  port_unlocode      TEXT NOT NULL REFERENCES port_locations(unlocode),
  sequence_order     INTEGER NOT NULL,
  transit_day_offset INTEGER DEFAULT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_loop_code_ports_loop ON loop_code_ports(loop_code_id, sequence_order)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_rate_snapshots (
  id           TEXT PRIMARY KEY,
  shipment_id  TEXT NOT NULL,
  contract_id  TEXT NOT NULL,
  generated_at TEXT NOT NULL,
  generated_by TEXT DEFAULT '',
  reason       TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_rate_snapshot_lines (
  id             TEXT PRIMARY KEY,
  snapshot_id    TEXT NOT NULL,
  service_code   TEXT DEFAULT '',
  description    TEXT DEFAULT '',
  amount         REAL DEFAULT 0,
  currency       TEXT DEFAULT 'USD',
  amount_usd     REAL DEFAULT 0,
  unit           TEXT DEFAULT 'per_container',
  container_type TEXT DEFAULT '',
  notes          TEXT DEFAULT ''
)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_services (
  id             TEXT PRIMARY KEY,
  shipment_id    TEXT NOT NULL,
  side           TEXT NOT NULL,
  service_type   TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'Requested',
  vendor_id      TEXT DEFAULT '',
  vendor_name    TEXT DEFAULT '',
  office_id      TEXT DEFAULT '',
  requested_date TEXT DEFAULT '',
  confirmed_date TEXT DEFAULT '',
  completed_date TEXT DEFAULT '',
  notes          TEXT DEFAULT '',
  created_at     TEXT NOT NULL,
  created_by     TEXT DEFAULT ''
)`);

await query(`CREATE TABLE IF NOT EXISTS sailing_legs (
  leg_key       TEXT PRIMARY KEY,
  carrier       TEXT DEFAULT '',
  pol           TEXT DEFAULT '',
  pod           TEXT DEFAULT '',
  etd           TEXT DEFAULT '',
  eta           TEXT DEFAULT '',
  vessel_name   TEXT DEFAULT '',
  vessel_imo    TEXT DEFAULT '',
  voyage_number TEXT DEFAULT '',
  service       TEXT DEFAULT '',
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS shipment_schedules (
  id            TEXT PRIMARY KEY,
  shipment_id   TEXT REFERENCES shipments(id) ON DELETE CASCADE,
  carrier       TEXT DEFAULT '',
  vessel_name   TEXT DEFAULT '',
  voyage_number TEXT DEFAULT '',
  service       TEXT DEFAULT '',
  pol           TEXT DEFAULT '',
  pod           TEXT DEFAULT '',
  etd           TEXT DEFAULT '',
  eta           TEXT DEFAULT '',
  transit_days  INTEGER DEFAULT 0,
  is_mock       BOOLEAN DEFAULT FALSE,
  saved_at      TEXT NOT NULL,
  saved_by      TEXT NOT NULL DEFAULT '',
  vessel_imo    TEXT DEFAULT '',
  atd           TEXT DEFAULT '',
  ata           TEXT DEFAULT '',
  source        TEXT DEFAULT 'search',
  template_id   TEXT REFERENCES shipment_schedules(id) ON DELETE SET NULL,
  schedule_key  TEXT DEFAULT ''
)`);

await query(`CREATE TABLE IF NOT EXISTS schedule_legs (
  id            TEXT PRIMARY KEY,
  schedule_id   TEXT NOT NULL REFERENCES shipment_schedules(id) ON DELETE CASCADE,
  leg_order     INTEGER NOT NULL DEFAULT 0,
  pol           TEXT DEFAULT '',
  pod           TEXT DEFAULT '',
  etd           TEXT DEFAULT '',
  eta           TEXT DEFAULT '',
  vessel_name   TEXT DEFAULT '',
  vessel_imo    TEXT DEFAULT '',
  voyage_number TEXT DEFAULT '',
  service       TEXT DEFAULT '',
  carrier       TEXT DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_schedule_legs_schedule ON schedule_legs(schedule_id)`);

await query(`CREATE TABLE IF NOT EXISTS schedule_leg_refs (
  schedule_id TEXT NOT NULL REFERENCES shipment_schedules(id) ON DELETE CASCADE,
  leg_key     TEXT NOT NULL REFERENCES sailing_legs(leg_key),
  leg_order   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (schedule_id, leg_order)
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_schedule_leg_refs_leg ON schedule_leg_refs(leg_key)`);

await query(`CREATE TABLE IF NOT EXISTS schedule_shipment_links (
  schedule_id TEXT NOT NULL REFERENCES shipment_schedules(id) ON DELETE CASCADE,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  linked_at   TEXT NOT NULL,
  linked_by   TEXT DEFAULT '',
  PRIMARY KEY (schedule_id, shipment_id)
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_schedule_links_shipment ON schedule_shipment_links(shipment_id)`);

await query(`CREATE TABLE IF NOT EXISTS scheduled_reports (
  id          TEXT PRIMARY KEY,
  report_type TEXT NOT NULL DEFAULT 'shipments-csv',
  frequency   TEXT NOT NULL DEFAULT 'weekly',
  recipients  TEXT NOT NULL DEFAULT '',
  office_id   TEXT NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  last_run_at TEXT DEFAULT NULL,
  created_by  TEXT DEFAULT '',
  created_at  TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS edi_messages (
  id             TEXT PRIMARY KEY,
  shipment_id    TEXT NOT NULL,
  carrier_code   TEXT NOT NULL,
  direction      TEXT NOT NULL,
  message_type   TEXT NOT NULL,
  format         TEXT NOT NULL DEFAULT 'JSON',
  raw_payload    TEXT DEFAULT '',
  parsed_payload TEXT DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'pending',
  correlation_id TEXT DEFAULT '',
  is_mock        BOOLEAN DEFAULT FALSE,
  created_at     TEXT NOT NULL,
  processed_at   TEXT DEFAULT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS carrier_bookings (
  id                   TEXT PRIMARY KEY,
  shipment_id          TEXT NOT NULL UNIQUE REFERENCES shipments(id) ON DELETE CASCADE,
  carrier_code         TEXT NOT NULL DEFAULT '',
  status               TEXT NOT NULL DEFAULT 'Pending',
  last_response_status TEXT NOT NULL DEFAULT '',
  booking_ref          TEXT DEFAULT '',
  correlation_id       TEXT DEFAULT '',
  is_mock              BOOLEAN DEFAULT FALSE,
  requested_at         TEXT DEFAULT NULL,
  requested_by         TEXT DEFAULT '',
  responded_at         TEXT DEFAULT NULL,
  confirmed_at         TEXT DEFAULT NULL,
  confirmed_by         TEXT DEFAULT '',
  cancelled_at         TEXT DEFAULT NULL,
  cancelled_by         TEXT DEFAULT '',
  cancel_reason        TEXT DEFAULT '',
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  bl_document_id       TEXT DEFAULT NULL REFERENCES shipment_documents(id),
  carrier_booking_request_reference TEXT DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_carrier_bookings_status ON carrier_bookings(status)`);

// Booking escalations (Epic TKT-ASIYFL, agreed 2026-10-20). decided_at is the carrier's FIRST
// decision on the current request (CONFIRMED / REJECTED / DECLINED / PENDING_UPDATE) — unlike
// responded_at it ignores the automatic RECEIVED, so "no answer" means no decision. changed_fields
// is set when a confirmation differs from the request (JSON list, Story 6); '' means none.
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS decided_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS changed_fields TEXT DEFAULT ''`);
// The shipment's ETA when the request was sent. DCSA's booking request carries no arrival date, so the
// carrier's confirmed arrival is checked against this one (user, 2026-10-20: "check the ETA as well").
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS requested_eta TEXT DEFAULT ''`);
// The carrier's confirmed booking as DCSA returned it (a Booking 2.0 GET) — column B of the Requested
// vs Carrier table (lib/carrier-confirmation.js) — and who accepted its changes onto the shipment.
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS carrier_confirmation TEXT DEFAULT ''`);
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS changes_accepted_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS changes_accepted_by TEXT DEFAULT ''`);
// One row per escalation of a shipment's booking. holder_role is who has it now: occ_ay / ccl_co /
// trade_ay / trade_manager while open, occ_bk once instructions are back ('instructed').
// status: open → instructed → resolved, or impossible / withdrawn. At most one active per shipment.
// sailing is the sailing the carrier turned down (JSON: contractRef, vessel, voyage, etd, eta), kept
// because Book As Instructed overwrites those fields on the shipment.
await query(`CREATE TABLE IF NOT EXISTS booking_escalations (
  id                 TEXT PRIMARY KEY,
  shipment_id        TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  booking_id         TEXT DEFAULT '',
  carrier_code       TEXT DEFAULT '',
  trigger            TEXT NOT NULL,
  reason_code        TEXT DEFAULT '',
  note               TEXT DEFAULT '',
  status             TEXT NOT NULL DEFAULT 'open',
  holder_role        TEXT NOT NULL,
  holder_since       TEXT NOT NULL,
  instructed_by_role TEXT DEFAULT '',
  instruction        TEXT DEFAULT '',
  sailing            TEXT DEFAULT '',
  impossible_reason  TEXT DEFAULT '',
  automatic          BOOLEAN DEFAULT FALSE,
  created_by         TEXT DEFAULT '',
  created_by_name    TEXT DEFAULT '',
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  closed_at          TEXT DEFAULT NULL,
  closed_by_name     TEXT DEFAULT ''
)`);
await query(`ALTER TABLE booking_escalations ADD COLUMN IF NOT EXISTS sailing TEXT DEFAULT ''`);
await query(`CREATE INDEX IF NOT EXISTS idx_booking_escalations_shipment ON booking_escalations(shipment_id)`);
await query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_booking_escalations_active ON booking_escalations(shipment_id) WHERE status IN ('open','instructed')`);
// Lane steering (Story 5 TKT-SWD5LM): the carrier order on a trade lane, for everyone or one customer,
// over a validity window. Its options (#1, #2, …) are what escalation handlers are offered first and,
// with auto_switch on, where an unanswered booking moves next (Story 6). Unsteered lanes fall back to
// the contract search, Central first.
await query(`CREATE TABLE IF NOT EXISTS lane_steerings (
  id              TEXT PRIMARY KEY,
  origin_lane     TEXT NOT NULL,
  dest_lane       TEXT NOT NULL,
  customer_id     TEXT DEFAULT '',
  customer_name   TEXT DEFAULT '',
  valid_from      TEXT NOT NULL,
  valid_to        TEXT NOT NULL,
  auto_switch     BOOLEAN DEFAULT FALSE,
  created_by_name TEXT DEFAULT '',
  updated_by_name TEXT DEFAULT '',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_lane_steerings_lane ON lane_steerings(origin_lane, dest_lane)`);
// A note on the line, shown wherever its answer is (Where to book, Epic TKT-KFGL81).
await query(`ALTER TABLE lane_steerings ADD COLUMN IF NOT EXISTS note TEXT DEFAULT ''`);
// Lets the line's options match on linked ports even where the contract line itself doesn't allow
// them (lib/where-to-book.js, agreed 2026-11-05).
await query(`ALTER TABLE lane_steerings ADD COLUMN IF NOT EXISTS allow_linked_ports BOOLEAN DEFAULT FALSE`);
// The steering verdict (Epic TKT-KFGL81, Story 3): saved whenever a shipment's contract or space is
// saved — steered / out_of_order / other_contract / other_carrier / spot / not_covered / rebooked /
// other_loop / customer_own / no_contract ('' = assigned before this was recorded). steering_pick is
// JSON: the better option it could have had ({ rank, carrierCode, contractNumber, freeTeu }) and the
// line's option count. lib/where-to-book.js recordVerdict.
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS steering_line_id TEXT DEFAULT ''`);
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS steering_verdict TEXT DEFAULT ''`);
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS steering_rank INTEGER DEFAULT NULL`);
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS steering_pick TEXT DEFAULT ''`);
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS steering_reason TEXT DEFAULT ''`);
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS steering_checked_at TEXT DEFAULT NULL`);
await query(`CREATE TABLE IF NOT EXISTS lane_steering_options (
  id              TEXT PRIMARY KEY,
  steering_id     TEXT NOT NULL REFERENCES lane_steerings(id) ON DELETE CASCADE,
  rank            INTEGER NOT NULL,
  carrier_code    TEXT NOT NULL,
  contract_id     TEXT NOT NULL,
  contract_number TEXT DEFAULT '',
  note            TEXT DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_lane_steering_options_steering ON lane_steering_options(steering_id, rank)`);
await query(`CREATE TABLE IF NOT EXISTS booking_escalation_steps (
  id             TEXT PRIMARY KEY,
  escalation_id  TEXT NOT NULL REFERENCES booking_escalations(id) ON DELETE CASCADE,
  shipment_id    TEXT NOT NULL,
  action         TEXT NOT NULL,
  from_role      TEXT DEFAULT '',
  to_role        TEXT DEFAULT '',
  message        TEXT DEFAULT '',
  data           TEXT DEFAULT '',
  actor_id       TEXT DEFAULT '',
  actor_name     TEXT DEFAULT '',
  actor_role     TEXT DEFAULT '',
  created_at     TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_booking_escalation_steps_esc ON booking_escalation_steps(escalation_id)`);

await query(`CREATE TABLE IF NOT EXISTS carrier_booking_archive (
  id                   TEXT PRIMARY KEY,
  shipment_id          TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  carrier_code         TEXT NOT NULL DEFAULT '',
  status               TEXT NOT NULL DEFAULT 'Pending',
  last_response_status TEXT NOT NULL DEFAULT '',
  booking_ref          TEXT DEFAULT '',
  correlation_id       TEXT DEFAULT '',
  is_mock              BOOLEAN DEFAULT FALSE,
  requested_at         TEXT DEFAULT NULL,
  requested_by         TEXT DEFAULT '',
  responded_at         TEXT DEFAULT NULL,
  confirmed_at         TEXT DEFAULT NULL,
  confirmed_by         TEXT DEFAULT '',
  cancelled_at         TEXT DEFAULT NULL,
  cancelled_by         TEXT DEFAULT '',
  cancel_reason        TEXT DEFAULT '',
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  archived_at          TEXT NOT NULL,
  archived_reason      TEXT DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_carrier_booking_archive_shipment ON carrier_booking_archive(shipment_id)`);

// eAdapter retired (DCSA-everywhere phase 1, TKT-IVI7FM, decided by the user 2026-10-11): its per-office
// configs never transmitted anything — they only switched electronic booking on for a carrier. Carrier
// connectivity is now Carrier Integrations (DCSA) or the built-in DCSA simulator. The table is dropped
// once, after saying how many rows it held (a backup of every database was taken 2026-10-11).
{
  const [t] = await query("SELECT to_regclass('public.carrier_eadapter_configs') AS reg");
  if (t?.reg) {
    const [c] = await query("SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE is_active)::int AS active FROM carrier_eadapter_configs");
    await query("DROP TABLE carrier_eadapter_configs");
    console.log(`  ✔ eAdapter retired: carrier_eadapter_configs dropped (${c?.n || 0} row(s), ${c?.active || 0} active)`);
  }
}

await query(`CREATE TABLE IF NOT EXISTS carrier_integrations (
  id               TEXT PRIMARY KEY,
  carrier_code     TEXT NOT NULL,
  adapter_key      TEXT NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT FALSE,
  capabilities     TEXT NOT NULL DEFAULT '[]',
  base_url         TEXT NOT NULL DEFAULT '',
  auth_header_name TEXT NOT NULL DEFAULT '',
  credential       TEXT NOT NULL DEFAULT '',
  webhook_secret   TEXT NOT NULL DEFAULT '',
  notes            TEXT NOT NULL DEFAULT '',
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  UNIQUE(carrier_code)
)`);

await query(`CREATE TABLE IF NOT EXISTS carrier_invoices (
  id             TEXT PRIMARY KEY,
  shipment_id    TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  carrier_code   TEXT DEFAULT '',
  invoice_number TEXT DEFAULT '',
  invoice_date   TEXT DEFAULT '',
  currency       TEXT DEFAULT 'USD',
  status         TEXT NOT NULL DEFAULT 'Pending',
  notes          TEXT DEFAULT '',
  created_at     TEXT NOT NULL,
  created_by     TEXT DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_carrier_invoices_shipment ON carrier_invoices(shipment_id)`);

await query(`CREATE TABLE IF NOT EXISTS carrier_invoice_lines (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES carrier_invoices(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  service_code TEXT DEFAULT '',
  description TEXT DEFAULT '',
  container_id TEXT DEFAULT '',
  free_time_side TEXT DEFAULT '',
  amount REAL NOT NULL DEFAULT 0,
  currency TEXT DEFAULT 'USD',
  amount_usd REAL DEFAULT 0,
  expected_amount REAL DEFAULT NULL,
  expected_currency TEXT DEFAULT 'USD',
  expected_amount_usd REAL DEFAULT NULL,
  expected_source TEXT DEFAULT '',
  matched_cost_line_id TEXT DEFAULT '',
  variance_usd REAL DEFAULT NULL,
  variance_pct REAL DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  resolved_at TEXT DEFAULT NULL,
  resolved_by TEXT DEFAULT '',
  resolution_notes TEXT DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_carrier_invoice_lines_invoice ON carrier_invoice_lines(invoice_id)`);

await query(`CREATE TABLE IF NOT EXISTS charge_code_definitions (
  id         TEXT PRIMARY KEY,
  code       TEXT NOT NULL UNIQUE,
  label      TEXT NOT NULL,
  trigger    TEXT NOT NULL DEFAULT 'per_container_split',
  amount     REAL NOT NULL DEFAULT 0,
  currency   TEXT NOT NULL DEFAULT 'USD',
  unit       TEXT NOT NULL DEFAULT 'per_container',
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS duty_rate_chapters (
  hs_chapter TEXT PRIMARY KEY,
  label      TEXT NOT NULL,
  rate_pct   REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS invoice_status_reason_codes (
  id         TEXT PRIMARY KEY,
  code       TEXT NOT NULL UNIQUE,
  label      TEXT NOT NULL,
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS invoice_status_overrides (
  id                TEXT PRIMARY KEY,
  document_id       TEXT NOT NULL,
  reason_code       TEXT NOT NULL,
  description       TEXT NOT NULL DEFAULT '',
  overridden_status TEXT NOT NULL,
  overridden_by     TEXT NOT NULL DEFAULT '',
  overridden_at     TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_invoice_status_overrides_doc ON invoice_status_overrides(document_id)`);

await query(`CREATE TABLE IF NOT EXISTS credit_overrides (
  id               TEXT PRIMARY KEY,
  customer_id      TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  shipment_id      TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  override_type    TEXT NOT NULL,
  reason           TEXT NOT NULL,
  approved_by      TEXT NOT NULL,
  approved_by_name TEXT DEFAULT '',
  created_at       TEXT NOT NULL,
  consumed_at      TEXT DEFAULT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_credit_overrides_shipment ON credit_overrides(shipment_id, override_type, consumed_at)`);

await query(`CREATE TABLE IF NOT EXISTS customer_contacts (
  id          TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  name        TEXT NOT NULL,
  title       TEXT NOT NULL DEFAULT '',
  email       TEXT NOT NULL DEFAULT '',
  phone       TEXT NOT NULL DEFAULT '',
  department  TEXT NOT NULL DEFAULT 'Other',
  is_primary  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS customer_documents (
  id          TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  filename    TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type   TEXT NOT NULL DEFAULT '',
  size_bytes  INTEGER NOT NULL DEFAULT 0,
  doc_type    TEXT NOT NULL DEFAULT 'Other',
  uploaded_by TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS customer_identifiers (
  id           TEXT PRIMARY KEY,
  customer_id  TEXT NOT NULL,
  id_type      TEXT NOT NULL DEFAULT 'VAT',
  id_code      TEXT NOT NULL DEFAULT '',
  country_iso2 TEXT NOT NULL DEFAULT '',
  label        TEXT NOT NULL DEFAULT '',
  is_primary   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at   TEXT NOT NULL
)`);

await query(`CREATE TABLE IF NOT EXISTS customer_roles (
  id          TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  role        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  UNIQUE(customer_id, role)
)`);

await query(`CREATE TABLE IF NOT EXISTS customer_screenings (
  id              TEXT PRIMARY KEY,
  customer_id     TEXT NOT NULL,
  screened_at     TEXT NOT NULL,
  result          TEXT NOT NULL,
  hits            TEXT DEFAULT '[]',
  overridden_at   TEXT,
  override_reason TEXT,
  UNIQUE(customer_id)
)`);

await query(`CREATE TABLE IF NOT EXISTS customs_filings (
  id                  TEXT PRIMARY KEY,
  shipment_id         TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  filing_type         TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'Draft',
  filing_reference    TEXT DEFAULT '',
  confirmation_number TEXT DEFAULT '',
  rejection_reason    TEXT DEFAULT '',
  filed_at            TEXT DEFAULT NULL,
  filed_by            TEXT DEFAULT '',
  responded_at        TEXT DEFAULT NULL,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  carrier_code        TEXT DEFAULT '',
  vessel_name         TEXT DEFAULT '',
  voyage_number       TEXT DEFAULT '',
  export_date         TEXT DEFAULT '',
  cargo_snapshot      TEXT DEFAULT '[]',
  UNIQUE(shipment_id, filing_type)
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_customs_filings_status ON customs_filings(status)`);

// Shipping Instructions (2026-09 FCL export gap analysis, finding #1) — the shipper/forwarder's
// own submission of final B/L data (parties, container/seal list, marks & numbers, cargo
// description) to the carrier ahead of the SI cutoff. Previously the si_submitted milestone was
// only ever a side effect of every container's VGM reaching 'Submitted' (TKT-OZD4V8) — a real,
// useful heuristic, but VGM (a weight/safety declaration) and SI (a B/L-data submission) are
// two different real-world documents; nothing modeled SI itself. One row per shipment (unlike
// customs_filings, which allows two — AES/EEI and ISF/AMS both real per shipment; a shipment has
// exactly one SI). Mirrors customs_filings' Draft->Filed(Submitted)->Accepted(Confirmed)/Rejected
// shape and its own edi_messages-reuse idiom (routes/shipping-instructions.js).
await query(`CREATE TABLE IF NOT EXISTS shipping_instructions (
  id                   TEXT PRIMARY KEY,
  shipment_id          TEXT NOT NULL UNIQUE REFERENCES shipments(id) ON DELETE CASCADE,
  status               TEXT NOT NULL DEFAULT 'Draft',
  si_cutoff            TEXT DEFAULT NULL,
  special_instructions TEXT DEFAULT '',
  si_reference         TEXT DEFAULT '',
  submitted_at         TEXT DEFAULT NULL,
  submitted_by         TEXT DEFAULT '',
  responded_at         TEXT DEFAULT NULL,
  rejection_reason     TEXT DEFAULT '',
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_shipping_instructions_status ON shipping_instructions(status)`);

await query(`CREATE TABLE IF NOT EXISTS opportunities (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'New',
  title TEXT DEFAULT '',
  customer_id TEXT DEFAULT '',
  customer_name TEXT DEFAULT '',
  pol TEXT DEFAULT '',
  pod TEXT DEFAULT '',
  carrier_code TEXT DEFAULT '',
  commodity_code TEXT DEFAULT '',
  movement_type TEXT DEFAULT 'FCL',
  estimated_value REAL DEFAULT 0,
  currency TEXT DEFAULT 'USD',
  estimated_value_usd REAL DEFAULT 0,
  estimated_close_date TEXT DEFAULT '',
  lead_source TEXT DEFAULT '',
  assignee_id TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  qualified_at TEXT DEFAULT '',
  lost_at TEXT DEFAULT '',
  lost_reason TEXT DEFAULT '',
  converted_quote_id TEXT DEFAULT '',
  converted_at TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  created_by TEXT DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_opportunities_assignee ON opportunities(assignee_id)`);
await query(`CREATE INDEX IF NOT EXISTS idx_opportunities_customer ON opportunities(customer_id)`);
await query(`CREATE INDEX IF NOT EXISTS idx_opportunities_status ON opportunities(status)`);

await query(`CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'Draft',
  customer_id TEXT DEFAULT '',
  customer_name TEXT DEFAULT '',
  consignee_id TEXT DEFAULT '',
  consignee_name TEXT DEFAULT '',
  principal_id TEXT DEFAULT '',
  principal_name TEXT DEFAULT '',
  notify_id TEXT DEFAULT '',
  notify_name TEXT DEFAULT '',
  pol TEXT DEFAULT '',
  pod TEXT DEFAULT '',
  carrier_code TEXT DEFAULT '',
  contract_id TEXT DEFAULT '',
  contract_ref TEXT DEFAULT '',
  commodity_code TEXT DEFAULT '',
  movement_type TEXT DEFAULT 'FCL',
  service_type TEXT DEFAULT 'Port-to-Port',
  incoterm TEXT DEFAULT '',
  cargo_ready_date TEXT DEFAULT '',
  valid_until TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  currency TEXT DEFAULT 'USD',
  total_amount_usd REAL DEFAULT 0,
  declared_value REAL DEFAULT NULL,
  declared_value_currency TEXT DEFAULT 'USD',
  freight_terms TEXT DEFAULT 'Prepaid',
  source_opportunity_id TEXT DEFAULT '',
  sent_at TEXT DEFAULT '',
  accepted_at TEXT DEFAULT '',
  declined_at TEXT DEFAULT '',
  decline_reason TEXT DEFAULT '',
  expired_at TEXT DEFAULT '',
  converted_shipment_id TEXT DEFAULT '',
  converted_at TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  created_by TEXT DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_quotes_customer ON quotes(customer_id)`);
await query(`CREATE INDEX IF NOT EXISTS idx_quotes_status ON quotes(status)`);

await query(`CREATE TABLE IF NOT EXISTS quote_lines (
  id TEXT PRIMARY KEY,
  quote_id TEXT NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  service_code TEXT DEFAULT '',
  description TEXT DEFAULT '',
  container_type TEXT DEFAULT '',
  quantity REAL NOT NULL DEFAULT 1,
  unit TEXT DEFAULT 'per_container',
  rate REAL NOT NULL DEFAULT 0,
  currency TEXT DEFAULT 'USD',
  amount_usd REAL DEFAULT 0,
  sort_order INTEGER DEFAULT 0,
  set_temperature_c REAL DEFAULT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_quote_lines_quote ON quote_lines(quote_id)`);

// SPOT rates (plan https://claude.ai/artifact/Y61PAmXZfgFxTLtpt7GiAZ, agreed 2026-10-21): a carrier's
// spot offer — its reference goes on the booking as DCSA contractQuotationReference, its charges become
// the BUY side. lib/spot-offers.js holds the rules. kind: classic (a carrier quote) | digital (an instant
// spot offer, which can't be booked once expired); status: Offered → Attached (a quote or shipment) →
// Booked (the booking request went out). valid_until is a date (to the end of that day, UTC) or a timestamp.
await query(`CREATE TABLE IF NOT EXISTS spot_offers (
  id                       TEXT PRIMARY KEY,
  carrier_code             TEXT NOT NULL,
  offer_ref                TEXT NOT NULL,
  kind                     TEXT NOT NULL DEFAULT 'classic',
  source                   TEXT NOT NULL DEFAULT 'manual',
  pol                      TEXT DEFAULT '',
  pod                      TEXT DEFAULT '',
  equipment                TEXT DEFAULT '[]',
  vessel                   TEXT DEFAULT '',
  voyage                   TEXT DEFAULT '',
  etd                      TEXT DEFAULT '',
  valid_until              TEXT DEFAULT '',
  price_lock               TEXT DEFAULT 'booking',
  total_usd                REAL DEFAULT 0,
  subject_to_usd           REAL DEFAULT 0,
  cancellation_fee         REAL DEFAULT NULL,
  cancellation_notice_days INTEGER DEFAULT NULL,
  no_show_fee              REAL DEFAULT NULL,
  amendment_fee            REAL DEFAULT NULL,
  roll_compensation        REAL DEFAULT NULL,
  fee_currency             TEXT DEFAULT 'USD',
  fee_basis                TEXT DEFAULT 'per_container',
  status                   TEXT NOT NULL DEFAULT 'Offered',
  quote_id                 TEXT DEFAULT '',
  shipment_id              TEXT DEFAULT '',
  notes                    TEXT DEFAULT '',
  created_at               TEXT NOT NULL,
  created_by               TEXT DEFAULT '',
  updated_at               TEXT DEFAULT NULL,
  updated_by               TEXT DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_spot_offers_shipment ON spot_offers(shipment_id)`);
await query(`CREATE INDEX IF NOT EXISTS idx_spot_offers_quote ON spot_offers(quote_id)`);
// One charge of an offer. included=false is a "subject to" charge: not in the offered price, billed at
// its level on the shipment date. amount = unit_price × quantity; payment_term is DCSA's PRE | COL.
await query(`CREATE TABLE IF NOT EXISTS spot_offer_lines (
  id             TEXT PRIMARY KEY,
  offer_id       TEXT NOT NULL REFERENCES spot_offers(id) ON DELETE CASCADE,
  sort_order     INTEGER DEFAULT 0,
  service_code   TEXT DEFAULT '',
  description    TEXT DEFAULT '',
  basis          TEXT DEFAULT 'per_container',
  container_type TEXT DEFAULT '',
  quantity       REAL NOT NULL DEFAULT 1,
  unit_price     REAL NOT NULL DEFAULT 0,
  currency       TEXT DEFAULT 'USD',
  amount         REAL DEFAULT 0,
  amount_usd     REAL DEFAULT 0,
  payment_term   TEXT DEFAULT 'PRE',
  included       BOOLEAN NOT NULL DEFAULT TRUE
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_spot_offer_lines_offer ON spot_offer_lines(offer_id)`);
await query(`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS spot_offer_id TEXT DEFAULT ''`);
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS spot_offer_id TEXT DEFAULT ''`);
// The BUY lines a spot offer accrued, so taking the offer off removes exactly those (accrued ones only).
await query(`ALTER TABLE shipment_cost_lines ADD COLUMN IF NOT EXISTS spot_offer_id TEXT DEFAULT ''`);

// Margin rules (SPOT rates phase 4, routes/margin-rules.js): what a quote adds on top of what was bought.
// Blank customer / lanes / container = any; the most specific valid rule applies (customer, then lane,
// then container). kind fixed = `value` USD per container on the freight, percent = `value`% of the buy.
await query(`CREATE TABLE IF NOT EXISTS margin_rules (
  id              TEXT PRIMARY KEY,
  customer_id     TEXT DEFAULT '',
  customer_name   TEXT DEFAULT '',
  origin_lane     TEXT DEFAULT '',
  dest_lane       TEXT DEFAULT '',
  container_type  TEXT DEFAULT '',
  kind            TEXT NOT NULL DEFAULT 'percent',
  value           REAL NOT NULL DEFAULT 0,
  min_margin_pct  REAL DEFAULT NULL,
  valid_from      TEXT DEFAULT '',
  valid_to        TEXT DEFAULT '',
  created_at      TEXT NOT NULL,
  created_by      TEXT DEFAULT '',
  updated_at      TEXT DEFAULT NULL,
  updated_by      TEXT DEFAULT ''
)`);

// ─── Incremental schema changes (post-migration) ───────────────────────────
// Every CREATE TABLE above already reflects the final shape a fresh install gets — but an
// already-initialized live database's tables were created before this point and CREATE TABLE
// IF NOT EXISTS is a no-op against them. Unlike SQLite (no ADD COLUMN IF NOT EXISTS at all, so
// the old migrations array had to swallow "duplicate column" errors one statement at a time),
// Postgres supports IF NOT EXISTS natively here too — each statement below is safe to run on
// every boot. First entry since the Postgres migration; add future column additions the same way.
await query(`ALTER TABLE contracts ADD COLUMN IF NOT EXISTS commodity_types TEXT DEFAULT ''`);

// The resolved port/place name for a leg's own pol/pod — mirrors contract_legs' own
// pol_name/pod_name columns, which shipment_legs never had despite the frontend (PortCombobox's
// onChange) already sending polName/podName on every save. Lets Route Legs' locked/read-only
// SEA rows and the shipment header pill show a name, not just the bare code.
await query(`ALTER TABLE shipment_legs ADD COLUMN IF NOT EXISTS pol_name TEXT DEFAULT ''`);
await query(`ALTER TABLE shipment_legs ADD COLUMN IF NOT EXISTS pod_name TEXT DEFAULT ''`);

// House B/L lifecycle status (Surrendered/Released) — meaningful only for BL01 rows, same sparse
// per-doc-type idiom as paid_at/paid_amount/transaction_id (FR01/FR02-only) above.
await query(`ALTER TABLE shipment_documents ADD COLUMN IF NOT EXISTS bl_surrendered_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE shipment_documents ADD COLUMN IF NOT EXISTS bl_surrendered_by TEXT DEFAULT ''`);
await query(`ALTER TABLE shipment_documents ADD COLUMN IF NOT EXISTS bl_released_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE shipment_documents ADD COLUMN IF NOT EXISTS bl_released_by TEXT DEFAULT ''`);
// One issued House B/L per shipment (TKT-E8R1UF): two would be two documents of title for one cargo.
// The PATCH route checks first for a readable message; this index holds under concurrent issues.
// Before TKT-E8R1UF nothing stopped a second confirmed BL01, so an older database may hold some: then
// the index is left out (and the boot says which shipments) rather than the server refusing to start —
// which B/L stands is the operator's call, not a migration's (review 2026-10-28).
{
  const dupes = await query(`SELECT shipment_id FROM shipment_documents WHERE doc_type='BL01' AND status='confirmed'
    GROUP BY shipment_id HAVING COUNT(*) > 1`);
  if (dupes.length) console.warn(`  ⚠ ${dupes.length} shipment(s) have more than one issued House B/L (${dupes.map(d => d.shipment_id).slice(0, 10).join(", ")}${dupes.length > 10 ? ", …" : ""}): void the extra ones, then restart to enforce one per shipment`);
  else await query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_shipment_documents_one_issued_house_bl
    ON shipment_documents(shipment_id) WHERE doc_type='BL01' AND status='confirmed'`);
}

// shipment_cost_lines.shipment_id was the one child table (of 13+) with no
// REFERENCES shipments(id) ON DELETE CASCADE — deleting a shipment left its cost lines
// permanently orphaned instead of cascading (2026-09-02 shipment-domain audit,
// ARCHITECTURE.md §11). Postgres validates existing rows against a new FK constraint, so the
// already-orphaned rows (accumulated from real shipment deletions over this project's history,
// overwhelmingly test-fixture churn — 5,435 found in this dev DB, some already 'posted') are
// deleted first; ADD CONSTRAINT has no native IF NOT EXISTS, so the existence check below
// makes this safe to run on every boot rather than only once.
const [orphaned] = await query(`
  WITH deleted AS (
    DELETE FROM shipment_cost_lines cl
    WHERE NOT EXISTS (SELECT 1 FROM shipments s WHERE s.id = cl.shipment_id)
    RETURNING id
  )
  SELECT COUNT(*)::int AS n FROM deleted
`);
if (orphaned.n > 0) console.log(`  ✔ Removed ${orphaned.n} orphaned shipment_cost_lines rows (shipment already deleted, pre-dating the FK fix below)`);
const [{ exists: costLineFkExists }] = await query(`
  SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shipment_cost_lines_shipment_id_fkey') AS exists
`);
if (!costLineFkExists) {
  await query(`ALTER TABLE shipment_cost_lines ADD CONSTRAINT shipment_cost_lines_shipment_id_fkey FOREIGN KEY (shipment_id) REFERENCES shipments(id) ON DELETE CASCADE`);
  console.log(`  ✔ shipment_cost_lines.shipment_id now cascades on shipment delete`);
}

// BUY-side cost-line Adjust action (2026-09-03 shipment-domain audit) — a posted line can
// never be edited or deleted (matches the SELL-side invariant), but until now the only way to
// correct one was manually inserting a new, completely unlinked cost line and trusting whoever
// did it to size it correctly. adjusts_cost_line_id records that link explicitly, the same
// plain-TEXT-no-FK idiom shipment_documents.related_doc_id already uses for the analogous
// SELL-side Credit/Debit Note link.
await query(`ALTER TABLE shipment_cost_lines ADD COLUMN IF NOT EXISTS adjusts_cost_line_id TEXT DEFAULT NULL`);

// shipment_side_offices.office_id had no FK at all (2026-09-03 shipment-domain audit) — unlike
// every other office_id column in the schema, which either cascades (user_offices,
// office_mail_settings) or at least blocks via a bare REFERENCES (document_templates). Verified
// live: deleting an office that was only ever added as a shipment's additional Export/Import
// office (not its primary EMO/IMO/Controlling column, which DELETE /api/offices/:id already
// guards against) succeeded silently, leaving a permanently orphaned row the feature's own GET
// route's INNER JOIN then hid from view — an operator would see a shorter office list with zero
// indication anything was wrong. Same orphan-then-add-constraint idiom as the shipment_cost_lines
// fix above. RESTRICT (the default, no ON DELETE clause), not CASCADE — mirrors this codebase's
// own "an office referenced by a shipment must be deactivated, never deleted" precedent already
// enforced for the primary EMO/IMO/Controlling columns, not silently dropping shipment history.
const [orphanedSideOffices] = await query(`
  WITH deleted AS (
    DELETE FROM shipment_side_offices so
    WHERE NOT EXISTS (SELECT 1 FROM offices o WHERE o.id = so.office_id)
    RETURNING id
  )
  SELECT COUNT(*)::int AS n FROM deleted
`);
if (orphanedSideOffices.n > 0) console.log(`  ✔ Removed ${orphanedSideOffices.n} orphaned shipment_side_offices rows (office already deleted, pre-dating the FK fix below)`);
const [{ exists: sideOfficeFkExists }] = await query(`
  SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shipment_side_offices_office_id_fkey') AS exists
`);
if (!sideOfficeFkExists) {
  await query(`ALTER TABLE shipment_side_offices ADD CONSTRAINT shipment_side_offices_office_id_fkey FOREIGN KEY (office_id) REFERENCES offices(id)`);
  console.log(`  ✔ shipment_side_offices.office_id now protected against a dangling office reference`);
}

// container_packages had NO FK at all on either container_id or pack_type_id (2026-09-03 audit)
// — the same "silent orphan" class as the shipment_cost_lines fix above, and just as severe here:
// verified live, deleting a container that still had a real cargo package on it (description,
// quantity, DG flags, declared value) succeeded silently, leaving the package row permanently
// orphaned and unreachable through any route (the container it belonged to no longer resolves).
// container_id gets CASCADE — per direct instruction, deleting a container should take its own
// packages with it in one go, not leave anything behind; the CREATE TABLE above already declares
// this inline for fresh installs (containers exists earlier in this file). pack_type_id gets
// RESTRICT instead — deleting an in-use *type definition* should not silently destroy the real
// cargo data referencing it; an admin deactivates a pack type instead (same "isActive flag +
// deactivate over delete" idiom as offices/branches), and any already-orphaned reference is
// backfilled to NULL (not deleted — "no specific type" is a valid, existing state for this
// column) rather than losing the package's own real data.
const [orphanedPackages] = await query(`
  WITH deleted AS (
    DELETE FROM container_packages cp
    WHERE NOT EXISTS (SELECT 1 FROM containers c WHERE c.id = cp.container_id)
    RETURNING id
  )
  SELECT COUNT(*)::int AS n FROM deleted
`);
if (orphanedPackages.n > 0) console.log(`  ✔ Removed ${orphanedPackages.n} orphaned container_packages rows (container already deleted, pre-dating the FK fix below)`);
const [{ exists: packageContainerFkExists }] = await query(`
  SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'container_packages_container_id_fkey') AS exists
`);
if (!packageContainerFkExists) {
  await query(`ALTER TABLE container_packages ADD CONSTRAINT container_packages_container_id_fkey FOREIGN KEY (container_id) REFERENCES containers(id) ON DELETE CASCADE`);
  console.log(`  ✔ container_packages.container_id now cascades on container delete`);
}
const [clearedPackTypes] = await query(`
  WITH cleared AS (
    UPDATE container_packages
    SET pack_type_id = NULL
    WHERE pack_type_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pack_type_definitions p WHERE p.id = container_packages.pack_type_id)
    RETURNING id
  )
  SELECT COUNT(*)::int AS n FROM cleared
`);
if (clearedPackTypes.n > 0) console.log(`  ✔ Cleared ${clearedPackTypes.n} container_packages.pack_type_id references to an already-deleted pack type`);
const [{ exists: packTypeFkExists }] = await query(`
  SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'container_packages_pack_type_id_fkey') AS exists
`);
if (!packTypeFkExists) {
  await query(`ALTER TABLE container_packages ADD CONSTRAINT container_packages_pack_type_id_fkey FOREIGN KEY (pack_type_id) REFERENCES pack_type_definitions(id)`);
  console.log(`  ✔ container_packages.pack_type_id now protected against a dangling pack-type reference`);
}

// charge_code_definitions.code / invoice_status_reason_codes.code had no uniqueness constraint
// at all (2026-09-05 audit), despite each route's own duplicate-rejection error message implying
// one already existed — invoice-reason-codes.js's isUniqueViolation catch could never actually
// fire; charge-codes.js had no catch at all. Verified live: two active charge_code_definitions
// rows sharing a code but not a label both survive the frontend's own per-container-split
// auto-inject dedup (which only matches by label), silently double-charging a real customer.
// Renames rather than deletes any pre-existing duplicate beyond the first (oldest by
// created_at) — an admin-maintained registry losing a row silently on upgrade would be worse
// than a renamed one an admin can spot and fix by hand.
for (const table of ["charge_code_definitions", "invoice_status_reason_codes"]) {
  const dupes = await query(`
    SELECT id, code FROM ${table} t
    WHERE EXISTS (SELECT 1 FROM ${table} t2 WHERE t2.code = t.code AND t2.created_at < t.created_at)
  `);
  for (const row of dupes) {
    const newCode = `${row.code}-DUP-${row.id.slice(-4)}`;
    await query(`UPDATE ${table} SET code=$1 WHERE id=$2`, [newCode, row.id]);
    console.log(`  ✔ Renamed duplicate ${table}.code '${row.code}' -> '${newCode}' (id ${row.id}) ahead of adding a UNIQUE constraint`);
  }
}
const [{ exists: chargeCodeUniqueExists }] = await query(`
  SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'charge_code_definitions_code_key') AS exists
`);
if (!chargeCodeUniqueExists) {
  await query(`ALTER TABLE charge_code_definitions ADD CONSTRAINT charge_code_definitions_code_key UNIQUE (code)`);
  console.log(`  ✔ charge_code_definitions.code now enforced unique`);
}
const [{ exists: reasonCodeUniqueExists }] = await query(`
  SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoice_status_reason_codes_code_key') AS exists
`);
if (!reasonCodeUniqueExists) {
  await query(`ALTER TABLE invoice_status_reason_codes ADD CONSTRAINT invoice_status_reason_codes_code_key UNIQUE (code)`);
  console.log(`  ✔ invoice_status_reason_codes.code now enforced unique`);
}

// VGM had a weight/status/cutoff but no SOLAS VI/2 method declaration (Method 1 — weighing
// the packed container — or Method 2 — certified sum of contents + tare) and never produced
// any transmittal record of its own, unlike carrier booking / customs filing (2026-09
// FCL export gap analysis, finding #2). 'Method 1'/'Method 2'/'' (undeclared) — enforced at
// the point a container's vgm_status moves to 'Submitted' (routes/shipments.js), not here.
await query(`ALTER TABLE containers ADD COLUMN IF NOT EXISTS vgm_method TEXT DEFAULT ''`);

// VGM Simulator (2026-09 FCL export gap analysis, finding #2 follow-up, direct request) — VGM's
// declaration transmittal (above) had no response cycle at all, unlike every other simulated
// carrier/regulatory flow in this app (carrier booking, customs filing, shipping instructions),
// each of which lets a Test Tools simulator accept/reject a pending submission. Adds the same
// Submitted->Accepted/Rejected cycle here, with a rejection reason to show alongside the
// existing rejection-reason idiom (customs_filings.rejection_reason, shipping_instructions.
// rejection_reason). Accepted/Rejected are only ever reachable via the new simulate-response
// route (routes/shipments.js) — never settable through the generic container PUT route, same
// invariant every other simulated Accepted/Rejected status already enforces.
await query(`ALTER TABLE containers ADD COLUMN IF NOT EXISTS vgm_rejection_reason TEXT DEFAULT ''`);

// AES/EEI export-control fields (2026-09 FCL export gap analysis, finding #3) — cargoSnapshotFor()
// (routes/customs-filing.js) only ever captured description/HS code/quantity/value; a real EEI
// declaration also needs the Schedule B number (the 10-digit US export classification — usually
// but not always identical to the HS code), the ECCN (dual-use export control classification,
// EAR99 or blank if not EAR-controlled), and the license basis (NLR/License Required/License
// Exception + the license number or exception symbol). Per-package, same override idiom as
// hs_code — a full license-DETERMINATION engine (auto-deriving ECCN/license from a commodity) is
// a genuinely separate, much larger undertaking and stays out of scope; these are declared by the
// user, not derived.
await query(`ALTER TABLE container_packages ADD COLUMN IF NOT EXISTS schedule_b_number TEXT DEFAULT ''`);
await query(`ALTER TABLE container_packages ADD COLUMN IF NOT EXISTS eccn TEXT DEFAULT ''`);
await query(`ALTER TABLE container_packages ADD COLUMN IF NOT EXISTS license_type TEXT DEFAULT ''`);
await query(`ALTER TABLE container_packages ADD COLUMN IF NOT EXISTS license_value TEXT DEFAULT ''`);

// Quoting/RFQ conversion+visibility gap-closing pass (2026-09, direct request) — a converted
// quote previously only ever set the Shipper on the new shipment (no Consignee/Principal/Notify/
// declared value/freight terms), and an Opportunity's converted Quote had no back-reference or
// carried-over estimated value. See routes/quotes.js's POST /:id/convert and
// routes/opportunities.js's POST /:id/convert for where these are actually used.
await query(`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS consignee_id TEXT DEFAULT ''`);
await query(`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS consignee_name TEXT DEFAULT ''`);
await query(`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS principal_id TEXT DEFAULT ''`);
await query(`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS principal_name TEXT DEFAULT ''`);
await query(`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS notify_id TEXT DEFAULT ''`);
await query(`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS notify_name TEXT DEFAULT ''`);
await query(`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS declared_value REAL DEFAULT NULL`);
await query(`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS declared_value_currency TEXT DEFAULT 'USD'`);
await query(`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS freight_terms TEXT DEFAULT 'Prepaid'`);
await query(`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS source_opportunity_id TEXT DEFAULT ''`);
// The reverse pointer completing the Opportunity->Quote->Shipment chain — quotes.converted_
// shipment_id already points forward; nothing on shipments pointed back until this.
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS source_quote_id TEXT DEFAULT ''`);

// Multi-Carrier Integration Framework — DCSA Standard (Epic TKT-KG4E49, direct request) — every
// carrier booking today only ever gets answered by Test Tools' own manual simulator; this column
// holds DCSA's own tracking reference for a still-unconfirmed booking (returned immediately in
// the 202 Accepted response, distinct from booking_ref/carrierBookingReference which DCSA only
// assigns once CONFIRMED) — the correlation key routes/carrier-webhooks.js looks up by, since an
// inbound carrier webhook only ever carries an integration id, not a shipment id.
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS carrier_booking_request_reference TEXT DEFAULT ''`);
// DCSA booking state as last reported by the carrier (TKT-KG4E49, 2026-10-09): JSON of
// { bookingStatus, amendedBookingStatus, bookingCancellationStatus } from a notification or a
// poll, so a repeated callback or an unchanged poll records nothing; carrier_state_at = when it
// was last heard (the polling sweep skips bookings heard from recently); events_synced_at = the
// last Track & Trace pull.
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS carrier_state TEXT DEFAULT ''`);
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS carrier_state_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS events_synced_at TEXT DEFAULT NULL`);
// The Kanban task open for the export side on this booking (2026-11-24, the gap review's L1/L2, TKT-TKU0KA/TKT-EWWKTC):
// JSON { type, sourceId } of the ops ticket raised when the carrier asks for an update/amendment or changes the confirmed
// booking; '' when none is open. Closed when someone acts (an update sent, the carrier's version accepted) or the carrier
// moves on (routes/edi.js carrierTasks).
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS carrier_task TEXT NOT NULL DEFAULT ''`);
// What changed on the shipment since the request the carrier holds was sent (2026-11-24, the gap review's L3, TKT-KZ33D6):
// JSON { checkedAt, sentAt, areas: [{ area, sent?, now? }], blockedBy: [] } from routes/edi.js bookingDrift; '' = not checked.
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS drift TEXT NOT NULL DEFAULT ''`);
// The TEU the carrier confirmed when it confirmed fewer containers than asked (2026-11-25, the gap review's L4, option A):
// a Confirmed booking counts no more than this in space; NULL = it confirmed everything (lib/carrier-confirmation.js
// partialConfirmation). Written with carrier_confirmation.
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS confirmed_teu REAL DEFAULT NULL`);
// What the "changed since sent" check compares with for a request sent by an earlier version of the message (2026-11-25,
// routes/edi.js REQUEST_FORMAT): JSON { messageId, format, at, body }, the request as built at the first check; '' = none.
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS drift_baseline TEXT NOT NULL DEFAULT ''`);
// The time of the newest carrier notification applied (its CloudEvent `time`, 2026-12-01): an older one delivered late is ignored,
// instead of putting the booking back in a state the carrier has left (found by tests/dcsa-booking-states.test.js).
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS carrier_event_time TEXT NOT NULL DEFAULT ''`);
// Booking by e-mail (2026-12-23, §8.77): a carrier with no DCSA connection is booked by e-mail. channel '' = DCSA, 'email' = e-mailed
// to emailed_to (the booking agent's Bookings desk, or the address the person typed: the shipment's own from then on), Cc emailed_cc.
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS emailed_to TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE carrier_bookings ADD COLUMN IF NOT EXISTS emailed_cc TEXT NOT NULL DEFAULT ''`);
// The carrier's routing reference of a sailing picked from its Commercial Schedules (F2, 2026-11-25): sent as the booking's
// routingReference. '' = none (a sailing typed, generated or from a carrier without Commercial Schedules).
await query(`ALTER TABLE shipment_schedules ADD COLUMN IF NOT EXISTS routing_reference TEXT NOT NULL DEFAULT ''`);
// Who is at the carrier's door when it isn't the shipper or the consignee (2026-11-25, the user's P2 option A: "Pick up at" on a
// Carrier's Haulage Pick-up leg from a Door, "Deliver at" on a Delivery leg to one): a customer profile whose address and contact
// the booking sends for that door. '' = the shipper (pick-up) or the consignee (delivery).
for (const col of ["pol_customer_id", "pol_customer_name", "pod_customer_id", "pod_customer_name"])
  await query(`ALTER TABLE shipment_legs ADD COLUMN IF NOT EXISTS ${col} TEXT NOT NULL DEFAULT ''`);
// A container event that came from the carrier's Track & Trace carries the carrier's eventID, so
// a re-pull never records it twice ('' = recorded by hand).
await query(`ALTER TABLE container_events ADD COLUMN IF NOT EXISTS carrier_event_id TEXT DEFAULT ''`);

// Shipment History tab showed a raw surrogate key ("USR-XXXXXX") instead of a real name (direct
// bug report) — every logEvent() call site across routes/shipments.js, routes/shipment-ops.js,
// and routes/quotes.js was passing req.user?.id as the trailing actorId argument instead of
// req.user?.name || req.user?.email, unlike every sibling "who did this" field in this codebase
// (container_events.recorded_by, carrier_bookings.requested_by/confirmed_by/cancelled_by), all of
// which already store a resolved display name, never an id. Called-site fix is prospective only
// (new events already log names/emails correctly) — this one-time, idempotent backfill resolves
// every EXISTING shipment_events.actor value that still matches a real users.id to that user's
// current name (or email, if name is blank), so history already on screen right now is corrected
// too, not just events going forward. Safe to re-run on every boot: once a row's actor no longer
// equals a users.id (either already a name, or 'system'), the WHERE clause no longer matches it.
await query(`
  UPDATE shipment_events SET actor = COALESCE(NULLIF(u.name, ''), u.email)
  FROM users u WHERE shipment_events.actor = u.id
`);

// Space Configuration & Allocation Consumption spec (2026-09, direct "fix all items" request) —
// gap #7: coverage_scope was written and mapped but never read by any matching/overlap logic
// (and PUT /api/allocations/:id already silently dropped it on every edit), with no spec for
// what a non-'STRICT' value would ever mean. Removed rather than inventing unspecified semantics.
await query(`ALTER TABLE allocations DROP COLUMN IF EXISTS coverage_scope`);

// Gap #3: neither shipments.allocation_id -> allocations.id nor allocations.contract_id ->
// contracts.id was a real, DB-enforced foreign key — the first already caused one real shipped
// bug (an allocation delete silently "succeeding" while a shipment still pointed at it, now
// hand-guarded in routes/allocations.js; this closes the gap at the data layer too). Both columns
// default to '' (empty string), not NULL, and Postgres only exempts actual NULL from FK
// validation — so the sentinel is normalized to NULL first (same null-backfill-not-delete idiom
// as container_packages.pack_type_id above: "no allocation"/"no contract" is a valid, existing
// state, not something to lose data over), then any already-dangling non-empty reference is
// nulled out too, before the constraint is added with the same idempotency guard this file uses
// everywhere (ADD CONSTRAINT has no native IF NOT EXISTS).
await query(`UPDATE shipments SET allocation_id = NULL WHERE allocation_id = ''`);
await query(`
  UPDATE shipments SET allocation_id = NULL
  WHERE allocation_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM allocations a WHERE a.id = shipments.allocation_id)
`);
// The column's own DEFAULT was still '' from the original CREATE TABLE (changing the CREATE
// TABLE string above only affects a brand-new database) — any INSERT that omits allocation_id
// entirely (e.g. routes/quotes.js's quote-to-shipment conversion, which never listed this column
// at all) fell back to '' and violated the new FK on every such insert. Found live via the full
// test suite, not just reasoned about — this ALTER makes existing databases match the fixed
// CREATE TABLE default.
await query(`ALTER TABLE shipments ALTER COLUMN allocation_id SET DEFAULT NULL`);
const [{ exists: shipmentAllocationFkExists }] = await query(`
  SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shipments_allocation_id_fkey') AS exists
`);
if (!shipmentAllocationFkExists) {
  await query(`ALTER TABLE shipments ADD CONSTRAINT shipments_allocation_id_fkey FOREIGN KEY (allocation_id) REFERENCES allocations(id)`);
  console.log("  ✔ shipments.allocation_id now protected against a dangling allocation reference");
}

await query(`UPDATE allocations SET contract_id = NULL WHERE contract_id = ''`);
// Same existing-database DEFAULT fix as shipments.allocation_id above — contractId is required
// at the API layer today, but the column default itself was still '' from the original CREATE
// TABLE, a latent trap for any future insert path that omits it.
await query(`ALTER TABLE allocations ALTER COLUMN contract_id SET DEFAULT NULL`);
// 2026-09-11 — a real FK here (added earlier this same pass, and the dangling-reference backfill
// that went with it) turned out to be flatly incompatible with contract_source='remote': an
// allocation legitimately created while the toggle points at the standalone Contract Management
// Service has a contractId that only ever exists in THAT service's own database, never in this
// table's local `contracts` — so the FK rejected every single one of them, and the backfill would
// have silently nulled out every existing remote-mode allocation's contract link. Caught live by
// tests/contract-service-toggle.test.js in CI, not reasoned about in advance. Dropped in favor of
// a mode-aware existence check at the app level (routes/allocations.js's contractExists()) that
// checks the local table in 'local' mode and calls the contract service in 'remote' mode — the
// same split /api/allocations/match's own contractLegsFor() already uses for exactly this reason.
const [{ exists: allocationContractFkExists }] = await query(`
  SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'allocations_contract_id_fkey') AS exists
`);
if (allocationContractFkExists) {
  await query(`ALTER TABLE allocations DROP CONSTRAINT allocations_contract_id_fkey`);
  console.log("  ✔ allocations.contract_id FK removed (incompatible with contract_source='remote')");
}

// User Management / Access-Scoping Redesign (2026-09-12) — Quotes/Opportunities had ZERO access
// scoping until now (any authenticated user, any role, saw every quote/opportunity company-wide).
// office_id matches shipments.emo_office_id/imo_office_id's own convention exactly: bare TEXT
// DEFAULT NULL, no FK — this codebase hand-guards these instead (see routes/offices.js's DELETE
// route) rather than adding a constraint, same reasoning as those columns.
await query(`ALTER TABLE quotes ADD COLUMN IF NOT EXISTS office_id TEXT DEFAULT NULL`);
await query(`ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS office_id TEXT DEFAULT NULL`);
await query(`CREATE INDEX IF NOT EXISTS idx_quotes_office ON quotes(office_id)`);
await query(`CREATE INDEX IF NOT EXISTS idx_opportunities_office ON opportunities(office_id)`);

// excluded: a Branch/Country office-visibility grant (item_type 'branch_office'/'country_office',
// server.js's resolveEffectiveOfficeIds) can be carved back with a narrower exclusion row of the
// same item_type/value rather than needing to be un-granted and re-enumerated. trade_lane/pol/
// country rows are unaffected (always excluded=FALSE, never read for those types).
await query(`ALTER TABLE user_scope_items ADD COLUMN IF NOT EXISTS excluded BOOLEAN NOT NULL DEFAULT FALSE`);

// One-time, idempotent backfill for quotes/opportunities created before office_id existed.
// created_by stores a display-name-or-email string (routes/quotes.js's INSERT uses req.user?.name
// || req.user?.email), not users.id, so this is a best-effort match against that string.
//
// 2026-09-12 QA finding: the original version of this backfill (join only on uo.is_default=TRUE)
// matched almost nothing against real data — essentially none of this app's real user accounts
// have ever had a default office marked, so live-verified counts were 0/150 quotes and 5/33
// opportunities backfilled. Widened to prefer a user's marked default but fall back to their
// EARLIEST-assigned office (uo.created_at ASC) when no default exists — a guess about which
// office a historical record belonged to, but a much better one than leaving the row permanently
// unscoped with no admin-facing way to even find it. The inner DISTINCT ON (u.id) picks each
// user's one best office; the outer DISTINCT ON (actor_key) keeps the match deterministic if two
// different users ever shared a display name (arbitrarily picks one rather than erroring — same
// protection the original version already had, just applied after the new per-user selection).
// A row whose created_by matches no real user at all still stays NULL, the same "unscoped but
// admin/operator/allOffices still see it" convention shipments' own blank emo/imo columns already
// use. Guarded by `office_id IS NULL` so it's safe to re-run on every boot and never clobbers a
// value an admin has since set by hand.
await query(`
  UPDATE quotes SET office_id = sub.office_id FROM (
    SELECT DISTINCT ON (actor_key) actor_key, office_id FROM (
      SELECT DISTINCT ON (u.id) COALESCE(NULLIF(u.email,''), u.name) AS actor_key, uo.office_id
      FROM users u JOIN user_offices uo ON uo.user_id = u.id
      ORDER BY u.id, uo.is_default DESC, uo.created_at ASC
    ) per_user
  ) sub
  WHERE quotes.office_id IS NULL AND quotes.created_by <> '' AND quotes.created_by = sub.actor_key
`);
await query(`
  UPDATE opportunities SET office_id = sub.office_id FROM (
    SELECT DISTINCT ON (actor_key) actor_key, office_id FROM (
      SELECT DISTINCT ON (u.id) COALESCE(NULLIF(u.email,''), u.name) AS actor_key, uo.office_id
      FROM users u JOIN user_offices uo ON uo.user_id = u.id
      ORDER BY u.id, uo.is_default DESC, uo.created_at ASC
    ) per_user
  ) sub
  WHERE opportunities.office_id IS NULL AND opportunities.created_by <> '' AND opportunities.created_by = sub.actor_key
`);

// Loop Codes rotation editor now splits a loop's ports into two independently-ordered
// Eastbound/Westbound columns (combined-edit-modal redesign, 2026-09-18) — the same port can
// legitimately appear in both (a shared turn/hub port called on both legs), so this is a plain
// per-row tag, not a partition key. Existing rows predate the concept and default to 'EB' so
// today's single-list rotations keep rendering (all in one column) until re-organized; the
// combined sequence_order ordering (EB rows first, then WB) is unchanged, so no other consumer
// of loop_code_ports (LoopMapExplorerPage, scheduleLoop.js) needs to change.
await query(`ALTER TABLE loop_code_ports ADD COLUMN IF NOT EXISTS direction TEXT NOT NULL DEFAULT 'EB'`);

// FX Revaluation (2026-09-27) — Mark as Paid has always recorded paid_amount already
// pre-converted to USD (docAmountUsd's own unit), never what the customer actually paid in the
// invoice's own currency or the rate on the day they paid — so there was no data to compute a
// REAL realized FX gain/loss from. These 3 columns are purely additive and optional: left blank,
// Mark as Paid behaves byte-identical to before. Filled in, paid_amount_original (the real
// foreign-currency amount received) and paid_exchange_rate (that day's rate) let the FX
// Revaluation report compute realized gain/loss = paid_amount - (paid_amount_original *
// paid_exchange_rate) — the same rate-times-amount idiom shipment_cost_lines already uses.
await query(`ALTER TABLE shipment_documents ADD COLUMN IF NOT EXISTS paid_amount_original REAL DEFAULT NULL`);
await query(`ALTER TABLE shipment_documents ADD COLUMN IF NOT EXISTS paid_currency TEXT DEFAULT ''`);
await query(`ALTER TABLE shipment_documents ADD COLUMN IF NOT EXISTS paid_exchange_rate REAL DEFAULT NULL`);

// GL Export (2026-09-27) — marks which confirmed invoices/posted cost lines have already been
// included in a generated journal-entry export, so re-running a date range never double-exports
// the same item. A plain TEXT batch id (no FK) mirrors shipment_documents.related_doc_id's own
// established soft-reference idiom — an export batch being deleted should never cascade into
// silently un-exporting real financial history.
await query(`ALTER TABLE shipment_documents ADD COLUMN IF NOT EXISTS gl_exported_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE shipment_documents ADD COLUMN IF NOT EXISTS gl_export_batch_id TEXT DEFAULT NULL`);
await query(`ALTER TABLE shipment_cost_lines ADD COLUMN IF NOT EXISTS gl_exported_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE shipment_cost_lines ADD COLUMN IF NOT EXISTS gl_export_batch_id TEXT DEFAULT NULL`);

// Tax handling (2026-09-29) — a branch already IS CargoDesk's legal-entity boundary (see the
// Multi-Entity Accounting entity_id resolution, routes/finance.js), so its own VAT/tax
// registration number lives here rather than on a global setting — an invoice prints whichever
// branch's number owns the issuing (EMO) office. Deliberately NO matching column on customers:
// the customer side of a valid tax invoice already has a richer home in customer_identifiers
// (id_type 'VAT', per-country, with is_primary) — a second column would just drift from it.
await query(`ALTER TABLE branches ADD COLUMN IF NOT EXISTS tax_registration_number TEXT DEFAULT ''`);
// Reverse-charge self-assessment (TKT-MQAXQX, decided 2026-09-30): the buyer — always one of our own
// legal entities — accounts for the VAT on a reverse-charged purchase at its own standard rate. One
// rate per entity; NULL = not set, and such purchases stay base-only in the VAT report.
await query(`ALTER TABLE branches ADD COLUMN IF NOT EXISTS standard_vat_rate REAL DEFAULT NULL`);
// 'standard' | 'zero_rated' | 'reverse_charge' | 'exempt' — distinct from a plain 0% rate,
// which this codebase already had (vat_rate) but couldn't tell apart from "genuinely not taxed
// at all" for VAT-liability reporting purposes; a zero-rated supply still counts as taxable
// turnover at 0%, an exempt one doesn't, and a reverse-charged one shifts the liability to the
// recipient — three legally distinct outcomes a bare "rate" can't express. Applies to both BUY
// and SELL (a purchase can be reverse-charged too, e.g. import VAT self-assessment).
await query(`ALTER TABLE shipment_cost_lines ADD COLUMN IF NOT EXISTS vat_treatment TEXT NOT NULL DEFAULT 'standard'`);
// How the space configuration was picked in the contract picker: 'suggested' (steered there by the
// same-contract suggestion), 'direct', 'overbooked' (booked onto a full one anyway); '' = not recorded.
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS space_selection TEXT DEFAULT ''`);

// Space configurations pick routing LINES of their contract (2026-09-30, approved mockup
// https://claude.ai/artifact/MDkX8f7EEG3TNVquYeor3h): one or more lines share the configuration's
// TEU, optionally narrowed to one loop, one customer (the principal) and one commodity. Two
// configurations clash only when they share a routing line with the same loop, customer and
// commodity in overlapping periods. allocation_routings.routing_id is a soft reference — in
// contract_source=remote the routing lives in the Contract Management Service's database.
await query(`ALTER TABLE allocations ADD COLUMN IF NOT EXISTS loop_code TEXT DEFAULT ''`);
await query(`ALTER TABLE allocations ADD COLUMN IF NOT EXISTS customer_id TEXT DEFAULT ''`);
await query(`ALTER TABLE allocations ADD COLUMN IF NOT EXISTS customer_name TEXT DEFAULT ''`);
await query(`ALTER TABLE allocations ADD COLUMN IF NOT EXISTS commodity_code TEXT DEFAULT ''`);
await query(`CREATE TABLE IF NOT EXISTS allocation_routings (
  allocation_id TEXT NOT NULL REFERENCES allocations(id) ON DELETE CASCADE,
  routing_id    TEXT NOT NULL,
  PRIMARY KEY (allocation_id, routing_id)
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_allocation_routings_routing ON allocation_routings(routing_id)`);
// Weekly space (Epic TKT-KFGL81, Story 1, 2026-10-21): 'period' = allocated_teu for the whole period
// (every configuration until now), 'week' = allocated_teu every ISO week of the period, nothing
// carried over; a shipment counts in its ETD's week (lib/iso-week.js).
await query(`ALTER TABLE allocations ADD COLUMN IF NOT EXISTS space_basis TEXT NOT NULL DEFAULT 'period'`);

// HS Codes MDM registry (2026-09-18) — a distinct classification system from `commodities`
// (that table is CargoDesk's own internal cargo-grade/handling classification, e.g. "Food Grade",
// unrelated to customs tariff classification). hs_chapter is the 2-digit international HS chapter
// prefix, deliberately the same shape as duty_rate_chapters.hs_chapter so the two registries can
// be cross-referenced (an HS code's chapter looked up against duty_rate_chapters for its
// illustrative duty %) without a formal FK — duty_rate_chapters rows aren't guaranteed to exist
// for every chapter. Seeded from data/hs-codes.json via scripts/import-mdm-data.js, same pattern
// as commodities/carriers/vessels.
await query(`CREATE TABLE IF NOT EXISTS hs_codes (
  code         TEXT PRIMARY KEY,
  description  TEXT NOT NULL,
  hs_chapter   TEXT NOT NULL,
  chapter_name TEXT NOT NULL DEFAULT '',
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_hs_codes_desc ON hs_codes(description)`);
await query(`CREATE INDEX IF NOT EXISTS idx_hs_codes_chapter ON hs_codes(hs_chapter)`);

// Office-Side Permissions Epic (TKT-Z0LB0W), Phase 1 — classifies a cost/invoice line's own
// charge_code as Export- or Import-owned, so Phase 2 can hide an Export line from Import users
// and vice versa. Deliberately its own table, NOT a column on charge_code_definitions: that
// table is a narrow, distinct feature (TKT-OK5H34's admin-maintained AUTO-INJECTED sell-charge
// registry) that most real charge codes never pass through. The actual charge_code text stored
// on shipment_cost_lines/carrier_invoice_lines comes from one of three places — a manually-typed
// free string (routes/shipment-ops.js's cost-line routes validate nothing but type/amount),
// SERVICE_CODE_MAP's resolved label (server.js, e.g. "Origin THC"), or occasionally a
// charge_code_definitions row's own code — none of which is an FK-enforced closed set. Keying
// this table by the charge_code STRING ITSELF (not a foreign key to any one of those three
// sources) is the only way to classify all of them uniformly. A charge_code with no row here is
// simply not yet classified — Phase 2's policy for that case is "shared" (visible to both
// sides), never an accidental hide, so an admin typing a brand-new one-off charge doesn't
// silently vanish for half the company before anyone classifies it.
await query(`CREATE TABLE IF NOT EXISTS charge_code_sides (
  charge_code TEXT PRIMARY KEY,
  side        TEXT NOT NULL,
  created_at  TEXT NOT NULL
)`);

// The Charge Codes list (K1, 2026-12-08; Master Data → Finance → Charge Codes, lib/charge-codes.js): the one list every cost
// line, Charge Default, GL mapping, contract rate, quote line and carrier charge names its charge from. A cost line stores
// the NAME (shipment_cost_lines.charge_code, as before); a name that isn't one of these is flagged on its line until someone
// picks one. code: the short code (OF); name: what lines carry (Ocean Freight), unique ignoring case; sides: both | BUY |
// SELL (which lines a person may pick it for); grp: a grouping for the page; aliases: JSON list of other codes and old names
// (a carrier's OF, OCF; OFR) — mapped to the name on automatic paths, refused with the name to use when a person types one;
// retired_at: no new lines, existing ones stay valid. Seeded once on an empty table (lib/charge-codes.js seed).
await query(`CREATE TABLE IF NOT EXISTS charge_codes (
  code        TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  sides       TEXT NOT NULL DEFAULT 'both',
  grp         TEXT NOT NULL DEFAULT '',
  aliases     TEXT NOT NULL DEFAULT '[]',
  retired_at  TEXT DEFAULT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT DEFAULT NULL,
  updated_by  TEXT NOT NULL DEFAULT ''
)`);
await query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_charge_codes_name ON charge_codes (LOWER(name))`);

// GL Export (2026-09-27) — a configurable Charge Code + Type (BUY/SELL) -> GL account mapping,
// so the export engine (lib/gl-export.js) never has to guess which account a charge posts to.
// Keyed the same way charge_code_sides is (the charge_code STRING itself, not an FK into any one
// of the several places that string can come from) for the identical reason — none of those
// sources is a closed, FK-enforceable set. UNIQUE(charge_code, type) since Ocean Freight/BUY and
// Ocean Freight/SELL are genuinely different accounts (cost vs. revenue). The 3 standing control
// accounts (AR, AP, and the "unmapped" suspense account a charge code with no row here falls
// into) live in app_settings instead of a table — 3 fixed keys don't earn a whole extra table.
await query(`CREATE TABLE IF NOT EXISTS gl_account_mappings (
  id              TEXT PRIMARY KEY,
  charge_code     TEXT NOT NULL,
  type            TEXT NOT NULL,
  gl_account_code TEXT NOT NULL DEFAULT '',
  gl_account_name TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL,
  updated_at      TEXT DEFAULT NULL,
  UNIQUE(charge_code, type)
)`);

// One row per completed GL export run — audit trail + the reference an accountant can quote back
// ("what was in batch GLB-4F2A91") if a question comes up later. Rows are never deleted; a
// re-export of the same date range is a brand-new batch, not an overwrite.
await query(`CREATE TABLE IF NOT EXISTS gl_export_batches (
  id              TEXT PRIMARY KEY,
  date_from       TEXT NOT NULL,
  date_to         TEXT NOT NULL,
  row_count       INTEGER NOT NULL DEFAULT 0,
  total_debit     REAL NOT NULL DEFAULT 0,
  total_credit    REAL NOT NULL DEFAULT 0,
  unmapped_count  INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL,
  created_by      TEXT DEFAULT ''
)`);

// Consolidated/Statement Billing (2026-09-27) — one billing document spanning several shipments
// for the same customer, alongside (not replacing) the existing per-shipment FR01/FR02 flow. No
// existing document model fit: shipment_documents is hard-FK'd to one shipment_id, and
// customers.id has no single-column linkage on shipments at all (principal_id/consignee_id are
// the two, both plain TEXT — see computeArExposure's own `WHERE principal_id=$1 OR
// consignee_id=$1` for the established way to resolve "this customer's shipments"). Carries its
// own filename/stored_name/size_bytes rather than reusing shipment_documents, for the same
// single-shipment-FK reason. customer_id is plain TEXT, no FK — matches shipments.principal_id's
// own established convention of never letting a financial-record snapshot block a customer edit.
await query(`CREATE TABLE IF NOT EXISTS customer_statements (
  id             TEXT PRIMARY KEY,
  customer_id    TEXT NOT NULL,
  customer_name  TEXT DEFAULT '',
  date_from      TEXT NOT NULL,
  date_to        TEXT NOT NULL,
  currency       TEXT NOT NULL DEFAULT 'USD',
  status         TEXT NOT NULL DEFAULT 'draft',
  total_amount   REAL NOT NULL DEFAULT 0,
  filename       TEXT DEFAULT '',
  stored_name    TEXT DEFAULT '',
  size_bytes     INTEGER DEFAULT 0,
  paid_at        TEXT DEFAULT NULL,
  paid_amount    REAL DEFAULT NULL,
  created_at     TEXT NOT NULL,
  created_by     TEXT DEFAULT '',
  confirmed_at   TEXT DEFAULT NULL,
  confirmed_by   TEXT DEFAULT '',
  voided_at      TEXT DEFAULT NULL,
  voided_by      TEXT DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_customer_statements_customer ON customer_statements(customer_id)`);

// Snapshot rows, not a live join — cost_line_id/shipment_id are plain TEXT (no FK), same
// soft-reference idiom as shipment_documents.source_cost_line_ids, so a later container/shipment
// edit can never retroactively change what an already-generated statement says it billed.
await query(`CREATE TABLE IF NOT EXISTS customer_statement_lines (
  id            TEXT PRIMARY KEY,
  statement_id  TEXT NOT NULL REFERENCES customer_statements(id) ON DELETE CASCADE,
  shipment_id   TEXT NOT NULL,
  cost_line_id  TEXT NOT NULL,
  charge_code   TEXT DEFAULT '',
  description   TEXT DEFAULT '',
  amount        REAL NOT NULL DEFAULT 0,
  currency      TEXT NOT NULL DEFAULT 'USD',
  sort_order    INTEGER DEFAULT 0
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_customer_statement_lines_statement ON customer_statement_lines(statement_id)`);

// Statements carry VAT (TKT-1E55AR, 2026-09-30). A statement is issued by one legal entity (the
// lines' shipments' branch, same rule as the VAT report), and each line snapshots its charge's VAT
// like it snapshots the amount. total_amount stays the net figure it always was; vat_amount and
// gross_amount (what the customer owes) sit beside it. A statement generated before this has no
// VAT on its document, so its gross is its net.
await query(`ALTER TABLE customer_statements ADD COLUMN IF NOT EXISTS entity_id TEXT DEFAULT ''`);
await query(`ALTER TABLE customer_statements ADD COLUMN IF NOT EXISTS entity_name TEXT DEFAULT ''`);
await query(`ALTER TABLE customer_statements ADD COLUMN IF NOT EXISTS vat_amount REAL NOT NULL DEFAULT 0`);
await query(`ALTER TABLE customer_statements ADD COLUMN IF NOT EXISTS gross_amount REAL DEFAULT NULL`);
await query(`UPDATE customer_statements SET gross_amount = total_amount WHERE gross_amount IS NULL`);
await query(`ALTER TABLE customer_statement_lines ADD COLUMN IF NOT EXISTS vat_rate REAL NOT NULL DEFAULT 0`);
await query(`ALTER TABLE customer_statement_lines ADD COLUMN IF NOT EXISTS vat_treatment TEXT NOT NULL DEFAULT 'standard'`);
await query(`ALTER TABLE customer_statement_lines ADD COLUMN IF NOT EXISTS vat_amount REAL NOT NULL DEFAULT 0`);
// Statement revenue in GL Export and FX Revaluation (TKT-02776W): the export stamp (same pair
// shipment_documents carries), and what was actually received in the statement's own currency (the
// same optional trio Mark as Paid records on an invoice).
await query(`ALTER TABLE customer_statements ADD COLUMN IF NOT EXISTS gl_exported_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE customer_statements ADD COLUMN IF NOT EXISTS gl_export_batch_id TEXT DEFAULT NULL`);
await query(`ALTER TABLE customer_statements ADD COLUMN IF NOT EXISTS paid_amount_original REAL DEFAULT NULL`);
await query(`ALTER TABLE customer_statements ADD COLUMN IF NOT EXISTS paid_currency TEXT DEFAULT NULL`);
await query(`ALTER TABLE customer_statements ADD COLUMN IF NOT EXISTS paid_exchange_rate REAL DEFAULT NULL`);
// Statements are chased like invoices (decided 2026-10-09, TKT-IRH7WX): an owner who gets the
// collections alert (whoever confirmed it, as for invoices), and the same reminder / alert /
// escalation timestamps shipment_documents carries.
await query(`ALTER TABLE customer_statements ADD COLUMN IF NOT EXISTS owner_id TEXT DEFAULT ''`);
await query(`ALTER TABLE customer_statements ADD COLUMN IF NOT EXISTS last_reminder_sent_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE customer_statements ADD COLUMN IF NOT EXISTS collections_alerted_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE customer_statements ADD COLUMN IF NOT EXISTS collections_escalated_at TEXT DEFAULT NULL`);
// Statements confirmed before owners existed: the confirming user, matched by the name/email
// confirmed_by recorded. Idempotent — only fills an empty owner.
await query(`UPDATE customer_statements cs SET owner_id = u.id FROM users u
  WHERE COALESCE(cs.owner_id, '') = '' AND cs.confirmed_by <> '' AND (u.name = cs.confirmed_by OR u.email = cs.confirmed_by)`);

// A submitted customs / security filing can be cancelled (2026-10-09): a shipment can only be
// cancelled once its submitted filings are, so the filing records who cancelled it, when and why.
await query(`ALTER TABLE customs_filings ADD COLUMN IF NOT EXISTS cancelled_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE customs_filings ADD COLUMN IF NOT EXISTS cancelled_by TEXT DEFAULT ''`);
await query(`ALTER TABLE customs_filings ADD COLUMN IF NOT EXISTS cancel_reason TEXT DEFAULT ''`);

// Built-in DCSA carrier simulator (DCSA-everywhere phase 1, TKT-IVI7FM; lib/dcsa-simulator): the carrier's
// own side of each booking it plays — its DCSA states, its booking number, the latest request it accepted
// and the feedback it gave. Keyed by the carrierBookingRequestReference it issued (SIM-…).
await query(`CREATE TABLE IF NOT EXISTS dcsa_sim_bookings (
  request_ref                 TEXT PRIMARY KEY,
  carrier_code                TEXT NOT NULL DEFAULT '',
  carrier_booking_ref         TEXT NOT NULL DEFAULT '',
  booking_status              TEXT NOT NULL,
  amended_booking_status      TEXT NOT NULL DEFAULT '',
  booking_cancellation_status TEXT NOT NULL DEFAULT '',
  request_json                TEXT NOT NULL DEFAULT '{}',
  feedbacks_json              TEXT NOT NULL DEFAULT '[]',
  created_at                  TEXT NOT NULL,
  updated_at                  TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_dcsa_sim_bookings_carrier_ref ON dcsa_sim_bookings(carrier_booking_ref)`);
// What the simulated carrier confirmed (confirmedEquipments, transportPlan, shipmentCutOffTimes; Epic TKT-ASIYFL).
await query(`ALTER TABLE dcsa_sim_bookings ADD COLUMN IF NOT EXISTS confirmed_json TEXT NOT NULL DEFAULT ''`);
// The booking as it stood before an amendment the shipper sent (2026-11-24, L5): withdrawing the amendment
// (AMENDMENT_CANCELLED) puts it back, as declining one keeps it.
await query(`ALTER TABLE dcsa_sim_bookings ADD COLUMN IF NOT EXISTS prev_request_json TEXT NOT NULL DEFAULT ''`);
// The demo carrier's spot offers (lib/dcsa-simulator/spot-desk.js, SPOT rates phase 2): kept two days,
// so taking one and the booking that quotes it read back what the carrier priced.
await query(`CREATE TABLE IF NOT EXISTS dcsa_sim_spot_offers (
  id           TEXT PRIMARY KEY,
  carrier_code TEXT NOT NULL,
  offer_json   TEXT NOT NULL,
  valid_until  TEXT DEFAULT '',
  created_at   TEXT NOT NULL
)`);

// ─── House Bill of Lading as a DCSA transport document (Epic TKT-C7EBU3, ARCHITECTURE.md §8.40) ───
// One row per House B/L version (the Master joins in DCSA Phase 4), in DCSA eBL 3.0 vocabulary:
// status = TRANSPORT_DOCUMENT_STATUS (lib/dcsa/codes.js), type_code BOL|SWB. BL01 PDFs point at
// it through document_id; `payload` is the DCSA TransportDocument as issued, checked against the
// vendored spec (payload_errors empty = valid). Released is CargoDesk's own fact after the
// surrender for delivery: DCSA's states stop at the surrender.
await query(`CREATE TABLE IF NOT EXISTS transport_documents (
  id                         TEXT PRIMARY KEY,
  shipment_id                TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  role                       TEXT NOT NULL DEFAULT 'HOUSE',
  reference                  TEXT NOT NULL DEFAULT '',
  version                    INTEGER NOT NULL DEFAULT 1,
  supersedes_id              TEXT DEFAULT NULL,
  status                     TEXT NOT NULL DEFAULT 'DRAFT',
  type_code                  TEXT NOT NULL DEFAULT 'BOL',
  release_type               TEXT NOT NULL DEFAULT '',
  is_electronic              BOOLEAN NOT NULL DEFAULT FALSE,
  is_to_order                BOOLEAN NOT NULL DEFAULT FALSE,
  is_shipped_on_board_type   BOOLEAN NOT NULL DEFAULT TRUE,
  shipped_on_board_date      TEXT DEFAULT NULL,
  on_board_source            TEXT NOT NULL DEFAULT '',
  received_for_shipment_date TEXT DEFAULT NULL,
  issue_date                 TEXT DEFAULT NULL,
  place_of_issue             TEXT NOT NULL DEFAULT '',
  issuing_office_id          TEXT DEFAULT NULL,
  document_id                TEXT DEFAULT NULL,
  payload                    TEXT DEFAULT NULL,
  payload_errors             TEXT NOT NULL DEFAULT '',
  issued_at                  TEXT DEFAULT NULL,
  issued_by                  TEXT NOT NULL DEFAULT '',
  surrendered_at             TEXT DEFAULT NULL,
  surrendered_by             TEXT NOT NULL DEFAULT '',
  surrender_kind             TEXT NOT NULL DEFAULT '',
  released_at                TEXT DEFAULT NULL,
  released_by                TEXT NOT NULL DEFAULT '',
  release_override_reason    TEXT NOT NULL DEFAULT '',
  voided_at                  TEXT DEFAULT NULL,
  voided_by                  TEXT NOT NULL DEFAULT '',
  void_reason                TEXT NOT NULL DEFAULT '',
  ebl_platform               TEXT NOT NULL DEFAULT '',
  ebl_issue_to               TEXT DEFAULT NULL,
  ebl_issuance_status        TEXT NOT NULL DEFAULT '',
  ebl_issuance_reason        TEXT NOT NULL DEFAULT '',
  ebl_requested_at           TEXT DEFAULT NULL,
  ebl_responded_at           TEXT DEFAULT NULL,
  migrated_from_document_id  TEXT DEFAULT NULL,
  legacy_document_status     TEXT DEFAULT NULL,
  created_at                 TEXT NOT NULL,
  updated_at                 TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_transport_documents_shipment ON transport_documents(shipment_id)`);
await query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_transport_documents_migrated
  ON transport_documents(migrated_from_document_id) WHERE migrated_from_document_id IS NOT NULL`);
// One live House B/L per shipment (issued or in a surrender) and one House draft.
await query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_transport_documents_one_live_house
  ON transport_documents(shipment_id) WHERE role='HOUSE' AND status IN ('ISSUED','PENDING_SURRENDER_FOR_DELIVERY','SURRENDERED_FOR_DELIVERY','PENDING_SURRENDER_FOR_AMENDMENT')`);
await query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_transport_documents_one_house_draft
  ON transport_documents(shipment_id) WHERE role='HOUSE' AND status='DRAFT'`);
// The carrier's Master B/L (role 'MASTER', DCSA-everywhere phase 4, 2026-10-28; routes/master-bl.js): the
// carrier's own reference and status, the instructions it was drafted from, its feedback, how often it was
// drafted (each draft is reviewed), and who approved it.
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS carrier_code TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS shipping_instructions_reference TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS amended_status TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS carrier_feedback TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS is_mock BOOLEAN NOT NULL DEFAULT FALSE`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS carrier_state_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS draft_count INTEGER NOT NULL DEFAULT 0`);
// House B/L terms and conditions (2026-11-10, lib/bl-terms.js): per legal entity (branch_id NULL = the organisation
// default) and language, one row per version (a PDF for print, the text for the eBL). An office picks the terms its
// House B/Ls start with; a House B/L keeps the version it printed (terms_id).
await query(`CREATE TABLE IF NOT EXISTS bl_terms (
  id              TEXT PRIMARY KEY,
  branch_id       TEXT DEFAULT NULL,
  language        TEXT NOT NULL,
  version         INTEGER NOT NULL,
  title           TEXT NOT NULL DEFAULT '',
  text            TEXT NOT NULL,
  pdf_stored_name TEXT DEFAULT NULL,
  pdf_filename    TEXT DEFAULT NULL,
  pdf_pages       INTEGER DEFAULT NULL,
  is_starter      BOOLEAN NOT NULL DEFAULT FALSE,
  retired_at      TEXT DEFAULT NULL,
  created_at      TEXT NOT NULL,
  created_by      TEXT NOT NULL DEFAULT ''
)`);
await query(`CREATE UNIQUE INDEX IF NOT EXISTS bl_terms_version_uq ON bl_terms ((COALESCE(branch_id, '')), language, version)`);
await query(`ALTER TABLE offices ADD COLUMN IF NOT EXISTS bl_terms_default TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS terms_id TEXT DEFAULT NULL`);
// The carrier's Master B/L as sent to the forwarder (2026-11-10, lib/carrier-mbl.js): its form (paper, eBL, sea
// waybill), the carrier's PDF and its check, the copy printed from the carrier's data, and where it is until the carrier
// releases the cargo; each step of that chain is an event (an undone one stays, marked).
await query(`CREATE TABLE IF NOT EXISTS master_bl_custody (
  shipment_id       TEXT PRIMARY KEY REFERENCES shipments(id) ON DELETE CASCADE,
  form              TEXT NOT NULL DEFAULT '',
  originals_total   INTEGER DEFAULT NULL,
  ebl_platform      TEXT NOT NULL DEFAULT '',
  ebl_reference     TEXT NOT NULL DEFAULT '',
  ebl_issued_to     TEXT NOT NULL DEFAULT '',
  pdf_document_id   TEXT DEFAULT NULL,
  pdf_check         TEXT DEFAULT NULL,
  print_document_id TEXT DEFAULT NULL,
  stage             TEXT NOT NULL DEFAULT '',
  released_at       TEXT DEFAULT NULL,
  release_ref       TEXT NOT NULL DEFAULT '',
  updated_at        TEXT
)`);
await query(`CREATE TABLE IF NOT EXISTS master_bl_custody_events (
  id          TEXT PRIMARY KEY,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  step        TEXT NOT NULL,
  detail      TEXT NOT NULL DEFAULT '{}',
  actor       TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  undone_at   TEXT DEFAULT NULL,
  undone_by   TEXT NOT NULL DEFAULT '',
  undo_reason TEXT NOT NULL DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS master_bl_custody_events_shipment ON master_bl_custody_events (shipment_id, created_at)`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS approved_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS approved_by TEXT NOT NULL DEFAULT ''`);
// An amendment of the issued Master B/L (DCSA eBL 3.0.3 Direct Transport Document amendment): the amended
// document as sent, and who asked. amended_status is the carrier's answer (AMENDMENT_RECEIVED…); the payload
// is cleared once the carrier issues the amended B/L (the request stays in transport_document_events).
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS amendment_payload TEXT DEFAULT NULL`);
// The shipper's dangerous-goods emergency contact (2026-10-29): sent with every DG booking and printed on DG01.
await query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS dg_emergency_contact TEXT DEFAULT ''`);
await query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS dg_emergency_phone TEXT DEFAULT ''`);
await query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS dg_emergency_provider TEXT DEFAULT ''`);
await query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS dg_emergency_reference TEXT DEFAULT ''`);
// The House B/L audit's fixes (2026-10-29): the on-board notation on a received-for-shipment B/L (M4), the
// clauses added to it (L4, JSON list), the shipper's approval of the draft (L3, for approval_document_id).
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS on_board_notation_date TEXT DEFAULT NULL`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS on_board_notation_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS on_board_notation_by TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS extra_clauses TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS approval_document_id TEXT DEFAULT NULL`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS approval_sent_to TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS approval_sent_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS approval_sent_by TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS approval_emailed BOOLEAN NOT NULL DEFAULT FALSE`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS approval_answered_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS approval_answered_by TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS approval_comment TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS amendment_requested_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS amendment_requested_by TEXT NOT NULL DEFAULT ''`);
await query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_transport_documents_master_ref
  ON transport_documents(shipment_id, reference) WHERE role='MASTER'`);
await query(`CREATE TABLE IF NOT EXISTS transport_document_events (
  id                    TEXT PRIMARY KEY,
  transport_document_id TEXT NOT NULL,
  shipment_id           TEXT NOT NULL,
  event_type            TEXT NOT NULL,
  from_status           TEXT NOT NULL DEFAULT '',
  to_status             TEXT NOT NULL DEFAULT '',
  detail                TEXT NOT NULL DEFAULT '{}',
  actor                 TEXT NOT NULL DEFAULT '',
  created_at            TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_transport_document_events_td ON transport_document_events(transport_document_id)`);
// eBL surrender requests received from a platform (DCSA eBL Surrender 3.0): SREQ = for delivery,
// AREQ = for amendment; answered SURR or SREJ on the platform's /v3/ebl-surrender-responses.
await query(`CREATE TABLE IF NOT EXISTS ebl_surrender_requests (
  id                         TEXT PRIMARY KEY,
  surrender_request_reference TEXT NOT NULL UNIQUE,
  transport_document_id      TEXT DEFAULT NULL,
  transport_document_reference TEXT NOT NULL,
  request_code               TEXT NOT NULL,
  request_json               TEXT NOT NULL DEFAULT '{}',
  answer                     TEXT NOT NULL DEFAULT '',
  answer_reason              TEXT NOT NULL DEFAULT '',
  answered_at                TEXT DEFAULT NULL,
  created_at                 TEXT NOT NULL
)`);
// The built-in eBL platform (lib/ebl-platform-simulator.js): what CargoDesk issued to it, who holds
// it, and the surrender it is asking for. Plays the platform side as dcsa_sim_bookings plays the carrier.
await query(`CREATE TABLE IF NOT EXISTS ebl_sim_documents (
  id                           TEXT PRIMARY KEY,
  transport_document_reference TEXT NOT NULL,
  platform                     TEXT NOT NULL DEFAULT 'DCSA',
  status                       TEXT NOT NULL DEFAULT 'RECEIVED',
  document_json                TEXT NOT NULL DEFAULT '{}',
  issue_to_json                TEXT NOT NULL DEFAULT '{}',
  holder_json                  TEXT NOT NULL DEFAULT '{}',
  endorsement_chain_json       TEXT NOT NULL DEFAULT '[]',
  surrender_request_reference  TEXT NOT NULL DEFAULT '',
  surrender_request_code       TEXT NOT NULL DEFAULT '',
  last_answer                  TEXT NOT NULL DEFAULT '',
  manifest_verified            BOOLEAN NOT NULL DEFAULT FALSE,
  created_at                   TEXT NOT NULL,
  updated_at                   TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_ebl_sim_documents_ref ON ebl_sim_documents(transport_document_reference)`);
// Packages on the B/L (gap G10): DCSA requires numberOfPackages + a description on every cargo item.
// package_code is UN/ECE Recommendation 21 (CT carton, PX pallet, …; lib/house-bl.js PACKAGE_CODES).
await query(`ALTER TABLE containers ADD COLUMN IF NOT EXISTS number_of_packages INTEGER DEFAULT NULL`);
await query(`ALTER TABLE containers ADD COLUMN IF NOT EXISTS package_code TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE containers ADD COLUMN IF NOT EXISTS package_description TEXT NOT NULL DEFAULT ''`);
// The legal entity's SCAC (NMFTA): the House B/L's issuing carrier is CargoDesk's own entity, and a
// DCSA transport document names its carrier by SMDG or NMFTA code (carrierCode + carrierCodeListProvider).
await query(`ALTER TABLE branches ADD COLUMN IF NOT EXISTS scac TEXT NOT NULL DEFAULT ''`);
// House B/L number series per issuing office (gap G5, decision D1): prefix + 2-digit year + 5-digit
// sequence, assigned when the B/L is issued. An empty prefix means the default, the UN/LOCODE's
// place letters + "HBL" (NLRTM → RTMHBL). hbl_seq_year is the year the sequence counts in; a new
// year starts again at 1.
await query(`ALTER TABLE offices ADD COLUMN IF NOT EXISTS hbl_prefix TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE offices ADD COLUMN IF NOT EXISTS hbl_next_seq INTEGER NOT NULL DEFAULT 1`);
await query(`ALTER TABLE offices ADD COLUMN IF NOT EXISTS hbl_seq_year INTEGER DEFAULT NULL`);
// Where the shipment's B/L number came from: SERIES (assigned from the office series at issue),
// TYPED (entered by hand, e.g. a B/L already issued on paper), '' (older shipments). A voided
// series number is cleared from the shipment so the next issue takes a new one.
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS bl_number_source TEXT NOT NULL DEFAULT ''`);
// Consignee on the House B/L (gap G11): '' straight (named consignee), CONSIGNEE "to order of" the
// consignee, SHIPPER "to order" (blank, to order of the shipper). DCSA isToOrder; a Sea Waybill
// can't be to order.
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS bl_to_order TEXT NOT NULL DEFAULT ''`);
// The House B/L version's own facts: where its number came from, to order, originals and copies
// (gap G12; with_charges = the charges print on them, else "freight as arranged", gap G14), why it
// was surrendered for amendment (gap G6), and the telex release notice ticket (gap G18).
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS number_source TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS to_order_mode TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS originals_count INTEGER DEFAULT NULL`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS copies_count INTEGER DEFAULT NULL`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS with_charges BOOLEAN NOT NULL DEFAULT FALSE`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS amendment_reason TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE transport_documents ADD COLUMN IF NOT EXISTS telex_notice_ticket_id TEXT DEFAULT NULL`);
// Dangerous goods on the B/L (gap G17): DCSA DangerousGoods needs the UN number and the proper
// shipping name besides the IMO class (containers.dg_class).
await query(`ALTER TABLE containers ADD COLUMN IF NOT EXISTS dg_un_number TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE containers ADD COLUMN IF NOT EXISTS dg_proper_shipping_name TEXT NOT NULL DEFAULT ''`);
// The rest of a dangerous goods container's DCSA facts (2026-11-24, TKT-L1QKHY, lib/dangerous-goods.js): the nine yes/no
// facts Booking 2.0 requires (sent as false before), packing group, flash point, EmS, subsidiary risks, technical name,
// competent authority approval. JSON; '' = nothing stated.
await query(`ALTER TABLE containers ADD COLUMN IF NOT EXISTS dg_details TEXT NOT NULL DEFAULT ''`);
// F3/F4 (2026-11-25, mockup 4623b3c4 version 3, approved): a shipper-owned container (SOC) with its tare weight (DCSA requires
// it for a SOC), a reefer shipped as a dry box (isNonOperatingReefer) and the reefer's settings beyond its set point
// (lib/reefer-settings.js, JSON; '' = none stated).
await query(`ALTER TABLE containers ADD COLUMN IF NOT EXISTS is_shipper_owned BOOLEAN NOT NULL DEFAULT FALSE`);
await query(`ALTER TABLE containers ADD COLUMN IF NOT EXISTS tare_weight_kg REAL DEFAULT NULL`);
await query(`ALTER TABLE containers ADD COLUMN IF NOT EXISTS is_non_operating_reefer BOOLEAN NOT NULL DEFAULT FALSE`);
await query(`ALTER TABLE containers ADD COLUMN IF NOT EXISTS reefer_settings TEXT NOT NULL DEFAULT ''`);
// Who signed the contract with the carrier (F1, question 15, approved B): our legal entity (branches.id + its name as saved);
// '' = the booking agent's, the legal entity behind the shipment's export office. DCSA's serviceContractOwner.
await query(`ALTER TABLE contracts ADD COLUMN IF NOT EXISTS signed_by_branch_id TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE contracts ADD COLUMN IF NOT EXISTS signed_by_name TEXT NOT NULL DEFAULT ''`);
// Shipping Instructions sent as DCSA SI 3.0 (2026-10-27): the carrier's state (shippingInstructionsStatus,
// updatedShippingInstructionsStatus) and its feedback, the carrier they went to, and whether the built-in
// DCSA carrier answered (is_mock). si_reference is the carrier's shippingInstructionsReference.
await query(`ALTER TABLE shipping_instructions ADD COLUMN IF NOT EXISTS carrier_code TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE shipping_instructions ADD COLUMN IF NOT EXISTS carrier_state TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE shipping_instructions ADD COLUMN IF NOT EXISTS carrier_updated_state TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE shipping_instructions ADD COLUMN IF NOT EXISTS carrier_feedback TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE shipping_instructions ADD COLUMN IF NOT EXISTS carrier_state_at TEXT DEFAULT NULL`);
await query(`ALTER TABLE shipping_instructions ADD COLUMN IF NOT EXISTS is_mock BOOLEAN NOT NULL DEFAULT FALSE`);
// The built-in DCSA carrier's side of Shipping Instructions 3.0 and VGM 1.0 (lib/dcsa-simulator).
await query(`CREATE TABLE IF NOT EXISTS dcsa_sim_shipping_instructions (
  si_ref                TEXT PRIMARY KEY,
  carrier_code          TEXT NOT NULL DEFAULT '',
  status                TEXT NOT NULL DEFAULT 'RECEIVED',
  updated_status        TEXT NOT NULL DEFAULT '',
  request_json          TEXT NOT NULL DEFAULT '{}',
  feedbacks_json        TEXT NOT NULL DEFAULT '[]',
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
)`);
// Every VGM declaration CargoDesk made for a container (DCSA VGM 1.0, DCSA-everywhere phase 5, 2026-10-28):
// what was declared, when, by whom, and what the carrier said. The container's vgm_* columns stay its
// current state; the latest row here is the declaration behind it. A retraction is a row of its own.
// is_legacy: a VGM marked Submitted before VGM went to the carrier as DCSA (2026-10-27) — backfilled
// below from the container, never sent; payload is NULL for those.
await query(`CREATE TABLE IF NOT EXISTS vgm_declarations (
  id                    TEXT PRIMARY KEY,
  shipment_id           TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  container_id          TEXT DEFAULT NULL REFERENCES containers(id) ON DELETE SET NULL,
  container_number      TEXT NOT NULL DEFAULT '',
  declaration_reference TEXT NOT NULL,
  carrier_code          TEXT NOT NULL DEFAULT '',
  kind                  TEXT NOT NULL DEFAULT 'DECLARATION',
  weight_kg             REAL DEFAULT NULL,
  method                TEXT NOT NULL DEFAULT '',
  declared_at           TEXT NOT NULL,
  signatory             TEXT NOT NULL DEFAULT '',
  responsible_party     TEXT NOT NULL DEFAULT '',
  submitting_party      TEXT NOT NULL DEFAULT '',
  carrier_feedback      TEXT NOT NULL DEFAULT '',
  payload               TEXT DEFAULT NULL,
  is_mock               BOOLEAN NOT NULL DEFAULT FALSE,
  is_legacy             BOOLEAN NOT NULL DEFAULT FALSE,
  sent_by               TEXT NOT NULL DEFAULT '',
  created_at            TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_vgm_declarations_container ON vgm_declarations(container_id, created_at)`);
// The VGM declaration a document belongs to (2026-10-28, the user's decision): its evidence (VG02 — the
// weighbridge ticket for Method 1, the weight calculation for Method 2) and its VG01 VGM Declaration.
// The DCSA message carries no attachments; the evidence stays with CargoDesk.
await query(`ALTER TABLE shipment_documents ADD COLUMN IF NOT EXISTS vgm_declaration_id TEXT NOT NULL DEFAULT ''`);
await query(`CREATE INDEX IF NOT EXISTS idx_shipment_documents_vgm ON shipment_documents(vgm_declaration_id) WHERE vgm_declaration_id <> ''`);
// Backfill (idempotent): one legacy declaration per container whose VGM was already declared, dated by the
// oldest VGM message logged for it, else the shipment's creation (containers keep no timestamp of their own). The original values stay on the
// container (vgm_weight_kg, vgm_method, vgm_status); this only gives them a declaration record.
// Existing databases: the declaration outlives its container (was ON DELETE CASCADE, NOT NULL).
{
  const [fk] = await query(`SELECT confdeltype FROM pg_constraint WHERE conname='vgm_declarations_container_id_fkey'`);
  if (fk && fk.confdeltype !== 'n') {
    await query(`ALTER TABLE vgm_declarations DROP CONSTRAINT vgm_declarations_container_id_fkey`);
    await query(`ALTER TABLE vgm_declarations ALTER COLUMN container_id DROP NOT NULL`);
    await query(`ALTER TABLE vgm_declarations ADD CONSTRAINT vgm_declarations_container_id_fkey FOREIGN KEY (container_id) REFERENCES containers(id) ON DELETE SET NULL`);
  }
}
await query(`INSERT INTO vgm_declarations (id, shipment_id, container_id, container_number, declaration_reference, carrier_code, kind,
    weight_kg, method, declared_at, is_legacy, created_at)
  SELECT 'VGMD-LEGACY-' || c.id, c.shipment_id, c.id, COALESCE(c.container_number, ''), 'CD-VGM-' || c.id, COALESCE(s.carrier_code, ''), 'DECLARATION',
    c.vgm_weight_kg, CASE c.vgm_method WHEN 'Method 1' THEN 'SM1' WHEN 'Method 2' THEN 'SM2' ELSE COALESCE(c.vgm_method, '') END,
    COALESCE(f.first_at, s.created_at, ''), TRUE, COALESCE(f.first_at, s.created_at, '')
  FROM containers c JOIN shipments s ON s.id = c.shipment_id
  LEFT JOIN (SELECT correlation_id, MIN(created_at) AS first_at FROM edi_messages WHERE message_type LIKE 'vgm%' GROUP BY correlation_id) f
    ON f.correlation_id = c.id
  WHERE c.vgm_status IN ('Submitted', 'Accepted', 'Rejected') AND c.vgm_weight_kg IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM vgm_declarations d WHERE d.container_id = c.id)`);

// The demo carrier's Master transport documents (DCSA eBL 3.0, 2026-10-28): drafted from its Shipping
// Instructions, approved by CargoDesk, issued, surrendered (lib/dcsa-simulator/transport-documents.js).
await query(`CREATE TABLE IF NOT EXISTS dcsa_sim_transport_documents (
  td_ref         TEXT PRIMARY KEY,
  si_ref         TEXT NOT NULL DEFAULT '',
  carrier_code   TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'DRAFT',
  document_json  TEXT NOT NULL DEFAULT '{}',
  feedbacks_json TEXT NOT NULL DEFAULT '[]',
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_dcsa_sim_td_si ON dcsa_sim_transport_documents(si_ref)`);
// An amendment the shipper asked for (PUT …/amendment): the amended document and its status.
await query(`ALTER TABLE dcsa_sim_transport_documents ADD COLUMN IF NOT EXISTS amended_status TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE dcsa_sim_transport_documents ADD COLUMN IF NOT EXISTS amendment_json TEXT NOT NULL DEFAULT ''`);
// The instructions as they stood before an update, so cancelling the update restores them.
await query(`ALTER TABLE dcsa_sim_shipping_instructions ADD COLUMN IF NOT EXISTS prev_request_json TEXT NOT NULL DEFAULT ''`);
await query(`CREATE TABLE IF NOT EXISTS dcsa_sim_vgm_declarations (
  declaration_reference TEXT PRIMARY KEY,
  carrier_code          TEXT NOT NULL DEFAULT '',
  equipment_reference   TEXT NOT NULL DEFAULT '',
  declaration_json      TEXT NOT NULL DEFAULT '{}',
  is_retracted          BOOLEAN NOT NULL DEFAULT FALSE,
  received_at           TEXT NOT NULL
)`);


// ─── Events and milestones on DCSA Track & Trace 3.0 (DCSA-everywhere phase 6, 2026-10-28) ───────
// Container events keep their friendly label (event_type) and gain its DCSA classification
// (lib/dcsa/codes.js CONTAINER_EVENT_DCSA): the event type, its code, the classifier, empty/laden and
// the UN/LOCODE where it happened. The backfill below classifies every existing row from its label and
// reads a location that starts with a UN/LOCODE ("NLRTM · Rotterdam", the carrier's own form).
await query(`ALTER TABLE container_events ADD COLUMN IF NOT EXISTS dcsa_event_type TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE container_events ADD COLUMN IF NOT EXISTS dcsa_event_code TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE container_events ADD COLUMN IF NOT EXISTS event_classifier TEXT NOT NULL DEFAULT 'ACTUAL'`);
await query(`ALTER TABLE container_events ADD COLUMN IF NOT EXISTS empty_indicator TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE container_events ADD COLUMN IF NOT EXISTS un_location_code TEXT NOT NULL DEFAULT ''`);
{
  const { CONTAINER_EVENT_DCSA, MILESTONE_DCSA } = require("./dcsa/codes");
  for (const [label, c] of Object.entries(CONTAINER_EVENT_DCSA))
    await query(`UPDATE container_events SET dcsa_event_type=$1, dcsa_event_code=$2, empty_indicator=$3 WHERE dcsa_event_type='' AND event_type=$4`,
      [c.eventType, c.code, c.emptyIndicator, label]);
  // A location is read as a UN/LOCODE only when it is one of the shipment's own ports (POL, POD or a
  // leg's), written alone or as "CODE · name": a capitalised city ("BUSAN", "DUBAI") or "DEPOT 4" is a
  // free-text place, not a port code (review 2026-10-28; the first version took any five capitals).
  const ownPort = `EXISTS (SELECT 1 FROM shipments s WHERE s.id = ce.shipment_id AND SUBSTRING(ce.location FROM 1 FOR 5) IN (s.pol, s.pod))
    OR EXISTS (SELECT 1 FROM shipment_legs l WHERE l.shipment_id = ce.shipment_id AND SUBSTRING(ce.location FROM 1 FOR 5) IN (l.pol, l.pod))`;
  await query(`UPDATE container_events ce SET un_location_code='' WHERE ce.un_location_code<>'' AND COALESCE(ce.carrier_event_id,'')=''
    AND NOT (ce.location ~ '^[A-Z]{2}[A-Z2-9]{3}([[:space:]]*·|[[:space:]]*$)' AND (${ownPort}))`);
  await query(`UPDATE container_events ce SET un_location_code=SUBSTRING(ce.location FROM 1 FOR 5)
    WHERE ce.un_location_code='' AND ce.location ~ '^[A-Z]{2}[A-Z2-9]{3}([[:space:]]*·|[[:space:]]*$)' AND (${ownPort})`);

  // Milestones carry the DCSA events that complete them (JSON matchers, codes.js MILESTONE_DCSA); ''
  // means "the default for its key". Backfilled for the default keys on templates and shipments alike.
  await query(`ALTER TABLE milestone_templates ADD COLUMN IF NOT EXISTS dcsa_events TEXT NOT NULL DEFAULT ''`);
  await query(`ALTER TABLE shipment_milestones ADD COLUMN IF NOT EXISTS dcsa_events TEXT NOT NULL DEFAULT ''`);
  // Defaults that changed since they were first written (review 2026-10-28: a release names its document).
  const SUPERSEDED = { cargo_released: [[{ eventType: "EQUIPMENT", code: "GATED_OUT", emptyIndicator: "LADEN", place: "POD" }, { eventType: "SHIPMENT", code: "RELEASED" }]] };
  for (const [key, matchers] of Object.entries(MILESTONE_DCSA)) {
    for (const old of [""].concat((SUPERSEDED[key] || []).map(o => JSON.stringify(o)))) {
      await query(`UPDATE milestone_templates SET dcsa_events=$1 WHERE dcsa_events=$3 AND milestone_key=$2`, [JSON.stringify(matchers), key, old]);
      await query(`UPDATE shipment_milestones SET dcsa_events=$1 WHERE dcsa_events=$3 AND milestone_key=$2`, [JSON.stringify(matchers), key, old]);
    }
  }
}

// Every Track & Trace event a carrier sent about a shipment (pulled or pushed), as DCSA classified it,
// with what CargoDesk did with it (`applied`). The carrier's eventID identifies it: a later event with
// the same id replaces it, and a retraction discards it and what CargoDesk derived from it.
await query(`CREATE TABLE IF NOT EXISTS carrier_events (
  id                  TEXT PRIMARY KEY,
  shipment_id         TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  carrier_code        TEXT NOT NULL DEFAULT '',
  carrier_event_id    TEXT NOT NULL DEFAULT '',
  event_type          TEXT NOT NULL DEFAULT '',
  event_code          TEXT NOT NULL DEFAULT '',
  event_classifier    TEXT NOT NULL DEFAULT '',
  event_date_time     TEXT NOT NULL DEFAULT '',
  un_location_code    TEXT NOT NULL DEFAULT '',
  location_name       TEXT NOT NULL DEFAULT '',
  equipment_reference TEXT NOT NULL DEFAULT '',
  empty_indicator     TEXT NOT NULL DEFAULT '',
  document_type       TEXT NOT NULL DEFAULT '',
  document_reference  TEXT NOT NULL DEFAULT '',
  vessel_imo          TEXT NOT NULL DEFAULT '',
  vessel_name         TEXT NOT NULL DEFAULT '',
  voyage              TEXT NOT NULL DEFAULT '',
  is_retracted        BOOLEAN NOT NULL DEFAULT FALSE,
  applied             TEXT NOT NULL DEFAULT '',
  payload             TEXT NOT NULL DEFAULT '{}',
  received_via        TEXT NOT NULL DEFAULT 'pull',
  is_mock             BOOLEAN NOT NULL DEFAULT FALSE,
  received_at         TEXT NOT NULL,
  updated_at          TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_carrier_events_shipment ON carrier_events(shipment_id, event_date_time)`);
await query(`CREATE INDEX IF NOT EXISTS idx_carrier_events_event ON carrier_events(carrier_event_id) WHERE carrier_event_id <> ''`);
// T&T 3.0: of two copies of an event, the one with the later eventUpdatedDateTime stands (review 2026-10-28).
await query(`ALTER TABLE carrier_events ADD COLUMN IF NOT EXISTS event_updated_at TEXT NOT NULL DEFAULT ''`);
// What CargoDesk changed because of the event (leg times with their earlier value), so a retraction can undo it.
await query(`ALTER TABLE carrier_events ADD COLUMN IF NOT EXISTS derived TEXT NOT NULL DEFAULT '{}'`);
await query(`CREATE INDEX IF NOT EXISTS idx_container_events_container ON container_events(container_id, dcsa_event_code)`);
await query(`CREATE INDEX IF NOT EXISTS idx_container_events_carrier_event ON container_events(shipment_id, carrier_event_id)`);
await query(`CREATE INDEX IF NOT EXISTS idx_edi_messages_correlation ON edi_messages(correlation_id)`);
// The transport document the carrier says it made from these instructions (SI notifications and GETs carry
// transportDocumentReference): how a lightweight transport-document notification finds its instructions.
await query(`ALTER TABLE shipping_instructions ADD COLUMN IF NOT EXISTS transport_document_reference TEXT NOT NULL DEFAULT ''`);
await query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_carrier_events_event ON carrier_events(shipment_id, carrier_event_id) WHERE carrier_event_id <> ''`);

// The demo carrier's Track & Trace events (served at GET /dcsa-sim/events and pushed to CargoDesk) and
// its vessel calls (Operational Vessel Schedules 3.0, GET /dcsa-sim/v3/service-schedules).
await query(`CREATE TABLE IF NOT EXISTS dcsa_sim_events (
  event_id            TEXT PRIMARY KEY,
  carrier_code        TEXT NOT NULL DEFAULT '',
  carrier_booking_ref TEXT NOT NULL DEFAULT '',
  equipment_reference TEXT NOT NULL DEFAULT '',
  event_type          TEXT NOT NULL DEFAULT '',
  event_json          TEXT NOT NULL DEFAULT '{}',
  updated_at          TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_dcsa_sim_events_booking ON dcsa_sim_events(carrier_booking_ref, updated_at)`);
await query(`CREATE TABLE IF NOT EXISTS dcsa_sim_vessel_calls (
  id               TEXT PRIMARY KEY,
  carrier_code     TEXT NOT NULL DEFAULT '',
  vessel_imo       TEXT NOT NULL DEFAULT '',
  vessel_name      TEXT NOT NULL DEFAULT '',
  voyage           TEXT NOT NULL DEFAULT '',
  service_code     TEXT NOT NULL DEFAULT '',
  un_location_code TEXT NOT NULL DEFAULT '',
  event_type       TEXT NOT NULL DEFAULT '',
  classifier       TEXT NOT NULL DEFAULT '',
  event_date_time  TEXT NOT NULL DEFAULT '',
  updated_at       TEXT NOT NULL
)`);
await query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_dcsa_sim_vessel_calls ON dcsa_sim_vessel_calls(vessel_imo, voyage, un_location_code, event_type, classifier)`);

// ─── DCSA equipment (DCSA-everywhere phase 3, 2026-10-28) ────────────────────
// Every container carries its ISO 6346 size/type code (the one Booking, the SI, VGM and the B/L send), and
// its seals as DCSA Seals: a JSON list of { number, source } (source CAR/SHI/VET/CUS, or '' when not known).
// size/type stay (CargoDesk's own type, the container-type registry's) and seal_number stays the first
// seal, so everything that reads them keeps working. 45' containers are allowed (ISO L5G1).
{
  const { isoEquipmentCode } = require("./dcsa/codes");
  const [sizeCheck] = await query(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
    WHERE conrelid = 'containers'::regclass AND conname = 'containers_size_check'`);
  if (!sizeCheck || !/'45'/.test(sizeCheck.def)) {
    await query(`ALTER TABLE containers DROP CONSTRAINT IF EXISTS containers_size_check`);
    await query(`ALTER TABLE containers ADD CONSTRAINT containers_size_check CHECK (size IN ('20','40','45'))`);
  }
  await query(`ALTER TABLE containers ADD COLUMN IF NOT EXISTS iso_equipment_code TEXT NOT NULL DEFAULT ''`);
  await query(`ALTER TABLE containers ADD COLUMN IF NOT EXISTS seals TEXT NOT NULL DEFAULT ''`);
  await query(`ALTER TABLE container_type_definitions ADD COLUMN IF NOT EXISTS iso_code TEXT NOT NULL DEFAULT ''`);
  // The registry's types by their code (40HC → 45G1), or their size+type.
  for (const d of await query(`SELECT id, code, size, type FROM container_type_definitions WHERE iso_code=''`)) {
    const iso = isoEquipmentCode(d.code) || isoEquipmentCode(`${d.size}${d.type}`);
    if (iso) await query(`UPDATE container_type_definitions SET iso_code=$1 WHERE id=$2`, [iso, d.id]);
  }
  // Containers: the registry's code for their size+type, else the standard mapping.
  for (const g of await query(`SELECT DISTINCT c.size, c.type, d.iso_code FROM containers c
      LEFT JOIN container_type_definitions d ON d.size = c.size AND d.type = c.type AND d.iso_code <> ''
      WHERE c.iso_equipment_code = ''`)) {
    const iso = g.iso_code || isoEquipmentCode(`${g.size}${g.type}`);
    if (iso) await query(`UPDATE containers SET iso_equipment_code=$1 WHERE size=$2 AND type=$3 AND iso_equipment_code=''`, [iso, g.size, g.type]);
  }
  await query(`UPDATE containers SET seals = json_build_array(json_build_object('number', seal_number, 'source', ''))::text
    WHERE seals = '' AND COALESCE(seal_number, '') <> ''`);
}

// ─── The carrier's Arrival Notice (DCSA Arrival Notice 1.0, phase 8, 2026-10-28; lib/arrival-notices.js) ───
// Every version a carrier published for a shipment's Master or House B/L, the newest current. `applied` is
// what CargoDesk did with it ({ legTime, filled, differs, kept }: the ETA moved, free days filled, the
// differences a person settled); `accruals` the charges added as BUY lines ([{ index, costLineId }]).
await query(`CREATE TABLE IF NOT EXISTS arrival_notices (
  id                           TEXT PRIMARY KEY,
  shipment_id                  TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  carrier_code                 TEXT NOT NULL DEFAULT '',
  transport_document_reference TEXT NOT NULL DEFAULT '',
  version_label                TEXT NOT NULL DEFAULT '',
  issue_date_time              TEXT NOT NULL DEFAULT '',
  payload                      TEXT NOT NULL,
  is_current                   BOOLEAN NOT NULL DEFAULT TRUE,
  is_mock                      BOOLEAN NOT NULL DEFAULT FALSE,
  source                       TEXT NOT NULL DEFAULT '',
  applied                      TEXT NOT NULL DEFAULT '',
  accruals                     TEXT NOT NULL DEFAULT '',
  received_at                  TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_arrival_notices_shipment ON arrival_notices(shipment_id, issue_date_time)`);
await query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_arrival_notices_version
  ON arrival_notices(shipment_id, transport_document_reference, version_label, issue_date_time)`);
// The demo carrier's published arrival notices (lib/dcsa-simulator/arrival-notices.js), one row per version.
await query(`CREATE TABLE IF NOT EXISTS dcsa_sim_arrival_notices (
  id           TEXT PRIMARY KEY,
  td_ref       TEXT NOT NULL,
  carrier_code TEXT NOT NULL DEFAULT '',
  version      INTEGER NOT NULL DEFAULT 1,
  an_json      TEXT NOT NULL,
  created_at   TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_dcsa_sim_an_td ON dcsa_sim_arrival_notices(td_ref, version)`);
// Port Call 2.0 berth arrivals/departures received (lib/port-calls.js): the newest copy of each event, and
// the leg times it moved (derived: [{ shipmentId, legId, field, from, to, … }]).
await query(`CREATE TABLE IF NOT EXISTS port_call_events (
  event_id          TEXT PRIMARY KEY,
  vessel_imo        TEXT NOT NULL DEFAULT '',
  un_location_code  TEXT NOT NULL DEFAULT '',
  event_type        TEXT NOT NULL DEFAULT '',
  classifier        TEXT NOT NULL DEFAULT '',
  service_date_time TEXT NOT NULL DEFAULT '',
  event_updated_at  TEXT NOT NULL DEFAULT '',
  payload           TEXT NOT NULL,
  derived           TEXT NOT NULL DEFAULT '',
  is_mock           BOOLEAN NOT NULL DEFAULT FALSE,
  received_at       TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_port_call_events_vessel ON port_call_events(vessel_imo, un_location_code)`);
// The AI Assistant's manual passages (lib/assistant-knowledge.js), loaded from data/assistant-knowledge.json
// at startup. tsv weights the section and heading above the body for full-text search; embedding is filled
// in the background when an embedding endpoint is configured (real[] works on pglite and Postgres alike),
// and embedded_hash/embedding_model say which text and model it was made from.
await query(`CREATE TABLE IF NOT EXISTS assistant_knowledge_chunks (
  id              TEXT PRIMARY KEY,
  source          TEXT NOT NULL,
  section         TEXT NOT NULL,
  section_label   TEXT NOT NULL DEFAULT '',
  heading         TEXT NOT NULL DEFAULT '',
  anchor          TEXT NOT NULL DEFAULT '',
  text            TEXT NOT NULL,
  text_hash       TEXT NOT NULL,
  tsv             tsvector GENERATED ALWAYS AS (
                    setweight(to_tsvector('english', coalesce(section_label, '') || ' ' || coalesce(heading, '')), 'A') ||
                    setweight(to_tsvector('english', coalesce(text, '')), 'B')) STORED,
  embedding       REAL[],
  embedding_model TEXT NOT NULL DEFAULT '',
  embedded_hash   TEXT NOT NULL DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_assistant_knowledge_tsv ON assistant_knowledge_chunks USING GIN (tsv)`);

// A shipment imported from another system's QA export (2026-11-13, lib/shipment-transfer.js, ARCHITECTURE.md §8.50):
// imported_from = the shipment's id there ('' = not imported), imported_meta = JSON { system, host, sourceId, exportedAt,
// exportedBy, cargodeskVersion, importedAt, importedBy, report: { whatWentWrong, stepsToReproduce }, summary }. An
// imported shipment sends nothing and every automatic sweep skips it.
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS imported_from TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS imported_meta TEXT DEFAULT NULL`);

// The office split (2026-11-14, lib/payment-terms.js, ARCHITECTURE.md §8.52).
// offices.billing_office_id: the office that issues this office's invoices (NULL = it issues its own).
// shipments.billing_office_id: the billing office on this shipment (copied from its export office's at creation; the
// OCC/BK changes it on Parties & Offices). shipments.payment_terms: JSON { followsIncoterm, categories: { <id>: { term
// PRE|COL, office <key> } } } set on the Carrier Booking; NULL = not set yet (billed as before the split: one legal
// entity, one invoice to the principal).
// shipment_cost_lines.charge_side ('' | Origin | Destination) for the codes that name no side, responsible_office (an
// office key, '' = its category's office). shipment_documents.issuing_office_id / bill_to_customer_id: who issued a
// billing document and who it bills (NULL = issued before the split: the export office, the principal).
await query(`ALTER TABLE offices ADD COLUMN IF NOT EXISTS billing_office_id TEXT DEFAULT NULL`);
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS billing_office_id TEXT DEFAULT NULL`);
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS payment_terms TEXT DEFAULT NULL`);
await query(`ALTER TABLE shipment_cost_lines ADD COLUMN IF NOT EXISTS charge_side TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE shipment_cost_lines ADD COLUMN IF NOT EXISTS responsible_office TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE shipment_documents ADD COLUMN IF NOT EXISTS issuing_office_id TEXT DEFAULT NULL`);
await query(`ALTER TABLE shipment_documents ADD COLUMN IF NOT EXISTS bill_to_customer_id TEXT DEFAULT NULL`);


// Carrier offices (2026-11-16, lib/carrier-offices.js, ARCHITECTURE.md §8.53): the carrier's own offices and
// subsidiaries (its own records, not customers), which office acts where (coverage: a port or a country, a direction,
// a role booking | import | billing), our customer number at the carrier per legal entity, and the offices a shipment
// was given (a copy: source auto | manual | migrated). A carrier invoice records the office that issued it.
await query(`CREATE TABLE IF NOT EXISTS carrier_offices (
  id                 TEXT PRIMARY KEY,
  carrier_code       TEXT NOT NULL,
  name               TEXT NOT NULL,
  unlocode           TEXT NOT NULL DEFAULT '',
  address1           TEXT NOT NULL DEFAULT '',
  address2           TEXT NOT NULL DEFAULT '',
  city               TEXT NOT NULL DEFAULT '',
  postal_code        TEXT NOT NULL DEFAULT '',
  country_iso2       TEXT NOT NULL DEFAULT '',
  contact_name       TEXT NOT NULL DEFAULT '',
  contact_phone      TEXT NOT NULL DEFAULT '',
  contact_email      TEXT NOT NULL DEFAULT '',
  creditor_code      TEXT NOT NULL DEFAULT '',
  capabilities       TEXT NOT NULL DEFAULT '[]',
  note               TEXT NOT NULL DEFAULT '',
  is_active          BOOLEAN NOT NULL DEFAULT TRUE,
  legacy_agent_id    TEXT DEFAULT NULL,
  legacy_customer_id TEXT DEFAULT NULL,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_carrier_offices_carrier ON carrier_offices(carrier_code)`);
// Line agents (2026-12-23, ARCHITECTURE.md §8.77): a carrier office is a line agent's profile (one agency for one carrier). Its tax
// number (the same company behind two profiles) and its desks (JSON by desk key, lib/line-agent-desks.js); contact_name/phone/email
// stay as the General desk's copy for older readers.
await query(`ALTER TABLE carrier_offices ADD COLUMN IF NOT EXISTS tax_number TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE carrier_offices ADD COLUMN IF NOT EXISTS desks TEXT NOT NULL DEFAULT '{}'`);
await query(`CREATE TABLE IF NOT EXISTS carrier_office_hours (
  id         TEXT PRIMARY KEY,
  office_id  TEXT NOT NULL REFERENCES carrier_offices(id) ON DELETE CASCADE,
  days       TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time   TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_carrier_office_hours_office ON carrier_office_hours(office_id)`);
await query(`CREATE TABLE IF NOT EXISTS carrier_office_coverage (
  id           TEXT PRIMARY KEY,
  carrier_code TEXT NOT NULL,
  office_id    TEXT NOT NULL REFERENCES carrier_offices(id) ON DELETE CASCADE,
  place_type   TEXT NOT NULL CHECK (place_type IN ('unlocode','country')),
  unlocode     TEXT DEFAULT NULL,
  country_iso2 TEXT DEFAULT NULL,
  direction    TEXT NOT NULL CHECK (direction IN ('export','import')),
  role         TEXT NOT NULL CHECK (role IN ('booking','import','billing')),
  created_at   TEXT NOT NULL
)`);
await query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_carrier_office_coverage ON carrier_office_coverage
  (carrier_code, direction, role, place_type, COALESCE(unlocode,''), COALESCE(country_iso2,''))`);
await query(`CREATE INDEX IF NOT EXISTS idx_carrier_office_coverage_office ON carrier_office_coverage(office_id)`);
await query(`CREATE TABLE IF NOT EXISTS carrier_account_numbers (
  id             TEXT PRIMARY KEY,
  carrier_code   TEXT NOT NULL,
  branch_id      TEXT NOT NULL,
  account_number TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  UNIQUE (carrier_code, branch_id)
)`);
await query(`CREATE TABLE IF NOT EXISTS carrier_profile_settings (
  carrier_code TEXT NOT NULL,
  key          TEXT NOT NULL,
  value        TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (carrier_code, key)
)`);
await query(`CREATE TABLE IF NOT EXISTS shipment_carrier_offices (
  id                 TEXT PRIMARY KEY,
  shipment_id        TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  role               TEXT NOT NULL CHECK (role IN ('booking','billing_origin','import','billing_destination')),
  office_id          TEXT DEFAULT NULL,
  office_name        TEXT NOT NULL DEFAULT '',
  office_unlocode    TEXT NOT NULL DEFAULT '',
  source             TEXT NOT NULL DEFAULT 'auto',
  reason             TEXT NOT NULL DEFAULT '',
  legacy_customer_id TEXT DEFAULT NULL,
  set_at             TEXT NOT NULL,
  set_by             TEXT NOT NULL DEFAULT '',
  UNIQUE (shipment_id, role)
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_shipment_carrier_offices_office ON shipment_carrier_offices(office_id)`);
// shipments.carrier_offices_for: the carrier, port of loading and port of discharge its carrier offices were last picked
// for ("HLCU|ESBCN|USNYC"); a change of one picks those roles again (NULL = never picked).
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS carrier_offices_for TEXT DEFAULT NULL`);
await query(`ALTER TABLE carrier_invoices ADD COLUMN IF NOT EXISTS issuing_office_id TEXT DEFAULT NULL`);
await query(`ALTER TABLE carrier_invoices ADD COLUMN IF NOT EXISTS issuing_office_name TEXT NOT NULL DEFAULT ''`);

// ─── Haulage stops and facilities (2026-11-20, ARCHITECTURE.md §8.56, mockup 3d91c28a) ───────────────────────────────
// Facilities: terminals from the SMDG Terminal Code List (DCSA's code list for terminals; source 'smdg', id
// FAC-SMDG-<UN/LOCODE>-<code>, updated by an admin's import, never deleted by it: a closed terminal carries its Valid to)
// and depots or other places added by hand (source 'manual', a BIC facility code optional). Local only, like hs_codes.
await query(`CREATE TABLE IF NOT EXISTS facilities (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL DEFAULT 'TERMINAL',
  source       TEXT NOT NULL DEFAULT 'manual',
  unlocode     TEXT NOT NULL DEFAULT '',
  code         TEXT NOT NULL DEFAULT '',
  code_list    TEXT NOT NULL DEFAULT '',
  name         TEXT NOT NULL,
  operator     TEXT NOT NULL DEFAULT '',
  address      TEXT NOT NULL DEFAULT '',
  latitude     REAL DEFAULT NULL,
  longitude    REAL DEFAULT NULL,
  website      TEXT NOT NULL DEFAULT '',
  remarks      TEXT NOT NULL DEFAULT '',
  valid_from   TEXT NOT NULL DEFAULT '',
  valid_to     TEXT NOT NULL DEFAULT '',
  last_change  TEXT NOT NULL DEFAULT '',
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_facilities_unlocode ON facilities(unlocode)`);
// The booking request's transport-document and loading fields (2026-11-23, TKT-JV1SF2 point 5, lib/booking-request-options.js):
// JSON { transportDocumentType, numberOfDocuments, placeOfIssue, partialLoad, customsReferences }; NULL = nothing stated,
// none of them sent.
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS booking_request_options TEXT DEFAULT NULL`);
// Reference data loaded by the server itself (2026-11-22, lib/reference-data.js): one row per dataset (ports, carriers,
// countries, …) with the version of the file last loaded and the keys it held, so a later release's changed file adds
// only its new rows and never brings back a row someone deleted. mode: 'auto' (the server's start) or 'full' (npm run seed).
await query(`CREATE TABLE IF NOT EXISTS reference_data_loads (
  dataset      TEXT PRIMARY KEY,
  version      TEXT NOT NULL,
  row_keys     TEXT NOT NULL DEFAULT '[]',
  rows_in_file INTEGER NOT NULL DEFAULT 0,
  rows_added   INTEGER NOT NULL DEFAULT 0,
  mode         TEXT NOT NULL DEFAULT 'auto',
  loaded_at    TEXT NOT NULL
)`);
// The stops of a Pickup or Delivery service's haulage, in order: the shared route (container_id NULL) or one container's
// own stops (container_id set, its shipment_haulage_records.own_stops true). purpose: lib/haulage-stops.js PURPOSES.
// The place is a customer (live profile), a facility, a GPS point or, for stops moved from the old free-text waypoints,
// a typed name and address.
await query(`CREATE TABLE IF NOT EXISTS haulage_stops (
  id             TEXT PRIMARY KEY,
  service_id     TEXT NOT NULL REFERENCES shipment_services(id) ON DELETE CASCADE,
  container_id   TEXT DEFAULT NULL,
  sequence_order INTEGER NOT NULL DEFAULT 1,
  purpose        TEXT NOT NULL DEFAULT 'OTHER',
  place_kind     TEXT NOT NULL DEFAULT 'address',
  customer_id    TEXT DEFAULT NULL,
  facility_id    TEXT DEFAULT NULL,
  place_name     TEXT NOT NULL DEFAULT '',
  place_address  TEXT NOT NULL DEFAULT '',
  unlocode       TEXT NOT NULL DEFAULT '',
  latitude       REAL DEFAULT NULL,
  longitude      REAL DEFAULT NULL,
  reference      TEXT NOT NULL DEFAULT '',
  notes          TEXT NOT NULL DEFAULT '',
  legacy_waypoint_id TEXT DEFAULT NULL,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_haulage_stops_service ON haulage_stops(service_id)`);
// Planned and typed actual times per container at a stop: "YYYY-MM-DDTHH:mm", the stop's own local time.
await query(`CREATE TABLE IF NOT EXISTS haulage_stop_times (
  stop_id      TEXT NOT NULL REFERENCES haulage_stops(id) ON DELETE CASCADE,
  container_id TEXT NOT NULL,
  planned_in   TEXT NOT NULL DEFAULT '',
  planned_out  TEXT NOT NULL DEFAULT '',
  actual_in    TEXT NOT NULL DEFAULT '',
  actual_out   TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (stop_id, container_id)
)`);
await query(`ALTER TABLE shipment_haulage_records ADD COLUMN IF NOT EXISTS own_stops BOOLEAN NOT NULL DEFAULT FALSE`);
await query(`ALTER TABLE shipment_haulage_records ADD COLUMN IF NOT EXISTS truck_plate TEXT NOT NULL DEFAULT ''`);
// The old gate in/out pair moved onto the first and last stop (decision G); kept here, shown read-only, when there were none.
await query(`ALTER TABLE shipment_haulage_records ADD COLUMN IF NOT EXISTS gate_moved BOOLEAN NOT NULL DEFAULT FALSE`);
await query(`ALTER TABLE shipment_haulage_waypoints ADD COLUMN IF NOT EXISTS migrated_stop_id TEXT NOT NULL DEFAULT ''`);

// Space holds expire (TKT-K1RODK, 2026-11-17, lib/space-holds.js). A configuration's own hold rule (off = CargoDesk's
// fixed 5 days, 7 before departure, release); a shipment's take (the configuration it was for, when) and how its
// hold ended ('' = holding or with the carrier, 'released' = back to the pool, 'flagged' = ended, still counting).
await query(`ALTER TABLE allocations ADD COLUMN IF NOT EXISTS hold_own_rule BOOLEAN NOT NULL DEFAULT FALSE`);
await query(`ALTER TABLE allocations ADD COLUMN IF NOT EXISTS hold_days INTEGER DEFAULT NULL`);
await query(`ALTER TABLE allocations ADD COLUMN IF NOT EXISTS hold_cutoff_days INTEGER DEFAULT NULL`);
await query(`ALTER TABLE allocations ADD COLUMN IF NOT EXISTS hold_action TEXT NOT NULL DEFAULT 'release'`);
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS space_hold_allocation_id TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS space_taken_at TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS space_hold_outcome TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS space_hold_ended_at TEXT NOT NULL DEFAULT ''`);

// The CarrierBooking API Hub (2026-11-27, epic TKT-88BNTD, lib/carrier-integrations/auth.js + extensions.js).
// A carrier connection's sign-in (H2, the gap review's R1): auth_type 'header' (one fixed header, as before) or 'oauth2'
// (client credentials: token_url, client_id, client_secret, oauth_scopes = the default scope, oauth_client_auth 'basic' |
// 'post'); api_key_header + api_key for the carrier's APIs that take a key (CMA CGM's KeyId). Secrets are write-only.
await query(`ALTER TABLE carrier_integrations ADD COLUMN IF NOT EXISTS auth_type TEXT NOT NULL DEFAULT 'header'`);
await query(`ALTER TABLE carrier_integrations ADD COLUMN IF NOT EXISTS token_url TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE carrier_integrations ADD COLUMN IF NOT EXISTS client_id TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE carrier_integrations ADD COLUMN IF NOT EXISTS client_secret TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE carrier_integrations ADD COLUMN IF NOT EXISTS oauth_scopes TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE carrier_integrations ADD COLUMN IF NOT EXISTS oauth_client_auth TEXT NOT NULL DEFAULT 'basic'`);
await query(`ALTER TABLE carrier_integrations ADD COLUMN IF NOT EXISTS api_key_header TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE carrier_integrations ADD COLUMN IF NOT EXISTS api_key TEXT NOT NULL DEFAULT ''`);
// A carrier's own booking fields beside the DCSA body (H1): JSON { "<extension name>": { … } }, '' = none. The booking's
// on the shipment, a container's own on the container; each checked against its extension's schema when saved.
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS carrier_extensions TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE containers ADD COLUMN IF NOT EXISTS carrier_extensions TEXT NOT NULL DEFAULT ''`);
// Every message kept twice (H1): raw_payload stays the canonical DCSA message; carrier_payload is what a carrier with its own
// API actually received or answered, in its format (carrier_format, e.g. cmacgm.bookingrequest.v1). NULL for a DCSA carrier.
await query(`ALTER TABLE edi_messages ADD COLUMN IF NOT EXISTS carrier_payload TEXT DEFAULT NULL`);
await query(`ALTER TABLE edi_messages ADD COLUMN IF NOT EXISTS carrier_format TEXT NOT NULL DEFAULT ''`);
// The demo CMA CGM (H7, lib/cma-simulator): the bookings it holds as CMA would, and its client credentials and API key (made once,
// so a connection set up against it survives a restart).
await query(`CREATE TABLE IF NOT EXISTS cma_sim_bookings (
  booking_reference   TEXT PRIMARY KEY,
  ecr                 TEXT NOT NULL DEFAULT '',
  agreement_reference TEXT NOT NULL DEFAULT '',
  behalf_of           TEXT NOT NULL DEFAULT '',
  status              TEXT NOT NULL,
  cancellation_reason TEXT NOT NULL DEFAULT '',
  request_json        TEXT NOT NULL DEFAULT '{}',
  decided_json        TEXT NOT NULL DEFAULT '',
  confirmed_at        TEXT DEFAULT NULL,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_cma_sim_bookings_agreement ON cma_sim_bookings(agreement_reference)`);
await query(`CREATE TABLE IF NOT EXISTS cma_sim_config (
  id            TEXT PRIMARY KEY,
  client_id     TEXT NOT NULL,
  client_secret TEXT NOT NULL,
  api_key       TEXT NOT NULL,
  created_at    TEXT NOT NULL
)`);

// ─── Carrier connection errors (story TKT-CDKTEN, 2026-12-01, mockup da469eb5) ────────────────────────────────────────────
// One row per failed carrier call, under its reference (CE-XXXXXX: what the user is shown, what the log line starts with, what
// the admin looks up). A repeat of the same failure on the same booking and operation counts a try on the same row. area =
// booking | si | vgm | health; resolved when a later call in that area works. Rows older than 90 days move to the archive
// database (lib/archive.js) and are kept there for good (the user's rule). Never a secret: request = method and path only.
await query(`CREATE TABLE IF NOT EXISTS carrier_call_errors (
  ref            TEXT PRIMARY KEY,
  at             TEXT NOT NULL,
  code           TEXT NOT NULL,
  received       TEXT NOT NULL DEFAULT 'no',
  carrier_code   TEXT NOT NULL DEFAULT '',
  connection_key TEXT NOT NULL DEFAULT '',
  adapter_key    TEXT NOT NULL DEFAULT '',
  operation      TEXT NOT NULL DEFAULT '',
  area           TEXT NOT NULL DEFAULT '',
  shipment_id    TEXT DEFAULT NULL,
  booking_id     TEXT DEFAULT NULL,
  user_name      TEXT NOT NULL DEFAULT '',
  http_status    INTEGER DEFAULT NULL,
  words          TEXT NOT NULL DEFAULT '',
  network_code   TEXT NOT NULL DEFAULT '',
  ms             INTEGER DEFAULT NULL,
  stage          TEXT NOT NULL DEFAULT '',
  request        TEXT NOT NULL DEFAULT '',
  answer         TEXT NOT NULL DEFAULT '',
  tries          INTEGER NOT NULL DEFAULT 1,
  last_try_at    TEXT DEFAULT NULL,
  wait_until     TEXT DEFAULT NULL,
  resolved_at    TEXT DEFAULT NULL,
  resolved_how   TEXT NOT NULL DEFAULT ''
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_carrier_call_errors_open ON carrier_call_errors(shipment_id, area, resolved_at)`);
await query(`CREATE INDEX IF NOT EXISTS idx_carrier_call_errors_at ON carrier_call_errors(at)`);
// Each carrier connection's health (System Health → Carriers): from every real call, and from the active check. state ok | failing
// | unknown; failing after two failures in a row (the user's decision 4), one alert to admins until it works again.
await query(`CREATE TABLE IF NOT EXISTS carrier_connection_health (
  connection_key       TEXT PRIMARY KEY,
  label                TEXT NOT NULL DEFAULT '',
  carrier_code         TEXT NOT NULL DEFAULT '',
  adapter_key          TEXT NOT NULL DEFAULT '',
  state                TEXT NOT NULL DEFAULT 'unknown',
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  failing_since        TEXT DEFAULT NULL,
  last_success_at      TEXT DEFAULT NULL,
  last_success_op      TEXT NOT NULL DEFAULT '',
  last_failure_at      TEXT DEFAULT NULL,
  last_failure_code    TEXT NOT NULL DEFAULT '',
  last_failure_ref     TEXT NOT NULL DEFAULT '',
  last_checked_at      TEXT DEFAULT NULL,
  last_checked_by      TEXT NOT NULL DEFAULT '',
  recovered_at         TEXT DEFAULT NULL,
  updated_at           TEXT NOT NULL
)`);

// The contract came off (validation phase 2b, TKT-VP6HMB, mockup 664CkMaM… approved 2026-12-06): JSON { contractId,
// contractRef, why (route | edit | dates | carrier), detail, by, at } while the shipment is Pending because its contract came
// off; Contracts & Schedules shows a banner for everyone until a contract is picked or the type is SPOT or Customer Own.
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS contract_removed TEXT DEFAULT NULL`);

// Splitting a shipment (C1, TKT-7ZSQ0F, mockup c5ba86a6, all 7 recommendations approved 2026-12-06): a part is a shipment of
// its own. split_from = the order's first shipment (NULL on that one); split_part = the part's number (1 on the first once it
// has been split, 2, 3 … on the parts). lib/shipment-split.js.
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS split_from TEXT DEFAULT NULL`);
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS split_part INTEGER DEFAULT NULL`);
await query(`CREATE INDEX IF NOT EXISTS idx_shipments_split_from ON shipments(split_from)`);
// Putting a part back (C1 question 6 A): the part's containers go back to the order's first shipment. The carrier is told first
// (its booking updated or amended); the part's booking is cancelled once it confirms; declined = the containers go back to the
// part. status amending | cancelling (open) → done | declined | stuck. into_booking_status: the first shipment's booking when it
// started (Pending = an update, Confirmed = an amendment), which tells which answer confirms it.
await query(`CREATE TABLE IF NOT EXISTS shipment_put_backs (
  id                  TEXT PRIMARY KEY,
  part_id             TEXT NOT NULL,
  into_id             TEXT NOT NULL,
  container_ids       TEXT NOT NULL DEFAULT '[]',
  status              TEXT NOT NULL,
  into_booking_status TEXT NOT NULL DEFAULT '',
  note                TEXT NOT NULL DEFAULT '',
  created_by          TEXT NOT NULL DEFAULT '',
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  closed_at           TEXT DEFAULT NULL
)`);
// E-mails when the carrier answers a booking (C2, the user's answers 2026-12-08: 8 A off per office until switched on; 9 B the
// recipients are typed per shipment; 10 A the BC01 attached when confirmed). lib/booking-notices.js.
// booking_notify_events: JSON list of the answers that send one; '' = all of them.
await query(`ALTER TABLE office_mail_settings ADD COLUMN IF NOT EXISTS booking_notify_enabled BOOLEAN NOT NULL DEFAULT FALSE`);
await query(`ALTER TABLE office_mail_settings ADD COLUMN IF NOT EXISTS booking_notify_events TEXT NOT NULL DEFAULT ''`);
await query(`CREATE TABLE IF NOT EXISTS shipment_notify_recipients (
  id          TEXT PRIMARY KEY,
  shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  email       TEXT NOT NULL,
  name        TEXT NOT NULL DEFAULT '',
  added_by    TEXT NOT NULL DEFAULT '',
  added_at    TEXT NOT NULL
)`);
await query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_shipment_notify_recipients_email ON shipment_notify_recipients(shipment_id, LOWER(email))`);
// One row per carrier message that e-mailed (or tried to): edi_message_id is unique, so a message is never sent twice.
await query(`CREATE TABLE IF NOT EXISTS booking_notices (
  id             TEXT PRIMARY KEY,
  shipment_id    TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  booking_id     TEXT NOT NULL DEFAULT '',
  edi_message_id TEXT NOT NULL UNIQUE,
  event          TEXT NOT NULL,
  office_id      TEXT NOT NULL DEFAULT '',
  recipients     TEXT NOT NULL DEFAULT '[]',
  cc             TEXT NOT NULL DEFAULT '',
  subject        TEXT NOT NULL DEFAULT '',
  document_id    TEXT DEFAULT NULL,
  status         TEXT NOT NULL DEFAULT 'sending',
  error          TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL,
  sent_at        TEXT DEFAULT NULL
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_booking_notices_shipment ON booking_notices(shipment_id, created_at)`);
await query(`CREATE INDEX IF NOT EXISTS idx_shipment_put_backs_part ON shipment_put_backs(part_id, status)`);
await query(`CREATE INDEX IF NOT EXISTS idx_shipment_put_backs_into ON shipment_put_backs(into_id, status)`);

// Space configuration rework (TKT-PH7H6Y, 2026-12-12, mockup 5HKaMydV; lib/space-plan.js). allocated_teu stays the typed
// Confirmed TEU. Overbooking: '' off, 'pct' = overbook_value % of the Confirmed TEU, 'teu' = overbook_value TEU on top.
// Allocated by ISO week: week_reading 'period' = the Confirmed TEU for the whole period, spread over its weeks; 'week' = the
// Confirmed TEU every week; allocation_weeks holds the planner's TEU per ISO week (the Monday), as the trade planned them.
await query(`ALTER TABLE allocations ADD COLUMN IF NOT EXISTS overbook_mode TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE allocations ADD COLUMN IF NOT EXISTS overbook_value INTEGER NOT NULL DEFAULT 0`);
await query(`ALTER TABLE allocations ADD COLUMN IF NOT EXISTS week_reading TEXT NOT NULL DEFAULT 'period'`);
await query(`CREATE TABLE IF NOT EXISTS allocation_weeks (
  allocation_id TEXT NOT NULL REFERENCES allocations(id) ON DELETE CASCADE,
  week          TEXT NOT NULL,
  teu           INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (allocation_id, week)
)`);
// Routings added to one configuration only (answer 9): a POL/POD pair, the contract untouched. A configuration's ticked
// routing ids (allocation_routings) may name these beside the contract's own lines.
await query(`CREATE TABLE IF NOT EXISTS allocation_own_routings (
  id            TEXT PRIMARY KEY,
  allocation_id TEXT NOT NULL REFERENCES allocations(id) ON DELETE CASCADE,
  pol           TEXT NOT NULL,
  pod           TEXT NOT NULL,
  created_by    TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL DEFAULT (now()::text)
)`);
await query(`CREATE INDEX IF NOT EXISTS idx_allocation_own_routings_alloc ON allocation_own_routings(allocation_id)`);
// Phase 2 (2026-12-13, ARCHITECTURE.md §8.72): the reasons a person gives, in Master Data (TKT-JD3KC8, lib/reason-codes.js);
// the reason code a shipment was booked against or without the steering with (steering_reason keeps the words); where a
// contract rate applies (S10a: '' every container, 'reefer' reefers only, 'dg' dangerous-goods containers only; once per B/L
// is the existing unit per_bl).
await query(`CREATE TABLE IF NOT EXISTS reason_codes (
  code        TEXT PRIMARY KEY,
  label       TEXT NOT NULL,
  functions   TEXT NOT NULL DEFAULT '[]',
  needs_note  BOOLEAN NOT NULL DEFAULT FALSE,
  sort        INTEGER NOT NULL DEFAULT 0,
  retired_at  TEXT DEFAULT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT DEFAULT NULL,
  updated_by  TEXT NOT NULL DEFAULT ''
)`);
// Validation phase 5, dependants (TKT-YQA22N, epic TKT-H2C02L, ARCHITECTURE.md §8.74): a shipment's problems under today's rules
// (lib/validation/check.js), kept with what caused them and raised or cleared by lib/validation/issues.js whenever something it
// relies on changes, it is saved or opened, or the hourly re-check runs. One open row per problem (cleared_at NULL); a cleared
// one stays as the record. issue_key = field:rule:leg. cause / cleared_cause: JSON { kind, key, label, by, at }.
await query(`CREATE TABLE IF NOT EXISTS validation_issues (
  id            TEXT PRIMARY KEY,
  record_type   TEXT NOT NULL DEFAULT 'shipment',
  record_id     TEXT NOT NULL,
  issue_key     TEXT NOT NULL,
  field         TEXT NOT NULL DEFAULT '',
  rule          TEXT NOT NULL DEFAULT '',
  page          TEXT NOT NULL DEFAULT '',
  message       TEXT NOT NULL DEFAULT '',
  cause         TEXT NOT NULL DEFAULT '{}',
  raised_at     TEXT NOT NULL,
  cleared_at    TEXT DEFAULT NULL,
  cleared_cause TEXT NOT NULL DEFAULT ''
)`);
await query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_validation_issues_open ON validation_issues(record_type, record_id, issue_key) WHERE cleared_at IS NULL`);
await query(`CREATE INDEX IF NOT EXISTS idx_validation_issues_record ON validation_issues(record_type, record_id)`);
// The cause's kind as a column, so the bell reads only the causes it shows (the pre-release audit of 0.91.24, A4); filled from the
// JSON for rows kept before it existed.
await query(`ALTER TABLE validation_issues ADD COLUMN IF NOT EXISTS cause_kind TEXT NOT NULL DEFAULT ''`);
await query(`UPDATE validation_issues SET cause_kind = COALESCE(cause::json->>'kind', '') WHERE cause_kind = '' AND cause LIKE '{%'`);
await query(`CREATE INDEX IF NOT EXISTS idx_validation_issues_bell ON validation_issues(cause_kind) WHERE cleared_at IS NULL`);
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS steering_reason_code TEXT NOT NULL DEFAULT ''`);
// '' or 'unsteered': booked from the contract search after "Don't use the steering" (S8); kept through later saves so the
// verdict stays "unsteered", and such a shipment holds no space configuration (D1). Cleared by a booking from Where to book.
await query(`ALTER TABLE shipments ADD COLUMN IF NOT EXISTS steering_mode TEXT NOT NULL DEFAULT ''`);
await query(`ALTER TABLE contract_rates ADD COLUMN IF NOT EXISTS applies_to TEXT NOT NULL DEFAULT ''`);

// A weekly configuration saved before the planner held its TEU every week: it is read "for each week" from now on, its weeks
// planned at that TEU, so its space doesn't change. Once per configuration (it has weeks afterwards).
{
  const { mondaysBetween } = require("./iso-week");
  const unplanned = await query(`SELECT id, allocated_teu, effective_date, end_date FROM allocations a
    WHERE a.space_basis = 'week' AND NOT EXISTS (SELECT 1 FROM allocation_weeks w WHERE w.allocation_id = a.id)`);
  for (const a of unplanned) {
    await query("UPDATE allocations SET week_reading = 'week' WHERE id = $1", [a.id]);
    for (const m of mondaysBetween(a.effective_date, a.end_date))
      await query("INSERT INTO allocation_weeks (allocation_id, week, teu) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [a.id, m, Number(a.allocated_teu) || 0]);
  }
}

}

module.exports = { initSchema };
