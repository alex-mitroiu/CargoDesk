"use strict";

// A contract's price for a shipment's own containers (S10–S10e, decided 2026-12-11 on the mockup "Space configuration, contract
// first"; phase 2 of the space configuration epic TKT-DSWSBQ, ARCHITECTURE.md §8.72). Pure: the caller gives the contract's
// rate rows, the shipment's containers, the date and a USD converter.
//   S10   each container type's rate × how many the shipment has (2 × 40DC prices the 40DC rows only), plus every charge for
//         that type or for all types; per-B/L charges once; per kg / per cbm on the containers' weight / volume; USD only.
//   S10a  a row says where it applies: every container (''), reefers only ('reefer'), dangerous-goods containers only ('dg');
//         once per B/L is the row's unit (per_bl).
//   S10b  a reefer is priced at the rows for its own type when the contract has them, else at its dry type's (20 → 20DC,
//         40 → 40HC, 45 → 45HC) plus the reefer rows.
//   S10c  a container type the contract doesn't price is `missing`: the total is incomplete, never "best", and Where to book
//         and the contract search refuse the booking ("The contract does not support the following container types: …").
//   S10d  a non-operating reefer (a reefer box shipped dry) is priced as its dry type, without the reefer rows. (A separate
//         price for a non-operating reefer isn't something a rate row can say; it uses the dry type's.)
//   S10e  the rows valid on the shipment's ETD, else on its cargo-ready date.
// A flat ocean-freight row (no container type) prices every type, as the contract picker has always read it. Rows of a routing
// count only when that routing is the one booked; rows with no routing always.

const { isoEquipmentCode } = require("./dcsa/codes");

const OCEAN_FREIGHT = new Set(["OF", "OCF", "OCEAN FREIGHT"]);
const DRY_OF_REEFER = { 20: "20DC", 40: "40HC", 45: "45HC" };
const round2 = v => Math.round(v * 100) / 100;

const typeOf = c => `${c.size || ""}${String(c.type || "").toUpperCase()}`;
const isReefer = c => { const t = String(c.type || "").toUpperCase(); if (t === "RF" || t === "RH") return true; const iso = isoEquipmentCode(typeOf(c)); return !!iso && iso[2] === "R"; };
const isDg = c => !!(c.isDg || c.is_dg || c.dgClass || c.dg_class || c.dgUnNumber || c.dg_un_number);
const weightOf = c => Number(c.grossWeightKg ?? c.gross_weight_kg) || 0;
const volumeOf = c => Number(c.volumeCbm ?? c.volume_cbm) || 0;
const norOf = c => !!(c.isNonOperatingReefer ?? c.is_non_operating_reefer);

// rates: mapRate rows ({ serviceCode, description, amount, currency, unit, containerType, validFrom, validTo, routingId,
// appliesTo }). containers: the shipment's (camelCase or raw rows). usd(amount, currency) → USD or null (no rate known).
// isOceanFreight(serviceCode) → whether a row is ocean freight (defaults to OF / OCF / "Ocean Freight").
function priceFor({ rates = [], containers = [], routingId = "", date = "", usd, isOceanFreight } = {}) {
  const ofTest = isOceanFreight || (code => OCEAN_FREIGHT.has(String(code || "").trim().toUpperCase()));
  const conv = usd || ((a, cur) => (!cur || cur === "USD" ? a : null));
  const routings = [...new Set(rates.map(r => r.routingId || "").filter(Boolean))];
  const onRouting = routingId || (rates.some(r => !r.routingId) ? "" : routings[0] || "");
  const live = rates.filter(r => (!r.routingId || r.routingId === onRouting)
    && (!date || ((!r.validFrom || r.validFrom <= date) && (!r.validTo || r.validTo >= date))));
  const unit = r => r.unit || "per_container";
  const appliesTo = r => r.appliesTo || "";
  const fits = (r, c) => appliesTo(r) === "" || (appliesTo(r) === "reefer" ? isReefer(c) && !norOf(c) : appliesTo(r) === "dg" ? isDg(c) : false);
  const forType = t => live.filter(r => String(r.containerType || "").toUpperCase() === t && unit(r) === "per_container");
  const flatOf = live.filter(r => !r.containerType && unit(r) === "per_container" && ofTest(r.serviceCode) && appliesTo(r) === "");

  const lines = [], missing = [], unconverted = [];
  // Each container type's ocean freight, as the price reads it (the contract lookup's Rates USD column, 2026-12-21): its own rate,
  // or the dry type's for a reefer without rows of its own (priceAs), or none (missing). USD each; null when it can't be converted.
  const types = [];
  let total = 0;
  const add = (r, qty, detail) => {
    const each = conv(Number(r.amount) || 0, r.currency || "USD");
    const label = r.description || r.serviceCode || "Charge";
    if (each == null) { unconverted.push(r.currency); lines.push({ label, detail, usd: null, currency: r.currency, note: `no ${r.currency} rate` }); return; }
    const v = round2(each * qty);
    total += v;
    lines.push({ label, detail, usd: v, each: round2(each), qty, serviceCode: r.serviceCode || "", containerType: r.containerType || "" });
  };

  // Group the containers by how each is priced: its own type, or (a reefer without its own rows, a non-operating reefer) its
  // dry type. A group the contract can't price at all is missing.
  const groups = new Map();
  for (const c of containers) {
    const own = typeOf(c), reefer = isReefer(c), nor = reefer && norOf(c);
    const dry = DRY_OF_REEFER[c.size] || own;
    const ownRows = forType(own).filter(r => fits(r, c));
    const priceAs = nor ? dry : reefer && !ownRows.length ? dry : own;
    const key = `${own}|${priceAs}|${nor ? "nor" : reefer ? "rf" : ""}`;
    if (!groups.has(key)) groups.set(key, { own, priceAs, sample: c, list: [] });
    groups.get(key).list.push(c);
  }
  const oceanUsdOf = rows => {
    const of = rows.filter(r => ofTest(r.serviceCode));
    if (!of.length) return null;
    const each = of.map(r => conv(Number(r.amount) || 0, r.currency || "USD"));
    return each.some(v => v == null) ? null : round2(each.reduce((s, v) => s + v, 0));
  };
  for (const g of groups.values()) {
    const rows = forType(g.priceAs).filter(r => fits(r, g.sample));
    const n = g.list.length;
    if (rows.length) {
      rows.forEach(r => add(r, n, `${n} × ${g.priceAs}${g.priceAs !== g.own ? ` (for ${g.own})` : ""}`));
      types.push({ type: g.own, priceAs: g.priceAs, count: n, oceanUsd: oceanUsdOf(rows), missing: false });
    } else if (flatOf.length) {
      flatOf.forEach(r => add(r, n, `${n} × ${g.own}`));
      types.push({ type: g.own, priceAs: g.own, count: n, oceanUsd: oceanUsdOf(flatOf), missing: false });
    } else {
      missing.push(g.own);
      types.push({ type: g.own, priceAs: g.own, count: n, oceanUsd: null, missing: true });
    }
  }

  // Charges for every type (no container type): per container on those they apply to, per B/L once, per kg / per cbm.
  const flatOfIds = new Set(flatOf);
  for (const r of live.filter(x => !x.containerType)) {
    const on = containers.filter(c => fits(r, c));
    if (!on.length) continue;
    const u = unit(r);
    if (u === "per_bl") add(r, 1, "per B/L");
    else if (u === "per_kg") add(r, on.reduce((s, c) => s + weightOf(c), 0), "per kg of cargo");
    else if (u === "per_cbm") add(r, on.reduce((s, c) => s + volumeOf(c), 0), "per cbm of cargo");
    else if (flatOfIds.has(r)) {
      // The flat ocean freight was counted above for the types without their own rows; here only it applies to none.
      continue;
    } else add(r, on.length, `${on.length} × every container`);
  }
  // Type-specific per-B/L rows: once when the shipment has that type.
  for (const r of live.filter(x => x.containerType && unit(x) === "per_bl")) {
    if (containers.some(c => typeOf(c) === String(r.containerType).toUpperCase() && fits(r, c))) add(r, 1, `per B/L (${r.containerType})`);
  }
  return { totalUsd: round2(total), lines, missing: [...new Set(missing)], unconverted: [...new Set(unconverted)], types,
    complete: !missing.length && !unconverted.length && containers.length > 0 };
}

// A contract's ocean freight per container type in USD, on one routing and date (the rows priceFor would read): what the contract
// lookup shows before the shipment has containers. [{ type, usd }] by type; type '' = a flat rate for every type; usd null when its
// currency can't be converted. Several rows for one type (a routing's and a contract-wide one) are listed each.
function oceanRates({ rates = [], routingId = "", date = "", usd, isOceanFreight } = {}) {
  const ofTest = isOceanFreight || (code => OCEAN_FREIGHT.has(String(code || "").trim().toUpperCase()));
  const conv = usd || ((a, cur) => (!cur || cur === "USD" ? a : null));
  const routings = [...new Set(rates.map(r => r.routingId || "").filter(Boolean))];
  const onRouting = routingId || (rates.some(r => !r.routingId) ? "" : routings[0] || "");
  return rates
    .filter(r => (!r.routingId || r.routingId === onRouting) && (r.unit || "per_container") === "per_container" && !(r.appliesTo || "")
      && ofTest(r.serviceCode) && (!date || ((!r.validFrom || r.validFrom <= date) && (!r.validTo || r.validTo >= date))))
    .map(r => { const v = conv(Number(r.amount) || 0, r.currency || "USD"); return { type: String(r.containerType || "").toUpperCase(), usd: v == null ? null : round2(v) }; })
    .sort((a, b) => a.type.localeCompare(b.type));
}

const blockMessage = missing => `The contract does not support the following container types: ${missing.join(", ")}.`;

// A typed shipment's containers as a query parameter (the New Shipment form's, before any is saved): one token per container,
// "40HC,40HC,20DC", with -DG for a dangerous-goods container and -NOR for a non-operating reefer ("40RF-NOR", "20DC-DG").
// The browser's twin is containersParam in src/utils/steeringBooking.js.
function containersFromParam(text) {
  return String(text || "").split(",").map(t => t.trim().toUpperCase()).filter(t => /^(20|40|45)[A-Z]{2}(-(DG|NOR))*$/.test(t))
    .map(t => { const [type, ...flags] = t.split("-"); return { size: type.slice(0, 2), type: type.slice(2), isDg: flags.includes("DG"), isNonOperatingReefer: flags.includes("NOR") }; });
}

module.exports = { priceFor, oceanRates, blockMessage, containersFromParam, typeOf, isReefer, isDg, DRY_OF_REEFER, OCEAN_FREIGHT };
