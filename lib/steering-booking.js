"use strict";

// A booking made through Where to book or the contract search (phase 2 of the space configuration epic TKT-DSWSBQ,
// ARCHITECTURE.md §8.72; mockup "Space configuration, contract first", S2–S10e, D1, D3). Checked before the shipment's save
// (POST/PUT /api/shipments with bookedFrom), never on other paths (the user's answer on S10c, 2026-12-13):
//   - S10c  the contract must price every container type the shipment has (lib/contract-price.js), else 400
//           CONTRACT_UNPRICED "The contract does not support the following container types: …"
//   - S2    booking lower than an option with real space needs a reason code for steer_against
//   - S8/D1 the contract search after "Don't use the steering" needs a reason code for steer_without; the booking is
//           unsteered: steering_mode 'unsteered', and it holds no space configuration
//   - S4/S7 past a configuration's space and its overbooking, the booking needs overageAcknowledged (the warning was shown),
//           else 409 OVERAGE with the facts; into the overbooking, no warning, and History says so
// It answers what the save should store and which History events to write after it.

const contractPrice = require("./contract-price");
const BOOKED_FROM = ["where-to-book", "search"];

module.exports = function createSteeringBooking(ctx) {
  const { query, TEU_EXPR } = ctx;
  const fail = (status, body) => ({ fail: { status, body } });

  // row: the shipment as it will be (its id when it exists, principal_id, pol, pod, etd, cargo_ready_date, commodity_code,
  // allocation_id before this save). body: the save's own fields. → null (not a steering booking) | { fail } | { allocationId,
  // mode, reasonCode, reasonText, events }.
  async function check(row, body) {
    const from = String(body?.bookedFrom || "");
    if (!from) return null;
    if (!BOOKED_FROM.includes(from)) return fail(400, { error: `bookedFrom must be one of: ${BOOKED_FROM.join(", ")}` });
    const contractId = String(body.contractId || "");
    if (!contractId) return fail(400, { error: "Pick a contract to book on" });
    const contract = ctx.loadContract ? await ctx.loadContract(contractId) : null;
    if (!contract) return fail(400, { error: "contractId does not match any existing contract" });

    const containers = row.id
      ? await query("SELECT size, type, is_dg, dg_class, dg_un_number, gross_weight_kg, volume_cbm, is_non_operating_reefer FROM containers WHERE shipment_id=$1", [row.id])
      : (Array.isArray(body.containers) ? body.containers : []);
    const date = String(row.etd || row.cargo_ready_date || "").slice(0, 10);
    const teu = row.id
      ? Number((await query(`SELECT COALESCE(SUM(${TEU_EXPR()}),0) AS teu FROM containers WHERE shipment_id=$1`, [row.id]))[0]?.teu) || 0
      : containers.reduce((n, c) => n + (String(c.size) === "20" ? 1 : 2), 0);

    // S10c: every container type priced.
    if (containers.length && !contract.unreachable) {
      const usd = ctx.usdConverter ? await ctx.usdConverter() : null;
      const price = contractPrice.priceFor({ rates: contract.rates || [], containers, routingId: body.contractRoutingId || "", date, usd, isOceanFreight: ctx.isOceanFreight });
      if (price.missing.length) return fail(400, { error: contractPrice.blockMessage(price.missing), code: "CONTRACT_UNPRICED", missing: price.missing });
    }

    const wtb = ctx.whereToBook;
    const answer = !wtb ? null : row.id ? await wtb.forShipment(row)
      : await wtb.whereToBook({ customerId: row.principal_id || "", pol: row.pol, pod: row.pod, etd: row.etd, cargoReadyDate: row.cargo_ready_date,
        commodityCode: row.commodity_code || "", teu, containers });
    const out = { allocationId: String(body.allocationId || ""), mode: "", reasonCode: "", reasonText: "", events: [] };
    const reason = async fn => {
      const r = await ctx.reasonCodes.check(fn, body.steeringReasonCode, body.steeringReasonNote);
      return r.error ? fail(400, { error: r.error, code: "REASON_REQUIRED", function: fn }) : r;
    };

    if (from === "search" && answer?.line) {
      // Without the steering (S8): a reason, and no space configuration counted (D1).
      const r = await reason("steer_without");
      if (r.fail) return r;
      Object.assign(out, { mode: "unsteered", allocationId: "", reasonCode: r.code, reasonText: r.text });
      return out;
    }
    if (from === "where-to-book" && answer?.line) {
      // Against the steering (S2): a lower option while a higher one had real space for the shipment.
      const booked = answer.options.find(o => o.contractId === contractId);
      const higher = booked && answer.options.find(o => o.rank < booked.rank && o.status === "available");
      if (higher) {
        const r = await reason("steer_against");
        if (r.fail) return r;
        Object.assign(out, { reasonCode: r.code, reasonText: r.text });
      }
    }

    // The space configuration's room (S4, S7): into the overbooking is fine; past it needs the warning acknowledged.
    if (out.allocationId) {
      // Everyone else's figures, the shipment left out (release audit A1): they hold it only while its booking counts and in the
      // week it sat in before this save, so taking its whole TEU off them misjudged a rejected booking or a moved ETD.
      const a = ctx.allocationFigures ? await ctx.allocationFigures(out.allocationId, date, { exceptShipmentId: row.id || "" }) : null;
      if (a) {
        const space = Number(a.spaceTEU ?? a.allocatedTEU) || 0, ob = Number(a.overbookTEU) || 0;
        const used = (Number(a.confirmedTEU) || 0) + (Number(a.pendingTEU) || 0);
        const free = space - used, room = free + ob;
        const facts = { allocationId: a.id, carrierCode: contract.carrierCode, spaceTEU: space, overbookTEU: ob, confirmedTEU: Number(a.confirmedTEU) || 0,
          pendingTEU: Number(a.pendingTEU) || 0, shipmentTEU: teu,
          freeTEU: Math.max(0, free), roomLeft: Math.max(0, Math.min(ob, room)), overBy: Math.max(0, teu - Math.max(0, room)),
          week: a.week || "", weekNumber: a.weekNumber ?? null };
        if (teu > room) {
          if (!body.overageAcknowledged) return fail(409, { code: "OVERAGE", error: `${contract.carrierCode} may reject this booking: ${a.id} would be ${facts.overBy} TEU over its space${ob ? " and its overbooking" : ""}`, ...facts });
          out.events.push(["SPACE_OVERAGE", "space_overage", null, `${facts.overBy} TEU over`,
            { ...facts, warned: true, text: `Warned that ${contract.carrierCode} may reject the booking; booked anyway` }]);
        } else if (teu > Math.max(0, free) && ob > 0) {
          out.events.push(["BOOKED_INTO_OVERBOOKING", "allocation_id", null, out.allocationId,
            { ...facts, into: teu - Math.max(0, free), text: `${teu - Math.max(0, free)} of its ${teu} TEU in ${a.id}'s overbooking` }]);
        }
      }
    }
    return out;
  }

  // After the save: the History events the check asked for.
  async function logEvents(shipmentId, events, actor = "") {
    for (const [type, field, before, after, meta] of events || [])
      await ctx.logEvent(shipmentId, type, field, before, after, JSON.stringify(meta || {}), actor);
  }

  return { check, logEvents, BOOKED_FROM };
};
