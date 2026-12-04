/**
 * Space holds expire (TKT-K1RODK, Epic TKT-MPE4LK; plan board https://claude.ai/artifact/1NxW2Na8KtWLVbvLTSwMSq,
 * agreed 2026-11-17). lib/space-holds.js + routes/space-holds.js:
 *   - the rule: a hold ends at the earlier of 5 days after taking the space and 7 days before departure, never
 *     before the day after it was taken; a configuration's own rule replaces both, and may flag instead of release;
 *   - linking a shipment to a configuration records the take (History SPACE_HOLD_SET);
 *   - the sweep releases a due hold: the shipment stops counting (pending, the badge of the others), History
 *     SPACE_HOLD_ENDED; with "flag only" it keeps counting;
 *   - sending the booking request takes the space again (SPACE_HOLD_RETAKEN) and it counts as awaiting the carrier;
 *   - the configuration's form fields are validated, and a save that leaves them out keeps them;
 *   - the bell lists a hold that ended.
 * Dated 2028 so no other space is in the way; the configurations use an own rule of 0 days so a hold is due today.
 *
 * Usage:
 *   node tests/space-holds.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001, not in production (the built-in DCSA carrier answers the booking)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import { createRequire } from "module";
import { ensureOffices } from "./helpers/offices.mjs";

const require = createRequire(import.meta.url);
const rules = require("../lib/space-holds.js");

const BASE = "http://localhost:3001";
// The scenario is written in 2028. It runs in the same ISO weeks and on the same weekdays of the year after next
// (2028 itself until 2026 ends), so its dates never come within reach of today (TKT-WZ9QM1).
const isoWeek1Monday = y => { const jan4 = Date.UTC(y, 0, 4); return jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * 864e5; };
const SCENARIO_SHIFT = isoWeek1Monday(new Date().getUTCFullYear() + 2) - isoWeek1Monday(2028);
const scenarioDay = s => new Date(Date.parse(s) + SCENARIO_SHIFT).toISOString().slice(0, 10);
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
const list = b => (Array.isArray(b) ? b : (b?.results ?? []));
const today = new Date().toISOString().slice(0, 10);

(async () => {
  console.log("\nThe rule");
  const fixed = rules.ruleOf(null);
  assert("fixed rule: 5 days, 7 before departure, release", fixed.holdDays === 5 && fixed.cutoffDays === 7 && fixed.action === "release" && !fixed.own);
  assert("taken Tue 17 Nov, ETD Fri 4 Dec → ends Sun 22 Nov (5 days first)",
    rules.holdUntil({ takenAt: "2026-11-17T09:15:00Z", etd: "2026-12-04" }, fixed) === "2026-11-22");
  assert("taken 17 Nov, ETD 26 Nov → ends 19 Nov (7 days before departure first)",
    rules.holdUntil({ takenAt: "2026-11-17T09:15:00Z", etd: "2026-11-26" }, fixed) === "2026-11-19");
  assert("taken 17 Nov, ETD 20 Nov → ends 18 Nov (never before the day after the take)",
    rules.holdUntil({ takenAt: "2026-11-17T09:15:00Z", etd: "2026-11-20" }, fixed) === "2026-11-18");
  assert("no ETD → 5 days after the take", rules.holdUntil({ takenAt: "2026-11-17T09:15:00Z", etd: "" }, fixed) === "2026-11-22");
  const own = rules.ruleOf({ hold_own_rule: true, hold_days: 2, hold_cutoff_days: 14, hold_action: "flag" });
  assert("own rule replaces both, with flag", own.own && own.holdDays === 2 && own.cutoffDays === 14 && own.action === "flag");
  assert("a sent booking never ends", rules.stateOf({ allocation_id: "A", status: "Active", space_taken_at: "2020-01-01" }, "Pending", fixed).state === "sent");
  assert("a released hold counts again once sent", !rules.releasedHold("released", "Pending") && rules.releasedHold("released", "Created") && rules.releasedHold("released", null));
  assert("validation: own rule needs whole days 0–90", !!rules.validateRule({ holdOwnRule: true, holdDays: -1, holdCutoffDays: 7 }).error
    && !!rules.validateRule({ holdOwnRule: true, holdDays: 3, holdCutoffDays: 7, holdAction: "keep" }).error
    && !rules.validateRule({ holdOwnRule: true, holdDays: 0, holdCutoffDays: 7 }).error);

  const cleanup = { allocations: [], contracts: [], shipments: [], customers: [] };
  let token;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const shipper = (await request("POST", "/api/customers", { companyName: `Space Hold Shipper ${rand} BV` }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Space Hold Consignee ${rand} Inc` }, token)).body;
    cleanup.customers.push(shipper.id, consignee.id);

    const contract = (await request("POST", "/api/contracts", { contractNumber: `TC-SH-${rand}`, carrierCode: "HLCU", status: "Active",
      validFrom: scenarioDay("2028-01-01"), validTo: scenarioDay("2028-12-31"), legs: [{ pol: "NLRTM", pod: "USNYC" }],
      rates: [{ serviceCode: "OF", amount: 1850, currency: "USD", unit: "per_container" }] }, token)).body;
    cleanup.contracts.push(contract.id);
    const space = async extra => {
      const r = await request("POST", "/api/allocations", { contractId: contract.id, routingIds: [contract.routings[0].id], allocatedTEU: 4,
        effectiveDate: scenarioDay("2028-01-01"), endDate: scenarioDay("2028-06-30"), ...extra }, token);
      if (r.body?.id) cleanup.allocations.push(r.body.id);
      return r;
    };

    console.log("\nThe configuration's own rule");
    const bad = await space({ holdOwnRule: true, holdDays: 100, holdCutoffDays: 7 });
    assert("100 days is refused (400)", bad.status === 400, JSON.stringify(bad.body));
    const released = await space({ holdOwnRule: true, holdDays: 0, holdCutoffDays: 7, holdAction: "release" });
    assert("saved with its own rule (201)", released.status === 201 && released.body.holdOwnRule === true && released.body.holdDays === 0
      && released.body.holdCutoffDays === 7 && released.body.holdAction === "release", JSON.stringify(released.body).slice(0, 300));
    const allocId = released.body.id;
    const kept = await request("PUT", `/api/allocations/${allocId}`, { contractId: contract.id, routingIds: [contract.routings[0].id], allocatedTEU: 4,
      effectiveDate: scenarioDay("2028-01-01"), endDate: scenarioDay("2028-06-30"), loopCode: "", customerId: "", commodityCode: "" }, token);
    assert("a save that leaves the rule out keeps it", kept.status === 200 && kept.body.holdOwnRule === true && kept.body.holdDays === 0,
      JSON.stringify(kept.body).slice(0, 300));

    const newShipment = async (allocationId, containers = 1, etd = scenarioDay("2028-03-08")) => {
      const s = await request("POST", "/api/shipments", {
        pol: "NLRTM", pod: "USNYC", carrierCode: "HLCU", status: "Active", contractType: "Central", contractId: contract.id,
        contractRef: contract.contractNumber, allocationId, etd, eta: etd.replace(/-\d\d$/, "-28"), incoterm: "FOB", commodityCode: "9999",
        shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: shipper.id, principalName: shipper.companyName, emoOfficeId, imoOfficeId,
      }, token);
      if (s.status !== 201) throw new Error(`shipment: ${s.status} ${JSON.stringify(s.body)}`);
      cleanup.shipments.push(s.body.id);
      for (let i = 0; i < containers; i++)
        await request("POST", "/api/containers", { shipmentId: s.body.id, containerNumber: `HLXU${String(Date.now()).slice(-6)}${i}`,
          size: "40", type: "HC", hsCode: "940360", cargoDescription: "Furniture", grossWeightKg: 9000, volumeCbm: 60 }, token);
      return s.body.id;
    };
    const hold = async id => (await request("GET", `/api/shipments/${id}/space-hold`, null, token)).body;
    const alloc = async id => list((await request("GET", "/api/allocations", null, token)).body).find(a => a.id === id);
    const get = async id => (await request("GET", `/api/shipments/${id}`, null, token)).body;
    const events = async id => list((await request("GET", `/api/shipments/${id}/events?limit=100`, null, token)).body);

    console.log("\nTaking the space");
    const A = await newShipment(allocId, 1); // 2 TEU
    const B = await newShipment(allocId, 2); // 4 TEU
    let h = await hold(A);
    assert("A holds its space until today (own rule 0 days)", h.state === "held" && h.until === today && h.due === true && h.teu === 2, JSON.stringify(h));
    assert("History: SPACE_HOLD_SET", (await events(A)).some(e => e.eventType === "SPACE_HOLD_SET"));
    let a = await alloc(allocId);
    assert("both count as pending, not sent (6 TEU)", a.pendingTEU === 6 && a.notBookedTEU === 6, JSON.stringify({ p: a.pendingTEU, n: a.notBookedTEU }));
    assert("the list says 2 holds, the next ending today", a.holds?.held === 2 && a.holds?.nextEnds === today, JSON.stringify(a.holds));
    assert("B is over the 4 TEU while A holds 2 (Space Exceeded)", (await get(B)).spaceBadge === "exceeded", (await get(B)).spaceBadge);

    console.log("\nThe hold ends");
    const sw = (await request("POST", "/api/space-holds/sweep", { shipmentIds: [A] }, token)).body;
    assert("the sweep releases A", sw.released === 1, JSON.stringify(sw));
    h = await hold(A);
    assert("A: released, with when", h.state === "released" && !!h.endedAt, JSON.stringify(h));
    a = await alloc(allocId);
    assert("A no longer counts (4 TEU pending)", a.pendingTEU === 4 && a.notBookedTEU === 4, JSON.stringify({ p: a.pendingTEU, n: a.notBookedTEU }));
    assert("B fits now: its badge cleared", (await get(B)).spaceBadge === "", (await get(B)).spaceBadge);
    const ended = (await events(A)).find(e => e.eventType === "SPACE_HOLD_ENDED");
    const endedMeta = typeof ended?.meta === "string" ? JSON.parse(ended.meta || "{}") : ended?.meta || {};
    assert("History: SPACE_HOLD_ENDED with the TEU released", !!ended && endedMeta.teu === 2, JSON.stringify(ended));
    const again = (await request("POST", "/api/space-holds/sweep", { shipmentIds: [A] }, token)).body;
    assert("a second sweep changes nothing", again.released === 0 && again.synced === 0, JSON.stringify(again));
    const bell = list((await request("GET", "/api/space-holds/mine", null, token)).body);
    assert("the bell lists A's ended hold", bell.some(x => x.shipmentId === A && x.state === "released" && x.teu === 2), JSON.stringify(bell).slice(0, 300));

    console.log("\nSending the booking request takes it again");
    await request("POST", `/api/shipments/${A}/legs`, { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC",
      etd: scenarioDay("2028-03-08"), eta: scenarioDay("2028-03-20"), carrierCode: "HLCU", vessel: "HOLD EXPRESS", vesselImo: "9999995", voyage: `SH${rand.slice(0, 3)}W` }, token);
    const send = await request("POST", `/api/shipments/${A}/edi-messages/booking-request`, {}, token);
    assert("the request is sent (201)", send.status === 201, JSON.stringify(send.body).slice(0, 300));
    h = await hold(A);
    assert("A: with the carrier, never expires", h.state === "sent", JSON.stringify(h));
    a = await alloc(allocId);
    assert("A counts again, as awaiting the carrier", a.pendingTEU === 6 && a.awaitingCarrierTEU === 2, JSON.stringify({ p: a.pendingTEU, w: a.awaitingCarrierTEU }));
    assert("History: SPACE_HOLD_RETAKEN", (await events(A)).some(e => e.eventType === "SPACE_HOLD_RETAKEN"));
    assert("the shipment carries the outcome cleared", (await get(A)).spaceHoldOutcome === "");

    console.log("\nFlag only");
    // A second configuration on the same line, later in the year (two in the same period would clash).
    const flagged = await space({ holdOwnRule: true, holdDays: 0, holdCutoffDays: 0, holdAction: "flag", effectiveDate: scenarioDay("2028-07-01"), endDate: scenarioDay("2028-12-31") });
    assert("the flag-only configuration is saved", flagged.status === 201, JSON.stringify(flagged.body).slice(0, 200));
    const C = await newShipment(flagged.body.id, 1, scenarioDay("2028-09-06"));
    const swc = (await request("POST", "/api/space-holds/sweep", { shipmentIds: [C] }, token)).body;
    assert("the sweep flags C", swc.flagged === 1, JSON.stringify(swc));
    assert("C: flagged", (await hold(C)).state === "flagged");
    assert("C still counts (2 TEU pending)", (await alloc(flagged.body.id)).pendingTEU === 2);

    console.log("\nUnlinking clears the hold");
    const D = await newShipment(allocId, 1);
    await request("PUT", `/api/shipments/${D}`, { allocationId: null }, token);
    const dRow = await get(D);
    assert("D: no space, no hold", dRow.allocationId === "" && dRow.spaceTakenAt === "" && (await hold(D)).state === "none", JSON.stringify({ a: dRow.allocationId, t: dRow.spaceTakenAt }));
  } catch (e) {
    console.error(e);
    failed++;
  } finally {
    // Space on a real lane changes what other shipments are offered, so none of it outlives the test.
    for (const id of cleanup.shipments) await request("DELETE", `/api/shipments/${id}`, null, token).catch(() => {});
    for (const id of cleanup.allocations) await request("DELETE", `/api/allocations/${id}`, null, token).catch(() => {});
    for (const id of cleanup.contracts) await request("DELETE", `/api/contracts/${id}`, null, token).catch(() => {});
    for (const id of cleanup.customers) await request("DELETE", `/api/customers/${id}`, null, token).catch(() => {});
  }
  console.log(`\n${"─".repeat(50)}\nResults: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
