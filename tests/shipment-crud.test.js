/**
 * TKT-AW3Y7E — Core shipment CRUD smoke test (zero dependencies)
 *
 * Exercises create → container → status-change → audit-log via the live server.
 *
 * Usage:
 *   node tests/shipment-crud.test.js
 *
 * Prerequisites:
 *   - npm run server  (Express on :3001)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import http from "node:http";
import { ensureOffices } from "./helpers/offices.mjs";

const BASE = "http://localhost:3001";
let passed = 0;
let failed = 0;

// ─── Minimal HTTP helpers ─────────────────────────────────────────────────────

function request(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const opts = {
      method,
      hostname: "localhost",
      port: 3001,
      path,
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
  if (condition) {
    console.log(`  ✓ ${label}`);
    passed++;
  } else {
    console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`);
    failed++;
  }
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

async function login() {
  const { status, body } = await request("POST", "/api/auth/login", {
    email: "claudeagent@localhost",
    password: "TestFixture!2026Zq",
  });
  if (status !== 200 || !body.token)
    throw new Error(`Login failed (${status}): ${JSON.stringify(body)}`);
  return body.token;
}

// ─── Test suites ──────────────────────────────────────────────────────────────

async function testCreateShipment(token, defaultEmoOfficeId, defaultImoOfficeId) {
  console.log("\nPOST /api/shipments");

  const res = await request("POST", "/api/shipments", { principalName: "Rijnmond Export BV", shipperName: "Rijnmond Export BV", consigneeName: "Hudson Import Inc", incoterm: "CIF", commodityCode: "9999",
    pol: "CNSHA", pod: "USNYC",
    carrierCode: "CMDU",
    status: "Active",
    contractType: "SPOT",
    etd: "2026-09-01",
    emoOfficeId: defaultEmoOfficeId, imoOfficeId: defaultImoOfficeId,
  }, token);

  assert("returns 201",              res.status === 201);
  assert("has id",                   !!res.body?.id);
  assert("pol matches",              res.body?.pol === "CNSHA");
  assert("pod matches",              res.body?.pod === "USNYC");
  assert("carrierCode matches",      res.body?.carrierCode === "CMDU");
  assert("status matches",           res.body?.status === "Active");
  assert("contractType matches",     res.body?.contractType === "SPOT");

  const missing = await request("POST", "/api/shipments", { principalName: "Rijnmond Export BV", shipperName: "Rijnmond Export BV", consigneeName: "Hudson Import Inc", incoterm: "CIF", commodityCode: "9999", status: "Active" }, token);
  assert("400 for missing required fields", missing.status === 400);

  return res.body.id;
}

async function testGetShipment(token, shipmentId) {
  console.log("\nGET /api/shipments/:id");

  const res = await request("GET", `/api/shipments/${shipmentId}`, null, token);
  assert("returns 200",              res.status === 200);
  assert("id matches",               res.body?.id === shipmentId);
  assert("pol matches",              res.body?.pol === "CNSHA");

  const notFound = await request("GET", "/api/shipments/DOESNOTEXIST-999", null, token);
  assert("404 for non-existent id",  notFound.status === 404);
}

async function testAddContainer(token, shipmentId) {
  console.log("\nPOST /api/containers");

  const res = await request("POST", "/api/containers", {
    shipmentId,
    size: "20",
    type: "GP",
    containerNumber: "CMDU1234567",
    cargoDescription: "Test cargo",
  }, token);

  assert("returns 201",              res.status === 201);
  assert("has id",                   !!res.body?.id);
  assert("shipmentId matches",       res.body?.shipmentId === shipmentId);
  assert("size matches",             res.body?.size === "20");
  assert("type matches",             res.body?.type === "GP");

  const missing = await request("POST", "/api/containers", { shipmentId }, token);
  assert("400 for missing size/type", missing.status === 400);

  return res.body.id;
}

async function testStatusChange(token, shipmentId) {
  console.log("\nPUT /api/shipments/:id — status change");
  // "In Transit" was never a real shipments.status value — it's TrackingPage.jsx's own
  // separate, derived public-tracker journey-phase vocabulary (Booking/In Transit/Arrived/
  // Delivered), not src/tokens.js's STATUSES dropdown list. It only ever worked here because
  // nothing validated shipments.status server-side before this pass added that check.

  const get = await request("GET", `/api/shipments/${shipmentId}`, null, token);
  const updated = await request("PUT", `/api/shipments/${shipmentId}`, {
    ...get.body,
    status: "Requires Review",
  }, token);

  assert("returns 200",              updated.status === 200);
  assert("status is Requires Review", updated.body?.status === "Requires Review");

  // Verify persisted
  const verify = await request("GET", `/api/shipments/${shipmentId}`, null, token);
  assert("persisted after GET",      verify.body?.status === "Requires Review");

  // Update bookingRef
  const br = await request("PUT", `/api/shipments/${shipmentId}`, {
    ...verify.body,
    bookingRef: "BKG-SMOKE-001",
  }, token);
  assert("bookingRef updated",       br.body?.bookingRef === "BKG-SMOKE-001");

  const notFound = await request("PUT", "/api/shipments/DOESNOTEXIST-999", {
    pol: "CNSHA", pod: "USNYC", carrierCode: "CMDU",
    status: "Active", contractType: "SPOT",
  }, token);
  assert("404 for non-existent id",  notFound.status === 404);
}

async function testAuditLog(token, shipmentId) {
  console.log("\nGET /api/shipments/:id/events — audit log");

  const res = await request("GET", `/api/shipments/${shipmentId}/events?sort=asc`, null, token);
  assert("returns 200",              res.status === 200);
  const events = res.body?.results;
  assert("returns paginated results array", Array.isArray(events));
  assert("has at least one event",   events.length >= 1);

  const statusEvent = events.find(e => e.eventType === "STATUS_CHANGED");
  assert("STATUS_CHANGED event exists",    !!statusEvent);
  assert("newValue is Requires Review",    statusEvent?.newValue === "Requires Review");
  assert("oldValue is Active",             statusEvent?.oldValue === "Active");
  assert("shipmentId on event matches",    statusEvent?.shipmentId === shipmentId);

  const ev = events[0];
  const hasShape = ["id", "shipmentId", "eventType", "field", "oldValue", "newValue", "actor", "occurredAt", "meta"]
    .every(k => Object.prototype.hasOwnProperty.call(ev, k));
  assert("event has correct shape",        hasShape);

  // Events ordered ascending
  const dates = events.map(e => e.occurredAt);
  const sorted = [...dates].sort();
  assert("events ordered by occurredAt",   JSON.stringify(dates) === JSON.stringify(sorted));
}

async function testDeleteShipment(token, shipmentId) {
  console.log("\nDELETE /api/shipments/:id");

  const del = await request("DELETE", `/api/shipments/${shipmentId}`, null, token);
  assert("returns 200",              del.status === 200);

  const gone = await request("GET", `/api/shipments/${shipmentId}`, null, token);
  assert("GET after DELETE is 404",  gone.status === 404);

  const notFound = await request("DELETE", "/api/shipments/DOESNOTEXIST-999", null, token);
  assert("404 for non-existent id",  notFound.status === 404);
}

// ─── Runner ───────────────────────────────────────────────────────────────────

(async () => {
  console.log("Shipment CRUD — smoke tests");
  console.log(`Server: ${BASE}\n`);

  let shipmentId;
  let exitCode = 0;

  try {
    const token = await login();
    console.log("  ✓ Login OK");

    const { emoOfficeId: defaultEmoOfficeId, imoOfficeId: defaultImoOfficeId } = await ensureOffices(token);

    shipmentId = await testCreateShipment(token, defaultEmoOfficeId, defaultImoOfficeId);
    await testGetShipment(token, shipmentId);
    await testAddContainer(token, shipmentId);
    await testStatusChange(token, shipmentId);
    await testAuditLog(token, shipmentId);
    await testDeleteShipment(token, shipmentId);
    shipmentId = null; // already deleted
  } catch (e) {
    console.error("\nFatal:", e.message);
    // Recorded, not called here — process.exit() terminates immediately and synchronously,
    // which would skip the finally block's own cleanup below entirely (confirmed as a real bug
    // in this exact pattern elsewhere, 2026-09-04 — tests/eadapter.test.js was silently leaking
    // scratch data on every run because of it).
    exitCode = 1;
  } finally {
    if (shipmentId) {
      const t = await login().catch(() => null);
      if (t) await request("DELETE", `/api/shipments/${shipmentId}`, null, t);
    }
  }

  console.log(`\n${passed + failed} tests — ${passed} passed, ${failed} failed`);
  process.exit(exitCode || (failed > 0 ? 1 : 0));
})();
