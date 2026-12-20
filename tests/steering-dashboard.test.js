/**
 * Dashboard → Steering's views, phase 3 of the space configuration epic TKT-DSWSBQ (story TKT-9EH01S, ARCHITECTURE.md §8.73;
 * mockup "Space configuration, contract first", D1, D2, D4–D6; lib/steering-dashboard.js, GET /api/reports/steering/unsteered,
 * /customers, /carriers, PUT /thresholds).
 *
 * Usage:
 *   node tests/steering-dashboard.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - NLRTM, USNYC in port_locations with their trade lanes (EU-N → NAM)
 *
 * One customer's own steering line EU-N → NAM: #1 MAEU (a 10 TEU space configuration, +2 TEU of overbooking), #2 MSCU (order
 * only); CMDU is off the line. Every shipment sails about 250 days out, so nothing from the other test files falls in the
 * dates the views are asked for:
 *   s1, s6  MAEU on its space configuration through Where to book (steered), 2 × 40' HC each (4 TEU)
 *   s2      MAEU from the contract search, reason Price (unsteered, 4 TEU)
 *   s3      CMDU from the contract search, reason Transit time (unsteered, 1 × 40' HC: 2 TEU)
 *   s4      cancelled
 *   s5      the customer's own contract on MAEU, 1 × 20' DC (1 TEU)
 */

import { ensureOffices } from "./helpers/offices.mjs";

const BASE = "http://localhost:3001";
let passed = 0, failed = 0;
async function request(method, path, body, token) {
  const res = await fetch(BASE + path, { method, headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    ...(body !== undefined && body !== null && { body: JSON.stringify(body) }) });
  let parsed = null;
  try { parsed = await res.json(); } catch { /* empty */ }
  return { status: res.status, body: parsed };
}
function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}
const inDays = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const stamp = String(Date.now()).slice(-6);
const ETD = 250;

(async () => {
  let token, restoreThresholds = null;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const customer = (await request("POST", "/api/customers", { companyName: `Steering Views ${stamp} BV`, city: "Rotterdam", countryIso2: "NL" }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Hudson Views ${stamp} Inc`, city: "Jersey City", countryIso2: "US" }, token)).body;
    const contract = async (carrierCode, rates) => {
      const r = await request("POST", "/api/contracts", { contractNumber: `SDV-${carrierCode}-${stamp}`, carrierCode, status: "Active", validFrom: inDays(-30), validTo: inDays(400),
        legs: [{ pol: "NLRTM", pod: "USNYC", transitDays: 10 }], rates }, token);
      if (r.status !== 201) throw new Error(`contract ${carrierCode}: ${JSON.stringify(r.body)}`);
      return r.body;
    };
    const rate = (serviceCode, amount, extra = {}) => ({ serviceCode, amount, currency: "USD", unit: "per_container", containerType: "", ...extra });
    const maeu = await contract("MAEU", [rate("OF", 1250, { containerType: "40HC" }), rate("BAF", 210)]);
    const mscu = await contract("MSCU", [rate("OF", 1200, { containerType: "40HC" })]);
    const cmdu = await contract("CMDU", [rate("OF", 1180, { containerType: "40HC" })]);
    const space = (await request("POST", "/api/allocations", { contractId: maeu.id, routingIds: [maeu.routings[0].id], customerId: customer.id, customerName: customer.companyName,
      allocatedTEU: 10, overbookMode: "teu", overbookValue: 2, effectiveDate: inDays(ETD - 10), endDate: inDays(ETD + 50), commodityCode: "9999" }, token)).body;
    assert("a 10 TEU space configuration on MAEU with 2 TEU of overbooking", !!space?.id && space.overbookTEU === 2, JSON.stringify(space));
    const line = (await request("POST", "/api/lane-steerings", { originLane: "EU-N", destLane: "NAM", customerId: customer.id, customerName: customer.companyName,
      validFrom: inDays(-7), validTo: inDays(ETD + 50), note: `Steering views test ${stamp}`,
      options: [{ carrierCode: "MAEU", contractId: maeu.id }, { carrierCode: "MSCU", contractId: mscu.id }] }, token)).body;
    assert("the customer's own steering line: #1 MAEU, #2 MSCU", !!line?.id, JSON.stringify(line));

    let seq = 0;
    const newShipment = async (containers = [["40", "HC"], ["40", "HC"]], extra = {}) => {
      const s = (await request("POST", "/api/shipments", { pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "Pending",
        etd: inDays(ETD), eta: inDays(ETD + 11), cargoReadyDate: inDays(ETD - 6), incoterm: "FOB", commodityCode: "9999",
        shipperId: customer.id, shipperName: customer.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: customer.id, principalName: customer.companyName, emoOfficeId, imoOfficeId, ...extra }, token)).body;
      if (!s?.id) throw new Error(`shipment: ${JSON.stringify(s)}`);
      for (const [size, type] of containers) await request("POST", "/api/containers", { shipmentId: s.id, containerNumber: `SDVU${stamp.slice(-4)}${String(++seq).padStart(3, "0")}`,
        size, type, cargoDescription: "Furniture, flat-packed", grossWeightKg: 9000, volumeCbm: 60, numberOfPackages: 100, packageCode: "CT" }, token);
      return s.id;
    };
    const book = (id, body) => request("PUT", `/api/shipments/${id}`, { contractType: "Central", ...body }, token);

    const s1 = await newShipment();
    const b1 = await book(s1, { contractId: maeu.id, contractRef: maeu.contractNumber, carrierCode: "MAEU", allocationId: space.id, bookedFrom: "where-to-book" });
    const s2 = await newShipment();
    const b2 = await book(s2, { contractId: maeu.id, contractRef: maeu.contractNumber, carrierCode: "MAEU", bookedFrom: "search", steeringReasonCode: "PRICE" });
    const s3 = await newShipment([["40", "HC"]]);
    const b3 = await book(s3, { contractId: cmdu.id, contractRef: cmdu.contractNumber, carrierCode: "CMDU", bookedFrom: "search", steeringReasonCode: "TRANSIT_TIME" });
    const s4 = await newShipment([["40", "HC"]]);
    const b4 = await request("PUT", `/api/shipments/${s4}`, { status: "Cancelled" }, token);
    const s5 = await newShipment([["20", "DC"]], { contractType: "Customer Own", contractRef: `OWN-${stamp}` });
    const s6 = await newShipment();
    const b6 = await book(s6, { contractId: maeu.id, contractRef: maeu.contractNumber, carrierCode: "MAEU", allocationId: space.id, bookedFrom: "where-to-book" });
    assert("the six shipments booked as planned", [b1, b2, b3, b4, b6].every(r => r.status === 200), JSON.stringify([b1, b2, b3, b4, b6].map(r => [r.status, r.body?.error])));

    const q = `from=${inDays(ETD - 5)}&to=${inDays(ETD + 5)}&lane=${encodeURIComponent("EU-N → NAM")}`;
    const custKey = `id:${customer.id}`;

    console.log("\nUnsteered bookings (D4)");
    const u = await request("GET", `/api/reports/steering/unsteered?${q}`, null, token);
    assert("200 with the dates and the lanes", u.status === 200 && u.body?.lanes?.includes("EU-N → NAM"), JSON.stringify({ st: u.status, e: u.body?.error, l: u.body?.lanes }));
    const mine = (u.body?.rows || []).filter(r => [maeu.contractNumber, cmdu.contractNumber].includes(r.contractNumber));
    const uMaeu = mine.find(r => r.contractNumber === maeu.contractNumber), uCmdu = mine.find(r => r.contractNumber === cmdu.contractNumber);
    assert("two unsteered shipments, 6 TEU", u.body?.shipments === 2 && u.body?.teu === 6, JSON.stringify({ n: u.body?.shipments, teu: u.body?.teu }));
    assert("…of the 15 TEU sailing on the lane (the cancelled one left out): 40 %", u.body?.allTeu === 15 && u.body?.teuPct === 40, JSON.stringify({ all: u.body?.allTeu, pct: u.body?.teuPct }));
    assert("MAEU's contract: #1 on the steering, 1 shipment, 4 TEU, reason Price", uMaeu?.rank === 1 && uMaeu.shipments === 1 && uMaeu.teu === 4 && uMaeu.reasons.join() === "Price", JSON.stringify(uMaeu));
    assert("…its space configuration beside it, holding the steered 8 TEU only (D1)", uMaeu?.configs?.some(c => c.id === space.id && c.confirmedTEU + c.pendingTEU === 8 && c.space === 10),
      JSON.stringify(uMaeu?.configs));
    assert("…booked on the pick itself: $0 against the pick", uMaeu?.vsUsd === 0 && uMaeu.priced === 1, JSON.stringify(uMaeu));
    assert("CMDU's: not on the steering, reason Transit time", uCmdu?.rank === null && uCmdu.reasons.join() === "Transit time", JSON.stringify(uCmdu));
    assert("…1 × 40HC at $1,180 against the pick's $1,250 + $210: −$280", uCmdu?.vsUsd === -280 && uCmdu.priced === 1, JSON.stringify(uCmdu));
    assert("the reasons are listed, never counted (S9)", Array.isArray(uMaeu?.reasons) && !uMaeu.reasonCounts);

    console.log("\nCustomer performance (D5, D6)");
    const c = await request("GET", `/api/reports/steering/customers?${q}`, null, token);
    const row = (c.body?.rows || []).find(r => r.key === custKey);
    assert("200, the customer's row", c.status === 200 && !!row, JSON.stringify({ st: c.status, e: c.body?.error }));
    assert("space held: their 10 TEU, used 0 confirmed, 8 pending", row?.held === 10 && row.used === 0 && row.pending === 8 && row.configs?.[0]?.id === space.id, JSON.stringify(row));
    assert("use 0 %: amber (under 70 %)", row?.usePct === 0 && row.lowUse === true);
    assert("6 shipments, 15 TEU (the cancelled one counted, its TEU not)", row?.shipments === 6 && row?.teu === 15, JSON.stringify({ n: row?.shipments, teu: row?.teu }));
    assert("followed the steering: 2 of the 4 on the steered lane (own contract left out)", row?.followed === 2 && row?.inRate === 4, JSON.stringify({ f: row?.followed, r: row?.inRate }));
    assert("unsteered: 2 shipments, 6 TEU, the reasons Price and Transit time", row?.unsteered === 2 && row.unsteeredTeu === 6 && [...row.reasons].sort().join() === "Price,Transit time", JSON.stringify(row?.reasons));
    assert("cancelled 1 of 6 (17 %): amber (over 10 %)", row?.cancelled === 1 && row.cancelledPct === 17 && row.manyCancelled === true, JSON.stringify({ c: row?.cancelled, p: row?.cancelledPct }));
    const split = Object.fromEntries((row?.split || []).map(p => [`${p.kind}:${p.contractNumber}`, p]));
    assert("hover: steered 8 TEU on MAEU, in their space", split[`steered:${maeu.contractNumber}`]?.teu === 8 && split[`steered:${maeu.contractNumber}`]?.inTheirSpace === space.id, JSON.stringify(row?.split));
    assert("…unsteered 4 on MAEU, 2 on CMDU, own 1", split[`unsteered:${maeu.contractNumber}`]?.teu === 4 && split[`unsteered:${cmdu.contractNumber}`]?.teu === 2
      && split[`own:OWN-${stamp}`]?.teu === 1, JSON.stringify(row?.split));
    assert("the 6-week trend: six weeks, ending with the first week of the dates", c.body?.weeks?.length === 6 && row?.trend?.length === 6, JSON.stringify(c.body?.weeks));
    assert("the thresholds: 70 % and 10 % until changed", c.body?.thresholds?.lowUsePct === 70 && c.body?.thresholds?.cancelPct === 10, JSON.stringify(c.body?.thresholds));

    const bad = await request("PUT", "/api/reports/steering/thresholds", { lowUsePct: 150 }, token);
    assert("a threshold over 100 %: refused (400)", bad.status === 400, JSON.stringify(bad.body));
    restoreThresholds = c.body?.thresholds;
    const set = await request("PUT", "/api/reports/steering/thresholds", { lowUsePct: 0, cancelPct: 20 }, token);
    assert("changed to 0 % and 20 % (an admin)", set.status === 200 && set.body?.thresholds?.lowUsePct === 0 && set.body?.thresholds?.cancelPct === 20, JSON.stringify(set.body));
    const row2 = ((await request("GET", `/api/reports/steering/customers?${q}`, null, token)).body?.rows || []).find(r => r.key === custKey);
    assert("…the customer is no longer amber on either", row2?.lowUse === false && row2?.manyCancelled === false, JSON.stringify({ l: row2?.lowUse, m: row2?.manyCancelled }));

    console.log("\nCarrier count (D2)");
    const k = await request("GET", `/api/reports/steering/carriers?${q}&carrier=MAEU,CMDU`, null, token);
    const kMaeu = (k.body?.byCarrier || []).find(r => r.carrierCode === "MAEU"), kCmdu = (k.body?.byCarrier || []).find(r => r.carrierCode === "CMDU");
    assert("200, MAEU's split: steered 8, unsteered 4, own 1", k.status === 200 && kMaeu?.steered === 8 && kMaeu.unsteered === 4 && kMaeu.own === 1 && kMaeu.total === 13, JSON.stringify(kMaeu));
    assert("…in %: 62 / 31 / 0 / 8", kMaeu?.pct?.steered === 62 && kMaeu.pct.unsteered === 31 && kMaeu.pct.own === 8, JSON.stringify(kMaeu?.pct));
    assert("CMDU: unsteered 2", kCmdu?.unsteered === 2 && kCmdu.total === 2, JSON.stringify(kCmdu));
    const kRow = (k.body?.byContract || []).find(r => r.configId === space.id);
    assert("by contract: the configuration's 10 TEU, steered 8 in its space, unsteered 4 beside it", kRow?.space === 10 && kRow.steered === 8 && kRow.unsteered === 4, JSON.stringify(kRow));
    assert("…the carrier counts 12: 2 TEU into the 2 TEU overbooking, though the space shows room", kRow?.counts === 12 && kRow.state === "overbooking" && kRow.intoOverbooking === 2,
      JSON.stringify(kRow));
    const loose = (k.body?.byContract || []).find(r => r.contractNumber === cmdu.contractNumber);
    assert("CMDU's contract, no space configuration: nothing to compare", loose?.state === "none" && loose.unsteered === 2, JSON.stringify(loose));

    console.log("\nThe dates");
    const back = await request("GET", `/api/reports/steering/customers?from=${inDays(10)}&to=${inDays(5)}`, null, token);
    assert("to before from: 400", back.status === 400, JSON.stringify(back.body));
  } catch (e) {
    console.error(`  ✗ unexpected error — ${e.stack || e.message}`); failed++;
  } finally {
    if (restoreThresholds) await request("PUT", "/api/reports/steering/thresholds", restoreThresholds, token).catch(() => {});
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
