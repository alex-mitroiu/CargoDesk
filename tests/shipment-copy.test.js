/**
 * Copying a shipment (C3, lib/shipment-copy.js; mockup "Charge Codes, Retries, E-mails and Copy", the user's answers 11 A
 * containers without weights, 12 A 1 to 10 copies, 13 A header + list, space not copied). A repeat order: a new shipment with
 * its own SHP number, its parties, route (no vessel or dates), terms, offices and contract, and when ticked its containers
 * (no numbers, seals or weights) and services (as Requested, with their shared stops). Never the dates, sailing, booking,
 * B/L numbers, documents, cost lines entered by hand, space or history; the contract's lines come in again.
 *
 * Usage:
 *   node tests/shipment-copy.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - NLRTM, USNYC in port_locations (the reference data)
 */

import { createRequire } from "node:module";
import { ensureOffices } from "./helpers/offices.mjs";
import { ensureContract } from "./helpers/contracts.mjs";

const { COPY_SKIP, CONTAINER_SKIP } = createRequire(import.meta.url)("../lib/shipment-copy.js");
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
const list = b => (Array.isArray(b) ? b : (b?.results ?? []));

(async () => {
  let token;
  try {
    console.log("\nWhat a copy leaves behind (pure)");
    for (const c of ["etd", "eta", "cargo_ready_date", "vessel", "voyage", "allocation_id", "space_selection", "steering_verdict", "source_quote_id", "declared_value"])
      assert(`shipments.${c} is not copied`, COPY_SKIP.includes(c));
    for (const c of ["container_number", "seal_number", "seals", "gross_weight_kg", "volume_cbm", "vgm_weight_kg", "vgm_status", "cy_cutoff"])
      assert(`containers.${c} is not copied`, CONTAINER_SKIP.has(c));

    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body?.token;
    if (!token) throw new Error("login failed");
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const contract = await ensureContract(token, { carrierCode: "CMDU", contractNumber: "CMDU-COPY-2026", pol: "NLRTM", pod: "USNYC" });
    const shipper = (await request("POST", "/api/customers", { companyName: `Van Leeuwen Meubelen ${rand} BV`, city: "Rotterdam", countryIso2: "NL" }, token)).body;
    const consignee = (await request("POST", "/api/customers", { companyName: `Hudson Home Imports ${rand} Inc`, city: "Jersey City", countryIso2: "US" }, token)).body;
    const forwarder = (await request("POST", "/api/customers", { companyName: `Rijnmond Forwarding ${rand} BV` }, token)).body;
    const get = async id => (await request("GET", `/api/shipments/${id}`, null, token)).body;
    const ctrsOf = async id => list((await request("GET", `/api/containers?shipmentId=${id}`, null, token)).body);
    const legsOf = async id => list((await request("GET", `/api/shipments/${id}/legs`, null, token)).body);
    const servicesOf = async id => list((await request("GET", `/api/shipments/${id}/services`, null, token)).body);
    const linesOf = async id => list((await request("GET", `/api/shipments/${id}/cost-lines`, null, token)).body);
    const eventsOf = async id => list((await request("GET", `/api/shipments/${id}/events?limit=100`, null, token)).body).map(e => e.eventType || e.event_type);
    let seq = 0;
    const newShipment = async (over = {}) => {
      const s = (await request("POST", "/api/shipments", { pol: "NLRTM", pod: "USNYC", carrierCode: "CMDU", status: "Active", contractType: "Central",
        contractId: contract.id, contractRef: contract.contractNumber, etd: inDays(15), eta: inDays(27), cargoReadyDate: inDays(8), incoterm: "FOB",
        commodityCode: "9999", shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName,
        principalId: shipper.id, principalName: shipper.companyName, emoOfficeId, imoOfficeId, declaredValue: 48000, ...over }, token)).body;
      if (!s?.id) throw new Error(`shipment not created: ${JSON.stringify(s)}`);
      await request("POST", `/api/shipments/${s.id}/legs`, { legType: "SEA", movementType: "SEA", pol: "NLRTM", pod: "USNYC", etd: inDays(15), eta: inDays(27),
        carrierCode: "CMDU", vessel: "CMA CGM ALEXANDER", vesselImo: "9454436", voyage: `0CP${++seq}W` }, token);
      return s.id;
    };

    // ── The order to repeat: two 40HC (one DG, with a packing list), a Pickup with its usual stops, a forwarder, an address told
    // when the carrier answers, a hand-entered charge.
    const A = await newShipment();
    const c1 = (await request("POST", "/api/containers", { shipmentId: A, containerNumber: `CMAU${rand.slice(0, 2)}10${seq}01`, sealNumber: "SL-778201", size: "40", type: "HC",
      hsCode: "940360", cargoDescription: "Wooden dining furniture, flat-packed", grossWeightKg: 12940, volumeCbm: 66, numberOfPackages: 120, packageCode: "CT",
      marksAndNumbers: "VLM / NEW YORK / 1-120" }, token)).body;
    const c2 = (await request("POST", "/api/containers", { shipmentId: A, containerNumber: `CMAU${rand.slice(0, 2)}10${seq}02`, size: "40", type: "HC",
      hsCode: "320890", cargoDescription: "Furniture lacquer", grossWeightKg: 11850, volumeCbm: 64.5, numberOfPackages: 80, packageCode: "DR",
      isDg: true, dgClass: "3", dgUnNumber: "1263", dgProperShippingName: "PAINT", dgDetails: { netWeightKg: 9800, packingGroup: 3 } }, token)).body;
    const pkParent = (await request("POST", `/api/shipments/${A}/containers/${c1.id}/packages`, { description: "Dining sets", quantity: 20, hsCode: "940360", unitValue: 1200, currency: "EUR" }, token)).body;
    await request("POST", `/api/shipments/${A}/containers/${c1.id}/packages`, { parentId: pkParent?.id, description: "Oak table tops", quantity: 20, hsCode: "940360" }, token);
    const svc = (await request("POST", `/api/shipments/${A}/services`, { side: "Export", serviceType: "Pickup", vendorName: "Rijnmond Trucking BV", requestedDate: inDays(9) }, token)).body;
    const usual = await request("POST", `/api/shipments/${A}/services/${svc.id}/haulage-stops/usual`, {}, token);
    await request("POST", `/api/shipments/${A}/parties`, { role: "Forwarder", customerId: forwarder.id, customerName: forwarder.companyName }, token);
    await request("POST", `/api/shipments/${A}/notify-recipients`, { email: "bookings@vanleeuwen-meubelen.example", name: "Van Leeuwen bookings" }, token);
    await request("POST", `/api/shipments/${A}/cost-lines`, { type: "BUY", chargeCode: "Customs", amount: 95, currency: "EUR", notes: "hand-entered" }, token);
    const before = await linesOf(A);
    const planA = (await request("GET", `/api/shipments/${A}/services/${svc.id}/haulage-plan`, null, token)).body;
    const sharedStops = (planA?.stops || []).filter(s => !s.containerId).length;
    assert("the order: 2 containers, a Pickup with stops, a hand-entered line", (await ctrsOf(A)).length === 2 && usual.status < 300 && sharedStops > 0
      && before.some(l => l.notes === "hand-entered"), `${usual.status} stops ${sharedStops}`);

    console.log("\nWhat the dialog shows (GET …/copy)");
    const opt = await request("GET", `/api/shipments/${A}/copy`, null, token);
    const g = Object.fromEntries((opt.body?.groups || []).map(x => [x.key, x]));
    assert("seven groups in the mockup's order", (opt.body?.groups || []).map(x => x.key).join() === "parties,route,contract,containers,terms,offices,services", JSON.stringify(Object.keys(g)));
    assert("what every shipment needs is locked: parties, route, contract, terms, offices", ["parties", "route", "contract", "terms", "offices"].every(k => g[k]?.locked)
      && !g.containers.locked && !g.services.locked);
    assert("parties name the shipper, consignee, forwarder and the address told", /Van Leeuwen/.test(g.parties.summary) && /Forwarder Rijnmond/.test(g.parties.summary)
      && /address told when the carrier answers/.test(g.parties.summary), g.parties.summary);
    assert("containers: 2 × 40HC, without numbers, seals or weights", /2 × 40HC/.test(g.containers.summary) && /no container numbers, seals or weights/.test(g.containers.summary), g.containers.summary);
    assert("the contract covers it", g.contract.on && !g.contract.warn && g.contract.summary.includes("CMDU-COPY-2026"), g.contract.summary);
    assert("services: the Pickup with its vendor", /Export Pickup \(Rijnmond Trucking BV\)/.test(g.services.summary), g.services.summary);
    assert("1 to 10 copies", opt.body?.maxCopies === 10);

    console.log("\nOne copy, everything ticked");
    const one = await request("POST", `/api/shipments/${A}/copy`, { copies: 1 }, token);
    const B = one.body?.ids?.[0];
    assert("201 with the new id, the first shipment enriched", one.status === 201 && one.body.ids.length === 1 && B !== A && one.body.shipment?.id === B, `${one.status} ${JSON.stringify(one.body).slice(0, 200)}`);
    const a = await get(A), b = await get(B);
    assert("Active, the same parties, terms, offices, carrier and contract", b.status === "Active" && b.shipperId === a.shipperId && b.consigneeId === a.consigneeId
      && b.principalId === a.principalId && b.incoterm === "FOB" && b.commodityCode === "9999" && b.emoOfficeId === a.emoOfficeId && b.imoOfficeId === a.imoOfficeId
      && b.carrierCode === "CMDU" && b.contractId === a.contractId, JSON.stringify({ status: b.status, contractId: b.contractId }));
    assert("no dates, sailing, booking or B/L number, no declared value", !b.etd && !b.eta && !b.cargoReadyDate && !b.vessel && !b.voyage && !b.bookingRef && !b.blNumber
      && (b.declaredValue == null || b.declaredValue === ""), JSON.stringify({ etd: b.etd, vessel: b.vessel, declaredValue: b.declaredValue }));
    assert("no space configuration", !b.allocationId);
    const legsB = await legsOf(B);
    assert("the route: the sea leg without vessel, voyage or dates", legsB.length === 1 && legsB[0].pol === "NLRTM" && legsB[0].pod === "USNYC" && legsB[0].carrierCode === "CMDU"
      && !legsB[0].vessel && !legsB[0].voyage && !legsB[0].etd && !legsB[0].eta, JSON.stringify(legsB[0]));
    const ctrsB = await ctrsOf(B);
    const ctrB1 = ctrsB.find(c => c.hsCode === "940360"), ctrB2 = ctrsB.find(c => c.hsCode === "320890");
    assert("both containers, without numbers, seals or weights", ctrsB.length === 2 && ctrsB.every(c => !c.containerNumber && !c.sealNumber && c.grossWeightKg == null && c.volumeCbm == null),
      JSON.stringify(ctrsB.map(c => [c.containerNumber, c.sealNumber, c.grossWeightKg])));
    assert("their cargo: description, HS code, packages, marks", ctrB1?.cargoDescription === "Wooden dining furniture, flat-packed" && ctrB1.numberOfPackages === 120
      && ctrB1.packageCode === "CT" && ctrB1.marksAndNumbers === "VLM / NEW YORK / 1-120", JSON.stringify(ctrB1));
    assert("the DG container keeps its class and UN number, not its net weight", ctrB2?.isDg && ctrB2.dgClass === "3" && ctrB2.dgUnNumber === "1263"
      && ctrB2.dgDetails?.packingGroup === 3 && ctrB2.dgDetails?.netWeightKg == null, JSON.stringify(ctrB2?.dgDetails));
    assert("VGM starts again", ctrsB.every(c => (c.vgmStatus || "Pending") === "Pending" && c.vgmWeightKg == null));
    const packsB = list((await request("GET", `/api/shipments/${B}/containers/${ctrB1?.id}/packages`, null, token)).body);
    const parentB = packsB.find(p => p.description === "Dining sets"), childB = packsB.find(p => p.description === "Oak table tops");
    assert("the packing list, the child under the copied parent", parentB && childB && childB.parentId === parentB.id && parentB.containerId === ctrB1?.id
      && parentB.unitValue === 1200, JSON.stringify(packsB).slice(0, 300));
    const svcB = await servicesOf(B);
    assert("the Pickup as Requested, the vendor kept, no dates", svcB.length === 1 && svcB[0].serviceType === "Pickup" && svcB[0].status === "Requested"
      && svcB[0].vendorName === "Rijnmond Trucking BV" && !svcB[0].requestedDate, JSON.stringify(svcB[0]));
    const planB = (await request("GET", `/api/shipments/${B}/services/${svcB[0]?.id}/haulage-plan`, null, token)).body;
    assert("its shared stops, as many as on the original", (planB?.stops || []).filter(s => !s.containerId).length === sharedStops, `${(planB?.stops || []).length} vs ${sharedStops}`);
    const partiesB = list((await request("GET", `/api/shipments/${B}/parties`, null, token)).body);
    assert("the forwarder", partiesB.some(p => p.role === "Forwarder" && p.customerId === forwarder.id), JSON.stringify(partiesB));
    const toldB = (await request("GET", `/api/shipments/${B}/notify-recipients`, null, token)).body;
    assert("the address told when the carrier answers", toldB?.recipients?.length === 1 && toldB.recipients[0].email === "bookings@vanleeuwen-meubelen.example");
    const linesB = await linesOf(B);
    assert("the contract's lines come in again; the hand-entered one stays behind", !linesB.some(l => l.notes === "hand-entered")
      && linesB.every(l => !l.source || ["contract", "principal_default"].includes(l.source)), JSON.stringify(linesB.map(l => [l.chargeCode, l.source])));
    const cb = await request("GET", `/api/shipments/${B}/carrier-booking`, null, token);
    assert("no carrier booking", cb.status === 404 || !cb.body || !cb.body.status || cb.body.status === "Created", `${cb.status} ${cb.body?.status}`);
    const docsB = list((await request("GET", `/api/shipments/${B}/documents`, null, token)).body);
    assert("no documents", docsB.length === 0);
    assert("History: SHIPMENT_CREATED on the copy, SHIPMENT_COPIED on the original", (await eventsOf(B)).includes("SHIPMENT_CREATED") && (await eventsOf(A)).includes("SHIPMENT_COPIED"));
    const histB = list((await request("GET", `/api/shipments/${B}/events?limit=100`, null, token)).body).find(e => (e.eventType || e.event_type) === "SHIPMENT_CREATED");
    assert("… which says it is a copy of the original", /"source":"copy"/.test(JSON.stringify(histB?.meta || "")) && JSON.stringify(histB?.meta || "").includes(A), JSON.stringify(histB?.meta));
    assert("the original is unchanged", (await ctrsOf(A)).length === 2 && (await get(A)).etd === a.etd && (await linesOf(A)).length === before.length);

    console.log("\nThree copies, without containers or services");
    const three = await request("POST", `/api/shipments/${A}/copy`, { copies: 3, containers: false, services: false }, token);
    assert("201, three new ids", three.status === 201 && three.body.ids.length === 3 && new Set(three.body.ids).size === 3 && !three.body.ids.includes(A), JSON.stringify(three.body?.ids));
    let empty = true;
    for (const id of three.body?.ids || []) if ((await ctrsOf(id)).length || (await servicesOf(id)).length) empty = false;
    assert("none has containers or services", empty);

    console.log("\nRefused");
    for (const [copies, why] of [[0, "zero"], [11, "eleven"], [2.5, "a fraction"], ["x", "not a number"]]) {
      const r = await request("POST", `/api/shipments/${A}/copy`, { copies }, token);
      assert(`copies ${why}: 400`, r.status === 400, `${r.status}`);
    }
    const none = await request("POST", "/api/shipments/SHP-NOPE00/copy", {}, token);
    assert("an unknown shipment: 404", none.status === 404, `${none.status}`);

    console.log("\nA contract that has ended is copied; the dialog says so");
    const old = await ensureContract(token, { carrierCode: "CMDU", contractNumber: `CMDU-COPY-OLD-${rand}`, pol: "NLRTM", pod: "USNYC" });
    const C = await newShipment({ contractId: old.id, contractRef: old.contractNumber });
    await request("PUT", `/api/contracts/${old.id}`, { contractNumber: old.contractNumber, carrierCode: "CMDU", status: "Active", validFrom: "2026-01-01", validTo: inDays(-1) }, token);
    const optC = await request("GET", `/api/shipments/${C}/copy`, null, token);
    const gc = (optC.body?.groups || []).find(x => x.key === "contract");
    assert("the contract line warns: ended, Contracts & Schedules asks for another", gc?.warn && /ended on/.test(gc.summary) && /asks for another/.test(gc.summary), gc?.summary);
    const copyC = await request("POST", `/api/shipments/${C}/copy`, {}, token);
    assert("the copy is made on it all the same", copyC.status === 201 && (await get(copyC.body.ids[0])).contractId === old.id, `${copyC.status}`);
    const gn = (optC.body?.groups || []).find(x => x.key === "containers");
    assert("no containers: the box can't be ticked", gn && gn.available === false && /None on this shipment/.test(gn.summary));

    console.log("\nA Completed shipment can be copied; it stays locked otherwise");
    const D = await newShipment();
    const done = await request("PUT", `/api/shipments/${D}`, { status: "Completed" }, token);
    const copyD = await request("POST", `/api/shipments/${D}/copy`, {}, token);
    const splitD = await request("POST", `/api/shipments/${D}/split`, { containerIds: [], sailing: "later" }, token);
    assert("Completed (setup)", done.status === 200, `${done.status} ${JSON.stringify(done.body).slice(0, 200)}`);
    assert("its copy is made (201) and is Active", copyD.status === 201 && (await get(copyD.body.ids[0])).status === "Active", `${copyD.status}`);
    assert("other writes are still refused (SHIPMENT_LOCKED)", splitD.status === 409 && splitD.body?.code === "SHIPMENT_LOCKED", `${splitD.status} ${splitD.body?.code}`);

    console.log("\nA split part's copy is not a part");
    const E = await newShipment();
    for (let i = 0; i < 2; i++) await request("POST", "/api/containers", { shipmentId: E, containerNumber: `CMAU${rand.slice(0, 2)}2${seq}${i}0`, size: "40", type: "HC",
      hsCode: "940360", cargoDescription: "Wooden dining furniture", grossWeightKg: 12000, volumeCbm: 66, numberOfPackages: 120, packageCode: "CT" }, token);
    const ctrE = await ctrsOf(E);
    const sp = await request("POST", `/api/shipments/${E}/split`, { containerIds: [ctrE[1].id], sailing: "later" }, token);
    const copyP = await request("POST", `/api/shipments/${sp.body?.partId}/copy`, {}, token);
    const p = copyP.status === 201 ? await get(copyP.body.ids[0]) : null;
    assert("the copy of part 2 has no split link", sp.status === 201 && copyP.status === 201 && !p.splitFrom && !p.splitPart, `${sp.status} ${copyP.status} ${p?.splitFrom}`);

    console.log("\nA shipment that breaks the rules isn't copied");
    // Its export office is switched off (the test's own office, ZZ: ensureOffices never picks it).
    const made = await request("POST", "/api/offices", { unlocode: "ZZCPY", countryCode: "ZZ", department: "SE", name: "Copy Test Export Office" }, token);
    const zz = made.status === 201 ? made.body.id : list((await request("GET", "/api/offices", null, token)).body).find(o => o.code === "ZZ-ZZCPY-SE")?.id;
    await request("PUT", `/api/offices/${zz}`, { isActive: true }, token);
    const F = await newShipment({ emoOfficeId: zz });
    await request("PUT", `/api/offices/${zz}`, { isActive: false }, token);
    const copyF = await request("POST", `/api/shipments/${F}/copy`, {}, token);
    assert("400 VALIDATION: fix it first", copyF.status === 400 && copyF.body?.code === "VALIDATION" && /Fix SHP-\S+ first/.test(copyF.body?.error || ""), `${copyF.status} ${copyF.body?.error}`);
  } catch (e) {
    console.error("\nFatal:", e.message);
    failed++;
  } finally {
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
