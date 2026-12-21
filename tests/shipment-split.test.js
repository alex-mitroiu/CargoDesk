/**
 * Splitting a shipment (C1, TKT-7ZSQ0F; mockup c5ba86a6, all seven recommendations approved 2026-12-06; lib/shipment-split.js).
 * A part is a shipment of its own, linked to the order's first shipment (split_from) and numbered (split_part). It copies the
 * shipment (parties, offices, contract, space, services with their vendor, the route, the sailing chosen), never its booking,
 * documents or messages; the contract's lines are worked out again on both; containers with an event, a VGM sent, or under
 * Shipping Instructions or a House B/L that are out can't move.
 *
 * Usage:
 *   node tests/shipment-split.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001 (demo schedules on, as by default, for "the next sailing")
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - NLRTM, USNYC in port_locations (the reference data)
 */

import { ensureOffices } from "./helpers/offices.mjs";

const BASE = "http://localhost:3001";
let passed = 0, failed = 0;

async function request(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    ...(body !== undefined && body !== null && { body: JSON.stringify(body) }),
  });
  let parsed = null;
  try { parsed = await res.json(); } catch { /* empty */ }
  return { status: res.status, body: parsed };
}
function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}
const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
const inDays = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const VALID_TO = `${new Date().getFullYear() + 2}-12-31`;
const list = b => (Array.isArray(b) ? b : (b?.results ?? []));

(async () => {
  const cleanup = { shipments: [], customers: [], contracts: [] };
  let token;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body?.token;
    if (!token) throw new Error("login failed");
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    // A contract with an ocean freight rate per container, so the contract's lines show the split.
    const contract = (await request("POST", "/api/contracts", { contractNumber: `SPLIT-${rand}`, carrierCode: "MAEU", status: "Active",
      validFrom: inDays(-30), validTo: VALID_TO, legs: [{ pol: "NLRTM", pod: "USNYC" }],
      rates: [{ serviceCode: "OF", amount: 1000, currency: "USD", unit: "per_container", containerType: "" }] }, token)).body;
    if (!contract?.id) throw new Error(`contract not created: ${JSON.stringify(contract)}`);
    cleanup.contracts.push(contract.id);
    const shipper = (await request("POST", "/api/customers", { companyName: `Van Leeuwen Meubelen ${rand} BV` }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Hudson Home Imports ${rand} Inc` }, token)).body;
    const broker = (await request("POST", "/api/customers", { companyName: `Harbor Customs Brokers ${rand} LLC` }, token)).body;
    cleanup.customers.push(shipper.id, consignee.id, broker.id);

    const created = await request("POST", "/api/shipments", {
      pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "Central", contractId: contract.id, contractRef: contract.contractNumber,
      etd: inDays(14), eta: inDays(26), cargoReadyDate: inDays(8), incoterm: "FOB", commodityCode: "9999",
      shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
      principalId: consignee.id, principalName: consignee.companyName, emoOfficeId, imoOfficeId,
    }, token);
    if (created.status !== 201) throw new Error(`shipment not created: ${created.status} ${JSON.stringify(created.body)}`);
    const A = created.body.id;
    cleanup.shipments.push(A);
    const ctr = [];
    for (let i = 0; i < 5; i++) {
      const c = await request("POST", "/api/containers", { shipmentId: A, containerNumber: `MSKU${rand.slice(0, 3)}${String(1000 + i)}`.slice(0, 11), size: "40", type: "HC",
        hsCode: "940360", cargoDescription: "Wooden dining furniture", grossWeightKg: 12000 + i * 100, volumeCbm: 66, numberOfPackages: 120, packageCode: "PK" }, token);
      if (c.status !== 201) throw new Error(`container ${i}: ${c.status} ${JSON.stringify(c.body)}`);
      ctr.push(c.body);
    }
    await request("POST", `/api/shipments/${A}/legs`, { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC", etd: inDays(14), eta: inDays(26),
      carrierCode: "MAEU", vessel: "MAERSK KENSINGTON", vesselImo: "9333022", voyage: `${rand.slice(0, 3)}W` }, token);
    const sailed = await request("POST", `/api/shipments/${A}/schedules`, { carrier: "MAEU", vesselName: "MAERSK KENSINGTON", vesselImo: "9333022",
      voyageNumber: `${rand.slice(0, 3)}W`, service: "AE1", pol: "NLRTM", pod: "USNYC", etd: inDays(14), eta: inDays(26), transitDays: 12 }, token);
    assert("the original has a sailing (POST …/schedules, now ctx.saveSailingFor)", sailed.status === 201, JSON.stringify(sailed.body).slice(0, 200));
    await request("POST", `/api/shipments/${A}/services`, { side: "Export", serviceType: "Pickup", vendorName: "Rijnmond Trucking BV", requestedDate: inDays(9) }, token);
    await request("POST", `/api/shipments/${A}/parties`, { role: "Customs Broker (Import)", customerId: broker.id, customerName: broker.companyName }, token);
    const costA0 = list((await request("GET", `/api/shipments/${A}/cost-lines`, null, token)).body);
    assert("the original's contract lines are there", costA0.some(l => l.type === "BUY" && l.chargeCode === "Ocean Freight"), JSON.stringify(costA0.map(l => [l.type, l.chargeCode, l.amount])));
    // The first container has been picked up empty: it can't move.
    await request("POST", `/api/shipments/${A}/containers/${ctr[0].id}/events`, { eventType: "Empty Pickup", occurredAt: `${inDays(-1)}T08:00`, location: "NLRTM" }, token);

    console.log("\nWhat the split dialog is told");
    assert("a shipment never split has no parts", (await request("GET", `/api/shipments/${A}/parts`, null, token)).body?.parts?.length === 0);
    const opts = (await request("GET", `/api/shipments/${A}/split`, null, token)).body;
    assert("its five containers", opts.containers?.length === 5, JSON.stringify(opts.containers?.length));
    const lockedRow = opts.containers.find(c => c.id === ctr[0].id);
    assert("the one picked up empty says why it stays", /Empty Pickup on .*: it stays/.test(lockedRow?.lockedReason || ""), lockedRow?.lockedReason);
    assert("the others can move", opts.containers.filter(c => !c.lockedReason).length === 4);
    assert("the same sailing is offered", opts.sailings.same?.vesselName === "MAERSK KENSINGTON", JSON.stringify(opts.sailings.same));
    assert("nothing sent to the carrier yet", opts.booking.state === "none", JSON.stringify(opts.booking));

    console.log("\nWhat a split refuses");
    const split = body => request("POST", `/api/shipments/${A}/split`, body, token);
    assert("no containers (400)", (await split({ containerIds: [], sailing: "same" })).status === 400);
    assert("every container (400: leave at least one)", /Leave at least one container/.test((await split({ containerIds: ctr.map(c => c.id), sailing: "same" })).body?.error || ""));
    const lockedTry = await split({ containerIds: [ctr[0].id, ctr[1].id], sailing: "same" });
    assert("one that can't move (409 SPLIT_LOCKED)", lockedTry.status === 409 && lockedTry.body?.code === "SPLIT_LOCKED", JSON.stringify(lockedTry.body));
    assert("a container of another shipment (400)", (await split({ containerIds: ["CTR-NOPE"], sailing: "same" })).status === 400);
    assert("an unknown sailing choice (400)", (await split({ containerIds: [ctr[1].id], sailing: "tomorrow" })).status === 400);

    console.log("\nSplit two containers onto the same sailing");
    const r1 = await split({ containerIds: [ctr[3].id, ctr[4].id], sailing: "same" });
    assert("split (201): part 2 of the order", r1.status === 201 && r1.body.part === 2 && r1.body.rootId === A, JSON.stringify(r1.body).slice(0, 300));
    const B = r1.body.partId;
    if (B) cleanup.shipments.push(B);
    const sA = (await request("GET", `/api/shipments/${A}`, null, token)).body, sB = (await request("GET", `/api/shipments/${B}`, null, token)).body;
    assert("the original becomes part 1 of 2", sA.splitPart === 1 && sA.splitParts === 2 && !sA.splitFrom, JSON.stringify([sA.splitPart, sA.splitParts, sA.splitFrom]));
    assert("the new part: a new SHP number, part 2, linked to the original", /^SHP-[A-Z0-9]+$/.test(B) && sB.splitPart === 2 && sB.splitFrom === A, JSON.stringify([B, sB.splitPart, sB.splitFrom]));
    assert("it copies the parties, Incoterm, commodity, offices and contract", sB.shipperId === shipper.id && sB.consigneeId === consignee.id && sB.incoterm === "FOB"
      && sB.commodityCode === "9999" && sB.emoOfficeId === emoOfficeId && sB.imoOfficeId === imoOfficeId && sB.contractId === contract.id && sB.contractType === "Central",
      JSON.stringify({ s: sB.shipperId, i: sB.incoterm, e: sB.emoOfficeId, c: sB.contractId }));
    assert("…and none of its numbers: no booking reference or B/L number", !sB.bookingRef && !sB.blNumber);
    const ctrsA = list((await request("GET", `/api/containers?shipmentId=${A}`, null, token)).body), ctrsB = list((await request("GET", `/api/containers?shipmentId=${B}`, null, token)).body);
    assert("the two containers moved; three stay", ctrsB.length === 2 && ctrsA.length === 3 && ctrsB.every(c => [ctr[3].id, ctr[4].id].includes(c.id)),
      JSON.stringify([ctrsA.length, ctrsB.length]));
    const partiesB = list((await request("GET", `/api/shipments/${B}/parties`, null, token)).body);
    assert("the additional party comes with it", partiesB.some(p => p.role === "Customs Broker (Import)" && p.customerId === broker.id), JSON.stringify(partiesB));
    const svcB = list((await request("GET", `/api/shipments/${B}/services`, null, token)).body);
    assert("the Pickup service comes with its trucker, as Requested", svcB.some(s => s.serviceType === "Pickup" && s.vendorName === "Rijnmond Trucking BV" && s.status === "Requested"),
      JSON.stringify(svcB.map(s => [s.serviceType, s.vendorName, s.status])));
    const schedB = list((await request("GET", `/api/shipments/${B}/schedules`, null, token)).body);
    assert("the same sailing", schedB.length === 1 && schedB[0].vesselName === "MAERSK KENSINGTON", JSON.stringify(schedB.map(s => s.vesselName)));
    const parts = (await request("GET", `/api/shipments/${B}/parts`, null, token)).body;
    assert("the order's parts, from either one", parts.rootId === A && parts.parts.map(p => p.id).join() === [A, B].join(), JSON.stringify(parts));
    const evA = list((await request("GET", `/api/shipments/${A}/events?types=SHIPMENT_SPLIT`, null, token)).body)[0];
    assert("the original's History: which containers left, to which part", evA?.newValue === B && evA.meta?.containers?.length === 2, JSON.stringify(evA));
    const evB = list((await request("GET", `/api/shipments/${B}/events?types=SHIPMENT_CREATED`, null, token)).body)[0];
    assert("the part's History starts with where it came from", evB?.meta?.source === "split" && evB.meta.splitFrom === A, JSON.stringify(evB?.meta));
    const ofOf = async id => list((await request("GET", `/api/shipments/${id}/cost-lines`, null, token)).body)
      .filter(l => l.type === "BUY" && l.chargeCode === "Ocean Freight").reduce((n, l) => n + Number(l.amount || 0), 0);
    assert("the contract's lines on the part: 2 containers × 1,000", (await ofOf(B)) === 2000, String(await ofOf(B)));
    assert("…and on the original, worked out again: 3 × 1,000", (await ofOf(A)) === 3000, String(await ofOf(A)));

    console.log("\nA part split again, its sailing picked later");
    const r2 = await request("POST", `/api/shipments/${B}/split`, { containerIds: [ctr[4].id], sailing: "later" }, token);
    assert("split (201): part 3 of the same order", r2.status === 201 && r2.body.part === 3 && r2.body.rootId === A, JSON.stringify(r2.body).slice(0, 200));
    const C = r2.body.partId;
    if (C) cleanup.shipments.push(C);
    const sC = (await request("GET", `/api/shipments/${C}`, null, token)).body;
    assert("linked to the order's first shipment, not to part 2", sC.splitFrom === A && sC.splitPart === 3);
    const legsC = list((await request("GET", `/api/shipments/${C}/legs`, null, token)).body);
    assert("its route without a vessel or dates yet", legsC.some(l => l.legType === "SEA") && legsC.filter(l => l.legType === "SEA").every(l => !l.vessel && !l.etd),
      JSON.stringify(legsC.map(l => [l.legType, l.vessel, l.etd])));
    assert("no sailing saved", list((await request("GET", `/api/shipments/${C}/schedules`, null, token)).body).length === 0);
    assert("three parts now", (await request("GET", `/api/shipments/${A}/parts`, null, token)).body?.parts?.length === 3);
    const listed = list((await request("GET", `/api/shipments?search=${A}&limit=5`, null, token)).body).find(s => s.id === A);
    assert("the Shipments list knows the parts (1 of 3)", !listed || (listed.splitPart === 1 && listed.splitParts === 3), JSON.stringify(listed && [listed.splitPart, listed.splitParts]));

    console.log("\nThe next sailing");
    const opts2 = (await request("GET", `/api/shipments/${A}/split`, null, token)).body;
    // The catalog holds the original's own sailing; the carrier's (here the demo) later ones are searched too (carrierSailings merges both, TKT-YX752L).
    assert("the carrier's next sailing is offered, past the original's own", !!opts2.sailings.next && opts2.sailings.next.etd > inDays(14), JSON.stringify(opts2.sailings));
    if (opts2.sailings.next) {
      const r3 = await split({ containerIds: [ctr[2].id], sailing: "next" });
      assert("split onto the carrier's next sailing (201)", r3.status === 201, JSON.stringify(r3.body).slice(0, 200));
      if (r3.body?.partId) cleanup.shipments.push(r3.body.partId);
      const schedD = list((await request("GET", `/api/shipments/${r3.body.partId}/schedules`, null, token)).body);
      assert("…saved as its sailing, after the original's", schedD.length === 1 && schedD[0].etd > inDays(14) && schedD[0].vesselName === opts2.sailings.next.vesselName,
        JSON.stringify(schedD.map(s => [s.vesselName, s.etd])));
    } else {
      const r3 = await split({ containerIds: [ctr[2].id], sailing: "next" });
      assert("no next sailing: refused, pick it later (409)", r3.status === 409, JSON.stringify(r3.body));
    }

    console.log("\nA locked part can't be split");
    await request("PUT", `/api/shipments/${C}`, { ...sC, status: "Cancelled" }, token);
    const locked = await request("POST", `/api/shipments/${C}/split`, { containerIds: [ctr[4].id], sailing: "later" }, token);
    assert("a Cancelled part (409)", locked.status === 409, JSON.stringify(locked.body));
  } catch (e) {
    console.error("\nFatal:", e.stack || e.message);
    failed++;
  } finally {
    if (token) {
      for (const id of cleanup.shipments.reverse()) await request("DELETE", `/api/shipments/${id}`, null, token);
      for (const id of cleanup.contracts) await request("DELETE", `/api/contracts/${id}`, null, token);
      for (const id of cleanup.customers) await request("DELETE", `/api/customers/${id}`, null, token);
    }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
