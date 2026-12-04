/**
 * The shipment's rules on every path (validation phase 2a, TKT-VP6HMB, epic TKT-H2C02L; lib/validation/shipment.js).
 *
 * Usage:
 *   node tests/validation-shipment.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *
 * The user's rule (2026-11-05): an edit runs exactly the creation rules, on every path. Their answers (2026-12-03/04):
 * A) the fields the New Shipment form requires are required everywhere; B) ETA before ETD refused, cargo ready after
 * ETD refused on create; and a fix always goes through: a save is refused if it adds a problem, or if the shipment has
 * problems and the save fixes none of them. The broken shipment below comes from the QA import, which copies another
 * system's shipment as it is (exempt on purpose), as an older shipment would be.
 */

import { ensureOffices } from "./helpers/offices.mjs";

const BASE = "http://localhost:3001";
let passed = 0, failed = 0;

async function request(method, path, body, token) {
  const res = await fetch(`${BASE}${path}`, {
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
const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
const inDays = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const has = (r, field, rule) => r.status === 400 && r.body?.code === "VALIDATION" && (r.body.problems || []).some(p => p.field === field && p.rule === rule);

(async () => {
  let token;
  const shipments = [];
  let scratchOfficeId = null;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const customer = async (companyName, address1, postalCode, city, countryIso2) =>
      (await request("POST", "/api/customers", { companyName, address1, postalCode, city, countryIso2 }, token)).body;
    const shipper = await customer(`Rijnmond Kantoormeubelen ${rand} BV`, "Waalhaven Zuidzijde 21", "3089 JH", "Rotterdam", "NL");
    const consignee = await customer(`Empire Office Supply ${rand} Inc`, "1 Port Jersey Blvd", "07305", "Jersey City", "US");

    // A complete FOB shipment: the shipper, the consignee, the principal the incoterm implies, the commodity (FAK), the offices.
    const full = (extra = {}) => ({
      pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "SPOT", contractRef: `SPOT-VAL-${rand}`,
      etd: inDays(20), eta: inDays(34), cargoReadyDate: inDays(15), incoterm: "FOB", commodityCode: "9999",
      shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
      emoOfficeId, imoOfficeId, ...extra });
    const create = async extra => {
      const r = await request("POST", "/api/shipments", full(extra), token);
      if (r.status === 201) shipments.push(r.body.id);
      return r;
    };

    console.log("Create: a complete shipment saves");
    const ok = await create();
    assert("201, the principal the incoterm implies (FOB: the consignee)", ok.status === 201 && ok.body.principalId === consignee.id, JSON.stringify(ok.body).slice(0, 200));
    const sid = ok.body.id;

    console.log("\nCreate: every required field, on its own (A)");
    for (const [label, extra, field] of [
      ["no shipper", { shipperId: "", shipperName: "" }, "shipperId"],
      ["no consignee (and so no principal for FOB)", { consigneeId: "", consigneeName: "" }, "consigneeId"],
      ["no Incoterm (and so no principal implied)", { incoterm: "" }, "incoterm"],
      ["no commodity", { commodityCode: "" }, "commodityCode"],
      ["no carrier", { carrierCode: "" }, "carrierCode"],
      ["no contract type", { contractType: "" }, "contractType"],
    ]) {
      const r = await create(extra);
      assert(`${label}: 400 VALIDATION naming ${field}`, has(r, field, "required"), JSON.stringify(r.body).slice(0, 300));
    }
    const noIncoterm = await create({ incoterm: "" });
    assert("…an Incoterm missing also leaves the principal missing: both listed", has(noIncoterm, "incoterm", "required") && has(noIncoterm, "principalId", "required"));
    assert("…each problem says which page holds it", (noIncoterm.body?.problems || []).every(p => p.page && p.message), JSON.stringify(noIncoterm.body?.problems));
    const central = await create({ contractType: "Central", contractId: "" });
    assert("Central with no contract: 400 (S5)", has(central, "contractId", "central-contract"), JSON.stringify(central.body).slice(0, 300));
    const several = await create({ shipperId: "", shipperName: "", commodityCode: "", carrierCode: "" });
    assert("several missing: all of them in one answer, one sentence in error",
      ["shipperId", "commodityCode", "carrierCode"].every(f => has(several, f, "required")) && /^The shipment can't be saved: /.test(several.body?.error || ""),
      JSON.stringify(several.body).slice(0, 300));

    console.log("\nCreate: the offices (S1, S2)");
    const wrongSide = await create({ emoOfficeId: imoOfficeId });
    assert("an import office as the export office: 400", has(wrongSide, "emoOfficeId", "office-department"), JSON.stringify(wrongSide.body).slice(0, 300));
    // Made inactive from the start, so ensureOffices() never picks it for another test; deleted at the end.
    const scratch = await request("POST", "/api/offices", { unlocode: `VA${rand.slice(0, 3)}`, countryCode: "NL", department: "SE", name: `Validation Closed Office ${rand}` }, token);
    scratchOfficeId = scratch.body?.id || null;
    if (scratchOfficeId) await request("PUT", `/api/offices/${scratchOfficeId}`, { isActive: false }, token);
    const inactive = await create({ emoOfficeId: scratchOfficeId });
    assert("an inactive export office: 400", !!scratchOfficeId && has(inactive, "emoOfficeId", "office-inactive"), JSON.stringify(inactive.body).slice(0, 300));
    const unknown = await create({ imoOfficeId: "OFF-NOSUCH" });
    assert("an office that doesn't exist: 400", has(unknown, "imoOfficeId", "office-unknown"), JSON.stringify(unknown.body).slice(0, 300));

    console.log("\nCreate: the dates (B)");
    const etaFirst = await create({ etd: inDays(30), eta: inDays(25) });
    assert("ETA before ETD: 400 (S6)", has(etaFirst, "eta", "eta-before-etd"), JSON.stringify(etaFirst.body).slice(0, 300));
    const lateCargo = await create({ cargoReadyDate: inDays(25), etd: inDays(20) });
    assert("cargo ready after ETD: 400 (S7)", has(lateCargo, "cargoReadyDate", "crd-after-etd"), JSON.stringify(lateCargo.body).slice(0, 300));
    const sameDay = await create({ etd: inDays(20), eta: inDays(20), cargoReadyDate: inDays(20) });
    assert("ETA on the ETD's day and cargo ready that day: saved", sameDay.status === 201, JSON.stringify(sameDay.body).slice(0, 200));

    console.log("\nEdit: the same rules (the save rule on a shipment with no problems)");
    const put = (id, body) => request("PUT", `/api/shipments/${id}`, body, token);
    const blankCarrier = await put(sid, { carrierCode: "" });
    assert("blanking the carrier: 400, the problem marked as added (S3)", has(blankCarrier, "carrierCode", "required")
      && blankCarrier.body.problems.find(p => p.field === "carrierCode").added === true && /^This change can't be saved: /.test(blankCarrier.body.error), JSON.stringify(blankCarrier.body).slice(0, 300));
    const blankConsignee = await put(sid, { consigneeId: "", consigneeName: "" });
    assert("blanking the consignee: 400", has(blankConsignee, "consigneeId", "required"), JSON.stringify(blankConsignee.body).slice(0, 300));
    const backDated = await put(sid, { eta: inDays(10) });
    assert("an ETA before the ETD: 400", has(backDated, "eta", "eta-before-etd"), JSON.stringify(backDated.body).slice(0, 300));
    const toCentral = await put(sid, { contractType: "Central" });
    assert("Central with no contract: 400", has(toCentral, "contractId", "central-contract"), JSON.stringify(toCentral.body).slice(0, 300));
    const toImportOffice = await put(sid, { emoOfficeId: imoOfficeId });
    assert("an import office as the export office: still 400 (the office check)", toImportOffice.status === 400, JSON.stringify(toImportOffice.body).slice(0, 200));
    const vessel = await put(sid, { vessel: "MAERSK KENSINGTON", voyage: "448W" });
    assert("an ordinary edit: 200", vessel.status === 200 && vessel.body.vessel === "MAERSK KENSINGTON", JSON.stringify(vessel.body).slice(0, 200));
    const stored = (await request("GET", `/api/shipments/${sid}`, null, token)).body;
    assert("…and nothing refused above was saved", stored.carrierCode === "MAEU" && stored.consigneeId === consignee.id && stored.contractType === "SPOT",
      JSON.stringify({ c: stored.carrierCode, n: stored.consigneeId, t: stored.contractType }));

    console.log("\nEdit: a fix always goes through (an older shipment with two gaps on two pages)");
    // Export the complete shipment for QA, take its consignee (Parties & Offices) and commodity (Conditions) out of the
    // file, and import it: a copy with two problems on two pages, as an older shipment has them.
    const file = (await request("POST", `/api/shipments/${sid}/qa-export`, { whatWentWrong: "Validation test: an older shipment with gaps.", steps: "1. Open it" }, token)).body;
    Object.assign(file.shipment, { consignee_id: "", consignee_name: "", commodity_code: "" });
    const imported = await request("POST", "/api/shipment-import", { file }, token);
    const bid = imported.body?.shipmentId || imported.body?.id || imported.body?.shipment?.id;
    if (bid) shipments.push(bid);
    assert("the QA import keeps the gaps (exempt on purpose)", (imported.status === 200 || imported.status === 201) && !!bid, JSON.stringify(imported.body).slice(0, 300));
    if (bid) {
      const unrelated = await put(bid, { vessel: "MAERSK KOLKATA" });
      assert("an unrelated edit on it: 400, both gaps listed, it fixes none", unrelated.status === 400 && has(unrelated, "consigneeId", "required") && has(unrelated, "commodityCode", "required")
        && unrelated.body.problems.every(p => p.added === false) && /to fix first \(a save that fixes one goes through\)/.test(unrelated.body.error), JSON.stringify(unrelated.body).slice(0, 400));
      const fixOne = await put(bid, { consigneeId: consignee.id, consigneeName: consignee.companyName });
      assert("fixing the consignee alone (Parties & Offices): 200, though the commodity is still missing", fixOne.status === 200 && fixOne.body.consigneeId === consignee.id,
        JSON.stringify(fixOne.body).slice(0, 300));
      const stillBlocked = await put(bid, { vessel: "MAERSK KOLKATA" });
      assert("an unrelated edit still waits: 400 naming only the commodity", stillBlocked.status === 400 && has(stillBlocked, "commodityCode", "required")
        && !has(stillBlocked, "consigneeId", "required"), JSON.stringify(stillBlocked.body).slice(0, 300));
      const fixAndBreak = await put(bid, { commodityCode: "9999", carrierCode: "" });
      assert("a save that fixes one problem but adds another: 400, the new one marked", has(fixAndBreak, "carrierCode", "required")
        && fixAndBreak.body.problems.find(p => p.field === "carrierCode").added === true, JSON.stringify(fixAndBreak.body).slice(0, 300));
      const fixTwo = await put(bid, { commodityCode: "9999" });
      assert("fixing the commodity (Conditions): 200", fixTwo.status === 200 && fixTwo.body.commodityCode === "9999", JSON.stringify(fixTwo.body).slice(0, 200));
      const free = await put(bid, { vessel: "MAERSK KOLKATA" });
      assert("now any edit saves", free.status === 200 && free.body.vessel === "MAERSK KOLKATA", JSON.stringify(free.body).slice(0, 200));
    }

    console.log("\nEdit: cancelling is never refused");
    const file2 = (await request("POST", `/api/shipments/${sid}/qa-export`, { whatWentWrong: "Validation test: cancel a broken shipment.", steps: "1. Cancel it" }, token)).body;
    Object.assign(file2.shipment, { shipper_id: "", shipper_name: "" });
    const imported2 = await request("POST", "/api/shipment-import", { file: file2 }, token);
    const cid = imported2.body?.shipmentId || imported2.body?.id || imported2.body?.shipment?.id;
    if (cid) shipments.push(cid);
    if (cid) {
      const cancel = await put(cid, { status: "Cancelled" });
      assert("a shipment with no shipper can still be cancelled", cancel.status === 200 && cancel.body.status === "Cancelled", JSON.stringify(cancel.body).slice(0, 200));
    } else assert("a second imported copy for the cancel case", false, JSON.stringify(imported2.body).slice(0, 300));
  } catch (e) {
    console.error("\nFatal:", e.message);
    failed++;
  } finally {
    for (const id of shipments) await request("DELETE", `/api/shipments/${id}`, null, token).catch(() => {});
    if (scratchOfficeId) await request("DELETE", `/api/offices/${scratchOfficeId}`, null, token).catch(() => {});
    console.log(`\nResults: ${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
