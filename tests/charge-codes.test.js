/**
 * The Charge Codes list (K1, lib/charge-codes.js, routes/charge-code-list.js; mockup "Charge Codes, Retries, E-mails and Copy",
 * second edition). The user's answers: 1 a line whose name is off the list is flagged and must be corrected on the line itself
 * (no post, invoice, adjust, statement or GL until then; posted and invoiced lines too, only the name changes); 2 B a typed
 * alias is refused with the name to use; 3 A admins and trade managers edit the list; 4 A a carrier's code is an alias, an
 * unknown one lands as Other and Freight Audit is told; 14 B each line is corrected on its own.
 * Legacy lines come the one way left to bring a name the list doesn't have: a QA import of an exported shipment whose cost
 * lines were renamed in the file (OFR on an issued invoice, THC, Storage, a posted DOC).
 *
 * Usage:
 *   node tests/charge-codes.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001 and the PDF Render Service on :3003 (the invoice)
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 */

import { createRequire } from "node:module";
import { ensureOffices } from "./helpers/offices.mjs";
import { ensureContract } from "./helpers/contracts.mjs";

const cc = createRequire(import.meta.url)("../lib/charge-codes.js");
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
  return { status: res.status, body: parsed, headers: res.headers };
}
function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}
const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
const inDays = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const list = b => (Array.isArray(b) ? b : (b?.results ?? []));
const clone = o => JSON.parse(JSON.stringify(o));

(async () => {
  let token;
  try {
    console.log("\nThe rules (pure)");
    const idx = cc.indexOf(cc.SEED.map(([code, name, grp, aliases]) => cc.mapRow({ code, name, sides: "both", grp, aliases: JSON.stringify(aliases), created_at: "x" })));
    assert("typed name, any case → the name", cc.checkTyped(idx, "ocean freight").name === "Ocean Freight");
    assert("typed alias OFR → refused: pick Ocean Freight", /OFR is Ocean Freight's code: pick Ocean Freight/.test(cc.checkTyped(idx, "OFR").error));
    assert("typed word alias Documentation → refused: another name", /Documentation is Documentation Fee's other name/.test(cc.checkTyped(idx, "Documentation").error));
    assert("typed unknown → refused", /isn't on the Charge Codes list/.test(cc.checkTyped(idx, "Storage").error));
    assert("carrier OF → Ocean Freight; MISC → Other, unknown", cc.fromCarrierCode(idx, "OF").name === "Ocean Freight" && cc.fromCarrierCode(idx, "MISC").name === "Other"
      && cc.fromCarrierCode(idx, "MISC").known === false);
    assert("THC suggests by side", cc.suggestFor(idx, "THC", { side: "Import" }) === "Destination THC" && cc.suggestFor(idx, "Terminal Handling", { side: "Export" }) === "Origin THC");
    assert("test-looking names are called test data", cc.describe(idx, "Unmapped-AW7ZVL").kind === "test");

    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body?.token;
    if (!token) throw new Error("login failed");

    console.log("\nThe list (seeded once)");
    const codes = (await request("GET", "/api/charge-codes", null, token)).body || [];
    const of = codes.find(c => c.code === "OF");
    assert("at least the 22 seeded codes, each with its lines", codes.length >= 22 && codes.every(c => typeof c.lines === "number"), `${codes.length}`);
    assert("Ocean Freight knows OCF, OFR, OFT; Origin THC knows THC", of?.name === "Ocean Freight" && ["OCF", "OFR", "OFT"].every(a => of.aliases.includes(a))
      && codes.find(c => c.code === "THC-O")?.aliases.includes("THC"), JSON.stringify(of));
    assert("every seeded code is for buy and sell lines", cc.SEED.every(([code]) => codes.find(c => c.code === code)?.sides === "both"));

    console.log("\nAdmins and trade managers edit it (answer 3 A)");
    const opEmail = `cc.operator.${rand.toLowerCase()}@cargodesk.example`;
    await request("POST", "/api/users", { email: opEmail, name: "Charge codes operator", roles: ["operator"], password: "QaFixture!2026Zq" }, token);
    const opToken = (await request("POST", "/api/auth/login", { email: opEmail, password: "QaFixture!2026Zq" })).body?.token;
    assert("an operator reads it", (await request("GET", "/api/charge-codes", null, opToken)).status === 200);
    assert("…but can't add to it (403)", (await request("POST", "/api/charge-codes", { code: `X${rand}`, name: `Nope ${rand}` }, opToken)).status === 403);
    const kc = `K${rand}`, kn = `Kalibration ${rand}`;
    const made = await request("POST", "/api/charge-codes", { code: kc, name: kn, group: "Test", aliases: [`KAL${rand}`] }, token);
    assert("an admin adds a code (201)", made.status === 201 && made.body.code === kc && made.body.name === kn && made.body.lines === 0, JSON.stringify(made.body));
    assert("the same code again: 409", (await request("POST", "/api/charge-codes", { code: kc, name: `Other ${rand}` }, token)).status === 409);
    assert("a name already on the list (any case): 409", (await request("POST", "/api/charge-codes", { code: `Y${rand}`, name: "ocean FREIGHT" }, token)).status === 409);
    assert("an alias another code has (OFR): 409", (await request("POST", "/api/charge-codes", { code: `Z${rand}`, name: `Zed ${rand}`, aliases: ["OFR"] }, token)).status === 409);
    assert("a code with a space or a slash: 400", (await request("POST", "/api/charge-codes", { code: "A B", name: `Bad ${rand}` }, token)).status === 400
      && (await request("POST", "/api/charge-codes", { code: "A/B", name: `Bad2 ${rand}` }, token)).status === 400);

    console.log("\nWhat a person types (answer 2 B)");
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const contract = await ensureContract(token, { carrierCode: "CMDU", contractNumber: "CMDU-CHARGES-2026", pol: "NLRTM", pod: "USNYC" });
    const shipper = (await request("POST", "/api/customers", { companyName: `Van Leeuwen Meubelen ${rand} BV` }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Hudson Home Imports ${rand} Inc` }, token)).body;
    const newShipment = async () => {
      const s = (await request("POST", "/api/shipments", { pol: "NLRTM", pod: "USNYC", carrierCode: "CMDU", status: "Active", contractType: "Central",
        contractId: contract.id, contractRef: contract.contractNumber, etd: inDays(15), eta: inDays(27), cargoReadyDate: inDays(8), incoterm: "FOB", commodityCode: "9999",
        shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: shipper.id, principalName: shipper.companyName, emoOfficeId, imoOfficeId }, token)).body;
      if (!s?.id) throw new Error(`shipment not created: ${JSON.stringify(s)}`);
      return s.id;
    };
    const S = await newShipment();
    const line = body => request("POST", `/api/shipments/${S}/cost-lines`, { currency: "USD", exchangeRate: 1, ...body }, token);
    const ofr = await line({ type: "SELL", chargeCode: "OFR", amount: 1450 });
    assert("OFR is refused with the name to use", ofr.status === 400 && ofr.body?.code === "CHARGE_NOT_ON_LIST" && ofr.body.suggest === "Ocean Freight"
      && /OFR is Ocean Freight's code: pick Ocean Freight/.test(ofr.body.error), JSON.stringify(ofr.body));
    const sto = await line({ type: "BUY", chargeCode: "Storage", amount: 80 });
    assert("a name the list doesn't have is refused", sto.status === 400 && /Storage isn't on the Charge Codes list/.test(sto.body?.error || ""), JSON.stringify(sto.body));
    const okLine = await line({ type: "SELL", chargeCode: "ocean freight", amount: 1450 });
    assert("a name from the list, any case, is saved as the list has it", okLine.status === 201 && okLine.body.chargeCode === "Ocean Freight", JSON.stringify(okLine.body));
    const kLine = await line({ type: "BUY", chargeCode: kn, amount: 40 });
    assert("the new code's name can be used at once", kLine.status === 201, JSON.stringify(kLine.body));
    const edit = await request("PUT", `/api/shipments/${S}/cost-lines/${okLine.body.id}`, { type: "SELL", chargeCode: "THC", currency: "USD", amount: 1450 }, token);
    assert("editing a line to an alias is refused too", edit.status === 400 && edit.body?.suggest === "Origin THC", JSON.stringify(edit.body));
    const glBad = await request("POST", "/api/gl-account-mappings", { chargeCode: "OFR", type: "SELL", glAccountCode: "4000" }, token);
    assert("a GL mapping for OFR is refused with the name to use", glBad.status === 400 && /pick Ocean Freight/.test(glBad.body?.error || ""), JSON.stringify(glBad.body));
    const ccdBad = await request("POST", "/api/charge-default-setups", { name: `CCD ${rand}`, locationGlobal: true, lines: [{ type: "BUY", chargeCode: "THC", amount: 10 }] }, token);
    assert("a Charge Default line named THC is refused", ccdBad.status >= 400 && /pick Origin THC/.test(ccdBad.body?.error || ""), JSON.stringify(ccdBad.body));

    console.log("\nRetired, renamed, removed");
    await request("PUT", `/api/charge-codes/${kc}`, { retired: true }, token);
    const retiredNew = await line({ type: "BUY", chargeCode: kn, amount: 5 });
    assert("a retired code takes no new line", retiredNew.status === 400 && /inactive/.test(retiredNew.body?.error || ""), JSON.stringify(retiredNew.body));
    const linesS = list((await request("GET", `/api/shipments/${S}/cost-lines`, null, token)).body);
    assert("…its existing line stays valid (not flagged)", !linesS.find(l => l.id === kLine.body.id)?.chargeOffList);
    assert("renaming a code whose name lines carry: 409", (await request("PUT", `/api/charge-codes/${kc}`, { name: `Renamed ${rand}` }, token)).status === 409);
    assert("removing a code in use: 409 (retire it instead)", (await request("DELETE", `/api/charge-codes/${kc}`, null, token)).status === 409);
    const unretired = await request("PUT", `/api/charge-codes/${kc}`, { retired: false }, token);
    assert("…and back in use", unretired.status === 200 && unretired.body.retired === false && unretired.body.lines >= 1, JSON.stringify(unretired.body));
    const spare = await request("POST", "/api/charge-codes", { code: `R${rand}`, name: `Removable ${rand}` }, token);
    assert("a code nothing names can be removed", spare.status === 201 && (await request("DELETE", `/api/charge-codes/R${rand}`, null, token)).status === 200);

    console.log("\nSwitched on and off (2026-12-21): `active`, and Other stays on");
    const offK = await request("PUT", `/api/charge-codes/${kc}`, { active: false }, token);
    assert("active: false switches it off (the list says so)", offK.status === 200 && offK.body.active === false && offK.body.retired === true && !!offK.body.retiredAt, JSON.stringify(offK.body));
    const onK = await request("PUT", `/api/charge-codes/${kc}`, { active: true }, token);
    assert("active: true switches it on again", onK.status === 200 && onK.body.active === true && !onK.body.retiredAt, JSON.stringify(onK.body));
    const listed = list((await request("GET", "/api/charge-codes", null, token)).body);
    const otherRow = listed.find(r => r.code === "OTH") || listed.find(r => r.name === "Other");
    assert("Other is on the list, active", !!otherRow && otherRow.active === true, JSON.stringify(otherRow));
    const otherOff = await request("PUT", `/api/charge-codes/${otherRow.code}`, { active: false }, token);
    assert("Other can't be switched off (409)", otherOff.status === 409 && /Other stays active/.test(otherOff.body?.error || ""), JSON.stringify(otherOff.body));
    const otherRetired = await request("PUT", `/api/charge-codes/${otherRow.code}`, { retired: true }, token);
    assert("…by the old `retired` either", otherRetired.status === 409, JSON.stringify(otherRetired.body));
    const otherDel = await request("DELETE", `/api/charge-codes/${otherRow.code}`, null, token);
    assert("…nor removed", otherDel.status === 409 && /Other stays active/.test(otherDel.body?.error || ""), JSON.stringify(otherDel.body));
    assert("…and it is still active", list((await request("GET", "/api/charge-codes", null, token)).body).find(r => r.code === otherRow.code)?.active === true);

    console.log("\nLegacy lines (a QA import of a shipment whose charges were named before the list)");
    const O = await newShipment();
    const add = async body => (await request("POST", `/api/shipments/${O}/cost-lines`, { currency: "USD", exchangeRate: 1, ...body }, token)).body;
    const oOf = await add({ type: "SELL", chargeCode: "Ocean Freight", amount: 1450 });
    const oThc = await add({ type: "BUY", chargeCode: "Origin THC", amount: 300 });
    const oDoc = await add({ type: "SELL", chargeCode: "Documentation Fee", amount: 75 });
    const oCus = await add({ type: "BUY", chargeCode: "Customs", amount: 120 });
    const gen = await request("POST", `/api/shipments/${O}/documents/generate`, { html: "<html><body><h1>Freight Invoice</h1></body></html>",
      filename: `FR01-${O}-2026-12-09.html`, docType: "FR01", responsibleParty: shipper.companyName, sourceCostLineIds: [oOf.id] }, token);
    const conf = await request("PATCH", `/api/shipments/${O}/documents/${gen.body?.id}`, { status: "confirmed" }, token);
    assert("(setup) the ocean freight invoiced and confirmed", gen.status < 300 && conf.status === 200, `${gen.status} ${JSON.stringify(gen.body).slice(0, 200)} ${conf.status}`);
    const file = (await request("POST", `/api/shipments/${O}/qa-export`, { whatWentWrong: "Charges named before the Charge Codes list", steps: "1. Open Cost Entry" }, token)).body;
    const rows = file?.sections?.shipment_cost_lines || [];
    const rename = (id, name, extra = {}) => { const r = rows.find(x => x.id === id); if (r) Object.assign(r, { charge_code: name, ...extra }); return !!r; };
    const renamed = rename(oOf.id, "OFR") && rename(oThc.id, "THC") && rename(oDoc.id, "Storage")
      && rename(oCus.id, "DOC", { status: "posted", posted_at: "2020-01-15T10:00:00.000Z", posted_by: "QA", gl_exported_at: null, gl_export_batch_id: null });
    const imp = await request("POST", "/api/shipment-import", { file }, token);
    const N = imp.body?.shipmentId;
    assert("(setup) imported with four charges named before the list", renamed && imp.status === 201 && /^SHP-/.test(N || ""), `${imp.status} ${JSON.stringify(imp.body).slice(0, 300)}`);
    const linesN = list((await request("GET", `/api/shipments/${N}/cost-lines`, null, token)).body);
    const by = name => linesN.find(l => l.chargeCode === name);
    const L1 = by("OFR"), L2 = by("THC"), L3 = by("Storage"), L4 = by("DOC");
    assert("Cost Entry flags the four, each with what the list suggests", [L1, L2, L3, L4].every(l => l?.chargeOffList)
      && L1.chargeSuggest === "Ocean Freight" && L2.chargeSuggest === "Origin THC" && !L3.chargeSuggest && L4.chargeSuggest === "Documentation Fee",
      JSON.stringify(linesN.map(l => [l.chargeCode, l.chargeOffList, l.chargeSuggest])));
    const check = (await request("GET", `/api/shipments/${N}/check`, null, token)).body;
    const probs = (check?.problems || []).filter(p => p.rule === "charge-off-list");
    const probBuy = probs.find(p => p.page === "Cost Entry"), probSell = probs.find(p => p.page === "Invoice Entry");
    assert("the shipment's check says it per page, naming them: the buy lines on Cost Entry, the sell lines on Invoice Entry", probs.length === 2
      && probBuy?.field === "costLines" && probBuy.lineIds?.length === 2 && /2 charges need a name from the Charge Codes list \((THC, DOC|DOC, THC)\)/.test(probBuy.message)
      && probSell?.field === "invoiceLines" && probSell.lineIds?.length === 2 && /\((OFR, Storage|Storage, OFR)\)/.test(probSell.message), JSON.stringify(probs));
    const report = (await request("GET", "/api/charge-codes/names-to-correct", null, token)).body;
    const rOf = report?.names?.find(n => n.name === "OFR"), rDoc = report?.names?.find(n => n.name === "DOC"), rSto = report?.names?.find(n => n.name === "Storage");
    assert("Names to correct: OFR on an invoice, DOC posted, Storage unknown", rOf?.onInvoice >= 1 && rOf.kind === "alias" && rDoc?.posted >= 1 && rDoc.kind === "code"
      && rSto?.kind === "unknown" && /add it, or pick Other/.test(rSto.text), JSON.stringify([rOf, rDoc, rSto]));
    const where = (await request("GET", `/api/charge-codes/names-to-correct/shipments?name=Storage`, null, token)).body;
    assert("…and Storage's row lists the shipment", list(where).some(s => s.id === N && s.lines === 1), JSON.stringify(where));
    assert("an operator sees the report", (await request("GET", "/api/charge-codes/names-to-correct", null, opToken)).status === 200);

    console.log("\nWhat a flagged line can't do (answer 1)");
    const post2 = await request("PATCH", `/api/shipments/${N}/cost-lines/${L2.id}/post`, {}, token);
    assert("post: refused, naming it", post2.status === 409 && post2.body?.code === "CHARGE_NOT_ON_LIST" && /THC isn't on the Charge Codes list/.test(post2.body.error), JSON.stringify(post2.body));
    const okN = (await request("POST", `/api/shipments/${N}/cost-lines`, { type: "BUY", chargeCode: "Haulage", currency: "USD", amount: 210, exchangeRate: 1 }, token)).body;
    const batch = await request("POST", `/api/shipments/${N}/cost-lines/post-batch`, { ids: [L2.id, okN.id] }, token);
    assert("batch post: the listed one posts, the flagged one is left and said", batch.status === 200 && list(batch.body).map(l => l.id).join() === okN.id
      && /THC/.test(decodeURIComponent(batch.headers.get("x-charge-not-on-list") || "")), `${batch.status} ${JSON.stringify(batch.body).slice(0, 120)}`);
    const adj = await request("POST", `/api/shipments/${N}/cost-lines/${L4.id}/adjust`, { amount: 10 }, token);
    assert("adjust a posted DOC: refused", adj.status === 409 && adj.body?.code === "CHARGE_NOT_ON_LIST", JSON.stringify(adj.body));
    const inv = await request("POST", `/api/shipments/${N}/documents/generate`, { html: "<html><body>x</body></html>", filename: `FR01-${N}-x.html`, docType: "FR01",
      responsibleParty: shipper.companyName, sourceCostLineIds: [L3.id] }, token);
    assert("invoice Storage: refused", inv.status === 409 && inv.body?.code === "CHARGE_NOT_ON_LIST", JSON.stringify(inv.body));
    const docsN = list((await request("GET", `/api/shipments/${N}/documents`, null, token)).body);
    const fr01 = docsN.find(d => (d.docType || d.doc_type) === "FR01" && d.status === "confirmed");
    const rev = await request("POST", `/api/shipments/${N}/documents/${fr01?.id}/reverse`, { reason: "test" }, token);
    assert("reverse the imported invoice while its OFR line is flagged: refused", !!fr01 && rev.status === 409 && rev.body?.code === "CHARGE_NOT_ON_LIST", `${fr01?.id} ${JSON.stringify(rev.body)}`);
    const el = (await request("GET", `/api/customer-statements/eligible-lines?${new URLSearchParams({ customerId: shipper.id, dateFrom: "2000-01-01", dateTo: "2100-01-01", withHeld: "1" })}`, null, token)).body;
    assert("statements: Storage isn't offered, it's listed as needing a name", !(el?.lines || []).some(l => l.id === L3.id) && (el?.needName || []).some(l => l.id === L3.id),
      JSON.stringify({ lines: (el?.lines || []).length, needName: el?.needName }).slice(0, 300));
    const editKeep = await request("PUT", `/api/shipments/${N}/cost-lines/${L2.id}`, { type: "BUY", chargeCode: "THC", currency: "USD", amount: 310 }, token);
    assert("editing the flagged line without picking a name: refused", editKeep.status === 400 && editKeep.body?.suggest === "Origin THC", JSON.stringify(editKeep.body));
    const gl1 = await request("POST", "/api/gl-export/run", { dateFrom: "2020-01-15", dateTo: "2020-01-15" }, token);
    assert("the GL export holds the posted DOC back and says so", gl1.status < 300 && (gl1.body?.heldBack?.lines || []).includes(L4.id) && gl1.body.heldBack.names.includes("DOC"),
      `${gl1.status} ${JSON.stringify(gl1.body?.heldBack)}`);

    console.log("\nCorrected one line at a time (answers 1 and 14 B)");
    const corr = (id, chargeCode) => request("PUT", `/api/shipments/${N}/cost-lines/${id}/charge-code`, { chargeCode }, token);
    const c1bad = await corr(L1.id, "OFR");
    assert("correcting with the alias: refused, the name to use", c1bad.status === 400 && c1bad.body?.suggest === "Ocean Freight", JSON.stringify(c1bad.body));
    const c1 = await corr(L1.id, "Ocean Freight");
    assert("OFR → Ocean Freight: only the name, the amount stays", c1.status === 200 && c1.body.chargeCode === "Ocean Freight" && Number(c1.body.amount) === 1450 && !c1.body.chargeOffList,
      JSON.stringify(c1.body).slice(0, 200));
    const fr01After = list((await request("GET", `/api/shipments/${N}/documents`, null, token)).body).find(d => d.id === fr01?.id);
    assert("…the issued invoice stays as it was", fr01After?.status === "confirmed" && fr01After.filename === fr01.filename);
    const hist = list((await request("GET", `/api/shipments/${N}/events?types=COST_LINE_CHARGE_CORRECTED`, null, token)).body);
    assert("…History keeps the old name", hist.some(e => e.oldValue === "OFR" && e.newValue === "Ocean Freight") , JSON.stringify(hist.slice(0, 2)));
    assert("a line already on the list isn't corrected here (409)", (await corr(okN.id, "Customs")).status === 409);
    const c4 = await corr(L4.id, "Documentation Fee");
    assert("the posted DOC: corrected, still posted", c4.status === 200 && c4.body.status === "posted" && c4.body.chargeCode === "Documentation Fee", JSON.stringify(c4.body).slice(0, 200));
    const c2 = await corr(L2.id, "Origin THC");
    const post2b = await request("PATCH", `/api/shipments/${N}/cost-lines/${L2.id}/post`, {}, token);
    assert("THC → Origin THC, then it posts", c2.status === 200 && post2b.status === 200, `${c2.status} ${post2b.status} ${JSON.stringify(post2b.body).slice(0, 150)}`);
    const check2 = (await request("GET", `/api/shipments/${N}/check`, null, token)).body;
    const prob2 = (check2?.problems || []).find(p => p.rule === "charge-off-list");
    assert("the check now names Storage alone, on Invoice Entry", prob2?.lineIds?.length === 1 && prob2.page === "Invoice Entry"
      && /1 charge needs a name .*\(Storage\)/.test(prob2.message) && (check2?.problems || []).filter(p => p.rule === "charge-off-list").length === 1, JSON.stringify(prob2));
    const gl2 = await request("POST", "/api/gl-export/run", { dateFrom: "2020-01-15", dateTo: "2020-01-15" }, token);
    assert("the GL export takes the corrected DOC now", gl2.status < 300 && gl2.body.rows.some(r => (r.memo || "").includes(L4.id)) && !(gl2.body.heldBack?.lines || []).includes(L4.id),
      JSON.stringify(gl2.body?.heldBack));
    const stoCode = await request("POST", "/api/charge-codes", { code: "STO", name: "Storage", group: "Warehouse" }, token);
    const linesN2 = list((await request("GET", `/api/shipments/${N}/cost-lines`, null, token)).body);
    assert("adding Storage to the list settles its line too", (stoCode.status === 201 || stoCode.status === 409) && !linesN2.find(l => l.id === L3.id)?.chargeOffList,
      `${stoCode.status} ${JSON.stringify(stoCode.body).slice(0, 120)}`);
    const check3 = (await request("GET", `/api/shipments/${N}/check`, null, token)).body;
    assert("nothing left to correct on the shipment", !(check3?.problems || []).some(p => p.rule === "charge-off-list"));

    console.log("\nA carrier's codes (answer 4 A)");
    await request("PUT", `/api/charge-codes/${kc}`, { aliases: [`KAL${rand}`, `KX${rand}`] }, token);
    const ci = await request("POST", "/api/carrier-invoices", { shipmentId: S, carrierCode: "CMDU", invoiceNumber: `CMD${rand}01`, invoiceDate: "2026-12-08", currency: "USD",
      lines: [{ serviceCode: "OF", description: "Ocean freight", amount: 1300, currency: "USD" }, { serviceCode: "MISC", description: "Misc. carrier charge", amount: 45, currency: "USD" },
        { serviceCode: `KX${rand}`, description: "A new alias", amount: 12, currency: "USD" }] }, token);
    const ciLines = ci.body?.lines || [];
    const ofLine = ciLines.find(l => l.serviceCode === "OF"), misc = ciLines.find(l => l.serviceCode === "MISC"), kx = ciLines.find(l => l.serviceCode === `KX${rand}`);
    assert("OF is Ocean Freight; MISC lands as Other and is marked unknown", ci.status === 201 && ofLine?.chargeName === "Ocean Freight" && !ofLine.codeUnknown
      && misc?.chargeName === "Other" && misc.codeUnknown === true, JSON.stringify(ciLines.map(l => [l.serviceCode, l.chargeName, l.codeUnknown])));
    assert("an alias added to the list a moment ago is known at once", kx?.chargeName === kn && !kx.codeUnknown, JSON.stringify(kx));
  } catch (e) {
    console.error("\nFatal:", e.message);
    failed++;
  } finally {
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
