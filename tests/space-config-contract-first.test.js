/**
 * Space configurations, contract first (TKT-PH7H6Y, 2026-12-12; mockup "Space configuration, contract first",
 * https://claude.ai/artifact/5HKaMydVHNEYuwn7ULqEJK, answers 1–11)
 *
 * Usage:
 *   node tests/space-config-contract-first.test.js
 *
 * Prerequisites:
 *   - Express server running on :3001
 *   - Admin account: claudeagent@localhost / TestFixture!2026Zq
 *   - CNSHA, SGSIN, AEJEA, AEAUH, DEHAM, USNYC, NLRTM in port_locations (the reference data)
 *
 * The server's rules for the new form: a service is one of the contract's codes or All (several codes) and All overlaps
 * every code; a contract with no routing lines takes the configuration's own POL and POD; routings added to one
 * configuration only (real UN/LOCODEs, not already a line, a linked-port twin only warned); another customer than the named
 * account is allowed with a note; allocated by ISO week the planner's weeks add up to at most confirmed + overbooking, read
 * for the whole period (spread evenly) or for each week; the overbooking is a percentage or TEU on top; /match by added
 * routings and open contracts; the form's contract search (number and reference only, linked ports in the finder) and the
 * customer lookup's group.
 */

import { ensureOffices } from "./helpers/offices.mjs";

const BASE = "http://localhost:3001";
let passed = 0, failed = 0;
async function request(method, path, body, token) {
  const res = await fetch(BASE + path, { method, headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    ...(body !== undefined && body !== null && { body: JSON.stringify(body) }) });
  let parsed = null;
  try { parsed = await res.json(); } catch { /* empty */ }
  return { status: res.status, body: parsed };
}
function assert(label, condition, detail = "") {
  if (condition) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`); failed++; }
}
const stamp = Date.now();

(async () => {
  let token;
  const cleanup = { allocations: [], contracts: [], customers: [], linked: [] };
  try {
    token = (await request("POST", "/api/auth/login", { email: "claudeagent@localhost", password: "TestFixture!2026Zq" })).body.token;
    await ensureOffices(token);
    const newCustomer = async companyName => {
      const r = await request("POST", "/api/customers", { companyName }, token);
      if (!r.body?.id) throw new Error(`customer ${companyName}: ${JSON.stringify(r.body)}`);
      cleanup.customers.push(r.body.id);
      return r.body;
    };
    const orient = await newCustomer(`Orient Commodities ${stamp} Pte Ltd`);
    const gulf = await newCustomer(`Gulf Star Trading ${stamp} LLC`);
    const newContract = async (label, body) => {
      const r = await request("POST", "/api/contracts", { carrierCode: "MSCU", status: "Active", validFrom: "2026-10-01", validTo: "2027-03-31", ...body }, token);
      if (!r.body?.id) throw new Error(`contract ${label}: ${JSON.stringify(r.body)}`);
      cleanup.contracts.push(r.body.id);
      return r.body;
    };

    console.log("\nScratch contracts: two lines on three services, one with no lines, one named for a customer by name only");
    const msc = await newContract("two services", {
      contractNumber: `SCF-MSC-${stamp}`, contractRef: `REF-${stamp}`,
      routings: [{ name: "Shanghai–Jebel Ali direct" }, { name: "Shanghai–Jebel Ali via Singapore" }],
      legs: [
        { pol: "CNSHA", pod: "AEJEA", vesselService: "EMR", transitDays: 18, routingIndex: 0 },
        { pol: "CNSHA", pod: "SGSIN", vesselService: "LSX", transitDays: 7, routingIndex: 1 },
        { pol: "SGSIN", pod: "AEJEA", vesselService: "AMB", transitDays: 12, routingIndex: 1 },
      ],
      rates: [{ serviceCode: "OF", amount: 1500, currency: "USD", unit: "per_container" }],
    });
    const [direct, viaSin] = msc.routings.map(r => r.id);
    assert("the two-line contract has its two lines", msc.routings.length === 2, JSON.stringify(msc.routings));
    const open = await newContract("no lines", { contractNumber: `SCF-OPEN-${stamp}` });
    assert("the open contract has no routing lines", (open.routings || []).length === 0, JSON.stringify(open.routings));
    const byName = await newContract("named by name", { contractNumber: `SCF-NAME-${stamp}`, namedAccount: gulf.companyName,
      legs: [{ pol: "DEHAM", pod: "USNYC", vesselService: "AL5" }] });

    const base = (contract, extra) => ({ contractId: contract.id, allocatedTEU: 40, effectiveDate: "2026-10-05", endDate: "2026-10-31",
      commodityCode: "9999", ...extra });
    const create = async (label, body, expect = 201) => {
      const r = await request("POST", "/api/allocations", body, token);
      if (r.body?.id) cleanup.allocations.push(r.body.id);
      assert(label, r.status === expect, `${r.status} ${JSON.stringify(r.body)}`);
      return r;
    };

    console.log("\nService: one of the contract's codes, or All (answer 7); All overlaps every code");
    const all = await create("both lines, no service picked = All (201)", base(msc, { routingIds: [direct, viaSin], loopCode: "" }));
    assert("…stored with no single service", all.body?.loopCode === "", JSON.stringify(all.body?.loopCode));
    const emrSame = await create("EMR on a line All already holds in the same period is a duplicate (400)", base(msc, { routingIds: [direct], loopCode: "EMR" }), 400);
    assert("…naming the configuration and the service rule", (emrSame.body?.error || "").includes(all.body?.id) && /same service, customer and commodity/.test(emrSame.body?.error || ""), emrSame.body?.error);
    const emrOff = await create("EMR on the line via Singapore (LSX, AMB) is refused", base(msc, { routingIds: [viaSin], loopCode: "EMR", effectiveDate: "2026-11-02", endDate: "2026-11-29" }), 400);
    assert("…saying the line doesn't sail on it", /doesn't sail on service EMR/.test(emrOff.body?.error || ""), emrOff.body?.error);
    await create("a service the contract doesn't have is refused", base(msc, { routingIds: [direct], loopCode: "XYZ", effectiveDate: "2026-11-02", endDate: "2026-11-29" }), 400);
    const emrNov = await create("EMR on the direct line in November (201)", base(msc, { routingIds: [direct], loopCode: "EMR", effectiveDate: "2026-11-02", endDate: "2026-11-29" }));
    await create("All on the other line in November: no shared line, fine (201)", base(msc, { routingIds: [viaSin], loopCode: "", effectiveDate: "2026-11-02", endDate: "2026-11-29" }));
    const oneCode = await create("a contract with one service fills it in", base(byName, { routingIds: [byName.routings[0].id], loopCode: "" }));
    assert("…as AL5", oneCode.body?.loopCode === "AL5", JSON.stringify(oneCode.body?.loopCode));

    console.log("\nA contract with no routing lines takes the configuration's own POL and POD (answer 7)");
    const noPorts = await create("no POL/POD on an open contract is refused", base(open, {}), 400);
    assert("…saying to enter them or add a routing", /enter the POL and POD/.test(noPorts.body?.error || ""), noPorts.body?.error);
    const badCode = await create("a POL that isn't a UN/LOCODE is refused", base(open, { pol: "XX", pod: "USNYC" }), 400);
    assert("…saying what a UN/LOCODE is", /isn't a UN\/LOCODE/.test(badCode.body?.error || ""), badCode.body?.error);
    const unknownPort = await create("a POD not in Port Locations is refused", base(open, { pol: "NLRTM", pod: "QQ999" }), 400);
    assert("…naming Port Locations", /Port Locations/.test(unknownPort.body?.error || ""), unknownPort.body?.error);
    await create("POL and POD the same is refused", base(open, { pol: "NLRTM", pod: "NLRTM" }), 400);
    const openCfg = await create("NLRTM → USNYC on the open contract (201)", base(open, { pol: "nlrtm", pod: "usnyc" }));
    assert("…stored upper case, no lines", openCfg.body?.pol === "NLRTM" && openCfg.body?.pod === "USNYC" && openCfg.body?.routingIds?.length === 0, JSON.stringify(openCfg.body));
    await create("the same pair in the same period is a duplicate (400)", base(open, { pol: "NLRTM", pod: "USNYC", effectiveDate: "2026-10-20", endDate: "2026-11-10" }), 400);
    await create("another pair in the same period is fine (201)", base(open, { pol: "DEHAM", pod: "USNYC" }));

    console.log("\nRoutings added to this configuration only (answer 9)");
    const link = await request("POST", "/api/linked-ports", { primaryUnlocode: "AEJEA", linkedUnlocode: "AEAUH", note: "space-config-contract-first test" }, token);
    if (link.body?.id) cleanup.linked.push(link.body.id);
    assert("a scratch linked pair AEJEA ↔ AEAUH", link.status === 201, JSON.stringify(link.body));
    const dec = { effectiveDate: "2026-12-07", endDate: "2026-12-27" };
    await create("a pair that is already a line on the contract is refused", base(msc, { ...dec, routingIds: [], ownRoutings: [{ pol: "CNSHA", pod: "AEJEA" }] }), 400);
    await create("the same pair twice is refused", base(msc, { ...dec, routingIds: [], ownRoutings: [{ pol: "DEHAM", pod: "USNYC" }, { pol: "deham", pod: "usnyc" }] }), 400);
    await create("POL and POD the same is refused", base(msc, { ...dec, routingIds: [], ownRoutings: [{ pol: "SGSIN", pod: "SGSIN" }] }), 400);
    const own = await create("DEHAM → USNYC and CNSHA → AEAUH added, no contract line ticked (201)", base(msc, { ...dec, routingIds: [],
      ownRoutings: [{ pol: "DEHAM", pod: "USNYC" }, { pol: "CNSHA", pod: "AEAUH" }] }));
    const ownIds = (own.body?.ownRoutings || []).map(o => o.id);
    assert("…each with its own ARTG id", ownIds.length === 2 && ownIds.every(id => /^ARTG-/.test(id)), JSON.stringify(own.body?.ownRoutings));
    assert("…CNSHA → AEAUH warned as a linked-port twin of the line", (own.body?.warnings || []).some(w => /CNSHA → AEAUH/.test(w) && /linked ports/.test(w)), JSON.stringify(own.body?.warnings));
    await create("the same added pair on another configuration in the same period is a duplicate (400)",
      base(msc, { ...dec, routingIds: [], ownRoutings: [{ pol: "DEHAM", pod: "USNYC" }] }), 400);
    const m1 = (await request("GET", "/api/allocations/match?pol=DEHAM&pod=USNYC&etd=2026-12-14&commodityCode=9999", null, token)).body || [];
    const hit = m1.find(a => a.id === own.body?.id);
    assert("/match finds it by the added pair, matchedOwnRoutingId set, no contract routing", hit && hit.matchedOwnRoutingId === ownIds[0] && hit.matchedRoutingId === "",
      JSON.stringify(hit && { m: hit.matchedRoutingId, o: hit.matchedOwnRoutingId }));
    const kept = await request("PUT", `/api/allocations/${own.body?.id}`, base(msc, { ...dec, routingIds: [], ownRoutings: [{ id: ownIds[0], pol: "DEHAM", pod: "USNYC" }] }), token);
    assert("PUT keeps the one sent back with its id and takes the other off", kept.status === 200 && kept.body?.ownRoutings?.length === 1 && kept.body.ownRoutings[0].id === ownIds[0],
      JSON.stringify(kept.body));
    const foreign = await request("PUT", `/api/allocations/${own.body?.id}`, base(msc, { ...dec, routingIds: [], ownRoutings: [{ id: "ARTG-NOT-MINE", pol: "DEHAM", pod: "USNYC" }] }), token);
    assert("an id that isn't this configuration's is taken as a new routing", foreign.status === 200 && foreign.body?.ownRoutings?.[0]?.id !== "ARTG-NOT-MINE", JSON.stringify(foreign.body?.ownRoutings));
    const both = await create("a contract line ticked beside an added routing (201)", base(msc, { effectiveDate: "2027-01-04", endDate: "2027-01-31", routingIds: [direct], loopCode: "EMR",
      ownRoutings: [{ pol: "DEHAM", pod: "USNYC" }] }));
    assert("…its POL/POD are the ticked line's", both.body?.pol === "CNSHA" && both.body?.pod === "AEJEA", JSON.stringify({ pol: both.body?.pol, pod: both.body?.pod }));

    console.log("\nCustomer: another than the named account is allowed, noted (answers 4 and 5)");
    const otherCust = await create("on a contract named by name only, another customer (201)", base(byName, { routingIds: [byName.routings[0].id], customerId: orient.id, customerName: orient.companyName,
      effectiveDate: "2026-11-02", endDate: "2026-11-29" }));
    assert("…noted as not the named account", otherCust.body?.notNamedAccount === true, JSON.stringify(otherCust.body?.notNamedAccount));
    const sameName = await create("the customer with the named account's name: no note", base(byName, { routingIds: [byName.routings[0].id], customerId: gulf.id, customerName: gulf.companyName,
      effectiveDate: "2026-12-07", endDate: "2026-12-27" }));
    assert("…notNamedAccount false", sameName.body?.notNamedAccount === false, JSON.stringify(sameName.body?.notNamedAccount));
    const byId = await newContract("named by ID", { contractNumber: `SCF-ID-${stamp}`, namedAccountId: orient.id, namedAccount: orient.companyName,
      legs: [{ pol: "NLRTM", pod: "USNYC" }] });
    const omitted = await create("no customer in the request on a contract named by ID (201)", base(byId, { routingIds: [byId.routings[0].id] }));
    assert("…takes the named account, as the form does (answer 5)", omitted.body?.customerId === orient.id && omitted.body?.notNamedAccount === false, JSON.stringify(omitted.body));
    const anyCust = await create("a customer sent empty is any customer (201)", base(byId, { routingIds: [byId.routings[0].id], customerId: "", effectiveDate: "2026-11-02", endDate: "2026-11-29" }));
    assert("…no customer, no note", anyCust.body?.customerId === "" && anyCust.body?.notNamedAccount === false, JSON.stringify(anyCust.body));
    const list = (await request("GET", "/api/allocations", null, token)).body || [];
    assert("the list carries the note too", list.find(a => a.id === otherCust.body?.id)?.notNamedAccount === true);

    console.log("\nOverbooking: a percentage of the Confirmed TEU or TEU on top (answer 11)");
    await create("an unknown overbooking mode is refused", base(open, { pol: "CNSHA", pod: "SGSIN", overbookMode: "lots", overbookValue: 5 }), 400);
    await create("on at 0 is refused", base(open, { pol: "CNSHA", pod: "SGSIN", overbookMode: "pct", overbookValue: 0 }), 400);
    const pct = await create("10 % on 140 TEU (201)", base(open, { pol: "CNSHA", pod: "SGSIN", allocatedTEU: 140, overbookMode: "pct", overbookValue: 10 }));
    assert("…14 TEU of room above the space", pct.body?.overbookTEU === 14 && pct.body?.spaceTEU === 140, JSON.stringify({ o: pct.body?.overbookTEU, s: pct.body?.spaceTEU }));
    const teu = await create("6 TEU on top (201)", base(open, { pol: "CNSHA", pod: "AEJEA", allocatedTEU: 140, overbookMode: "teu", overbookValue: 6 }));
    assert("…6 TEU of room", teu.body?.overbookTEU === 6, JSON.stringify(teu.body?.overbookTEU));

    console.log("\nAllocated by ISO week: the planner (answers 8 and 11)");
    const wk = { spaceBasis: "week", effectiveDate: "2027-02-01", endDate: "2027-03-07" }; // 5 whole ISO weeks
    const spread = await create("40 TEU for the whole period, nothing planned: spread evenly (201)", base(open, { pol: "SGSIN", pod: "AEJEA", ...wk }));
    assert("…8 TEU each of the 5 weeks", JSON.stringify((spread.body?.weeks || []).map(w => w.plannedTEU)) === "[8,8,8,8,8]", JSON.stringify(spread.body?.weeks));
    assert("…period space 40, read for the whole period", spread.body?.periodSpaceTEU === 40 && spread.body?.weekReading === "period", JSON.stringify(spread.body));
    const each = await create("10 TEU read for each week (201)", base(open, { pol: "SGSIN", pod: "USNYC", ...wk, allocatedTEU: 10, weekReading: "week" }));
    assert("…10 every week, 50 for the period", JSON.stringify((each.body?.weeks || []).map(w => w.plannedTEU)) === "[10,10,10,10,10]" && each.body?.periodSpaceTEU === 50, JSON.stringify(each.body?.weeks));
    const planned = await create("+10 % and the first week planned at 12: 44 of 44 (201)", base(open, { pol: "AEJEA", pod: "SGSIN", ...wk, overbookMode: "pct", overbookValue: 10,
      plannedWeeks: { "2027-02-01": 12 } }));
    assert("…12 then the shares", JSON.stringify((planned.body?.weeks || []).map(w => w.plannedTEU)) === "[12,8,8,8,8]", JSON.stringify(planned.body?.weeks));
    const over = await create("13 in the first week: 45 of 44 is refused", base(open, { pol: "AEJEA", pod: "USNYC", ...wk, overbookMode: "pct", overbookValue: 10,
      plannedWeeks: { "2027-02-01": 13 } }), 400);
    assert("…saying how many too many", /45 TEU, 1 more than the 40 confirmed \+ 4 overbooking/.test(over.body?.error || ""), over.body?.error);
    await create("a week that isn't a Monday of the period is refused", base(open, { pol: "AEJEA", pod: "USNYC", ...wk, plannedWeeks: { "2027-02-03": 8 } }), 400);
    await create("a week planned at -1 is refused", base(open, { pol: "AEJEA", pod: "USNYC", ...wk, plannedWeeks: { "2027-02-01": -1 } }), 400);
    await create("a minimum above the 40 confirmed TEU is refused", base(open, { pol: "AEJEA", pod: "USNYC", ...wk, minimumTEU: 41 }), 400);
    const m2 = (await request("GET", "/api/allocations/match?pol=AEJEA&pod=SGSIN&etd=2027-02-03&commodityCode=9999", null, token)).body || [];
    assert("/match reads the planned week: 12 TEU of space in week 5", m2.find(a => a.id === planned.body?.id)?.spaceTEU === 12, JSON.stringify(m2.find(a => a.id === planned.body?.id)));
    const m3 = (await request("GET", "/api/allocations/match?pol=AEJEA&pod=SGSIN&etd=2027-02-10&commodityCode=9999", null, token)).body || [];
    assert("…and 8 in week 6", m3.find(a => a.id === planned.body?.id)?.spaceTEU === 8, JSON.stringify(m3.find(a => a.id === planned.body?.id)?.spaceTEU));
    const replan = await request("PUT", `/api/allocations/${planned.body?.id}`, base(open, { pol: "AEJEA", pod: "SGSIN", ...wk, allocatedTEU: 50, overbookMode: "pct", overbookValue: 10 }), token);
    assert("a new Confirmed TEU with nothing typed spreads again: 10 a week", replan.status === 200 && JSON.stringify((replan.body?.weeks || []).map(w => w.plannedTEU)) === "[10,10,10,10,10]",
      JSON.stringify(replan.body?.weeks || replan.body));
    const toPeriod = await request("PUT", `/api/allocations/${planned.body?.id}`, base(open, { pol: "AEJEA", pod: "SGSIN", ...wk, spaceBasis: "period", allocatedTEU: 50 }), token);
    assert("back to Period: no weeks, the space is the Confirmed TEU", toPeriod.status === 200 && !toPeriod.body?.weeks && toPeriod.body?.spaceTEU === 50, JSON.stringify(toPeriod.body));

    console.log("\nThe form's contract search: number and reference only (answer 1), the finder (answer 10)");
    const search = async q => (await request("GET", `/api/allocations/contracts?${new URLSearchParams(q)}`, null, token)).body;
    const byNumber = await search({ q: `scf-msc-${stamp}` });
    assert("found by its number, any case", byNumber?.results?.some(c => c.id === msc.id), JSON.stringify(byNumber?.results?.map(c => c.contractNumber)));
    assert("…with its routings, the lines that fit and the configurations on it", (() => {
      const c = byNumber.results.find(x => x.id === msc.id);
      return c && c.routings.length === 2 && c.fits.length === 2 && c.configs.some(a => a.id === all.body?.id);
    })());
    assert("found by its reference", (await search({ q: `REF-${stamp}` }))?.results?.some(c => c.id === msc.id));
    assert("not by its carrier or a port (those are the finder's)", !(await search({ q: `MSCU CNSHA ${stamp}` }))?.results?.some(c => c.id === msc.id));
    assert("a carrier typed first narrows it", !(await search({ q: `SCF-MSC-${stamp}`, carriers: "HLCU" }))?.results?.some(c => c.id === msc.id));
    const finder = await search({ pol: "CNSHA", pod: "AEAUH", carriers: "MSCU" });
    assert("the finder matches a linked port: CNSHA → AEAUH finds the Jebel Ali lines", finder?.results?.find(c => c.id === msc.id)?.fits?.length === 2, JSON.stringify(finder?.results?.find(c => c.id === msc.id)?.fits));
    assert("…and a contract with no lines fits any port", finder?.results?.some(c => c.id === open.id));
    assert("…but not a contract whose lines go elsewhere", !finder?.results?.some(c => c.id === byName.id));
    assert("valid on a date outside the contract leaves it out", !(await search({ q: `SCF-MSC-${stamp}`, validOn: "2027-06-01" }))?.results?.some(c => c.id === msc.id));
    const draft = await newContract("draft", { contractNumber: `SCF-DRAFT-${stamp}`, status: "Draft", legs: [{ pol: "CNSHA", pod: "SGSIN" }] });
    assert("drafts are left out unless asked", !(await search({ q: `SCF-DRAFT-${stamp}` }))?.results?.some(c => c.id === draft.id)
      && (await search({ q: `SCF-DRAFT-${stamp}`, drafts: "1" }))?.results?.some(c => c.id === draft.id));
    assert("include lists the edited configuration's contract whatever the search", (await search({ q: "no-such-contract-xyz", include: draft.id }))?.results?.some(c => c.id === draft.id));
    const accFinder = await search({ account: gulf.companyName, carriers: "MSCU" });
    assert("the finder's customer puts that account's contracts first, open contracts too", accFinder?.results?.[0]?.id === byName.id && accFinder.results.some(c => c.id === open.id),
      JSON.stringify(accFinder?.results?.slice(0, 3).map(c => c.contractNumber)));

    console.log("\nThe customer lookup's order: the named account and its group first (answer 6)");
    const grp = (await request("GET", `/api/allocations/customer-group?customerId=${orient.id}`, null, token)).body;
    assert("the group holds the customer itself", Array.isArray(grp?.ids) && grp.ids.includes(orient.id), JSON.stringify(grp));
    assert("no customer: an empty group", JSON.stringify((await request("GET", "/api/allocations/customer-group", null, token)).body) === JSON.stringify({ ids: [] }));
  } catch (e) {
    console.error("\nFatal:", e.message);
    failed++;
  } finally {
    // The scratch linked pair goes (a lookup row: it would change other suites' matching); the rest as the other suites do.
    for (const id of cleanup.linked) { try { await request("DELETE", `/api/linked-ports/${id}`, null, token); } catch {} }
    for (const id of cleanup.allocations) { try { await request("DELETE", `/api/allocations/${id}`, null, token); } catch {} }
    for (const id of cleanup.contracts) { try { await request("DELETE", `/api/contracts/${id}`, null, token); } catch {} }
    for (const id of cleanup.customers) { try { await request("DELETE", `/api/customers/${id}`, null, token); } catch {} }
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }
})();
