// The contract lookup (2026-12-21; mockup https://claude.ai/artifact/AEzqoSoEjAgKE1q61kfmWp, the user's three changes and all
// seven points decided): the contract search on a lane without steering, and after "Don't use the steering", as one table.
// Contracts grouped by contract number; each contract record (its reference) opens into the route lines it can book
// (GET /api/contracts/match answers one match per contract × routing); the space configurations that fit the shipment
// (GET /api/allocations/match) folded into the rows. Pure: src/components/shared/ContractLookup.jsx renders what this works out.
//   - Best buy rate: the server's price for the shipment's own containers (lib/contract-price.js); cheapest first, a routing
//     that can't price a container type last and not bookable (S10c); "Best rate" on the cheapest when two or more are priced.
//   - Under a contract number: how many routings it has, "2 of 3 routings fit" when only some fit the shipment (point 6).
//   - Remaining: the configuration's TEU left after pending bookings (+ its overbooking); never after "Don't use the steering"
//     (D1: an unsteered booking counts against no configuration, point 3).
//   - The skip reason (space_skip) only when the routing picked has no configuration while another row has room (point 1).
//   - A contract whose named account isn't the shipment's principal is marked, never hidden (point 7).

import { suggestAlternatives } from "./spaceSuggestions";

export const lineKey = (contractId, routingId) => `${contractId}|${routingId || ""}`;
const SEA = l => !l.legType || l.legType === "SEA";
const uniq = list => [...new Set(list.filter(Boolean))];

// How many routings a contract has: its legs' routing ids (every leg belongs to one since the routing lines rework); a legacy
// contract whose legs carry none counts as one.
export const routingCountOf = legs => Math.max(1, new Set((legs || []).map(l => l.routingId || "")).size);

// "1 routing", "3 routings", "2 of 3 routings fit".
export const routingText = (fit, all) => fit >= all ? `${all} routing${all === 1 ? "" : "s"}` : `${fit} of ${all} routings fit`;

// The routings of a contract that don't fit the shipment, as POL → POD from their sea legs (their names aren't in the match).
export function unfitRoutings(legs = [], fitIds = []) {
  const by = new Map();
  for (const l of legs) { const k = l.routingId || ""; if (!by.has(k)) by.set(k, []); by.get(k).push(l); }
  return [...by.entries()].filter(([k]) => !fitIds.includes(k)).map(([k, ls]) => {
    const sea = ls.filter(SEA).sort((a, b) => (a.legOrder ?? 0) - (b.legOrder ?? 0));
    const run = sea.length ? sea : ls;
    return { routingId: k, pol: run[0]?.pol || "", pod: run[run.length - 1]?.pod || "" };
  });
}

// A space configuration's figures for this shipment (the server's rule: free = space − confirmed − pending; room = free + the
// overbooking; lib/steering-booking.js). state: fits | into (only with the overbooking) | past (past it) | info (no containers).
export function spaceOf(alloc, teu = 0) {
  const space = Number(alloc.spaceTEU ?? alloc.allocatedTEU) || 0, overbook = Number(alloc.overbookTEU) || 0;
  const confirmed = Number(alloc.confirmedTEU) || 0, pending = Number(alloc.pendingTEU) || 0;
  const free = space - confirmed - pending, room = free + overbook;
  const state = !teu ? "info" : teu <= free ? "fits" : teu <= room ? "into" : "past";
  return { space, overbook, confirmed, pending, others: confirmed + pending, free, room, state,
    into: overbook > 0 && teu > Math.max(0, free) ? Math.min(teu, room) - Math.max(0, free) : 0, over: Math.max(0, teu - Math.max(0, room)) };
}
const takes = s => s.state === "fits" || s.state === "into" || s.state === "info";

// A contract with a named account that isn't the shipment's principal: by id when both have one, else by name.
export function notPrincipal(namedAccountId, namedAccount, principal = {}) {
  if (!namedAccountId && !namedAccount) return false;
  if (!principal.id && !principal.name) return false;
  if (namedAccountId && principal.id) return namedAccountId !== principal.id;
  return String(namedAccount || "").trim().toLowerCase() !== String(principal.name || "").trim().toLowerCase();
}

// One route line: a match (contract × routing), or a configuration whose contract the contract search didn't return.
function lineOf(m, i) {
  const all = m.matchedLegs || [];
  const sea = all.filter(SEA).length ? all.filter(SEA) : all;
  const first = sea[0] || {}, last = sea[sea.length - 1] || {};
  const pkuLeg = m.pickupLeg || (first.polCarrierHaulage ? first : null);
  const delLeg = m.deliveryLeg || (last.podCarrierHaulage ? last : null);
  const places = (list, fallback) => { const p = String(list || "").split(",").map(s => s.trim()).filter(Boolean); return p.length ? p : fallback ? [fallback] : []; };
  return {
    key: lineKey(m.id, m.routingId), order: i, match: m, contractId: m.id, routingId: m.routingId || "",
    name: m.routing?.name || "", pol: first.pol || "", polName: first.polName || "", pod: last.pod || "", podName: last.podName || "",
    vias: sea.slice(0, -1).map(l => ({ code: l.pod, name: l.podName || "" })),
    loops: uniq(sea.map(l => l.vesselService)),
    days: Number(m.routing?.transitDays) || sea.reduce((s, l) => s + (Number(l.transitDays) || 0), 0),
    linked: m.matchKind === "linked", linkedVia: [m.linkedPolVia, m.linkedPodVia].filter(Boolean),
    pku: pkuLeg ? { places: places(pkuLeg.polHaulageLocations, m.pickupLeg ? pkuLeg.pol : ""), type: pkuLeg.polLocType || "" } : null,
    del: delLeg ? { places: places(delLeg.podHaulageLocations, m.deliveryLeg ? delLeg.pod : ""), type: delLeg.podLocType || "" } : null,
    price: m.price || null, total: m.price?.complete ? m.price.totalUsd : null, missing: m.price?.missing?.length ? m.price.missing : null,
    oceanRates: m.oceanRates || [], alloc: null, space: null,
  };
}
function orphanLine(a, i) {
  return { key: lineKey(a.contractId, a.matchedRoutingId), order: 1000 + i, match: null, contractId: a.contractId, routingId: a.matchedRoutingId || "",
    name: "", pol: a.pol || "", polName: "", pod: a.pod || "", podName: "", vias: [], loops: uniq([a.loopCode]), days: 0, linked: a.matchKind === "linked", linkedVia: [],
    pku: null, del: null, price: null, total: null, missing: null, oceanRates: [], alloc: null, space: null, orphan: a };
}

const byTotal = (a, b) => (a.total ?? Infinity) - (b.total ?? Infinity) || a.order - b.order;

// matches: GET /api/contracts/match (with price and oceanRates); allocs: GET /api/allocations/match; containers: the shipment's
// (their count decides whether prices exist); teu; principal { id, name }; unsteered: after "Don't use the steering" (no space);
// steering: Where to book's answer, for "#2 on the steering"; currentSelection { contractId, routingId, allocationId }.
export function buildLookup({ matches = [], allocs = [], containers = [], teu = 0, principal = {}, unsteered = false, steering = null, currentSelection = null } = {}) {
  const hasContainers = containers.length > 0;
  const lines = (matches || []).map(lineOf);
  const orphans = [];
  if (!unsteered) {
    (allocs || []).forEach((a, i) => {
      const own = lines.filter(l => l.contractId === a.contractId);
      const covered = (a.routingIds || []).length ? own.filter(l => a.routingIds.includes(l.routingId) || l.routingId === (a.matchedRoutingId || ""))
        : own.filter(l => l.routingId === (a.matchedRoutingId || ""));
      const targets = covered.length ? covered : own.slice(0, 1);
      if (!targets.length) { const o = orphanLine(a, i); o.alloc = a; o.space = spaceOf(a, teu); orphans.push(o); return; }
      for (const l of targets) {
        const s = spaceOf(a, teu);
        // Two configurations on one routing (a customer's and everyone's): the first that takes the shipment, else the first.
        if (!l.alloc || (!takes(l.space) && takes(s))) { l.alloc = a; l.space = s; }
      }
    });
  }
  const allLines = [...lines, ...orphans];
  const ranks = {};
  for (const o of steering?.options || []) if (o.contractId && !(ranks[o.contractId] <= o.rank)) ranks[o.contractId] = o.rank;
  const sel = currentSelection;
  for (const l of allLines) l.current = !!sel && l.contractId === sel.contractId && (l.routingId || "") === (sel.routingId || "");

  // Records: one per contract (its reference), the route lines it can book.
  const records = new Map();
  for (const l of allLines) {
    if (!records.has(l.contractId)) {
      const m = l.match, k = l.orphan?.contract || {};
      records.set(l.contractId, {
        id: l.contractId, number: m?.contractNumber || l.orphan?.contractNumber || k.contractNumber || "", ref: m ? m.contractRef || "" : k.contractRef || "",
        carrierCode: m?.carrierCode || l.orphan?.carrierCode || "", namedAccount: m ? m.namedAccount || "" : k.namedAccount || "",
        namedAccountId: m ? m.namedAccountId || "" : k.namedAccountId || "", commodity: m ? m.commodityTypes || "" : k.commodityTypes || l.orphan?.commodityCode || "",
        validFrom: m?.validFrom || "", validTo: m?.validTo || "", legs: m?.legs || [], rank: ranks[l.contractId] || null, lines: [],
      });
    }
    records.get(l.contractId).lines.push(l);
  }
  for (const r of records.values()) {
    r.lines.sort(byTotal);
    r.notPrincipal = notPrincipal(r.namedAccountId, r.namedAccount, principal);
    r.routingCount = r.legs.length ? routingCountOf(r.legs) : r.lines.length;
    r.fitCount = r.lines.length;
    r.unfit = r.legs.length ? unfitRoutings(r.legs, r.lines.map(l => l.routingId)) : [];
    const priced = r.lines.filter(l => l.total != null);
    r.best = priced.length ? priced[0] : null;
    r.unpriced = hasContainers && !r.best && r.lines.some(l => l.missing) ? uniq(r.lines.flatMap(l => l.missing || [])) : null;
    r.loops = uniq(r.lines.flatMap(l => l.loops));
    r.space = (r.best?.space && r.best) ? r.best.space : r.lines.find(l => l.space)?.space || null;
    r.alloc = r.lines.find(l => l.space === r.space)?.alloc || null;
    r.order = Math.min(...r.lines.map(l => l.order));
    r.current = r.lines.some(l => l.current);
  }

  // Groups: one per contract number.
  const groups = new Map();
  for (const r of records.values()) {
    const k = r.number || r.id;
    if (!groups.has(k)) groups.set(k, { number: r.number, records: [] });
    groups.get(k).records.push(r);
  }
  const best = (a, b) => (a.best?.total ?? Infinity) - (b.best?.total ?? Infinity) || a.order - b.order;
  const out = [...groups.values()].map(g => {
    g.records.sort(best);
    g.best = g.records.map(r => r.best).filter(Boolean).sort(byTotal)[0] || null;
    g.unpriced = hasContainers && !g.best && g.records.some(r => r.unpriced) ? uniq(g.records.flatMap(r => r.unpriced || [])) : null;
    g.carrierCode = g.records[0].carrierCode;
    g.routingCount = g.records.reduce((s, r) => s + r.routingCount, 0);
    g.fitCount = g.records.reduce((s, r) => s + r.fitCount, 0);
    g.loops = uniq(g.records.flatMap(r => r.loops));
    g.rank = Math.min(...g.records.map(r => r.rank || Infinity));
    g.rank = Number.isFinite(g.rank) ? g.rank : null;
    g.order = Math.min(...g.records.map(r => r.order));
    g.current = g.records.some(r => r.current);
    return g;
  }).sort((a, b) => {
    // Cheapest first; a contract number that can't price the containers last; with no containers yet, the search's own order.
    const ka = a.best ? 0 : a.unpriced ? 2 : 1, kb = b.best ? 0 : b.unpriced ? 2 : 1;
    return ka - kb || (a.best?.total ?? 0) - (b.best?.total ?? 0) || a.order - b.order;
  });

  const priced = allLines.filter(l => l.total != null);
  const bestLine = priced.length > 1 ? [...priced].sort(byTotal)[0] : null;

  // A full (or overbooked) reference: another reference under the same contract number that fits (spaceSuggestions' checks:
  // open to the principal, the container types, DG, the TEU), with the buy price difference for this shipment.
  for (const g of out) for (const r of g.records) {
    r.suggestion = null;
    if (unsteered || !r.alloc || !r.space || !teu || (r.space.state !== "past" && r.space.state !== "into") || r.unpriced) continue;
    const alts = suggestAlternatives(allocs || [], r.alloc, { shipmentTEU: teu, principalId: principal.id || "", principalName: principal.name || "", containers }).filter(s => s.fits);
    for (const s of alts) {
      const alt = g.records.find(x => x !== r && x.alloc && x.alloc.id === s.alloc.id && (x.best || !hasContainers));
      if (!alt) continue;
      r.suggestion = { record: alt, diff: alt.best && r.best ? Math.round((alt.best.total - r.best.total) * 100) / 100 : null };
      alt.suggested = true;
      break;
    }
  }

  const lineByKey = Object.fromEntries(allLines.map(l => [l.key, l]));
  return { groups: out, lines: allLines, lineByKey, bestKey: bestLine?.key || "", hasContainers, teu, unsteered: !!unsteered,
    spaceColumn: !unsteered && allLines.some(l => l.space) };
}

// The lines whose configuration still has room for the shipment, when the line picked has none: asking the skip reason only
// then (point 1). A configuration whose contract can't price the containers isn't a real alternative.
export function roomElsewhere(model, key) {
  const picked = model?.lineByKey?.[key];
  if (!picked || picked.alloc || model.unsteered) return [];
  const need = Math.max(1, model.teu || 0);
  const seen = new Set();
  return model.lines.filter(l => {
    if (l === picked || !l.alloc || !l.space || l.space.room < need || l.missing || seen.has(l.alloc.id)) return false;
    seen.add(l.alloc.id);
    return true;
  });
}

// The Rates USD column for a record: the ocean freight of each of the shipment's container types (point 2) from the price's
// types — "priced as 40HC" for a reefer read at its dry type, "no rate" for a type it can't price — or, with no containers yet,
// the contract's own ocean freight rates. A range where the record's routings differ.
export function ratesOf(record, hasContainers) {
  const by = new Map();
  const put = (type, usd, extra = {}) => {
    const e = by.get(type) || { type, values: [], priceAs: "", missing: true };
    if (usd != null) e.values.push(usd);
    if (!extra.missing) e.missing = false;
    if (extra.priceAs && extra.priceAs !== type) e.priceAs = extra.priceAs;
    by.set(type, e);
  };
  for (const l of record.lines) {
    if (hasContainers) for (const t of l.price?.types || []) put(t.type, t.oceanUsd, { missing: t.missing, priceAs: t.priceAs });
    else for (const r of l.oceanRates || []) put(r.type || "Any", r.usd);
  }
  return [...by.values()].map(e => {
    const v = [...new Set(e.values)].sort((a, b) => a - b);
    return { type: e.type, min: v.length ? v[0] : null, max: v.length ? v[v.length - 1] : null, priceAs: e.priceAs, missing: e.missing && !v.length };
  });
}

// Which rows start open: every contract number when there are at most six, else the cheapest and the one the shipment is on;
// inside a number with several references, the reference holding the cheapest routing or the shipment's own.
export function defaultOpen(model) {
  const keys = new Set();
  const few = model.groups.length <= 6;
  for (const g of model.groups) {
    const holdsBest = g.records.some(r => r.lines.some(l => l.key === model.bestKey));
    if (few || holdsBest || g.current) keys.add(`g:${g.number}`);
    if (g.records.length > 1) for (const r of g.records)
      if (r.current || r.lines.some(l => l.key === model.bestKey) || (!model.bestKey && r === g.records[0])) keys.add(`r:${r.id}`);
  }
  return keys;
}
