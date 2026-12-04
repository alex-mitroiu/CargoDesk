/**
 * DCSA Booking 2.0.4's state transition diagram, checked against CargoDesk (2026-12-01; the user: "check this DCSA diagram and
 * ensure that we have no gaps in the carrier booking process"). The paths the check found missing, end to end against the
 * built-in DCSA carrier:
 *   UC2 / UC6 again  the carrier asks a second time (still PENDING_UPDATE / PENDING_AMENDMENT) with something new: recorded,
 *                    a new task; the same ask again (a poll) is not
 *   UC10             the carrier declines a confirmed booking while an amendment waits: DECLINED with AMENDMENT_DECLINED, the
 *                    booking Rejected (it used to stay Confirmed, its space held)
 *   UC13 → UC14      once a cancellation is asked, no update or amendment; confirmed: CANCELLED, CANCELLATION_CONFIRMED and
 *                    AMENDMENT_CANCELLED, the booking Cancelled
 *   note (*)         an amendment through the booking only while the Master B/L is DRAFT, ISSUED or PENDING_SURRENDER_FOR_AMENDMENT
 *   UC12             COMPLETED once the Master B/L is surrendered for delivery: closed (no update, no cancellation)
 *
 * Usage:
 *   node tests/dcsa-booking-states.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001, not in production (the built-in DCSA carrier plays MAEU)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import http from "node:http";
import { ensureOffices, retireOffice, retireBranch } from "./helpers/offices.mjs";
import { carrierActs, waitForCarrierReference } from "./helpers/dcsa-sim.mjs";
import { ensureContract } from "./helpers/contracts.mjs";

let passed = 0, failed = 0;
function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}
function request(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined && body !== null ? JSON.stringify(body) : null;
    const req = http.request({ method, hostname: "localhost", port: 3001, path, headers: {
      "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }),
      ...(payload && { "Content-Length": Buffer.byteLength(payload) }) } }, res => {
      let data = "";
      res.on("data", c => (data += c));
      res.on("end", () => { try { resolve({ status: res.statusCode, body: JSON.parse(data) }); } catch { resolve({ status: res.statusCode, body: data }); } });
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}
const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const inDays = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const list = b => (Array.isArray(b) ? b : (b?.results ?? []));

(async () => {
  const cleanup = { office: null, branch: null };
  let token;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { imoOfficeId } = await ensureOffices(token);
    // An export office with its own legal entity and contact (the Shipping Instructions need it), retired at the end.
    const branch = (await request("POST", "/api/branches", { code: `DST${rand}`, name: `CargoDesk Logistics Rotterdam States ${rand} BV`, countryCode: "NL",
      city: "Rotterdam", address: "Wilhelminakade 909", locode: "NLRTM", taxRegistrationNumber: "NL004495445B01", currency: "EUR",
      email: "export.rotterdam@cargodesk.example", phone: "+31 10 555 0142", scac: "CDLR" }, token)).body;
    cleanup.branch = branch?.id || null;
    const letters = Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join("");
    const office = (await request("POST", "/api/offices", { unlocode: `NL${letters}`, countryCode: "NL", department: "SE", name: `Rotterdam Export States ${rand}`, branchId: branch.id }, token)).body;
    if (!office?.id) throw new Error(`scratch office not created: ${JSON.stringify(office)}`);
    cleanup.office = office.id;

    const customer = async (companyName, address1, postalCode, city, countryIso2, extra = {}) =>
      (await request("POST", "/api/customers", { companyName, address1, postalCode, city, countryIso2, ...extra }, token)).body;
    // A Rotterdam furniture exporter and its New Jersey importer.
    const shipper = await customer(`Van Leeuwen Meubelen ${rand} BV`, "Waalhaven Oostzijde 81", "3087 BM", "Rotterdam", "NL", { email: "logistics@vanleeuwen.example", phone: "+31 10 428 1100" });
    const consignee = await customer(`Hudson Home Imports ${rand} Inc`, "250 Port Jersey Blvd", "07305", "Jersey City", "US", { phone: "+1 201 555 0188" });
    // The carrier's Master B/L names the consignee by an identifying code, so the Shipping Instructions need one.
    await request("POST", `/api/customers/${consignee.id}/identifiers`, { idType: "LEI", idCode: `5493001KJTIIGC8Y1R${String(Date.now()).slice(-2)}`, countryIso2: "US" }, token);

    // A complete NLRTM → USNYC shipment on MAEU: real parties, FOB, dates, commodity, two sealed 40' HCs on the vessel's sea leg.
    let n = 0;
    const shipment = async (tag, { book = true } = {}) => {
      const s = (await request("POST", "/api/shipments", { contractId: (await ensureContract(token, { carrierCode: "MAEU", contractNumber: "MAEU-SC-2026-0418", pol: "NLRTM", pod: "USNYC" })).id, pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "Central",
        contractRef: "MAEU-SC-2026-0418", etd: inDays(6), eta: inDays(18), incoterm: "FOB", commodityCode: "9999", freightTerms: "Prepaid",
        shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: shipper.id, principalName: shipper.companyName, emoOfficeId: office.id, imoOfficeId }, token)).body;
      if (!s?.id) throw new Error(`shipment ${tag}: ${JSON.stringify(s)}`);
      await request("POST", `/api/shipments/${s.id}/legs`, { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC",
        etd: inDays(6), eta: inDays(18), carrierCode: "MAEU", vessel: "MAERSK KENSINGTON", vesselImo: "9333022", voyage: `449W${rand}${tag}` }, token);
      for (let i = 0; i < 2; i++) {
        n++;
        const c = await request("POST", "/api/containers", { shipmentId: s.id, containerNumber: `MSKU${String(Date.now()).slice(-5)}${n % 10}${i}`,
          sealNumber: `ML-${String(Date.now()).slice(-5)}${i}`, size: "40", type: "HC", hsCode: "940360", cargoDescription: "Wooden dining furniture, flat-packed",
          marksAndNumbers: `VLF ${tag} 1-120`, grossWeightKg: 11850 + i * 1090, volumeCbm: 64, numberOfPackages: 120, packageCode: "CT" }, token);
        if (!c.body?.id) throw new Error(`container ${tag}: ${JSON.stringify(c.body)}`);
      }
      if (book) {
        const sent = await request("POST", `/api/shipments/${s.id}/edi-messages/booking-request`, {}, token);
        if (sent.status !== 201) throw new Error(`shipment ${tag} not sent: ${JSON.stringify(sent.body).slice(0, 300)}`);
        await waitForCarrierReference(request, token, s.id);
      }
      return s.id;
    };
    const booking = async id => (await request("GET", `/api/shipments/${id}/carrier-booking`, null, token)).body;
    const inbound = async id => list((await request("GET", `/api/shipments/${id}/edi-messages`, null, token)).body).filter(m => m.direction === "in");
    const act = (id, action, message = "") => carrierActs(request, token, id, action, message);
    // Send update only goes when the carrier would receive something new (story TKT-CDKTEN, 2026-12-01): a real correction first,
    // a container weighed again.
    const reweigh = async id => {
      const ctrs = await request("GET", `/api/containers?shipmentId=${id}`, null, token);
      const c = (Array.isArray(ctrs.body) ? ctrs.body : ctrs.body?.results || [])[0];
      if (c) await request("PUT", `/api/shipments/${id}/containers/${c.id}`, { ...c, seals: undefined, grossWeightKg: (Number(c.grossWeightKg) || 10000) + 25 }, token);
    };
    const sendUpdate = async id => { await reweigh(id); return request("POST", `/api/shipments/${id}/carrier-booking/send-update`, {}, token); };
    const waitFor = async (id, pred, tries = 40) => { let b; for (let i = 0; i < tries; i++) { b = await booking(id); if (pred(b)) return b; await sleep(150); } return b; };

    // ─── UC2 asked again ────────────────────────────────────────────────────────────────────────────────────────────────
    console.log("\nUC2 twice: the carrier asks for an update, then for something else before the update came");
    const A = await shipment("A");
    await act(A, "requestUpdate", "Please state the cargo volume of each container");
    const a1 = await inbound(A);
    await act(A, "requestUpdate", "Please also add the HS code of the second container");
    const a2 = await inbound(A);
    const bA = await booking(A);
    assert("the second ask is recorded as its own message, the booking still Pending and PENDING_UPDATE",
      a2.length === a1.length + 1 && a2.some(m => /HS code of the second container/.test(m.parsedPayload || "")) && bA.status === "Pending"
        && bA.carrierState?.bookingStatus === "PENDING_UPDATE", JSON.stringify({ before: a1.length, after: a2.length, status: bA.status }));
    assert("…and the export side's task quotes the new ask", (bA.carrierState?.feedbacks || [])[0]?.message?.includes("HS code of the second container"),
      JSON.stringify(bA.carrierState?.feedbacks));
    await request("POST", `/api/shipments/${A}/carrier-booking/check-status`, {}, token);
    assert("the same ask again (a poll of the booking) is not recorded twice", (await inbound(A)).length === a2.length, String((await inbound(A)).length));

    // ─── UC6 asked again, then UC10 with an amendment waiting ───────────────────────────────────────────────────────────
    console.log("\nUC6 twice, then UC10: the carrier declines the booking while our amendment waits");
    const B = await shipment("B");
    await act(B, "confirm");
    await waitFor(B, b => b.status === "Confirmed");
    await act(B, "requestAmendment", "Please confirm the second container's gross weight");
    const b1 = await inbound(B);
    await act(B, "requestAmendment", "And name the notify party for the B/L");
    const b2 = await inbound(B);
    assert("the second amendment ask is recorded too (still PENDING_AMENDMENT)", b2.length === b1.length + 1
      && (await booking(B)).carrierState?.bookingStatus === "PENDING_AMENDMENT", JSON.stringify({ before: b1.length, after: b2.length }));
    const amend = await sendUpdate(B);
    const bB1 = await waitFor(B, b => b.carrierState?.amendedBookingStatus === "AMENDMENT_RECEIVED");
    assert("our amendment goes (UC7) and waits at the carrier (AMENDMENT_RECEIVED)", amend.status === 200 && bB1.carrierState?.amendedBookingStatus === "AMENDMENT_RECEIVED",
      JSON.stringify([amend.status, amend.body?.error, bB1.carrierState]));
    await act(B, "decline", "The vessel omits Rotterdam on this voyage: booking declined");
    const bB2 = await waitFor(B, b => b.status !== "Confirmed");
    assert("DECLINED with AMENDMENT_DECLINED: the booking is Rejected (it used to stay Confirmed)", bB2.status === "Rejected"
      && bB2.carrierState?.bookingStatus === "DECLINED" && bB2.carrierState?.amendedBookingStatus === "AMENDMENT_DECLINED", JSON.stringify([bB2.status, bB2.carrierState]));
    const msgsB = list((await request("GET", `/api/shipments/${B}/edi-messages`, null, token)).body);
    assert("…the declined amendment is no longer what the carrier holds", msgsB.find(m => m.messageType === "booking_amendment")?.status === "declined",
      JSON.stringify(msgsB.filter(m => m.direction === "out").map(m => [m.messageType, m.status])));

    // ─── UC13 → UC14 with an amendment waiting ──────────────────────────────────────────────────────────────────────────
    console.log("\nUC13 → UC14: cancelling a confirmed booking whose amendment waits");
    const C = await shipment("C");
    await act(C, "confirm");
    await waitFor(C, b => b.status === "Confirmed");
    await sendUpdate(C);
    await waitFor(C, b => b.carrierState?.amendedBookingStatus === "AMENDMENT_RECEIVED");
    const cancel = await request("PATCH", `/api/shipments/${C}/carrier-booking/cancel`, { reason: "The buyer cancelled the order" }, token);
    assert("the cancellation is asked (UC13), the booking still Confirmed", cancel.status === 200 && (await booking(C)).lastResponseStatus === "cancellation_requested",
      JSON.stringify(cancel.body).slice(0, 200));
    const blocked = await sendUpdate(C);
    assert("while it waits, no update or amendment can go (409)", blocked.status === 409 && /wait for its answer/.test(blocked.body?.error || ""), JSON.stringify(blocked.body));
    await act(C, "confirmCancellation");
    const bC = await waitFor(C, b => b.status === "Cancelled");
    assert("confirmed (UC14): CANCELLED, CANCELLATION_CONFIRMED and AMENDMENT_CANCELLED; the booking Cancelled", bC.status === "Cancelled"
      && bC.carrierState?.bookingStatus === "CANCELLED" && bC.carrierState?.bookingCancellationStatus === "CANCELLATION_CONFIRMED"
      && bC.carrierState?.amendedBookingStatus === "AMENDMENT_CANCELLED", JSON.stringify([bC.status, bC.carrierState]));

    // ─── Note (*) and UC12 ──────────────────────────────────────────────────────────────────────────────────────────────
    console.log("\nNote (*) and UC12: the Master B/L decides; a booking whose B/L is surrendered for delivery is COMPLETED");
    const D = await shipment("D");
    await act(D, "confirm");
    await waitFor(D, b => b.status === "Confirmed");
    await request("PUT", `/api/shipments/${D}/shipping-instructions`, { siCutoff: `${inDays(3)}T12:00`, specialInstructions: "Shipper's load, stow and count" }, token);
    const sub = await request("POST", `/api/shipments/${D}/shipping-instructions/submit`, {}, token);
    const siRef = sub.body?.shippingInstructions?.siReference;
    assert("the Shipping Instructions go", !!siRef, JSON.stringify(sub.body).slice(0, 300));
    for (let i = 0; i < 30 && (await request("GET", `/api/shipments/${D}/shipping-instructions`, null, token)).body?.carrierState !== "RECEIVED"; i++) await sleep(200);
    const carrierSi = action => request("POST", `/api/test-tools/dcsa-sim/shipping-instructions/${siRef}/${action}`, {}, token);
    const mbl = async () => (await request("GET", `/api/shipments/${D}/master-bl`, null, token)).body;
    await carrierSi("draft");
    for (let i = 0; i < 30 && !(await mbl())?.status; i++) await sleep(200);
    await request("POST", `/api/shipments/${D}/master-bl/approve`, {}, token);
    for (let i = 0; i < 30 && (await mbl())?.status !== "APPROVED"; i++) await sleep(200);
    const approved = await sendUpdate(D);
    assert("the Master B/L approved, not yet issued: an amendment through the booking is refused (409), naming the state",
      (await mbl())?.status === "APPROVED" && approved.status === 409 && /Master B\/L is approved/.test(approved.body?.error || ""), JSON.stringify([(await mbl())?.status, approved.body]));
    await carrierSi("issue");
    for (let i = 0; i < 30 && (await mbl())?.status !== "ISSUED"; i++) await sleep(200);
    const issuedAmend = await sendUpdate(D);
    assert("issued: an amendment may go again", issuedAmend.status === 200, JSON.stringify(issuedAmend.body).slice(0, 300));
    await act(D, "confirmAmendment");
    await waitFor(D, b => b.carrierState?.amendedBookingStatus === "AMENDMENT_CONFIRMED");
    const surrendered = await carrierSi("surrender");
    const bD = await waitFor(D, b => b.carrierState?.bookingStatus === "COMPLETED");
    assert("surrendered for delivery: the carrier says COMPLETED (UC12), the booking stays Confirmed (its space used)",
      surrendered.status < 300 && bD.carrierState?.bookingStatus === "COMPLETED" && bD.status === "Confirmed" && bD.lastResponseStatus === "completed",
      JSON.stringify([surrendered.status, surrendered.body?.error, bD.status, bD.carrierState?.bookingStatus, bD.lastResponseStatus]));
    const closedUpdate = await sendUpdate(D);
    const closedCancel = await request("PATCH", `/api/shipments/${D}/carrier-booking/cancel`, { reason: "Test" }, token);
    assert("a completed booking can be neither updated nor cancelled (409, saying why)", closedUpdate.status === 409 && closedCancel.status === 409
      && /completed this booking/.test(closedUpdate.body?.error || "") && /completed this booking/.test(closedCancel.body?.error || ""),
      JSON.stringify([closedUpdate.body, closedCancel.body]));
  } catch (e) {
    console.error(`  ✗ stopped: ${e.message}`); failed++;
  } finally {
    // The office and its legal entity decide other shipments' offices (resolver rows): retired. The shipments stay.
    if (cleanup.office) console.log(`  office: ${await retireOffice(token, cleanup.office)}`);
    if (cleanup.branch) console.log(`  branch: ${await retireBranch(token, cleanup.branch)}`);
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
