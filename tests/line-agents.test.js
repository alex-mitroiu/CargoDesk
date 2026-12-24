/**
 * Line agents (2026-12-23, ARCHITECTURE.md §8.77) — Master Data → Suppliers → Line Agents, the API behind it:
 *
 *  - One profile is one agency for one carrier (a carrier office): added with its carrier, its tax number and its six desks
 *    (Bookings, Documentation & B/L, Import & release, Equipment & D&D, Accounts, General); a desk's e-mail and Cc are checked,
 *    an unknown desk is refused; the older contact fields still arrive as the General desk, and the contact columns follow it.
 *  - The list: every carrier's profiles with their coverage, the desks filled in and the shipments using them.
 *  - "Same company": two profiles for two carriers with the same tax number (any spacing) name each other; nothing is shared.
 *  - Coverage is added on the profile, for its own carrier; one agent per carrier, side, role and place (409 names the first).
 *  - A desk change is in the profile's history; the Active switch takes an agent out of new picks and its coverage can't grow.
 *
 * Usage:
 *   node tests/line-agents.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - ESVLC in port_locations, ES in countries (seeded MDM data)
 *
 * Everything it creates is removed afterwards: coverage and carrier offices are lookup rows that would change every other
 * shipment of their carrier, so they go even though verification data is normally kept. Its carriers are codes of its own.
 */

import http from "node:http";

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
const code = () => `Q${Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join("")}`;

(async () => {
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const ONE = code();
  let HMM = code(); while (HMM === ONE) HMM = code();
  const cleanup = { offices: [], coverage: [] };
  let token;
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;

    console.log(`\nAdding a profile (${ONE})`);
    const noCarrier = await request("POST", "/api/line-agents", { name: "No carrier", unlocode: "ESVLC" }, token);
    assert("a line agent without its carrier is refused (400)", noCarrier.status === 400 && /carrier/i.test(noCarrier.body?.error || ""), JSON.stringify(noCarrier.body));
    const desks = {
      bookings: { email: "one.bookings@valenciamaritime.example", person: "Carmen Navarro", phone: "+34 960 000 301", hours: "Mon–Fri 08:30–18:00" },
      documentation: { email: "one.docs@valenciamaritime.example", cc: "docs.backup@valenciamaritime.example; supervisor@valenciamaritime.example" },
      accounts: { email: "accounts@valenciamaritime.example", person: "Sofía Llorca" },
      general: { email: "one@valenciamaritime.example", phone: "+34 960 000 300" },
    };
    const made = await request("POST", "/api/line-agents", { carrierCode: ONE, name: `Valencia Maritime Agency ${rand} S.L.`, unlocode: "ESVLC",
      address1: "Avenida del Puerto 300", postalCode: "46024", city: "Valencia", countryIso2: "ES", taxNumber: "ESB46123456", creditorCode: "C-ES-0510",
      capabilities: ["port_agency", "documentation", "road_haulage"], desks }, token);
    if (made.body?.id) cleanup.offices.push(made.body.id);
    const A = made.body;
    assert("a profile is added for its carrier (201), with its tax number", made.status === 201 && A.carrierCode === ONE && A.taxNumber === "ESB46123456", JSON.stringify(made.body));
    assert("…and its four desks, the Cc tidied", JSON.stringify(A.deskKeys) === JSON.stringify(["bookings", "documentation", "accounts", "general"])
      && A.desks.documentation.cc === "docs.backup@valenciamaritime.example, supervisor@valenciamaritime.example", JSON.stringify(A.desks));
    assert("…the contact fields follow its General desk", A.contactEmail === "one@valenciamaritime.example" && A.contactPhone === "+34 960 000 300", JSON.stringify(A));
    const badEmail = await request("POST", "/api/line-agents", { carrierCode: ONE, name: "Bad desk", unlocode: "ESVLC", desks: { bookings: { email: "bookings at agent" } } }, token);
    assert("a desk e-mail that isn't one is refused (400), naming the desk", badEmail.status === 400 && /Bookings desk's e-mail/.test(badEmail.body?.error || ""), JSON.stringify(badEmail.body));
    const badCc = await request("POST", "/api/line-agents", { carrierCode: ONE, name: "Bad cc", unlocode: "ESVLC", desks: { accounts: { email: "a@b.example", cc: "x@y.example, nope" } } }, token);
    assert("a Cc address that isn't one is refused (400)", badCc.status === 400 && /Cc isn't valid: nope/.test(badCc.body?.error || ""), JSON.stringify(badCc.body));
    const badKey = await request("POST", "/api/line-agents", { carrierCode: ONE, name: "Bad key", unlocode: "ESVLC", desks: { canteen: { email: "a@b.example" } } }, token);
    assert("an unknown desk is refused (400)", badKey.status === 400 && /Unknown desk/.test(badKey.body?.error || ""), JSON.stringify(badKey.body));

    console.log("\nThe older contact fields");
    const legacy = await request("POST", `/api/carriers/${ONE}/offices`, { name: `Old Style Office ${rand}`, unlocode: "ESMAD", contactName: "Front desk",
      contactPhone: "+34 91 000 0000", contactEmail: "front@oldstyle.example" }, token);
    if (legacy.body?.id) cleanup.offices.push(legacy.body.id);
    assert("an office saved with contactName/Phone/Email gets them as its General desk", legacy.status === 201
      && legacy.body.desks?.general?.email === "front@oldstyle.example" && legacy.body.desks?.general?.person === "Front desk", JSON.stringify(legacy.body));
    const legacyBad = await request("POST", `/api/carriers/${ONE}/offices`, { name: "Bad contact", unlocode: "ESMAD", contactEmail: "not-an-email" }, token);
    assert("…and a bad contact e-mail is still refused in the words it had", legacyBad.status === 400 && /contact e-mail isn't valid/.test(legacyBad.body?.error || ""), JSON.stringify(legacyBad.body));

    console.log(`\nThe same company for another carrier (${HMM})`);
    const twin = await request("POST", "/api/line-agents", { carrierCode: HMM, name: `Valencia Maritime Agency ${rand} S.L.`, unlocode: "ESVLC",
      taxNumber: "es b-46.123.456", desks: { bookings: { email: "hmm.bookings@valenciamaritime.example" } } }, token);
    if (twin.body?.id) cleanup.offices.push(twin.body.id);
    assert("a second profile of the same agency is its own record, for its own carrier", twin.status === 201 && twin.body.id !== A.id && twin.body.carrierCode === HMM, JSON.stringify(twin.body));
    assert("…named as the same company by its tax number, whatever its spacing", twin.body.sameCompany?.some(t => t.id === A.id && t.carrierCode === ONE), JSON.stringify(twin.body.sameCompany));
    const again = (await request("GET", `/api/line-agents/${A.id}`, null, token)).body;
    assert("…both ways", again.sameCompany?.some(t => t.id === twin.body.id), JSON.stringify(again.sameCompany));
    assert("…and nothing is shared: each keeps its own desks", again.desks.bookings.email === desks.bookings.email && twin.body.desks.bookings.email === "hmm.bookings@valenciamaritime.example");

    console.log("\nCoverage on the profile");
    const cov = await request("POST", `/api/line-agents/${A.id}/coverage`, { placeType: "country", countryIso2: "ES", direction: "export", role: "booking" }, token);
    const covRow = cov.body?.coverage?.find(c => c.place === "ES" && c.role === "booking");
    if (covRow) cleanup.coverage.push(covRow.id);
    assert("a whole country is added for the profile's carrier (201)", cov.status === 201 && covRow?.carrierCode === ONE && covRow?.placeName, JSON.stringify(cov.body?.coverage));
    const port = await request("POST", `/api/line-agents/${A.id}/coverage`, { placeType: "unlocode", unlocode: "ESVLC", direction: "import", role: "import" }, token);
    const portRow = port.body?.coverage?.find(c => c.place === "ESVLC");
    if (portRow) cleanup.coverage.push(portRow.id);
    assert("…and a port, as the import office", port.status === 201 && portRow?.role === "import", JSON.stringify(port.body?.coverage));
    const other = await request("POST", `/api/line-agents/${legacy.body.id}/coverage`, { placeType: "country", countryIso2: "ES", direction: "export", role: "booking" }, token);
    assert("a second agent of the same carrier for the same place, side and role is refused (409), naming the first",
      other.status === 409 && (other.body?.error || "").includes(A.name), JSON.stringify(other.body));
    const wrongSide = await request("POST", `/api/line-agents/${A.id}/coverage`, { placeType: "unlocode", unlocode: "ESVLC", direction: "import", role: "booking" }, token);
    assert("a booking office for imports is refused (400)", wrongSide.status === 400, JSON.stringify(wrongSide.body));

    console.log("\nThe list");
    const list = (await request("GET", "/api/line-agents", null, token)).body;
    const rowA = Array.isArray(list) && list.find(r => r.id === A.id);
    assert("the list holds both profiles, each with its carrier", Array.isArray(list) && rowA && list.some(r => r.id === twin.body.id && r.carrierCode === HMM), JSON.stringify(list?.slice?.(0, 2)));
    assert("…with its coverage, desks and shipments", rowA?.coverage?.length === 2 && rowA.deskKeys.length === 4 && rowA.shipments === 0, JSON.stringify(rowA));
    const prof = (await request("GET", `/api/carriers/${ONE}/profile`, null, token)).body;
    assert("the carrier's profile still reads its offices and coverage (the read-only view)", prof.offices?.some(o => o.id === A.id) && prof.coverage?.length === 2, JSON.stringify(prof));

    console.log("\nChanging a desk; the Active switch");
    const upd = await request("PUT", `/api/line-agents/${A.id}`, { desks: { ...desks, equipment: { email: "one.equipment@valenciamaritime.example" } } }, token);
    assert("a desk is added (the profile comes back)", upd.status === 200 && upd.body.desks?.equipment?.email === "one.equipment@valenciamaritime.example", JSON.stringify(upd.body));
    assert("…and the change is in its history with who made it", upd.body.history?.some(h => h.field === "desks" && /equipment/.test(h.to || "") && h.by), JSON.stringify(upd.body.history));
    const keepDesks = await request("PUT", `/api/line-agents/${A.id}`, { creditorCode: "C-ES-0511" }, token);
    assert("a save without desks keeps them", keepDesks.body?.desks?.equipment && keepDesks.body.creditorCode === "C-ES-0511", JSON.stringify(keepDesks.body));
    const off = await request("PUT", `/api/line-agents/${A.id}`, { isActive: false }, token);
    assert("the Active switch takes it off", off.status === 200 && off.body.isActive === false && off.body.history?.some(h => h.field === "active" && h.to === "false"), JSON.stringify(off.body));
    const growOff = await request("POST", `/api/line-agents/${A.id}/coverage`, { placeType: "unlocode", unlocode: "ESVLC", direction: "export", role: "billing" }, token);
    assert("…and an inactive agent's coverage can't grow (400)", growOff.status === 400 && /inactive/.test(growOff.body?.error || ""), JSON.stringify(growOff.body));
    const on = await request("PUT", `/api/line-agents/${A.id}`, { isActive: true }, token);
    assert("…switched on again", on.body?.isActive === true);
    const missing = await request("GET", "/api/line-agents/COF-NOPE", null, token);
    assert("an unknown profile is 404", missing.status === 404);
  } catch (e) {
    console.error("Test run error:", e);
    failed++;
  } finally {
    if (token) {
      for (const id of cleanup.coverage) await request("DELETE", `/api/carrier-coverage/${id}`, null, token).catch(() => {});
      for (const id of cleanup.offices.filter(Boolean)) {
        const del = await request("DELETE", `/api/carrier-offices/${id}`, null, token).catch(() => ({ status: 0 }));
        if (del.status !== 200) console.error(`  (cleanup) ${id}: ${del.status} ${JSON.stringify(del.body)}`);
      }
    }
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
