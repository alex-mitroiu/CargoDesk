"use strict";

const { applyColumnFilters, filterOptions, applySearch, applySort, paginate, blanksLast } = require("../lib/tableQuery");
const { normalizeRoutingLines, lineProblemsError } = require("../lib/routingLines");

module.exports = function contractsRoutes(app, ctx) {
  const { query, transaction, ok, err, uid, requireRole, mapContract, mapLeg, mapRate, mapContractRouting, logEntityEvent, toUsd, findMatchingContractLegs,
          getSettings, callContractService, callMdmService, schemaReady,
          FAK_COMMODITY, parseCommodityList, unknownCommodityCodes, unknownCommodityError } = ctx;

  // Contracts are full-CRUD for trade_manager alongside admin/operator — previously these
  // write routes had no role gate at all (any authenticated user, including viewer, could write).
  const write = requireRole(["admin", "operator", "trade_manager"]);

  // ─── contract_source toggle ─────────────────────────────────────────────────
  // 'local' (default) keeps every route below exactly as it's always behaved. 'remote' proxies
  // to the standalone Contract Management Service instead — each route gains one early branch
  // (checked fresh per request via getSettings(), no caching needed) rather than being rewritten;
  // the 'local' code path underneath is untouched byte-for-byte. See ARCHITECTURE/plan notes: this
  // is a one-way cutover lever, not a live sync — flipping back to 'local' does not pull remote
  // changes back.
  const isRemote = async () => ((await getSettings()).contract_source || "local") === "remote";

  // The service owns no linked_ports data of its own (that's monolith MDM) — findMatchingContractLegs
  // needs it keyed by each LEG's own pol/pod (not the query's), so the whole small table is resolved
  // here and handed to the service as explicit pairs on every match call. Confirmed live: this table
  // has only a couple of rows in practice, so shipping it whole per-request is cheap.
  // Branches on mdm_source independently of contract_source — a shipment can be in the middle of
  // a "local contracts, remote MDM" transition, and the local linked_ports table stops being
  // fresh the moment mdm_source flips to remote (it's frozen, not deleted — see the plan's own
  // note on this narrow combination).
  async function linkedPortPairsJson() {
    if (((await getSettings()).mdm_source || "local") === "remote") {
      try { return JSON.stringify(await callMdmService("GET", "/internal/linked-ports/all")); }
      catch { return "[]"; } // an unreachable MDM service degrades match to exact-port-only, not a hard failure
    }
    const pairs = (await query("SELECT primary_unlocode, linked_unlocode FROM linked_ports"))
      .map(r => [r.primary_unlocode, r.linked_unlocode]);
    return JSON.stringify(pairs);
  }

  // routes/shipments.js and routes/allocations.js both reference a contract by id (contract_id)
  // for their own delete/withdraw-blocking reference guards — this service owns no shipments/
  // allocations data, so those checks are replicated here, against the monolith's own local
  // tables, before ever calling the remote route. Mirrors the exact wording the local DELETE/
  // withdraw routes below already use.
  async function referencedByShipmentOrAllocation(contractId) {
    const [shipmentInUse] = await query("SELECT id FROM shipments WHERE contract_id=$1 LIMIT 1", [contractId]);
    if (shipmentInUse) return "This contract is referenced by at least one shipment";
    const [allocInUse] = await query("SELECT id FROM allocations WHERE contract_id=$1 LIMIT 1", [contractId]);
    if (allocInUse) return "This contract has a linked space configuration";
    return null;
  }

  // Mirrors MdmContractsPage.jsx's own CONTRACT_STATUSES dropdown list — previously nothing
  // validated contracts.status server-side at all (a plain dropdown could be bypassed by any
  // string via a direct API call), silently breaking every downstream check keyed on these 4
  // literal values (GET /api/contracts/match's status='Active' filter, expireStaleContracts,
  // pending-revalidation's Active-contract lookup).
  const CONTRACT_STATUSES = ["Active", "Draft", "Expired", "On Hold"];

  // ─── Amendment diffs ────────────────────────────────────────────────────────
  // Mirrors the field/oldValue/newValue diff-and-log idiom already established for cost lines
  // (CostLineHistoryModal) and sailing legs (upsertLeg) — contracts never had this: every prior
  // UPDATE logged one generic event with a handful of surface fields in a meta blob, with no way
  // to see WHAT actually changed (a status flip and a $400 rate increase produced an identical
  // event). EntityHistoryModal already renders field/oldValue/newValue generically for any
  // entityType, so no frontend change was needed to surface this.
  const CONTRACT_DIFF_FIELDS = [
    ["contract_number", "contractNumber"], ["contract_ref", "contractRef"], ["carrier_code", "carrierCode"],
    ["named_account_id", "namedAccountId"], ["named_account", "namedAccount"], ["movement_type", "movementType"],
    ["valid_from", "validFrom"], ["valid_to", "validTo"], ["currency", "currency"], ["status", "status"], ["notes", "notes"],
    ["signed_by_name", "signedByName"],
  ];
  // Who signed the contract with the carrier (F1, 2026-11-25, question 15 approved B): one of our legal entities, or none (then
  // the booking names the booking agent's, the legal entity behind the shipment's export office). A save that doesn't carry
  // signedByBranchId keeps what is stored. → {} (not sent) | { fields } | { error }.
  async function signerOf(body = {}) {
    if (!("signedByBranchId" in body)) return {};
    const id = String(body.signedByBranchId || "").trim();
    if (!id) return { fields: { signedByBranchId: "", signedByName: "" } };
    const [b] = await query("SELECT id, name FROM branches WHERE id=$1", [id]);
    if (!b) return { error: `Signed by: ${id} isn't one of the legal entities (Organisation → Legal entities)` };
    return { fields: { signedByBranchId: b.id, signedByName: String(b.name || "").slice(0, 70) } };
  }
  const saveSigner = (id, fields) => fields
    ? query("UPDATE contracts SET signed_by_branch_id=$1, signed_by_name=$2 WHERE id=$3", [fields.signedByBranchId, fields.signedByName, id]) : null;
  // oldContainerTypes/oldImdgClasses are pre-resolved by the caller from the junction tables
  // BEFORE saveContractArray below deletes and re-inserts them — container_types/imdg_classes no
  // longer live on oldRow itself (TKT-5YYLNT: those columns are frozen, no longer written to).
  async function logContractFieldDiffs(id, oldRow, newVals, oldContainerTypes, oldImdgClasses) {
    for (const [col, key] of CONTRACT_DIFF_FIELDS) {
      const oldVal = oldRow[col] ?? "";
      const newVal = newVals[key] ?? "";
      if (String(oldVal) !== String(newVal)) await logEntityEvent('contract', id, 'UPDATED', key, oldVal, newVal, null);
    }
    // Array fields — compare by sorted content, not raw string, so reordering the same set
    // doesn't spuriously log a change.
    const oldTypes = JSON.stringify([...(oldContainerTypes || [])].sort());
    const newTypes = JSON.stringify([...(newVals.containerTypes || [])].sort());
    if (oldTypes !== newTypes) await logEntityEvent('contract', id, 'UPDATED', 'containerTypes', JSON.stringify(oldContainerTypes || []), JSON.stringify(newVals.containerTypes || []), null);
    const oldClasses = JSON.stringify([...(oldImdgClasses || [])].sort());
    const newClasses = JSON.stringify([...(newVals.imdgClasses || [])].sort());
    if (oldClasses !== newClasses) await logEntityEvent('contract', id, 'UPDATED', 'imdgClasses', JSON.stringify(oldImdgClasses || []), JSON.stringify(newVals.imdgClasses || []), null);
    const oldDg = !!oldRow.dg_allowed, newDg = !!newVals.dgAllowed;
    if (oldDg !== newDg) await logEntityEvent('contract', id, 'UPDATED', 'dgAllowed', String(oldDg), String(newDg), null);
  }

  // ─── container_types / imdg_classes (TKT-5YYLNT — normalized off the legacy JSON columns) ──
  // Flat string arrays with no other per-item fields, so a single generic delete-then-reinsert
  // helper covers both tables — same transactional shape as saveLegs/saveRoutings above, since
  // the frontend already always submits the complete array on every save, never an incremental
  // add/remove.
  async function saveContractArray(table, column, contractId, values) {
    await transaction(async (tx) => {
      await tx.query(`DELETE FROM ${table} WHERE contract_id=$1`, [contractId]);
      const prefix = table === "contract_container_types" ? "CCT" : "CIC";
      for (const v of new Set((values || []).filter(Boolean))) {
        await tx.query(`INSERT INTO ${table} (id, contract_id, ${column}) VALUES ($1,$2,$3)`, [`${prefix}-${uid()}`, contractId, v]);
      }
    });
  }
  const saveContractContainerTypes = (contractId, types) => saveContractArray("contract_container_types", "container_type", contractId, types);
  const saveContractImdgClasses    = (contractId, classes) => saveContractArray("contract_imdg_classes", "imdg_class", contractId, classes);
  const getContractContainerTypes = async contractId => (await query("SELECT container_type FROM contract_container_types WHERE contract_id=$1", [contractId])).map(r => r.container_type);
  const getContractImdgClasses    = async contractId => (await query("SELECT imdg_class FROM contract_imdg_classes WHERE contract_id=$1", [contractId])).map(r => r.imdg_class);

  // Attaches fresh containerTypes/imdgClasses onto one already-mapped contract object, or a whole
  // array of them (one bulk IN(...) query each, mirroring the legsMap/ratesMap pattern the list
  // endpoint already uses) — overrides whatever mapContract itself derived from the now-frozen
  // legacy JSON columns. Every response site below wraps its existing mapContract(...) output
  // with this instead of duplicating the junction-table query at each call site.
  async function withContractArrays(mappedOrList) {
    const list = Array.isArray(mappedOrList) ? mappedOrList : [mappedOrList];
    if (list.length === 0) return mappedOrList;
    const ids = [...new Set(list.map(c => c.id))];
    const ph = ids.map((_, i) => `$${i + 1}`).join(',');
    const typesByContract = {}, classesByContract = {};
    (await query(`SELECT contract_id, container_type FROM contract_container_types WHERE contract_id IN (${ph})`, ids))
      .forEach(r => { (typesByContract[r.contract_id] ||= []).push(r.container_type); });
    (await query(`SELECT contract_id, imdg_class FROM contract_imdg_classes WHERE contract_id IN (${ph})`, ids))
      .forEach(r => { (classesByContract[r.contract_id] ||= []).push(r.imdg_class); });
    list.forEach(c => { c.containerTypes = typesByContract[c.id] || []; c.imdgClasses = classesByContract[c.id] || []; });
    return mappedOrList;
  }

  // The full list-row shape for a set of raw `contracts` rows — legs, rates, routings, plus the
  // container-type/IMDG arrays. Shared by GET /api/contracts and the table view further down.
  async function hydrateContractRows(rows) {
    const ids = rows.map(r => r.id);
    let legsMap = {}, ratesMap = {}, routingsMap = {};
    if (ids.length > 0) {
      const ph = ids.map((_, i) => `$${i + 1}`).join(',');
      (await query(`SELECT * FROM contract_legs  WHERE contract_id IN (${ph}) ORDER BY leg_order`, ids))
        .forEach(l => { (legsMap[l.contract_id]  = legsMap[l.contract_id]  || []).push(mapLeg(l)); });
      (await query(`SELECT * FROM contract_rates WHERE contract_id IN (${ph}) ORDER BY sort_order`, ids))
        .forEach(r => { (ratesMap[r.contract_id] = ratesMap[r.contract_id] || []).push(mapRate(r)); });
      (await query(`SELECT * FROM contract_routings WHERE contract_id IN (${ph}) ORDER BY sort_order`, ids))
        .forEach(rt => { (routingsMap[rt.contract_id] = routingsMap[rt.contract_id] || []).push(mapContractRouting(rt)); });
    }
    return withContractArrays(rows.map(r => ({ ...mapContract(r), legs: legsMap[r.id] || [], rates: ratesMap[r.id] || [], routings: routingsMap[r.id] || [] })));
  }
  // The space configuration form's contract search (routes/allocations.js, TKT-PH7H6Y) lists contracts in this same shape.
  ctx.hydrateContractRows = hydrateContractRows;

  // contract_rates rows get a brand-new id on every save (saveRates always DELETEs and
  // re-INSERTs — see below), so there's no stable row identity to diff against across edits.
  // Matched by content-key (service code + container type + unit + routing name) instead — a
  // real-world edit essentially never changes a rate line's own service code, so this reliably
  // tracks "the same logical charge" across a save even though its underlying row id changed. A
  // key present only on one side is a genuine add/remove, not a false-positive amount change.
  // Routing NAME, not routing_id, disambiguates two routings' otherwise-identical rate lines
  // (e.g. OFR/40HC priced differently on "Via Rotterdam" vs "Via Hamburg") — contract_routings
  // rows get fresh ids on every save exactly like legs/rates do, so an id would never survive
  // the round trip; the name is the stable, human-meaningful identity across an edit. Callers
  // must pre-resolve each rate's routingName onto the object before calling this (see saveLegs/
  // saveRates callers in POST/PUT below) since a bare routing_id/routingIndex on its own isn't
  // comparable across the old (DB) and new (request body) shapes.
  async function logRateDiffs(id, oldRates, newRates) {
    const rateKey = r => `${r.service_code || r.serviceCode || ""}|${r.container_type || r.containerType || ""}|${r.unit || "per_container"}|${r.routingName || ""}`;
    const oldByKey = new Map(oldRates.map(r => [rateKey(r), r]));
    const newByKey = new Map(newRates.map(r => [rateKey(r), r]));
    for (const [k, oldR] of oldByKey) {
      if (!newByKey.has(k)) await logEntityEvent('contract', id, 'UPDATED', 'rate_removed',
        `${oldR.amount} ${oldR.currency}`, null,
        JSON.stringify({ serviceCode: oldR.service_code, containerType: oldR.container_type || 'all' }));
    }
    for (const [k, newR] of newByKey) {
      const oldR = oldByKey.get(k);
      if (!oldR) {
        await logEntityEvent('contract', id, 'UPDATED', 'rate_added', null,
          `${newR.amount || 0} ${newR.currency || 'USD'}`,
          JSON.stringify({ serviceCode: newR.serviceCode, containerType: newR.containerType || 'all' }));
      } else if (Number(oldR.amount) !== Number(newR.amount || 0) || (oldR.currency || 'USD') !== (newR.currency || 'USD')) {
        await logEntityEvent('contract', id, 'UPDATED', `rate:${newR.serviceCode || oldR.service_code}`,
          `${oldR.amount} ${oldR.currency}`, `${newR.amount || 0} ${newR.currency || 'USD'}`,
          JSON.stringify({ containerType: newR.containerType || oldR.container_type || 'all' }));
      }
    }
  }

  // Named routings (e.g. "Via Shanghai/Rotterdam") are saved BEFORE legs/rates. A routing that
  // comes back with its own id keeps it (updated in place); one without an id, or with an id
  // that isn't this contract's, is inserted; a routing left out of the payload is deleted.
  // Routing ids used to be regenerated on every save, which silently broke every reference to
  // them: a shipment's contract_routing_id then matched no routing, and its routing-specific
  // rates dropped out of Update Carrier Costs / Reconcile. Space configurations will reference
  // routings too, so the id has to survive. Returns the ids in input order so saveLegs/saveRates
  // can resolve routingIndex -> id.
  async function saveRoutings(contractId, routings) {
    const now = new Date().toISOString();
    return transaction(async (tx) => {
      const existing = new Set((await tx.query("SELECT id FROM contract_routings WHERE contract_id=$1", [contractId])).map(r => r.id));
      const ids = [];
      for (let i = 0; i < routings.length; i++) {
        const r = routings[i];
        const keep = typeof r.id === "string" && existing.has(r.id) && !ids.includes(r.id);
        const id = keep ? r.id : `CRTG-${uid()}`;
        if (keep) {
          await tx.query("UPDATE contract_routings SET name=$1, sort_order=$2, transit_days=$3, notes=$4 WHERE id=$5",
            [r.name || "", i, r.transitDays || 0, r.notes || "", id]);
        } else {
          await tx.query(`INSERT INTO contract_routings (id,contract_id,name,sort_order,transit_days,notes,created_at)
            VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [id, contractId, r.name || "", i, r.transitDays || 0, r.notes || "", now]);
        }
        ids.push(id);
      }
      const removed = [...existing].filter(id => !ids.includes(id));
      if (removed.length) {
        await tx.query(`DELETE FROM contract_routings WHERE contract_id=$1 AND id IN (${removed.map((_, i) => `$${i + 2}`).join(",")})`,
          [contractId, ...removed]);
      }
      return ids;
    });
  }

  // ─── Routing lines (lib/routingLines.js) ────────────────────────────────────
  // Every create/update payload goes through normalizeRoutingLines before it is saved, so a
  // contract always leaves here as one routing per line. A payload with no `routings` key keeps
  // the stored routings (loose legs find theirs again by chain, so ids don't churn); legs and
  // rates stay full-replace, exactly as before.
  async function storedRoutingState(contractId) {
    const routings = (await query("SELECT * FROM contract_routings WHERE contract_id=$1 ORDER BY sort_order", [contractId])).map(mapContractRouting);
    const legs = (await query("SELECT * FROM contract_legs WHERE contract_id=$1 ORDER BY leg_order", [contractId])).map(mapLeg);
    return { routings, legs };
  }
  const normalizePayload = (body, stored) => normalizeRoutingLines({
    routings: body.routings === undefined ? stored.routings : body.routings,
    legs: body.legs || [], rates: body.rates || [], storedLegs: stored.legs,
  });
  // Commodity types are registry codes (Master Data → Commodities), comma-separated; none means
  // FAK (9999). Returns { value } or { error }, shared by the local and remote branches.
  async function resolveCommodityTypes(input) {
    const codes = parseCommodityList(input);
    const bad = await unknownCommodityCodes(codes);
    return bad.length ? { error: unknownCommodityError(bad) } : { value: codes.join(",") || FAK_COMMODITY };
  }
  const duplicateLineError = d =>
    `Two routing lines describe the same routing (${d.label}) — lines ${d.first + 1} and ${d.second + 1}. Remove one, or change a port, location or service code.`;

  // Routings a PUT would delete (in the stored set, missing from the payload) that a shipment
  // still uses. A removed routing takes its own rates with it, so the shipment's next Update
  // Carrier Costs / Reconcile would quietly lose them — block it instead, the same way a
  // referenced contract can't be deleted. Cancelled shipments don't count.
  async function routingsInUse(storedIds, routings) {
    const kept = new Set(routings.map(r => r.id).filter(Boolean));
    const removed = storedIds.filter(id => !kept.has(id));
    if (!removed.length) return [];
    const ph = removed.map((_, i) => `$${i + 1}`).join(",");
    // Space configurations tick routing lines too (allocation_routings, 2026-09-30); removing a
    // line a configuration holds space on would leave that space covering nothing.
    const [ships, configs] = await Promise.all([
      query(`SELECT id, contract_routing_id FROM shipments WHERE status <> 'Cancelled' AND contract_routing_id IN (${ph})`, removed),
      query(`SELECT allocation_id AS id, routing_id AS contract_routing_id FROM allocation_routings WHERE routing_id IN (${ph})`, removed),
    ]);
    return [...ships.map(r => ({ ...r, kind: "shipment" })), ...configs.map(r => ({ ...r, kind: "space configuration" }))];
  }
  const routingInUseError = (rows, routingNameById) => {
    const names = [...new Set(rows.map(r => routingNameById[r.contract_routing_id] || r.contract_routing_id))];
    const part = kind => {
      const list = rows.filter(r => r.kind === kind);
      if (!list.length) return "";
      const ids = list.slice(0, 3).map(r => r.id).join(", ") + (list.length > 3 ? ` and ${list.length - 3} more` : "");
      return `${list.length} ${kind}${list.length === 1 ? "" : "s"} (${ids})`;
    };
    return `Routing ${names.map(n => `"${n}"`).join(", ")} is used by ${[part("shipment"), part("space configuration")].filter(Boolean).join(" and ")}. Move them to another routing or contract (or untick it on the space configuration) before removing it.`;
  };

  // Resolves a leg/rate's target routing to its contract_routings id.
  // Preferred path: an explicit routingIndex (an integer index into the CURRENT routings[]
  // payload) — this is what MdmContractsPage.jsx always sends.
  // Second path: the item's own routingId, when that routing survived this save.
  // Fallback path (oldNameById/newIndexByName both optional): a stale routingId that no longer
  // exists, resolved via the routing's NAME — kept for callers that PUT back an older GET
  // response, like the amendment-diff test in tests/contract-improvements.test.js.
  const resolveRoutingId = (item, routingIds, oldNameById = {}, newIndexByName = {}) => {
    if (Number.isInteger(item.routingIndex) && routingIds[item.routingIndex]) return routingIds[item.routingIndex];
    if (item.routingId && routingIds.includes(item.routingId)) return item.routingId;
    if (item.routingId && oldNameById[item.routingId] != null) {
      const idx = newIndexByName[oldNameById[item.routingId]];
      if (idx != null && routingIds[idx]) return routingIds[idx];
    }
    return "";
  };

  // Delete-then-loop-insert, wrapped in a transaction — an interrupted loop (a bad row, a
  // disk error, the process dying) used to leave a contract with its legs fully deleted and
  // only partially replaced. Mirrors the BEGIN/COMMIT/ROLLBACK pattern already established in
  // routes/mdm.js's own trade-lane-replace routes.
  async function saveLegs(contractId, legs, routingIds = [], oldNameById = {}, newIndexByName = {}) {
    await transaction(async (tx) => {
      await tx.query("DELETE FROM contract_legs WHERE contract_id=$1", [contractId]);
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i];
        await tx.query(`INSERT INTO contract_legs (id,contract_id,leg_order,pol,pol_name,pod,pod_name,transit_days,vessel_service,pol_linked_allowed,pod_linked_allowed,pol_carrier_haulage,pod_carrier_haulage,pol_haulage_locations,pod_haulage_locations,pol_loc_type,pod_loc_type,routing_id,leg_type,movement_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
          [`CLEG-${uid()}`, contractId, i, l.pol||"", l.polName||"", l.pod||"", l.podName||"", l.transitDays||0, l.vesselService||"",
           !!l.polLinkedAllowed, !!l.podLinkedAllowed,
           !!l.polCarrierHaulage, !!l.podCarrierHaulage,
           l.polHaulageLocations || "", l.podHaulageLocations || "",
           l.polLocType || 'Terminal', l.podLocType || 'Terminal', resolveRoutingId(l, routingIds, oldNameById, newIndexByName),
           l.legType || "", l.movementBy || ""]);
      }
    });
  }

  // usd conversion (toUsd, potentially a network-backed FX lookup) resolves BEFORE the
  // transaction opens — holding a write transaction open across an awaited network call would
  // block other writers for however long that call takes, for no benefit (the resolved amounts
  // don't depend on anything inside the transaction itself).
  async function saveRates(contractId, rates, routingIds = [], oldNameById = {}, newIndexByName = {}) {
    const resolved = [];
    for (const r of rates) {
      resolved.push({ ...r, usd: await toUsd(r.amount || 0, r.currency || "USD") });
    }
    await transaction(async (tx) => {
      await tx.query("DELETE FROM contract_rates WHERE contract_id=$1", [contractId]);
      for (let i = 0; i < resolved.length; i++) {
        const r = resolved[i];
        await tx.query(`INSERT INTO contract_rates (id,contract_id,service_code,description,amount,currency,amount_usd,unit,container_type,sort_order,notes,valid_from,valid_to,routing_id,applies_to)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
          [`RATE-${uid()}`, contractId, r.serviceCode||"", r.description||"", r.amount||0, r.currency||"USD", r.usd,
           r.unit||"per_container", r.containerType||"", i, r.notes||"", r.validFrom||"", r.validTo||"", resolveRoutingId(r, routingIds, oldNameById, newIndexByName),
           ["reefer", "dg"].includes(r.appliesTo) ? r.appliesTo : ""]);
      }
    });
  }

  // ─── Auto-expire ────────────────────────────────────────────────────────────
  // status is otherwise a fully manual dropdown (MdmContractsPage.jsx) — nothing ever moved a
  // contract off 'Active' on its own once valid_to passed. Left unchecked this silently defeated
  // both contract-mismatch/revalidation checks (they filter status='Active' before anything
  // else) and the Header notification bell below, which needs a real signal to alert on. Runs
  // once at startup (covers a contract that expired while the server was down) and then on a
  // periodic sweep — contract expiry is date-only, so hourly is more than frequent enough.
  async function expireStaleContracts() {
    const today = new Date().toISOString().slice(0, 10);
    const stale = await query("SELECT id, contract_number, carrier_code FROM contracts WHERE status='Active' AND valid_to != '' AND valid_to < $1", [today]);
    if (stale.length === 0) return;
    for (const c of stale) {
      await query("UPDATE contracts SET status='Expired' WHERE id=$1", [c.id]);
      await logEntityEvent('contract', c.id, 'UPDATED', 'status', 'Active', 'Expired',
        JSON.stringify({ contractNumber: c.contract_number, carrierCode: c.carrier_code, reason: 'valid_to passed' }));
    }
  }
  // This route file is required (and this call fires) synchronously at server startup, before
  // httpServer.listen()'s own schemaReadyPromise gate — the initial sweep must wait on schema
  // readiness itself, or it hits a real "relation contracts does not exist" on every fresh boot
  // (same ordering bug the AIS listener's initial tracked-legs load hit). The hourly interval is
  // left unguarded — 60 minutes comfortably outlasts schema creation either way.
  schemaReady.then(() => expireStaleContracts()).catch(e => console.error("expireStaleContracts failed:", e));
  const expireSweep = setInterval(() => expireStaleContracts().catch(e => console.error("expireStaleContracts failed:", e)), 60 * 60 * 1000);
  expireSweep.unref?.();

  // ─── One-time (idempotent) move to routing lines ─────────────────────────────
  // Runs every stored contract through normalizeRoutingLines on startup — loose legs become
  // routings, a routing that isn't one chain is split, a multi-location pick-up/delivery becomes
  // one line per combination — and only writes a contract that actually changes, so after the
  // first pass it's a no-op. Then gives each shipment on a contract the routing its route
  // matches, when exactly one does (a price-neutral link: the rates it would select are the same
  // contract-wide ones as before; it's what space configurations and routing-specific rates key
  // on from now on). Local tables only; the Contract Management Service runs its own copy.
  async function migrateRoutingLines() {
    let changedContracts = 0, skipped = 0, linkedShipments = 0;
    for (const { id } of await query("SELECT id FROM contracts ORDER BY created_at")) {
      const stored = await storedRoutingState(id);
      if (!stored.legs.length && !stored.routings.length) continue;
      const rates = (await query("SELECT * FROM contract_rates WHERE contract_id=$1 ORDER BY sort_order", [id])).map(mapRate);
      const norm = normalizeRoutingLines({ routings: stored.routings, legs: stored.legs, rates, storedLegs: stored.legs });
      if (!norm.changed) continue;
      if (norm.duplicate) { skipped++; console.warn(`  ⚠ Contract ${id}: ${duplicateLineError(norm.duplicate)} — left as is`); continue; }
      if (norm.problems.length) { skipped++; console.warn(`  ⚠ Contract ${id}: ${lineProblemsError(norm.problems)} — left as is`); continue; }
      if ((await routingsInUse(stored.routings.map(r => r.id), norm.routings)).length) { skipped++; console.warn(`  ⚠ Contract ${id}: a routing in use would be removed — left as is`); continue; }
      const routingIds = await saveRoutings(id, norm.routings);
      await saveLegs(id, norm.legs, routingIds);
      await saveRates(id, norm.rates, routingIds);
      changedContracts++;
    }
    const unlinked = await query(`
      SELECT s.id, s.pol, s.pod, s.contract_id FROM shipments s
      WHERE COALESCE(s.contract_id, '') <> '' AND s.status <> 'Cancelled'
        AND (COALESCE(s.contract_routing_id, '') = ''
             OR NOT EXISTS (SELECT 1 FROM contract_routings r WHERE r.id = s.contract_routing_id))`);
    const legsByContract = new Map();
    for (const s of unlinked) {
      if (!legsByContract.has(s.contract_id)) legsByContract.set(s.contract_id, await query("SELECT * FROM contract_legs WHERE contract_id=$1", [s.contract_id]));
      const legRows = legsByContract.get(s.contract_id);
      if (!legRows.length || !s.pol || !s.pod) continue;
      const ids = [...new Set((await findMatchingContractLegs(legRows, { pol: s.pol, pod: s.pod, needsPolHaulage: false, needsPodHaulage: false })).map(m => m.routingId))];
      if (ids.length === 1 && ids[0]) {
        await query("UPDATE shipments SET contract_routing_id=$1 WHERE id=$2", [ids[0], s.id]);
        linkedShipments++;
      }
    }
    // Space configurations made before they ticked routing lines: link each to the line of its
    // (local) contract covering its stored lane, and fill in what the new model adds — the
    // reference's named account as customer, the contract's commodity, and the line's loop when
    // it has exactly one. A configuration whose lane is on no line, or on several, is left alone.
    let linkedConfigs = 0, unlinkedConfigs = 0;
    const unrouted = await query(`SELECT a.* FROM allocations a WHERE COALESCE(a.contract_id,'') <> ''
      AND NOT EXISTS (SELECT 1 FROM allocation_routings ar WHERE ar.allocation_id = a.id)`);
    for (const a of unrouted) {
      const [c] = await query("SELECT * FROM contracts WHERE id=$1", [a.contract_id]);
      const legRows = c ? await query("SELECT * FROM contract_legs WHERE contract_id=$1 ORDER BY leg_order", [c.id]) : [];
      const covering = [...new Set((await findMatchingContractLegs(legRows, { pol: a.pol, pod: a.pod, needsPolHaulage: false, needsPodHaulage: false })).map(m => m.routingId))].filter(Boolean);
      if (covering.length !== 1) { unlinkedConfigs++; continue; }
      const loops = [...new Set(legRows.filter(l => l.routing_id === covering[0]).map(l => String(l.vessel_service || "").trim().toUpperCase()).filter(Boolean))];
      const codes = parseCommodityList(c.commodity_types);
      await transaction(async tx => {
        await tx.query("INSERT INTO allocation_routings (allocation_id, routing_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [a.id, covering[0]]);
        await tx.query(`UPDATE allocations SET
            loop_code = CASE WHEN COALESCE(loop_code,'') = '' THEN $1 ELSE loop_code END,
            customer_id = CASE WHEN COALESCE(customer_id,'') = '' THEN $2 ELSE customer_id END,
            customer_name = CASE WHEN COALESCE(customer_id,'') = '' THEN $3 ELSE customer_name END,
            commodity_code = CASE WHEN COALESCE(commodity_code,'') = '' THEN $4 ELSE commodity_code END
          WHERE id=$5`, [loops.length === 1 ? loops[0] : "", c.named_account_id || "", c.named_account || "", codes[0] || FAK_COMMODITY, a.id]);
      });
      linkedConfigs++;
    }
    if (changedContracts || skipped || linkedShipments || linkedConfigs || unlinkedConfigs)
      console.log(`  ✔ Contract routing lines: ${changedContracts} contract(s) converted, ${skipped} skipped, ${linkedShipments} shipment(s) linked to their routing, ${linkedConfigs} space configuration(s) linked to their line${unlinkedConfigs ? `, ${unlinkedConfigs} left without a line` : ""}`);
  }
  schemaReady.then(() => migrateRoutingLines()).catch(e => console.error("migrateRoutingLines failed:", e));

  // Upcoming/just-passed expiries for the Header notification bell — MUST be before
  // /api/contracts/:id. Deliberately checked on the raw date condition (not status='Expired')
  // so a contract still mid-sweep-window (up to an hour stale) is caught immediately rather than
  // waiting for expireStaleContracts' own next tick.
  app.get("/api/contracts/expiring", async (req, res) => {
    if (await isRemote()) {
      try { return ok(res, await callContractService("GET", `/internal/contracts/expiring?days=${encodeURIComponent(req.query.days || "")}`)); }
      catch (e) { return err(res, e.message, e.status || 502); }
    }
    const days = Math.max(1, parseInt(req.query.days, 10) || 14);
    const today = new Date().toISOString().slice(0, 10);
    const horizon = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
    const rows = await query(`
      SELECT id, contract_number, carrier_code, valid_to FROM contracts
      WHERE status IN ('Active','Expired') AND valid_to != '' AND valid_to <= $1
      ORDER BY valid_to ASC LIMIT 20
    `, [horizon]);
    ok(res, rows.map(r => ({
      id: r.id, contractNumber: r.contract_number, carrierCode: r.carrier_code,
      validTo: r.valid_to, expired: r.valid_to < today,
    })));
  });

  // Contract typeahead — MUST be before /api/contracts/:id
  app.get("/api/contracts/search", async (req, res) => {
    if (await isRemote()) {
      try { return ok(res, await callContractService("GET", `/internal/contracts/search?${new URLSearchParams(req.query).toString()}`)); }
      catch (e) { return err(res, e.message, e.status || 502); }
    }
    const { q="", pol="", pod="", carrier="", asOf="" } = req.query;
    const clauses = [], params = [];
    const p = v => { params.push(v); return `$${params.length}`; };
    if (q.trim()) { const s=`%${q.trim()}%`; clauses.push(`(c.contract_number ILIKE ${p(s)} OR c.contract_ref ILIKE ${p(s)} OR c.carrier_code ILIKE ${p(s)} OR c.named_account ILIKE ${p(s)})`); }
    if (carrier.trim()) clauses.push(`c.carrier_code=${p(carrier.trim())}`);
    if (asOf.trim()) clauses.push(`c.valid_from<=${p(asOf)} AND c.valid_to>=${p(asOf)}`);
    clauses.push("c.status='Active'");
    const where = "WHERE " + clauses.join(" AND ");
    const rows = await query(`SELECT c.* FROM contracts c ${where} ORDER BY c.contract_number LIMIT 10`, params);
    ok(res, await withContractArrays(rows.map(mapContract)));
  });

  // Contract route-match — MUST be before /api/contracts/:id
  // needsPolHaulage/needsPodHaulage are booleans the caller already knows (derived straight
  // from the shipment's own Pick-up/Delivery legs) rather than an encoded routingTerm string
  // this endpoint would have to re-parse — see findMatchingContractLegs in server.js, shared
  // with /api/allocations/match so a contract and its own space-config allocations are judged
  // by the identical rule. Deliberately NOT shared with GET /api/contracts (#schedules search).
  //
  // Emits one result per (contract, routing) pair, not one per contract id — a contract with
  // several named routings for the same lane (e.g. HLCU/Kuehne+Nagel CNCKG->SEGOT via three
  // different transshipment hubs) surfaces each as its own comparable, independently-priced
  // candidate. A legacy contract with no named routings still produces at most one result,
  // identical to this endpoint's pre-routing behavior.
  // The price for the shipment's own containers on each match (S10, lib/contract-price.js, §8.72): ?shipmentId= (its saved
  // containers) or ?containers=40HC,40HC,20DC (the New Shipment form's). Without either, no price, as before.
  const contractPrice = require("../lib/contract-price");
  const withPrices = async (results, req) => {
    const q = req.query;
    let containers = [];
    if (q.shipmentId) {
      // Only a shipment the caller can see prices the matches.
      const [row] = await query("SELECT * FROM shipments WHERE id=$1", [String(q.shipmentId)]);
      const [seen] = row && ctx.applyShipmentAccessFilter ? await ctx.applyShipmentAccessFilter([ctx.mapShipment(row)], req.user, req) : [];
      if (seen) containers = await query("SELECT size, type, is_dg, dg_class, dg_un_number, gross_weight_kg, volume_cbm, is_non_operating_reefer FROM containers WHERE shipment_id=$1", [row.id]);
    } else if (q.containers) containers = contractPrice.containersFromParam(q.containers);
    if (!Array.isArray(results) || !results.length) return results;
    const usd = ctx.usdConverter ? await ctx.usdConverter() : null;
    const date = String(q.etd || q.crd || "").slice(0, 10);
    // oceanRates on every match (the contract lookup's Rates USD column before the shipment has containers, 2026-12-21);
    // the price only with containers, as before.
    return results.map(r => {
      const args = { rates: r.rates || [], routingId: r.routingId || "", date, usd, isOceanFreight: ctx.isOceanFreight };
      return { ...r, oceanRates: contractPrice.oceanRates(args), ...(containers.length && { price: contractPrice.priceFor({ ...args, containers }) }) };
    });
  };
  app.get("/api/contracts/match", async (req, res) => {
    if (await isRemote()) {
      const params = new URLSearchParams(req.query);
      params.set("linkedPorts", await linkedPortPairsJson());
      try { return ok(res, await withPrices(await callContractService("GET", `/internal/contracts/match?${params.toString()}`), req)); }
      catch (e) { return err(res, e.message, e.status || 502); }
    }
    const { pol = "", pod = "", etd = "", crd = "", carrier = "",
            needsPolHaulage = "", needsPodHaulage = "", pkuLocation = "", delLocation = "",
            pkuLocType = "", delLocType = "", pkuMode = "", delMode = "" } = req.query;
    if (!pol || !pod) return ok(res, []);

    const polU = pol.toUpperCase(), podU = pod.toUpperCase();
    const dateRef = crd || etd;
    const needsPol = needsPolHaulage === "1" || needsPolHaulage === "true";
    const needsPod = needsPodHaulage === "1" || needsPodHaulage === "true";

    const clauses = ["c.status='Active'"];
    const params  = [];
    const p = v => { params.push(v); return `$${params.length}`; };
    if (dateRef) clauses.push(`c.valid_from<=${p(dateRef)} AND c.valid_to>=${p(dateRef)}`);
    if (carrier.trim()) clauses.push(`c.carrier_code=${p(carrier.trim().toUpperCase())}`);

    const candidates = await query(
      `SELECT c.* FROM contracts c WHERE ${clauses.join(" AND ")} ORDER BY c.valid_from DESC LIMIT 50`, params
    );

    const results = [];
    for (const c of candidates) {
      const legs = await query("SELECT * FROM contract_legs WHERE contract_id=$1 ORDER BY leg_order", [c.id]);
      const matches = await findMatchingContractLegs(legs, { pol, pod, needsPolHaulage: needsPol, needsPodHaulage: needsPod, pkuLocation, delLocation,
        pkuLocType, delLocType, pkuMode, delMode });
      if (matches.length === 0) continue;
      const routingsById = Object.fromEntries(
        (await query("SELECT * FROM contract_routings WHERE contract_id=$1", [c.id])).map(r => [r.id, mapContractRouting(r)])
      );
      for (const match of matches) {
        // matchedLegs is the specific contiguous run that satisfied the query — NOT the
        // contract's full leg list, which may include other routings entirely (see
        // findMatchingContractLegs). Callers that chain into a sailing search after picking
        // this contract need matchedLegs' own first pol/last pod, not the shipment's generic
        // SEA-leg span, so the search reflects the specific route this contract was rated for.
        results.push({ ...mapContract(c), legs: legs.map(mapLeg), matchedLegs: match.legs.map(mapLeg), pickupLeg: match.pickupLeg ? mapLeg(match.pickupLeg) : null, deliveryLeg: match.deliveryLeg ? mapLeg(match.deliveryLeg) : null,
          matchKind: match.matchKind,
          routingId: match.routingId,
          routing: match.routingId ? (routingsById[match.routingId] || null) : null,
          linkedPolVia: match.firstLeg.pol !== polU ? match.firstLeg.pol : null,
          linkedPodVia: match.lastLeg.pod !== podU ? match.lastLeg.pod : null });
      }
    }

    // De-dupe: findMatchingContractLegs can surface more than one satisfying leg-chain for the
    // same contract (e.g. two different linked-port paths that both happen to resolve to the
    // same POL/POD), producing two result entries with the identical (contract id, routingId)
    // pair — indistinguishable cards in ContractPickerModal, plus a React duplicate-key warning
    // there since it keys by contract id alone. Keep the first (candidates are already ordered by
    // valid_from DESC and findMatchingContractLegs' own match order) and drop the rest.
    const seenMatches = new Set();
    const deduped = results.filter(r => {
      const key = `${r.id}::${r.routingId || ""}`;
      if (seenMatches.has(key)) return false;
      seenMatches.add(key);
      return true;
    });
    results.length = 0;
    results.push(...deduped);

    // Rates: scoped to the specific routing that actually matched (that routing's own rows plus
    // contract-wide routing_id='' rows, e.g. a flat documentation fee), not every rate on the
    // whole contract — previously the full unfiltered rate set was attached regardless of which
    // leg-run matched, so a shipment could see pricing for a routing it wasn't even assigned.
    // For a legacy contract with no named routings, every existing rate row already has
    // routing_id='' by column default, so this filter still selects all of them — identical to
    // this endpoint's pre-routing behavior.
    if (results.length > 0) {
      const ids = [...new Set(results.map(r => r.id))];
      const allRates = await query(`SELECT * FROM contract_rates WHERE contract_id IN (${ids.map((_, i) => `$${i + 1}`).join(",")}) ORDER BY sort_order`, ids);
      const ratesByContract = {};
      for (const r of allRates) (ratesByContract[r.contract_id] = ratesByContract[r.contract_id] || []).push(r);
      for (const result of results) {
        const contractRates = ratesByContract[result.id] || [];
        result.rates = contractRates.filter(r => r.routing_id === result.routingId || !r.routing_id).map(mapRate);
      }
    }

    ok(res, await withPrices(await withContractArrays(results), req));
  });

  app.get("/api/contracts", async (req, res) => {
    if (await isRemote()) {
      try { return ok(res, await callContractService("GET", `/internal/contracts?${new URLSearchParams(req.query).toString()}`)); }
      catch (e) { return err(res, e.message, e.status || 502); }
    }
    const { search="", carrier="", status="", dg="", asOf="", containerType="",
            pol="", pod="", polOrigin="", podDestination="", routingTerm="",
            namedAccount="", limit="50", offset="0" } = req.query;
    const lim = Math.min(parseInt(limit)||50, 200), off = parseInt(offset)||0;
    const clauses = [], params = [];
    const p = v => { params.push(v); return `$${params.length}`; };
    if (carrier.trim()) {
      const codes = carrier.split(",").map(c => c.trim().toUpperCase()).filter(Boolean);
      if (codes.length === 1) clauses.push(`c.carrier_code ILIKE ${p(`%${codes[0]}%`)}`);
      else clauses.push(`c.carrier_code IN (${codes.map(v => p(v)).join(",")})`);
    }
    if (status.trim())        clauses.push(`c.status=${p(status.trim())}`);
    if (dg !== "")            clauses.push(`c.dg_allowed=${p(dg === "1")}`);
    if (asOf.trim())          clauses.push(`c.valid_from<=${p(asOf)} AND c.valid_to>=${p(asOf)}`);
    if (containerType.trim()) clauses.push(`EXISTS(SELECT 1 FROM contract_container_types t WHERE t.contract_id=c.id AND t.container_type=${p(containerType.trim())})`);
    if (namedAccount.trim())  { const n = `%${namedAccount.trim()}%`; clauses.push(`(c.named_account ILIKE ${p(n)} OR c.named_account_id ILIKE ${p(n)})`); }
    // POL/POD are the sea ports: a Pick-up leg starts at a place (NLAMS), not at a port of loading (typed legs, 2026-11-07).
    const SEA_LEG = "COALESCE(l.leg_type,'') NOT IN ('Pick-up','Delivery')";
    if (pol.trim()) clauses.push(`EXISTS(SELECT 1 FROM contract_legs l WHERE l.contract_id=c.id AND ${SEA_LEG} AND UPPER(l.pol)=UPPER(${p(pol.trim())}))`);
    if (pod.trim()) clauses.push(`EXISTS(SELECT 1 FROM contract_legs l WHERE l.contract_id=c.id AND ${SEA_LEG} AND UPPER(l.pod)=UPPER(${p(pod.trim())}))`);
    // Each end of the routing term (Schedule Search): a DR or CY end needs the line's Pick-up (Delivery) leg from
    // (to) that kind of place (agreed 2026-11-05; typed legs 2026-11-07) — at the Pick-up / Delivery location
    // typed in, if any; a PT end needs none. The location alone (no term) needs haulage of any type.
    const TERM_ENDS = { P2P: ["PT", "PT"], D2P: ["Door", "PT"], CY2P: ["Container Yard", "PT"], P2D: ["PT", "Door"], P2CY: ["PT", "Container Yard"],
      D2D: ["Door", "Door"], D2CY: ["Door", "Container Yard"], CY2D: ["Container Yard", "Door"], CY2CY: ["Container Yard", "Container Yard"] };
    const haulageAt = (side, type, location) => {
      const conds = [`l.leg_type=${p(side === "pol" ? "Pick-up" : "Delivery")}`];
      if (type) conds.push(`l.${side}_loc_type=${p(type)}`);
      if (location) conds.push(`(COALESCE(l.${side}_haulage_locations,'')='' OR UPPER(' '||l.${side}_haulage_locations||' ') LIKE UPPER('% '||${p(location)}||' %'))`);
      return `EXISTS(SELECT 1 FROM contract_legs l WHERE l.contract_id=c.id AND ${conds.join(" AND ")})`;
    };
    const ends = TERM_ENDS[routingTerm.trim()];
    for (const [i, side, location] of [[0, "pol", polOrigin.trim()], [1, "pod", podDestination.trim()]]) {
      const type = ends ? ends[i] : "";
      if (type === "PT") clauses.push(`NOT ${haulageAt(side, "", "")}`);
      else if (type || location) clauses.push(haulageAt(side, type, location));
    }
    if (search.trim()) {
      const s = `%${search.trim()}%`;
      clauses.push(`(c.contract_number ILIKE ${p(s)} OR c.contract_ref ILIKE ${p(s)} OR c.named_account ILIKE ${p(s)} OR c.carrier_code ILIKE ${p(s)} OR EXISTS(SELECT 1 FROM contract_legs l WHERE l.contract_id=c.id AND (l.pol ILIKE ${p(s)} OR l.pod ILIKE ${p(s)} OR l.pol_name ILIKE ${p(s)} OR l.pod_name ILIKE ${p(s)})))`);
    }
    const where = clauses.length ? "WHERE " + clauses.join(" AND ") : "";
    const [{ n: total }] = await query(`SELECT COUNT(*) AS n FROM contracts c ${where}`, params);
    const rows  = await query(`SELECT c.* FROM contracts c ${where} ORDER BY c.valid_from DESC, c.created_at DESC LIMIT ${p(lim)} OFFSET ${p(off)}`, params);
    ok(res, { results: await hydrateContractRows(rows), total: Number(total), limit: lim, offset: off });
  });

  // ─── Table view (Contracts list page, shared table system — ARCHITECTURE.md §8.23) ───────────────
  // A separate endpoint on purpose: GET /api/contracts above has other callers (the Schedules page's
  // contract search, the Health panel) whose params mean something different — `carrier` is a partial
  // match there, an empty `status=` means "no filter" — and the table's header checklists need exact
  // matching and "empty selection = show nothing". Filtering runs in JS over per-contract SUMMARIES
  // through lib/tableQuery.js rather than in SQL, so it behaves identically in local and remote
  // contract_source modes and can't drift from Quotes. Only the visible page is fully hydrated.
  //
  // Column → what the Contracts table shows and filters on. One definition feeds both the list's
  // filters and /filter-options. `route` and `containerType` are arrays: a contract matches when ANY
  // of its legs / container types is selected. `route` uses the same "POL › POD" the Route column shows.
  const CONTRACT_COLUMNS = {
    contractNumber: c => c.contractNumber,
    carrier:        c => c.carrierCode,
    namedAccount:   c => c.namedAccount,
    route:          c => c.routes,
    containerType:  c => c.containerTypes,
    dg:             c => (c.dgAllowed ? "DG allowed" : "No DG"),
    validFrom:      c => c.validFrom,
    validTo:        c => c.validTo,
    status:         c => c.status,
  };
  const contractSearchText = c => [c.contractNumber, c.contractRef, c.namedAccount, c.carrierCode, c.legText].join(" ");
  // The default order (valid-from newest first, then created) is the load order and needs no entry.
  const CONTRACT_SORTERS = {
    oldest:         blanksLast(c => c.validFrom),
    validTo:        blanksLast(c => c.validTo),
    contractNumber: blanksLast(c => c.contractNumber),
    carrier:        blanksLast(c => c.carrierCode),
  };

  // `full` is the row the page renders: already in hand in remote mode (the service returns hydrated
  // rows), filled in for just the visible page in local mode.
  const summariseContract = (c, legs, containerTypes, full) => ({
    id: c.id, contractNumber: c.contractNumber, contractRef: c.contractRef, carrierCode: c.carrierCode,
    namedAccount: c.namedAccount, dgAllowed: !!c.dgAllowed, validFrom: c.validFrom, validTo: c.validTo, status: c.status,
    // The sea legs: a Pick-up or Delivery leg isn't a route of its own (typed legs, 2026-11-07).
    routes: [...new Set(legs.filter(l => l.pol && l.pod && l.legType !== "Pick-up" && l.legType !== "Delivery").map(l => `${l.pol} › ${l.pod}`))],
    containerTypes,
    legText: legs.map(l => [l.pol, l.pod, l.polName, l.podName].join(" ")).join(" "),
    full,
  });

  async function loadContractSummaries() {
    if (await isRemote()) {
      // The service owns the data and caps a page at 200, so page through it.
      const all = [];
      for (let off = 0; ; off += 200) {
        const page = await callContractService("GET", `/internal/contracts?limit=200&offset=${off}`);
        const batch = page.results || [];
        all.push(...batch);
        if (batch.length === 0 || all.length >= page.total) break;
      }
      return all.map(c => summariseContract(c, c.legs || [], c.containerTypes || [], c));
    }
    const rows = (await query("SELECT * FROM contracts ORDER BY valid_from DESC, created_at DESC")).map(mapContract);
    const legsBy = {}, typesBy = {};
    (await query("SELECT contract_id, pol, pod, pol_name, pod_name, leg_type FROM contract_legs ORDER BY leg_order"))
      .forEach(l => { (legsBy[l.contract_id] ||= []).push({ pol: l.pol, pod: l.pod, polName: l.pol_name, podName: l.pod_name, legType: l.leg_type || "" }); });
    (await query("SELECT contract_id, container_type FROM contract_container_types"))
      .forEach(r => { (typesBy[r.contract_id] ||= []).push(r.container_type); });
    return rows.map(c => summariseContract(c, legsBy[c.id] || [], typesBy[c.id] || [], null));
  }

  app.get("/api/contracts/table", async (req, res) => {
    try {
      const { search = "", sort = "", asOf = "" } = req.query;
      let rows = await loadContractSummaries();
      // "Active as of" — the one non-column filter here, same rule the older list applies in SQL.
      if (String(asOf).trim()) rows = rows.filter(c => c.validFrom && c.validTo && c.validFrom <= asOf && c.validTo >= asOf);
      rows = applyColumnFilters(rows, req.query, CONTRACT_COLUMNS);
      rows = applySearch(rows, search, contractSearchText);
      rows = applySort(rows, sort, CONTRACT_SORTERS);
      const page = paginate(rows, req.query);
      const missing = page.results.filter(s => !s.full).map(s => s.id);
      if (missing.length > 0) {
        const ph = missing.map((_, i) => `$${i + 1}`).join(",");
        const hydrated = await hydrateContractRows(await query(`SELECT * FROM contracts WHERE id IN (${ph})`, missing));
        const byId = Object.fromEntries(hydrated.map(c => [c.id, c]));
        page.results.forEach(s => { if (!s.full) s.full = byId[s.id]; });
      }
      // A contract deleted between the two reads simply drops out of the page.
      ok(res, { ...page, results: page.results.map(s => s.full).filter(Boolean) });
    } catch (e) { err(res, e.message, e.status || 500); }
  });

  // Checklist source for each column header — MUST stay registered before /api/contracts/:id
  // (Express would otherwise read "filter-options" as an id). Built from every contract, ignoring
  // the list's own filters and paging, so a value just unchecked stays selectable.
  app.get("/api/contracts/filter-options", async (req, res) => {
    try { ok(res, filterOptions(await loadContractSummaries(), CONTRACT_COLUMNS)); }
    catch (e) { err(res, e.message, e.status || 500); }
  });

  // Pending-contract revalidation — MUST be before /api/contracts/:id
  app.get("/api/contracts/revalidate", async (req, res) => {
    if (await isRemote()) {
      try { return ok(res, await callContractService("GET", `/internal/contracts/revalidate?ref=${encodeURIComponent(req.query.ref || "")}`)); }
      catch (e) { return err(res, e.message, e.status || 502); }
    }
    const { ref = "" } = req.query;
    if (!ref.trim()) return ok(res, []);
    const rows = await query("SELECT * FROM contracts WHERE LOWER(contract_number) = LOWER($1) AND status = 'Active' ORDER BY valid_from DESC", [ref.trim()]);
    ok(res, await withContractArrays(rows.map(mapContract)));
  });

  // ─── Publish / Withdraw ─────────────────────────────────────────────────────
  // The plain status dropdown (edit form) can already flip Draft<->Active with zero validation
  // — nothing stopped an empty, dateless, or already-expired contract from being marked Active
  // and immediately becoming selectable (GET /api/contracts/match filters on status='Active'
  // alone). These two routes are the validated, guarded, audited path for that specific
  // transition — additive, not a replacement: the raw dropdown still works for every other
  // status change (e.g. Active -> On Hold) or as a manual override.
  app.post("/api/contracts/:id/publish", write, async (req, res) => {
    if (await isRemote()) {
      try { return ok(res, await callContractService("POST", `/internal/contracts/${req.params.id}/publish`, {})); }
      catch (e) { return err(res, e.message, e.status || 502); }
    }
    const [c] = await query("SELECT * FROM contracts WHERE id=$1", [req.params.id]);
    if (!c) return err(res, "Not found", 404);
    if (c.status !== "Draft") return err(res, `Only a Draft contract can be published (this one is ${c.status})`);
    const [{ n: rateCount }] = await query("SELECT COUNT(*) AS n FROM contract_rates WHERE contract_id=$1", [req.params.id]);
    const [{ n: legCount }]  = await query("SELECT COUNT(*) AS n FROM contract_legs  WHERE contract_id=$1", [req.params.id]);
    if (Number(rateCount) === 0) return err(res, "Add at least one rate before publishing");
    if (Number(legCount) === 0) return err(res, "Add at least one route leg before publishing");
    // Once this contract has any named routing, every leg must belong to one — an "orphan" leg
    // with no routing_id would never surface through GET /api/contracts/match (which groups
    // strictly by routing) once any routing exists, so it'd be silently unreachable dead data.
    const [{ n: routingCount }] = await query("SELECT COUNT(*) AS n FROM contract_routings WHERE contract_id=$1", [req.params.id]);
    if (Number(routingCount) > 0) {
      const [{ n: orphanLegs }] = await query("SELECT COUNT(*) AS n FROM contract_legs WHERE contract_id=$1 AND (routing_id IS NULL OR routing_id='')", [req.params.id]);
      if (Number(orphanLegs) > 0) return err(res, "Every leg must belong to a named routing once this contract has named routings — assign or remove the ungrouped leg(s) first");
    }
    if (!c.valid_from || !c.valid_to) return err(res, "Set both Valid From and Valid To before publishing");
    const today = new Date().toISOString().slice(0, 10);
    if (c.valid_to < today) return err(res, "Valid To is already in the past — update the validity window before publishing");
    await query("UPDATE contracts SET status='Active' WHERE id=$1", [req.params.id]);
    await logEntityEvent('contract', req.params.id, 'PUBLISHED', 'status', 'Draft', 'Active',
      JSON.stringify({ contractNumber: c.contract_number, carrierCode: c.carrier_code, rateCount: Number(rateCount), legCount: Number(legCount) }));
    ok(res, await withContractArrays(mapContract({ ...c, status: 'Active' })));
  });

  app.post("/api/contracts/:id/withdraw", write, async (req, res) => {
    if (await isRemote()) {
      // This service owns no shipments/allocations data — replicate the reference guard locally
      // (against the monolith's own tables) before ever calling the remote withdraw route.
      const reason = await referencedByShipmentOrAllocation(req.params.id);
      if (reason) return err(res, `${reason} — use On Hold instead of withdrawing it to Draft`);
      try { return ok(res, await callContractService("POST", `/internal/contracts/${req.params.id}/withdraw`, {})); }
      catch (e) { return err(res, e.message, e.status || 502); }
    }
    const [c] = await query("SELECT * FROM contracts WHERE id=$1", [req.params.id]);
    if (!c) return err(res, "Not found", 404);
    if (c.status !== "Active") return err(res, `Only an Active contract can be withdrawn to Draft (this one is ${c.status})`);
    const [shipmentInUse] = await query("SELECT id FROM shipments WHERE contract_id=$1 LIMIT 1", [req.params.id]);
    if (shipmentInUse) return err(res, "This contract is referenced by at least one shipment — use On Hold instead of withdrawing it to Draft");
    const [allocInUse] = await query("SELECT id FROM allocations WHERE contract_id=$1 LIMIT 1", [req.params.id]);
    if (allocInUse) return err(res, "This contract has a linked space configuration — use On Hold instead of withdrawing it to Draft");
    await query("UPDATE contracts SET status='Draft' WHERE id=$1", [req.params.id]);
    await logEntityEvent('contract', req.params.id, 'WITHDRAWN', 'status', 'Active', 'Draft',
      JSON.stringify({ contractNumber: c.contract_number, carrierCode: c.carrier_code }));
    ok(res, await withContractArrays(mapContract({ ...c, status: 'Draft' })));
  });

  app.get("/api/contracts/:id", async (req, res) => {
    if (await isRemote()) {
      try { return ok(res, await callContractService("GET", `/internal/contracts/${req.params.id}`)); }
      catch (e) { return err(res, e.message, e.status || 502); }
    }
    const [c] = await query("SELECT * FROM contracts WHERE id=$1", [req.params.id]);
    if (!c) return err(res, "Not found", 404);
    const legs     = await query("SELECT * FROM contract_legs  WHERE contract_id=$1 ORDER BY leg_order", [req.params.id]);
    const rates    = await query("SELECT * FROM contract_rates WHERE contract_id=$1 ORDER BY sort_order", [req.params.id]);
    const routings = await query("SELECT * FROM contract_routings WHERE contract_id=$1 ORDER BY sort_order", [req.params.id]);
    ok(res, await withContractArrays({ ...mapContract(c), legs: legs.map(mapLeg), rates: rates.map(mapRate), routings: routings.map(mapContractRouting) }));
  });

  app.post("/api/contracts", write, async (req, res) => {
    const norm = normalizePayload(req.body || {}, { routings: [], legs: [] });
    if (norm.duplicate) return err(res, duplicateLineError(norm.duplicate));
    if (norm.problems.length) return err(res, lineProblemsError(norm.problems));
    const commodity = await resolveCommodityTypes(req.body?.commodityTypes);
    if (commodity.error) return err(res, commodity.error);
    const signer = await signerOf(req.body || {});
    if (signer.error) return err(res, signer.error);
    if (await isRemote()) {
      try { return ok(res, await callContractService("POST", "/internal/contracts", { ...req.body, ...(signer.fields || {}), commodityTypes: commodity.value, routings: norm.routings, legs: norm.legs, rates: norm.rates }), 201); }
      catch (e) { return err(res, e.message, e.status || 502); }
    }
    const { contractNumber="", contractRef="", carrierCode="", namedAccountId="", namedAccount="",
            movementType="FCL", containerTypes=[], commodityTypes="", dgAllowed=false, imdgClasses=[],
            validFrom="", validTo="", currency="USD", status="Active", notes="" } = req.body;
    const { routings, legs, rates } = norm;
    const [dup] = await query("SELECT id FROM contracts WHERE contract_number=$1 AND contract_ref=$2 AND named_account_id=$3", [contractNumber, contractRef, namedAccountId]);
    if (dup) return err(res, `A contract with this number${contractRef ? ", reference" : ""}${namedAccountId ? ", and account" : ""} already exists (${dup.id})`);
    if (!CONTRACT_STATUSES.includes(status)) return err(res, `status must be one of: ${CONTRACT_STATUSES.join(", ")}`);
    const id = `CNTR-${uid()}`;
    const createdAt = new Date().toISOString();
    const effCommodityTypes = commodity.value;
    // container_types/imdg_classes no longer written here (TKT-5YYLNT) — saveContractContainerTypes/
    // saveContractImdgClasses below are the real write path now; the columns stay in the schema
    // (DEFAULT '[]', unused) rather than being dropped, matching this codebase's additive-only precedent.
    await query(`INSERT INTO contracts (id,contract_number,contract_ref,carrier_code,named_account_id,named_account,movement_type,dg_allowed,valid_from,valid_to,currency,status,notes,created_at,commodity_types)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [id, contractNumber, contractRef, carrierCode, namedAccountId, namedAccount, movementType,
           !!dgAllowed, validFrom, validTo, currency, status, notes, createdAt, effCommodityTypes]);
    await saveSigner(id, signer.fields);
    await saveContractContainerTypes(id, containerTypes);
    await saveContractImdgClasses(id, imdgClasses);
    const routingIds = await saveRoutings(id, routings);
    await saveLegs(id, legs, routingIds);
    await saveRates(id, rates, routingIds);
    const [c]  = await query("SELECT * FROM contracts WHERE id=$1", [id]);
    const lgs  = await query("SELECT * FROM contract_legs  WHERE contract_id=$1 ORDER BY leg_order", [id]);
    const rts  = await query("SELECT * FROM contract_rates WHERE contract_id=$1 ORDER BY sort_order", [id]);
    const rtgs = await query("SELECT * FROM contract_routings WHERE contract_id=$1 ORDER BY sort_order", [id]);
    await logEntityEvent('contract', id, 'CREATED', null, null, null,
      JSON.stringify({ contractNumber, contractRef, carrierCode, validFrom, validTo, status }));
    ok(res, await withContractArrays({ ...mapContract(c), legs: lgs.map(mapLeg), rates: rts.map(mapRate), routings: rtgs.map(mapContractRouting) }), 201);
  });

  app.put("/api/contracts/:id", write, async (req, res) => {
    const signer = await signerOf(req.body || {});
    if (signer.error) return err(res, signer.error);
    if (await isRemote()) {
      // The service owns no shipments, so the routing-in-use guard runs here first, against the
      // routings the service currently holds (same split as DELETE's reference guard below).
      try {
        const current = await callContractService("GET", `/internal/contracts/${req.params.id}`);
        const norm = normalizePayload(req.body || {}, { routings: current.routings || [], legs: current.legs || [] });
        if (norm.duplicate) return err(res, duplicateLineError(norm.duplicate));
        if (norm.problems.length) return err(res, lineProblemsError(norm.problems));
        const commodity = await resolveCommodityTypes(req.body?.commodityTypes);
        if (commodity.error) return err(res, commodity.error);
        const inUse = await routingsInUse((current.routings || []).map(r => r.id), norm.routings);
        if (inUse.length) return err(res, routingInUseError(inUse, Object.fromEntries((current.routings || []).map(r => [r.id, r.name]))), 409);
        return ok(res, await callContractService("PUT", `/internal/contracts/${req.params.id}`, { ...req.body, ...(signer.fields || {}), commodityTypes: commodity.value, routings: norm.routings, legs: norm.legs, rates: norm.rates }));
      }
      catch (e) { return err(res, e.message, e.status || 502); }
    }
    const { contractNumber="", contractRef="", carrierCode="", namedAccountId="", namedAccount="",
            movementType="FCL", containerTypes=[], commodityTypes="", dgAllowed=false, imdgClasses=[],
            validFrom="", validTo="", currency="USD", status="Active", notes="" } = req.body;
    const norm = normalizePayload(req.body, await storedRoutingState(req.params.id));
    if (norm.duplicate) return err(res, duplicateLineError(norm.duplicate));
    if (norm.problems.length) return err(res, lineProblemsError(norm.problems));
    const { routings, legs, rates } = norm;
    const commodity = await resolveCommodityTypes(commodityTypes);
    if (commodity.error) return err(res, commodity.error);
    const effCommodityTypes = commodity.value;
    const [dup] = await query("SELECT id FROM contracts WHERE contract_number=$1 AND contract_ref=$2 AND named_account_id=$3 AND id!=$4", [contractNumber, contractRef, namedAccountId, req.params.id]);
    if (dup) return err(res, `A contract with this number${contractRef ? ", reference" : ""}${namedAccountId ? ", and account" : ""} already exists (${dup.id})`);
    if (!CONTRACT_STATUSES.includes(status)) return err(res, `status must be one of: ${CONTRACT_STATUSES.join(", ")}`);
    const [oldRow] = await query("SELECT * FROM contracts WHERE id=$1", [req.params.id]);
    // expireStaleContracts() (below) only ever flips Active -> Expired as validTo passes — it
    // never reverses that. Found live: a contract auto-expired that way stayed stuck showing
    // Expired forever even after its validTo was edited into the future, since the edit form
    // just resubmits whatever status it still had (untouched by the user) and this route wrote
    // it verbatim. Mirrors the sweep's own condition, inverted — only auto-revives when the
    // caller is still submitting status='Expired' itself; an explicit different choice (Draft,
    // On Hold) made in the same edit is never overridden.
    //
    // Also requires oldRow.status was ALREADY 'Expired' before this edit — found live 2026-09-03:
    // without this, an operator explicitly choosing "Expired" from the dropdown on a Draft/Active
    // contract with no validTo set (a real, valid manual choice — e.g. marking a superseded
    // negotiation dead) got silently reverted to 'Active' instead, since the condition alone
    // can't distinguish "the sweep already set this and the edit form is just resubmitting it
    // untouched" from "the user is choosing Expired right now" — only the row's own PRE-edit
    // status can.
    const today = new Date().toISOString().slice(0, 10);
    const effStatus = (status === 'Expired' && oldRow?.status === 'Expired' && (!validTo || validTo >= today)) ? 'Active' : status;
    const oldRates = await query("SELECT * FROM contract_rates WHERE contract_id=$1", [req.params.id]);
    // Resolved BEFORE saveContractContainerTypes/saveContractImdgClasses delete/regenerate them
    // below — oldRow.container_types/imdg_classes are frozen (TKT-5YYLNT), no longer reliable.
    const oldContainerTypes = await getContractContainerTypes(req.params.id);
    const oldImdgClasses = await getContractImdgClasses(req.params.id);
    // Old routings' id -> name, resolved BEFORE saveRoutings deletes/regenerates them below —
    // needed to give oldRates a stable routingName for logRateDiffs' content key (see its own
    // comment: routing_id itself never survives a save, so name is the only comparable identity).
    const oldRoutingsById = Object.fromEntries(
      (await query("SELECT id, name FROM contract_routings WHERE contract_id=$1", [req.params.id])).map(r => [r.id, r.name])
    );
    const inUse = await routingsInUse(Object.keys(oldRoutingsById), routings);
    if (inUse.length) return err(res, routingInUseError(inUse, oldRoutingsById), 409);
    const updated = await query(`UPDATE contracts SET contract_number=$1,contract_ref=$2,carrier_code=$3,named_account_id=$4,named_account=$5,
      movement_type=$6,dg_allowed=$7,valid_from=$8,valid_to=$9,currency=$10,status=$11,notes=$12,commodity_types=$13
      WHERE id=$14 RETURNING id`,
      [contractNumber, contractRef, carrierCode, namedAccountId, namedAccount, movementType,
           !!dgAllowed, validFrom, validTo, currency, effStatus, notes, effCommodityTypes, req.params.id]);
    if (updated.length === 0) return err(res, "Not found", 404);
    await saveSigner(req.params.id, signer.fields);
    await saveContractContainerTypes(req.params.id, containerTypes);
    await saveContractImdgClasses(req.params.id, imdgClasses);
    const routingIds = await saveRoutings(req.params.id, routings);
    // Fallback correlation for a leg/rate that carries a stale routingId but no routingIndex
    // (see resolveRoutingId's own comment) — maps the OLD routing's name to its position in
    // THIS save's routings[] payload, so a leg/rate that was in "Via Rotterdam" before still
    // lands in "Via Rotterdam" after, even if the caller never touched the routings themselves.
    const newIndexByName = {};
    routings.forEach((r, i) => { if (r.name && !(r.name in newIndexByName)) newIndexByName[r.name] = i; });
    await saveLegs(req.params.id, legs, routingIds, oldRoutingsById, newIndexByName);
    await saveRates(req.params.id, rates, routingIds, oldRoutingsById, newIndexByName);
    const [c]  = await query("SELECT * FROM contracts WHERE id=$1", [req.params.id]);
    const lgs  = await query("SELECT * FROM contract_legs  WHERE contract_id=$1 ORDER BY leg_order", [req.params.id]);
    const rts  = await query("SELECT * FROM contract_rates WHERE contract_id=$1 ORDER BY sort_order", [req.params.id]);
    const rtgs = await query("SELECT * FROM contract_routings WHERE contract_id=$1 ORDER BY sort_order", [req.params.id]);
    await logContractFieldDiffs(req.params.id, oldRow, { contractNumber, contractRef, carrierCode, namedAccountId, namedAccount, movementType, containerTypes, dgAllowed, imdgClasses, validFrom, validTo, currency, status: effStatus, notes,
      signedByName: signer.fields ? signer.fields.signedByName : (oldRow?.signed_by_name || "") }, oldContainerTypes, oldImdgClasses);
    const oldRatesWithRoutingName = oldRates.map(r => ({ ...r, routingName: oldRoutingsById[r.routing_id] || '' }));
    const newRatesWithRoutingName = rates.map(r => ({
      ...r,
      routingName: (Number.isInteger(r.routingIndex) && routings[r.routingIndex]) ? (routings[r.routingIndex].name || '') : '',
    }));
    await logRateDiffs(req.params.id, oldRatesWithRoutingName, newRatesWithRoutingName);
    ok(res, await withContractArrays({ ...mapContract(c), legs: lgs.map(mapLeg), rates: rts.map(mapRate), routings: rtgs.map(mapContractRouting) }));
  });

  app.delete("/api/contracts/:id", write, async (req, res) => {
    if (await isRemote()) {
      const reason = await referencedByShipmentOrAllocation(req.params.id);
      if (reason) return err(res, `${reason} — set its status to Expired/On Hold instead of deleting`);
      try { return ok(res, await callContractService("DELETE", `/internal/contracts/${req.params.id}`)); }
      catch (e) { return err(res, e.message, e.status || 502); }
    }
    const [existing] = await query("SELECT * FROM contracts WHERE id=$1", [req.params.id]);
    if (!existing) return err(res, "Not found", 404);
    // shipments.contract_id still carries no FK constraint, and this app-level guard is checked
    // first regardless (a clean, specific error beats a raw Postgres FK-violation on the
    // allocations side) — without it a delete here would silently orphan every shipment/space-
    // config that still points at this id, and neither the contract route-matching endpoints nor
    // the contract-mismatch checks were ever built to handle a vanished contract, only an
    // Active/Draft/Expired one. Same "referenced — deactivate instead" pattern routes/offices.js
    // uses for the identical class of problem. allocations.contract_id itself gained a real FK
    // (2026-09 Space Configuration spec, gap #3) as a second line of defense — this guard should
    // still always fire first in practice.
    const [shipmentInUse] = await query("SELECT id FROM shipments WHERE contract_id=$1 LIMIT 1", [req.params.id]);
    if (shipmentInUse) return err(res, "This contract is referenced by at least one shipment — set its status to Expired/On Hold instead of deleting");
    const [allocInUse] = await query("SELECT id FROM allocations WHERE contract_id=$1 LIMIT 1", [req.params.id]);
    if (allocInUse) return err(res, "This contract has a linked space configuration — remove or reassign that configuration first");
    await query("DELETE FROM contracts WHERE id=$1", [req.params.id]);
    await logEntityEvent('contract', req.params.id, 'DELETED', null, null, null,
      JSON.stringify({ contractNumber: existing.contract_number, carrierCode: existing.carrier_code }));
    ok(res, { deleted: req.params.id });
  });

  // Entity events (shared endpoint — serves shipments via their own table, everything else via entity_events)
  app.get("/api/entity-events/:type/:id", async (req, res) => {
    if (req.params.type === 'shipment') {
      const rows = await query("SELECT * FROM shipment_events WHERE shipment_id=$1 ORDER BY occurred_at DESC", [req.params.id]);
      return ok(res, rows.map(r => ({
        id: r.id, entityType: 'shipment', entityId: r.shipment_id,
        eventType: r.event_type, field: r.field,
        oldValue: r.old_value, newValue: r.new_value,
        meta: r.meta ? (() => { try { return JSON.parse(r.meta); } catch { return r.meta; } })() : null,
        createdAt: r.occurred_at,
      })));
    }
    const rows = await query("SELECT * FROM entity_events WHERE entity_type=$1 AND entity_id=$2 ORDER BY created_at DESC", [req.params.type, req.params.id]);
    ok(res, rows.map(r => ({
      id: r.id, entityType: r.entity_type, entityId: r.entity_id,
      eventType: r.event_type, field: r.field,
      oldValue: r.old_value, newValue: r.new_value,
      meta: r.meta ? (() => { try { return JSON.parse(r.meta); } catch { return r.meta; } })() : null,
      createdAt: r.created_at,
    })));
  });
};
