/**
 * The pre-release audit before v0.91.22 (2026-12-11, epic TKT-T391WX), one check per fix:
 *   A1 Putting a split part back sends the first shipment's booking update: an imported (QA) shipment refuses it with
 *      IMPORTED_SHIPMENT, like Send update (it got a vague "no active booking integration").
 *   A2 A Booking Confirmation (BC01) that can't be rendered no longer stops the carrier-answer e-mail: it goes without the
 *      attachment and says why (lib/booking-notices.js, called here with a PDF renderer that fails).
 *   A3 GL Export: each run reports its own held-back lines (the record was shared: two runs at once reported each other's).
 *   A4 A charge name used by a Charge Default line or a GL mapping can't be renamed (only cost lines were counted).
 *   A5 Saving an office's carrier-answer e-mails without the switch keeps it as it is (it switched the e-mails off).
 *   A6 A recipient's name goes into the To header without quotes, angle brackets or line breaks.
 *
 * Usage:   node tests/release-audit-0922.test.js
 * Prerequisites: Express server on :3001 and the PDF Render Service on :3003 (the QA export's report); the admin
 * claudeagent@localhost / TestFixture!2026Zq.
 */

import { createRequire } from "node:module";
import { ensureOffices } from "./helpers/offices.mjs";
import { ensureContract } from "./helpers/contracts.mjs";

const require = createRequire(import.meta.url);
const createBookingNotices = require("../lib/booking-notices.js");
const BASE = "http://localhost:3001";
let passed = 0, failed = 0;
function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}
async function request(method, path, body, token) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    ...(body !== undefined && body !== null && { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let parsed; try { parsed = JSON.parse(text); } catch { parsed = text; }
  return { status: res.status, body: parsed };
}
const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
const inDays = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const list = b => (Array.isArray(b) ? b : (b?.results ?? []));

(async () => {
  const cleanup = { shipments: [], customers: [], codes: [], mappings: [] };
  let token;
  try {
    // ── A2 first: no server needed ──
    console.log("\nA2  A BC01 that can't be rendered: the e-mail still goes, without it, saying why");
    const sent = [], updates = [], events = [];
    const rows = {
      shipments: [{ id: "SHP-A2TEST", emo_office_id: "OFF-A2", carrier_code: "CMDU", pol: "NLRTM", pod: "USNYC", shipper_name: "Van Leeuwen Meubelen BV",
        consignee_name: "Hudson Home Imports Inc", incoterm: "FOB", imported_from: null }],
      office_mail_settings: [{ office_id: "OFF-A2", is_active: true, smtp_host: "mail.example.test", booking_notify_enabled: true, booking_notify_events: "",
        from_address: "export@example.test", from_name: "Export desk" }],
      shipment_notify_recipients: [{ email: "planner@example.test", name: "Planner" }],
      carrier_bookings: [{ id: "CB-A2", carrier_code: "CMDU", booking_ref: "CMDU123456", status: "Confirmed", requested_by: "" }],
      containers: [{ id: "CTR-A2", size: "40", type: "HC", container_number: "", cargo_description: "Furniture" }],
    };
    const query = async (sql, params = []) => {
      if (/^\s*INSERT INTO booking_notices/i.test(sql)) return [{ id: params[0] }];
      if (/^\s*UPDATE booking_notices/i.test(sql)) { updates.push({ sql, params }); return []; }
      for (const t of Object.keys(rows)) if (new RegExp(`FROM ${t}\\b`, "i").test(sql)) return rows[t];
      if (/FROM carriers\b/i.test(sql)) return [{ name: "CMA CGM" }];
      return [];
    };
    const notices = createBookingNotices({
      query, uid: () => Math.random().toString(36).slice(2, 8).toUpperCase(),
      logEvent: async (...a) => { events.push(a[1]); }, logEntityEvent: async () => {},
      mapShipment: r => ({ id: r.id, pol: r.pol, pod: r.pod, carrierCode: r.carrier_code, shipperName: r.shipper_name, consigneeName: r.consignee_name }),
      mapContainer: c => ({ id: c.id, size: c.size, type: c.type, containerNumber: c.container_number }),
      mapShipmentParty: p => p, mapCarrierBooking: b => ({ id: b.id, status: b.status, bookingRef: b.booking_ref, carrierCode: b.carrier_code }),
      getActiveSigningCert: async () => null, signPdfBuffer: async b => b,
      renderHtmlToPdf: async () => { throw new Error("PDF render service unreachable (ECONNREFUSED 127.0.0.1:3003)"); },
      UPLOADS_DIR: ".", buildMailOptions: o => ({ ...o }), sendViaOffice: async (_q, officeId, opts) => { sent.push({ officeId, opts }); },
    });
    const r2 = await notices.onCarrierAnswer({ shipmentId: "SHP-A2TEST", bookingId: "CB-A2", ediMessageId: "EDI-A2", event: "confirmed" });
    const mail = sent[0]?.opts || {};
    assert("the e-mail is sent from the export office", r2?.status === "sent" && sent.length === 1 && sent[0].officeId === "OFF-A2", JSON.stringify(r2));
    assert("…without an attachment", !mail.attachmentPath && !mail.attachmentFilename, JSON.stringify(mail).slice(0, 200));
    assert("…and its text says why the BC01 isn't there", /couldn't be generated: PDF render service unreachable/.test(mail.message || ""), mail.message);
    const upd = updates.find(u => /status='sent'/.test(u.sql));
    assert("the notice is kept as sent, with the reason as its note", !!upd && /PDF render service unreachable/.test(upd.params[3] || ""), JSON.stringify(updates.map(u => u.params)));
    assert("History records it as sent, not failed", events.includes("BOOKING_NOTICE_SENT") && !events.includes("BOOKING_NOTICE_FAILED"), events.join(", "));
    sent.length = 0;
    const failing = createBookingNotices({ query, uid: () => "X", logEvent: async () => {}, logEntityEvent: async () => {},
      mapCarrierBooking: b => ({ status: b.status }), buildMailOptions: o => o, sendViaOffice: async () => { throw new Error("SMTP refused"); } });
    const r2b = await failing.onCarrierAnswer({ shipmentId: "SHP-A2TEST", bookingId: "CB-A2", ediMessageId: "EDI-A2B", event: "rejected" });
    assert("the e-mail itself failing still marks the notice failed", r2b?.status === "failed" && /SMTP refused/.test(r2b.error || ""), JSON.stringify(r2b));

    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body?.token;
    if (!token) throw new Error("login failed");
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const contract = await ensureContract(token, { carrierCode: "CMDU", contractNumber: "CMDU-AUDIT-0922", pol: "NLRTM", pod: "USNYC" });
    const shipper = (await request("POST", "/api/customers", { companyName: `Van Leeuwen Meubelen ${rand} BV` }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Hudson Home Imports ${rand} Inc` }, token)).body;
    cleanup.customers.push(shipper.id, consignee.id);
    const newShipment = async () => {
      const s = (await request("POST", "/api/shipments", { pol: "NLRTM", pod: "USNYC", carrierCode: "CMDU", status: "Active", contractType: "Central",
        contractId: contract.id, contractRef: contract.contractNumber, etd: inDays(15), eta: inDays(27), cargoReadyDate: inDays(8), incoterm: "FOB", commodityCode: "9999",
        shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: shipper.id, principalName: shipper.companyName, emoOfficeId, imoOfficeId }, token)).body;
      if (!s?.id) throw new Error(`shipment not created: ${JSON.stringify(s)}`);
      cleanup.shipments.push(s.id);
      return s.id;
    };
    const S = await newShipment();
    for (const n of [1, 2]) await request("POST", "/api/containers", { shipmentId: S, size: "40", type: "HC", hsCode: "940360", cargoDescription: "Flat-packed furniture",
      grossWeightKg: 9800 + n * 100, volumeCbm: 58 }, token);
    const cost = (await request("POST", `/api/shipments/${S}/cost-lines`, { type: "BUY", chargeCode: "Customs", currency: "USD", exchangeRate: 1, amount: 120 }, token)).body;

    // ── A1 and A3: an imported copy (QA export → import), its Customs line renamed DOC and posted in January 2020 ──
    const file = (await request("POST", `/api/shipments/${S}/qa-export`, { whatWentWrong: "Audit 0.91.22: an imported shipment sends nothing; a charge named before the list",
      steps: "1. Import it\n2. Put a part back\n3. Run the GL export" }, token)).body;
    const line = (file?.sections?.shipment_cost_lines || []).find(l => l.id === cost?.id);
    if (line) Object.assign(line, { charge_code: "DOC", status: "posted", posted_at: "2020-01-15T10:00:00.000Z", posted_by: "QA", gl_exported_at: null, gl_export_batch_id: null });
    const imp = await request("POST", "/api/shipment-import", { file }, token);
    const N = imp.body?.shipmentId;
    if (N) cleanup.shipments.push(N);
    assert("(setup) imported, with a posted line named DOC", !!line && imp.status === 201 && /^SHP-/.test(N || ""), `${imp.status} ${JSON.stringify(imp.body).slice(0, 300)}`);

    console.log("\nA1  Putting a part back: refused for an imported shipment, as every sending action is");
    const pb = await request("POST", `/api/shipments/${N}/put-back`, {}, token);
    assert("409 IMPORTED_SHIPMENT", pb.status === 409 && pb.body?.code === "IMPORTED_SHIPMENT", `${pb.status} ${JSON.stringify(pb.body)}`);
    const pbOwn = await request("POST", `/api/shipments/${S}/put-back`, {}, token);
    assert("…while a shipment of our own gets the usual answer (it isn't a split part)", pbOwn.body?.code !== "IMPORTED_SHIPMENT" && pbOwn.status >= 400, `${pbOwn.status} ${JSON.stringify(pbOwn.body)}`);
    const look = await request("GET", `/api/shipments/${N}/put-back`, null, token);
    // Not a split part: the put-back's own answer ("isn't a part of a split order"), never the imported refusal.
    assert("…and reading what a put-back would do still gets the put-back's own answer", look.body?.code !== "IMPORTED_SHIPMENT"
      && (look.status === 200 || /part of a split order/.test(look.body?.error || "")), `${look.status} ${JSON.stringify(look.body).slice(0, 200)}`);

    console.log("\nA3  GL Export: two runs at once, each with its own held-back lines");
    const heldLineId = list((await request("GET", `/api/shipments/${N}/cost-lines`, null, token)).body).find(l => l.chargeCode === "DOC")?.id;
    const [runA, runB] = await Promise.all([
      request("POST", "/api/gl-export/run", { dateFrom: "2020-01-15", dateTo: "2020-01-15" }, token),
      request("POST", "/api/gl-export/run", { dateFrom: "1999-01-04", dateTo: "1999-01-04" }, token),
    ]);
    assert("(setup) both runs answered", runA.status < 300 && runB.status < 300 && !!heldLineId, `${runA.status} ${runB.status} ${heldLineId}`);
    assert("the January 2020 run holds the DOC line back", (runA.body?.heldBack?.lines || []).includes(heldLineId) && (runA.body?.heldBack?.names || []).includes("DOC"),
      JSON.stringify(runA.body?.heldBack));
    assert("the 1999 run, at the same time, holds nothing back", !(runB.body?.heldBack?.lines || []).includes(heldLineId) && (runB.body?.heldBack?.names || []).length === 0,
      JSON.stringify(runB.body?.heldBack));

    console.log("\nA4  A name a GL mapping or a Charge Default uses can't be renamed");
    const code = `AU${rand}`.slice(0, 12), name = `Audit Fee ${rand}`;
    const made = await request("POST", "/api/charge-codes", { code, name, group: "Other" }, token);
    if (made.status === 201) cleanup.codes.push(code);
    const map = await request("POST", "/api/gl-account-mappings", { chargeCode: name, type: "SELL", glAccountCode: `4999-${rand}`, glAccountName: "Audit fees" }, token);
    if (map.body?.id) cleanup.mappings.push(map.body.id);
    assert("(setup) the code and a GL mapping on its name", made.status === 201 && map.status < 300, `${made.status} ${map.status} ${JSON.stringify(map.body)}`);
    const ren = await request("PUT", `/api/charge-codes/${code}`, { name: `${name} renamed` }, token);
    assert("renaming it is refused: 409, naming the GL mapping", ren.status === 409 && /1 GL mapping/.test(ren.body?.error || ""), `${ren.status} ${JSON.stringify(ren.body)}`);
    const other = await request("PUT", `/api/charge-codes/${code}`, { group: "Surcharge" }, token);
    assert("…while changing anything but the name still saves", other.status === 200 && other.body?.group === "Surcharge", `${other.status} ${JSON.stringify(other.body)}`);

    console.log("\nA5  An office's carrier-answer e-mails: a save without the switch keeps it");
    // The test's own export office with a mail account (ZZ sorts last: ensureOffices never picks it for another suite). Nothing
    // is sent from it: only the switch is saved.
    const madeOffice = await request("POST", "/api/offices", { unlocode: "ZZAUD", countryCode: "ZZ", department: "SE", name: "Release Audit Test Export Office" }, token);
    const mailOffice = madeOffice.status === 201 ? madeOffice.body.id
      : list((await request("GET", "/api/offices", null, token)).body).find(o => o.code === "ZZ-ZZAUD-SE")?.id;
    const account = mailOffice && await request("PUT", `/api/offices/${mailOffice}/mail-settings`, { smtpHost: "127.0.0.1", smtpPort: 2525, secureMode: "none",
      fromAddress: "bookings@audit-export.example", fromName: "Audit Export", isActive: true }, token);
    assert("(setup) an export office with a mail account", !!mailOffice && account?.status === 200, `${madeOffice.status} ${JSON.stringify(account?.body || madeOffice.body).slice(0, 200)}`);
    const on = await request("PUT", `/api/offices/${mailOffice}/booking-notices`, { enabled: true, events: ["confirmed", "rejected"] }, token);
    const evOnly = await request("PUT", `/api/offices/${mailOffice}/booking-notices`, { events: ["confirmed"] }, token);
    assert("switched on, then only the answers saved: still on, with the one answer", on.status === 200 && evOnly.status === 200 && evOnly.body?.enabled === true
      && evOnly.body?.events?.join() === "confirmed", `${evOnly.status} ${JSON.stringify(evOnly.body)}`);
    const off = await request("PUT", `/api/offices/${mailOffice}/booking-notices`, { enabled: false }, token);
    const evOff = await request("PUT", `/api/offices/${mailOffice}/booking-notices`, { events: ["confirmed", "rejected"] }, token);
    assert("switched off, then only the answers saved: still off", off.status === 200 && evOff.status === 200 && evOff.body?.enabled === false,
      `${evOff.status} ${JSON.stringify(evOff.body)}`);

    console.log("\nA6  A recipient's name: no quotes, angle brackets or line breaks in the To header");
    const add = await request("POST", `/api/shipments/${S}/notify-recipients`, { email: `planner.${rand.toLowerCase()}@example.test`, name: 'Ann "The Planner" <ops>\r\nBcc: x@example.test' }, token);
    const rec = (add.body?.recipients || []).find(r => r.email === `planner.${rand.toLowerCase()}@example.test`);
    assert("saved with the name cleaned", add.status < 300 && !!rec && !/["<>\r\n]/.test(rec.name) && /^Ann The Planner ops Bcc: x@example\.test$/.test(rec.name),
      `${add.status} ${JSON.stringify(rec || add.body)}`);
  } catch (e) {
    console.error(`\n  ✗ crashed: ${e.stack || e.message}`); failed++;
  } finally {
    if (token) {
      for (const id of cleanup.mappings) await request("DELETE", `/api/gl-account-mappings/${id}`, null, token).catch(() => {});
      for (const c of cleanup.codes) await request("DELETE", `/api/charge-codes/${c}`, null, token).catch(() => {});
      for (const id of cleanup.shipments) await request("DELETE", `/api/shipments/${id}`, null, token).catch(() => {});
      for (const id of cleanup.customers) await request("DELETE", `/api/customers/${id}`, null, token).catch(() => {});
    }
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
