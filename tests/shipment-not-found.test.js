/**
 * A shipment that isn't there (2026-11-17): deleted, or not visible to the caller's office. Every route about it says the
 * same thing — the URL guard (server.js shipmentNotFound, shipmentScopeParamCheck) and Add Container, whose shipment
 * comes in the body — with code SHIPMENT_NOT_FOUND and the shipment's id, so the screens can leave it (src/api.js raises
 * cargodesk:shipment-gone; App.jsx goes back to the Shipments list).
 *
 * Usage:
 *   node tests/shipment-not-found.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import { ensureOffices } from "./helpers/offices.mjs";

const BASE = "http://localhost:3001";
// Dates worked out today: a fixed 2028 would run into today (TKT-WZ9QM1).
const inDays = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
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
const notFound = (r, id) => r.status === 404 && r.body?.code === "SHIPMENT_NOT_FOUND" && r.body?.shipmentId === id
  && String(r.body?.error || "").includes(`Shipment ${id} wasn't found`);

(async () => {
  let token, shipmentId;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);

    console.log("\nA shipment that never existed");
    const ghost = "SHP-NOTHERE1";
    for (const [label, method, path, body] of [
      ["GET the shipment", "GET", `/api/shipments/${ghost}`],
      ["its containers page data", "GET", `/api/shipments/${ghost}/legs`],
      ["a write on it", "PUT", `/api/shipments/${ghost}`, { status: "Active" }],
      ["its edit lock", "POST", `/api/shipments/${ghost}/edit-lock`, {}],
    ]) {
      const r = await request(method, path, body, token);
      assert(`${label}: 404 SHIPMENT_NOT_FOUND naming it`, notFound(r, ghost), JSON.stringify(r));
    }
    const ctr = await request("POST", "/api/containers", { shipmentId: ghost, containerNumber: "NFTU1234565", size: "40", type: "HC" }, token);
    assert("Add Container (shipment in the body): the same answer", notFound(ctr, ghost), JSON.stringify(ctr));

    console.log("\nA shipment deleted while open");
    const s = await request("POST", "/api/shipments", { principalName: "Rijnmond Export BV", shipperName: "Rijnmond Export BV", consigneeName: "Hudson Import Inc", incoterm: "CIF", commodityCode: "9999", pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "SPOT",
      contractRef: `SPOT-NF-${Date.now()}`, etd: inDays(60), eta: inDays(72), emoOfficeId, imoOfficeId }, token);
    if (s.status !== 201) throw new Error(`shipment: ${s.status} ${JSON.stringify(s.body)}`);
    shipmentId = s.body.id;
    const before = await request("POST", "/api/containers", { shipmentId, containerNumber: "NFTU7654323", size: "40", type: "HC",
      grossWeightKg: 9000, volumeCbm: 60 }, token);
    assert("a container goes on while it exists", before.status === 201, JSON.stringify(before.body).slice(0, 200));
    const del = await request("DELETE", `/api/shipments/${shipmentId}`, null, token);
    assert("deleted", del.status === 200, JSON.stringify(del.body));
    const after = await request("POST", "/api/containers", { shipmentId, containerNumber: "NFTU2468101", size: "40", type: "HC" }, token);
    assert("then Add Container says it wasn't found, naming it", notFound(after, shipmentId), JSON.stringify(after));
    const page = await request("GET", `/api/shipments/${shipmentId}/cost-lines`, null, token);
    assert("and so does every page about it", notFound(page, shipmentId), JSON.stringify(page));
    shipmentId = null;
  } catch (e) {
    console.error(e);
    failed++;
  } finally {
    if (shipmentId) await request("DELETE", `/api/shipments/${shipmentId}`, null, token).catch(() => {});
  }
  console.log(`\n${"─".repeat(50)}\nResults: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
