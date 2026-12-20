"use strict";

// Where to book (Epic TKT-KFGL81, Story 2 TKT-BI1QS7; scope doc https://claude.ai/artifact/X9n2jk6TyGFKfbE7GsWKCy,
// approved with its mockup 2026-10-21). ONE answer to "where should this shipment be booked?", read by
// contract assignment (GET /api/where-to-book), the escalation alternatives (lib/booking-escalations.js)
// and the out-of-order check, so they can never disagree:
//   1. The line: the customer's own Lane Steering line for the trade lane on the ETD, else the line for
//      everyone (ctx.steeringFor). No line, no steered answer.
//   2. Each option in order is skipped (with the reason), full, or available. Its space is the space
//      configurations on its contract that fit the shipment (ctx.matchAllocations: route, ETD — its
//      week for weekly space —, loop, commodity): on a customer's line their own when they have some on
//      that contract, else its general space; on the line for everyone the customer's own first, then
//      everyone's. A contract that covers the route with no configuration for the shipment is order
//      only: available, no cap (decided 2026-10-21).
//   3. The pick (S6, decided 2026-12-11, phase 2 §8.72): the first option with real space for the whole
//      shipment, on its first configuration that has it; only when none has any, the first that fits
//      inside its overbooking room; else the first that can be booked at all, as an overbooking with the
//      warning. An option the contract can't price for the shipment's containers is never the pick (S10c).
// Free space = allocated − confirmed − pending (TKT-4JU8C8). Read-only: nothing is booked or saved.

const contractPrice = require("./contract-price");

module.exports = function createWhereToBook(ctx) {
  const { query, TEU_EXPR, FAK_COMMODITY } = ctx;
  const up = v => String(v || "").trim().toUpperCase();
  // A carrier-haulage end's type as a contract line states it: a classified site given by GPS
  // coordinates is a door (src/pages/shipments/ShipmentFormPage.jsx deriveHaulageNeeds, the same rule).
  const haulageEndType = t => (t === "GPS Coordinates" ? "Door" : t || "Terminal");
  const todayIso = () => new Date().toISOString().slice(0, 10);
  const fmtDate = d => d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";
  // The space for the shipment's week or the period (spaceTEU, lib/space-plan.js via ctx.matchAllocations; TKT-PH7H6Y): by
  // ISO week the planner's TEU, which is not the Confirmed TEU when it is spread over the weeks.
  const spaceOfMatch = a => Number(a.spaceTEU ?? a.allocatedTEU) || 0;
  const freeOf = a => spaceOfMatch(a) - (Number(a.confirmedTEU) || 0) - (Number(a.pendingTEU) || 0);
  // The room a configuration has for the shipment being judged: its free space, plus what of that shipment it already holds.
  const forMe = s => s.freeTEU + (Number(s.ownConfirmedTEU) || 0) + (Number(s.ownPendingTEU) || 0);
  // The same loop and commodity rules as ctx.matchAllocations.
  const fitsLoop = (a, loop) => !a.loopCode || !loop || a.loopCode === loop;
  const fitsCommodity = (a, commodity) => !a.commodityCode || a.commodityCode === FAK_COMMODITY || a.commodityCode === commodity;

  // Why a contract can't take the shipment ("" when it can), and the routing line that covers the route (its rates price the
  // shipment). A contract the remote Contract Management Service can't be asked about goes through, as the escalation
  // alternatives always let it.
  async function contractProblem(c, { date, principalId, pol, pod, haulage, allowLinked }) {
    if (!c) return { problem: "the contract no longer exists" };
    if (c.unreachable) return { problem: "" };
    if (c.status && c.status !== "Active") return { problem: `the contract is ${c.status.toLowerCase()}` };
    if ((c.validFrom && date < c.validFrom) || (c.validTo && date > c.validTo)) return { problem: `the contract runs ${fmtDate(c.validFrom)} – ${fmtDate(c.validTo)}` };
    if (c.namedAccountId && c.namedAccountId !== principalId) return { problem: `named account ${c.namedAccount || c.namedAccountId}` };
    for (const l of c.lines) if ((await ctx.findMatchingContractLegs(l.legs, { pol, pod, ...haulage, allowLinked })).length) return { problem: "", routingId: l.id };
    return { problem: c.lines.length ? `it doesn't cover ${pol} → ${pod}` : "" };
  }
  // The contract's price for the shipment's containers (S10, lib/contract-price.js); null without containers or rates to read.
  const priceOption = (c, containers, routingId, date, usd) => !containers?.length || !c || c.unreachable || !Array.isArray(c.rates) ? null
    : contractPrice.priceFor({ rates: c.rates, containers, routingId, date, usd, isOceanFreight: ctx.isOceanFreight });

  // The contract has space on the route, but none of it fits this shipment: say why.
  function spaceMismatch(configs, { loopCode, commodityCode }) {
    const loops = [...new Set(configs.map(a => a.loopCode).filter(Boolean))];
    if (loopCode && loops.length && configs.every(a => !fitsLoop(a, loopCode)))
      return `space for loop ${loops.join(", ")} only; this sailing is ${loopCode}`;
    const commodities = [...new Set(configs.map(a => a.commodityCode).filter(c => c && c !== FAK_COMMODITY))];
    return commodities.length ? `space for commodity ${commodities.join(", ")} only` : "its space doesn't fit this shipment";
  }

  // input: { customerId (the principal), pol, pod, etd, cargoReadyDate, commodityCode, loopCode, teu,
  //          needsPolHaulage, needsPodHaulage, pkuLocation, delLocation, pkuLocType, delLocType }
  async function whereToBook(input = {}) {
    const pol = up(input.pol), pod = up(input.pod);
    const date = String(input.etd || input.cargoReadyDate || "").slice(0, 10) || todayIso();
    const principalId = String(input.customerId || "");
    const loopCode = up(input.loopCode), commodityCode = String(input.commodityCode || "");
    const teu = Number(input.teu) || 0;
    // The shipment's containers price each option (S10); without them there is no price and nothing is "unpriced".
    const containers = Array.isArray(input.containers) ? input.containers : [];
    const usd = containers.length && ctx.usdConverter ? await ctx.usdConverter() : null;
    // Real space for this shipment: enough free TEU for it (S6), at least one when it has no containers yet.
    const need = teu > 0 ? teu : 1;
    const haulage = { needsPolHaulage: !!input.needsPolHaulage, needsPodHaulage: !!input.needsPodHaulage,
      pkuLocation: input.pkuLocation || "", delLocation: input.delLocation || "",
      pkuLocType: input.pkuLocType || "", delLocType: input.delLocType || "", pkuMode: input.pkuMode || "", delMode: input.delMode || "" };
    const originLane = pol ? ctx.longestLane?.(pol) || "" : "", destLane = pod ? ctx.longestLane?.(pod) || "" : "";
    const answer = { lane: originLane && destLane ? `${originLane} → ${destLane}` : "", originLane, destLane, date, teu, loopCode, line: null, options: [], pick: null };
    if (!pol || !pod || !originLane || !destLane) return answer;
    const line = ctx.steeringFor ? await ctx.steeringFor({ originLane, destLane, principalId, date }) : null;
    if (!line) return answer;
    answer.line = { id: line.id, customerId: line.customerId, customerName: line.customerName, validFrom: line.validFrom, validTo: line.validTo,
      autoSwitch: line.autoSwitch, allowLinkedPorts: !!line.allowLinkedPorts, note: line.note || "" };
    // The line's own "allow linked ports" widens its options' contract lines too (agreed 2026-11-05).
    const allowLinked = !!line.allowLinkedPorts;

    // Everything on the route for this customer on the date; loop and commodity are checked per option
    // below, so a mismatch can be named rather than the option simply having no space.
    const onRoute = await ctx.matchAllocations({ pol, pod, etd: date, principalId,
      ...(haulage.needsPolHaulage && { needsPolHaulage: "1" }), ...(haulage.needsPodHaulage && { needsPodHaulage: "1" }),
      ...(haulage.pkuLocation && { pkuLocation: haulage.pkuLocation }), ...(haulage.delLocation && { delLocation: haulage.delLocation }),
      ...(haulage.pkuLocType && { pkuLocType: haulage.pkuLocType }), ...(haulage.delLocType && { delLocType: haulage.delLocType }),
      ...(haulage.pkuMode && { pkuMode: haulage.pkuMode }), ...(haulage.delMode && { delMode: haulage.delMode }) },
      { allowLinked, shipmentId: input.shipmentId || "" });
    // A customer's own line books their own space on the option's contract when they have some there,
    // and never spills into the contract's general space once it's full; with none of their own, the
    // contract's general space (refined 2026-10-21 while building: reading only their own made such
    // an option uncapped, and broke the no-answer switch on a customer line over general space).
    const ownLine = !!line.customerId;
    for (const o of line.options) {
      const c = ctx.loadContract ? await ctx.loadContract(o.contractId) : null;
      const option = { rank: o.rank, carrierCode: o.carrierCode, contractId: o.contractId, contractNumber: o.contractNumber,
        contractRef: c && !c.unreachable ? c.info?.contractRef || "" : "", validTo: c && !c.unreachable ? c.validTo || "" : "", note: o.note || "",
        status: "available", reason: "", orderOnly: false, freeTeu: null, space: [] };
      const { problem, routingId: lineId = "" } = await contractProblem(c, { date, principalId, pol, pod, haulage, allowLinked });
      if (problem) { answer.options.push({ ...option, status: "skipped", reason: problem }); continue; }
      // The routing line that covers the route: booking an option with no space configuration (order only) books on it.
      option.routingId = lineId;
      const onThisContract = onRoute.filter(a => a.contractId === o.contractId);
      const own = ownLine ? onThisContract.filter(a => a.customerId === line.customerId) : [];
      const onContract = own.length ? own : onThisContract;
      const fitting = onContract.filter(a => fitsLoop(a, loopCode) && fitsCommodity(a, commodityCode));
      if (!fitting.length && onContract.length) {
        answer.options.push({ ...option, status: "skipped", reason: spaceMismatch(onContract, { loopCode, commodityCode }) });
        continue;
      }
      // The price for the shipment's containers on the line it would be booked on (S10); a type the contract doesn't price
      // makes the option unpriced: it can't be booked from here and is never the pick (S10c).
      const price = priceOption(c, containers, fitting[0]?.matchedRoutingId || lineId, date, usd);
      const unpriced = !!price && price.missing.length > 0;
      if (!fitting.length) { answer.options.push({ ...option, orderOnly: true, price, ...(unpriced && { status: "unpriced", reason: contractPrice.blockMessage(price.missing) }) }); continue; }
      // matchAllocations already puts the customer's own space first, then the newest period.
      // The whole picture of each configuration (2026-11-06, Contracts & Schedules' steering block shows it per option):
      // total, used (confirmed), pending split into awaiting the carrier and not booked, rejected, remaining after used.
      const space = fitting.map(a => ({ id: a.id, allocatedTEU: a.allocatedTEU, spaceTEU: spaceOfMatch(a), confirmedTEU: a.confirmedTEU, pendingTEU: a.pendingTEU, freeTEU: freeOf(a),
        awaitingCarrierTEU: a.awaitingCarrierTEU ?? 0, notBookedTEU: a.notBookedTEU ?? Math.max(0, (a.pendingTEU || 0) - (a.awaitingCarrierTEU || 0)),
        rejectedTEU: a.rejectedTEU ?? 0, remainingTEU: a.remainingTEU ?? Math.max(0, spaceOfMatch(a) - (Number(a.confirmedTEU) || 0)), contractNumber: a.contractNumber || "",
        spaceBasis: a.spaceBasis, weekReading: a.weekReading || "period", overbookMode: a.overbookMode || "", overbookValue: a.overbookValue || 0, overbookTEU: a.overbookTEU || 0,
        week: a.week || "", weekNumber: a.weekNumber ?? null, effectiveDate: a.effectiveDate, endDate: a.endDate,
        customerId: a.customerId, customerName: a.customerName, loopCode: a.loopCode, commodityCode: a.commodityCode, matchedRoutingId: a.matchedRoutingId || "",
        // How much of this (saved) shipment the figures above already hold (release audit A1): its room is the free space plus that.
        ownConfirmedTEU: a.ownConfirmedTEU || 0, ownPendingTEU: a.ownPendingTEU || 0 }));
      const free = space.reduce((n, s) => n + Math.max(0, forMe(s)), 0);
      // available: a configuration with real space for the shipment; overbooking: it fits only with a configuration's
      // overbooking room (Period; by ISO week the overbooking is planned into the weeks); full: past even that (S4, S6).
      const real = space.some(s => forMe(s) >= need), room = space.some(s => forMe(s) + (s.overbookTEU || 0) >= need);
      const status = unpriced ? "unpriced" : real ? "available" : room ? "overbooking" : "full";
      answer.options.push({ ...option, status, ...(unpriced && { reason: contractPrice.blockMessage(price.missing) }), freeTeu: free, space, price });
    }

    // The steering's pick (S6, decided 2026-12-11): down the order to the first option with real space (order only counts as
    // such); only when none has any, the first with room in its overbooking; else the first that can be booked at all, which
    // then gets the warning. An unpriced option is never the pick (S10c).
    const first = answer.options.find(o => o.status === "available");
    const inRoom = first ? null : answer.options.find(o => o.status === "overbooking");
    const fallback = first || inRoom ? null : answer.options.find(o => o.status === "full");
    const chosen = first || inRoom || fallback;
    if (chosen) {
      const on = chosen.orderOnly ? null : chosen.space.find(s => forMe(s) >= need) || chosen.space.find(s => forMe(s) + (s.overbookTEU || 0) >= need) || chosen.space[0];
      answer.pick = { rank: chosen.rank, carrierCode: chosen.carrierCode, contractId: chosen.contractId, contractNumber: chosen.contractNumber,
        allocationId: on?.id || "", routingId: on?.matchedRoutingId || chosen.routingId || "", orderOnly: chosen.orderOnly, freeTeu: on ? Math.max(0, forMe(on)) : null,
        status: chosen.status, overbooking: !!on && teu > Math.max(0, forMe(on)), allFull: !first };
    }
    // The lowest complete price among the options that can be booked: "best rate" (S10c: never an incomplete one).
    const priced = answer.options.filter(o => o.price?.complete && o.status !== "skipped" && o.status !== "unpriced");
    answer.bestRank = priced.length ? priced.reduce((b, o) => (o.price.totalUsd < b.price.totalUsd ? o : b)).rank : null;
    answer.containers = containers.length;
    return answer;
  }

  // The same answer for a saved shipment: its principal, route, ETD (else cargo-ready date), commodity,
  // TEU, the loop of its latest sailing, and the carrier haulage its Pick-up / Delivery legs ask for
  // (the rule deriveHaulageNeeds applies in the browser). opts.anyLoop: leave the loop out (an
  // escalation looks for another sailing, so the one that failed mustn't narrow it).
  async function forShipment(row, opts = {}) {
    const [{ teu } = { teu: 0 }] = await query(`SELECT COALESCE(SUM(${TEU_EXPR()}),0) AS teu FROM containers WHERE shipment_id=$1`, [row.id]);
    // The side's Carrier's Haulage leg wherever it sits (the user, 2026-11-07: Merchant's Haulage comes before it on a
    // pick-up and after it on a delivery), the same rule as deriveHaulageNeeds in the browser.
    const legs = await query("SELECT leg_type, movement_type, movement_by, pol, pod, pol_loc_type, pod_loc_type FROM shipment_legs WHERE shipment_id=$1 ORDER BY leg_order", [row.id]);
    const pku = legs.find(l => l.leg_type === "Pick-up" && l.movement_type === "Carrier's Haulage") || null;
    const del = legs.find(l => l.leg_type === "Delivery" && l.movement_type === "Carrier's Haulage") || null;
    const loopCode = opts.anyLoop || !ctx.shipmentLoopCode ? "" : await ctx.shipmentLoopCode(row.id);
    // Its containers price each option (S10).
    const containers = await query("SELECT size, type, is_dg, dg_class, dg_un_number, gross_weight_kg, volume_cbm, is_non_operating_reefer FROM containers WHERE shipment_id=$1", [row.id]);
    return whereToBook({ shipmentId: row.id, customerId: row.principal_id || "", pol: row.pol, pod: row.pod, etd: row.etd, cargoReadyDate: row.cargo_ready_date,
      commodityCode: row.commodity_code || "", loopCode, teu: Number(teu) || 0, containers,
      ...(opts.noHaulage ? {} : { needsPolHaulage: !!pku, needsPodHaulage: !!del, pkuLocation: pku?.pol || "", delLocation: del?.pod || "",
        pkuLocType: pku ? haulageEndType(pku.pol_loc_type) : "", delLocType: del ? haulageEndType(del.pod_loc_type) : "",
        pkuMode: pku?.movement_by || "", delMode: del?.movement_by || "" }) });
  }

  // ─── The steering verdict (Story 3 TKT-SQ5U6H) ─────────────────────────────────────────────────
  // Worked out and saved on the shipment whenever its contract or space is saved (never trusted from
  // a screen), because the space it was judged against changes afterwards. A verdict:
  //   steered        booked on the line, with no higher option that had space (all full: #1 or wherever)
  //   out_of_order   booked lower on the line while a higher option had space
  //   other_contract the carrier is on the line, the contract isn't, and an option had space
  //   other_carrier  a carrier that isn't on the line, while an option had space
  //   spot           bought SPOT while an option had space
  //   not_covered    no line for the lane and customer, or no option with space
  //   rebooked       moved down the line by an escalation or the no-answer switch (given by the caller)
  //   other_loop     its sailing left its space's loop, so the space was dropped (given by the caller)
  //   customer_own / no_contract   left out of the steering report
  // The reason the desk gave is kept for the not-followed ones (a reason is required on screen; the
  // server takes the booking either way: warn, never block).
  //   unsteered      booked from the contract search after "Don't use the steering" with a reason (S8, phase 2 §8.72):
  //                  shipments.steering_mode = 'unsteered' keeps it so through later saves; counted against no space (D1)
  // "Higher option with space" means real space for the shipment (S6): room in an overbooking doesn't make booking lower
  // against the steering, and booking #1 while it is full isn't either (S4).
  const NOT_FOLLOWED = ["out_of_order", "other_contract", "other_carrier", "spot", "unsteered"];
  const optionBrief = o => o ? { rank: o.rank, carrierCode: o.carrierCode, contractNumber: o.contractNumber, freeTeu: o.freeTeu, orderOnly: !!o.orderOnly } : null;

  async function judge(row) {
    const type = row.contract_type || "";
    if (type === "Customer Own") return { verdict: "customer_own" };
    if (type !== "SPOT" && (type !== "Central" || !row.contract_id)) return { verdict: "no_contract" };
    const answer = await forShipment(row);
    if (!answer.line) return { verdict: "not_covered", answer };
    const available = answer.options.filter(o => o.status === "available");
    const base = { answer, lineId: answer.line.id, options: answer.options.length };
    if (row.steering_mode === "unsteered") {
      const pick = answer.options.find(o => o.rank === answer.pick?.rank);
      const booked = answer.options.find(o => o.contractId === row.contract_id);
      return { ...base, verdict: "unsteered", rank: booked?.rank ?? null, better: optionBrief(pick) };
    }
    if (type === "SPOT") return { ...base, verdict: available.length ? "spot" : "not_covered", better: optionBrief(available[0]) };
    const booked = answer.options.find(o => o.contractId === row.contract_id);
    if (booked) {
      const higher = available.find(o => o.rank < booked.rank);
      return { ...base, verdict: higher ? "out_of_order" : "steered", rank: booked.rank, better: optionBrief(higher) };
    }
    if (!available.length) return { ...base, verdict: "not_covered" };
    return { ...base, verdict: answer.options.some(o => o.carrierCode === row.carrier_code) ? "other_contract" : "other_carrier", better: optionBrief(available[0]) };
  }

  // reasonOnly: the desk gave (or changed) its reason without changing the contract — the verdict
  // stands as judged when the contract was saved; only the reason changes.
  async function recordVerdict(shipmentId, { reason = "", verdict: given = "", actor = "", reasonOnly = false } = {}) {
    const [row] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
    if (!row) return null;
    if (reasonOnly) {
      if (!NOT_FOLLOWED.includes(row.steering_verdict)) return { verdict: row.steering_verdict || "", reason: "" };
      const why = String(reason || "").trim().slice(0, 500);
      if (why !== (row.steering_reason || "")) {
        await query("UPDATE shipments SET steering_reason=$1 WHERE id=$2", [why, shipmentId]);
        await ctx.logEvent(shipmentId, "FIELD_UPDATED", "steering_reason", row.steering_reason || null, why || null, "", actor || "");
      }
      return { verdict: row.steering_verdict, reason: why };
    }
    const j = await judge(row);
    const verdict = given || j.verdict;
    const why = NOT_FOLLOWED.includes(verdict) ? String(reason || (verdict === row.steering_verdict ? row.steering_reason : "") || "").trim().slice(0, 500) : "";
    const pick = j.better || j.options ? JSON.stringify({ ...(j.better || {}), options: j.options || 0 }) : "";
    await query(`UPDATE shipments SET steering_line_id=$1, steering_verdict=$2, steering_rank=$3, steering_pick=$4, steering_reason=$5, steering_checked_at=$6 WHERE id=$7`,
      [j.lineId || "", verdict, j.rank ?? null, pick, why, new Date().toISOString(), shipmentId]);
    // The History says when a booking didn't follow the steering, with what it would have been.
    if (NOT_FOLLOWED.includes(verdict) && (verdict !== row.steering_verdict || why !== (row.steering_reason || ""))) {
      await ctx.logEvent(shipmentId, verdict === "out_of_order" ? "BOOKED_OUT_OF_ORDER" : verdict === "unsteered" ? "BOOKED_WITHOUT_STEERING" : "BOOKED_OFF_STEERING", "steering_verdict",
        row.steering_verdict || null, verdict, JSON.stringify({ lane: j.answer?.lane || "", lineId: j.lineId || "", bookedRank: j.rank ?? null,
          contract: row.contract_type === "SPOT" ? `SPOT ${row.contract_ref || ""}`.trim() : `${row.carrier_code} ${row.contract_ref || ""}`.trim(),
          better: j.better, reason: why }), actor || "");
    }
    return { verdict, rank: j.rank ?? null, better: j.better || null, reason: why };
  }

  // A contract's price for a saved shipment's containers on its ETD (else cargo-ready date): the routing given, else the
  // contract's line that covers the shipment's route, else the contract-wide rows (lib/contract-price.js, S10). Dashboard →
  // Unsteered bookings prices the booked contract and the steering's pick with it (phase 3 of TKT-DSWSBQ). null = no price
  // (no containers, no such contract, the Contract Management Service unreachable).
  async function priceForShipment(row, contractId, routingId = "") {
    if (!row || !contractId || !ctx.loadContract) return null;
    const c = await ctx.loadContract(contractId);
    if (!c || c.unreachable) return null;
    const containers = await query("SELECT size, type, is_dg, dg_class, dg_un_number, gross_weight_kg, volume_cbm, is_non_operating_reefer FROM containers WHERE shipment_id=$1", [row.id]);
    if (!containers.length) return null;
    const date = String(row.etd || row.cargo_ready_date || "").slice(0, 10) || todayIso();
    let line = routingId || "";
    if (!line) for (const l of c.lines || []) {
      if ((await ctx.findMatchingContractLegs(l.legs, { pol: up(row.pol), pod: up(row.pod), allowLinked: true })).length) { line = l.id; break; }
    }
    return priceOption(c, containers, line, date, ctx.usdConverter ? await ctx.usdConverter() : null);
  }

  return { whereToBook, forShipment, recordVerdict, priceForShipment, NOT_FOLLOWED };
};
