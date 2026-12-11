"use strict";
// A shipment's cost lines against the Charge Codes list (K1, 2026-12-08; lib/charge-codes.js). Answer 1: a line whose name
// isn't on the list is flagged and can't be posted, invoiced, adjusted, put on a statement or sent to the GL until someone
// picks a name from the list; the routes refuse with needNames. The re-check on open (lib/validation/check.js) says it once
// per page under the header (buy lines on Cost Entry, sell lines on Invoice Entry), naming the lines; each line is flagged there.
// Pure: the caller passes the list's index.

const { isListed } = require("../charge-codes");

const PAGE_COSTS = "Cost Entry";
const PAGE_INVOICES = "Invoice Entry";
// Where each type of line is shown, and the field its page marks.
const PLACES = [{ type: "BUY", page: PAGE_COSTS, field: "costLines" }, { type: "SELL", page: PAGE_INVOICES, field: "invoiceLines" }];

// lines: shipment_cost_lines rows (snake_case); idx: lib/charge-codes indexOf(). → a problem per page with such lines (0 to 2).
function costLineProblems(lines, idx) {
  if (!idx || !idx.rows.length) return [];
  const out = [];
  for (const { type, page, field } of PLACES) {
    const off = lines.filter(l => l.type === type && !isListed(idx, l.charge_code));
    if (!off.length) continue;
    const names = [...new Set(off.map(l => l.charge_code))];
    out.push({ field, rule: "charge-off-list", page, lineIds: off.map(l => l.id),
      message: `${off.length} charge${off.length === 1 ? " needs" : "s need"} a name from the Charge Codes list (${names.join(", ")}): `
        + "until then they can't be posted, invoiced, adjusted, put on a statement or sent to the GL" });
  }
  return out;
}

module.exports = { costLineProblems, PAGE_COSTS, PAGE_INVOICES };
