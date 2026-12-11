/**
 * Putting a split part back (C1 question 6 A, lib/shipment-split.js; mockup c5ba86a6 "Putting a part back"). The containers go
 * back to the order's first shipment; when the carrier holds its booking, it is told first (an update, or an amendment of a
 * confirmed booking); once it confirms, the part's booking goes (withdrawn, or asked to cancel when confirmed) and the part is
 * Cancelled. The carrier declining = nothing moves. Played against the built-in DCSA carrier (CMDU) through Test Tools.
 *
 * Usage:
 *   node tests/shipment-put-back.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001, not in production (the built-in DCSA carrier plays CMDU)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - NLRTM, USNYC in port_locations (the reference data)
 */

import { ensureOffices } from "./helpers/offices.mjs";
import { ensureContract } from "./helpers/contracts.mjs";
import { carrierActs, waitForCarrierReference } from "./helpers/dcsa-sim.mjs";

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
const sleep = ms => new Promise(r => setTimeout(r, ms));
const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
const inDays = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const list = b => (Array.isArray(b) ? b : (b?.results ?? []));

(async () => {
  const cleanup = { shipments: [], customers: [] };
  let token;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body?.token;
    if (!token) throw new Error("login failed");
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const contract = await ensureContract(token, { carrierCode: "CMDU", contractNumber: "CMDU-PUTBACK-2026", pol: "NLRTM", pod: "USNYC" });
    const shipper = (await request("POST", "/api/customers", { companyName: `Van Leeuwen Meubelen ${rand} BV` }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Hudson Home Imports ${rand} Inc` }, token)).body;
    cleanup.customers.push(shipper.id, consignee.id);
    let seq = 0;
    const get = async id => (await request("GET", `/api/shipments/${id}`, null, token)).body;
    const ctrsOf = async id => list((await request("GET", `/api/containers?shipmentId=${id}`, null, token)).body);
    const waitUntil = async (fn, ms = 8000) => { const until = Date.now() + ms; while (Date.now() < until) { if (await fn()) return true; await sleep(200); } return false; };
    // An order: a Central CMDU shipment of three containers on a sailing; booked and confirmed by the carrier when asked.
    const newOrder = async ({ book }) => {
      const s = (await request("POST", "/api/shipments", {
        pol: "NLRTM", pod: "USNYC", carrierCode: "CMDU", status: "Active", contractType: "Central", contractId: contract.id, contractRef: contract.contractNumber,
        etd: inDays(15), eta: inDays(27), cargoReadyDate: inDays(8), incoterm: "CIF", commodityCode: "9999",
        shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: shipper.id, principalName: shipper.companyName, emoOfficeId, imoOfficeId }, token)).body;
      if (!s?.id) throw new Error(`shipment not created: ${JSON.stringify(s)}`);
      cleanup.shipments.push(s.id);
      const ctr = [];
      for (let i = 0; i < 3; i++) ctr.push((await request("POST", "/api/containers", { shipmentId: s.id, containerNumber: `CMAU${rand.slice(0, 2)}${String(++seq).padStart(5, "0")}`,
        size: "40", type: "HC", hsCode: "940360", cargoDescription: "Wooden dining furniture", grossWeightKg: 12000, volumeCbm: 66, numberOfPackages: 120, packageCode: "CT" }, token)).body);
      await request("POST", `/api/shipments/${s.id}/legs`, { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC", etd: inDays(15), eta: inDays(27),
        carrierCode: "CMDU", vessel: "CMA CGM ALEXANDER", vesselImo: "9454436", voyage: `0PB${seq}W` }, token);
      if (book) {
        await request("POST", `/api/shipments/${s.id}/edi-messages/booking-request`, {}, token);
        await waitForCarrierReference(request, token, s.id);
        await carrierActs(request, token, s.id, "confirm");
        await waitUntil(async () => (await request("GET", `/api/shipments/${s.id}/carrier-booking`, null, token)).body?.status === "Confirmed");
      }
      return { id: s.id, ctr };
    };
    const splitOne = async (order, sailing = "later") => {
      const r = await request("POST", `/api/shipments/${order.id}/split`, { containerIds: [order.ctr[2].id], sailing }, token);
      if (r.status !== 201) throw new Error(`split: ${r.status} ${JSON.stringify(r.body)}`);
      cleanup.shipments.push(r.body.partId);
      return r.body.partId;
    };
    const putBack = id => request("POST", `/api/shipments/${id}/put-back`, {}, token);
    const sendUpdate = id => request("POST", `/api/shipments/${id}/carrier-booking/send-update`, {}, token);

    console.log("Nothing at the carrier: put back at once");
    const o1 = await newOrder({ book: false });
    const p1 = await splitOne(o1);
    assert("a shipment that isn't a part can't be put back (400)", (await request("GET", `/api/shipments/${o1.id}/put-back`, null, token)).status === 400);
    const opt1 = (await request("GET", `/api/shipments/${p1}/put-back`, null, token)).body;
    assert("the dialog: into the order's first shipment, nothing to tell the carrier", opt1.intoId === o1.id && opt1.intoBooking.state === "none"
      && opt1.partBooking.state === "none" && opt1.containers.length === 1 && opt1.intoContainers === 2, JSON.stringify(opt1));
    const r1 = await putBack(p1);
    assert("put back (201): done", r1.status === 201 && r1.body.putBack?.status === "done", JSON.stringify(r1.body));
    assert("the container is back; the part is Cancelled", (await ctrsOf(o1.id)).length === 3 && (await ctrsOf(p1)).length === 0 && (await get(p1)).status === "Cancelled");
    const ev1 = list((await request("GET", `/api/shipments/${p1}/events?types=PUT_BACK_DONE`, null, token)).body)[0];
    assert("the part's History: put back into the first shipment", ev1?.newValue === o1.id && ev1.meta?.containers?.length === 1, JSON.stringify(ev1));
    const parts1 = (await request("GET", `/api/shipments/${o1.id}/parts`, null, token)).body;
    assert("the order still lists the part, Cancelled", parts1.parts.find(p => p.id === p1)?.status === "Cancelled" && !parts1.putBack, JSON.stringify(parts1));

    console.log("\nThe carrier still holds every container (the split's amendment was never sent)");
    const o2 = await newOrder({ book: true });
    const p2 = await splitOne(o2);
    const r2 = await putBack(p2);
    assert("nothing to tell the carrier: done at once", r2.status === 201 && r2.body.putBack?.status === "done", JSON.stringify(r2.body));
    assert("…no amendment went out", !list((await request("GET", `/api/shipments/${o2.id}/edi-messages`, null, token)).body).some(m => m.messageType === "booking_amendment"));

    console.log("\nThe first shipment confirmed with fewer: amend it first, then the part goes");
    const o3 = await newOrder({ book: true });
    const p3 = await splitOne(o3);
    assert("the split's amendment goes to the carrier (3 → 2)", (await sendUpdate(o3.id)).status === 200);
    await carrierActs(request, token, o3.id, "confirmAmendment");
    await sleep(400);
    const r3 = await putBack(p3);
    assert("put back (201): waiting for the amendment", r3.status === 201 && r3.body.putBack?.status === "amending" && r3.body.putBack.intoBookingStatus === "Confirmed", JSON.stringify(r3.body));
    assert("an amendment went out for the first shipment (2 → 3)", list((await request("GET", `/api/shipments/${o3.id}/edi-messages`, null, token)).body)
      .filter(m => m.messageType === "booking_amendment").length === 2);
    assert("the containers are on the first shipment meanwhile", (await ctrsOf(o3.id)).length === 3 && (await ctrsOf(p3)).length === 0);
    const busySplit = await request("POST", `/api/shipments/${o3.id}/split`, { containerIds: [o3.ctr[0].id], sailing: "later" }, token);
    assert("no split while a put-back waits (409)", busySplit.status === 409 && busySplit.body?.code === "PUT_BACK_OPEN", JSON.stringify(busySplit.body));
    assert("no Send update on the part meanwhile (409)", (await sendUpdate(p3)).body?.code === "PUT_BACK_OPEN");
    const strip = (await request("GET", `/api/shipments/${p3}/parts`, null, token)).body?.putBack;
    assert("the parts strip knows it waits", strip?.status === "amending" && strip.partId === p3, JSON.stringify(strip));
    await carrierActs(request, token, o3.id, "confirmAmendment");
    const done3 = await waitUntil(async () => (await get(p3)).status === "Cancelled");
    assert("the carrier confirms: the part is Cancelled", done3, (await get(p3)).status);
    assert("…its containers stay on the first shipment", (await ctrsOf(o3.id)).length === 3);

    console.log("\nThe carrier declines the amendment: nothing moves");
    const o4 = await newOrder({ book: true });
    const p4 = await splitOne(o4);
    await sendUpdate(o4.id);
    await carrierActs(request, token, o4.id, "confirmAmendment");
    await sleep(400);
    const r4 = await putBack(p4);
    assert("put back: waiting for the amendment", r4.body?.putBack?.status === "amending", JSON.stringify(r4.body));
    await carrierActs(request, token, o4.id, "declineAmendment");
    const back4 = await waitUntil(async () => (await ctrsOf(p4)).length === 1);
    assert("declined: the container is back on the part", back4 && (await ctrsOf(o4.id)).length === 2);
    assert("…the part stays Active, both bookings stand", (await get(p4)).status === "Active" && (await request("GET", `/api/shipments/${o4.id}/carrier-booking`, null, token)).body?.status === "Confirmed");
    assert("…and says so in its History", list((await request("GET", `/api/shipments/${p4}/events?types=PUT_BACK_DECLINED`, null, token)).body).length === 1);

    console.log("\nThe part's own booking confirmed too: cancelled once the amendment is");
    const o5 = await newOrder({ book: true });
    const p5 = await splitOne(o5, "same");
    await sendUpdate(o5.id);
    await carrierActs(request, token, o5.id, "confirmAmendment");
    await request("POST", `/api/shipments/${p5}/edi-messages/booking-request`, {}, token);
    await waitForCarrierReference(request, token, p5);
    await carrierActs(request, token, p5, "confirm");
    await waitUntil(async () => (await request("GET", `/api/shipments/${p5}/carrier-booking`, null, token)).body?.status === "Confirmed");
    const opt5 = (await request("GET", `/api/shipments/${p5}/put-back`, null, token)).body;
    assert("the dialog: both bookings confirmed", opt5.intoBooking.state === "confirmed" && opt5.partBooking.state === "confirmed", JSON.stringify([opt5.intoBooking, opt5.partBooking]));
    await sleep(300);
    const r5 = await putBack(p5);
    assert("put back: waiting for the amendment", r5.body?.putBack?.status === "amending", JSON.stringify(r5.body));
    await carrierActs(request, token, o5.id, "confirmAmendment");
    const asked5 = await waitUntil(async () => (await request("GET", `/api/shipments/${p5}/carrier-booking`, null, token)).body?.lastResponseStatus === "cancellation_requested");
    assert("the amendment confirmed: the part's booking is asked to cancel", asked5);
    assert("…the part waits, still Active", (await get(p5)).status === "Active");
    await carrierActs(request, token, p5, "confirmCancellation");
    assert("the carrier confirms the cancellation: the part is Cancelled", await waitUntil(async () => (await get(p5)).status === "Cancelled"));

    console.log("\nA container that can't go back");
    const o6 = await newOrder({ book: false });
    const p6 = await splitOne(o6);
    await request("POST", `/api/shipments/${p6}/containers/${o6.ctr[2].id}/events`, { eventType: "Empty Pickup", occurredAt: `${inDays(-1)}T08:00`, location: "NLRTM" }, token);
    const r6 = await putBack(p6);
    assert("picked up empty: refused (409 PUT_BACK_LOCKED)", r6.status === 409 && r6.body?.code === "PUT_BACK_LOCKED", JSON.stringify(r6.body));
  } catch (e) {
    console.error("\nFatal:", e.stack || e.message);
    failed++;
  } finally {
    if (token) {
      for (const id of cleanup.shipments.reverse()) await request("DELETE", `/api/shipments/${id}`, null, token);
      for (const id of cleanup.customers) await request("DELETE", `/api/customers/${id}`, null, token);
    }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
