"use strict";

// ─── The contract came off (validation phase 2b, TKT-VP6HMB) ──────────────────────────────────────────────────────────
// Mockup "Before It Becomes a Shipment", https://claude.ai/artifact/664CkMaMuv7Tz3FTRaXJqc, approved as drawn 2026-12-06.
// A Central shipment whose contract comes off becomes Pending: no contract decided (the user, 2026-12-04). Why it came off
// is kept in shipments.contract_removed, so Contracts & Schedules shows a banner to everyone who opens the shipment, not only
// the person who saved. It can't be dismissed: it goes when a contract is picked or the type is set to SPOT or Customer Own.
//
// Reasons: route (Save route took it off: the route no longer fits it), dates (the cargo is ready after the ETD), carrier
// (an escalation rebooked the shipment with another carrier and no contract), edit (anything else: the type set to Pending).
// The contract change itself is on the History already (TRACKED_FIELDS contract_type / contract_id / contract_ref).

const REASONS = ["route", "edit", "dates", "carrier"];

const parse = v => { try { return v ? JSON.parse(v) : null; } catch { return null; } };

// before: the stored row { contract_id, contract_ref, allocation_id, contract_removed }; after: { contractId, contractType }
// as saved; why: { reason, detail, by, at }. → the JSON to store (it came off), null (a contract or a type settled it) or
// undefined (leave it as it is).
function nextContractRemoved(before, after, why = {}) {
  const cameOff = !!before.contract_id && !after.contractId && after.contractType === "Pending";
  if (cameOff) return JSON.stringify({
    contractId: before.contract_id, contractRef: before.contract_ref || "", spaceId: before.allocation_id || "",
    reason: REASONS.includes(why.reason) ? why.reason : "edit",
    detail: String(why.detail || "").trim().slice(0, 400),
    by: why.by || "", at: why.at || new Date().toISOString(),
  });
  const settled = !!after.contractId || after.contractType === "SPOT" || after.contractType === "Customer Own";
  if (before.contract_removed && settled) return null;
  return undefined;
}

module.exports = { REASONS, parse, nextContractRemoved };
