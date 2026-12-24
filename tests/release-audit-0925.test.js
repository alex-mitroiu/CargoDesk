/**
 * Pre-release audit of 0.91.25 (2026-12-24, ARCHITECTURE.md §11): the findings in what changed since 0.91.24, each checked here.
 *
 *  A1  Recording the carrier's e-mailed answer didn't look at the booking's state: "confirmed" on a rejected booking, "confirmed" on a
 *      confirmed booking with no update sent (it changed its number), a cancellation the carrier made on its own counted as the one we
 *      asked for (the spot cancellation fee), and an update could go while a cancellation waited.
 *  A2  Every path that cancels a booking made by e-mail tells the agent by e-mail (the shared cancel helper, not the button's route
 *      only); when the e-mail can't go, nothing changes.
 *  A3  Only a BR01 Carrier Booking Request goes with a booking e-mail.
 *  A4  An imported (QA) shipment sends nothing: the booking e-mail, the release request and the dispute e-mail are refused.
 *  A6  A carrier with no DCSA connection: the booking request's refusal says to send it by e-mail.
 *  (A5, the Booking & Review banner showed nothing for a booking made by e-mail: in src/utils/bookingBanner.test.js.)
 *
 * Usage:
 *   node tests/release-audit-0925.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001 (and the PDF Render Service on :3003), not in production
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - ESVLC and USNYC in port_locations, ES and US in countries (seeded MDM data)
 *
 * A fake SMTP server in this process receives the e-mails (the test's own offices point at it). Its carrier is a code of its own;
 * the line agent's coverage and the Book by e-mail switch are removed afterwards (lookup rows that change other shipments).
 */

import http from "node:http";
import net from "node:net";
import { ensureContract } from "./helpers/contracts.mjs";

let passed = 0, failed = 0;
const assert = (label, cond, detail = "") => {
  if (cond) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${String(detail).slice(0, 400)}` : ""}`); failed++; }
};
function request(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request({ method, hostname: "localhost", port: 3001, path, headers: {
      "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {}) } }, res => {
      let data = "";
      res.on("data", c => (data += c));
      res.on("end", () => { try { resolve({ status: res.statusCode, body: JSON.parse(data) }); } catch { resolve({ status: res.statusCode, body: data }); } });
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}
const list = b => (Array.isArray(b) ? b : (b?.results ?? []));
const inDays = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const rand = Math.random().toString(36).slice(2, 6).toUpperCase();

// ── A fake SMTP server: accepts everything, keeps each message ──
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

// A header's value, unfolded and with its encoded words decoded (nodemailer encodes "·").
const header = (data, name) => {
  const head = data.split("\r\n\r\n")[0].replace(/\r\n[ \t]+/g, " ");
  const m = head.match(new RegExp(`^${name}:\\s*(.*)$`, "im"));
  if (!m) return "";
  return m[1].replace(/\?=\s+=\?/g, "?==?").replace(/=\?UTF-8\?([QB])\?([^?]*)\?=/gi, (_, enc, text) => enc.toUpperCase() === "B"
    ? Buffer.from(text, "base64").toString("utf8")
    : Buffer.from(text.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, (__, h) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8"));
};

(async () => {
  const CARRIER = `Q${Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join("")}`;
  const cleanup = { shipments: [], customers: [], agent: null, coverage: [] };
  let token, emo;
  await new Promise(r => smtp.listen(0, "127.0.0.1", r));
  const smtpPort = smtp.address().port;
  const mailbox = (id, active) => request("PUT", `/api/offices/${id}/mail-settings`, { smtpHost: "127.0.0.1", smtpPort, secureMode: "none",
    fromAddress: "export@valencia-forwarding.example", fromName: "Audit Export Office", isActive: active }, token);
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const office = async (unlocode, department, name) => {
      const made = await request("POST", "/api/offices", { unlocode, countryCode: "ZZ", department, name }, token);
      const id = made.status === 201 ? made.body.id : list((await request("GET", "/api/offices", null, token)).body).find(o => o.code === `ZZ-${unlocode}-${department}`)?.id;
      if (!id) throw new Error(`office ${unlocode} not created: ${JSON.stringify(made.body)}`);
      await request("PUT", `/api/offices/${id}`, { isActive: true }, token);
      return id;
    };
    emo = await office("ZZRAE", "SE", "Release Audit 0925 Export Office");
    const imo = await office("ZZRAI", "SI", "Release Audit 0925 Import Office");
    await mailbox(emo, true);
    await mailbox(imo, true);
    await request("PUT", `/api/carriers/${CARRIER}/book-by-email`, { on: true }, token);
    const agent = (await request("POST", "/api/line-agents", { carrierCode: CARRIER, name: `Audit Line Agency ${rand} S.L.`, unlocode: "ESVLC",
      desks: { bookings: { email: "bookings@audit-agency.example" }, accounts: { email: "accounts@audit-agency.example" }, import: { email: "import@audit-agency.example" } } }, token)).body;
    cleanup.agent = agent.id;
    for (const c of [{ placeType: "country", countryIso2: "ES", direction: "export", role: "booking" }, { placeType: "country", countryIso2: "US", direction: "import", role: "import" }]) {
      const r = await request("POST", `/api/line-agents/${agent.id}/coverage`, c, token);
      const row = r.body?.coverage?.find(x => x.place === c.countryIso2 && x.role === c.role);
      if (row) cleanup.coverage.push(row.id);
    }
    const contract = await ensureContract(token, { carrierCode: CARRIER, contractNumber: `${CARRIER}-AUDIT-2026`, pol: "ESVLC", pod: "USNYC" });
    const shipper = (await request("POST", "/api/customers", { companyName: `Ceramica Valenciana ${rand} S.L.` }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Hudson Floors ${rand} Inc` }, token)).body;
    cleanup.customers.push(shipper.id, consignee.id);
    const newShipment = async () => {
      const s = (await request("POST", "/api/shipments", { pol: "ESVLC", pod: "USNYC", carrierCode: CARRIER, status: "Active", contractType: "Central",
        contractId: contract.id, contractRef: contract.contractNumber, etd: inDays(15), eta: inDays(27), cargoReadyDate: inDays(8), incoterm: "FOB", commodityCode: "9999",
        shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: shipper.id, principalName: shipper.companyName, emoOfficeId: emo, imoOfficeId: imo }, token)).body;
      if (!s?.id) throw new Error(`shipment not created: ${JSON.stringify(s)}`);
      cleanup.shipments.push(s.id);
      await request("POST", "/api/containers", { shipmentId: s.id, containerNumber: `AUDU${rand.slice(0, 2)}${String(cleanup.shipments.length).padStart(5, "0")}`, size: "40", type: "HC",
        hsCode: "690721", cargoDescription: "Porcelain tiles", grossWeightKg: 24000, volumeCbm: 60, numberOfPackages: 22, packageCode: "PX" }, token);
      await request("POST", `/api/shipments/${s.id}/legs`, { legType: "SEA", movementType: "SEA", pol: "ESVLC", pod: "USNYC", etd: inDays(15), eta: inDays(27),
        carrierCode: CARRIER, vessel: "AUDIT TRADER", voyage: `${rand.slice(0, 2)}5W` }, token);
      return s.id;
    };
    const br01 = async id => (await request("POST", `/api/shipments/${id}/documents/generate`, { html: `<html><body><h1>Carrier Booking Request ${id}</h1></body></html>`,
      filename: `BR01-${id}.pdf`, docType: "BR01" }, token)).body;
    const send = (id, docId, to = "bookings@audit-agency.example") => request("POST", `/api/shipments/${id}/booking-request/email`, { documentId: docId, to }, token);
    const answer = (id, body) => request("POST", `/api/shipments/${id}/booking-request/email/answer`, body, token);
    const booking = async id => (await request("GET", `/api/shipments/${id}/carrier-booking`, null, token)).body;

    console.log("\nA6: no DCSA connection, the refusal names the e-mail path");
    const a = await newShipment();
    const dcsa = await request("POST", `/api/shipments/${a}/edi-messages/booking-request`, {}, token);
    assert("Send Booking Request is refused, saying to send it by e-mail from Carrier Booking → Details", dcsa.status === 400
      && /send the booking request by e-mail from Carrier Booking → Details/.test(dcsa.body?.error || ""), JSON.stringify(dcsa.body));

    console.log("\nA3: only a BR01 goes with the booking e-mail");
    const other = (await request("POST", `/api/shipments/${a}/documents/generate`, { html: "<html><body>Packing list</body></html>", filename: `PL01-${a}.pdf`, docType: "PL01" }, token)).body;
    const wrongDoc = await send(a, other?.id);
    const afterWrong = await booking(a);
    assert("a packing list as the attachment is refused (400), nothing sent", wrongDoc.status === 400 && /isn't a BR01/.test(wrongDoc.body?.error || "")
      && afterWrong?.channel !== "email" && afterWrong?.status !== "Pending", JSON.stringify([wrongDoc.body, afterWrong?.status]));
    const docA = await br01(a);

    console.log("\nA1: the answers each state can take");
    assert("the request is e-mailed (Pending)", (await send(a, docA.id)).body?.booking?.status === "Pending");
    const rej = await answer(a, { answer: "rejected", reason: "No space on this sailing" });
    assert("rejected", rej.body?.booking?.status === "Rejected", JSON.stringify(rej.body));
    const confRejected = await answer(a, { answer: "confirmed", carrierBookingReference: "AUD123" });
    assert("…then confirmed on the rejected booking is refused (409)", confRejected.status === 409 && (await booking(a)).status === "Rejected", JSON.stringify(confRejected.body));
    assert("a new request after the rejection is Pending again", (await send(a, docA.id)).body?.booking?.status === "Pending");
    assert("…and confirmed", (await answer(a, { answer: "confirmed", carrierBookingReference: `AUD${rand}1` })).body?.booking?.status === "Confirmed");
    const reConfirm = await answer(a, { answer: "confirmed", carrierBookingReference: "SOMETHING-ELSE" });
    assert("confirmed again with no update sent is refused (409), the number unchanged", reConfirm.status === 409 && (await booking(a)).bookingRef === `AUD${rand}1`, JSON.stringify(reConfirm.body));
    const own = await answer(a, { answer: "cancelled", note: "The carrier cancelled the sailing" });
    const ownState = (await booking(a));
    assert("a cancellation the carrier made on its own is recorded, not as the one we asked for (no fee)", own.body?.booking?.status === "Cancelled"
      && ownState.carrierState?.bookingCancellationStatus !== "CANCELLATION_CONFIRMED" && ownState.cancelledBy === "Carrier", JSON.stringify(ownState.carrierState));

    console.log("\nA2: cancelling tells the agent by e-mail, through the shared helper; when the e-mail can't go, nothing changes");
    const b = await newShipment();
    const docB = await br01(b);
    await send(b, docB.id);
    await answer(b, { answer: "confirmed", carrierBookingReference: `AUD${rand}2` });
    await mailbox(emo, false);
    const blocked = await request("PATCH", `/api/shipments/${b}/carrier-booking/cancel`, { reason: "Cargo not ready" }, token);
    const still = await booking(b);
    assert("no mailbox: the cancellation is refused and the booking stays confirmed, nothing asked", blocked.status === 400
      && /couldn't be e-mailed/.test(blocked.body?.error || "") && still.status === "Confirmed" && still.lastResponseStatus !== "cancellation_requested", JSON.stringify([blocked.body, still.lastResponseStatus]));
    await mailbox(emo, true);
    const n0 = mails.length;
    const asked = await request("PATCH", `/api/shipments/${b}/carrier-booking/cancel`, { reason: "Cargo not ready" }, token);
    assert("with the mailbox back the agent gets the cancellation; the booking waits for its answer", asked.status === 200 && asked.body.lastResponseStatus === "cancellation_requested"
      && mails.length === n0 + 1 && mails.at(-1).rcpt.includes("bookings@audit-agency.example"), JSON.stringify(asked.body));
    const updWhileCancel = await send(b, docB.id);
    assert("no update goes while the cancellation waits (409)", updWhileCancel.status === 409 && /cancellation is waiting/.test(updWhileCancel.body?.error || ""), JSON.stringify(updWhileCancel.body));
    const twice = await request("PATCH", `/api/shipments/${b}/carrier-booking/cancel`, {}, token);
    assert("asking again is refused (409), no second e-mail", twice.status === 409 && mails.length === n0 + 1, JSON.stringify(twice.body));
    const agreed = await answer(b, { answer: "cancelled" });
    const agreedState = await booking(b);
    assert("the carrier's agreement recorded: cancelled, as the cancellation we asked for", agreed.body?.booking?.status === "Cancelled"
      && agreedState.carrierState?.bookingCancellationStatus === "CANCELLATION_CONFIRMED", JSON.stringify(agreedState.carrierState));
    const c = await newShipment();
    const docC = await br01(c);
    await send(c, docC.id);
    const n1 = mails.length;
    const pendingCancel = await request("PATCH", `/api/shipments/${c}/carrier-booking/cancel`, { reason: "Booked elsewhere" }, token);
    assert("an unconfirmed e-mailed request: the agent is told and it is cancelled at once", pendingCancel.body?.status === "Cancelled" && mails.length === n1 + 1
      && /^Cancellation: booking request /.test(header(mails.at(-1).data, "Subject")), header(mails.at(-1).data, "Subject"));

    console.log("\nA4: an imported (QA) shipment sends nothing");
    const exp = await request("POST", `/api/shipments/${c}/qa-export`, { whatWentWrong: "Release audit 0.91.25: imported shipments don't e-mail line agents.", steps: "1. Import it" }, token);
    const imported = (await request("POST", "/api/shipment-import", { file: exp.body }, token)).body;
    if (imported?.shipmentId) cleanup.shipments.push(imported.shipmentId);
    assert("the copy is imported", !!imported?.shipmentId, JSON.stringify(imported).slice(0, 300));
    const imp = imported.shipmentId;
    const impMail = await request("POST", `/api/shipments/${imp}/booking-request/email`, { documentId: "x", to: "bookings@audit-agency.example" }, token);
    assert("its booking e-mail is refused (409)", impMail.status === 409 && /import/i.test(impMail.body?.error || ""), JSON.stringify(impMail.body));
    const impRelease = await request("POST", `/api/shipments/${imp}/arrival-notice/release-request`, { to: "import@audit-agency.example", subject: "Release", message: "x" }, token);
    assert("its release request is refused (409)", impRelease.status === 409, JSON.stringify(impRelease.body));
    const inv = (await request("POST", "/api/carrier-invoices", { shipmentId: imp, carrierCode: CARRIER, invoiceNumber: `AUD-${rand}`, invoiceDate: inDays(0), currency: "USD",
      lines: [{ serviceCode: "OFR", description: "Ocean Freight", amount: 1500 }] }, token)).body;
    const line = inv?.lines?.[0];
    if (line) await request("POST", `/api/carrier-invoice-lines/${line.id}/dispute`, { reason: "Not ours" }, token);
    const impDispute = line ? await request("POST", `/api/carrier-invoice-lines/${line.id}/dispute-email`, { to: "accounts@audit-agency.example", subject: "Dispute", message: "x" }, token) : { status: 0 };
    assert("a dispute on its carrier invoice isn't e-mailed (409)", impDispute.status === 409, JSON.stringify(impDispute.body || inv));
  } catch (e) {
    console.error("Test run error:", e);
    failed++;
  } finally {
    if (token) {
      if (emo) await mailbox(emo, true).catch(() => {});
      await request("PUT", `/api/carriers/${CARRIER}/book-by-email`, { on: false }, token).catch(() => {});
      for (const id of cleanup.shipments) await request("DELETE", `/api/shipments/${id}`, null, token).catch(() => {});
      for (const id of cleanup.coverage) await request("DELETE", `/api/carrier-coverage/${id}`, null, token).catch(() => {});
      if (cleanup.agent) await request("PUT", `/api/line-agents/${cleanup.agent}`, { isActive: false }, token).catch(() => {});
      for (const id of cleanup.customers) await request("DELETE", `/api/customers/${id}`, null, token).catch(() => {});
    }
    smtp.close();
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
