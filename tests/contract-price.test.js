/**
 * A contract's price for a shipment's own containers (S10–S10e, phase 2 of epic TKT-DSWSBQ, ARCHITECTURE.md §8.72;
 * lib/contract-price.js). Pure: no server needed.
 *
 * Usage:
 *   node tests/contract-price.test.js
 *
 * The user's worked example from their copy, MSCU-2026-MEA-002 (decided 2026-12-11): 2 × 40DC = $3,044; 1 × 40RF + 1 × 40HC =
 * $4,844 (AED at the dirham's peg, 3.6725 a dollar).
 */

const { priceFor, blockMessage } = require("../lib/contract-price");

let passed = 0, failed = 0;
function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}
const usd = (a, cur) => (!cur || cur === "USD" ? a : cur === "AED" ? a / 3.6725 : cur === "EUR" ? a / 0.92 : null);
const row = (serviceCode, amount, extra = {}) => ({ serviceCode, description: extra.description || serviceCode, amount, currency: "USD", unit: "per_container", containerType: "", ...extra });
const MSC = [
  row("OF", 600, { containerType: "20DC", description: "Ocean Freight 20DC" }),
  row("OF", 1100, { containerType: "40DC", description: "Ocean Freight 40DC" }),
  row("OF", 1200, { containerType: "40HC", description: "Ocean Freight 40HC" }),
  row("OF", 2800, { containerType: "40RF", description: "Ocean Freight 40RF" }),
  row("BAF", 200), row("THC", 130, { description: "THC Origin — Shanghai" }),
  row("THC", 180, { currency: "AED", description: "THC Destination — Jebel Ali" }), row("ISPS", 18),
  row("BL", 50, { unit: "per_bl", description: "Bill of Lading Fee" }),
];
const ctr = (size, type, extra = {}) => ({ size, type, ...extra });

console.log("\nThe user's MSCU-2026-MEA-002 example (S10)");
const dry = priceFor({ rates: MSC, containers: [ctr("40", "DC"), ctr("40", "DC")], usd });
assert("2 × 40DC = $3,044", Math.round(dry.totalUsd) === 3044 && dry.complete, JSON.stringify(dry.totalUsd));
assert("…the 40DC rate twice, nothing of the other types", dry.lines.some(l => l.label === "Ocean Freight 40DC" && l.qty === 2) && !dry.lines.some(l => /20DC|40HC|40RF/.test(l.label)));
assert("…the AED charge converted, not read as dollars", dry.lines.some(l => /Jebel Ali/.test(l.label) && Math.round(l.usd) === 98));
assert("…the B/L fee once", dry.lines.filter(l => l.label === "Bill of Lading Fee").length === 1 && dry.lines.find(l => l.label === "Bill of Lading Fee").qty === 1);
const mixed = priceFor({ rates: MSC, containers: [ctr("40", "RF"), ctr("40", "HC")], usd });
assert("1 × 40RF + 1 × 40HC = $4,844 (the reefer at its own 40RF rate, S10b)", Math.round(mixed.totalUsd) === 4844 && mixed.complete, JSON.stringify(mixed.totalUsd));

console.log("\nA type the contract doesn't price (S10c)");
const noRate = priceFor({ rates: MSC.filter(r => r.containerType !== "20DC"), containers: [ctr("20", "DC"), ctr("20", "DC")], usd });
assert("20DC is missing, the total incomplete", noRate.missing.join() === "20DC" && !noRate.complete);
assert("the message names it", blockMessage(noRate.missing) === "The contract does not support the following container types: 20DC.");
const flatOf = priceFor({ rates: [row("OF", 1500)], containers: [ctr("45", "HC")], usd });
assert("a flat ocean-freight row (no type) prices every type", flatOf.complete && flatOf.totalUsd === 1500);
assert("no rates at all: every type missing", priceFor({ rates: [], containers: [ctr("40", "HC")], usd }).missing.join() === "40HC");

console.log("\nReefers, non-operating reefers and dangerous goods (S10a, S10b, S10d)");
const dryPlusReefer = [row("OF", 1200, { containerType: "40HC" }), row("RS", 300, { appliesTo: "reefer", description: "Reefer surcharge" }),
  row("DG", 250, { appliesTo: "dg", description: "DG surcharge" }), row("BAF", 100)];
const rf = priceFor({ rates: dryPlusReefer, containers: [ctr("40", "RF")], usd });
assert("a reefer with no rate of its own: its dry type (40HC) plus the reefer rows", rf.complete && rf.totalUsd === 1200 + 300 + 100, JSON.stringify(rf.lines));
const nor = priceFor({ rates: dryPlusReefer, containers: [ctr("40", "RF", { isNonOperatingReefer: true })], usd });
assert("a non-operating reefer: as its dry type, no reefer rows", nor.complete && nor.totalUsd === 1200 + 100, JSON.stringify(nor.lines));
const dg = priceFor({ rates: dryPlusReefer, containers: [ctr("40", "HC", { isDg: true }), ctr("40", "HC")], usd });
assert("a DG row on the DG container only", dg.totalUsd === 2400 + 250 + 200 && dg.lines.find(l => l.label === "DG surcharge").qty === 1, JSON.stringify(dg.lines));

console.log("\nValidity, routing, weight and currency (S10e)");
const dated = [row("OF", 1000, { containerType: "40HC", validTo: "2026-12-31" }), row("OF", 1300, { containerType: "40HC", validFrom: "2027-01-01" })];
assert("the rows valid on the date", priceFor({ rates: dated, containers: [ctr("40", "HC")], date: "2027-02-01", usd }).totalUsd === 1300
  && priceFor({ rates: dated, containers: [ctr("40", "HC")], date: "2026-11-01", usd }).totalUsd === 1000);
const routed = [row("OF", 900, { containerType: "40HC", routingId: "R-A" }), row("OF", 950, { containerType: "40HC", routingId: "R-B" }), row("DOC", 40, { unit: "per_bl" })];
assert("the booked routing's rows plus the contract-wide ones", priceFor({ rates: routed, containers: [ctr("40", "HC")], routingId: "R-B", usd }).totalUsd === 990);
const perKg = priceFor({ rates: [row("OF", 1000, { containerType: "40HC" }), row("WS", 0.02, { unit: "per_kg", description: "Weight surcharge" })],
  containers: [ctr("40", "HC", { grossWeightKg: 12000 })], usd });
assert("a per-kg charge on the cargo's weight", Math.round(perKg.totalUsd) === 1240, JSON.stringify(perKg.totalUsd));
const odd = priceFor({ rates: [row("OF", 1000, { containerType: "40HC", currency: "XYZ" })], containers: [ctr("40", "HC")], usd });
assert("a currency with no rate is not converted, not counted 1:1", odd.unconverted.join() === "XYZ" && odd.totalUsd === 0 && !odd.complete);

console.log("\nEach type's ocean freight, and the rates before there are containers (the contract lookup, 2026-12-21)");
const typesOf = p => Object.fromEntries(p.types.map(t => [t.type, t]));
const mixT = typesOf(priceFor({ rates: MSC, containers: [ctr("40", "RF"), ctr("40", "HC"), ctr("40", "HC")], usd }));
assert("types: each container type once, with its count and its own ocean freight", mixT["40RF"].oceanUsd === 2800 && mixT["40RF"].priceAs === "40RF"
  && mixT["40HC"].count === 2 && mixT["40HC"].oceanUsd === 1200 && !mixT["40HC"].missing, JSON.stringify(mixT));
const rfT = typesOf(priceFor({ rates: dryPlusReefer, containers: [ctr("40", "RF")], usd }));
assert("types: a reefer without rows of its own reads its dry type's ocean freight", rfT["40RF"].priceAs === "40HC" && rfT["40RF"].oceanUsd === 1200, JSON.stringify(rfT));
const missT = typesOf(priceFor({ rates: MSC, containers: [ctr("45", "HC")], usd }));
assert("types: a type the contract doesn't price is missing, with no ocean freight", missT["45HC"].missing && missT["45HC"].oceanUsd === null, JSON.stringify(missT));
const flatT = typesOf(priceFor({ rates: [row("OF", 1500)], containers: [ctr("45", "HC")], usd }));
assert("types: a flat ocean freight row prices the type", flatT["45HC"].oceanUsd === 1500 && !flatT["45HC"].missing, JSON.stringify(flatT));
const { oceanRates } = require("../lib/contract-price");
const msOcean = oceanRates({ rates: MSC, usd });
assert("oceanRates: the per-type ocean freight rows, by type, surcharges left out",
  msOcean.map(r => `${r.type}:${r.usd}`).join() === "20DC:600,40DC:1100,40HC:1200,40RF:2800", JSON.stringify(msOcean));
assert("oceanRates: the booked routing's rows plus the contract-wide ones, on the date",
  oceanRates({ rates: routed, routingId: "R-B", usd }).map(r => r.usd).join() === "950"
  && oceanRates({ rates: dated, date: "2027-02-01", usd }).map(r => r.usd).join() === "1300");
assert("oceanRates: converted to USD; an unknown currency gives null, never 1:1",
  oceanRates({ rates: [row("OF", 3672.5, { containerType: "40HC", currency: "AED" })], usd })[0].usd === 1000
  && oceanRates({ rates: [row("OF", 1000, { containerType: "40HC", currency: "XYZ" })], usd })[0].usd === null);
assert("oceanRates: a reefer-only or per-B/L ocean freight row isn't a per-type rate",
  oceanRates({ rates: [row("OF", 300, { containerType: "40HC", appliesTo: "reefer" }), row("OF", 90, { unit: "per_bl" })], usd }).length === 0);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
