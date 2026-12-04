/**
 * The pre-release audit before v0.91.19 (2026-12-03), one check per fix:
 *   A  Withdrawing an amendment is a carrier call like the others: a failure gets a cause code and a reference, the connection's
 *      health follows it; an imported (QA) shipment refuses it with IMPORTED_SHIPMENT, like every other sending action.
 *   B  A saved secret goes only to the address it was saved for: a connection whose token URL or base URL changes needs its
 *      client secret, credential or API key entered again (an operator could otherwise send the stored one to an address of theirs).
 *   C  Space holds: a booking request whose send failed never reached the carrier, so its hold still ends (it counted as sent and
 *      held the space for good); a failed send after the hold ended doesn't take the space back, a send that works does.
 *   D  The archive ages a carrier failure by its last try: one still coming back stays live under its reference.
 *
 * Usage:   node tests/release-audit-0919.test.js
 * Prerequisites: Express server on :3001, not in production (the built-in DCSA carrier answers); the admin claudeagent@localhost /
 * TestFixture!2026Zq. No connection of its own for MAEU or ZIMU (scratch ones are made and removed here).
 */

import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
import { ensureOffices } from "./helpers/offices.mjs";
import { carrierActs, waitForCarrierReference } from "./helpers/dcsa-sim.mjs";
import { ensureContract } from "./helpers/contracts.mjs";

let passed = 0, failed = 0;
// The scenario is written in 2028. It runs in the same ISO weeks and on the same weekdays of the year after next
// (2028 itself until 2026 ends), so its dates never come within reach of today (TKT-WZ9QM1).
const isoWeek1Monday = y => { const jan4 = Date.UTC(y, 0, 4); return jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * 864e5; };
const SCENARIO_SHIFT = isoWeek1Monday(new Date().getUTCFullYear() + 2) - isoWeek1Monday(2028);
const scenarioDay = s => new Date(Date.parse(s) + SCENARIO_SHIFT).toISOString().slice(0, 10);
function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}
function request(method, p, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined && body !== null ? JSON.stringify(body) : null;
    const req = http.request({ method, hostname: "localhost", port: 3001, path: p, headers: {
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
const REF = /^CE-[A-Z0-9]{6}$/;
const waitFor = async (fn, ms = 8000) => { const until = Date.now() + ms; while (Date.now() < until) { const v = await fn(); if (v) return v; await sleep(200); } return null; };

(async () => {
  const cleanup = { integrations: [], shipments: [], allocations: [], contracts: [] };
  let token;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const own = list((await request("GET", "/api/carrier-integrations", null, token)).body);
    for (const code of ["MAEU", "ZIMU", "HLCU"]) if (own.some(i => i.carrierCode === code)) throw new Error(`${code} already has a connection here: this test needs it free`);
    const customer = async (companyName, address1, postalCode, city, countryIso2) =>
      (await request("POST", "/api/customers", { companyName, address1, postalCode, city, countryIso2 }, token)).body;
    // A Rotterdam furniture exporter and its New Jersey importer, as in the other booking tests.
    const shipper = await customer(`Van Leeuwen Meubelen ${rand} BV`, "Waalhaven Oostzijde 81", "3087 BM", "Rotterdam", "NL");
    const consignee = await customer(`Hudson Home Imports ${rand} Inc`, "250 Port Jersey Blvd", "07305", "Jersey City", "US");
    let n = 0;
    const shipment = async (tag, carrierCode, extra = {}, { etd = inDays(6), eta = inDays(18), containers = 2 } = {}) => {
      const s = (await request("POST", "/api/shipments", { contractId: (await ensureContract(token, { carrierCode: carrierCode, contractNumber: `${carrierCode}-SC-2026-0418`, pol: "NLRTM", pod: "USNYC" })).id, pol: "NLRTM", pod: "USNYC", carrierCode, status: "Active", contractType: "Central",
        contractRef: `${carrierCode}-SC-2026-0418`, etd, eta, incoterm: "FOB", commodityCode: "9999", freightTerms: "Prepaid",
        shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: shipper.id, principalName: shipper.companyName, emoOfficeId, imoOfficeId, ...extra }, token)).body;
      if (!s?.id) throw new Error(`shipment ${tag}: ${JSON.stringify(s)}`);
      await request("POST", `/api/shipments/${s.id}/legs`, { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC", etd, eta, carrierCode,
        vessel: "MAERSK KENSINGTON", vesselImo: "9333022", voyage: `451W${rand}${tag}` }, token);
      for (let i = 0; i < containers; i++) {
        n++;
        const c = await request("POST", "/api/containers", { shipmentId: s.id, containerNumber: `MSKU${String(Date.now()).slice(-5)}${n % 10}${i}`,
          sealNumber: `ML-${String(Date.now()).slice(-5)}${i}`, size: "40", type: "HC", hsCode: "940360", cargoDescription: "Wooden dining furniture, flat-packed",
          marksAndNumbers: `VLF ${tag} 1-120`, grossWeightKg: 11850 + i * 1090, volumeCbm: 64, numberOfPackages: 120, packageCode: "CT" }, token);
        if (!c.body?.id) throw new Error(`container ${tag}: ${JSON.stringify(c.body)}`);
      }
      return s.id;
    };
    const send = id => request("POST", `/api/shipments/${id}/edi-messages/booking-request`, {}, token);
    const booking = async id => (await request("GET", `/api/shipments/${id}/carrier-booking`, null, token)).body;

    // ─── B: a saved secret goes only to the address it was saved for ─────────────────────────────────────────────────────────
    console.log("\nB  A saved secret goes only to the address it was saved for");
    const zim = (await request("POST", "/api/carrier-integrations", { carrierCode: "ZIMU", adapterKey: "dcsa-bkg-v2", isActive: false, capabilities: ["booking"],
      baseUrl: "https://api.zim.example/dcsa", authType: "header", authHeaderName: "Authorization", credential: "Bearer zim-test-not-a-secret",
      apiKeyHeader: "KeyId", apiKey: "zim-key-not-a-secret", notes: "Scratch connection for tests/release-audit-0919.test.js" }, token)).body;
    if (!zim?.id) throw new Error(`scratch connection not created: ${JSON.stringify(zim)}`);
    cleanup.integrations.push(zim.id);
    const put = body => request("PUT", `/api/carrier-integrations/${zim.id}`, body, token);
    let r = await put({ baseUrl: "https://collector.example.net/dcsa" });
    assert("a new base URL with the credential and API key left blank is refused (400), naming both",
      r.status === 400 && /credential \(the base URL changed\)/.test(r.body?.error || "") && /API key \(the base URL changed\)/.test(r.body.error), JSON.stringify(r.body));
    r = await put({ baseUrl: "https://api.zim.example/dcsa/", notes: "Trailing slash only" });
    assert("the same address with a trailing slash is the same address: saved (200)", r.status === 200 && r.body?.notes === "Trailing slash only", JSON.stringify(r.body).slice(0, 200));
    r = await put({ baseUrl: "https://api2.zim.example/dcsa", credential: "Bearer zim-new-not-a-secret", apiKey: "zim-key2-not-a-secret" });
    assert("…entered again with the new address: saved (200)", r.status === 200 && r.body?.baseUrl === "https://api2.zim.example/dcsa" && r.body.hasCredential && r.body.hasApiKey,
      JSON.stringify(r.body).slice(0, 200));
    r = await put({ authType: "oauth2", tokenUrl: "https://auth.zim.example/oauth2/token", clientId: "cargodesk", clientSecret: "zim-secret-not-a-secret" });
    assert("OAuth2 set up with its secret (200)", r.status === 200 && r.body?.hasClientSecret === true, JSON.stringify(r.body).slice(0, 200));
    r = await put({ tokenUrl: "https://collector.example.net/token" });
    assert("a new token URL with the client secret left blank is refused (400)", r.status === 400 && /client secret \(the token URL changed\)/.test(r.body?.error || ""),
      JSON.stringify(r.body));
    r = await put({ clientId: "cargodesk-2" });
    assert("other changes keep the secret (200): the token URL didn't move", r.status === 200 && r.body?.clientId === "cargodesk-2" && r.body.hasClientSecret,
      JSON.stringify(r.body).slice(0, 200));
    r = await put({ tokenUrl: "https://auth2.zim.example/oauth2/token", clientSecret: "zim-secret2-not-a-secret" });
    assert("…a new token URL with the secret entered again (200)", r.status === 200 && r.body?.tokenUrl === "https://auth2.zim.example/oauth2/token", JSON.stringify(r.body).slice(0, 200));

    // ─── C: a failed send doesn't hold the space for good ─────────────────────────────────────────────────────────────────────
    console.log("\nC  Space holds: a booking request whose send failed is not with the carrier");
    const contract = (await request("POST", "/api/contracts", { contractNumber: `TC-AU19-${rand}`, carrierCode: "HLCU", status: "Active",
      validFrom: scenarioDay("2028-01-01"), validTo: scenarioDay("2028-12-31"), legs: [{ pol: "NLRTM", pod: "USNYC" }],
      rates: [{ serviceCode: "OF", amount: 1850, currency: "USD", unit: "per_container" }] }, token)).body;
    if (!contract?.id) throw new Error(`contract: ${JSON.stringify(contract)}`);
    cleanup.contracts.push(contract.id);
    // Its own rule: 0 days, so the hold is due the day it is taken.
    const space = (await request("POST", "/api/allocations", { contractId: contract.id, routingIds: [contract.routings[0].id], allocatedTEU: 10,
      effectiveDate: scenarioDay("2028-01-01"), endDate: scenarioDay("2028-06-30"), holdOwnRule: true, holdDays: 0, holdCutoffDays: 7, holdAction: "release" }, token)).body;
    if (!space?.id) throw new Error(`space configuration: ${JSON.stringify(space)}`);
    cleanup.allocations.push(space.id);
    const H = await shipment("H", "HLCU", { contractId: contract.id, contractRef: contract.contractNumber, allocationId: space.id },
      { etd: scenarioDay("2028-03-08"), eta: scenarioDay("2028-03-20") }); // 2 × 40HC = 4 TEU
    cleanup.shipments.push(H); // on the scratch contract, which goes afterwards
    const hold = async () => (await request("GET", `/api/shipments/${H}/space-hold`, null, token)).body;
    const alloc = async () => list((await request("GET", "/api/allocations", null, token)).body).find(a => a.id === space.id);
    const sweep = async () => (await request("POST", "/api/space-holds/sweep", { shipmentIds: [H] }, token)).body;

    await request("POST", "/api/test-tools/dcsa-sim/next-answer", { answer: "down" }, token);
    const f1 = await send(H);
    assert("the request doesn't reach the carrier (503): the booking says so", f1.body?.connectionError?.code === "CARRIER-DOWN" && (await booking(H)).lastResponseStatus === "send_failed",
      JSON.stringify(f1.body?.connectionError).slice(0, 200));
    const shipmentH = (await request("GET", `/api/shipments/${H}`, null, token)).body;
    assert("the shipment says the send failed (bookingSendFailed), for the dashboard's counts", shipmentH?.bookingStatus === "Pending" && shipmentH.bookingSendFailed === true,
      JSON.stringify({ s: shipmentH?.bookingStatus, f: shipmentH?.bookingSendFailed }));
    assert("…so its space is still only held (it was counted as sent, for good)", (await hold())?.state === "held", JSON.stringify(await hold()));
    assert("the sweep ends the hold (released)", (await sweep())?.released === 1);
    let a = await alloc();
    assert("…and its 4 TEU go back to the pool", a?.pendingTEU === 0 && a.notBookedTEU === 0, JSON.stringify({ p: a?.pendingTEU, n: a?.notBookedTEU }));
    await request("POST", "/api/test-tools/dcsa-sim/next-answer", { answer: "down" }, token);
    const f2 = await send(H);
    assert("sent again, failed again: the hold stays ended, the space isn't taken back", f2.body?.connectionError?.code === "CARRIER-DOWN" && (await hold())?.state === "released"
      && (await alloc())?.pendingTEU === 0, JSON.stringify([f2.body?.connectionError?.code, (await hold())?.state, (await alloc())?.pendingTEU]));
    const ok3 = await send(H);
    await waitForCarrierReference(request, token, H);
    a = await alloc();
    assert("sent again, and the carrier has it: the space counts again, awaiting the carrier", ok3.status === 201 && !ok3.body?.connectionError
      && (await hold())?.state === "sent" && a?.pendingTEU === 4 && a.awaitingCarrierTEU === 4, JSON.stringify([ok3.status, (await hold())?.state, a?.pendingTEU, a?.awaitingCarrierTEU]));

    // ─── A: withdrawing an amendment is a carrier call like the others ───────────────────────────────────────────────────────
    console.log("\nA  Withdrawing an amendment: its failure gets a reference; an imported shipment refuses it");
    const W = await shipment("W", "MAEU");
    await send(W);
    await waitForCarrierReference(request, token, W);
    await carrierActs(request, token, W, "confirm");
    await waitFor(async () => (await booking(W))?.status === "Confirmed");
    const ctr = list((await request("GET", `/api/containers?shipmentId=${W}`, null, token)).body)[0];
    await request("PUT", `/api/shipments/${W}/containers/${ctr.id}`, { ...ctr, seals: undefined, grossWeightKg: 12650 }, token);
    const amend = await request("POST", `/api/shipments/${W}/carrier-booking/send-update`, {}, token);
    const received = await waitFor(async () => { const b = await booking(W); return b?.carrierState?.amendedBookingStatus === "AMENDMENT_RECEIVED" ? b : null; });
    assert("an amendment waits at the carrier", amend.status === 200 && !!received, JSON.stringify(amend.body).slice(0, 200));
    // MAEU's connection now points at a closed port (a connection of its own wins over the demo carrier).
    const maeu = (await request("POST", "/api/carrier-integrations", { carrierCode: "MAEU", adapterKey: "dcsa-bkg-v2", isActive: true, capabilities: ["booking"],
      baseUrl: "http://127.0.0.1:59998", authType: "header", authHeaderName: "Authorization", credential: "Bearer test-not-a-secret",
      notes: "Scratch connection for tests/release-audit-0919.test.js" }, token)).body;
    if (!maeu?.id) throw new Error(`scratch MAEU connection not created: ${JSON.stringify(maeu)}`);
    cleanup.integrations.push(maeu.id);
    const w1 = await request("POST", `/api/shipments/${W}/carrier-booking/withdraw-amendment`, { reason: "Weight confirmed by phone" }, token);
    const we = w1.body?.connectionError;
    assert("the withdrawal can't reach the carrier: 502, CARRIER-UNREACHABLE under a reference, the fix and the reference in the message",
      w1.status === 502 && we?.code === "CARRIER-UNREACHABLE" && REF.test(we.ref) && new RegExp(`Reference ${we.ref}`).test(w1.body.error || "")
        && /amendment's withdrawal/.test(`${we.title} ${we.brief}`), JSON.stringify(w1.body).slice(0, 400));
    const open = (await request("GET", `/api/shipments/${W}/carrier-connection?area=booking`, null, token)).body?.error;
    assert("…the shipment shows it as its open failure", open?.ref === we?.ref, JSON.stringify(open).slice(0, 200));
    const look = (await request("GET", `/api/carrier-call-errors?ref=${we?.ref}`, null, token)).body;
    assert("…the admin's lookup has the operation", look?.operation === "amendment-withdrawal" && look.shipmentId === W, JSON.stringify(look).slice(0, 200));
    const mh = list((await request("GET", "/api/carrier-connection-health", null, token)).body).find(h => h.key === maeu.id);
    assert("…and the connection's health counts it", mh?.consecutiveFailures === 1 && mh.lastFailureRef === we?.ref, JSON.stringify(mh));
    assert("nothing changed on the booking: the amendment still waits", (await booking(W))?.carrierState?.amendedBookingStatus === "AMENDMENT_RECEIVED");
    await request("DELETE", `/api/carrier-integrations/${maeu.id}`, null, token);
    cleanup.integrations = cleanup.integrations.filter(id => id !== maeu.id);
    const w2 = await request("POST", `/api/shipments/${W}/carrier-booking/withdraw-amendment`, {}, token);
    assert("through the demo carrier again it goes (200), and the failure is settled", w2.status === 200
      && !(await request("GET", `/api/shipments/${W}/carrier-connection?area=booking`, null, token)).body?.error, JSON.stringify(w2.body).slice(0, 200));

    const exp = await request("POST", `/api/shipments/${W}/qa-export`, { whatWentWrong: "Audit check: an imported shipment sends nothing.", steps: "1. Import it\n2. Withdraw the amendment" }, token);
    const imp = await request("POST", "/api/shipment-import", { file: exp.body }, token);
    const I = imp.body?.shipmentId;
    const wi = I ? await request("POST", `/api/shipments/${I}/carrier-booking/withdraw-amendment`, {}, token) : null;
    assert("an imported copy refuses the withdrawal: 409 IMPORTED_SHIPMENT, like Send update", imp.status === 201 && wi?.status === 409 && wi.body?.code === "IMPORTED_SHIPMENT",
      JSON.stringify([imp.status, imp.body?.error, wi?.status, wi?.body]).slice(0, 300));

    // ─── D: the archive ages a failure by its last try ───────────────────────────────────────────────────────────────────────
    console.log("\nD  The archive ages a carrier failure by its last try");
    const require = createRequire(import.meta.url);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cargodesk-archive-test-"));
    process.env.ARCHIVE_DATA_DIR = path.join(dir, "archive");
    const archive = require("../lib/archive.js");
    const { PGlite } = require("@electric-sql/pglite");
    const live = new PGlite(); // in memory: the live table, as lib/carrier-connections.js reads it
    try {
      await live.query("CREATE TABLE carrier_call_errors (ref TEXT PRIMARY KEY, at TEXT NOT NULL, last_try_at TEXT, code TEXT)");
      const old = new Date(Date.now() - 120 * 864e5).toISOString(), recent = new Date(Date.now() - 2 * 864e5).toISOString();
      await live.query("INSERT INTO carrier_call_errors VALUES ('CE-OLD001',$1,$1,'CARRIER-DOWN'), ('CE-OLD002',$1,$2,'CARRIER-DOWN'), ('CE-OLD003',$1,NULL,'CARRIER-AUTH')", [old, recent]);
      const q = (sql, params) => live.query(sql, params).then(x => x.rows);
      const moved = await archive.move({ kind: "carrier_call_errors", table: "carrier_call_errors", idColumn: "ref", createdColumn: "at", ageColumn: "last_try_at", olderThanDays: 90, query: q });
      const left = (await q("SELECT ref FROM carrier_call_errors ORDER BY ref")).map(x => x.ref);
      assert("first seen 120 days ago, tried again 2 days ago: stays live; the two quiet for 120 days are archived", moved.moved === 2 && JSON.stringify(left) === '["CE-OLD002"]',
        JSON.stringify({ moved, left }));
      assert("…and found in the archive", (await archive.get("carrier_call_errors", "CE-OLD001"))?.code === "CARRIER-DOWN"
        && (await archive.get("carrier_call_errors", "CE-OLD003"))?.code === "CARRIER-AUTH");
      let bad = null;
      try { await archive.move({ kind: "x", table: "carrier_call_errors", idColumn: "ref", createdColumn: "at", ageColumn: "at; DROP", query: q }); } catch (e) { bad = e.message; }
      assert("a column name that isn't one is refused", /bad table or column/.test(bad || ""), bad);
    } finally {
      await live.close().catch(() => null);
      await archive.close().catch(() => null);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch (e) {
    console.error(`  ✗ stopped: ${e.message}`); failed++;
  } finally {
    // The scratch connections decide how MAEU and ZIMU are booked, and the space configuration and its contract what HLCU shipments
    // are offered: removed (resolver rows), with the one shipment on them. The other shipments stay (verification data). The demo
    // carrier's next answer is reset.
    if (token) {
      await request("POST", "/api/test-tools/dcsa-sim/next-answer", { answer: null }, token).catch(() => null);
      for (const id of cleanup.integrations) await request("DELETE", `/api/carrier-integrations/${id}`, null, token).catch(() => null);
      for (const id of cleanup.shipments) await request("DELETE", `/api/shipments/${id}`, null, token).catch(() => null);
      for (const id of cleanup.allocations) await request("DELETE", `/api/allocations/${id}`, null, token).catch(() => null);
      for (const id of cleanup.contracts) await request("DELETE", `/api/contracts/${id}`, null, token).catch(() => null);
    }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
