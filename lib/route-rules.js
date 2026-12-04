"use strict";
// A shipment's route, as the server enforces it (the user's rules, 2026-11-06, "non-negotiable"). The same order and
// date rules as the browser's src/utils/legChain.js (its legChainProblems kinds "order", "dates" and, since validation
// phase 2c (2026-12-04), "handover": the legs meet); src/utils/legChain.parity.test.js runs both on the same routes, so the
// two can't drift. One rule only the server states (the browser's Contracts & Schedules refuses it in its own check):
//   • carrier: a SEA leg naming a vessel or voyage names its carrier (L1, decided 2026-11-06).
// A save is judged by routeVerdict (the user's rule, 2026-12-04: a fix always goes through): refused when it adds a
// problem, or when the route already had problems and the save fixes none of them.
//
//   • PKU, SEA, DEL: Pick-up legs first, then the sea legs, then the Delivery legs.
//   • Pick-up side: the customer's own legs (Merchant's Haulage, Customer Arranged) before the Carrier's Haulage leg,
//     which takes the container to the port of loading; at most one Carrier's Haulage leg.
//   • Delivery side: the Carrier's Haulage leg from the port of discharge first, then the customer's own legs; at most
//     one Carrier's Haulage leg. Either side may have no leg, or only one kind (a single CH pick-up, an MH delivery).
//   • Dates: no leg arrives before it departs; no leg departs before the previous one arrives (or, with no arrival
//     date on the previous leg, before it departs). An actual date (AIS, a DCSA event) is never judged against
//     another actual: both are facts nobody can change here.
//
// Legs come in camelCase (the API's and lib/mappers.js mapShipmentLeg's shape), in route order.

const ACTUAL_SOURCES = new Set(["ais", "dcsa_actual"]);
const CH = "Carrier's Haulage";
const isCustomersOwn = l => l.movementType === "Merchant's Haulage" || l.movementType === "Customer Arranged";
const typeOf = l => l.legType || "SEA";
const day = v => (v ? String(v).slice(0, 10) : "");
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const nameOf = (leg, i) => `leg ${i + 1} (${typeOf(leg)})`;
// Where a leg starts or ends, as src/utils/legChain.js pointOf: the code and its location type (a SEA leg's are terminals),
// a GPS point by its coordinates; null = not filled in yet.
const GPS_LOC_TYPE = "GPS Coordinates";
const legLocType = (leg, side) => (typeOf(leg) === "SEA" ? "Terminal" : (leg?.[`${side}LocType`] || "Terminal"));
const pointOf = (leg, side) => {
  if (leg?.[`${side}LocType`] === GPS_LOC_TYPE) {
    const lat = leg[`${side}Latitude`], lng = leg[`${side}Longitude`];
    if (lat == null || lat === "" || lng == null || lng === "") return null;
    const coords = `${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)}`;
    return { key: `GPS ${coords}`, text: `GPS ${coords}` };
  }
  const code = String(leg[side] || "").trim().toUpperCase();
  if (!code) return null;
  const type = legLocType(leg, side);
  return { key: `${code} ${type}`, text: `${code} ${type}` };
};

const ORDER_HELP = "The order is: the pick-up legs (Merchant's Haulage first, then at most one Carrier's Haulage leg to the port of loading), the sea legs, then the delivery legs (at most one Carrier's Haulage leg from the port of discharge first, then Merchant's Haulage).";

const dateOf = (leg, end) => {
  const v = day(leg[end]);
  if (!v) return null;
  const actual = ACTUAL_SOURCES.has(leg[`${end}Source`]);
  return { v, actual, label: end === "etd" ? (actual ? "ATD" : "ETD") : (actual ? "ATA" : "ETA") };
};

// legs in route order → [{ legIndex, kind: "order" | "dates", message }]
function routeProblems(legs = []) {
  const problems = [];
  const firstSea = legs.findIndex(l => typeOf(l) === "SEA");
  let lastSea = -1;
  legs.forEach((l, i) => { if (typeOf(l) === "SEA") lastSea = i; });
  const chSeen = {};
  legs.forEach((leg, i) => {
    const t = typeOf(leg);
    if (t === "Pick-up" && firstSea !== -1 && i > firstSea)
      problems.push({ legIndex: i, kind: "order",
        message: `${cap(nameOf(leg, i))} comes after a sea leg: a pick-up brings the container to the port of loading, so it goes before the sea legs.` });
    if (t === "Delivery" && lastSea !== -1 && i < lastSea)
      problems.push({ legIndex: i, kind: "order",
        message: `${cap(nameOf(leg, i))} comes before a sea leg: a delivery takes the container on from the port of discharge, so it goes after the sea legs.` });
    const prev = legs[i - 1];
    if (prev && typeOf(prev) === t && t === "Pick-up" && isCustomersOwn(leg) && !isCustomersOwn(prev))
      problems.push({ legIndex: i, kind: "order",
        message: `${cap(nameOf(leg, i))} is ${leg.movementType} after a Carrier's Haulage pick-up: the merchant's leg comes first, then the carrier's to the port.` });
    if (prev && typeOf(prev) === t && t === "Delivery" && !isCustomersOwn(leg) && isCustomersOwn(prev))
      problems.push({ legIndex: i, kind: "order",
        message: `${cap(nameOf(leg, i))} is Carrier's Haulage after a ${prev.movementType} delivery: the carrier's leg from the port comes first, then the merchant's.` });
    if ((t === "Pick-up" || t === "Delivery") && leg.movementType === CH) {
      if (chSeen[t] !== undefined)
        problems.push({ legIndex: i, kind: "order",
          message: `${cap(nameOf(leg, i))} is a second Carrier's Haulage ${t === "Pick-up" ? "pick-up" : "delivery"} (leg ${chSeen[t] + 1} is one already): a ${t === "Pick-up" ? "pick-up" : "delivery"} has at most one Carrier's Haulage leg. Make the other one Merchant's Haulage, or remove it.` });
      else chSeen[t] = i;
    }
  });
  legs.forEach((leg, i) => {
    const dep = dateOf(leg, "etd"), arr = dateOf(leg, "eta");
    if (dep && arr && !(dep.actual && arr.actual) && arr.v < dep.v)
      problems.push({ legIndex: i, kind: "dates",
        message: `${cap(nameOf(leg, i))} arrives ${arr.v} (${arr.label}), before it departs ${dep.v} (${dep.label}).` });
    if (i === 0) return;
    const prev = legs[i - 1];
    const prevArr = dateOf(prev, "eta"), prevDep = dateOf(prev, "etd"), nextDep = dateOf(leg, "etd");
    if (prevArr && nextDep && !(prevArr.actual && nextDep.actual) && nextDep.v < prevArr.v)
      problems.push({ legIndex: i, kind: "dates",
        message: `${cap(nameOf(leg, i))} departs ${nextDep.v} (${nextDep.label}), before ${nameOf(prev, i - 1)} arrives ${prevArr.v} (${prevArr.label}).` });
    else if (!prevArr && prevDep && nextDep && !(prevDep.actual && nextDep.actual) && nextDep.v < prevDep.v)
      problems.push({ legIndex: i, kind: "dates",
        message: `${cap(nameOf(leg, i))} departs ${nextDep.v} (${nextDep.label}), before ${nameOf(prev, i - 1)} even departs ${prevDep.v} (${prevDep.label}).` });
  });
  legs.forEach((leg, i) => {
    if (i === 0) return;
    const prev = legs[i - 1];
    const end = pointOf(prev, "pod"), start = pointOf(leg, "pol");
    if (end && start && end.key !== start.key)
      problems.push({ legIndex: i, kind: "handover",
        message: `${cap(nameOf(prev, i - 1))} ends at ${end.text}, but ${nameOf(leg, i)} starts at ${start.text}. ` +
          `Add a leg for the move between them, or make the two meet.` });
  });
  legs.forEach((leg, i) => {
    if (typeOf(leg) !== "SEA") return;
    if ((String(leg.vessel || "").trim() || String(leg.voyage || "").trim()) && !String(leg.carrierCode || "").trim())
      problems.push({ legIndex: i, kind: "carrier", message: `${cap(nameOf(leg, i))} has a vessel or voyage but no carrier: add the carrier.` });
  });
  return problems;
}

// The save rule for a route: before and after are routeProblems of the stored route and of the route being saved, ids the
// legs' ids in the same order (a problem is keyed by its kind and the legs it is about, so renumbering doesn't make an old
// problem new). → { ok, added, fixed }
function routeVerdict(before, beforeIds, after, afterIds) {
  const keyOf = (p, ids) => `${p.kind}:${p.kind === "handover" ? `${ids[p.legIndex - 1]}>` : ""}${ids[p.legIndex]}`;
  const had = new Set(before.map(p => keyOf(p, beforeIds))), has = new Set(after.map(p => keyOf(p, afterIds)));
  const added = after.filter(p => !had.has(keyOf(p, afterIds)));
  const fixed = before.filter(p => !has.has(keyOf(p, beforeIds)));
  return { ok: !added.length && (!after.length || fixed.length > 0), added, fixed };
}

// The refusal the API sends: what's wrong (every problem) and, for an order problem, what the order should be.
// fixFirst: the route already had these problems and the save fixed none of them (routeVerdict).
function refusal(problems, { fixFirst = false } = {}) {
  const kinds = new Set(problems.map(p => p.kind));
  const head = problems.length === 1 ? problems[0].message : `${problems.length} problems in the route. ${problems.map(p => p.message).join(" ")}`;
  const help = kinds.has("order") ? ORDER_HELP
    : kinds.has("dates") ? "Correct the dates: a leg can't leave before the leg before it."
    : kinds.has("handover") ? "Make each leg start where the one before it ends."
    : "Add the carrier of every sea leg that names a vessel or voyage.";
  const lead = fixFirst ? "The route has problems to fix first (a save that fixes one goes through)." : "The route can't be saved.";
  return { error: `${lead} ${head} ${help}`, code: "ROUTE_RULES", problems: problems.map(p => p.message), help };
}

module.exports = { routeProblems, routeVerdict, refusal, ORDER_HELP, ACTUAL_SOURCES };
