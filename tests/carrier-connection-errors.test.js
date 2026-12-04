/**
 * Carrier connection errors (story TKT-CDKTEN, 2026-12-01, mockup da469eb5; the user's decisions of 1 Dec, all "as recommended").
 * End to end against the built-in DCSA carrier and a scratch connection that can't be reached or signed in to:
 *   - every failure gets a cause code and a reference (CE-XXXXXX); the user sees what didn't work, briefly; the admin looks the
 *     reference up and gets everything, the server log line included; a repeat of the same failure counts a try
 *   - CARRIER-UNREACHABLE (a closed port), CARRIER-AUTH (a token service that refuses), CARRIER-DOWN (the demo answers 503)
 *   - the connection's health: failing after two failures in a row (an admin alert), healthy again after a call works;
 *     the active check (sign in, ask for a booking that can't exist)
 *   - CARRIER-TIMEOUT on a booking request (B5): Pending, waiting to hear from the carrier; Send again refused while waiting; the
 *     carrier's notification matched by our reference (GET the booking, CR = the shipment)
 *   - Send update only when the carrier would receive something new (NOTHING_CHANGED), unless the carrier asked
 *   - the archive: failures older than the limit move to the archive database; the lookup still finds them there
 *
 * Usage:   node tests/carrier-connection-errors.test.js
 * Prerequisites: Express server on :3001, not in production (the built-in DCSA carrier plays MAEU); the admin claudeagent@localhost /
 * TestFixture!2026Zq. Takes about 40 s (one booking request waits out the carrier call timeout, 15 s by default).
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
const REF = /^CE-[A-Z0-9]{6}$/;

(async () => {
  const cleanup = { office: null, branch: null, integration: null };
  let token;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { imoOfficeId } = await ensureOffices(token);
    const branch = (await request("POST", "/api/branches", { code: `CCE${rand}`, name: `CargoDesk Logistics Rotterdam Links ${rand} BV`, countryCode: "NL",
      city: "Rotterdam", address: "Wilhelminakade 909", locode: "NLRTM", taxRegistrationNumber: "NL004495445B01", currency: "EUR",
      email: "export.rotterdam@cargodesk.example", phone: "+31 10 555 0142", scac: "CDLR" }, token)).body;
    cleanup.branch = branch?.id || null;
    const letters = Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join("");
    const office = (await request("POST", "/api/offices", { unlocode: `NL${letters}`, countryCode: "NL", department: "SE", name: `Rotterdam Export Links ${rand}`, branchId: branch.id }, token)).body;
    if (!office?.id) throw new Error(`scratch office not created: ${JSON.stringify(office)}`);
    cleanup.office = office.id;
    const customer = async (companyName, address1, postalCode, city, countryIso2, extra = {}) =>
      (await request("POST", "/api/customers", { companyName, address1, postalCode, city, countryIso2, ...extra }, token)).body;
    // A Rotterdam furniture exporter and its New Jersey importer, as everywhere in the booking tests.
    const shipper = await customer(`Van Leeuwen Meubelen ${rand} BV`, "Waalhaven Oostzijde 81", "3087 BM", "Rotterdam", "NL", { email: "logistics@vanleeuwen.example", phone: "+31 10 428 1100" });
    const consignee = await customer(`Hudson Home Imports ${rand} Inc`, "250 Port Jersey Blvd", "07305", "Jersey City", "US", { phone: "+1 201 555 0188" });

    let n = 0;
    const shipment = async (tag, carrierCode = "MAEU", vessel = { vessel: "MAERSK KENSINGTON", vesselImo: "9333022" }) => {
      const s = (await request("POST", "/api/shipments", { contractId: (await ensureContract(token, { carrierCode: carrierCode, contractNumber: `${carrierCode}-SC-2026-0418`, pol: "NLRTM", pod: "USNYC" })).id, pol: "NLRTM", pod: "USNYC", carrierCode, status: "Active", contractType: "Central",
        contractRef: `${carrierCode}-SC-2026-0418`, etd: inDays(6), eta: inDays(18), incoterm: "FOB", commodityCode: "9999", freightTerms: "Prepaid",
        shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: shipper.id, principalName: shipper.companyName, emoOfficeId: office.id, imoOfficeId }, token)).body;
      if (!s?.id) throw new Error(`shipment ${tag}: ${JSON.stringify(s)}`);
      await request("POST", `/api/shipments/${s.id}/legs`, { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC",
        etd: inDays(6), eta: inDays(18), carrierCode, ...vessel, voyage: `451W${rand}${tag}` }, token);
      for (let i = 0; i < 2; i++) {
        n++;
        const c = await request("POST", "/api/containers", { shipmentId: s.id, containerNumber: `MSKU${String(Date.now()).slice(-5)}${n % 10}${i}`,
          sealNumber: `ML-${String(Date.now()).slice(-5)}${i}`, size: "40", type: "HC", hsCode: "940360", cargoDescription: "Wooden dining furniture, flat-packed",
          marksAndNumbers: `VLF ${tag} 1-120`, grossWeightKg: 11850 + i * 1090, volumeCbm: 64, numberOfPackages: 120, packageCode: "CT" }, token);
        if (!c.body?.id) throw new Error(`container ${tag}: ${JSON.stringify(c.body)}`);
      }
      return s.id;
    };
    const send = (id, body = {}) => request("POST", `/api/shipments/${id}/edi-messages/booking-request`, body, token);
    const booking = async id => (await request("GET", `/api/shipments/${id}/carrier-booking`, null, token)).body;
    const openError = async (id, area = "booking") => (await request("GET", `/api/shipments/${id}/carrier-connection?area=${area}`, null, token)).body?.error;
    const health = async key => list((await request("GET", "/api/carrier-connection-health", null, token)).body).find(h => h.key === key);

    console.log("\nThe six cause codes");
    const codes = list((await request("GET", "/api/carrier-call-errors/codes", null, token)).body).map(c => c.code);
    assert("CARRIER-TIMEOUT, -UNREACHABLE, -AUTH, -REFUSED, -DOWN, -BAD-ANSWER", JSON.stringify(codes) === JSON.stringify(
      ["CARRIER-TIMEOUT", "CARRIER-UNREACHABLE", "CARRIER-AUTH", "CARRIER-REFUSED", "CARRIER-DOWN", "CARRIER-BAD-ANSWER"]), JSON.stringify(codes));

    // ─── A connection that can't be reached (ZIM's, pointed at a closed port, 59999) ────────────────────────────────────────────────
    console.log("\nCARRIER-UNREACHABLE: the request never reached the carrier");
    const existingZim = list((await request("GET", "/api/carrier-integrations", null, token)).body).find(i => i.carrierCode === "ZIMU");
    if (existingZim) throw new Error("ZIMU already has a connection here: this test needs it free");
    const zim = (await request("POST", "/api/carrier-integrations", { carrierCode: "ZIMU", adapterKey: "dcsa-bkg-v2", isActive: true, capabilities: ["booking"],
      baseUrl: "http://127.0.0.1:59999", authType: "header", authHeaderName: "Authorization", credential: "Bearer test-not-a-secret",
      notes: "Scratch connection for tests/carrier-connection-errors.test.js" }, token)).body;
    if (!zim?.id) throw new Error(`scratch connection not created: ${JSON.stringify(zim)}`);
    cleanup.integration = zim.id;
    const Z = await shipment("Z", "ZIMU", { vessel: "ZIM SAMMY OFER", vesselImo: "9931070" });
    const z1 = await send(Z);
    const ce1 = z1.body?.connectionError;
    assert("the send says what didn't work: CARRIER-UNREACHABLE under a reference, the carrier doesn't have it",
      z1.status === 201 && ce1?.code === "CARRIER-UNREACHABLE" && REF.test(ce1.ref) && ce1.received === "no" && /didn't reach ZIMU/.test(ce1.title),
      JSON.stringify(z1.body).slice(0, 400));
    assert("…and no longer \"fetch failed\": the network's own reason", /couldn't be reached \(ECONNREFUSED\)/.test(z1.body?.carrierError || "") && ce1?.words === "ECONNREFUSED",
      JSON.stringify([z1.body?.carrierError, ce1?.words]));
    assert("the booking: not received (send_failed)", (await booking(Z)).lastResponseStatus === "send_failed");
    const shown = await openError(Z);
    assert("the shipment page reads the open failure: brief, the fix, the reference; never the request", shown?.ref === ce1.ref && !!shown.brief && !!shown.fix
      && shown.request === undefined && shown.answer === undefined, JSON.stringify(shown).slice(0, 300));
    const full = (await request("GET", `/api/carrier-call-errors?ref=${ce1.ref.toLowerCase()}`, null, token)).body;
    assert("the admin looks the reference up (case doesn't matter): everything, and the server log line starting with it",
      full?.ref === ce1.ref && full.request?.startsWith("POST") && full.networkCode === "ECONNREFUSED" && full.archived === false
      && new RegExp(`ERROR carrier-call ref=${ce1.ref} code=CARRIER-UNREACHABLE carrier=ZIMU`).test(full.logLine), JSON.stringify(full).slice(0, 400));
    const notMine = await request("GET", "/api/carrier-call-errors?ref=CE-ZZZZZZ", null, token);
    assert("an unknown reference: 404, here or in the archive", notMine.status === 404);
    let zh = await health(zim.id);
    assert("one failure: the connection isn't failing yet (two in a row)", zh?.consecutiveFailures === 1 && zh.state !== "failing", JSON.stringify(zh));
    const z2 = await send(Z);
    zh = await health(zim.id);
    const twice = (await request("GET", `/api/carrier-call-errors?ref=${ce1.ref}`, null, token)).body;
    assert("sent again, failed the same way: one more try on the same reference, and the connection is failing", z2.body?.connectionError?.ref === ce1.ref
      && twice?.tries === 2 && zh?.state === "failing" && zh.consecutiveFailures === 2 && !!zh.failingSince, JSON.stringify([z2.body?.connectionError?.ref, twice?.tries, zh?.state]));
    const alerts = list((await request("GET", "/api/carrier-connection-health/alerts", null, token)).body);
    assert("one alert for the admins, for the connection (not per booking)", alerts.filter(a => a.key === zim.id && a.kind === "failing").length === 1, JSON.stringify(alerts).slice(0, 300));
    const known = await openError(Z);
    assert("the user is told it's a known problem, the actions off while it lasts (decision 5)", known?.known?.outage === true && known.known.bookingsAffected >= 1,
      JSON.stringify(known?.known));
    const chk = (await request("POST", `/api/carrier-connection-health/${zim.id}/check`, {}, token)).body;
    assert("Check now: the active check fails the same way, recorded under area health", chk?.ok === false && chk.record?.code === "CARRIER-UNREACHABLE" && chk.record.area === "health",
      JSON.stringify(chk).slice(0, 300));

    // ─── The same connection, signing in with OAuth2 at a token service that refuses it ──────────────────────────────────────
    console.log("\nCARRIER-AUTH: the token service refuses the credentials");
    await request("PUT", `/api/carrier-integrations/${zim.id}`, { authType: "oauth2", tokenUrl: "http://127.0.0.1:3001/cma-sim/as/token.oauth2",
      clientId: "cargodesk-wrong", clientSecret: "not-the-secret" }, token);
    const z3 = await send(Z);
    assert("CARRIER-AUTH, with the token service's own words; nothing reached the carrier", z3.body?.connectionError?.code === "CARRIER-AUTH"
      && /invalid_client/.test(z3.body.connectionError.words || "") && /can't sign in to ZIMU/.test(z3.body.connectionError.title), JSON.stringify(z3.body?.connectionError));

    // ─── The demo carrier: down, then working again ──────────────────────────────────────────────────────────────────────────
    console.log("\nCARRIER-DOWN, then the connection works again");
    const D = await shipment("D");
    await request("POST", "/api/test-tools/dcsa-sim/next-answer", { answer: "down" }, token);
    const d1 = await send(D);
    assert("the demo carrier answers 503: CARRIER-DOWN, try again later", d1.body?.connectionError?.code === "CARRIER-DOWN" && d1.body.connectionError.httpStatus === 503,
      JSON.stringify(d1.body?.connectionError));
    const d2 = await send(D);
    await waitForCarrierReference(request, token, D);
    assert("sent again, it works: the failure is settled, the connection healthy", d2.status === 201 && !d2.body?.connectionError && !(await openError(D))
      && (await health("dcsa-simulator"))?.state === "ok", JSON.stringify([d2.status, await openError(D)]).slice(0, 300));
    const simCheck = (await request("POST", "/api/carrier-connection-health/dcsa-simulator/check", {}, token)).body;
    assert("Check now on the demo carrier: signed in and reached (\"not found\" as expected)", simCheck?.ok === true, JSON.stringify(simCheck));

    // ─── Send update only when something changed ─────────────────────────────────────────────────────────────────────────────
    console.log("\nSend update only when the carrier would receive something new");
    await carrierActs(request, token, D, "confirm");
    const same = await request("POST", `/api/shipments/${D}/carrier-booking/send-update`, {}, token);
    assert("nothing changed: refused (409 NOTHING_CHANGED), saying so", same.status === 409 && same.body?.code === "NOTHING_CHANGED", JSON.stringify(same.body));
    const ctr = list((await request("GET", `/api/containers?shipmentId=${D}`, null, token)).body)[0];
    await request("PUT", `/api/shipments/${D}/containers/${ctr.id}`, { ...ctr, seals: undefined, grossWeightKg: 12650 }, token);
    const changed = await request("POST", `/api/shipments/${D}/carrier-booking/send-update`, {}, token);
    assert("a container's weight changed: the amendment goes", changed.status === 200 && changed.body?.booking?.lastResponseStatus === "amendment_requested",
      JSON.stringify(changed.body).slice(0, 200));
    const A = await shipment("A");
    await send(A);
    await waitForCarrierReference(request, token, A);
    await carrierActs(request, token, A, "requestUpdate", "Please confirm the cargo weight per container");
    const answer = await request("POST", `/api/shipments/${A}/carrier-booking/send-update`, {}, token);
    assert("the carrier asks for an update: sending it unchanged answers the ask (L2)", answer.status === 200, JSON.stringify(answer.body).slice(0, 200));

    // ─── A booking request that times out (B5) ───────────────────────────────────────────────────────────────────────────────
    console.log("\nCARRIER-TIMEOUT: the carrier may have it (B5)");
    const T = await shipment("T");
    await request("POST", "/api/test-tools/dcsa-sim/next-answer", { answer: "timeout" }, token);
    const t0 = Date.now();
    const t1 = await send(T);
    const te = t1.body?.connectionError;
    assert("no answer in time: CARRIER-TIMEOUT, maybe received, a wait until a set time", te?.code === "CARRIER-TIMEOUT" && te.received === "maybe" && !!te.waitUntil
      && /may still have received it/.test(te.brief), JSON.stringify(te));
    const bt = await booking(T);
    assert("the booking: Pending, waiting to hear from the carrier (no reference yet)", bt.status === "Pending" && bt.lastResponseStatus === "send_unknown" && !bt.carrierBookingRequestReference,
      JSON.stringify([bt.status, bt.lastResponseStatus, bt.carrierBookingRequestReference]));
    const early = await send(T);
    assert("Send again while waiting: refused (WAITING_FOR_CARRIER), saying until when", early.status === 409 && early.body?.code === "WAITING_FOR_CARRIER" && !!early.body.waitUntil,
      JSON.stringify(early.body));
    let adopted = null;
    for (let i = 0; i < 40 && !adopted; i++) { await sleep(500); const b = await booking(T); if (b.carrierBookingRequestReference) adopted = b; }
    assert("the carrier's notification is matched by our reference: the booking takes its reference", /^SIM-/.test(adopted?.carrierBookingRequestReference || ""),
      `${JSON.stringify(adopted).slice(0, 200)} after ${Math.round((Date.now() - t0) / 1000)} s`);
    assert("…and the timeout is settled", !(await openError(T)));

    // ─── The archive ─────────────────────────────────────────────────────────────────────────────────────────────────────────
    console.log("\nThe archive: kept for good, still found");
    const run = (await request("POST", "/api/archive/carrier-call-errors/run", { olderThanDays: 0 }, token)).body;
    const arch = (await request("GET", `/api/carrier-call-errors?ref=${ce1.ref}`, null, token)).body;
    assert("the failures move to the archive database", run?.moved >= 4 && run.kept === 0, JSON.stringify(run));
    assert("the reference is still found, from the archive, with everything", arch?.ref === ce1.ref && arch.archived === true && !!arch.archivedAt
      && new RegExp(`ref=${ce1.ref}`).test(arch.logLine), JSON.stringify(arch).slice(0, 300));
    const again = (await request("POST", "/api/archive/carrier-call-errors/run", { olderThanDays: 0 }, token)).body;
    assert("run again: nothing left to move", again?.moved === 0, JSON.stringify(again));
  } catch (e) {
    console.error(`  ✗ stopped: ${e.message}`); failed++;
  } finally {
    // The scratch connection decides how ZIMU is booked: removed (a resolver row, not verification data). The demo carrier's next
    // answer is reset; the scratch office and branch are retired.
    if (token) await request("POST", "/api/test-tools/dcsa-sim/next-answer", { answer: null }, token).catch(() => null);
    if (cleanup.integration) {
      const del = await request("DELETE", `/api/carrier-integrations/${cleanup.integration}`, null, token);
      assert("the scratch connection is removed again", del.status === 200);
    }
    if (cleanup.office) await retireOffice(token, cleanup.office).catch(() => null);
    if (cleanup.branch) await retireBranch(token, cleanup.branch).catch(() => null);
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
