/**
 * E-mails when the carrier answers a booking (C2, lib/booking-notices.js; mockup "Charge Codes, Retries, E-mails and Copy",
 * answers 8 A, 9 B, 10 A). The export office switches them on and picks the answers (off until then); the addresses are typed
 * on each shipment; a confirmation carries the Booking Confirmation (BC01), generated then and saved on the shipment; a copy
 * goes to whoever sent the booking request. Played against the built-in DCSA carrier (CMDU) through Test Tools, with a fake
 * SMTP server in this process that the office's mail account points at.
 *
 * Usage:
 *   node tests/booking-notices.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001, not in production (the built-in DCSA carrier plays CMDU), and the PDF Render
 *     Service on :3003 (the BC01)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - NLRTM, USNYC in port_locations (the reference data)
 */

import net from "node:net";
import { createRequire } from "node:module";
import { ensureOffices } from "./helpers/offices.mjs";
import { ensureContract } from "./helpers/contracts.mjs";
import { carrierActs, waitForCarrierReference } from "./helpers/dcsa-sim.mjs";

const { eventOf, EVENTS, DEFAULT_KEYS, OPT_IN } = createRequire(import.meta.url)("../lib/booking-notices.js");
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

// ── A fake SMTP server: accepts everything, keeps each message (envelope + raw data) ──
const mails = [];
const smtp = net.createServer(sock => {
  let mail = null, inData = false, buf = "";
  const say = line => sock.write(`${line}\r\n`);
  say("220 localhost ESMTP fake");
  sock.on("data", chunk => {
    buf += chunk.toString("utf8");
    for (;;) {
      if (inData) {
        const end = buf.indexOf("\r\n.\r\n");
        if (end < 0) return;
        mail.data = buf.slice(0, end); buf = buf.slice(end + 5); inData = false;
        mails.push(mail); mail = null; say("250 OK queued");
        continue;
      }
      const nl = buf.indexOf("\r\n");
      if (nl < 0) return;
      const line = buf.slice(0, nl); buf = buf.slice(nl + 2);
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === "EHLO" || cmd === "HELO") say("250 localhost");
      else if (cmd === "MAIL") { mail = { from: line.replace(/^MAIL FROM:\s*/i, ""), rcpt: [] }; say("250 OK"); }
      else if (cmd === "RCPT") { mail?.rcpt.push(line.replace(/^RCPT TO:\s*<?([^>\s]+)>?.*$/i, "$1")); say("250 OK"); }
      else if (cmd === "DATA") { inData = true; say("354 End data with <CR><LF>.<CR><LF>"); }
      else if (cmd === "QUIT") { say("221 Bye"); sock.end(); return; }
      else say("250 OK");
    }
  });
  sock.on("error", () => {});
});
// A header's value, unfolded and with its encoded words decoded (nodemailer encodes "·" and "→").
const header = (data, name) => {
  const head = data.split("\r\n\r\n")[0].replace(/\r\n[ \t]+/g, " ");
  const m = head.match(new RegExp(`^${name}:\\s*(.*)$`, "im"));
  if (!m) return "";
  return m[1].replace(/\?=\s+=\?/g, "?==?").replace(/=\?UTF-8\?([QB])\?([^?]*)\?=/gi, (_, enc, text) => enc.toUpperCase() === "B"
    ? Buffer.from(text, "base64").toString("utf8")
    : Buffer.from(text.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, (__, h) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8"));
};

(async () => {
  const cleanup = { shipments: [], customers: [] };
  let token, officeId;
  await new Promise(r => smtp.listen(0, "127.0.0.1", r));
  const smtpPort = smtp.address().port;
  try {
    console.log("\nWhich answer a carrier message is (eventOf, pure)");
    assert("seven answers: the six usual ones, and a change after confirming only for an office that opts in", EVENTS.length === 7 && DEFAULT_KEYS.length === 6
      && OPT_IN.join() === "changed_after_confirming" && !DEFAULT_KEYS.includes("changed_after_confirming"));
    assert("a first confirmation = confirmed", eventOf({ before: "Pending", after: "Confirmed", next: { bookingStatus: "CONFIRMED" }, changed: ["bookingStatus"] }) === "confirmed");
    assert("with changes", eventOf({ before: "Pending", after: "Confirmed", changed: ["bookingStatus"], changes: [{ field: "vessel" }] }) === "confirmed_with_changes");
    assert("some containers = partly confirmed (before changes)", eventOf({ before: "Pending", after: "Confirmed", changes: [{ field: "equipment" }], partial: { lines: [{ code: "45G1", asked: 3, confirmed: 2 }] } }) === "partly_confirmed");
    assert("rejected or declined", eventOf({ before: "Pending", after: "Rejected" }) === "rejected");
    assert("asks for an update", eventOf({ before: "Pending", after: "Pending", next: { bookingStatus: "PENDING_UPDATE" }, changed: ["bookingStatus"] }) === "update_asked");
    assert("an amendment asked of a confirmed booking counts too", eventOf({ before: "Confirmed", after: "Confirmed", next: { bookingStatus: "PENDING_AMENDMENT" }, changed: ["bookingStatus"] }) === "update_asked");
    assert("cancellation confirmed", eventOf({ before: "Confirmed", after: "Cancelled", next: { bookingCancellationStatus: "CANCELLATION_CONFIRMED" } }) === "cancellation_confirmed");
    assert("the carrier cancelling on its own isn't one of them", eventOf({ before: "Confirmed", after: "Cancelled", next: { bookingStatus: "CANCELLED" } }) === null);
    assert("already confirmed (a poll) sends nothing", eventOf({ before: "Confirmed", after: "Confirmed", next: { bookingStatus: "CONFIRMED" } }) === null);

    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body?.token;
    if (!token) throw new Error("login failed");
    const { imoOfficeId } = await ensureOffices(token);
    // The test's own export office (ZZ sorts last: ensureOffices never picks it for another suite).
    const made = await request("POST", "/api/offices", { unlocode: "ZZBKN", countryCode: "ZZ", department: "SE", name: "Booking Notices Test Export Office" }, token);
    officeId = made.status === 201 ? made.body.id : list((await request("GET", "/api/offices", null, token)).body).find(o => o.code === "ZZ-ZZBKN-SE")?.id;
    if (!officeId) throw new Error(`office not created: ${JSON.stringify(made.body)}`);
    await request("PUT", `/api/offices/${officeId}`, { isActive: true }, token);
    // A rerun on the same database finds the mail account saved last time (there is no delete): the first check needs none.
    const hadAccount = !!(await request("GET", `/api/offices/${officeId}/mail-settings`, null, token)).body?.id;
    const contract = await ensureContract(token, { carrierCode: "CMDU", contractNumber: "CMDU-NOTICES-2026", pol: "NLRTM", pod: "USNYC" });
    const shipper = (await request("POST", "/api/customers", { companyName: `Van Leeuwen Meubelen ${rand} BV` }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Hudson Home Imports ${rand} Inc` }, token)).body;
    cleanup.customers.push(shipper.id, consignee.id);
    let seq = 0;
    const waitUntil = async (fn, ms = 8000) => { const until = Date.now() + ms; while (Date.now() < until) { if (await fn()) return true; await sleep(250); } return false; };
    const notices = async id => (await request("GET", `/api/shipments/${id}/notify-recipients`, null, token)).body;
    // A Central CMDU shipment of two 40' HC on a sailing, ready to book.
    const newShipment = async () => {
      const s = (await request("POST", "/api/shipments", {
        pol: "NLRTM", pod: "USNYC", carrierCode: "CMDU", status: "Active", contractType: "Central", contractId: contract.id, contractRef: contract.contractNumber,
        etd: inDays(15), eta: inDays(27), cargoReadyDate: inDays(8), incoterm: "FOB", commodityCode: "9999",
        shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: shipper.id, principalName: shipper.companyName, emoOfficeId: officeId, imoOfficeId }, token)).body;
      if (!s?.id) throw new Error(`shipment not created: ${JSON.stringify(s)}`);
      cleanup.shipments.push(s.id);
      for (let i = 0; i < 2; i++) await request("POST", "/api/containers", { shipmentId: s.id, containerNumber: `CMAU${rand.slice(0, 2)}${String(++seq).padStart(5, "0")}`,
        size: "40", type: "HC", hsCode: "940360", cargoDescription: "Wooden dining furniture, flat-packed", grossWeightKg: 12000, volumeCbm: 66, numberOfPackages: 120, packageCode: "CT" }, token);
      await request("POST", `/api/shipments/${s.id}/legs`, { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC", etd: inDays(15), eta: inDays(27),
        carrierCode: "CMDU", vessel: "CMA CGM ALEXANDER", vesselImo: "9454436", voyage: `0BN${seq}W` }, token);
      return s.id;
    };
    const book = async (id, action, status) => {
      await request("POST", `/api/shipments/${id}/edi-messages/booking-request`, {}, token);
      await waitForCarrierReference(request, token, id);
      const act = await carrierActs(request, token, id, action, action === "reject" || action === "requestUpdate" ? "No space on this sailing" : "");
      if (act.status >= 300) throw new Error(`carrier ${action}: ${act.status} ${JSON.stringify(act.body)}`);
      if (status) await waitUntil(async () => (await request("GET", `/api/shipments/${id}/carrier-booking`, null, token)).body?.status === status);
    };
    // The notice for the shipment's latest answer, once it has left "sending" (the BC01 is a PDF render).
    const sentFor = async (id, ms = 30000) => {
      let last = null;
      await waitUntil(async () => { last = (await notices(id))?.sent?.[0]; return last && last.status !== "sending"; }, ms);
      return last;
    };
    // The shipment's count-th notice, once it has left "sending". The row is claimed (status "sending", no subject yet)
    // before the e-mail goes out, so a check on the count alone can read it half-done: CI #147 read one 15 ms after the claim.
    const nthSentFor = async (id, count, ms = 15000) => {
      let sent = [];
      await waitUntil(async () => { sent = (await notices(id))?.sent || []; return sent.length >= count && sent[0].status !== "sending"; }, ms);
      return sent.length >= count ? sent[0] : null;
    };

    console.log("\nThe office's switch (admins; the mail account first)");
    const before = await request("GET", `/api/offices/${officeId}/booking-notices`, null, token);
    assert("GET: off, seven answers to choose from, the six usual ones picked", before.status === 200 && before.body.enabled === false
      && before.body.choices?.length === 7 && before.body.choices.filter(c => c.optIn).map(c => c.key).join() === "changed_after_confirming"
      && before.body.events?.length === 6 && !before.body.events.includes("changed_after_confirming"), JSON.stringify(before.body));
    if (hadAccount) console.log("  - skipped: switching it on before the mail account (a rerun: the office has one from last time)");
    else {
      assert("no mail account yet", before.body.hasMailAccount === false);
      const noAccount = await request("PUT", `/api/offices/${officeId}/booking-notices`, { enabled: true }, token);
      assert("switching it on before the mail account is refused (409)", noAccount.status === 409, `${noAccount.status}`);
    }
    const account = await request("PUT", `/api/offices/${officeId}/mail-settings`, { smtpHost: "127.0.0.1", smtpPort, secureMode: "none",
      fromAddress: "bookings@rotterdam-export.example", fromName: "Rotterdam Export", isActive: true }, token);
    assert("the office's mail account points at the fake SMTP server", account.status === 200, JSON.stringify(account.body));
    const unknown = await request("PUT", `/api/offices/${officeId}/booking-notices`, { enabled: true, events: ["confirmed", "rolled"] }, token);
    assert("an unknown answer is refused (400)", unknown.status === 400 && /rolled/.test(unknown.body?.error || ""), JSON.stringify(unknown.body));
    const none = await request("PUT", `/api/offices/${officeId}/booking-notices`, { enabled: true, events: [] }, token);
    assert("on with no answer picked is refused (400)", none.status === 400, `${none.status}`);
    const on = await request("PUT", `/api/offices/${officeId}/booking-notices`, { enabled: true, events: EVENTS.map(([k]) => k) }, token);
    assert("switched on for every answer, the opt-in one too", on.status === 200 && on.body.enabled === true && on.body.events.length === 7 && on.body.hasMailAccount === true, JSON.stringify(on.body));

    console.log("\nThe shipment's addresses (Carrier Booking → Details)");
    const A = await newShipment();
    const empty = await notices(A);
    assert("a new shipment has nobody on its list; the office's switch comes with it", empty.recipients.length === 0 && empty.office?.id === officeId && empty.office.enabled === true
      && empty.sent.length === 0, JSON.stringify(empty));
    const bad = await request("POST", `/api/shipments/${A}/notify-recipients`, { email: "bookings at vanleeuwen" }, token);
    assert("not an e-mail address: 400", bad.status === 400, `${bad.status}`);
    const add1 = await request("POST", `/api/shipments/${A}/notify-recipients`, { email: "bookings@vanleeuwen-meubelen.example", name: "Van Leeuwen bookings" }, token);
    const add2 = await request("POST", `/api/shipments/${A}/notify-recipients`, { email: "imports@hudsonhome.example" }, token);
    assert("two added (201), the list comes back", add1.status === 201 && add2.status === 201 && add2.body.recipients.length === 2, `${add1.status} ${add2.status}`);
    const dup = await request("POST", `/api/shipments/${A}/notify-recipients`, { email: "IMPORTS@hudsonhome.example" }, token);
    assert("the same address again (any case): 409", dup.status === 409, `${dup.status}`);
    const add3 = await request("POST", `/api/shipments/${A}/notify-recipients`, { email: "temp@hudsonhome.example" }, token);
    const tempId = add3.body?.recipients?.find(r => r.email === "temp@hudsonhome.example")?.id;
    const removed = await request("DELETE", `/api/shipments/${A}/notify-recipients/${tempId}`, null, token);
    assert("one taken off again", removed.status === 200 && removed.body.recipients.length === 2, JSON.stringify(removed.body));
    const gone = await request("DELETE", `/api/shipments/${A}/notify-recipients/${tempId}`, null, token);
    assert("taking it off twice: 404", gone.status === 404, `${gone.status}`);

    console.log("\nThe carrier confirms: e-mail with the BC01, a copy to the requester");
    let n0 = mails.length;
    await book(A, "confirm", "Confirmed");
    const sentA = await sentFor(A);
    assert("a notice sent for the confirmation", sentA?.status === "sent" && sentA.event === "confirmed", JSON.stringify(sentA));
    assert("its subject names the answer, the shipment and the route", /^Booking confirmed: SHP-\S+ · /.test(sentA?.subject || "") && (sentA?.subject || "").includes(A)
      && /Rotterdam|NLRTM/.test(sentA.subject) && /New York|USNYC/.test(sentA.subject), sentA?.subject);
    assert("the BC01 is saved on the shipment and named on the notice", !!sentA?.documentId && !sentA.error, JSON.stringify(sentA));
    const mailA = mails[n0];
    assert("one e-mail reached the SMTP server", mails.length === n0 + 1, `${mails.length - n0}`);
    assert("to both addresses, a copy to the requester (claudeagent)", mailA && ["bookings@vanleeuwen-meubelen.example", "imports@hudsonhome.example", "claudeagent@localhost"]
      .every(a => mailA.rcpt.includes(a)) && mailA.rcpt.length === 3, JSON.stringify(mailA?.rcpt));
    assert("from the office's mail account", /bookings@rotterdam-export\.example/.test(mailA?.from || ""), mailA?.from);
    assert("Cc header names the requester", /claudeagent@localhost/.test(header(mailA?.data || "", "Cc")), header(mailA?.data || "", "Cc"));
    assert("Subject header as on the notice", header(mailA?.data || "", "Subject") === sentA?.subject, header(mailA?.data || "", "Subject"));
    assert("a PDF attached, named BC01-…", /Content-Type: application\/pdf/i.test(mailA?.data || "") && /filename="?BC01-/i.test(mailA?.data || ""));
    const docsA = list((await request("GET", `/api/shipments/${A}/documents`, null, token)).body);
    assert("the BC01 is on the shipment's documents (draft, like one made by hand)", docsA.some(d => d.id === sentA?.documentId && (d.docType === "BC01" || d.doc_type === "BC01")),
      JSON.stringify(docsA.map(d => [d.id, d.docType || d.doc_type])));
    const histA = list((await request("GET", `/api/shipments/${A}/events?limit=100`, null, token)).body);
    assert("History: BOOKING_NOTICE_SENT", histA.some(e => (e.eventType || e.event_type) === "BOOKING_NOTICE_SENT"), JSON.stringify(histA.slice(0, 5).map(e => e.eventType || e.event_type)));
    await sleep(1500);
    assert("only once for that message", mails.length === n0 + 1 && (await notices(A)).sent.length === 1);

    console.log("\nThe carrier rejects: e-mail without an attachment, its words quoted");
    const B = await newShipment();
    await request("POST", `/api/shipments/${B}/notify-recipients`, { email: "bookings@vanleeuwen-meubelen.example" }, token);
    n0 = mails.length;
    await book(B, "reject", "Rejected");
    const sentB = await sentFor(B);
    assert("a rejected notice, no document", sentB?.status === "sent" && sentB.event === "rejected" && !sentB.documentId, JSON.stringify(sentB));
    assert("subject: Booking rejected", /^Booking rejected: /.test(sentB?.subject || ""), sentB?.subject);
    const mailB = mails[n0];
    assert("no attachment", mailB && !/application\/pdf/i.test(mailB.data), mailB ? "pdf found" : "no mail");
    assert("the carrier's reason is in the text", /No space on this sailing/.test((mailB?.data || "").replace(/=\r\n/g, "")), "reason missing");

    console.log("\nThe office's answers: only Rejected picked, so a confirmation sends nothing");
    await request("PUT", `/api/offices/${officeId}/booking-notices`, { enabled: true, events: ["rejected"] }, token);
    const C = await newShipment();
    await request("POST", `/api/shipments/${C}/notify-recipients`, { email: "bookings@vanleeuwen-meubelen.example" }, token);
    n0 = mails.length;
    await book(C, "confirm", "Confirmed");
    await sleep(2500);
    assert("no notice, no e-mail", (await notices(C)).sent.length === 0 && mails.length === n0, `${mails.length - n0}`);

    console.log("\nThe carrier asks for an update, then a partial confirmation (both picked)");
    await request("PUT", `/api/offices/${officeId}/booking-notices`, { enabled: true, events: ["update_asked", "partly_confirmed"] }, token);
    const D = await newShipment();
    await request("POST", `/api/shipments/${D}/notify-recipients`, { email: "imports@hudsonhome.example" }, token);
    await book(D, "requestUpdate");
    const sentD = await sentFor(D);
    assert("asks for an update: sent, the carrier's words in it", sentD?.status === "sent" && sentD.event === "update_asked" && /^The carrier asks for an update: /.test(sentD.subject || ""), JSON.stringify(sentD));
    const E = await newShipment();
    await request("POST", `/api/shipments/${E}/notify-recipients`, { email: "imports@hudsonhome.example" }, token);
    await book(E, "confirmPartially", "Confirmed");
    const sentE = await sentFor(E);
    assert("partly confirmed: sent with the BC01", sentE?.status === "sent" && sentE.event === "partly_confirmed" && !!sentE.documentId, JSON.stringify(sentE));

    console.log("\nCancellation confirmed (we asked, the carrier agreed)");
    await request("PUT", `/api/offices/${officeId}/booking-notices`, { enabled: true, events: [] }, token).then(r =>
      assert("(still refused with nothing picked)", r.status === 400));
    await request("PUT", `/api/offices/${officeId}/booking-notices`, { enabled: true, events: ["cancellation_confirmed"] }, token);
    const cxl = await request("PATCH", `/api/shipments/${A}/carrier-booking/cancel`, { reason: "The shipper postponed the order" }, token);
    const agreed = await carrierActs(request, token, A, "confirmCancellation");
    assert("cancellation asked and confirmed", cxl.status < 300 && agreed.status < 300, `${cxl.status} ${agreed.status} ${JSON.stringify(agreed.body)}`);
    const sentA2 = await nthSentFor(A, 2);
    assert("a cancellation notice, no document", sentA2?.status === "sent" && sentA2.event === "cancellation_confirmed" && !sentA2.documentId
      && /^Booking cancellation confirmed: /.test(sentA2.subject || ""), JSON.stringify(sentA2));

    console.log("\nOff for the office: nothing, whatever the answer");
    await request("PUT", `/api/offices/${officeId}/booking-notices`, { enabled: false, events: EVENTS.map(([k]) => k) }, token);
    const F = await newShipment();
    await request("POST", `/api/shipments/${F}/notify-recipients`, { email: "bookings@vanleeuwen-meubelen.example" }, token);
    n0 = mails.length;
    await book(F, "confirm", "Confirmed");
    await sleep(2500);
    assert("no notice, no e-mail", (await notices(F)).sent.length === 0 && mails.length === n0);

    console.log("\nOn, but the shipment has nobody on its list: nothing");
    await request("PUT", `/api/offices/${officeId}/booking-notices`, { enabled: true, events: EVENTS.map(([k]) => k) }, token);
    const G = await newShipment();
    n0 = mails.length;
    await book(G, "confirm", "Confirmed");
    await sleep(2500);
    assert("no notice, no e-mail", (await notices(G)).sent.length === 0 && mails.length === n0);

    console.log("\nThe carrier changes a confirmed booking (a roll): only for an office that opts in");
    const usual = await request("PUT", `/api/offices/${officeId}/booking-notices`, { enabled: true, events: DEFAULT_KEYS }, token);
    assert("the six usual answers: a change after confirming isn't one of them", usual.status === 200 && usual.body.events.length === 6
      && !usual.body.events.includes("changed_after_confirming"), JSON.stringify(usual.body));
    const R = await newShipment();
    await request("POST", `/api/shipments/${R}/notify-recipients`, { email: "bookings@vanleeuwen-meubelen.example" }, token);
    await book(R, "confirm", "Confirmed");
    await sentFor(R);
    n0 = mails.length;
    const roll1 = await carrierActs(request, token, R, "rollOver");
    await sleep(2500);
    assert("rolled, not opted in: nothing sent", roll1.status < 300 && (await notices(R)).sent.length === 1 && mails.length === n0, `${roll1.status} ${(await notices(R)).sent.length}`);
    const optIn = await request("PUT", `/api/offices/${officeId}/booking-notices`, { enabled: true, events: [...DEFAULT_KEYS, "changed_after_confirming"] }, token);
    assert("opted in", optIn.body?.events?.includes("changed_after_confirming"), JSON.stringify(optIn.body));
    const roll2 = await carrierActs(request, token, R, "rollOver");
    const sentR = await nthSentFor(R, 2);
    assert("rolled again, opted in: sent", roll2.status < 300 && sentR?.status === "sent" && sentR.event === "changed_after_confirming", `${roll2.status} ${JSON.stringify(sentR)}`);
    assert("subject: Booking changed by the carrier; nothing attached", /^Booking changed by the carrier: /.test(sentR?.subject || "") && !sentR.documentId, sentR?.subject);
    // The roll's own e-mail (the fake SMTP server keeps it before answering, so a sent notice means it is here).
    const mailR = mails[n0]?.data?.replace(/=\r\n/g, "") || "";
    assert("what changed, as it was and as it is now", /changed the booking/.test(mailR) && /was /.test(mailR) && /now /.test(mailR), mailR.slice(-600));

    console.log("\nThe SMTP server gone: the notice says so, the booking is confirmed anyway");
    const H = await newShipment();
    await request("POST", `/api/shipments/${H}/notify-recipients`, { email: "imports@hudsonhome.example" }, token);
    await new Promise(r => smtp.close(r));
    await book(H, "confirm", "Confirmed");
    const sentH = await sentFor(H, 45000);
    const bookingH = (await request("GET", `/api/shipments/${H}/carrier-booking`, null, token)).body;
    assert("failed, with the reason", sentH?.status === "failed" && !!sentH.error, JSON.stringify(sentH));
    assert("the booking is Confirmed all the same", bookingH?.status === "Confirmed", bookingH?.status);
    const histH = list((await request("GET", `/api/shipments/${H}/events?limit=100`, null, token)).body);
    assert("History: BOOKING_NOTICE_FAILED", histH.some(e => (e.eventType || e.event_type) === "BOOKING_NOTICE_FAILED"));
  } catch (e) {
    console.error("\nFatal:", e.message);
    failed++;
  } finally {
    // The office's switch goes off (it changes what other bookings on the office do) and its answers back to the six usual
    // ones, as a new office starts, so a rerun's first check finds it so; shipments and customers stay (verification data).
    // The mail account is left pointing at a closed port: no other suite uses this office.
    if (token && officeId) await request("PUT", `/api/offices/${officeId}/booking-notices`, { enabled: false, events: DEFAULT_KEYS }, token).catch(() => {});
    if (smtp.listening) await new Promise(r => smtp.close(r));
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
