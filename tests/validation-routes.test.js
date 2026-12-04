/**
 * A shipment's route and its saved sailings on every path (validation phase 2c, TKT-VP6HMB, epic TKT-H2C02L;
 * lib/route-rules.js, lib/validation/schedule.js).
 *
 * Usage:
 *   node tests/validation-routes.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *
 * On the server since phase 2c: the legs meet (L3, the browser's handover rule), a SEA leg naming a vessel or voyage names
 * its carrier (L1), and a saved sailing's ETA is not before its ETD (L4). Every leg save, delete included, is judged by
 * the user's save rule (2026-12-04): refused when it adds a problem, or when the route already had problems and the save
 * fixes none. The broken route below comes from the QA import (a faithful copy, exempt), as an older route would be.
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
const refused = (r, kind) => r.status === 400 && r.body?.code === "ROUTE_RULES" && (r.body.problems || []).some(m =>
  kind === "handover" ? /ends at .*, but .* starts at/.test(m) : kind === "carrier" ? /has a vessel or voyage but no carrier/.test(m) : true);

(async () => {
  let token;
  const shipments = [], templates = [];
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    const { emoOfficeId, imoOfficeId } = await ensureOffices(token);
    const customer = async (companyName, address1, postalCode, city, countryIso2) =>
      (await request("POST", "/api/customers", { companyName, address1, postalCode, city, countryIso2 }, token)).body;
    const shipper = await customer(`Rijnmond Kantoormeubelen ${rand} BV`, "Waalhaven Zuidzijde 21", "3089 JH", "Rotterdam", "NL");
    const consignee = await customer(`Empire Office Supply ${rand} Inc`, "1 Port Jersey Blvd", "07305", "Jersey City", "US");
    const newShipment = async () => {
      const r = await request("POST", "/api/shipments", { pol: "NLRTM", pod: "USNYC", carrierCode: "MAEU", status: "Active", contractType: "SPOT",
        contractRef: `SPOT-RTE-${rand}`, etd: inDays(20), eta: inDays(34), cargoReadyDate: inDays(15), incoterm: "FOB", commodityCode: "9999",
        shipperId: shipper.id, shipperName: shipper.companyName, consigneeId: consignee.id, consigneeName: consignee.companyName, emoOfficeId, imoOfficeId }, token);
      if (r.status !== 201) throw new Error(`scratch shipment not created: ${JSON.stringify(r.body).slice(0, 300)}`);
      shipments.push(r.body.id);
      return r.body.id;
    };
    const sea = (pol, pod, extra = {}) => ({ legType: "SEA", movementType: "SEA", pol, pod, etd: inDays(20), eta: inDays(34), carrierCode: "MAEU",
      vessel: "MAERSK KENSINGTON", voyage: `${rand.slice(0, 3)}W`, ...extra });
    const pickUp = (pol, pod) => ({ legType: "Pick-up", movementType: "Carrier's Haulage", movementBy: "Truck", pol, polLocType: "Door", pod, podLocType: "Terminal",
      etd: inDays(18), eta: inDays(19) });

    console.log("A sea leg naming a vessel or voyage names its carrier (L1)");
    const A = await newShipment();
    const noCarrier = await request("POST", `/api/shipments/${A}/legs`, sea("NLRTM", "USNYC", { carrierCode: "" }), token);
    assert("a SEA leg with a vessel and no carrier: 400 ROUTE_RULES", refused(noCarrier, "carrier"), JSON.stringify(noCarrier.body).slice(0, 300));
    const withCarrier = await request("POST", `/api/shipments/${A}/legs`, sea("NLRTM", "USNYC"), token);
    assert("…with its carrier: 201", withCarrier.status === 201, JSON.stringify(withCarrier.body).slice(0, 200));
    const blanked = await request("PUT", `/api/shipments/${A}/legs/${withCarrier.body.id}`, { ...sea("NLRTM", "USNYC"), carrierCode: "" }, token);
    assert("blanking that carrier on the leg: 400", refused(blanked, "carrier"), JSON.stringify(blanked.body).slice(0, 200));
    const noVessel = await request("PUT", `/api/shipments/${A}/legs/${withCarrier.body.id}`, { ...sea("NLRTM", "USNYC"), carrierCode: "", vessel: "", voyage: "" }, token);
    assert("…but a SEA leg with no vessel or voyage may have no carrier yet: 200", noVessel.status === 200, JSON.stringify(noVessel.body).slice(0, 200));
    const restored = await request("PUT", `/api/shipments/${A}/legs/${withCarrier.body.id}`, sea("NLRTM", "USNYC"), token);
    assert("…and back with its vessel and carrier: 200", restored.status === 200, JSON.stringify(restored.body).slice(0, 200));

    console.log("\nThe legs meet (L3)");
    const gap = await request("POST", `/api/shipments/${A}/legs`, { ...pickUp("DEBER", "NLAMS"), legOrder: 0 }, token);
    assert("a pick-up ending at NLAMS before a sea leg from NLRTM: 400, naming both ends", refused(gap, "handover") && /NLAMS Terminal/.test(gap.body.error)
      && /NLRTM Terminal/.test(gap.body.error), JSON.stringify(gap.body).slice(0, 300));
    const meets = await request("POST", `/api/shipments/${A}/legs`, { ...pickUp("DEBER", "NLRTM"), legOrder: 0 }, token);
    assert("…ending at NLRTM: 201", meets.status === 201, JSON.stringify(meets.body).slice(0, 200));
    const legsA = (await request("GET", `/api/shipments/${A}/legs`, null, token)).body;
    const whole = await request("PUT", `/api/shipments/${A}/legs`, { legs: legsA.map(l => l.legType === "SEA" ? { ...l, pol: "BEANR" } : l) }, token);
    assert("saving the whole route with the sea leg moved to BEANR: 400 (the pick-up still ends at NLRTM)", refused(whole, "handover"), JSON.stringify(whole.body).slice(0, 300));
    const wholeOk = await request("PUT", `/api/shipments/${A}/legs`, { legs: legsA }, token);
    assert("…unchanged: 200", wholeOk.status === 200, JSON.stringify(wholeOk.body).slice(0, 200));

    console.log("\nDeleting a leg is judged too");
    const B = await newShipment();
    const routeB = await request("PUT", `/api/shipments/${B}/legs`, { legs: [pickUp("DEBER", "NLRTM"), sea("NLRTM", "SGSIN"), sea("SGSIN", "USNYC", { etd: inDays(36), eta: inDays(50) })] }, token);
    assert("a three-leg route saves (pick-up, two sea legs via SGSIN)", routeB.status === 200 && routeB.body.length === 3, JSON.stringify(routeB.body).slice(0, 200));
    const middle = routeB.body[1].id, last = routeB.body[2].id;
    const delMiddle = await request("DELETE", `/api/shipments/${B}/legs/${middle}`, null, token);
    assert("deleting the middle leg would leave NLRTM → SGSIN unbridged: 400", refused(delMiddle, "handover"), JSON.stringify(delMiddle.body).slice(0, 300));
    assert("…and it's still there", (await request("GET", `/api/shipments/${B}/legs`, null, token)).body.length === 3);
    const delLast = await request("DELETE", `/api/shipments/${B}/legs/${last}`, null, token);
    assert("deleting the last leg: 200", delLast.status === 200, JSON.stringify(delLast.body).slice(0, 200));

    console.log("\nA fix always goes through (an older route with two gaps, from the QA import)");
    const file = (await request("POST", `/api/shipments/${A}/qa-export`, { whatWentWrong: "Validation test: a route with gaps.", steps: "1. Open it" }, token)).body;
    const legsKey = Object.keys(file.sections || {}).find(k => /legs/.test(k));
    const rows = file.sections[legsKey].sort((x, y) => x.leg_order - y.leg_order);
    // Pick-up DEBER → NLRTM, then the sea leg from NLRTM: make the sea leg start at BEANR (gap 1) and add a third leg from
    // SGSIN (gap 2: the sea leg ends at USNYC).
    rows[1].pol = "BEANR";
    rows.push({ ...rows[1], id: `${rows[1].id}X`, leg_order: 2, pol: "SGSIN", pod: "USLAX", etd: inDays(36), eta: inDays(50) });
    const imported = await request("POST", "/api/shipment-import", { file }, token);
    const C = imported.body?.shipmentId;
    if (C) shipments.push(C);
    assert("the copy keeps its two gaps (exempt on purpose)", imported.status === 201 && !!C, JSON.stringify(imported.body).slice(0, 300));
    if (C) {
      const legsC = (await request("GET", `/api/shipments/${C}/legs`, null, token)).body;
      assert("…three legs", legsC.length === 3, JSON.stringify(legsC.map(l => [l.pol, l.pod])));
      const seaC = legsC[1];
      const unrelated = await request("PUT", `/api/shipments/${C}/legs/${seaC.id}`, { ...seaC, voyage: "999W" }, token);
      assert("an edit that fixes neither gap: 400, the route has problems to fix first", unrelated.status === 400
        && /problems to fix first \(a save that fixes one goes through\)/.test(unrelated.body?.error || ""), JSON.stringify(unrelated.body).slice(0, 300));
      const fixOne = await request("PUT", `/api/shipments/${C}/legs/${seaC.id}`, { ...seaC, pol: "NLRTM" }, token);
      assert("mending the first gap alone (the sea leg from NLRTM again): 200, though the second gap remains", fixOne.status === 200, JSON.stringify(fixOne.body).slice(0, 300));
      const fixTwo = await request("PUT", `/api/shipments/${C}/legs/${legsC[2].id}`, { ...legsC[2], pol: "USNYC" }, token);
      assert("mending the second: 200", fixTwo.status === 200, JSON.stringify(fixTwo.body).slice(0, 300));
      const free = await request("PUT", `/api/shipments/${C}/legs/${seaC.id}`, { ...seaC, pol: "NLRTM", voyage: "999W" }, token);
      assert("now any edit saves", free.status === 200, JSON.stringify(free.body).slice(0, 200));
    }

    console.log("\nA saved sailing's ETA is not before its ETD (L4)");
    const sailing = (etd, eta, legs) => request("POST", `/api/shipments/${A}/schedules`, { carrier: "MAEU", vesselName: "MAERSK KENSINGTON", voyageNumber: "448W",
      pol: "NLRTM", pod: "USNYC", etd, eta, transitDays: 14, ...(legs && { legs }) }, token);
    const backward = await sailing(inDays(30), inDays(25));
    assert("a sailing arriving before it departs: 400 VALIDATION", backward.status === 400 && backward.body?.code === "VALIDATION"
      && backward.body.problems[0].rule === "eta-before-etd", JSON.stringify(backward.body).slice(0, 300));
    const badLeg = await sailing(inDays(20), inDays(40), [{ pol: "NLRTM", pod: "SGSIN", etd: inDays(20), eta: inDays(19) }, { pol: "SGSIN", pod: "USNYC", etd: inDays(28), eta: inDays(40) }]);
    assert("…or one of its legs: 400 naming leg 1", badLeg.status === 400 && /Leg 1: the ETA/.test(badLeg.body?.error || ""), JSON.stringify(badLeg.body).slice(0, 300));
    const good = await sailing(inDays(20), inDays(34));
    assert("a sailing in order: 201", good.status === 201, JSON.stringify(good.body).slice(0, 200));
    if (good.body?.id) {
      const edit = await request("PUT", `/api/shipments/${A}/schedules/${good.body.id}`, { eta: inDays(10) }, token);
      assert("editing its ETA to before its ETD: 400", edit.status === 400 && edit.body?.code === "VALIDATION", JSON.stringify(edit.body).slice(0, 200));
      // The edit moves the sea legs too, so the route's rules run (pre-release audit 2026-12-04, A1): A's pick-up arrives
      // at NLRTM on day 19, so a sailing moved to leave on day 17 would leave before the container is there.
      const routeA = (await request("GET", `/api/shipments/${A}/legs`, null, token)).body || [];
      const pkuA = routeA.find(l => l.legType === "Pick-up");
      if (pkuA) {
        const early = await request("PUT", `/api/shipments/${A}/schedules/${good.body.id}`, { etd: inDays(17), eta: inDays(31) }, token);
        assert("editing the sailing to leave before the pick-up arrives: 400 ROUTE_RULES", early.status === 400 && early.body?.code === "ROUTE_RULES",
          JSON.stringify(early.body).slice(0, 300));
        const later = await request("PUT", `/api/shipments/${A}/schedules/${good.body.id}`, { etd: inDays(21), eta: inDays(35) }, token);
        assert("…a day later than planned: 200", later.status === 200, JSON.stringify(later.body).slice(0, 200));
      } else console.log(`  - sailing-to-route case skipped: A has no pick-up (${routeA.map(l => l.legType).join(", ")})`);
    }
    const template = await request("POST", "/api/schedules", { carrier: "MAEU", vesselName: "MAERSK KENSINGTON", voyageNumber: "448W", pol: "NLRTM", pod: "USNYC",
      etd: inDays(30), eta: inDays(20) }, token);
    assert("a Schedule Generator template arriving before it departs: 400", template.status === 400 && template.body?.code === "VALIDATION", JSON.stringify(template.body).slice(0, 200));
    if (template.body?.id) templates.push(template.body.id);

    console.log("\nThe container import: a number already on the shipment (validation phase 2d, C2)");
    const typeDefs = (await request("GET", "/api/container-type-definitions", null, token)).body;
    const typeCode = (Array.isArray(typeDefs) ? typeDefs : []).find(t => t.isActive)?.code;
    const number = `MSKU${String(Date.now()).slice(-6)}1`;
    const byHand = await request("POST", "/api/containers", { shipmentId: A, containerNumber: number, size: "40", type: "HC", hsCode: "940360",
      cargoDescription: "Wooden dining furniture, flat-packed", grossWeightKg: 9850, volumeCbm: 62 }, token);
    assert("a container added by hand (201)", byHand.status === 201, JSON.stringify(byHand.body).slice(0, 200));
    const row = (rowNumber, containerNumber) => ({ rowNumber, data: { containerNumber, typeCode, hsCode: "940360", cargoDescription: "Wooden dining chairs",
      grossWeightKg: 8200, volumeCbm: 58 } });
    const dup = await request("POST", `/api/shipments/${A}/containers/import/commit`, { rows: [row(3, number.toLowerCase())] }, token);
    assert("importing the same number (in any case): refused (422), nothing imported", dup.status === 422, JSON.stringify(dup.body).slice(0, 200));
    const fresh = await request("POST", `/api/shipments/${A}/containers/import/commit`, { rows: [row(3, `MSKU${String(Date.now()).slice(-6)}2`)] }, token);
    assert("…a new number imports (201)", !typeCode || fresh.status === 201, JSON.stringify(fresh.body).slice(0, 200));

    console.log("\nA service type there is (validation phase 2d, K2)");
    const svc = body => request("POST", `/api/shipments/${A}/services`, { side: "Export", ...body }, token);
    const nope = await svc({ serviceType: "Teleportation" });
    assert("an unknown service type: 400 VALIDATION", nope.status === 400 && nope.body?.code === "VALIDATION" && nope.body.problems[0].field === "serviceType",
      JSON.stringify(nope.body).slice(0, 200));
    const haulage = await svc({ serviceType: "Haulage" });
    assert("…the retired Haulage type too", haulage.status === 400 && haulage.body?.code === "VALIDATION", JSON.stringify(haulage.body).slice(0, 200));
    const fum = await svc({ serviceType: "Fumigation" });
    assert("a Fumigation service (201)", fum.status === 201, JSON.stringify(fum.body).slice(0, 200));
    if (fum.body?.id) {
      const retype = await request("PATCH", `/api/shipments/${A}/services/${fum.body.id}`, { serviceType: "Teleportation" }, token);
      assert("changing it to an unknown type: 400", retype.status === 400 && retype.body?.code === "VALIDATION", JSON.stringify(retype.body).slice(0, 200));
      const note = await request("PATCH", `/api/shipments/${A}/services/${fum.body.id}`, { notes: "Fumigate with methyl bromide before loading" }, token);
      assert("…an ordinary edit saves (200)", note.status === 200, JSON.stringify(note.body).slice(0, 200));
    }

    console.log("\nWhat a document needs, on the server (validation phase 2e, D1)");
    const gen = (id, docType) => request("POST", `/api/shipments/${id}/documents/generate`, { docType, filename: `${docType}-${id}.html`,
      html: "<html><body><h1>Commercial Invoice</h1><p>Wooden dining furniture, flat-packed</p></body></html>" }, token);
    const noCtr = await gen(B, "CI01");
    assert("a Commercial Invoice on a shipment with no containers: 400 VALIDATION naming the container", noCtr.status === 400 && noCtr.body?.code === "VALIDATION"
      && /At least one container/.test(noCtr.body.error), JSON.stringify(noCtr.body).slice(0, 200));
    const withCtr = await gen(A, "CI01");
    assert("…on one with containers: 201", withCtr.status === 201, JSON.stringify(withCtr.body).slice(0, 200));
    const bc = await gen(A, "BC01");
    assert("a Booking Confirmation before the carrier confirmed: 400", bc.status === 400 && /confirmed carrier booking/.test(bc.body?.error || ""), JSON.stringify(bc.body).slice(0, 200));
    const fr = await gen(B, "FR01");
    assert("a freight invoice with no SELL line: 400", fr.status === 400 && /At least one valid SELL charge line/.test(fr.body?.error || ""), JSON.stringify(fr.body).slice(0, 200));
    const blBare = await gen(B, "BL01");
    assert("a House B/L with no containers and no template: 400", blBare.status === 400 && /At least one container/.test(blBare.body?.error || ""), JSON.stringify(blBare.body).slice(0, 200));
    // A House B/L laid out by a document template skips them, as on the Documents page (the template's fields are its requirements).
    const tpl = await request("POST", "/api/document-templates", { docType: "BL01", officeId: emoOfficeId, carrierCode: "MAEU",
      name: `Rotterdam MAEU House B/L ${rand}`, fields: [{ id: "f1", type: "text", text: "HOUSE BILL OF LADING", x: 40, y: 40, w: 300, h: 24 }] }, token);
    if (tpl.status < 300 && tpl.body?.id) {
      const blTpl = await gen(B, "BL01");
      await request("DELETE", `/api/document-templates/${tpl.body.id}`, null, token);
      assert("…with an office + carrier template: 201", blTpl.status === 201, JSON.stringify(blTpl.body).slice(0, 200));
    } else console.log(`  - template case skipped: ${JSON.stringify(tpl.body).slice(0, 160)}`);
  } catch (e) {
    console.error("\nFatal:", e.message);
    failed++;
  } finally {
    for (const id of templates) await request("DELETE", `/api/schedules/${id}`, null, token).catch(() => {});
    for (const id of shipments) await request("DELETE", `/api/shipments/${id}`, null, token).catch(() => {});
    console.log(`\nResults: ${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
