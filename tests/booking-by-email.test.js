/**
 * Booking by e-mail and the e-mails to a line agent's desks (2026-12-23, ARCHITECTURE.md §8.77):
 *
 *  - "Book by e-mail" on a carrier's profile: the demo carrier stops standing in, so the carrier has no booking connection.
 *  - What the page fills in: the booking agent's Bookings desk (by coverage), the export office's mailbox ready.
 *  - Sending: refused without the BR01 or with a bad address; sent with the BR01 attached, to the desk and its Cc, from the export
 *    office; the booking is Pending, sent by e-mail, and keeps the address; a typed address is the shipment's own from then on.
 *  - The carrier's answer, recorded by a person: a reason or a booking number required; confirmed → the booking and the shipment
 *    carry the number; an update of the confirmed booking by e-mail and its confirmation; a cancellation asked by e-mail, then recorded.
 *  - A carrier with a connection isn't booked by e-mail (409).
 *  - Freight Audit: a disputed line e-mailed to the issuing agent's Accounts desk, a D&D line to its Equipment desk.
 *  - Arrival Notice: the release request to the import agent's Import desk, from the import office.
 *
 * Usage:
 *   node tests/booking-by-email.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001 (and the PDF Render Service on :3003: the BR01 is a PDF), not in production
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - ESVLC and USNYC in port_locations, ES and US in countries (seeded MDM data)
 *
 * A fake SMTP server in this process receives every e-mail (the test's own offices point at it). The carrier is a code of its own;
 * its line agent, coverage and the Book by e-mail switch are removed afterwards (lookup rows that change other shipments).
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
  let token;
  await new Promise(r => smtp.listen(0, "127.0.0.1", r));
  const smtpPort = smtp.address().port;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;

    // The test's own export and import offices (ZZ sorts last: ensureOffices never picks them), each with a mailbox at the fake server.
    const office = async (unlocode, department, name) => {
      const made = await request("POST", "/api/offices", { unlocode, countryCode: "ZZ", department, name }, token);
      const id = made.status === 201 ? made.body.id : list((await request("GET", "/api/offices", null, token)).body).find(o => o.code === `ZZ-${unlocode}-${department}`)?.id;
      if (!id) throw new Error(`office ${unlocode} not created: ${JSON.stringify(made.body)}`);
      await request("PUT", `/api/offices/${id}`, { isActive: true }, token);
      const acct = await request("PUT", `/api/offices/${id}/mail-settings`, { smtpHost: "127.0.0.1", smtpPort, secureMode: "none",
        fromAddress: `${department === "SE" ? "export" : "import"}@valencia-forwarding.example`, fromName: name, isActive: true }, token);
      if (acct.status !== 200) throw new Error(`mail settings: ${JSON.stringify(acct.body)}`);
      return id;
    };
    const emo = await office("ZZBEM", "SE", "E-mail Booking Test Export Office");
    const imo = await office("ZZBEI", "SI", "E-mail Booking Test Import Office");

    console.log(`\nBook by e-mail on the carrier (${CARRIER})`);
    const before = (await request("GET", `/api/carrier-connections/${CARRIER}`, null, token)).body;
    assert("outside production the demo carrier stands in for a carrier without a connection", before.capabilities?.booking?.demo === true, JSON.stringify(before));
    const on = await request("PUT", `/api/carriers/${CARRIER}/book-by-email`, { on: true }, token);
    const after = (await request("GET", `/api/carrier-connections/${CARRIER}`, null, token)).body;
    assert("switched on, the carrier has no booking connection", on.status === 200 && after.capabilities?.booking === null, JSON.stringify([on.body, after]));
    const prof = (await request("GET", `/api/carriers/${CARRIER}/profile`, null, token)).body;
    assert("…and its profile says so", prof.bookByEmail === true);

    // Its line agent in Spain: books Spanish exports, bills them, handles US imports.
    const agent = await request("POST", "/api/line-agents", { carrierCode: CARRIER, name: `Valencia Maritime Agency ${rand} S.L.`, unlocode: "ESVLC", city: "Valencia", countryIso2: "ES",
      desks: { bookings: { email: "bookings@vma.example", cc: "bookings.backup@vma.example", person: "Carmen Navarro" }, accounts: { email: "accounts@vma.example" },
        equipment: { email: "equipment@vma.example" }, import: { email: "import@vma.example" }, general: { email: "info@vma.example" } } }, token);
    cleanup.agent = agent.body?.id;
    for (const c of [{ placeType: "country", countryIso2: "ES", direction: "export", role: "booking" }, { placeType: "country", countryIso2: "US", direction: "import", role: "import" }]) {
      const r = await request("POST", `/api/line-agents/${agent.body.id}/coverage`, c, token);
      const row = r.body?.coverage?.find(x => x.place === (c.countryIso2) && x.role === c.role);
      if (row) cleanup.coverage.push(row.id);
    }
    const contract = await ensureContract(token, { carrierCode: CARRIER, contractNumber: `${CARRIER}-EMAIL-2026`, pol: "ESVLC", pod: "USNYC" });
    const shipper = (await request("POST", "/api/customers", { companyName: `Azulejos del Turia ${rand} S.L.` }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Brooklyn Tile Supply ${rand} Inc` }, token)).body;
    cleanup.customers.push(shipper.id, consignee.id);
    const s = (await request("POST", "/api/shipments", { pol: "ESVLC", pod: "USNYC", carrierCode: CARRIER, status: "Active", contractType: "Central",
      contractId: contract.id, contractRef: contract.contractNumber, etd: inDays(14), eta: inDays(26), cargoReadyDate: inDays(7), incoterm: "FOB", commodityCode: "9999",
      shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
      principalId: shipper.id, principalName: shipper.companyName, emoOfficeId: emo, imoOfficeId: imo }, token)).body;
    if (!s?.id) throw new Error(`shipment not created: ${JSON.stringify(s)}`);
    cleanup.shipments.push(s.id);
    await request("POST", "/api/containers", { shipmentId: s.id, containerNumber: `VMAU${rand.slice(0, 2)}12345`, size: "20", type: "DC", hsCode: "690721",
      cargoDescription: "Glazed ceramic floor tiles on pallets", grossWeightKg: 21000, volumeCbm: 18, numberOfPackages: 20, packageCode: "PX" }, token);
    await request("POST", `/api/shipments/${s.id}/legs`, { legType: "SEA", movementType: "SEA", pol: "ESVLC", pod: "USNYC", etd: inDays(14), eta: inDays(26),
      carrierCode: CARRIER, vessel: "NORTHERN PRIORITY", voyage: `${rand.slice(0, 3)}1W` }, token);

    console.log("\nWhat the page fills in");
    const view = (await request("GET", `/api/shipments/${s.id}/booking-request/email`, null, token)).body;
    assert("no connection; the booking agent's Bookings desk and its Cc; the export office's mailbox ready",
      view.connected === false && view.to === "bookings@vma.example" && view.cc === "bookings.backup@vma.example" && view.desk?.key === "bookings"
      && view.agent?.name?.startsWith("Valencia Maritime Agency") && view.mailReady === true, JSON.stringify(view));

    console.log("\nSending");
    const noDoc = await request("POST", `/api/shipments/${s.id}/booking-request/email`, { to: "bookings@vma.example" }, token);
    assert("without the BR01 it's refused (400)", noDoc.status === 400 && /BR01/.test(noDoc.body?.error || ""), JSON.stringify(noDoc.body));
    const badTo = await request("POST", `/api/shipments/${s.id}/booking-request/email`, { to: "bookings at vma", documentId: "x" }, token);
    assert("an address that isn't one is refused (400)", badTo.status === 400, JSON.stringify(badTo.body));
    const doc = (await request("POST", `/api/shipments/${s.id}/documents/generate`, { html: `<html><body><h1>Carrier Booking Request ${s.id}</h1></body></html>`,
      filename: `BR01-${s.id}-test.pdf`, docType: "BR01" }, token)).body;
    assert("the BR01 is generated into the shipment's documents", !!doc?.id, JSON.stringify(doc));
    const n0 = mails.length;
    const sent = await request("POST", `/api/shipments/${s.id}/booking-request/email`, { documentId: doc.id, to: view.to, cc: view.cc }, token);
    assert("sent (201): the booking is Pending, by e-mail, to the desk", sent.status === 201 && sent.body.booking?.status === "Pending"
      && sent.body.booking.channel === "email" && sent.body.booking.emailedTo === "bookings@vma.example" && sent.body.kind === "request", JSON.stringify(sent.body));
    const m = mails[n0];
    assert("one e-mail, to the Bookings desk and its Cc, from the export office", mails.length === n0 + 1 && m.rcpt.includes("bookings@vma.example")
      && m.rcpt.includes("bookings.backup@vma.example") && /export@valencia-forwarding\.example/.test(m.from), JSON.stringify(m && { rcpt: m.rcpt, from: m.from }));
    assert("…with its subject and the BR01 attached as a PDF", /^Booking request /.test(header(m.data, "Subject")) && header(m.data, "Subject").includes(CARRIER)
      && /application\/pdf/i.test(m.data) && m.data.includes(`BR01-${s.id}-test.pdf`), header(m.data, "Subject"));
    assert("…greeting the desk's person", /Dear Carmen Navarro/.test(m.data));
    const msgs = list((await request("GET", `/api/shipments/${s.id}/edi-messages`, null, token)).body);
    assert("the sent e-mail is in the booking's messages", msgs.some(x => x.messageType === "booking_email" && x.direction === "out"), JSON.stringify(msgs.map(x => x.messageType)));
    const events = list((await request("GET", `/api/shipments/${s.id}/events?limit=50`, null, token)).body);
    assert("…and in History", events.some(e => (e.eventType || e.event_type) === "BOOKING_REQUEST_EMAILED"), JSON.stringify(events.slice(0, 5).map(e => e.eventType || e.event_type)));
    const typed = await request("POST", `/api/shipments/${s.id}/booking-request/email`, { documentId: doc.id, to: "lucia.ortega@vma.example" }, token);
    const view2 = (await request("GET", `/api/shipments/${s.id}/booking-request/email`, null, token)).body;
    assert("sent again to a typed address: the shipment keeps it, marked as changed from the desk", typed.status === 201 && view2.to === "lucia.ortega@vma.example"
      && view2.changed === true && mails.at(-1).rcpt.includes("lucia.ortega@vma.example"), JSON.stringify(view2));

    console.log("\nThe carrier's answer, recorded");
    const noReason = await request("POST", `/api/shipments/${s.id}/booking-request/email/answer`, { answer: "rejected" }, token);
    assert("a rejection needs the reason (400)", noReason.status === 400, JSON.stringify(noReason.body));
    const noRef = await request("POST", `/api/shipments/${s.id}/booking-request/email/answer`, { answer: "confirmed" }, token);
    assert("a confirmation needs the booking number (400)", noRef.status === 400, JSON.stringify(noRef.body));
    const conf = await request("POST", `/api/shipments/${s.id}/booking-request/email/answer`, { answer: "confirmed", carrierBookingReference: `VLC${rand}001` }, token);
    const shp = (await request("GET", `/api/shipments/${s.id}`, null, token)).body;
    assert("confirmed: the booking and the shipment carry the carrier's number", conf.status === 200 && conf.body.booking?.status === "Confirmed"
      && conf.body.booking.bookingRef === `VLC${rand}001` && shp.bookingRef === `VLC${rand}001`, JSON.stringify([conf.body, shp.bookingRef]));
    const rejLate = await request("POST", `/api/shipments/${s.id}/booking-request/email/answer`, { answer: "rejected", reason: "late" }, token);
    assert("a confirmed booking isn't rejected afterwards (409)", rejLate.status === 409, JSON.stringify(rejLate.body));
    const upd = await request("POST", `/api/shipments/${s.id}/booking-request/email`, { documentId: doc.id, to: "lucia.ortega@vma.example" }, token);
    assert("an update of the confirmed booking goes by e-mail; the booking stays confirmed", upd.status === 201 && upd.body.kind === "update"
      && upd.body.booking.status === "Confirmed" && upd.body.booking.lastResponseStatus === "update_emailed" && /^Booking update /.test(header(mails.at(-1).data, "Subject")), JSON.stringify(upd.body));
    const updOk = await request("POST", `/api/shipments/${s.id}/booking-request/email/answer`, { answer: "confirmed", carrierBookingReference: `VLC${rand}002` }, token);
    assert("…and its confirmation, under the new number", updOk.body.booking?.status === "Confirmed" && updOk.body.booking.bookingRef === `VLC${rand}002`
      && updOk.body.booking.lastResponseStatus === "update_confirmed", JSON.stringify(updOk.body));
    const cancel = await request("PATCH", `/api/shipments/${s.id}/carrier-booking/cancel`, { reason: "Cargo not ready" }, token);
    assert("cancelling asks the carrier by e-mail; the booking waits for its answer", cancel.status === 200 && cancel.body.lastResponseStatus === "cancellation_requested"
      && /^Cancellation: booking /.test(header(mails.at(-1).data, "Subject")) && mails.at(-1).rcpt.includes("lucia.ortega@vma.example"), JSON.stringify(cancel.body));
    const cancelled = await request("POST", `/api/shipments/${s.id}/booking-request/email/answer`, { answer: "cancelled" }, token);
    assert("…recorded as cancelled", cancelled.body.booking?.status === "Cancelled", JSON.stringify(cancelled.body));

    console.log("\nFreight Audit: the dispute to the issuing agent's desk");
    const inv = (await request("POST", "/api/carrier-invoices", { shipmentId: s.id, carrierCode: CARRIER, invoiceNumber: `VMA-${rand}-77`, invoiceDate: inDays(0),
      currency: "USD", issuingOfficeId: agent.body.id, lines: [{ serviceCode: "OFR", description: "Ocean Freight", amount: 1890 },
        { serviceCode: "DET", description: "Detention", containerId: `VMAU${rand.slice(0, 2)}12345`, freeTimeSide: "Destination", amount: 450 }] }, token)).body;
    assert("an invoice issued by the line agent", !!inv?.id && inv.lines?.length === 2, JSON.stringify(inv));
    const [ofr, det] = inv.lines;
    const notYet = await request("POST", `/api/carrier-invoice-lines/${ofr.id}/dispute-email`, { to: "accounts@vma.example", subject: "x", message: "y" }, token);
    assert("a line not disputed yet isn't e-mailed (409)", notYet.status === 409, JSON.stringify(notYet.body));
    await request("POST", `/api/carrier-invoice-lines/${ofr.id}/dispute`, { reason: "The contract rate is 1,640" }, token);
    await request("POST", `/api/carrier-invoice-lines/${det.id}/dispute`, { reason: "Free time not used up" }, token);
    const pOfr = (await request("GET", `/api/carrier-invoice-lines/${ofr.id}/dispute-email`, null, token)).body;
    const pDet = (await request("GET", `/api/carrier-invoice-lines/${det.id}/dispute-email`, null, token)).body;
    assert("the freight line goes to the Accounts desk, with the invoice and the reason in the words", pOfr.to === "accounts@vma.example" && pOfr.desk?.key === "accounts"
      && pOfr.subject.includes(`VMA-${rand}-77`) && /1,640/.test(pOfr.message), JSON.stringify(pOfr));
    assert("the detention line goes to the Equipment desk", pDet.to === "equipment@vma.example" && pDet.wanted === "equipment", JSON.stringify(pDet));
    const n1 = mails.length;
    const dSent = await request("POST", `/api/carrier-invoice-lines/${ofr.id}/dispute-email`, { to: pOfr.to, cc: "credit@valencia-forwarding.example", subject: pOfr.subject, message: pOfr.message }, token);
    assert("sent from the export office, with the Cc", dSent.status === 200 && mails.length === n1 + 1 && mails.at(-1).rcpt.includes("accounts@vma.example")
      && mails.at(-1).rcpt.includes("credit@valencia-forwarding.example"), JSON.stringify(dSent.body));

    console.log("\nArrival Notice: the release request to the import agent's desk");
    const rel = (await request("GET", `/api/shipments/${s.id}/arrival-notice/release-request`, null, token)).body;
    assert("the import agent's Import desk, the booking and the container in the words", rel.to === "import@vma.example" && rel.desk?.key === "import"
      && rel.message.includes(`VMAU${rand.slice(0, 2)}12345`), JSON.stringify(rel));
    const n2 = mails.length;
    const rSent = await request("POST", `/api/shipments/${s.id}/arrival-notice/release-request`, { to: rel.to, subject: rel.subject, message: rel.message }, token);
    assert("sent from the import office", rSent.status === 200 && mails.length === n2 + 1 && /import@valencia-forwarding\.example/.test(mails.at(-1).from), JSON.stringify(rSent.body));
    const noSubject = await request("POST", `/api/shipments/${s.id}/arrival-notice/release-request`, { to: rel.to, subject: " ", message: "x" }, token);
    assert("an e-mail without a subject is refused (400)", noSubject.status === 400, JSON.stringify(noSubject.body));

    console.log("\nA carrier with a connection isn't booked by e-mail");
    await request("PUT", `/api/carriers/${CARRIER}/book-by-email`, { on: false }, token);
    const connected = await request("POST", `/api/shipments/${s.id}/booking-request/email`, { documentId: doc.id, to: "bookings@vma.example" }, token);
    assert("switched off again, the demo carrier answers and the e-mail path is refused (409)", connected.status === 409 && /DCSA connection/.test(connected.body?.error || ""), JSON.stringify(connected.body));
  } catch (e) {
    console.error("Test run error:", e);
    failed++;
  } finally {
    if (token) {
      await request("PUT", `/api/carriers/${CARRIER}/book-by-email`, { on: false }, token).catch(() => {});
      for (const id of cleanup.shipments) await request("DELETE", `/api/shipments/${id}`, null, token).catch(() => {});
      for (const id of cleanup.coverage) await request("DELETE", `/api/carrier-coverage/${id}`, null, token).catch(() => {});
      if (cleanup.agent) { const r = await request("PUT", `/api/line-agents/${cleanup.agent}`, { isActive: false }, token).catch(() => null); void r; }
      for (const id of cleanup.customers) await request("DELETE", `/api/customers/${id}`, null, token).catch(() => {});
    }
    smtp.close();
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
