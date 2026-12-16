/**
 * Steering on the shipment, phase 2 of the space configuration epic TKT-DSWSBQ (ARCHITECTURE.md §8.72; mockup "Space
 * configuration, contract first", S1–S10e, D1, D3; lib/where-to-book.js, lib/steering-booking.js, lib/contract-price.js).
 *
 * Usage:
 *   node tests/where-to-book-phase2.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - NLRTM, USNYC in port_locations with their trade lanes (EU-N → NAM)
 *
 * One customer's own steering line EU-N → NAM: #1 MAEU (a space configuration of 4 TEU, +4 TEU of overbooking, no 20DC rate),
 * #2 MSCU (no space configuration: order only). CMDU is off the line (the contract search). Each case books a complete Central
 * shipment of 2 × 40' HC (4 TEU) unless it says otherwise.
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
const list = b => (Array.isArray(b) ? b : (b?.results ?? []));

(async () => {
  let token;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const customer = (await request("POST", "/api/customers", { companyName: `Steering Phase Two ${stamp} BV`, city: "Rotterdam", countryIso2: "NL" }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Hudson Phase Two ${stamp} Inc`, city: "Jersey City", countryIso2: "US" }, token)).body;
    const contract = async (carrierCode, rates) => {
      const r = await request("POST", "/api/contracts", { contractNumber: `WTB2-${carrierCode}-${stamp}`, carrierCode, status: "Active", validFrom: inDays(-30), validTo: inDays(365),
        legs: [{ pol: "NLRTM", pod: "USNYC", transitDays: 10 }], rates }, token);
      if (r.status !== 201) throw new Error(`contract ${carrierCode}: ${JSON.stringify(r.body)}`);
      return r.body;
    };
    const rate = (serviceCode, amount, extra = {}) => ({ serviceCode, amount, currency: "USD", unit: "per_container", containerType: "", ...extra });
    const maeu = await contract("MAEU", [rate("OF", 1250, { containerType: "40HC" }), rate("BAF", 210)]);
    const mscu = await contract("MSCU", [rate("OF", 600, { containerType: "20DC" }), rate("OF", 1200, { containerType: "40HC" }), rate("BAF", 200),
      rate("THC", 180, { currency: "AED" }), rate("BL", 50, { unit: "per_bl" })]);
    const cmdu = await contract("CMDU", [rate("OF", 1180, { containerType: "40HC" })]);
    const space = (await request("POST", "/api/allocations", { contractId: maeu.id, routingIds: [maeu.routings[0].id], customerId: customer.id, customerName: customer.companyName,
      allocatedTEU: 4, overbookMode: "teu", overbookValue: 4, effectiveDate: inDays(-7), endDate: inDays(120), commodityCode: "9999" }, token)).body;
    assert("a 4 TEU space configuration on MAEU with 4 TEU of overbooking", !!space?.id && space.overbookTEU === 4, JSON.stringify(space));
    const line = (await request("POST", "/api/lane-steerings", { originLane: "EU-N", destLane: "NAM", customerId: customer.id, customerName: customer.companyName,
      validFrom: inDays(-7), validTo: inDays(120), note: `Phase 2 test ${stamp}`,
      options: [{ carrierCode: "MAEU", contractId: maeu.id }, { carrierCode: "MSCU", contractId: mscu.id }] }, token)).body;
    assert("the customer's own steering line: #1 MAEU, #2 MSCU", !!line?.id, JSON.stringify(line));

    let seq = 0;
    const newShipment = async (types = ["HC", "HC"], size = "40") => {
      const s = (await request("POST", "/api/shipments", { pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "Pending",
        etd: inDays(20), eta: inDays(31), cargoReadyDate: inDays(14), incoterm: "FOB", commodityCode: "9999",
        shipperId: customer.id, shipperName: customer.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: customer.id, principalName: customer.companyName, emoOfficeId, imoOfficeId }, token)).body;
      if (!s?.id) throw new Error(`shipment: ${JSON.stringify(s)}`);
      for (const t of types) await request("POST", "/api/containers", { shipmentId: s.id, containerNumber: `WTBU${stamp.slice(-4)}${String(++seq).padStart(3, "0")}`,
        size, type: t, cargoDescription: "Furniture, flat-packed", grossWeightKg: 9000, volumeCbm: 60, numberOfPackages: 100, packageCode: "CT" }, token);
      return s.id;
    };
    const where = async id => (await request("GET", `/api/where-to-book?shipmentId=${id}`, null, token)).body;
    const book = (id, body) => request("PUT", `/api/shipments/${id}`, { contractType: "Central", ...body }, token);
    const shipment = async id => (await request("GET", `/api/shipments/${id}`, null, token)).body;
    const events = async id => list((await request("GET", `/api/shipments/${id}/events?limit=100`, null, token)).body).map(e => e.eventType || e.event_type);

    console.log("\nThe options and their price for the shipment's own containers (S10)");
    const s1 = await newShipment();
    const w1 = await where(s1);
    const o1 = w1?.options?.find(o => o.rank === 1), o2 = w1?.options?.find(o => o.rank === 2);
    assert("#1 has real space for the 4 TEU: available, and the pick", o1?.status === "available" && w1.pick?.rank === 1, JSON.stringify({ s: o1?.status, pick: w1?.pick }));
    assert("#1's buy for 2 × 40HC: 2 × 1,250 + 2 × 210 = $2,920", o1?.price?.complete && Math.round(o1.price.totalUsd) === 2920, JSON.stringify(o1?.price));
    assert("#2's: 2 × 1,200 + 2 × (200 + AED 180) + 50 = $2,948 (AED at its peg, not as dollars)", Math.round(o2?.price?.totalUsd) === 2948, JSON.stringify(o2?.price?.totalUsd));
    assert("…best rate #1", w1?.bestRank === 1);

    console.log("\nAgainst the steering needs a reason (S2)");
    const r1 = await book(s1, { contractId: mscu.id, contractRef: mscu.contractNumber, carrierCode: "MSCU", bookedFrom: "where-to-book" });
    assert("booking #2 while #1 has real space, no reason: refused (400)", r1.status === 400 && r1.body?.code === "REASON_REQUIRED", JSON.stringify(r1.body));
    const otherNoNote = await book(s1, { contractId: mscu.id, contractRef: mscu.contractNumber, carrierCode: "MSCU", bookedFrom: "where-to-book", steeringReasonCode: "OTHER" });
    assert("Other without a note: refused", otherNoNote.status === 400 && /needs a few words/.test(otherNoNote.body?.error || ""), JSON.stringify(otherNoNote.body));
    const r2 = await book(s1, { contractId: mscu.id, contractRef: mscu.contractNumber, carrierCode: "MSCU", bookedFrom: "where-to-book", steeringReasonCode: "TRANSIT_TIME" });
    const after1 = await shipment(s1);
    assert("with a reason code: booked, out of order, the reason kept", r2.status === 200 && after1.steeringVerdict === "out_of_order" && after1.steeringReason === "Transit time"
      && after1.steeringReasonCode === "TRANSIT_TIME", JSON.stringify({ st: r2.status, v: after1.steeringVerdict, r: after1.steeringReason, e: r2.body?.error }));
    assert("History: Booked out of order", (await events(s1)).includes("BOOKED_OUT_OF_ORDER"));

    console.log("\nOn the pick, then into the overbooking (S4, S6)");
    const s2 = await newShipment();
    const r3 = await book(s2, { contractId: maeu.id, contractRef: maeu.contractNumber, carrierCode: "MAEU", allocationId: space.id, bookedFrom: "where-to-book" });
    assert("#1 on its space: booked, steered", r3.status === 200 && (await shipment(s2)).steeringVerdict === "steered", JSON.stringify(r3.body?.error || ""));
    const s3 = await newShipment();
    const w3 = await where(s3);
    assert("#1 now fits only in its overbooking; the pick moves to #2, order only (real space first, S6)",
      w3?.options?.find(o => o.rank === 1)?.status === "overbooking" && w3?.pick?.rank === 2, JSON.stringify({ o1: w3?.options?.find(o => o.rank === 1)?.status, pick: w3?.pick?.rank }));
    const r4 = await book(s3, { contractId: maeu.id, contractRef: maeu.contractNumber, carrierCode: "MAEU", allocationId: space.id, bookedFrom: "where-to-book" });
    const sh3 = await shipment(s3);
    assert("booking #1 inside its overbooking: no reason, no warning, not against the steering", r4.status === 200 && sh3.steeringVerdict === "steered",
      JSON.stringify({ st: r4.status, v: sh3.steeringVerdict, e: r4.body?.error }));
    assert("History: Booked into the overbooking", (await events(s3)).includes("BOOKED_INTO_OVERBOOKING"));
    assert("its badge: In overbooking", sh3.spaceBadge === "overbooking", sh3.spaceBadge);
    const chk3 = (await request("GET", `/api/shipments/${s3}/space-check`, null, token)).body;
    assert("space check: into the overbooking, not over", chk3?.intoOverbooking === true && chk3?.over === false, JSON.stringify(chk3));

    console.log("\nPast the overbooking: a warning, never a block (S4, S7)");
    const s4 = await newShipment();
    const r5 = await book(s4, { contractId: maeu.id, contractRef: maeu.contractNumber, carrierCode: "MAEU", allocationId: space.id, bookedFrom: "where-to-book" });
    assert("not acknowledged: 409 OVERAGE with the facts", r5.status === 409 && r5.body?.code === "OVERAGE" && r5.body?.overBy === 4 && r5.body?.carrierCode === "MAEU", JSON.stringify(r5.body));
    const r6 = await book(s4, { contractId: maeu.id, contractRef: maeu.contractNumber, carrierCode: "MAEU", allocationId: space.id, bookedFrom: "where-to-book", overageAcknowledged: true });
    assert("acknowledged (Book anyway): booked", r6.status === 200, JSON.stringify(r6.body));
    assert("History: Space overage", (await events(s4)).includes("SPACE_OVERAGE"));
    assert("its badge: Space exceeded", (await shipment(s4)).spaceBadge === "exceeded");
    const chk4 = (await request("GET", `/api/shipments/${s4}/space-check`, null, token)).body;
    assert("space check at Send: still over by 4", chk4?.over === true && chk4?.overBy === 4, JSON.stringify(chk4));

    console.log("\nWithout the steering: a reason, and no space counted (S8, S9, D1)");
    const s5 = await newShipment();
    const r7 = await book(s5, { contractId: cmdu.id, contractRef: cmdu.contractNumber, carrierCode: "CMDU", bookedFrom: "search" });
    assert("from the search with no reason: refused", r7.status === 400 && r7.body?.code === "REASON_REQUIRED", JSON.stringify(r7.body));
    const r8 = await book(s5, { contractId: maeu.id, contractRef: maeu.contractNumber, carrierCode: "MAEU", allocationId: space.id, bookedFrom: "search", steeringReasonCode: "PRICE" });
    const sh5 = await shipment(s5);
    assert("with a reason, even on a steered contract: booked unsteered, no space configuration (D1)", r8.status === 200 && !sh5.allocationId && sh5.steeringMode === "unsteered"
      && sh5.steeringVerdict === "unsteered" && sh5.steeringReason === "Price", JSON.stringify({ st: r8.status, a: sh5.allocationId, m: sh5.steeringMode, v: sh5.steeringVerdict, e: r8.body?.error }));
    assert("History: Booked without steering", (await events(s5)).includes("BOOKED_WITHOUT_STEERING"));
    await request("PUT", `/api/shipments/${s5}`, { contractNotes: "Checked with the customer" }, token);
    assert("a later save keeps it unsteered", (await shipment(s5)).steeringVerdict === "unsteered");
    const cfgNow = (await request("GET", `/api/allocations/${space.id}`, null, token)).body;
    assert("…and its 4 TEU are on no configuration: MAEU's still holds 12 (s2, s3, s4)", Number(cfgNow?.confirmedTEU || 0) + Number(cfgNow?.pendingTEU || 0) === 12, JSON.stringify(cfgNow));

    console.log("\nA container type the contract doesn't price (S10c)");
    const s6 = await newShipment(["DC", "DC"], "20");
    const w6 = await where(s6);
    const o61 = w6?.options?.find(o => o.rank === 1);
    assert("#1 (no 20DC rate) is unpriced, never the pick", o61?.status === "unpriced" && w6?.pick?.rank === 2
      && o61?.reason === "The contract does not support the following container types: 20DC.", JSON.stringify({ s: o61?.status, r: o61?.reason, pick: w6?.pick?.rank }));
    const r9 = await book(s6, { contractId: maeu.id, contractRef: maeu.contractNumber, carrierCode: "MAEU", bookedFrom: "where-to-book" });
    assert("booking it from Where to book: refused with the message", r9.status === 400 && r9.body?.code === "CONTRACT_UNPRICED" && /20DC/.test(r9.body?.error || ""), JSON.stringify(r9.body));
    // An escalation is another path (the user's answer on S10c): the option stays usable there, the price problem in its note.
    const alt6 = (await request("GET", `/api/shipments/${s6}/escalation/alternatives`, null, token)).body;
    const a61 = alt6?.options?.find(o => o.rank === 1);
    assert("the escalation's alternatives: #1 still usable, its note says what it doesn't price", a61?.usable === true && a61?.status === "unpriced" && /20DC/.test(a61?.note || ""),
      JSON.stringify(a61));
    const r10 = await book(s6, { contractId: maeu.id, contractRef: maeu.contractNumber, carrierCode: "MAEU" });
    assert("other paths unchanged (the user's answer): a plain save still takes it", r10.status === 200, JSON.stringify(r10.body?.error || ""));

    console.log("\nThe contract search's price (S10)");
    const m = list((await request("GET", `/api/contracts/match?pol=NLRTM&pod=USNYC&etd=${inDays(20)}&containers=20DC,20DC`, null, token)).body);
    const mm = m.find(x => x.id === maeu.id), ms = m.find(x => x.id === mscu.id);
    assert("MAEU: 20DC missing; MSCU priced: 2 × 600 + 2 × (200 + AED 180) + 50", mm?.price?.missing?.join() === "20DC" && Math.round(ms?.price?.totalUsd) === 1748,
      JSON.stringify({ m: mm?.price?.missing, s: ms?.price?.totalUsd }));
    const typed = (await request("GET", `/api/where-to-book?customerId=${customer.id}&pol=NLRTM&pod=USNYC&etd=${inDays(20)}&teu=2&containers=40HC`, null, token)).body;
    assert("typed values (the New Shipment form) are priced too", Math.round(typed?.options?.find(o => o.rank === 1)?.price?.totalUsd) === 1460, JSON.stringify(typed?.options?.[0]?.price));
  } catch (e) {
    console.error("\nFatal:", e.message);
    failed++;
  } finally {
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
