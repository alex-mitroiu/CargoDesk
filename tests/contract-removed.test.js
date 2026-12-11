/**
 * The contract came off (validation phase 2b, TKT-VP6HMB; mockup https://claude.ai/artifact/664CkMaMuv7Tz3FTRaXJqc,
 * approved 2026-12-06; lib/contract-removed.js). A Central shipment whose contract comes off becomes Pending, and
 * shipments.contract_removed keeps why (route, dates, carrier, edit), so Contracts & Schedules shows everyone a banner
 * until a contract is picked or the type is set to SPOT or Customer Own.
 *
 * Usage:
 *   node tests/contract-removed.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - NLRTM, USNYC in port_locations (the reference data)
 */

import { createRequire } from "node:module";
import { ensureOffices } from "./helpers/offices.mjs";
import { ensureContract } from "./helpers/contracts.mjs";

const require = createRequire(import.meta.url);
const { nextContractRemoved, REASONS } = require("../lib/contract-removed.js");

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

function ruleTests() {
  console.log("The rule (lib/contract-removed.js)");
  const central = { contract_id: "CON-1", contract_ref: "MAEU-SC-2026-0418", allocation_id: "ALC-1", contract_removed: null };
  const off = nextContractRemoved(central, { contractId: "", contractType: "Pending" },
    { reason: "route", detail: "it doesn't cover NLRTM → USBAL as the route now stands", by: "Ana Ops", at: "2026-12-06T14:12:00.000Z" });
  const kept = JSON.parse(off);
  assert("a Central contract taken off (now Pending) is recorded", kept.contractId === "CON-1" && kept.contractRef === "MAEU-SC-2026-0418"
    && kept.spaceId === "ALC-1" && kept.reason === "route" && kept.by === "Ana Ops" && /USBAL/.test(kept.detail), off);
  assert("an unknown reason is recorded as edit", JSON.parse(nextContractRemoved(central, { contractId: "", contractType: "Pending" }, { reason: "whim" })).reason === "edit");
  assert("the reasons", REASONS.join() === "route,edit,dates,carrier", REASONS.join());
  const pending = { ...central, contract_id: "", contract_ref: "", contract_removed: off };
  assert("a contract picked clears it", nextContractRemoved(pending, { contractId: "CON-2", contractType: "Central" }) === null);
  assert("SPOT clears it", nextContractRemoved(pending, { contractId: "", contractType: "SPOT" }) === null);
  assert("Customer Own clears it", nextContractRemoved(pending, { contractId: "", contractType: "Customer Own" }) === null);
  assert("still Pending: it stays", nextContractRemoved(pending, { contractId: "", contractType: "Pending" }) === undefined);
  assert("nothing recorded and nothing came off: nothing to do", nextContractRemoved(central, { contractId: "CON-1", contractType: "Central" }) === undefined);
  assert("a shipment with no contract made Pending records nothing",
    nextContractRemoved({ contract_id: "", contract_removed: null }, { contractId: "", contractType: "Pending" }) === undefined);
}

(async () => {
  const cleanup = { shipments: [], customers: [] };
  let token;
  try {
    ruleTests();

    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body?.token;
    if (!token) throw new Error("login failed");
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const contract = await ensureContract(token, { carrierCode: "MAEU", contractNumber: "CR-BANNER-2026", pol: "NLRTM", pod: "USNYC" });
    const shipper = (await request("POST", "/api/customers", { companyName: `Banner Shipper ${rand} BV` }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Banner Consignee ${rand} Inc` }, token)).body;
    cleanup.customers.push(shipper.id, consignee.id);

    const created = await request("POST", "/api/shipments", {
      pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "Central", contractId: contract.id,
      contractRef: contract.contractNumber, etd: inDays(12), eta: inDays(22), cargoReadyDate: inDays(6), incoterm: "CIF", commodityCode: "9999",
      shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
      principalId: shipper.id, principalName: shipper.companyName, emoOfficeId, imoOfficeId,
    }, token);
    if (created.status !== 201) throw new Error(`shipment not created: ${created.status} ${JSON.stringify(created.body)}`);
    const id = created.body.id;
    cleanup.shipments.push(id);
    await request("POST", "/api/containers", { shipmentId: id, containerNumber: `MSKU${String(Date.now()).slice(-7)}`, size: "40", type: "HC",
      hsCode: "940360", cargoDescription: "Upholstered sofas", grossWeightKg: 8200, volumeCbm: 62 }, token);
    const get = async () => (await request("GET", `/api/shipments/${id}`, null, token)).body;
    const save = async changes => request("PUT", `/api/shipments/${id}`, { ...(await get()), ...changes }, token);
    const takeOff = extra => save({ contractType: "Pending", contractId: "", contractRef: "", contractRoutingId: "", allocationId: "",
      spaceSkipReason: "", spaceOverageReason: "", spaceSelection: "", steeringReason: "", ...extra });

    console.log("\nSave route takes the contract off");
    assert("a fresh Central shipment has no banner", (await get()).contractRemoved === null);
    let r = await takeOff({ contractRemovedWhy: { reason: "route", detail: "it doesn't cover NLRTM → USBAL as the route now stands" } });
    assert("saved (200)", r.status === 200, JSON.stringify(r.body));
    let s = await get();
    assert("the shipment is Pending without a contract", s.contractType === "Pending" && !s.contractId, `${s.contractType} ${s.contractId}`);
    assert("why is kept: the route, the contract, the detail, who and when", s.contractRemoved?.reason === "route"
      && s.contractRemoved.contractRef === contract.contractNumber && s.contractRemoved.contractId === contract.id
      && /USBAL/.test(s.contractRemoved.detail) && !!s.contractRemoved.by && !!s.contractRemoved.at, JSON.stringify(s.contractRemoved));
    r = await save({ notes: "x", bookingRef: `BR${rand}` });
    assert("another edit while Pending keeps the banner", r.status === 200 && (await get()).contractRemoved?.reason === "route", JSON.stringify(r.body));

    console.log("\nA contract picked again settles it");
    r = await save({ contractType: "Central", contractId: contract.id, contractRef: contract.contractNumber, contractRemovedWhy: { reason: "route" } });
    s = await get();
    assert("Central on a contract: the banner goes", r.status === 200 && s.contractRemoved === null && s.contractId === contract.id, JSON.stringify(r.body));

    console.log("\nTaken off with no reason, then made SPOT");
    await takeOff();
    s = await get();
    assert("no reason given: edit", s.contractRemoved?.reason === "edit" && s.contractRemoved.detail === "", JSON.stringify(s.contractRemoved));
    r = await save({ contractType: "SPOT", contractRef: `SPOT-BANNER-${rand}` });
    assert("SPOT: the banner goes", r.status === 200 && (await get()).contractRemoved === null, JSON.stringify(r.body));

    console.log("\nCustomer Own settles it too");
    await save({ contractType: "Central", contractId: contract.id, contractRef: contract.contractNumber });
    await takeOff({ contractRemovedWhy: { reason: "route", detail: "it's a MAEU contract and the route now sails with MSCU" } });
    assert("taken off again", (await get()).contractRemoved?.reason === "route");
    r = await save({ contractType: "Customer Own", contractRef: `OWN-${rand}` });
    assert("Customer Own: the banner goes", r.status === 200 && (await get()).contractRemoved === null, JSON.stringify(r.body));

    console.log("\nThe cargo-date guard");
    await save({ contractType: "Central", contractId: contract.id, contractRef: contract.contractNumber });
    s = await get();
    r = await save({ cargoReadyDate: inDays(15) });
    s = await get();
    assert("cargo ready after the ETD: Pending, Requires Review", r.status === 200 && s.contractType === "Pending" && s.status === "Requires Review",
      `${r.status} ${s.contractType} ${s.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    assert("…and the banner says it was the dates", s.contractRemoved?.reason === "dates" && /cargo is ready/.test(s.contractRemoved.detail),
      JSON.stringify(s.contractRemoved));
  } catch (e) {
    console.error("\nFatal:", e.stack || e.message);
    failed++;
  } finally {
    if (token) {
      for (const sid of cleanup.shipments) await request("DELETE", `/api/shipments/${sid}`, null, token);
      for (const cid of cleanup.customers) await request("DELETE", `/api/customers/${cid}`, null, token);
    }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
