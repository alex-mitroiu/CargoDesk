"use strict";
// What a shipment relies on, in one place (validation phase 5, dependants, TKT-YQA22N, epic TKT-H2C02L; plan
// ~/.claude/plans/cargodesk-validation-constant.md design 5; ARCHITECTURE.md §8.74). When one of these changes, the shipments
// that rely on it are re-checked in the background (lib/validation/issues.js) and their problems raised or cleared.
//
// Each entry: label (how a cause reads: "the export office … was deactivated"), rules (the check's rules it can break,
// lib/validation/check.js; [] = no rule reads it yet, kept so the next rule has its place), and shipmentIds(query, key) → the
// open shipments (not Completed, not Cancelled) that rely on it. Phase 6 adds the rest of the app's records.

const OPEN = "COALESCE(s.status, '') NOT IN ('Completed', 'Cancelled')";
const ids = rows => [...new Set(rows.map(r => r.id))];

const DEPENDENCIES = {
  // An office deactivated or reactivated: the shipments it manages on either side (lib/validation/shipment.js office rules).
  office: {
    label: "office",
    rules: ["office-inactive", "office-unknown", "office-department"],
    shipmentIds: async (query, officeId) => ids(await query(`SELECT s.id FROM shipments s WHERE (s.emo_office_id = $1 OR s.imo_office_id = $1) AND ${OPEN}`, [officeId])),
  },
  // A Charge Codes list change (a code added, renamed or edited): the shipments with lines named the old or the new name
  // (lib/validation/cost-lines.js, K1). A line is off the list when no code (retired ones included) has its name, so the change
  // that matters is a name the list gains: the lines that carry it pass again. key: the names.
  charge_code: {
    label: "charge code",
    rules: ["charge-off-list"],
    shipmentIds: async (query, names) => {
      const list = [...new Set((Array.isArray(names) ? names : [names]).map(n => String(n || "").trim().toLowerCase()).filter(Boolean))];
      if (!list.length) return [];
      return ids(await query(`SELECT DISTINCT s.id FROM shipment_cost_lines l JOIN shipments s ON s.id = l.shipment_id
        WHERE LOWER(TRIM(l.charge_code)) IN (${list.map((_, i) => `$${i + 1}`).join(",")}) AND ${OPEN}`, list));
    },
  },
  // A carrier's times on a shipment's legs (Track & Trace, vessel schedules, port calls, arrival notices): a carrier's message is
  // never refused, so a date it brings that breaks the route shows at the field (the user's rule B, 2026-12-03). key: the
  // shipment's id.
  carrier_times: {
    label: "carrier's times",
    rules: ["route-dates", "route-handover", "eta-before-etd"],
    shipmentIds: async (query, shipmentId) => ids(await query(`SELECT s.id FROM shipments s WHERE s.id = $1 AND ${OPEN}`, [shipmentId])),
  },
  // A contract: the Central shipments booked on it. No rule reads a contract's state yet (central-contract only asks that one is
  // named, and a contract in use can't be deleted), so nothing reports a contract change: kept for phase 6 (the pre-release audit
  // of 0.91.24, A5, found it listed as read by central-contract).
  contract: {
    label: "contract",
    rules: [],
    shipmentIds: async (query, contractId) => ids(await query(`SELECT s.id FROM shipments s WHERE s.contract_id = $1 AND ${OPEN}`, [contractId])),
  },
  // Kept for phase 6: no rule reads them yet.
  customer: {
    label: "customer",
    rules: [],
    shipmentIds: async (query, customerId) => ids(await query(`SELECT s.id FROM shipments s WHERE (s.shipper_id = $1 OR s.consignee_id = $1 OR s.principal_id = $1
      OR s.notify_id = $1) AND ${OPEN}`, [customerId])),
  },
};

// The open shipments relying on `key` of `kind`; [] for a kind no rule reads (nothing to re-check) or an unknown kind.
async function dependantsOf(query, kind, key) {
  const d = DEPENDENCIES[kind];
  if (!d || !d.rules.length) return [];
  return d.shipmentIds(query, key);
}

module.exports = { DEPENDENCIES, dependantsOf };
