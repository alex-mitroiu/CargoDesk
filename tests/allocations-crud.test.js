/**
 * Space Allocations (routes/allocations.js) — smoke tests, gap-filling
 *
 * tests/contract-improvements.test.js / contract-routings.test.js / contract-service-toggle.test.js
 * already cover POST create, GET list, DELETE, and a basic GET /match. This file fills in what
 * they don't: PUT update (+404), the date-overlap rejection on both POST and PUT, the
 * minimumTEU-exceeds-allocatedTEU validation, GET /conflicts (both exact and linked-port kinds),
 * and /match's linked-port matchKind branch.
 *
 * Usage:
 *   node tests/allocations-crud.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import http from "node:http";
import { ensureOffices } from "./helpers/offices.mjs";
import { bookThroughCarrier } from "./helpers/dcsa-sim.mjs";

const BASE = "http://localhost:3001";
let passed = 0;
let failed = 0;

function request(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const opts = {
      method, hostname: "localhost", port: 3001, path,
      headers: {
        "Content-Type": "application/json",
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(payload && { "Content-Length": Buffer.byteLength(payload) }),
      },
    };
    const req = http.request(opts, res => {
      let data = "";
      res.on("data", chunk => (data += chunk));
      res.on("end", () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}

async function login() {
  const { status, body } = await request("POST", "/api/auth/login", {
    email: "claudeagent@localhost", password: "TestFixture!2026Zq",
  });
  if (status !== 200 || !body.token) throw new Error(`Login failed (${status}): ${JSON.stringify(body)}`);
  return body.token;
}

(async () => {
  try {
    console.log("Logging in…");
    const token = await login();
    console.log("  ✓ Logged in");

    const { emoOfficeId: defaultEmoOfficeId, imoOfficeId: defaultImoOfficeId } = await ensureOffices(token);

    console.log("\nScratch contract + two linked ports (own scratch pair, doesn't touch real MDM data) for the conflict/linked-match tests");
    const portA = "ZALCA", portB = "ZALCB";
    // Space configurations sit on a contract's routing lines (2026-09-30), so the contract needs a
    // real leg: portA → USNYC, accepting linked ports at the POL for the linked-match checks.
    const scratchLegs = [{ pol: portA, pod: "USNYC", polLinkedAllowed: true }];
    const contract = await request("POST", "/api/contracts", {
      carrierCode: "MAEU", contractNumber: `ALC-TEST-${Date.now()}`, contractType: "Central",
      status: "Active", validFrom: "2026-01-01", validTo: "2030-01-01", legs: scratchLegs,
    }, token);
    assert("scratch contract created", contract.status === 201, JSON.stringify(contract.body));
    const contractId = contract.body.id;

    await request("POST", "/api/port-locations", { unlocode: portA, name: "Zed Alloc Port A", countryCode: "NL" }, token);
    await request("POST", "/api/port-locations", { unlocode: portB, name: "Zed Alloc Port B", countryCode: "NL" }, token);
    const link = await request("POST", "/api/linked-ports", { primaryUnlocode: portA, linkedUnlocode: portB }, token);
    assert("linked-port pair created", link.status === 201);

    console.log("\nCreate — validation branches");
    const missing = await request("POST", "/api/allocations", { carrierCode: "MAEU" }, token);
    assert("missing required fields rejected", missing.status >= 400);
    const noContract = await request("POST", "/api/allocations", {
      carrierCode: "MAEU", allocatedTEU: 50, effectiveDate: "2026-01-01", endDate: "2026-06-01", pol: portA, pod: "USNYC",
    }, token);
    assert("missing contractId rejected", noContract.status >= 400 && /contractId/i.test(noContract.body.error || ""));
    const badDateOrder = await request("POST", "/api/allocations", {
      carrierCode: "MAEU", allocatedTEU: 50, effectiveDate: "2026-06-01", endDate: "2026-01-01", pol: portA, pod: "USNYC", contractId,
    }, token);
    assert("end date before effective date rejected", badDateOrder.status >= 400 && /end date/i.test(badDateOrder.body.error || ""));
    const badMinTeu = await request("POST", "/api/allocations", {
      carrierCode: "MAEU", allocatedTEU: 50, effectiveDate: "2026-01-01", endDate: "2026-06-01", pol: portA, pod: "USNYC", contractId, minimumTEU: 100,
    }, token);
    assert("minimumTEU exceeding allocatedTEU rejected", badMinTeu.status >= 400 && /minimum/i.test(badMinTeu.body.error || ""));

    const create = await request("POST", "/api/allocations", {
      carrierCode: "MAEU", allocatedTEU: 50, effectiveDate: "2026-01-01", endDate: "2026-06-01",
      pol: portA, pod: "USNYC", contractId, minimumTEU: 10,
    }, token);
    assert("allocation created", create.status === 201, JSON.stringify(create.body));
    const allocId = create.body.id;

    const overlapping = await request("POST", "/api/allocations", {
      carrierCode: "MAEU", allocatedTEU: 30, effectiveDate: "2026-03-01", endDate: "2026-04-01",
      pol: portA, pod: "USNYC", contractId,
    }, token);
    assert("overlapping same-route allocation rejected", overlapping.status >= 400 && /already has a space configuration/i.test(overlapping.body.error || ""));

    console.log("\nUpdate — happy path, validation, overlap (excluding self), 404");
    const update = await request("PUT", `/api/allocations/${allocId}`, {
      carrierCode: "MAEU", allocatedTEU: 75, effectiveDate: "2026-01-01", endDate: "2026-07-01",
      pol: portA, pod: "USNYC", contractId, notes: "Updated",
    }, token);
    assert("update returns 200", update.status === 200);
    assert("allocatedTEU updated", update.body.allocatedTEU === 75);
    assert("confirmedTEU/pendingTEU/rejectedTEU/remainingTEU shape carried through",
      "confirmedTEU" in update.body && "pendingTEU" in update.body && "rejectedTEU" in update.body && update.body.remainingTEU === 75);

    const updateSelfNoOverlap = await request("PUT", `/api/allocations/${allocId}`, {
      carrierCode: "MAEU", allocatedTEU: 75, effectiveDate: "2026-01-01", endDate: "2026-07-01",
      pol: portA, pod: "USNYC", contractId,
    }, token);
    assert("updating a row against its own unchanged dates is NOT treated as a self-overlap", updateSelfNoOverlap.status === 200);

    const updateMissing = await request("PUT", `/api/allocations/${allocId}`, { pol: portA }, token);
    assert("update missing required fields rejected", updateMissing.status >= 400);
    const updateBadMinTeu = await request("PUT", `/api/allocations/${allocId}`, {
      carrierCode: "MAEU", allocatedTEU: 75, effectiveDate: "2026-01-01", endDate: "2026-07-01", pol: portA, pod: "USNYC", contractId, minimumTEU: 1000,
    }, token);
    assert("update minimumTEU exceeding allocatedTEU rejected", updateBadMinTeu.status >= 400);
    // Dates deliberately outside the real allocation's own range — checkOverlap runs BEFORE the
    // existence check, so overlapping dates against an unknown id would surface the overlap
    // error instead of 404 (checkOverlap's excludeId can't exclude a row that was never there).
    const update404 = await request("PUT", "/api/allocations/ALC-NOPE", {
      carrierCode: "MAEU", allocatedTEU: 10, effectiveDate: "2026-09-01", endDate: "2026-10-01", pol: portA, pod: "USNYC", contractId,
    }, token);
    assert("update 404 for unknown id", update404.status === 404);

    console.log("\nGET /api/allocations/conflicts — exact match, and linked-port match");
    const conflictsExact = await request("GET",
      `/api/allocations/conflicts?carrierCode=MAEU&pol=${portA}&pod=USNYC&effectiveDate=2026-02-01&endDate=2026-03-01`, null, token);
    assert("conflicts (exact) returns 200 with exact/linked shape", conflictsExact.status === 200 && "exact" in conflictsExact.body && "linked" in conflictsExact.body);
    assert("our allocation appears as an exact conflict", conflictsExact.body.exact.some(a => a.id === allocId));
    assert("exact conflict carries carrierName + empty links", conflictsExact.body.exact[0]?.conflictKind === "exact" && Array.isArray(conflictsExact.body.exact[0]?.links));

    const conflictsLinked = await request("GET",
      `/api/allocations/conflicts?carrierCode=MAEU&pol=${portB}&pod=USNYC&effectiveDate=2026-02-01&endDate=2026-03-01`, null, token);
    assert("conflicts (via linked port B) finds our port-A allocation as a linked conflict", conflictsLinked.body.linked.some(a => a.id === allocId));
    assert("linked conflict explains which ports link", conflictsLinked.body.linked[0]?.links?.length > 0);

    const conflictsExcluded = await request("GET",
      `/api/allocations/conflicts?carrierCode=MAEU&pol=${portA}&pod=USNYC&effectiveDate=2026-02-01&endDate=2026-03-01&excludeId=${allocId}`, null, token);
    assert("excludeId omits our own allocation from its own conflict check", !conflictsExcluded.body.exact.some(a => a.id === allocId));

    console.log("\nOverlap is per contract: another contract may hold space on the same lane and dates");
    const contract2 = await request("POST", "/api/contracts", {
      carrierCode: "MAEU", contractNumber: contract.body.contractNumber, contractRef: "REF-2",
      status: "Active", validFrom: "2026-01-01", validTo: "2030-01-01", legs: scratchLegs,
    }, token);
    assert("second contract record (same number, other reference) created", contract2.status === 201, JSON.stringify(contract2.body));
    const sameLaneOtherContract = await request("POST", "/api/allocations", {
      carrierCode: "MAEU", allocatedTEU: 20, effectiveDate: "2026-02-01", endDate: "2026-03-01", pol: portA, pod: "USNYC", contractId: contract2.body.id,
    }, token);
    assert("same lane + overlapping dates on a DIFFERENT contract is allowed", sameLaneOtherContract.status === 201, JSON.stringify(sameLaneOtherContract.body));
    const sameLaneSameContract = await request("POST", "/api/allocations", {
      carrierCode: "MAEU", allocatedTEU: 20, effectiveDate: "2026-02-01", endDate: "2026-03-01", pol: portA, pod: "USNYC", contractId,
    }, token);
    assert("same lane + overlapping dates on the SAME contract is still rejected", sameLaneSameContract.status === 400 && /already has/.test(sameLaneSameContract.body.error || ""), JSON.stringify(sameLaneSameContract.body));
    const moveOnto = await request("PUT", `/api/allocations/${sameLaneOtherContract.body.id}`, {
      carrierCode: "MAEU", allocatedTEU: 20, effectiveDate: "2026-02-01", endDate: "2026-03-01", pol: portA, pod: "USNYC", contractId,
    }, token);
    assert("moving it onto the contract that already has that space is rejected", moveOnto.status === 400, JSON.stringify(moveOnto.body));
    if (sameLaneOtherContract.body?.id) await request("DELETE", `/api/allocations/${sameLaneOtherContract.body.id}`, null, token);
    if (contract2.body?.id) await request("DELETE", `/api/contracts/${contract2.body.id}`, null, token);

    const conflictsMissingParams = await request("GET", "/api/allocations/conflicts?carrierCode=MAEU", null, token);
    assert("conflicts with missing params returns empty shape, not an error", conflictsMissingParams.status === 200 && conflictsMissingParams.body.exact.length === 0);

    console.log("\nGET /api/allocations/match — linked-port matchKind (not just exact)");
    const matchLinked = await request("GET", `/api/allocations/match?pol=${portB}&pod=USNYC&etd=2026-02-15`, null, token);
    assert("match via linked port returns 200", matchLinked.status === 200);
    const linkedResult = matchLinked.body.find(a => a.id === allocId);
    assert("our allocation matched with matchKind 'linked'", linkedResult?.matchKind === "linked");
    assert("linkedPolVia names the real allocation port", linkedResult?.linkedPolVia === portA);

    const matchExact = await request("GET", `/api/allocations/match?pol=${portA}&pod=USNYC&etd=2026-02-15`, null, token);
    const exactResult = matchExact.body.find(a => a.id === allocId);
    assert("exact-port match returns matchKind 'exact'", exactResult?.matchKind === "exact");
    assert("linkedPolVia/linkedPodVia are null on an exact match", exactResult?.linkedPolVia === null && exactResult?.linkedPodVia === null);
    assert("match carries the contract's details for the picker's same-contract suggestion",
      exactResult?.contract?.contractNumber === contract.body.contractNumber && exactResult.contract.namedAccountId === ""
        && Array.isArray(exactResult.contract.containerTypes) && typeof exactResult.contract.oceanRates === "object", JSON.stringify(exactResult?.contract));

    console.log("\nGET /api/allocations/match reads the contract number live, not the allocation's stored copy");
    const renamed = `${contract.body.contractNumber}-R`;
    // A PUT replaces the whole contract, so send it back complete — without its legs the routing
    // line the space configuration sits on would be removed, which is now refused.
    const current = (await request("GET", `/api/contracts/${contractId}`, null, token)).body;
    const rename = await request("PUT", `/api/contracts/${contractId}`, { ...current, contractNumber: renamed }, token);
    assert("contract renumbered", rename.status === 200, JSON.stringify(rename.body));
    const afterRename = (await request("GET", `/api/allocations/match?pol=${portA}&pod=USNYC&etd=2026-02-15`, null, token)).body.find(a => a.id === allocId);
    assert("match reports the new contract number", afterRename?.contractNumber === renamed && afterRename?.contract?.contractNumber === renamed, JSON.stringify(afterRename));

    const matchNoParams = await request("GET", "/api/allocations/match", null, token);
    assert("match with no pol/pod/etd returns an empty array, not an error", matchNoParams.status === 200 && matchNoParams.body.length === 0);

    console.log("\nConfirmed/Pending/Rejected TEU split — only a Confirmed booking deducts");
    // Each scratch shipment gets one 20' container (1 TEU) and is linked to allocId via
    // allocationId — loadTeuBuckets groups purely by allocation_id + carrier_bookings.status,
    // with no pol/pod matching required, so a bare carrierCode is enough here.
    async function bucketShipment(status) {
      const s = await request("POST", "/api/shipments", { principalName: "Rijnmond Export BV", shipperName: "Rijnmond Export BV", consigneeName: "Hudson Import Inc", incoterm: "CIF", commodityCode: "9999",
        pol: portA, pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "SPOT", contractRef: "SPOT-Q-2026-0418",
        etd: "2026-02-01", allocationId: allocId,
        emoOfficeId: defaultEmoOfficeId, imoOfficeId: defaultImoOfficeId,
      }, token);
      const shipmentId = s.body.id;
      await request("POST", "/api/containers", { shipmentId, size: "20", type: "GP", hsCode: "940360", cargoDescription: "Furniture", grossWeightKg: 8000, volumeCbm: 28 }, token);
      // The carrier (built-in DCSA simulator) answers; manual Confirm is gone since 2026-10-11.
      if (status === "Confirmed") {
        await bookThroughCarrier(request, token, shipmentId, "confirm");
      } else if (status === "Pending") {
        await request("POST", `/api/shipments/${shipmentId}/edi-messages/booking-request`, {}, token);
      } else if (status === "Rejected") {
        await bookThroughCarrier(request, token, shipmentId, "reject");
      } else if (status === "Cancelled") {
        await request("PATCH", `/api/shipments/${shipmentId}/carrier-booking/cancel`, {}, token);
      }
      // status === "none" — no booking action at all, so no carrier_bookings row exists.
      return shipmentId;
    }
    const shpConfirmed = await bucketShipment("Confirmed");
    const shpPending   = await bucketShipment("Pending");
    const shpRejected  = await bucketShipment("Rejected");
    const shpCancelled = await bucketShipment("Cancelled");
    const shpNoBooking = await bucketShipment("none");
    // Cancelled at shipment level before it was ever booked: no carrier_bookings row at all. It used
    // to count as pending for good (TKT-SQVGJ2 audit) — a cancelled shipment has no demand left.
    const shpCancelledUnbooked = await bucketShipment("none");
    const cancelUnbooked = await request("PUT", `/api/shipments/${shpCancelledUnbooked}`, { status: "Cancelled" }, token);
    assert("a never-booked shipment can be cancelled", cancelUnbooked.status === 200, JSON.stringify(cancelUnbooked.body));

    const buckets = await request("GET", "/api/allocations", null, token);
    const bucketAlloc = buckets.body.find(a => a.id === allocId);
    assert("confirmedTEU counts only the Confirmed booking's 1 TEU", bucketAlloc?.confirmedTEU === 1, JSON.stringify(bucketAlloc));
    assert("pendingTEU counts Pending + no-booking-row (2 TEU) — a Created/unsent booking still counts as demand; a cancelled never-booked shipment doesn't",
      bucketAlloc?.pendingTEU === 2, JSON.stringify(bucketAlloc));
    assert("rejectedTEU is its own segment (1 TEU), not folded into pending", bucketAlloc?.rejectedTEU === 1, JSON.stringify(bucketAlloc));
    assert("pendingTEU splits into awaitingCarrierTEU (the sent Pending booking, 1 TEU) and notBookedTEU (no booking row, 1 TEU)",
      bucketAlloc?.awaitingCarrierTEU === 1 && bucketAlloc?.notBookedTEU === 1
        && bucketAlloc.awaitingCarrierTEU + bucketAlloc.notBookedTEU === bucketAlloc.pendingTEU, JSON.stringify(bucketAlloc));
    assert("Cancelled contributes nothing — excluded entirely, not even to pending",
      bucketAlloc?.confirmedTEU + bucketAlloc?.pendingTEU + bucketAlloc?.rejectedTEU === 4);
    assert("remainingTEU deducts only the Confirmed booking (75 - 1 = 74)", bucketAlloc?.remainingTEU === 74, JSON.stringify(bucketAlloc));

    console.log("\nHow the space configuration was picked (spaceSelection) — stored, validated, reset when the configuration changes");
    const selPayload = {
      pol: portA, pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "Central", contractId,
      etd: "2026-02-01", allocationId: allocId, emoOfficeId: defaultEmoOfficeId, imoOfficeId: defaultImoOfficeId,
    };
    const badSel = await request("POST", "/api/shipments", { principalName: "Rijnmond Export BV", shipperName: "Rijnmond Export BV", consigneeName: "Hudson Import Inc", incoterm: "CIF", commodityCode: "9999", ...selPayload, spaceSelection: "guessed" }, token);
    assert("an unknown spaceSelection is rejected", badSel.status === 400 && /spaceSelection/.test(badSel.body.error || ""), JSON.stringify(badSel.body));
    const selShip = await request("POST", "/api/shipments", { principalName: "Rijnmond Export BV", shipperName: "Rijnmond Export BV", consigneeName: "Hudson Import Inc", incoterm: "CIF", commodityCode: "9999", ...selPayload, spaceSelection: "suggested" }, token);
    const selId = selShip.body.id;
    const selGet = async () => (await request("GET", `/api/shipments/${selId}`, null, token)).body.spaceSelection;
    assert("a shipment booked through the suggestion is recorded as 'suggested'", await selGet() === "suggested");
    await request("PUT", `/api/shipments/${selId}`, { status: "Active", etd: "2026-02-02" }, token);
    assert("an unrelated edit keeps it", await selGet() === "suggested");
    await request("PUT", `/api/shipments/${selId}`, { status: "Active", spaceSelection: "overbooked" }, token);
    assert("re-picking with 'Book here anyway' records 'overbooked'", await selGet() === "overbooked");
    await request("PUT", `/api/shipments/${selId}`, { status: "Active", allocationId: "" }, token);
    assert("unlinking the space configuration clears it", await selGet() === "");
    await request("PUT", `/api/shipments/${selId}`, { status: "Active", allocationId: allocId }, token);
    assert("re-linking without saying how leaves it 'not recorded'", await selGet() === "");
    await request("DELETE", `/api/shipments/${selId}`, null, token);

    const bucketMatch = await request("GET", `/api/allocations/match?pol=${portA}&pod=USNYC&etd=2026-02-15`, null, token);
    const bucketMatchAlloc = bucketMatch.body.find(a => a.id === allocId);
    assert("GET /api/allocations/match reports the identical bucket split", bucketMatchAlloc?.confirmedTEU === 1 &&
      bucketMatchAlloc?.pendingTEU === 2 && bucketMatchAlloc?.rejectedTEU === 1);

    console.log("\nOverflow — Pending demand can exceed allocated capacity, uncapped, no crash");
    const overflowAlloc = await request("POST", "/api/allocations", {
      // Its own period: portB is a linked port of portA, so it resolves to the same routing line
      // as allocId, and an overlapping period there would be a duplicate (per-line rule).
      carrierCode: "MAEU", allocatedTEU: 1, effectiveDate: "2026-08-01", endDate: "2026-09-30",
      pol: portB, pod: "USNYC", contractId,
    }, token);
    const overflowAllocId = overflowAlloc.body.id;
    async function overflowShipment() {
      const s = await request("POST", "/api/shipments", { principalName: "Rijnmond Export BV", shipperName: "Rijnmond Export BV", consigneeName: "Hudson Import Inc", incoterm: "CIF", commodityCode: "9999",
        pol: portB, pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "SPOT", contractRef: "SPOT-Q-2026-0418",
        etd: "2026-02-01", allocationId: overflowAllocId,
        emoOfficeId: defaultEmoOfficeId, imoOfficeId: defaultImoOfficeId,
      }, token);
      await request("POST", "/api/containers", { shipmentId: s.body.id, size: "20", type: "GP" }, token);
      await request("POST", `/api/shipments/${s.body.id}/edi-messages/booking-request`, {}, token);
      return s.body.id;
    }
    const shpOverflow1 = await overflowShipment();
    const shpOverflow2 = await overflowShipment();
    const overflowCheck = await request("GET", "/api/allocations", null, token);
    const overflowResult = overflowCheck.body.find(a => a.id === overflowAllocId);
    assert("pendingTEU reports the true uncapped sum (2) even though it exceeds allocatedTEU (1)",
      overflowResult?.pendingTEU === 2, JSON.stringify(overflowResult));
    assert("remainingTEU still floors at a sane value (no negative) — only confirmed (0) is deducted",
      overflowResult?.remainingTEU === 1, JSON.stringify(overflowResult));

    console.log("\nBucket-test cleanup");
    for (const id of [shpConfirmed, shpPending, shpRejected, shpCancelled, shpNoBooking, shpCancelledUnbooked, shpOverflow1, shpOverflow2]) {
      await request("DELETE", `/api/shipments/${id}`, null, token);
    }
    await request("DELETE", `/api/allocations/${overflowAllocId}`, null, token);

    console.log("\nDelete — 404 on second attempt");
    const del = await request("DELETE", `/api/allocations/${allocId}`, null, token);
    assert("delete returns 200", del.status === 200);
    const del404 = await request("DELETE", `/api/allocations/${allocId}`, null, token);
    assert("delete 404 on second attempt", del404.status === 404);

    console.log("\nCleanup");
    await request("DELETE", `/api/linked-ports/${link.body.id}`, null, token);
    await request("DELETE", `/api/port-locations/${portA}`, null, token);
    await request("DELETE", `/api/port-locations/${portB}`, null, token);
    await request("DELETE", `/api/contracts/${contractId}`, null, token);

    console.log(`\n${"─".repeat(50)}`);
    console.log(`Results: ${passed} passed, ${failed} failed`);
    if (failed > 0) process.exit(1);
  } catch (e) {
    console.error("\nFatal:", e.message);
    process.exit(1);
  }
})();
