// Fixtures for the contract lookup's tests (src/utils/contractLookup.test.js, src/components/shared/ContractLookup.test.jsx), shaped
// like GET /api/contracts/match and GET /api/allocations/match answer. The seeded demo contracts on Shanghai → Jebel Ali
// (scripts/seed-contracts.js: MAEU-2026-GULF-001 with a space configuration, MSCU-2026-MEA-002, the server's prices for 2 × 40HC) and
// the mockup's example CMDU-2026-MEG-007: two references, MEG-ORIENT (full) and MEG-FAK (three routings, two fit the shipment).

const NAMES = { CNSHA: "Shanghai", SGSIN: "Singapore", AEJEA: "Jebel Ali", MYPKG: "Port Klang", CNNGB: "Ningbo" };
const leg = (pol, pod, svc, days, routingId, legOrder = 0) => ({ pol, pod, polName: NAMES[pol] || "", podName: NAMES[pod] || "", vesselService: svc, transitDays: days,
  legType: "", routingId, legOrder, polCarrierHaulage: false, podCarrierHaulage: false, polHaulageLocations: "", podHaulageLocations: "" });

export const price = (total, { missing = [], types = [] } = {}) => ({ totalUsd: total, complete: !missing.length, missing, unconverted: [], types,
  lines: [{ label: "Ocean Freight 40HC", detail: "2 × 40HC", usd: total, each: total / 2, qty: 2 }] });
const t40 = (usd, extra = {}) => ({ type: "40HC", priceAs: "40HC", count: 2, oceanUsd: usd, missing: false, ...extra });

function match({ id, number, ref = "", carrier, account = "", accountId = "", routingId, routingName, legs, allLegs, total, types, oceanRates = [], from = "2026-01-01", to = "2026-12-31" }) {
  return { id, contractNumber: number, contractRef: ref, carrierCode: carrier, namedAccount: account, namedAccountId: accountId, commodityTypes: "9999",
    validFrom: from, validTo: to, status: "Active", legs: allLegs || legs, matchedLegs: legs, pickupLeg: null, deliveryLeg: null, matchKind: "exact",
    routingId, routing: { id: routingId, name: routingName, transitDays: 0 }, linkedPolVia: null, linkedPodVia: null, rates: [],
    price: total == null ? undefined : price(total, { types }), oceanRates };
}

export const MAEU = match({ id: "CNTR-MAEUGULF", number: "MAEU-2026-GULF-001", carrier: "MAEU", account: "Orient Commodities Pte Ltd", accountId: "CUS-ORIENT",
  routingId: "CRTG-MAEUGULF", routingName: "CNSHA → SGSIN → AEJEA", legs: [leg("CNSHA", "SGSIN", "MGX", 5, "CRTG-MAEUGULF", 1), leg("SGSIN", "AEJEA", "MGX", 8, "CRTG-MAEUGULF", 2)],
  total: 2920, types: [t40(1250)], oceanRates: [{ type: "20DC", usd: 650 }, { type: "40DC", usd: 1150 }, { type: "40HC", usd: 1250 }] });
export const MSCU = match({ id: "CNTR-MSCUMEA", number: "MSCU-2026-MEA-002", carrier: "MSCU", account: "Arabian Gulf Trading", accountId: "CUS-AGT",
  routingId: "CRTG-MSCUMEA", routingName: "CNSHA → SGSIN → AEJEA", legs: [leg("CNSHA", "SGSIN", "MEX", 5, "CRTG-MSCUMEA", 1), leg("SGSIN", "AEJEA", "MEX", 8, "CRTG-MSCUMEA", 2)],
  total: 3244.03, types: [t40(1200)], from: "2026-04-01", oceanRates: [{ type: "20DC", usd: 600 }, { type: "40HC", usd: 1200 }, { type: "40RF", usd: 2800 }] });
const FAK_LEGS = [leg("CNSHA", "AEJEA", "MEG1", 14, "EX-R2"), leg("CNSHA", "MYPKG", "MEG2", 6, "EX-R3", 1), leg("MYPKG", "AEJEA", "MEG2", 11, "EX-R3", 2), leg("CNNGB", "AEJEA", "MEG1", 15, "EX-R4")];
export const MEG_ORIENT = match({ id: "EX-ORIENT", number: "CMDU-2026-MEG-007", ref: "MEG-ORIENT", carrier: "CMDU", account: "Orient Commodities Pte Ltd", accountId: "CUS-ORIENT",
  routingId: "EX-R1", routingName: "Direct", legs: [leg("CNSHA", "AEJEA", "MEG1", 14, "EX-R1")], total: 2705, types: [t40(1090)], from: "2026-07-01" });
export const MEG_FAK_DIRECT = match({ id: "EX-FAK", number: "CMDU-2026-MEG-007", ref: "MEG-FAK", carrier: "CMDU", routingId: "EX-R2", routingName: "Direct",
  legs: [FAK_LEGS[0]], allLegs: FAK_LEGS, total: 2885, types: [t40(1180)], from: "2026-07-01" });
export const MEG_FAK_PKG = match({ id: "EX-FAK", number: "CMDU-2026-MEG-007", ref: "MEG-FAK", carrier: "CMDU", routingId: "EX-R3", routingName: "via Port Klang",
  legs: [FAK_LEGS[1], FAK_LEGS[2]], allLegs: FAK_LEGS, total: 2765, types: [t40(1120)], from: "2026-07-01" });
export const MATCHES = [MSCU, MAEU, MEG_FAK_DIRECT, MEG_FAK_PKG, MEG_ORIENT];

const alloc = o => ({ rejectedTEU: 0, overbookTEU: 0, spaceBasis: "period", effectiveDate: "2026-11-01", endDate: "2026-11-30", matchKind: "exact", customerName: "",
  ...o, remainingTEU: o.allocatedTEU - o.confirmedTEU, spaceTEU: o.allocatedTEU });
export const ALC_MAEU = alloc({ id: "ALC-FQ2PT9", contractId: "CNTR-MAEUGULF", contractNumber: "MAEU-2026-GULF-001", carrierCode: "MAEU", pol: "CNSHA", pod: "AEJEA",
  allocatedTEU: 140, confirmedTEU: 10, pendingTEU: 0, rejectedTEU: 5, effectiveDate: "2026-09-01", matchedRoutingId: "CRTG-MAEUGULF", routingIds: ["CRTG-MAEUGULF"],
  customerName: "Orient Commodities Pte Ltd", contract: { contractNumber: "MAEU-2026-GULF-001", contractRef: "", namedAccountId: "CUS-ORIENT", namedAccount: "Orient Commodities Pte Ltd",
    containerTypes: ["20DC", "40DC", "40HC"], commodityTypes: "9999", dgAllowed: false, oceanRates: { "40HC": { amount: 1250, currency: "USD" } } } });
export const ALC_MEGO = alloc({ id: "ALC-MEGO", contractId: "EX-ORIENT", contractNumber: "CMDU-2026-MEG-007", carrierCode: "CMDU", pol: "CNSHA", pod: "AEJEA",
  allocatedTEU: 20, confirmedTEU: 18, pendingTEU: 2, overbookTEU: 2, matchedRoutingId: "EX-R1", routingIds: ["EX-R1"],
  contract: { contractNumber: "CMDU-2026-MEG-007", contractRef: "MEG-ORIENT", namedAccountId: "CUS-ORIENT", namedAccount: "Orient Commodities Pte Ltd",
    containerTypes: ["40HC", "45HC"], commodityTypes: "9999", dgAllowed: false, oceanRates: { "40HC": { amount: 1090, currency: "USD" } } } });
export const ALC_MEGF = alloc({ id: "ALC-MEGF", contractId: "EX-FAK", contractNumber: "CMDU-2026-MEG-007", carrierCode: "CMDU", pol: "CNSHA", pod: "AEJEA",
  allocatedTEU: 60, confirmedTEU: 30, pendingTEU: 6, matchedRoutingId: "EX-R2", routingIds: ["EX-R2", "EX-R3"],
  contract: { contractNumber: "CMDU-2026-MEG-007", contractRef: "MEG-FAK", namedAccountId: "", namedAccount: "",
    containerTypes: ["40HC", "45HC"], commodityTypes: "9999", dgAllowed: false, oceanRates: { "40HC": { amount: 1180, currency: "USD" } } } });
export const ALLOCS = [ALC_MAEU, ALC_MEGO, ALC_MEGF];

export const TWO_40HC = [{ size: "40", type: "HC" }, { size: "40", type: "HC" }];
export const PRINCIPAL = { id: "CUS-ORIENT", name: "Orient Commodities Pte Ltd" };
export const STEERING = { line: { id: "LST-1" }, options: [{ rank: 1, contractId: "CNTR-MAEUGULF" }, { rank: 2, contractId: "CNTR-MSCUMEA" }] };
