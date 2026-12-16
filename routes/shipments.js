"use strict";
const ExcelJS = require("exceljs");
const { mainLegIndex } = require("../lib/mainLeg");
const { impliedPrincipal, followPrincipal, payerOf } = require("../lib/incoterm-principal");
const { freightTermsValue, incotermFreightTerms, followFreightTerms, freightTermOf } = require("../lib/payment-terms");
const { routeProblems, routeVerdict, refusal: routeRefusal } = require("../lib/route-rules");
const shipmentRules = require("../lib/validation/shipment");
const { nextContractRemoved } = require("../lib/contract-removed");
const { PACKAGE_CODES, TO_ORDER_MODES } = require("../lib/house-bl");
const dangerousGoods = require("../lib/dangerous-goods");
const reeferSettings = require("../lib/reefer-settings");
const { seaRouteFor } = require("../lib/sea-route");
const isoWeekLib = require("../lib/iso-week");
const { buildVgmDeclaration, retraction: vgmRetraction, vgmProblems } = require("../lib/carrier-integrations/dcsa-vgm-v1");
const { CONTAINER_EVENT_DCSA, ISO_CODE_PATTERN, isoLengthFt, isoEquipmentCode, sizeTypeOfIso, SEAL_SOURCE, containerSeals } = require("../lib/dcsa/codes");
// Consignee on the House B/L (TKT-C7EBU3 gap G11): "" named, CONSIGNEE "to order of", SHIPPER "to order".
const toOrderError = v => (TO_ORDER_MODES.includes(v) ? null : 'blToOrder must be "" (a named consignee), CONSIGNEE (to order of the consignee) or SHIPPER (to order)');

module.exports = function shipmentsRoutes(app, ctx) {
  const { query, transaction, ok, err, uid, auth, requireRole, isUniqueViolation, isForeignKeyViolation,
          mapShipment, mapShipmentLeg, mapContainer, mapContainerEvent, mapContainerPackage, mapAllocation, mapEdiMessage,
          mapShipmentParty, ADDITIONAL_PARTY_ROLES, mapSideOffice, canEditOfficeSide,
          officeSideOf, blockIfWrongSide, PARTY_ROLE_SIDE, resolveOfficeSideAccess, sideFromAccess,
          applyShipmentAccessFilter, syncShipmentFromLegs, importContractRates, autoImportContractCosts,
          broadcastMessage, broadcastEditLockChange, recomputeSpaceBadge, recomputeSpaceBadgesForAllocation, recomputeSpacePool, TEU_EXPR, screenShipmentById,
          logEvent, logEntityEvent, TRACKED_FIELDS, TRACKED_CTR_FIELDS, FREE_TIME_WARNING_DAYS,
          sanctionsMap, autoCompleteMilestone, ensureBookingCreated, toUsd,
          validCoord, GPS_LOC_TYPE, getSettings, callContractService, callMdmService, getCustomerRow,
          COST_LINE_EFFECTIVE_USD_SQL , commodityCodeError, UPLOADS_DIR, fs, path,
          LOCKED_SHIPMENT_STATUSES, lockedShipmentMessage, lockedShipmentError } = ctx;

  // What still runs on a shipment that is about to be cancelled (decided by the user 2026-10-09):
  // a carrier booking that is requested or confirmed, and a customs / security filing that has been
  // submitted, answered or not. A booking the carrier rejected, a filing the authority rejected and a
  // filing never submitted (Draft) aren't live. Each has to be cancelled first, so the cancellation
  // never leaves a booking or a filing standing at the carrier or the authority.
  const FILING_LABEL = { AES_EEI: "AES / EEI export filing", ISF_AMS: "ISF / AMS security filing" };
  async function activeItemsBlockingCancel(shipmentId) {
    const items = [];
    for (const b of await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1 AND status IN ('Pending','Confirmed') ORDER BY created_at", [shipmentId]))
      items.push({ kind: "booking", id: b.id, label: `Carrier booking${b.carrier_code ? ` with ${b.carrier_code}` : ""}${b.booking_ref ? ` · ${b.booking_ref}` : ""}`,
        status: b.last_response_status === "cancellation_requested" ? "Cancellation requested, waiting for the carrier"
          : b.status === "Pending" ? "Requested, no answer yet" : "Confirmed by the carrier" });
    for (const f of await query("SELECT * FROM customs_filings WHERE shipment_id=$1 AND status IN ('Filed','Accepted') ORDER BY created_at", [shipmentId]))
      items.push({ kind: "filing", id: f.id, filingType: f.filing_type, label: `${FILING_LABEL[f.filing_type] || f.filing_type}${f.filing_reference ? ` · ${f.filing_reference}` : ""}`,
        status: f.status === "Filed" ? "Submitted, no answer yet" : `Accepted${f.confirmation_number ? ` · ${f.confirmation_number}` : ""}` });
    return items;
  }

  // trade_manager and viewer are read-only on all shipment write operations
  const shipmentWrite = requireRole(["admin", "operator", "occ_bk"]);

  // Shared shipment-enrichment SELECT/JOIN fragment (bookingStatus, teu, overdueCount,
  // marginBuyUsd/marginSellUsd) — every route that returns a shipment row must compute these the
  // same way, or a route reading a narrower shape silently zeroes/nulls them instead of erroring.
  // Found live: GET/PUT /api/shipments/:id used to omit these joins entirely (only the list query
  // had them), and src/App.jsx merges that narrower response straight into shared app state
  // ({...s, ...fresh}) at several onRefresh call sites — including right after confirming a
  // carrier booking — silently flipping that shipment's in-memory bookingStatus to null (and
  // zeroing its teu/overdueCount/margin) until a full page reload. One fragment, three call
  // sites (list, GET/:id, PUT's re-select), instead of a third hand-copied version to drift again.
  const SHIPMENT_ENRICHMENT_SELECT = `
             COALESCE(buy.total, 0)  AS margin_buy_usd,
             COALESCE(sell.total, 0) AS margin_sell_usd,
             COALESCE(ms.overdue_count, 0) AS overdue_count,
             cb.status AS booking_status,
             cb.last_response_status AS booking_last_response,
             cb.requested_at AS booking_requested_at,
             cb.decided_at AS booking_decided_at,
             cb.changed_fields AS booking_changed_fields,
             cb.drift AS booking_drift,
             cb.confirmed_teu AS booking_confirmed_teu,
             COALESCE(ctr_teu.teu, 0) AS teu,
             sparts.n AS split_parts`;
  const SHIPMENT_ENRICHMENT_JOINS = `
      LEFT JOIN (SELECT shipment_id, SUM(${COST_LINE_EFFECTIVE_USD_SQL}) AS total
                 FROM shipment_cost_lines WHERE type='BUY' GROUP BY shipment_id) buy
             ON buy.shipment_id = s.id
      LEFT JOIN (SELECT shipment_id, SUM(${COST_LINE_EFFECTIVE_USD_SQL}) AS total
                 FROM shipment_cost_lines WHERE type='SELL' GROUP BY shipment_id) sell
             ON sell.shipment_id = s.id
      LEFT JOIN (SELECT shipment_id, COUNT(*) AS overdue_count
                 FROM shipment_milestones
                 WHERE estimated_date != '' AND estimated_date < CURRENT_DATE::text AND completed_at = ''
                 GROUP BY shipment_id) ms
             ON ms.shipment_id = s.id
      LEFT JOIN carrier_bookings cb ON cb.shipment_id = s.id
      LEFT JOIN (SELECT shipment_id, COALESCE(SUM(${TEU_EXPR()}),0) AS teu
                 FROM containers GROUP BY shipment_id) ctr_teu
             ON ctr_teu.shipment_id = s.id
      LEFT JOIN (SELECT COALESCE(split_from, id) AS root, COUNT(*) AS n
                 FROM shipments WHERE split_part IS NOT NULL GROUP BY COALESCE(split_from, id)) sparts
             ON s.split_part IS NOT NULL AND sparts.root = COALESCE(s.split_from, s.id)`;
  // Exposed via ctx (2026-09-12 QA finding) so routes/quotes.js's own shipment-returning route
  // (POST .../convert) can reuse the identical enrichment instead of a 4th hand-copied bare
  // SELECT * that would just recreate the same "one response quietly lags the others" bug this
  // shared fragment already exists to prevent. Safe: routes/shipments.js is required before
  // routes/quotes.js in server.js, so this is already set by the time quotes.js's factory runs.
  ctx.SHIPMENT_ENRICHMENT_SELECT = SHIPMENT_ENRICHMENT_SELECT;
  ctx.SHIPMENT_ENRICHMENT_JOINS = SHIPMENT_ENRICHMENT_JOINS;

  // Mirrors src/tokens.js's CONTRACT_PRESETS — frontend/backend don't share a module, same split
  // as ADDITIONAL_PARTY_ROLES/BOOKABLE_CARRIERS elsewhere in this app. Previously nothing
  // validated contractType server-side at all (only "non-empty string" was checked), so any
  // value could be stored — silently breaking every downstream check keyed on these 4 literal
  // strings (contract-mismatch detection, the Central-only rate-import path, the Dashboard's
  // Contract Consumption filter, the Pending-revalidation flow).
  const CONTRACT_TYPES = ["Pending", "SPOT", "Customer Own", "Central"];

  // Mirrors src/tokens.js's STATUSES — same split as CONTRACT_TYPES above (frontend/backend
  // don't share a module). Previously nothing validated shipments.status server-side at all, so
  // any string could be stored, silently breaking every downstream consumer keyed on these 5
  // literal values (dashboard status filters, the _overdue pseudo-filter's "not Completed/
  // Cancelled" check, the STATUS_CHANGED audit-log branch below, status_log inserts).
  const SHIPMENT_STATUSES = ["Active", "Pending", "Completed", "Cancelled", "Requires Review"];

  // Mirrors src/tokens.js's BL_RELEASE_TYPES — same split as CONTRACT_TYPES/SHIPMENT_STATUSES
  // above (frontend/backend don't share a module). '' (unset) is always allowed alongside these.
  const BL_RELEASE_TYPES = ["Original", "Telex Release", "Surrendered", "Seaway Bill"];

  const LEG_TO_MOT = { 'SEA': 'SEA', 'AIR': 'AIR', 'RAIL': 'RAIL', 'Pick-up': 'ROAD', 'Delivery': 'ROAD', 'Feeder': 'SEA' };

  // Classified-location GPS Coordinates loc-type — a SEA leg always needs a real port, so it's
  // never eligible; a Pick-up/Delivery leg in GPS mode blanks its UN/LOCODE and carries lat/lng
  // instead. Resolved server-side (not just trusted from the frontend) so switching back out of
  // GPS mode always clears any stale coordinates at the single source of truth. Gated on legType,
  // not mot — the Leg Type selector (ShipmentFormPage.jsx) only updates legType/movementType on
  // change, never mot, so a leg just switched from SEA to Pick-up/Delivery still carries its old
  // mot='SEA' in the very same save — found live via CDP verification of this exact flow.
  const resolveLegPoint = (legType, locType, code, lat, lng) => {
    if (locType !== GPS_LOC_TYPE) return { code: (code || '').toUpperCase(), lat: null, lng: null };
    if (legType === 'SEA') return { error: "A SEA leg cannot use GPS Coordinates — it must have a real port" };
    return {
      code: '',
      lat: lat === '' || lat == null ? null : Number(lat),
      lng: lng === '' || lng == null ? null : Number(lng),
    };
  };

  // A SEA leg runs terminal to terminal: both its ends are stored as Terminal whatever was sent
  // (agreed 2026-11-03; src/utils/legLocation.js legLocType is the screen's copy). Getting to or from
  // a container yard, CFS or door is a Pick-up or Delivery leg of its own. GPS Coordinates stays a
  // refusal (resolveLegPoint): it says the leg has no port at all, which a SEA leg can't be.
  const seaLegLocType = (legType, locType) => legType === 'SEA' && locType !== GPS_LOC_TYPE ? 'Terminal' : locType;

  // Organization Model Enhancement Epic 3 — re-screens a shipment whenever an additional party
  // (shipment_parties) is added/reassigned/removed, since screenShipmentById now covers all 9
  // of those roles too, not just the 4 fixed columns. Honors the same "don't silently overwrite
  // a compliance officer's override" guard the shipment PUT route's own re-screen already uses.
  const maybeRescreen = async shipmentId => {
    if (sanctionsMap.size === 0) return;
    const [prev] = await query("SELECT result, overridden_at FROM shipment_screenings WHERE shipment_id=$1", [shipmentId]);
    const isOverridden = prev?.result === 'CLEAR' && prev?.overridden_at;
    if (!isOverridden) await screenShipmentById(shipmentId);
  };

  // The carrier's offices (booking, import office, billing per side) are picked by ctx.carrierOffices (§8.53) when a
  // shipment is created and again when its carrier or a port changes — they replaced the Line Agent parties.

  const checkDgPolicy = async (shipmentId, isDg, dgClass) => {
    if (!isDg || !dgClass) return null;
    const [shipment] = await query("SELECT contract_id, contract_ref FROM shipments WHERE id=$1", [shipmentId]);
    if (!shipment?.contract_id) return null;
    let contract;
    if (((await getSettings()).contract_source || "local") === "remote") {
      try {
        const c = await callContractService("GET", `/internal/contracts/${shipment.contract_id}`);
        contract = { dg_allowed: !!c.dgAllowed, imdg_classes: JSON.stringify(c.imdgClasses || []), contract_number: c.contractNumber };
      } catch { return null; } // an unreachable/vanished remote contract can't be checked either way — same "don't disprove it" default used elsewhere
    } else {
      const [row] = await query("SELECT dg_allowed, contract_number FROM contracts WHERE id=$1", [shipment.contract_id]);
      if (!row) return null;
      // imdg_classes lives in the contract_imdg_classes junction table now (TKT-5YYLNT) —
      // the contracts.imdg_classes column is frozen/no longer written to.
      const classes = (await query("SELECT imdg_class FROM contract_imdg_classes WHERE contract_id=$1", [shipment.contract_id])).map(r => r.imdg_class);
      contract = { dg_allowed: row.dg_allowed, imdg_classes: JSON.stringify(classes), contract_number: row.contract_number };
    }
    if (!contract) return null;
    if (!contract.dg_allowed)
      return `Contract ${contract.contract_number} does not permit DG cargo`;
    const allowed = JSON.parse(contract.imdg_classes || "[]");
    if (allowed.length > 0 && !allowed.includes(dgClass))
      return `IMO class ${dgClass} is not permitted under contract ${contract.contract_number} (allowed: ${allowed.join(", ")})`;
    return null;
  };

  // Demurrage and Detention are two commercially distinct charge types, each with its own
  // free-time allowance and carrier tariff — Demurrage is terminal DWELL TIME on a loaded
  // container (Gate In -> Sailed at origin, Discharged -> Gate Out at destination); Detention
  // is how long the carrier's EQUIPMENT is held outside the terminal (Empty Pickup -> Gate In
  // at origin — the shipper holding an empty box before stuffing/returning it; Gate Out ->
  // Empty Return at destination — the consignee holding a delivered box before returning it
  // empty). The original v0.30.0 model only ever computed the demurrage pair under a generic
  // "free time" name (self-flagged as an assumption needing review) — this now computes both,
  // independently, from the same container_events log.
  const freeTimeWindow = (freeDays, startAt, closeAt, warnDays) => {
    if (freeDays == null) return { state: 'no-window', expiresAt: null, daysRemaining: null };
    const startParsed = startAt ? new Date(startAt) : null;
    if (!startParsed || isNaN(startParsed)) return { state: 'not-started', expiresAt: null, daysRemaining: null };
    const expiresAt = new Date(startParsed.getTime() + freeDays * 86400000);
    const closeParsed = closeAt ? new Date(closeAt) : null;
    if (closeParsed && !isNaN(closeParsed)) {
      const daysRemaining = Math.round((expiresAt - closeParsed) / 86400000);
      return { state: daysRemaining >= 0 ? 'closed-ok' : 'closed-late', expiresAt: expiresAt.toISOString().slice(0, 10), daysRemaining };
    }
    const today = new Date(new Date().toISOString().slice(0, 10));
    const daysRemaining = Math.round((expiresAt - today) / 86400000);
    const state = daysRemaining < 0 ? 'red' : daysRemaining <= warnDays ? 'amber' : 'ok';
    return { state, expiresAt: expiresAt.toISOString().slice(0, 10), daysRemaining };
  };

  // eventsByType: { [eventType]: occurredAt } for ONE container's events (latest
  // occurrence per type, since a type could in principle be logged more than once).
  const deriveFreeTime = (ctr, eventsByType, latest) => ({
    ...(() => { const w = freeTimeWindow(ctr.origin_free_time_days, eventsByType['Gate In'], eventsByType['Sailed'], FREE_TIME_WARNING_DAYS);
      return { originDemurrageState: w.state, originDemurrageExpiresAt: w.expiresAt, originDemurrageDaysRemaining: w.daysRemaining }; })(),
    ...(() => { const w = freeTimeWindow(ctr.dest_free_time_days, eventsByType['Discharged'], eventsByType['Gate Out'], FREE_TIME_WARNING_DAYS);
      return { destDemurrageState: w.state, destDemurrageExpiresAt: w.expiresAt, destDemurrageDaysRemaining: w.daysRemaining }; })(),
    ...(() => { const w = freeTimeWindow(ctr.origin_detention_free_days, eventsByType['Empty Pickup'], eventsByType['Gate In'], FREE_TIME_WARNING_DAYS);
      return { originDetentionState: w.state, originDetentionExpiresAt: w.expiresAt, originDetentionDaysRemaining: w.daysRemaining }; })(),
    ...(() => { const w = freeTimeWindow(ctr.dest_detention_free_days, eventsByType['Gate Out'], eventsByType['Empty Return'], FREE_TIME_WARNING_DAYS);
      return { destDetentionState: w.state, destDetentionExpiresAt: w.expiresAt, destDetentionDaysRemaining: w.daysRemaining }; })(),
    latestEventType: latest?.type || '', latestEventLocation: latest?.location || '', latestEventAt: latest?.at || '',
  });

  // Groups a flat container_events result set (batched across many containers)
  // into per-container { byType, latest } — one query total instead of N+1.
  const groupContainerEvents = rows => {
    const byContainer = {};
    for (const r of rows) {
      const g = (byContainer[r.container_id] ??= { byType: {}, latest: null });
      g.byType[r.event_type] = r.occurred_at;
      if (!g.latest || r.occurred_at >= g.latest.at) g.latest = { type: r.event_type, location: r.location || '', at: r.occurred_at };
    }
    return byContainer;
  };

  // ─── Shipments ─────────────────────────────────────────────────────────────

  // shipment.pol/pod are the journey's overall DOOR-TO-DOOR bookends — for a shipment
  // with a Door pickup and/or a trucked final Delivery leg, that's not the same as the
  // real SEA leg's pol/pod (e.g. a Delivery leg to an inland city like Chicago shows up
  // as shipment.pod, even though the actual sea Port of Discharge is New York). Several
  // single-shipment views (RouteSummaryBar, ShipmentHeaderBar, the sailing search on
  // ShipmentSchedulesPage) already resolve this themselves by self-fetching legs — this
  // does the same resolution in bulk for the shipments LIST, one batched query across
  // all shipments instead of N+1 (same pattern as the container-events join above).
  const resolveSeaPorts = async shipmentIds => {
    if (!shipmentIds.length) return {};
    const ph = shipmentIds.map((_, i) => `$${i + 1}`).join(',');
    const legs = await query(`
      SELECT shipment_id, pol, pod FROM shipment_legs
      WHERE leg_type='SEA' AND shipment_id IN (${ph})
      ORDER BY leg_order ASC
    `, shipmentIds);
    const bySeaShipment = {};
    for (const l of legs) {
      const g = (bySeaShipment[l.shipment_id] ??= { seaPol: l.pol, seaPod: l.pod });
      g.seaPod = l.pod; // last SEA leg in leg_order wins
    }
    const codes = [...new Set(Object.values(bySeaShipment).flatMap(g => [g.seaPol, g.seaPod]).filter(Boolean))];
    const names = {};
    // mdm_source branch added 2026-09-03 (audit-found bypass — this used to always read the
    // local port_locations table regardless of the toggle, on the highest-traffic read in this
    // class: the main shipments list). The MDM service's own /internal/port-locations gained an
    // ids= bulk filter this pass specifically to back this call without an N+1 per port code.
    if (codes.length) {
      if (((await getSettings()).mdm_source || "local") === "remote") {
        try {
          const rows = await callMdmService("GET", `/internal/port-locations?ids=${codes.map(encodeURIComponent).join(',')}`);
          (rows || []).forEach(r => { names[r.unlocode] = r.name; });
        } catch { /* leave names empty — same clean-degrade every other remote MDM lookup in this codebase uses on failure */ }
      } else {
        const cph = codes.map((_, i) => `$${i + 1}`).join(',');
        (await query(`SELECT unlocode, name FROM port_locations WHERE unlocode IN (${cph})`, codes))
          .forEach(r => { names[r.unlocode] = r.name; });
      }
    }
    for (const g of Object.values(bySeaShipment)) {
      g.seaPolName = names[g.seaPol] || '';
      g.seaPodName = names[g.seaPod] || '';
    }
    return bySeaShipment;
  };

  // Base enriched query + access filter shared by the list route and filter-options below —
  // written once here so the two can't independently drift (the "two engines disagreeing" bug
  // class this codebase has hit before). Returns the full, access-scoped, mapped shipment set;
  // callers layer their own status/carrier/etc. filters, sort, and pagination on top.
  // A shipment's sea legs when it transships (two or more): each in sailing order with its role, MAIN
  // for the leg with the longest transit (lib/mainLeg.js) and FEEDER for the others — what the header
  // and sidebar show as "<main vessel> via <hub>, feeder <vessel>" (agreed 2026-10-21). Map of
  // shipment id → { mainIndex, legs }; a shipment with one sea leg or none isn't in it.
  async function transshipmentsOf(ids) {
    const out = new Map();
    if (!ids.length) return out;
    const legs = await query(`SELECT shipment_id, pol, pod, vessel, voyage, etd, eta, leg_type, mot FROM shipment_legs
      WHERE shipment_id IN (${ids.map((_, i) => `$${i + 1}`).join(",")}) ORDER BY shipment_id, leg_order`, ids);
    const bySea = new Map();
    for (const l of legs) {
      if (!(l.leg_type ? l.leg_type === "SEA" : l.mot === "SEA")) continue;
      if (!bySea.has(l.shipment_id)) bySea.set(l.shipment_id, []);
      bySea.get(l.shipment_id).push(l);
    }
    for (const [id, sea] of bySea) {
      if (sea.length < 2) continue;
      const mainIndex = mainLegIndex(sea);
      out.set(id, { mainIndex, legs: sea.map((l, i) => ({ pol: l.pol || "", pod: l.pod || "", vessel: l.vessel || "", voyage: l.voyage || "",
        etd: String(l.etd || "").slice(0, 10), eta: String(l.eta || "").slice(0, 10), role: i === mainIndex ? "MAIN" : "FEEDER" })) });
    }
    return out;
  }

  const loadVisibleShipments = async (user, req) => {
    const rows = await query(`
      SELECT s.*,
             p1.name AS pol_name,
             p2.name AS pod_name,
             emo.code AS emo_office_code, emo.name AS emo_office_name,
             imo.code AS imo_office_code, imo.name AS imo_office_name,
             ctrl.code AS controlling_office_code, ctrl.name AS controlling_office_name,
             ${SHIPMENT_ENRICHMENT_SELECT}
      FROM shipments s
      LEFT JOIN port_locations p1 ON p1.unlocode = s.pol
      LEFT JOIN port_locations p2 ON p2.unlocode = s.pod
      LEFT JOIN offices emo  ON emo.id  = s.emo_office_id
      LEFT JOIN offices imo  ON imo.id  = s.imo_office_id
      LEFT JOIN offices ctrl ON ctrl.id = s.controlling_office_id
      ${SHIPMENT_ENRICHMENT_JOINS}
      ORDER BY s.created_at DESC
    `);
    const seaPorts = await resolveSeaPorts(rows.map(r => r.id));
    const transships = await transshipmentsOf(rows.map(r => r.id));
    // The Booking column (booking escalations, Epic TKT-ASIYFL): the carrier booking and the latest
    // escalation, worked out once per row by lib/booking-escalations.js.
    const be = ctx.bookingEscalations;
    const cfg = await be.settings();
    const { byShipment: escs, booked } = await be.latestByShipment();
    const mapped = rows.map(r => {
      const s = { ...mapShipment(r), ...(seaPorts[r.id] || { seaPol: r.pol, seaPod: r.pod, seaPolName: r.pol_name || '', seaPodName: r.pod_name || '' }) };
      const esc = escs.get(r.id);
      const place = !esc ? "" : ["occ_ay", "occ_bk"].includes(esc.holder_role) ? s.emoOfficeName : esc.holder_role === "ccl_co" ? s.imoOfficeName : s.tradeLane;
      return { ...s, transshipment: transships.get(r.id) || null, bookingState: be.bookingStateOf(r, esc, esc ? booked.has(esc.id) : false, cfg, place) };
    });
    const visible = await applyShipmentAccessFilter(mapped, user, req);
    // Office-Side Permissions Epic (TKT-Z0LB0W), Phase 3 (TKT-5W24J7) — App.jsx's own
    // load-everything-once-into-state model means THIS list is the actual data source every
    // shipment detail sub-page's `shipment` prop comes from (not a fresh per-page GET), so
    // myOfficeSide has to live here, not just on the single-shipment route below. Resolved ONCE
    // per request (resolveOfficeSideAccess), not once per row — sideFromAccess itself is a cheap
    // synchronous comparison.
    const access = await resolveOfficeSideAccess(user, req);
    return visible.map(s => ({ ...s, myOfficeSide: sideFromAccess(access, s) }));
  };

  // Same rounding the frontend applies (ShipmentsPage.jsx's Margin column) — kept in one place so
  // the filter-options checklist's values and the list route's own margin filter can never
  // disagree with what's actually rendered. "—" covers both "no cost/revenue data at all" and
  // "revenue is zero" (division would be undefined), matching the frontend's own two-case fallback.
  const marginBucket = s => {
    const buy = s.marginBuyUsd || 0, sell = s.marginSellUsd || 0;
    if (buy === 0 && sell === 0) return '—';
    const pct = sell > 0 ? Math.round(((sell - buy) / sell) * 1000) / 10 : null;
    return pct != null ? String(pct) : '—';
  };

  // Comma-separated multi-value match, backward compatible with every existing single-value
  // caller ("Active".split(',') is just ["Active"]) — replaces what used to be five independent
  // single-value `===` filters (status, carrier) plus adds the same treatment to every other
  // filterable column at once.
  //
  // Express turns a REPEATED query key (?status=A&status=B) into an array, not a string — this
  // endpoint's own wire format is comma-joined (?status=A,B), but a caller sending the other
  // shared-table convention by mistake used to crash the whole request with a 500 (param.split is
  // not a function) rather than just not matching. Accept both shapes (2026-09-23 QA finding).
  const multiFilter = (arr, param, getter) => {
    if (!param) return arr;
    const values = Array.isArray(param) ? param : param.split(',');
    return arr.filter(s => values.includes(String(getter(s))));
  };

  app.get("/api/shipments/filter-options", async (req, res) => {
    const visible = await loadVisibleShipments(req.user, req);
    const distinct = get => [...new Set(visible.map(get).filter(v => v !== null && v !== undefined && v !== ''))];

    const polNames = {}, podNames = {};
    visible.forEach(s => {
      if (s.pol && !polNames[s.pol]) polNames[s.pol] = s.polName || '';
      if (s.pod && !podNames[s.pod]) podNames[s.pod] = s.podName || '';
    });

    const MAX_ID_OPTIONS = 2000;
    const allIds = distinct(s => s.id).sort();

    ok(res, {
      pol: distinct(s => s.pol).sort(), polNames,
      pod: distinct(s => s.pod).sort(), podNames,
      carrier: distinct(s => s.carrierCode).sort(),
      contractType: distinct(s => s.contractType).sort(),
      status: distinct(s => s.status).sort(),
      routingTerm: distinct(s => s.routingTerm).sort(),
      tradeLane: distinct(s => s.tradeLane).sort(),
      teu: distinct(s => String(s.teu)).sort((a, b) => Number(a) - Number(b)),
      margin: [...new Set(visible.map(marginBucket))].sort((a, b) => {
        if (a === '—') return 1; if (b === '—') return -1; // "—" always last, not sorted as 0
        return Number(a) - Number(b);
      }),
      id: allIds.slice(0, MAX_ID_OPTIONS),
      idTruncated: allIds.length > MAX_ID_OPTIONS,
      booking: BOOKING_ORDER.filter(l => visible.some(s => s.bookingState?.label === l)),
    });
  });

  // The Booking column's values in the order the checklist shows them (booking escalations).
  const BOOKING_ORDER = ["Escalated", "Instructions ready", "Rejected", "Confirmed with changes", "No answer", "Update requested",
    "Impossible", "Waiting for carrier", "Confirmed", "Not sent", "Cancelled"];
  // Shipments whose escalation is waiting for the caller: they hold the role it's with, for this
  // shipment's side or lane (the same rule as GET /api/escalations/mine).
  async function escalatedToMe(list, req) {
    const roles = Array.isArray(req.user?.roles) ? req.user.roles : [];
    const ids = new Set();
    for (const s of list) {
      const holder = s.bookingState?.holderRole;
      if (holder && roles.includes(holder) && await ctx.bookingEscalations.canActAs(req.user, req, holder, s)) ids.add(s.id);
    }
    return ids;
  }

  app.get("/api/shipments", async (req, res) => {
    let filtered = await loadVisibleShipments(req.user, req);
    // Pagination is opt-in (TKT-UAJGR3) — every existing caller (App.jsx's own load-everything-
    // once-into-state model, Command Center, Dashboard, AI Assistant tools) omits limit/offset and
    // keeps getting today's exact bare-array response, so nothing breaks. Only a caller that
    // explicitly asks for a page gets the {results,total,limit,offset} shape back. Sliced after
    // the access filter (not a SQL LIMIT) since that filter is JS/header-driven and can't safely
    // run after truncation without risking a wrong or short page.
    if (req.query.limit === undefined && req.query.offset === undefined) {
      return ok(res, filtered);
    }
    // status/carrier/search/sort were the original pagination-standardization pass's filters
    // (verbatim port of what used to be purely client-side logic in ShipmentsPage.jsx); every
    // other column below was added for that page's Excel-style column-header filters — each
    // accepts a comma-separated list of values (multiFilter), backward compatible with the single
    // values these first two already sent.
    const today = new Date().toISOString().slice(0, 10);
    // Booking quick filters' counts, over everything the caller can see (not narrowed by the other filters).
    const mine = await escalatedToMe(filtered, req);
    const bookingCounts = {};
    for (const s of filtered) { const l = s.bookingState?.label; if (l) bookingCounts[l] = (bookingCounts[l] || 0) + 1; }
    filtered = multiFilter(filtered, req.query.booking, s => s.bookingState?.label);
    if (req.query.escalatedToMe === "1") filtered = filtered.filter(s => mine.has(s.id));
    if (req.query.status === "_overdue") {
      filtered = filtered.filter(s => s.etd && s.etd < today && s.status !== "Completed" && s.status !== "Cancelled");
    } else {
      filtered = multiFilter(filtered, req.query.status, s => s.status);
    }
    filtered = multiFilter(filtered, req.query.carrier,      s => s.carrierCode);
    filtered = multiFilter(filtered, req.query.contractType, s => s.contractType);
    filtered = multiFilter(filtered, req.query.pol,          s => s.pol);
    filtered = multiFilter(filtered, req.query.pod,          s => s.pod);
    filtered = multiFilter(filtered, req.query.routingTerm,  s => s.routingTerm);
    filtered = multiFilter(filtered, req.query.tradeLane,    s => s.tradeLane);
    filtered = multiFilter(filtered, req.query.teu,          s => String(s.teu));
    filtered = multiFilter(filtered, req.query.margin,       marginBucket);
    filtered = multiFilter(filtered, req.query.id,           s => s.id);
    if (req.query.search) {
      const q = req.query.search.toLowerCase();
      filtered = filtered.filter(s =>
        s.id.toLowerCase().includes(q) || s.pol.toLowerCase().includes(q) || s.pod.toLowerCase().includes(q)
        || (s.seaPol || '').toLowerCase().includes(q) || (s.seaPod || '').toLowerCase().includes(q)
        || (s.bookingRef || '').toLowerCase().includes(q) || (s.blNumber || '').toLowerCase().includes(q));
    }
    const SORTERS = {
      etd_asc:  (a, b) => (a.etd || "9").localeCompare(b.etd || "9"),
      etd_desc: (a, b) => (b.etd || "0").localeCompare(a.etd || "0"),
      eta_asc:  (a, b) => (a.eta || "9").localeCompare(b.eta || "9"),
      teu_desc: (a, b) => b.teu - a.teu,
      status:   (a, b) => (a.status || "").localeCompare(b.status || ""),
    };
    if (SORTERS[req.query.sort]) filtered = [...filtered].sort(SORTERS[req.query.sort]);

    const lim = Math.min(parseInt(req.query.limit) || 50, 500), off = parseInt(req.query.offset) || 0;
    ok(res, { results: filtered.slice(off, off + lim), total: filtered.length, limit: lim, offset: off, bookingCounts, escalatedToMe: mine.size });
  });

  app.get("/api/shipments/compliance-hits", async (req, res) => {
    const rows = await query(`
      SELECT s.*, p1.name AS pol_name, p2.name AS pod_name,
             ss.result AS scr_result, ss.hits AS scr_hits, ss.screened_at, ss.overridden_at
      FROM shipments s
      JOIN shipment_screenings ss ON ss.shipment_id = s.id
      LEFT JOIN port_locations p1 ON p1.unlocode = s.pol
      LEFT JOIN port_locations p2 ON p2.unlocode = s.pod
      WHERE ss.result = 'HIT'
      ORDER BY ss.screened_at DESC
    `);
    ok(res, rows.map(r => ({
      ...mapShipment(r),
      screening: {
        result: r.scr_result,
        hits: JSON.parse(r.scr_hits || '[]'),
        screenedAt: r.screened_at,
        overriddenAt: r.overridden_at || null,
      },
    })));
  });

  app.get("/api/shipments/:id", async (req, res) => {
    const [row] = await query(`
      SELECT s.*, p1.name AS pol_name, p2.name AS pod_name,
             emo.code AS emo_office_code, emo.name AS emo_office_name,
             imo.code AS imo_office_code, imo.name AS imo_office_name,
             ctrl.code AS controlling_office_code, ctrl.name AS controlling_office_name,
             ${SHIPMENT_ENRICHMENT_SELECT}
      FROM shipments s
      LEFT JOIN port_locations p1 ON p1.unlocode = s.pol
      LEFT JOIN port_locations p2 ON p2.unlocode = s.pod
      LEFT JOIN offices emo  ON emo.id  = s.emo_office_id
      LEFT JOIN offices imo  ON imo.id  = s.imo_office_id
      LEFT JOIN offices ctrl ON ctrl.id = s.controlling_office_id
      ${SHIPMENT_ENRICHMENT_JOINS}
      WHERE s.id = $1
    `, [req.params.id]);
    if (!row) return err(res, "Not found", 404);
    const s = mapShipment(row);
    if (!(await applyShipmentAccessFilter([s], req.user, req)).length) return err(res, "Not found", 404);
    s.myOfficeSide = await officeSideOf(req.user, s, req);
    s.transshipment = (await transshipmentsOf([s.id])).get(s.id) || null;
    // The sea legs' ports beside the route's ends (lib/sea-route.js), as the Shipments list carries them: the printed
    // documents' "Port of Loading" / "Port of Discharge" (send audit, 2026-11-24 — a Pick-up leg printed the pick-up town).
    const route = await seaRouteFor(query, row);
    const names = route.pol === s.pol && route.pod === s.pod ? [] : await query("SELECT unlocode, name FROM port_locations WHERE unlocode IN ($1,$2)", [route.pol, route.pod]);
    const nameOf = code => names.find(n => n.unlocode === code)?.name || "";
    Object.assign(s, { seaPol: route.pol, seaPod: route.pod,
      seaPolName: route.pol === s.pol ? s.polName : nameOf(route.pol), seaPodName: route.pod === s.pod ? s.podName : nameOf(route.pod) });
    ok(res, s);
  });

  // Global-pagination shape ({results, total, limit, offset}) — same contract as every other
  // paginated list endpoint (GET /api/contracts, /api/port-locations, etc). types/search/dateRange
  // filter server-side so `total` always reflects what's actually being paged through, not just
  // the unfiltered row count.
  app.get("/api/shipments/:id/events", async (req, res) => {
    const { limit = "50", offset = "0", types = "", search = "", dateRange = "", sort = "desc" } = req.query;
    const lim = Math.min(parseInt(limit) || 50, 200), off = parseInt(offset) || 0;
    const clauses = [];
    const params = [];
    const p = v => { params.push(v); return `$${params.length}`; };
    clauses.push(`shipment_id=${p(req.params.id)}`);
    if (types.trim()) {
      const typeList = types.split(",").map(t => t.trim()).filter(Boolean);
      if (typeList.length) clauses.push(`event_type IN (${typeList.map(t => p(t)).join(",")})`);
    }
    if (dateRange === "today") {
      clauses.push(`occurred_at >= ${p(new Date().toISOString().slice(0, 10))}`);
    } else if (dateRange === "7d") {
      clauses.push(`occurred_at >= ${p(new Date(Date.now() - 7 * 86400000).toISOString())}`);
    }
    if (search.trim()) {
      const s = `%${search.trim()}%`;
      clauses.push(`(field ILIKE ${p(s)} OR old_value ILIKE ${p(s)} OR new_value ILIKE ${p(s)} OR meta ILIKE ${p(s)} OR event_type ILIKE ${p(s)})`);
    }
    const where = "WHERE " + clauses.join(" AND ");
    const [{ n: total }] = await query(`SELECT COUNT(*) AS n FROM shipment_events ${where}`, params);
    const dir = sort === "asc" ? "ASC" : "DESC";
    const rows = await query(`SELECT * FROM shipment_events ${where} ORDER BY occurred_at ${dir} LIMIT ${p(lim)} OFFSET ${p(off)}`, params);
    ok(res, {
      results: rows.map(r => ({
        id: r.id, shipmentId: r.shipment_id,
        eventType: r.event_type, field: r.field,
        oldValue: r.old_value, newValue: r.new_value,
        actor: r.actor, occurredAt: r.occurred_at,
        meta: r.meta ? JSON.parse(r.meta) : {},
      })),
      total: Number(total), limit: lim, offset: off,
    });
  });

  app.get("/api/shipments/:id/status-log", async (req, res) => {
    const rows = await query(
      "SELECT * FROM status_log WHERE shipment_id=$1 ORDER BY changed_at ASC", [req.params.id]
    );
    ok(res, rows.map(r => ({
      id: r.id, shipmentId: r.shipment_id,
      fromStatus: r.from_status, toStatus: r.to_status,
      changedAt: r.changed_at, changedBy: r.changed_by,
    })));
  });

  // How the space configuration was picked in the contract picker (Dashboard → Contract Consumption
  // breakdown: steered vs not). '' = not recorded.
  const SPACE_SELECTIONS = ["", "suggested", "direct", "overbooked"];
  // Never fails the save it follows: a verdict that can't be worked out is simply not recorded.
  const recordSteering = async (id, req, { reasonOnly = false } = {}) => {
    try { await ctx.whereToBook?.recordVerdict(id, { reason: req.body?.steeringReason, reasonOnly, actor: req.user?.name || req.user?.email || "" }); }
    catch (e) { console.error(`Steering verdict ${id}:`, e.message); }
  };

  app.post("/api/shipments", shipmentWrite, async (req, res) => {
    const { pol, pod, carrierCode, contractType, contractNotes = "", status = "Active",
            etd = "", eta = "", bookingRef = "", blNumber = "", blReleaseType = "", masterBlNumber = "", masterBlReleaseType = "", coloadTariffReference = "", vessel = "", voyage = "",
            incoterm = "", vesselImo = "", contractId = "", contractRef = "", commodityCode = "",
            shipperId = "", shipperName = "", consigneeId = "", consigneeName = "",
            principalId: sentPrincipalId = "", principalName: sentPrincipalName = "",
            allocationId = "", spaceSkipReason = "", spaceOverageReason = "",
            freightTerms: sentFreightTerms = "", movementType = "FCL", serviceType = "Port-to-Port",
            placeOfReceipt = "", placeOfDelivery = "", cargoReadyDate = null,
            notifyId = "", notifyName = "",
            declaredValue = null, declaredValueCurrency = "USD",
            controllingOfficeId = null,
            contractRoutingId = "" } = req.body;
    // No principal sent: the one the incoterm implies (lib/incoterm-principal.js: C/D terms the shipper, E/F the consignee),
    // so an API call or an import gets the same principal the New Shipment form would have filled in (2026-11-13). One sent
    // by name only is the caller's too (audit D5).
    const principalSent = !!sentPrincipalId || !!String(sentPrincipalName || "").trim();
    const impliedP = principalSent ? null : impliedPrincipal(incoterm, { shipperId, shipperName, consigneeId, consigneeName });
    const principalId = sentPrincipalId || impliedP?.id || "";
    const principalName = principalSent ? sentPrincipalName : (impliedP?.name || "");
    // Freight Terms: one of the three values (audit D, 2026-11-24); none sent → what the incoterm implies (audit A, the user:
    // "Follow the Incoterm": E/F terms Collect, C/D terms Prepaid), as the New Shipment form fills it in.
    const freightTermsSent = freightTermsValue(sentFreightTerms);
    if (freightTermsSent === null) return err(res, "freightTerms must be Prepaid, Collect or Payable at Destination");
    const freightTerms = freightTermsSent || incotermFreightTerms(incoterm);
    let { emoOfficeId = null, imoOfficeId = null } = req.body;
    // A side sent empty is filled by the managing-office rule (lib/office-resolution.js, the one the New
    // Shipment form shows); an office the caller chose is never replaced (decided 2026-11-06). Without both ports
    // there is nothing to resolve from: the shipment's rules below say what is missing.
    if ((!emoOfficeId || !imoOfficeId) && pol && pod) {
      const r = await ctx.resolveShipmentOffices(req, { pol, pod });
      if (!emoOfficeId) emoOfficeId = r.emo.officeId;
      if (!imoOfficeId) imoOfficeId = r.imo.officeId;
      const missing = [!emoOfficeId && `emoOfficeId required (${r.emo.reason})`, !imoOfficeId && `imoOfficeId required (${r.imo.reason})`].filter(Boolean);
      if (missing.length) return err(res, missing.join("; "));
    }
    // The creator keeps seeing what they create (pre-release audit 2026-11-07, A2 TKT-72U6CG): the managing offices come
    // from the ports, and a shipment shows only to its EMO / IMO / controlling / backup offices, so a user whose active
    // office is neither managing office lost the shipment the moment it was saved. Their office becomes its controlling
    // office (changeable on Parties & Offices); a controlling office the caller names is kept.
    let effControllingOfficeId = controllingOfficeId || null;
    if (!effControllingOfficeId) {
      const active = await ctx.resolveActiveOffice(req).catch(() => null);
      if (active?.id && active.id !== emoOfficeId && active.id !== imoOfficeId) effControllingOfficeId = active.id;
    }
    // The shipment's rules (lib/validation/shipment.js, validation phase 2a): a new shipment must have none of its problems.
    {
      const record = { pol, pod, carrierCode, contractType, contractId, shipperId, shipperName, consigneeId, consigneeName,
        principalId, principalName, incoterm, commodityCode, emoOfficeId, imoOfficeId, etd, eta, cargoReadyDate };
      const problems = shipmentRules.shipmentProblems(record, { mode: "create", offices: await shipmentRules.officesOf(query, record) });
      if (problems.length) return res.status(400).json(shipmentRules.refusal(null, shipmentRules.saveVerdict([], problems), { creating: true }));
    }
    if (declaredValue !== null && declaredValue !== undefined && String(declaredValue).trim() !== '' && Number(declaredValue) < 0)
      return err(res, "declaredValue cannot be negative");
    if (!CONTRACT_TYPES.includes(contractType)) return err(res, `contractType must be one of: ${CONTRACT_TYPES.join(", ")}`);
    const commodityError = await commodityCodeError(commodityCode);
    if (commodityError) return err(res, commodityError);
    const spaceSelection = String(req.body.spaceSelection || "");
    if (!SPACE_SELECTIONS.includes(spaceSelection)) return err(res, `spaceSelection must be one of: ${SPACE_SELECTIONS.filter(Boolean).join(", ")}`);
    if (!SHIPMENT_STATUSES.includes(status)) return err(res, `status must be one of: ${SHIPMENT_STATUSES.join(", ")}`);
    if (blReleaseType && !BL_RELEASE_TYPES.includes(blReleaseType)) return err(res, `blReleaseType must be one of: ${BL_RELEASE_TYPES.join(", ")}`);
    if (masterBlReleaseType && !BL_RELEASE_TYPES.includes(masterBlReleaseType)) return err(res, `masterBlReleaseType must be one of: ${BL_RELEASE_TYPES.join(", ")}`);
    const blToOrder = String(req.body.blToOrder || "").toUpperCase();
    if (toOrderError(blToOrder)) return err(res, toOrderError(blToOrder));
    // A booking through Where to book or the contract search (§8.72, lib/steering-booking.js), checked before the insert with
    // the form's containers: the price, the reason, the overbooking; unsteered, no space configuration (D1).
    const steer = req.body.bookedFrom && contractId && ctx.steeringBooking
      ? await ctx.steeringBooking.check({ principal_id: principalId, pol, pod, etd, cargo_ready_date: cargoReadyDate, commodity_code: commodityCode, allocation_id: null },
        { ...req.body, contractId, allocationId, contractRoutingId })
      : null;
    if (steer?.fail) return res.status(steer.fail.status).json(steer.fail.body);
    const effAllocationId = steer ? steer.allocationId : allocationId;
    const id = `SHP-${uid()}`;
    const polU = pol.toUpperCase(), podU = pod.toUpperCase();
    const createdAt = new Date().toISOString();
    try {
      await query(`INSERT INTO shipments (id,pol,pod,carrier_code,contract_type,contract_notes,status,created_at,etd,eta,booking_ref,bl_number,bl_release_type,master_bl_number,master_bl_release_type,coload_tariff_reference,vessel,voyage,incoterm,vessel_imo,contract_id,contract_ref,commodity_code,shipper_id,shipper_name,consignee_id,consignee_name,principal_id,principal_name,allocation_id,space_skip_reason,space_overage_reason,freight_terms,movement_type,service_type,place_of_receipt,place_of_delivery,cargo_ready_date,notify_id,notify_name,declared_value,declared_value_currency,emo_office_id,imo_office_id,controlling_office_id,contract_routing_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46)`,
        [id, polU, podU, carrierCode, contractType, contractNotes, status, createdAt, etd, eta, bookingRef, blNumber, blReleaseType, masterBlNumber, masterBlReleaseType, coloadTariffReference, vessel, voyage, incoterm, vesselImo, contractId, contractRef, commodityCode, shipperId, shipperName, consigneeId, consigneeName, principalId, principalName, effAllocationId || null, spaceSkipReason, spaceOverageReason, freightTerms, movementType, serviceType, placeOfReceipt, placeOfDelivery, cargoReadyDate || null, notifyId, notifyName, (declaredValue !== null && declaredValue !== undefined && String(declaredValue).trim() !== '') ? Number(declaredValue) : null, declaredValueCurrency || "USD", emoOfficeId || null, imoOfficeId || null, effControllingOfficeId, contractRoutingId || ""]);
    } catch (e) {
      // Gap #3 (2026-09 Space Configuration spec): allocation_id now carries a real FK.
      if (isForeignKeyViolation(e)) return err(res, "allocationId does not match any existing space configuration", 400);
      throw e;
    }
    if (spaceSelection && effAllocationId) await query("UPDATE shipments SET space_selection=$1 WHERE id=$2", [spaceSelection, id]);
    if (steer) {
      await query("UPDATE shipments SET steering_mode=$1, steering_reason_code=$2 WHERE id=$3", [steer.mode, steer.reasonCode, id]);
      req.body.steeringReason = steer.reasonText;
    }
    if (blToOrder || blNumber) await query("UPDATE shipments SET bl_to_order=$1, bl_number_source=$2 WHERE id=$3", [blToOrder, blNumber ? "TYPED" : "", id]);
    // The billing office (the office split, §8.52): its export office's, when that office names one.
    {
      const [created] = await query("SELECT emo_office_id FROM shipments WHERE id=$1", [id]);
      const billing = await ctx.officeSplit.billingOfficeFor(created?.emo_office_id);
      if (billing) await query("UPDATE shipments SET billing_office_id=$1 WHERE id=$2", [billing, id]);
    }
    await logEvent(id, 'SHIPMENT_CREATED', null, null, null,
      JSON.stringify({ pol: polU, pod: podU, carrier: carrierCode, status, etd, contractType }), req.user?.name || req.user?.email || "");
    await ctx.carrierOffices.determine(id, { actor: req.user?.name || req.user?.email || "" });
    if (contractType === 'Central' && contractId) await importContractRates(id);
    // The steering verdict for the contract it was created on (Epic TKT-KFGL81, Story 3).
    await recordSteering(id, req);
    if (steer?.events?.length) await ctx.steeringBooking.logEvents(id, steer.events, req.user?.name || req.user?.email || "");
    const silentScreening = sanctionsMap.size > 0 ? await screenShipmentById(id) : null;

    // Earlier credit-check trigger point (TKT-Q00WHF, Credit Control Depth) — soft and
    // informational only, same non-blocking shape screening already uses above: whichever
    // parties are already known at creation get checked for credit_hold, surfaced as a
    // creditWarning the frontend can toast (mirrors the existing screening.result==='HIT'
    // toast in App.jsx) without ever stopping shipment creation itself. Deliberately does NOT
    // also check the credit_limit here — a limit check needs the full outstandingAr/
    // committedExposure computation (routes/customers.js), and this is meant to stay a cheap,
    // creation-time glance, not a duplicate of the real gate; the real limit check still lives
    // at invoice-generation time, and the real hold *block* now also lives at carrier-booking
    // send time (routes/edi.js).
    const heldParties = [];
    for (const [pid, role] of [[shipperId, 'Shipper'], [consigneeId, 'Consignee'], [principalId, 'Principal']]) {
      if (!pid) continue;
      const cust = await getCustomerRow(pid);
      if (cust?.creditHold) heldParties.push({ customerId: pid, companyName: cust.companyName, role, reason: cust.creditHoldReason || '' });
    }

    // Enriched re-select (2026-09-12 QA finding) — this bare `SELECT *` was the one shipment
    // response GET/PUT/reassign-office's own enrichment fix never reached: polName/podName/
    // office names and SHIPMENT_ENRICHMENT_SELECT's margin/teu/bookingStatus/overdueCount all
    // came back blank on a freshly-created shipment. Confirmed live to matter in practice, not
    // just in principle — App.jsx's create handler pushes this exact response straight into
    // shared state and navigates to the detail view, so a brand-new shipment showed blank
    // port/office names immediately after creation, on the single most common creation path.
    const [baseRow] = await query(`
      SELECT s.*, p1.name AS pol_name, p2.name AS pod_name,
             emo.code AS emo_office_code, emo.name AS emo_office_name,
             imo.code AS imo_office_code, imo.name AS imo_office_name,
             ctrl.code AS controlling_office_code, ctrl.name AS controlling_office_name,
             ${SHIPMENT_ENRICHMENT_SELECT}
      FROM shipments s
      LEFT JOIN port_locations p1 ON p1.unlocode = s.pol
      LEFT JOIN port_locations p2 ON p2.unlocode = s.pod
      LEFT JOIN offices emo  ON emo.id  = s.emo_office_id
      LEFT JOIN offices imo  ON imo.id  = s.imo_office_id
      LEFT JOIN offices ctrl ON ctrl.id = s.controlling_office_id
      ${SHIPMENT_ENRICHMENT_JOINS}
      WHERE s.id = $1
    `, [id]);
    const base = mapShipment(baseRow);
    const extra = {};
    if (silentScreening) extra.screening = silentScreening;
    if (heldParties.length) extra.creditWarning = { onHold: heldParties };
    ok(res, { ...base, ...extra }, 201);
  });

  app.put("/api/shipments/:id", shipmentWrite, async (req, res) => {
    const [existing] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!existing) return err(res, "Not found", 404);
    // A Completed or Cancelled shipment is locked, its status included (TKT-SPXTGR).
    if (LOCKED_SHIPMENT_STATUSES.includes(existing.status))
      return res.status(409).json({ error: lockedShipmentMessage(existing.id, existing.status), code: "SHIPMENT_LOCKED" });
    // Cancelling needs the carrier booking and every submitted customs / security filing cancelled first.
    if (req.body?.status === "Cancelled") {
      const activeItems = await activeItemsBlockingCancel(existing.id);
      if (activeItems.length)
        return res.status(409).json({ error: `${existing.id} can't be cancelled while ${activeItems.length === 1 ? "this is" : "these are"} still active: ${activeItems.map(i => i.label).join("; ")}. Cancel ${activeItems.length === 1 ? "it" : "them"} first.`,
          code: "ACTIVE_ITEMS", activeItems });
    }
    // True partial update (2026-09-12 QA finding) — every field below now preserves the existing
    // row's value when omitted from the body, not just pol/pod/carrierCode/contractType/status
    // (which already had this protection, originally only to avoid crashing on an `undefined`
    // bind — see node:sqlite crash-safety-net comments in server.js). Before this fix, omitting
    // ANY of the ~35 other fields silently blanked it, each logged as though the user had
    // deliberately cleared it — confirmed live: a PUT sending only a handful of fields wiped
    // vessel/voyage/bookingRef/blNumber/incoterm/commodityCode back to blank on a real shipment.
    // An explicit "" or null IS still honored as a deliberate clear — this only protects a field
    // that's missing from the body entirely, exactly matching how the 5 originally-protected
    // fields already behaved.
    const reqBody = req.body || {};
    const field = (key, col) => reqBody[key] !== undefined ? reqBody[key] : existing[col];
    const status = field('status', 'status');
    const pol = field('pol', 'pol');
    const pod = field('pod', 'pod');
    const carrierCode = field('carrierCode', 'carrier_code');
    const contractType = field('contractType', 'contract_type');
    const contractNotes = field('contractNotes', 'contract_notes');
    const etd = field('etd', 'etd');
    const eta = field('eta', 'eta');
    const bookingRef = field('bookingRef', 'booking_ref');
    let blNumber = field('blNumber', 'bl_number');
    const blReleaseType = field('blReleaseType', 'bl_release_type');
    const masterBlNumber = field('masterBlNumber', 'master_bl_number');
    const masterBlReleaseType = field('masterBlReleaseType', 'master_bl_release_type');
    const coloadTariffReference = field('coloadTariffReference', 'coload_tariff_reference');
    const vessel = field('vessel', 'vessel');
    const voyage = field('voyage', 'voyage');
    const incoterm = field('incoterm', 'incoterm');
    const vesselImo = field('vesselImo', 'vessel_imo');
    const contractId = field('contractId', 'contract_id');
    const contractRef = field('contractRef', 'contract_ref');
    // The carrier holds a booking on this contract (sent and awaiting its answer, or confirmed): taking the contract off a
    // Central shipment would leave the carrier with a booking CargoDesk no longer knows the contract of (pre-release audit
    // 2026-11-07, A1 TKT-ZX70NT: Contracts & Schedules' Save did this when the route no longer fit the contract). Changing
    // to another contract, or to another contract type, is unchanged.
    // Pending counts too: taking the contract off now makes the shipment Pending (the user, 2026-12-04: a Central shipment
    // needs its contract, validation phase 2a), and the carrier's booking still names the contract.
    if (existing.contract_id && !contractId && (contractType === 'Central' || contractType === 'Pending')) {
      const [booked] = await query("SELECT status, carrier_code FROM carrier_bookings WHERE shipment_id=$1 AND status IN ('Pending','Confirmed') LIMIT 1", [existing.id]);
      if (booked) return res.status(409).json({ code: "BOOKING_WITH_CARRIER",
        error: `${existing.contract_ref || "The contract"} can't come off ${existing.id}: ${booked.carrier_code || "the carrier"} has the booking on it (${booked.status === "Pending" ? "sent, awaiting the carrier's answer" : "confirmed"}). Ask the carrier to amend the booking first (Booking & Review).` });
    }
    const commodityCode = field('commodityCode', 'commodity_code');
    const commodityError = await commodityCodeError(commodityCode, existing.commodity_code);
    if (commodityError) return err(res, commodityError);
    const shipperId = field('shipperId', 'shipper_id');
    const shipperName = field('shipperName', 'shipper_name');
    const consigneeId = field('consigneeId', 'consignee_id');
    const consigneeName = field('consigneeName', 'consignee_name');
    let principalId = field('principalId', 'principal_id');
    let principalName = field('principalName', 'principal_name');
    // The principal follows the incoterm and the parties (lib/incoterm-principal.js, 2026-11-13): the Conditions and
    // Parties pages send the whole record back, the old principal with it, so one sent back UNCHANGED follows a new
    // incoterm, shipper or consignee while it was empty or the implied party; one changed in this request is the
    // caller's choice, and one someone chose before (a third party, the shipper under FOB) never moves.
    let principalFollowed = false;
    {
      const principalChosenNow = reqBody.principalId !== undefined && (reqBody.principalId || "") !== (existing.principal_id || "");
      const incotermNow = field('incoterm', 'incoterm');
      const termsOrPartiesChanged = (incotermNow || "") !== (existing.incoterm || "") || (shipperId || "") !== (existing.shipper_id || "")
        || (consigneeId || "") !== (existing.consignee_id || "");
      if (termsOrPartiesChanged || !existing.principal_id) {
        const f = followPrincipal(
          { incoterm: existing.incoterm, shipperId: existing.shipper_id, shipperName: existing.shipper_name, consigneeId: existing.consignee_id,
            consigneeName: existing.consignee_name, principalId: existing.principal_id, principalName: existing.principal_name },
          { incoterm: incotermNow, shipperId, shipperName, consigneeId, consigneeName });
        if (!principalChosenNow) { principalId = f.id; principalName = f.name; principalFollowed = f.moved; }
        // The screens apply the rule themselves and send the result: still the rule's move, so the History says why (audit D3).
        else principalFollowed = f.moved && f.id === (principalId || "");
      }
    }
    const allocationId = field('allocationId', 'allocation_id') || '';
    const spaceSkipReason = field('spaceSkipReason', 'space_skip_reason');
    const spaceOverageReason = field('spaceOverageReason', 'space_overage_reason');
    // A new space configuration without a stated choice resets it to "not recorded".
    const spaceSelection = req.body.spaceSelection !== undefined ? String(req.body.spaceSelection || '')
      : (allocationId !== (existing.allocation_id || '') ? '' : (existing.space_selection || ''));
    if (!SPACE_SELECTIONS.includes(spaceSelection)) return err(res, `spaceSelection must be one of: ${SPACE_SELECTIONS.filter(Boolean).join(", ")}`);
    // Freight Terms (audits A and D, 2026-11-24): a changed value must be one of the three (a stored older value sent back
    // as it is still saves); one sent back unchanged, or not sent, follows a new incoterm while it was empty or what the old
    // incoterm implied, and only while the payment terms aren't saved (saved terms keep Freight Terms in step themselves,
    // below). Like the principal: the Conditions and Parties pages send the whole record back.
    let freightTerms = field('freightTerms', 'freight_terms');
    if (reqBody.freightTerms !== undefined && (reqBody.freightTerms || '') !== (existing.freight_terms || '')) {
      const v = freightTermsValue(reqBody.freightTerms);
      if (v === null) return err(res, "freightTerms must be Prepaid, Collect or Payable at Destination");
      freightTerms = v || incotermFreightTerms(incoterm);   // emptied: what the incoterm implies, never blank
    }
    if (!existing.payment_terms && (freightTerms || '') === (existing.freight_terms || '') && (incoterm || '') !== (existing.incoterm || ''))
      freightTerms = followFreightTerms(existing.freight_terms, existing.incoterm, incoterm);
    const movementType = field('movementType', 'movement_type');
    const serviceType = field('serviceType', 'service_type');
    const placeOfReceipt = field('placeOfReceipt', 'place_of_receipt');
    const placeOfDelivery = field('placeOfDelivery', 'place_of_delivery');
    const cargoReadyDate = field('cargoReadyDate', 'cargo_ready_date');
    const notifyId = field('notifyId', 'notify_id');
    const notifyName = field('notifyName', 'notify_name');
    const declaredValue = field('declaredValue', 'declared_value');
    // Same rule as create (TKT-LXQNQG): the update path never checked it, so a negative value saved.
    if (reqBody.declaredValue !== undefined && reqBody.declaredValue !== null && String(reqBody.declaredValue).trim() !== '' && Number(reqBody.declaredValue) < 0)
      return err(res, "declaredValue cannot be negative");
    const declaredValueCurrency = field('declaredValueCurrency', 'declared_value_currency');
    const emoOfficeId = field('emoOfficeId', 'emo_office_id');
    const imoOfficeId = field('imoOfficeId', 'imo_office_id');
    const controllingOfficeId = field('controllingOfficeId', 'controlling_office_id');
    const contractValidFrom = field('contractValidFrom', 'contract_valid_from');
    const contractValidTo = field('contractValidTo', 'contract_valid_to');
    const contractRoutingId = field('contractRoutingId', 'contract_routing_id');
    if (!pol || !pod) return err(res, "pol and pod are required");
    const polU = pol.toUpperCase(), podU = pod.toUpperCase();
    if (contractType && !CONTRACT_TYPES.includes(contractType)) return err(res, `contractType must be one of: ${CONTRACT_TYPES.join(", ")}`);
    if (status && !SHIPMENT_STATUSES.includes(status)) return err(res, `status must be one of: ${SHIPMENT_STATUSES.join(", ")}`);
    if (blReleaseType && !BL_RELEASE_TYPES.includes(blReleaseType)) return err(res, `blReleaseType must be one of: ${BL_RELEASE_TYPES.join(", ")}`);
    if (masterBlReleaseType && !BL_RELEASE_TYPES.includes(masterBlReleaseType)) return err(res, `masterBlReleaseType must be one of: ${BL_RELEASE_TYPES.join(", ")}`);
    const blToOrder = String(field('blToOrder', 'bl_to_order') || "").toUpperCase();
    if (toOrderError(blToOrder)) return err(res, toOrderError(blToOrder));
    // An issued House B/L's number is printed on its originals (TKT-C7EBU3 gap G5): it can't change
    // while that B/L, or the version an amendment will replace, stands. A save that sends it blank
    // keeps it, as it keeps a number taken from the office series: a page still holding the shipment
    // from before the number was taken sends it blank. Only voiding the House B/L releases those.
    if (String(blNumber || "") !== String(existing.bl_number || "")) {
      const fixed = (await ctx.houseBl.liveHouse(req.params.id)) || (await ctx.houseBl.amendmentOf(req.params.id));
      if (!String(blNumber || "").trim() && existing.bl_number && (fixed || existing.bl_number_source === "SERIES")) blNumber = existing.bl_number;
      else if (fixed) return err(res, `House B/L ${fixed.reference} is issued under this number, so it can't change (void the House B/L to issue a new one)`, 409);
    }
    const blNumberChanged = String(blNumber || "") !== String(existing.bl_number || "");

    // Office-reassignment authorization (2026-09-12 QA finding, CRITICAL) — this generic PUT
    // previously accepted emoOfficeId/imoOfficeId/controllingOfficeId with ZERO authorization
    // check, no department-match validation, and no audit trail at all, while the dedicated
    // POST .../reassign-office enforces canEditOfficeSide + a department match + logs
    // OFFICE_REASSIGNED. Confirmed live: a scoped occ_bk user correctly 403'd by reassign-office
    // could silently reassign the same office through this route instead — the exact path
    // ShipmentFormPage.jsx's ordinary Edit Shipment Save button already uses. Only checked when
    // a field is ACTUALLY changing (composes correctly with the partial-update fix above — an
    // edit that never touches the Offices section triggers none of this, same as before).
    // Deliberately does NOT require a typed "reason" the way reassign-office does — that's a
    // fresh UX addition the ordinary edit form has no field for yet, out of scope for closing
    // this authorization/audit gap; the audit event below still records the change (see
    // OFFICE_REASSIGNED logging further down) even without one.
    const officeChanges = [];
    for (const [key, meta] of Object.entries(REASSIGN_FIELD_META)) {
      const newVal = ({ emoOfficeId, imoOfficeId, controllingOfficeId })[key] || null;
      const oldVal = existing[meta.column] || null;
      if (newVal === oldVal) continue;
      if (!(await canEditOfficeSide(req, meta.side))) return err(res, `You don't have permission to reassign the ${meta.label}`, 403);
      let newOffice = null;
      if (newVal) {
        [newOffice] = await query("SELECT * FROM offices WHERE id=$1 AND is_active=TRUE", [newVal]);
        if (!newOffice) return err(res, "Office not found or inactive");
        if (meta.dept && newOffice.department !== meta.dept) return err(res, `Office must be a ${meta.dept} department office for ${meta.label}`);
      } else if (meta.dept) {
        return err(res, `${meta.label} is required and cannot be cleared`);
      }
      const [oldOffice] = oldVal ? await query("SELECT * FROM offices WHERE id=$1", [oldVal]) : [null];
      officeChanges.push({ field: key, oldOffice, newOffice });
    }
    // The billing office (the office split, §8.52): the OCC/BK of the export side changes it (decision 4), admins and
    // operators too; any active office; empty = none (each responsible office invoices its own lines).
    let billingOfficeChange = null;
    if (reqBody.billingOfficeId !== undefined && (reqBody.billingOfficeId || null) !== (existing.billing_office_id || null)) {
      if (!(await ctx.officeSplit.mayEdit(req.user, req, existing))) return err(res, "Only the shipment's OCC/BK (export side), an admin or an operator can change its billing office", 403);
      const [newBilling] = reqBody.billingOfficeId ? await query("SELECT * FROM offices WHERE id=$1 AND is_active=TRUE", [reqBody.billingOfficeId]) : [null];
      if (reqBody.billingOfficeId && !newBilling) return err(res, "Billing office not found or inactive");
      const [oldBilling] = existing.billing_office_id ? await query("SELECT * FROM offices WHERE id=$1", [existing.billing_office_id]) : [null];
      billingOfficeChange = { oldOffice: oldBilling, newOffice: newBilling };
    }

    // CRD-vs-ETD guard: cargo can't be ready after the vessel has already sailed, so a Cargo
    // Ready Date edit that now falls after ETD invalidates whatever schedule/contract was
    // already booked against the old CRD. Only acts when there's actually something booked —
    // a plain CRD/ETD mismatch on a shipment with no contract/schedule yet isn't this rule's
    // concern. contractType is deliberately left as-is (see CLAUDE.md-adjacent plan notes) —
    // this lands on the same "contract type set, no ref yet" empty state already handled by
    // ShipmentSchedulesPage.jsx for a fresh shipment.
    // Gated on THIS request actually CHANGING cargoReadyDate/etd — comparing the effective value
    // against what's already stored, not merely whether the key was present in the body. An
    // earlier version of this gate checked `reqBody.cargoReadyDate !== undefined`, which fixed a
    // bare minimal PUT but NOT the real-world repro: ContractAssignModal.finish() (the actual
    // "Change Contract" UI) always sends `{...shipment, contractType, ...fields}` — the full
    // shipment object — so cargoReadyDate/etd are always "present," just unchanged. Once a
    // shipment ever drifted into a stale cargoReadyDate > etd state, that full-object spread kept
    // re-triggering this guard forever, wiping every subsequent contract pick right back to blank
    // in the same request (confirmed live on SHP-S0Z326 AND on a fresh repro, SHP-RN2X5O, after
    // the first fix had already shipped). Comparing effective-vs-stored values instead correctly
    // stays quiet on a resend of unchanged data regardless of which caller sent it, while still
    // firing on a genuine edit.
    // The shipment's rules (lib/validation/shipment.js, validation phase 2a), before anything below changes data: a fix always
    // goes through (the user, 2026-12-04). Refused when this save adds a problem, or when the shipment has problems and the
    // save fixes none of them. Judged on what the caller sent, before the cargo-date guard below reacts to it. Cancelling is
    // never refused: it retires a shipment, broken or not.
    if (!(reqBody.status === "Cancelled" && existing.status !== "Cancelled")) {
      const before = shipmentRules.fromRow(existing);
      const after = { pol, pod, carrierCode, contractType, contractId, shipperId, shipperName, consigneeId, consigneeName,
        principalId, principalName, incoterm, commodityCode, emoOfficeId, imoOfficeId, etd, eta, cargoReadyDate };
      const offices = await shipmentRules.officesOf(query, before, after);
      const verdict = shipmentRules.saveVerdict(shipmentRules.shipmentProblems(before, { offices }), shipmentRules.shipmentProblems(after, { offices }));
      if (!verdict.ok) return res.status(400).json(shipmentRules.refusal(existing.id, verdict));
    }
    let effContractId = contractId, effContractRef = contractRef, effAllocationId = allocationId;
    // Unlinked by the guard below, a Central shipment becomes Pending: no contract decided (the user, 2026-12-04).
    let effContractType = contractType;
    let effContractRoutingId = contractRoutingId;
    let effStatus = status;
    let scheduleDropped = false;
    // Gap fix (2026-09 Space Configuration spec, gap #5): a space configuration only ever makes
    // sense for a Central-type shipment (a SPOT/Customer Own/Pending shipment can't be linked to
    // a carrier's committed capacity) — nothing server-side enforced this before, so a shipment
    // retyped away from Central kept silently consuming that allocation's TEU forever.
    const allocationAutoCleared = contractType !== "Central" && !!effAllocationId;
    if (allocationAutoCleared) effAllocationId = "";
    const existingSchedules = await query("SELECT * FROM shipment_schedules WHERE shipment_id=$1", [req.params.id]);
    const crdOrEtdChanging = (cargoReadyDate || '') !== (existing.cargo_ready_date || '') || (etd || '') !== (existing.etd || '');
    if (crdOrEtdChanging && cargoReadyDate && etd && cargoReadyDate > etd && (contractId || existingSchedules.length > 0)) {
      effContractId = ""; effContractRef = ""; effAllocationId = ""; effContractRoutingId = "";
      if (contractType === "Central") effContractType = "Pending";
      effStatus = "Requires Review";
      scheduleDropped = true;
      const actor = req.user?.name || req.user?.email || "";
      for (const s of existingSchedules) {
        await query("DELETE FROM shipment_schedules WHERE id=$1", [s.id]);
        await logEntityEvent('schedule', s.id, 'REMOVED', null, null, null,
          JSON.stringify({ shipmentId: req.params.id, carrier: s.carrier, vesselName: s.vessel_name, vesselImo: s.vessel_imo,
            voyageNumber: s.voyage_number, service: s.service, pol: s.pol, pod: s.pod, etd: s.etd, eta: s.eta,
            transitDays: s.transit_days, actor, reason: 'CRD updated past ETD' }));
        await logEvent(req.params.id, 'SCHEDULE_REMOVED', null, `${s.carrier} ${s.vessel_name} ${s.voyage_number}`.trim(), null,
          JSON.stringify({ reason: 'Cargo Ready Date updated past ETD' }), req.user?.name || req.user?.email || "");
      }
    // Auto-clear a stale Requires Review left over from a PAST firing of the guard above, once
    // the underlying problem is actually fixed: CRD/ETD no longer conflict AND a fresh contract
    // is being assigned for the first time since (existing.contract_id was empty). Narrow by
    // design — never overrides a status the caller explicitly sent this request, and never fires
    // just because some other contract change happens to land on an already-Requires-Review
    // shipment for an unrelated reason. Real gap found live: reassigning a contract after fixing
    // the date mismatch left the shipment permanently reading "Requires Review" with no UI path
    // back to Active, easy to misread as "the fix didn't take."
    } else if (reqBody.status === undefined && existing.status === 'Requires Review' && effContractId && !existing.contract_id) {
      effStatus = 'Active';
    }

    // A booking through Where to book or the contract search (phase 2, §8.72, lib/steering-booking.js): the price, the reason
    // and the overbooking checked before anything is written. Unsteered, it holds no space configuration (D1).
    const steer = reqBody.bookedFrom && effContractId && ctx.steeringBooking
      ? await ctx.steeringBooking.check({ ...existing, principal_id: principalId, pol, pod, etd, cargo_ready_date: cargoReadyDate, commodity_code: commodityCode },
        { ...reqBody, contractId: effContractId, allocationId: effAllocationId, contractRoutingId: effContractRoutingId })
      : null;
    if (steer?.fail) return res.status(steer.fail.status).json(steer.fail.body);
    if (steer) effAllocationId = steer.allocationId;

    let updatedRows;
    try {
      updatedRows = await query(`
        UPDATE shipments SET pol=$1, pod=$2, carrier_code=$3, contract_type=$4, contract_notes=$5, status=$6,
        etd=$7, eta=$8, booking_ref=$9, bl_number=$10, bl_release_type=$11, master_bl_number=$12, master_bl_release_type=$13, coload_tariff_reference=$14, vessel=$15, voyage=$16, incoterm=$17, vessel_imo=$18, contract_id=$19, contract_ref=$20, commodity_code=$21,
        shipper_id=$22, shipper_name=$23, consignee_id=$24, consignee_name=$25, principal_id=$26, principal_name=$27,
        allocation_id=$28, space_skip_reason=$29, space_overage_reason=$30,
        freight_terms=$31, movement_type=$32, service_type=$33, place_of_receipt=$34, place_of_delivery=$35,
        cargo_ready_date=$36, notify_id=$37, notify_name=$38,
        declared_value=$39, declared_value_currency=$40,
        emo_office_id=$41, imo_office_id=$42, controlling_office_id=$43,
        contract_valid_from=$44, contract_valid_to=$45, contract_routing_id=$46 WHERE id=$47 RETURNING id
      `, [polU, podU, carrierCode, effContractType, contractNotes, effStatus, etd, eta, bookingRef, blNumber, blReleaseType, masterBlNumber, masterBlReleaseType, coloadTariffReference, vessel, voyage, incoterm, vesselImo, effContractId, effContractRef, commodityCode, shipperId, shipperName, consigneeId, consigneeName, principalId, principalName, effAllocationId || null, spaceSkipReason, spaceOverageReason, freightTerms, movementType, serviceType, placeOfReceipt, placeOfDelivery, cargoReadyDate || null, notifyId, notifyName, (declaredValue !== null && declaredValue !== undefined && String(declaredValue).trim() !== '') ? Number(declaredValue) : null, declaredValueCurrency || "USD", emoOfficeId || null, imoOfficeId || null, controllingOfficeId || null, contractValidFrom || null, contractValidTo || null, effContractRoutingId || "", req.params.id]);
    } catch (e) {
      // Gap #3 (2026-09 Space Configuration spec): allocation_id now carries a real FK — a
      // garbage/stale id must surface as a clean 400, not a raw Postgres error leaking to the client.
      if (isForeignKeyViolation(e)) return err(res, "allocationId does not match any existing space configuration", 400);
      throw e;
    }
    if (updatedRows.length === 0) return err(res, "Not found", 404);
    // How it was booked (§8.72): from the search without the steering = 'unsteered' (kept through later saves, judged as such),
    // from Where to book = steered again; a contract change any other way ends an unsteered booking. The reason the check
    // accepted becomes the steering reason the verdict saves; the events it asked for are written after the verdict.
    if (steer) {
      await query("UPDATE shipments SET steering_mode=$1, steering_reason_code=$2 WHERE id=$3", [steer.mode, steer.reasonCode, req.params.id]);
      req.body.steeringReason = steer.reasonText;
    } else if ((existing.contract_id || "") !== (effContractId || "") && existing.steering_mode)
      await query("UPDATE shipments SET steering_mode='', steering_reason_code='' WHERE id=$1", [req.params.id]);
    // The contract came off, or a contract or a type settled it (validation phase 2b, lib/contract-removed.js): the banner on
    // Contracts & Schedules. Why comes from the screen (contractRemovedWhy { reason, detail }: Save route sends "route"), or
    // from the cargo-date guard above.
    {
      const why = reqBody.contractRemovedWhy && typeof reqBody.contractRemovedWhy === "object" ? reqBody.contractRemovedWhy : {};
      const by = req.user?.name || req.user?.email || "";
      const next = nextContractRemoved(existing, { contractId: effContractId, contractType: effContractType }, scheduleDropped
        ? { reason: "dates", detail: `The cargo is ready (${String(cargoReadyDate).slice(0, 10)}) after the ETD (${String(etd).slice(0, 10)}), so the contract and the sailing came off`, by }
        : { reason: why.reason, detail: why.detail, by });
      if (next !== undefined) await query("UPDATE shipments SET contract_removed=$1 WHERE id=$2", [next, req.params.id]);
    }
    // The House B/L facts outside the big UPDATE: to order, and where the number came from (typed now).
    if (blToOrder !== (existing.bl_to_order || "") || blNumberChanged) {
      await query("UPDATE shipments SET bl_to_order=$1, bl_number_source=$2 WHERE id=$3",
        [blToOrder, blNumberChanged ? (blNumber ? "TYPED" : "") : (existing.bl_number_source || ""), req.params.id]);
      if (blToOrder !== (existing.bl_to_order || ""))
        await logEvent(req.params.id, 'FIELD_UPDATED', 'bl_to_order', existing.bl_to_order || null, blToOrder || null, '', req.user?.name || req.user?.email || "");
    }
    const finalSpaceSelection = effAllocationId ? spaceSelection : '';
    if (finalSpaceSelection !== (existing.space_selection || '')) {
      await query("UPDATE shipments SET space_selection=$1 WHERE id=$2", [finalSpaceSelection, req.params.id]);
      await logEvent(req.params.id, 'FIELD_UPDATED', 'space_selection', existing.space_selection || null, finalSpaceSelection || null, '', req.user?.name || req.user?.email || "");
    }
    // The carrier offices whose carrier or port changed are picked again (nothing else is touched, §8.53).
    if (carrierCode !== existing.carrier_code || polU !== existing.pol || podU !== existing.pod)
      await ctx.carrierOffices.refresh(req.params.id, req.user?.name || req.user?.email || "");
    // Contract assignment is one of the two triggers for auto-creating a carrier booking
    // (the other is a schedule save/link, in routes/shipment-ops.js) — only worth checking
    // when the contract fields actually changed, since ensureBookingCreated no-ops otherwise.
    if (effContractId !== existing.contract_id || effContractRef !== existing.contract_ref)
      await ensureBookingCreated(req.params.id);
    if (effContractId !== existing.contract_id || effContractType !== existing.contract_type)
      await autoImportContractCosts(req.params.id);
    const newVals = { pol: polU, pod: podU, status: effStatus, etd, eta, carrier_code: carrierCode,
      vessel, vessel_imo: vesselImo, voyage, incoterm, commodity_code: commodityCode,
      booking_ref: bookingRef, bl_number: blNumber, bl_release_type: blReleaseType, master_bl_number: masterBlNumber, master_bl_release_type: masterBlReleaseType, coload_tariff_reference: coloadTariffReference, contract_type: effContractType,
      contract_id: effContractId, contract_ref: effContractRef, allocation_id: effAllocationId,
      shipper_name: shipperName, consignee_name: consigneeName, notify_name: notifyName, principal_name: principalName };
    for (const [col] of Object.entries(TRACKED_FIELDS)) {
      const o = String(existing[col] || ''), n = String(newVals[col] || '');
      if (o !== n) {
        const type = col === 'status' ? 'STATUS_CHANGED' : 'FIELD_UPDATED';
        // A principal moved by the incoterm rule says so (the user didn't pick it).
        const meta = col === 'principal_name' && principalFollowed
          ? JSON.stringify({ reason: `Follows the incoterm ${field('incoterm', 'incoterm') || ''}: ${String(payerOf(field('incoterm', 'incoterm')) || '').toLowerCase()} pays the main carriage` }) : '';
        await logEvent(req.params.id, type, col, o || null, n || null, meta, req.user?.name || req.user?.email || "");
      }
    }
    // Audit trail for the office changes authorized above (2026-09-12 QA fix) — mirrors
    // reassign-office's own OFFICE_REASSIGNED event exactly (same human-readable officeLabel
    // shape), just without a mandatory typed reason (see the authorization block's own comment
    // for why). emo_office_id/imo_office_id/controlling_office_id are deliberately NOT in
    // TRACKED_FIELDS — this explicit, better-labeled event replaces a generic FIELD_UPDATED for
    // these three columns rather than duplicating it.
    for (const { field: officeField, oldOffice, newOffice } of officeChanges) {
      await logEvent(req.params.id, "OFFICE_REASSIGNED", officeField, officeLabel(oldOffice), officeLabel(newOffice), '', req.user?.name || req.user?.email || "");
      // Same lingering-service migration reassign-office already does — without this, changing
      // an office through the ordinary edit form (now that it's properly authorized above)
      // would behave inconsistently with the dedicated endpoint doing the identical logical
      // action, recreating exactly the "two mechanisms quietly drift apart" bug class this
      // project keeps finding.
      if (oldOffice && oldOffice.id !== (newOffice?.id || null)) {
        const lingering = await query(
          "SELECT id, side, service_type FROM shipment_services WHERE shipment_id=$1 AND office_id=$2",
          [req.params.id, oldOffice.id]
        );
        for (const svc of lingering) {
          await query("UPDATE shipment_services SET office_id=$1 WHERE id=$2", [newOffice?.id || '', svc.id]);
          await logEntityEvent('service', svc.id, 'UPDATED', 'office_id', oldOffice.id, newOffice?.id || '',
            JSON.stringify({ shipmentId: req.params.id, side: svc.side, serviceType: svc.service_type, reason: 'office_reassignment' }));
        }
      }
    }
    if (allocationAutoCleared) {
      await logEvent(req.params.id, 'SPACE_ALLOCATION_AUTO_CLEARED', 'allocation_id', existing.allocation_id, null,
        JSON.stringify({ reason: `contract type changed to ${contractType}` }), req.user?.name || req.user?.email || "");
    }
    if (!existing.space_skip_reason && spaceSkipReason) {
      // A space-skip reason is a reason code (space_skip, §8.72): its words go in the History and the message, the note after Other.
      const skip = ctx.reasonCodes ? await ctx.reasonCodes.check('space_skip', spaceSkipReason, reqBody.spaceSkipNote) : null;
      const skipText = skip && !skip.error ? skip.text : spaceSkipReason;
      await logEvent(req.params.id, 'SPACE_SKIPPED', 'space_skip_reason', null, skipText,
        JSON.stringify({ contractId, contractNumber: contractRef }), req.user?.name || req.user?.email || "");
      // Auto-post message (server-side) — the smart-contract-picker.md design doc specified this
      // and it was never implemented (2026-09 Space Configuration spec, gap #6). Same
      // shipment_messages insert shape POST /api/shipments/:id/messages uses, just server-driven.
      const skipBody = `ℹ Space configuration skipped — ${skipText}. Contract ${contractRef || effContractRef || '—'} (${carrierCode}) selected instead.`;
      const skipMsgId = `MSG-${uid()}`, skipMsgAt = new Date().toISOString();
      await query("INSERT INTO shipment_messages (id,shipment_id,body,author,role,created_at) VALUES ($1,$2,$3,$4,$5,$6)",
        [skipMsgId, req.params.id, skipBody.slice(0, 500), "System", "", skipMsgAt]);
      broadcastMessage(req.params.id, { id: skipMsgId, shipmentId: req.params.id, body: skipBody, author: "System", role: "", createdAt: skipMsgAt });
    }
    if (!existing.space_overage_reason && spaceOverageReason) {
      await logEvent(req.params.id, 'SPACE_OVERAGE', 'space_overage_reason', null, spaceOverageReason,
        JSON.stringify({ allocationId }), req.user?.name || req.user?.email || "");
      // Same auto-post-message gap fix as the skip branch above, with the overage-specific
      // wording and numbers the design doc specified (shipment TEU / remaining / delta).
      if (allocationId) {
        const [alloc] = await query("SELECT * FROM allocations WHERE id=$1", [allocationId]);
        if (alloc) {
          const [{ shipment_teu }] = await query(
            `SELECT COALESCE(SUM(${TEU_EXPR()}),0) AS shipment_teu FROM containers WHERE shipment_id=$1`, [req.params.id]);
          // By ISO week (TKT-PH7H6Y): the planner's TEU for this shipment's week, against the other shipments in that week.
          const [own] = await query("SELECT etd, cargo_ready_date FROM shipments WHERE id=$1", [req.params.id]);
          const { week, space } = ctx.spaceForDate ? await ctx.spaceForDate(alloc, isoWeekLib.spaceDateOf(own?.etd, own?.cargo_ready_date))
            : { week: "", space: Number(alloc.allocated_teu) || 0 };
          const others = await query(
            `SELECT s.etd, s.cargo_ready_date, COALESCE(SUM(${TEU_EXPR("c")}),0) AS teu FROM containers c JOIN shipments s ON s.id=c.shipment_id
             WHERE s.allocation_id=$1 AND s.id!=$2 GROUP BY s.id, s.etd, s.cargo_ready_date`,
            [allocationId, req.params.id]);
          const other_teu = others.filter(o => !week || isoWeekLib.mondayOf(isoWeekLib.spaceDateOf(o.etd, o.cargo_ready_date)) === week)
            .reduce((n, o) => n + Number(o.teu), 0);
          const remaining = Math.max(0, space - Number(other_teu));
          const delta = Math.max(0, Number(shipment_teu) - remaining);
          const overageBody = `⚠ Space overage on allocation ${allocationId} — ${spaceOverageReason}. Shipment TEU: ${shipment_teu} | Config remaining: ${remaining} | Delta: +${delta} TEU`;
          const overageMsgId = `MSG-${uid()}`, overageMsgAt = new Date().toISOString();
          await query("INSERT INTO shipment_messages (id,shipment_id,body,author,role,created_at) VALUES ($1,$2,$3,$4,$5,$6)",
            [overageMsgId, req.params.id, overageBody.slice(0, 500), "System", "", overageMsgAt]);
          broadcastMessage(req.params.id, { id: overageMsgId, shipmentId: req.params.id, body: overageBody, author: "System", role: "", createdAt: overageMsgAt });
        }
      }
    }
    if (existing.status !== effStatus) {
      await query("INSERT INTO status_log (id,shipment_id,from_status,to_status,changed_at,changed_by) VALUES ($1,$2,$3,$4,$5,$6)",
        [`SL-${uid()}`, req.params.id, existing.status, effStatus, new Date().toISOString(), "user"]);
    }
    // Gap fix (2026-09 Space Configuration spec, gap #9): recomputeSpaceBadge was never called
    // from this route at all, even though this is the one place allocation_id is actually
    // assigned/changed/cleared — badges went stale the instant a space configuration changed.
    // Recompute both the old and new allocation pools when the link changed (the old pool just
    // gained capacity back; the new pool has a fresh member).
    // The steering verdict (Epic TKT-KFGL81, Story 3): judged again whenever the contract, its space,
    // the contract type or the carrier changes, or the desk gives a reason.
    // The principal too (audit D1, 2026-11-13): a customer's own steering line follows its principal, which now moves with
    // the incoterm.
    if ((existing.contract_id || '') !== (effContractId || '') || (existing.allocation_id || '') !== (effAllocationId || '')
        || (existing.contract_type || '') !== (effContractType || '') || (existing.carrier_code || '') !== (carrierCode || '')
        || (existing.principal_id || '') !== (principalId || '') || !!steer) await recordSteering(req.params.id, req);
    else if (reqBody.steeringReason !== undefined) await recordSteering(req.params.id, req, { reasonOnly: true });
    // The overbooking events of a booking through Where to book (Booked into the overbooking, Space overage; §8.72).
    if (steer?.events?.length) await ctx.steeringBooking.logEvents(req.params.id, steer.events, req.user?.name || req.user?.email || '');
    if ((existing.allocation_id || '') !== (effAllocationId || '')) {
      if (existing.allocation_id) await recomputeSpaceBadgesForAllocation(existing.allocation_id);
      if (effAllocationId) await recomputeSpaceBadgesForAllocation(effAllocationId);
    } else if (effAllocationId) {
      // The whole pool: a status change (a cancellation frees its space) moves the others' badges too.
      await recomputeSpaceBadgesForAllocation(effAllocationId);
    }
    // Gap fix (2026-09 Space Configuration spec, gap #4, direct product decision): cancelling a
    // shipment previously left its carrier booking (and the space it was consuming) completely
    // untouched — only an explicit, separate "Cancel Booking" action freed that space. Now
    // cancelling the shipment cancels its live booking too, via the same cancelCarrierBooking
    // logic the explicit PATCH .../carrier-booking/cancel route itself uses. Since 2026-10-09 a
    // Pending or Confirmed booking blocks the cancellation outright (activeItemsBlockingCancel,
    // top of this handler), so this only ever closes out a Rejected booking now.
    if (existing.status !== "Cancelled" && effStatus === "Cancelled") {
      const [liveBooking] = await query("SELECT * FROM carrier_bookings WHERE shipment_id=$1", [req.params.id]);
      if (liveBooking && liveBooking.status !== "Cancelled") {
        const [freshShipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
        await ctx.cancelCarrierBooking(freshShipment, "Shipment cancelled", req.user?.name || req.user?.email || "");
        if (effAllocationId) await recomputeSpaceBadgesForAllocation(effAllocationId);
      }
    }
    // The office split (§8.52): the billing office, and Freight Terms in step with the ocean freight's payment term once
    // the terms are saved — Freight Terms changed here moves the freight's term; an Incoterm the terms follow moves both.
    if (billingOfficeChange) {
      await query("UPDATE shipments SET billing_office_id=$1 WHERE id=$2", [billingOfficeChange.newOffice?.id || null, req.params.id]);
      await logEvent(req.params.id, "OFFICE_REASSIGNED", "billingOfficeId", officeLabel(billingOfficeChange.oldOffice), officeLabel(billingOfficeChange.newOffice), '', req.user?.name || req.user?.email || "");
    }
    if (existing.payment_terms) {
      const split = ctx.officeSplit, rules = split.rules, actor = req.user?.name || req.user?.email || "";
      const fresh = await split.loadShipment(req.params.id);
      const terms = rules.termsOf(fresh.shipment);
      if ((freightTerms || '') !== (existing.freight_terms || '')) {
        const want = freightTermOf(freightTerms) === "COL" ? "COL" : "PRE";
        if (terms.categories.freight.term !== want) {
          const categories = { ...terms.categories, freight: { term: want, office: want === "COL" ? "import" : "export" } };
          await query("UPDATE shipments SET payment_terms=$1 WHERE id=$2", [JSON.stringify({ followsIncoterm: false, categories }), req.params.id]);
          await logEvent(req.params.id, "PAYMENT_TERMS_CHANGED", "freight", terms.categories.freight.term === "PRE" ? "Prepaid" : "Collect", want === "PRE" ? "Prepaid" : "Collect",
            JSON.stringify({ category: "Ocean freight", reason: "Follows Freight Terms" }), actor);
        }
      } else if ((incoterm || '') !== (existing.incoterm || '')) await split.syncFreightTerms(req.params.id, fresh.row, terms, actor);
      // Each line's Prepaid/Collect mark follows its category's term.
      await split.syncLineMarks(req.params.id);
    }
    const [updated] = await query(`
      SELECT s.*, p1.name AS pol_name, p2.name AS pod_name,
             emo.code AS emo_office_code, emo.name AS emo_office_name,
             imo.code AS imo_office_code, imo.name AS imo_office_name,
             ctrl.code AS controlling_office_code, ctrl.name AS controlling_office_name,
             ${SHIPMENT_ENRICHMENT_SELECT}
      FROM shipments s
      LEFT JOIN port_locations p1 ON p1.unlocode = s.pol
      LEFT JOIN port_locations p2 ON p2.unlocode = s.pod
      LEFT JOIN offices emo  ON emo.id  = s.emo_office_id
      LEFT JOIN offices imo  ON imo.id  = s.imo_office_id
      LEFT JOIN offices ctrl ON ctrl.id = s.controlling_office_id
      ${SHIPMENT_ENRICHMENT_JOINS}
      WHERE s.id = $1
    `, [req.params.id]);
    let silentScreening = null;
    if (sanctionsMap.size > 0) {
      const [prev] = await query("SELECT result, overridden_at FROM shipment_screenings WHERE shipment_id=$1", [req.params.id]);
      const isOverridden = prev?.result === 'CLEAR' && prev?.overridden_at;
      const partyOrRouteChanged = !prev
        || existing.shipper_name  !== shipperName
        || existing.consignee_name !== consigneeName
        || existing.principal_name !== principalName
        || existing.notify_name   !== notifyName
        || existing.pol            !== polU
        || existing.pod            !== podU;
      if (!isOverridden && partyOrRouteChanged) silentScreening = await screenShipmentById(req.params.id);
    }
    const body = mapShipment(updated);
    // A new principal on a contract or space named for another customer (audit D1, 2026-11-13): the principal now moves with
    // the incoterm, so say so rather than leave the shipment on the old principal's commitments. Never a block.
    let principalNotice = null;
    if ((existing.principal_id || '') !== (principalId || '') && principalId) {
      const named = [];
      try {
        const c = updated.contract_id && ctx.loadContract ? await ctx.loadContract(updated.contract_id) : null;
        if (c?.namedAccountId && c.namedAccountId !== principalId)
          named.push({ what: "contract", ref: c.contractNumber || updated.contract_ref || "", customerName: c.namedAccount || c.namedAccountId });
      } catch (e) { console.error(`principal notice, contract of ${req.params.id}:`, e.message); }
      if (updated.allocation_id) {
        const [a] = await query("SELECT customer_id, customer_name FROM allocations WHERE id=$1", [updated.allocation_id]);
        if (a?.customer_id && a.customer_id !== principalId) named.push({ what: "space", customerName: a.customer_name || a.customer_id });
      }
      if (named.length) {
        const parts = named.map(n => n.what === "contract" ? `contract ${n.ref} is named for ${n.customerName}` : `its space configuration is ${n.customerName}'s`);
        principalNotice = { principalName, principalFollowed, named,
          message: `${principalName} is now the principal, but ${parts.join(" and ")}. Pick another contract on Contracts & Schedules.` };
      }
    }
    ok(res, { ...body, ...(silentScreening ? { screening: silentScreening } : {}), ...(scheduleDropped ? { scheduleDropped: true } : {}),
      ...(principalNotice ? { principalNotice } : {}) });
  });

  app.delete("/api/shipments/:id", shipmentWrite, async (req, res) => {
    // Gap fix (2026-09 Space Configuration spec, gap #9): deleting a shipment never recomputed
    // its former allocation-mates' badges, even though real capacity just freed up — capture the
    // link before it's gone (the row disappears with the DELETE), recompute after.
    const [existing] = await query("SELECT allocation_id FROM shipments WHERE id=$1", [req.params.id]);
    if (!existing) return err(res, "Not found", 404);

    // A shipment that has billed its customer is part of the financial record (2026-09-30): its
    // cost lines cascade-delete with it, so an issued invoice would lose its charges and silently
    // drop out of the VAT report, GL Export and AR — while the invoice row itself was left behind,
    // orphaned. Refuse, and point to cancelling instead. Issued = a confirmed or voided (reversed)
    // FR01/FR02/CN01, or charges on a statement that isn't voided.
    const issued = await query(
      `SELECT doc_type, status, filename FROM shipment_documents
       WHERE shipment_id=$1 AND doc_type IN ('FR01','FR02','CN01') AND status IN ('confirmed','voided')
       ORDER BY created_at`, [req.params.id]);
    if (issued.length) {
      const list = issued.slice(0, 3).map(d => `${d.filename} (${d.status})`).join(", ") + (issued.length > 3 ? ` and ${issued.length - 3} more` : "");
      return err(res, `This shipment has issued invoices — ${list}. Cancel the shipment instead; issued invoices and their charges stay on record.`, 409);
    }
    const onStatements = await query(
      `SELECT DISTINCT cs.id, cs.status FROM customer_statement_lines csl JOIN customer_statements cs ON cs.id = csl.statement_id
       WHERE csl.shipment_id=$1 AND cs.status != 'voided' ORDER BY cs.id`, [req.params.id]);
    if (onStatements.length) {
      const drafts = onStatements.filter(s => s.status === "draft").map(s => s.id), confirmed = onStatements.filter(s => s.status !== "draft").map(s => s.id);
      return err(res, `This shipment's charges are on ${onStatements.length === 1 ? "statement" : "statements"} ${onStatements.map(s => s.id).join(", ")}. `
        + (confirmed.length ? "Cancel the shipment instead; a confirmed statement stays on record." : `Void the draft statement${drafts.length === 1 ? "" : "s"} first.`), 409);
    }
    // An issued House B/L is a document of title (release audit R1, 2026-10-29): deleting the shipment would take it,
    // its originals log and its number with it, around every rule that keeps one title to the cargo. Refused like
    // issued invoices; a draft or a voided one goes with the shipment.
    const [title] = await query(`SELECT reference, status, is_electronic, ebl_issuance_status FROM transport_documents
      WHERE shipment_id=$1 AND role='HOUSE' AND status NOT IN ('DRAFT','VOIDED') ORDER BY created_at DESC LIMIT 1`, [req.params.id]);
    if (title) {
      const what = title.is_electronic && ["PENDING", "ISSU"].includes(title.ebl_issuance_status) ? "a live eBL" : "an issued House B/L";
      return err(res, `This shipment has ${what} (${title.reference || "no number"}, ${title.status.toLowerCase().replace(/_/g, " ")}). Cancel the shipment instead; an issued B/L stays on record.`, 409);
    }

    // What's left is drafts and non-billing documents (packing lists, photos, …). They go with the
    // shipment — rows and files — instead of being orphaned as they used to be.
    const docs = await query("SELECT id, stored_name FROM shipment_documents WHERE shipment_id=$1", [req.params.id]);
    await transaction(async tx => {
      // A booking's linked B/L (carrier_bookings.bl_document_id) references one of these
      // documents; unlink it first or the delete fails on that key. The booking row itself
      // cascades with the shipment.
      await tx.query("UPDATE carrier_bookings SET bl_document_id=NULL WHERE shipment_id=$1", [req.params.id]);
      await tx.query("DELETE FROM shipment_documents WHERE shipment_id=$1", [req.params.id]);
      // transport_documents cascade with the shipment; their history has no key to it, so it goes here.
      await tx.query("DELETE FROM transport_document_events WHERE shipment_id=$1", [req.params.id]);
      // Its spot offer goes back to the pool (lib/spot-offers.js); one already booked on stays the record of that booking.
      await tx.query("UPDATE spot_offers SET status='Offered', shipment_id='' WHERE shipment_id=$1 AND status<>'Booked'", [req.params.id]);
      // Its services and what hangs off them (audit A4, 2026-11-21): shipment_services has no key to the shipment, so they
      // were left behind. Plan lines and haulage records by hand (no key either; a record's waypoints cascade); a service's
      // haulage stops and their times cascade with it.
      const svc = "SELECT id FROM shipment_services WHERE shipment_id=$1";
      await tx.query(`DELETE FROM shipment_loading_plan_lines WHERE service_id IN (${svc})`, [req.params.id]);
      await tx.query(`DELETE FROM shipment_haulage_records WHERE service_id IN (${svc})`, [req.params.id]);
      await tx.query("DELETE FROM shipment_services WHERE shipment_id=$1", [req.params.id]);
      await tx.query("DELETE FROM shipments WHERE id=$1", [req.params.id]);
    });
    for (const d of docs) if (d.stored_name) { try { fs.unlinkSync(path.join(UPLOADS_DIR, d.stored_name)); } catch {} }
    if (existing?.allocation_id) await recomputeSpaceBadgesForAllocation(existing.allocation_id);
    ok(res, { deleted: req.params.id });
  });

  // ─── Edit Lock (first-come-first-served, whole-shipment) ──────────────────
  // Whole-shipment, not per-field/per-tab, and claimed the moment an edit-capable user opens the
  // shipment (any of its sub-pages) — see server.js's shipment_edit_locks migration comment for
  // the full rationale. No manual force-unlock: a stale lock (crashed tab, lost connection) just
  // self-clears once EDIT_LOCK_TTL_MINUTES passes since the holder's last heartbeat.
  const EDIT_LOCK_TTL_MINUTES = 30;

  app.post("/api/shipments/:id/edit-lock", shipmentWrite, async (req, res) => {
    const shipmentId = req.params.id;
    if (!(await query("SELECT 1 FROM shipments WHERE id=$1", [shipmentId]))[0]) return err(res, "Not found", 404);
    const now = new Date();
    const nowIso = now.toISOString();
    const [existing] = await query("SELECT * FROM shipment_edit_locks WHERE shipment_id=$1", [shipmentId]);
    const expired = existing && new Date(existing.expires_at) < now;
    if (existing && !expired && existing.locked_by_id !== req.user.id) {
      return ok(res, {
        locked: true, ownedByMe: false,
        lockedById: existing.locked_by_id, lockedByName: existing.locked_by_name,
        lockedAt: existing.locked_at, expiresAt: existing.expires_at,
      });
    }
    const lockerName = req.user.name || req.user.email;
    const lockedAt = (existing && !expired) ? existing.locked_at : nowIso;
    const expiresAt = new Date(now.getTime() + EDIT_LOCK_TTL_MINUTES * 60000).toISOString();
    const isNewHold = !existing || expired || existing.locked_by_id !== req.user.id;
    if (existing) {
      await query(`UPDATE shipment_edit_locks SET locked_by_id=$1, locked_by_name=$2, locked_at=$3, last_heartbeat_at=$4, expires_at=$5 WHERE shipment_id=$6`,
        [req.user.id, lockerName, lockedAt, nowIso, expiresAt, shipmentId]);
    } else {
      await query(`INSERT INTO shipment_edit_locks (shipment_id, locked_by_id, locked_by_name, locked_at, last_heartbeat_at, expires_at) VALUES ($1,$2,$3,$4,$5,$6)`,
        [shipmentId, req.user.id, lockerName, lockedAt, nowIso, expiresAt]);
    }
    if (isNewHold) {
      broadcastEditLockChange(shipmentId, { locked: true, lockedById: req.user.id, lockedByName: lockerName, expiresAt });
    }
    ok(res, { locked: true, ownedByMe: true, lockedById: req.user.id, lockedByName: lockerName, lockedAt, expiresAt });
  });

  app.delete("/api/shipments/:id/edit-lock", shipmentWrite, async (req, res) => {
    const shipmentId = req.params.id;
    const [existing] = await query("SELECT * FROM shipment_edit_locks WHERE shipment_id=$1", [shipmentId]);
    if (existing && existing.locked_by_id === req.user.id) {
      await query("DELETE FROM shipment_edit_locks WHERE shipment_id=$1", [shipmentId]);
      broadcastEditLockChange(shipmentId, { locked: false });
    }
    ok(res, { locked: false });
  });

  // ─── Containers ────────────────────────────────────────────────────────────

  app.get("/api/containers", auth(), async (req, res) => {
    const rawRows = req.query.shipmentId
      ? await query("SELECT * FROM containers WHERE shipment_id=$1", [req.query.shipmentId])
      : await query("SELECT * FROM containers");
    if (rawRows.length === 0) return ok(res, []);
    // Scope check (2026-09-06 audit) — this route previously returned every container
    // company-wide with zero regard for applyShipmentAccessFilter, whether or not a shipmentId
    // was given: a bare call leaked the entire company's cargo manifest (confirmed live via
    // App.jsx's own unconditional top-level `api.containers.list()` load, which every logged-in
    // user's browser makes on login regardless of role), and `?shipmentId=` was a second,
    // targeted bypass since it's a query param, not a route param — shipmentScopeParamCheck only
    // fires on Express route params. Mirrors GET /api/customs-filings' own established pattern:
    // batch-fetch the distinct owning shipments and filter rows against applyShipmentAccessFilter.
    const shipmentIds = [...new Set(rawRows.map(r => r.shipment_id))];
    const ph = shipmentIds.map((_, i) => `$${i + 1}`).join(",");
    const shipmentRows = await query(`SELECT * FROM shipments WHERE id IN (${ph})`, shipmentIds);
    const allowedIds = new Set((await applyShipmentAccessFilter(shipmentRows.map(mapShipment), req.user, req)).map(s => s.id));
    const rows = rawRows.filter(r => allowedIds.has(r.shipment_id));
    const ids = rows.map(r => r.id);
    const evRows = ids.length
      ? await query(`SELECT container_id, event_type, location, occurred_at FROM container_events
                    WHERE container_id IN (${ids.map((_, i) => `$${i + 1}`).join(',')}) ORDER BY occurred_at ASC`, ids)
      : [];
    const byContainer = groupContainerEvents(evRows);
    ok(res, rows.map(r => {
      const g = byContainer[r.id] || { byType: {}, latest: null };
      return { ...mapContainer(r), ...deriveFreeTime(r, g.byType, g.latest) };
    }));
  });

  const CONTAINER_SIZES = ["20", "40", "45"]; // matches the DB-level CHECK(size IN ('20','40','45')) on containers.size

  // DCSA equipment (phase 3, 2026-10-28): the container's ISO 6346 code and its seals, from what was sent.
  //  - isoEquipmentCode given: checked, and size/type follow from it when they aren't given (its length must
  //    match a size that is); otherwise the container-type registry's code for size+type (else the standard
  //    mapping) — and a container whose size/type didn't change keeps the code it had.
  //  - seals [{ number, source }] given: the whole list (source CAR/SHI/VET/CUS or none; 15 characters, DCSA's
  //    limit); otherwise sealNumber replaces the first seal (the others and its source kept).
  // → { size, type, iso, seals, sealNumber } | { error }
  async function equipmentOf(body = {}, old = null) {
    const has = k => Object.prototype.hasOwnProperty.call(body, k);
    let size = has("size") && body.size ? String(body.size) : old?.size || "";
    let type = has("type") && body.type ? String(body.type) : old?.type || "";
    let iso = String(body.isoEquipmentCode || "").toUpperCase().replace(/\s+/g, "");
    if (iso) {
      if (!ISO_CODE_PATTERN.test(iso)) return { error: "isoEquipmentCode must be an ISO 6346 size/type code (e.g. 45G1)" };
      const st = sizeTypeOfIso(iso);
      if (!(has("size") && body.size) || !(has("type") && body.type)) {
        if (!st) return { error: `size and type are needed with ${iso} (CargoDesk has no type for it)` };
        size = st.size; type = st.type;
      } else if (String(isoLengthFt(iso)) !== size) return { error: `isoEquipmentCode ${iso} is a ${isoLengthFt(iso)}' unit, not ${size}'` };
    } else if (old && old.size === size && old.type === type && old.iso_equipment_code) iso = old.iso_equipment_code;
    else if (size && type) {
      const [d] = await query("SELECT iso_code FROM container_type_definitions WHERE size=$1 AND type=$2 AND iso_code<>'' AND is_active=TRUE ORDER BY sort_order LIMIT 1", [size, type]);
      iso = d?.iso_code || isoEquipmentCode(`${size}${type}`) || "";
    }
    let seals;
    if (has("seals")) {
      if (!Array.isArray(body.seals)) return { error: "seals must be a list of { number, source }" };
      seals = [];
      for (const x of body.seals) {
        const number = String(x?.number ?? "").toUpperCase().replace(/\s+/g, "");
        if (!number || seals.some(s => s.number === number)) continue;
        if (number.length > 15) return { error: `Seal ${number} is longer than 15 characters (DCSA's limit)` };
        const source = String(x?.source || "").toUpperCase();
        if (source && !SEAL_SOURCE.some(c => c.code === source)) return { error: `A seal's source must be one of ${SEAL_SOURCE.map(c => `${c.code} (${c.label})`).join(", ")}` };
        seals.push({ number, source });
      }
      // A client that read the container and changed only its sealNumber sends both: the changed number
      // is the first seal (a new seal, so who applied it isn't known).
      const first = has("sealNumber") ? String(body.sealNumber ?? "").toUpperCase().replace(/\s+/g, "") : "";
      if (first && seals[0]?.number !== first) seals = [{ number: first, source: "" }, ...seals.slice(1).filter(s => s.number !== first)];
    } else {
      const prev = containerSeals(old);
      const first = String(has("sealNumber") ? body.sealNumber ?? "" : old?.seal_number || "").trim();
      seals = first ? [{ number: first, source: prev[0]?.number === first ? prev[0].source : "" }, ...prev.slice(1)] : prev.slice(1);
    }
    return { size, type, iso, seals, sealNumber: seals[0]?.number || "" };
  }
  // A container's VGM is Pending or Submitted (sent to the carrier as DCSA VGM 1.0, which has no acceptance
  // answer). Accepted/Rejected are older values a row may still hold; the home-made VGM Simulator that set them
  // was retired with its route (release audit R5, 2026-10-29), as the DCSA plan said.
  const DIRECT_VGM_STATUSES = ["Pending", "Submitted"];
  // Packages on the House B/L (gap G10, ARCHITECTURE.md §8.40): count, UN/ECE Rec. 21 code, description.
  // An omitted field keeps the stored value, since the Cargo form saves whole rows and doesn't send these yet.
  const packagesOf = (body, old) => {
    const has = k => Object.prototype.hasOwnProperty.call(body || {}, k);
    let n = has("numberOfPackages") ? body.numberOfPackages : (old ? old.number_of_packages : null);
    if (n === "" || n === undefined) n = null;
    if (n !== null) {
      n = Number(n);
      if (!Number.isInteger(n) || n < 1) return { error: "numberOfPackages must be a whole number of 1 or more" };
    }
    const code = String(has("packageCode") ? (body.packageCode ?? "") : (old?.package_code || "")).trim().toUpperCase();
    if (code && !PACKAGE_CODES[code]) return { error: `packageCode must be one of: ${Object.keys(PACKAGE_CODES).join(", ")} (UN/ECE Recommendation 21)` };
    let desc = has("packageDescription") ? String(body.packageDescription ?? "").trim()
      : has("packageCode") ? "" : String(old?.package_description || "");
    if (!desc && code) desc = PACKAGE_CODES[code];
    // Dangerous goods on the B/L (gap G17): the UN number (4 digits) and the proper shipping name.
    const isDg = has("isDg") ? !!body.isDg : !!old?.is_dg;
    const un = isDg ? String(has("dgUnNumber") ? (body.dgUnNumber ?? "") : (old?.dg_un_number || "")).trim().replace(/^UN\s*/i, "") : "";
    if (un && !/^\d{4}$/.test(un)) return { error: "dgUnNumber must be the 4-digit UN number (e.g. 1263)" };
    const psn = isDg ? String(has("dgProperShippingName") ? (body.dgProperShippingName ?? "") : (old?.dg_proper_shipping_name || "")).trim().slice(0, 250) : "";
    // The rest of its DCSA facts (TKT-L1QKHY, lib/dangerous-goods.js): only the fields sent change; a container that isn't
    // dangerous goods states none.
    let dgDetails = "";
    if (isDg) {
      if (has("dgDetails") && body.dgDetails !== null) {
        const r = dangerousGoods.normalize(body.dgDetails, old?.dg_details || "");
        if (r.error) return { error: r.error };
        dgDetails = dangerousGoods.stored(r.details);
      } else if (!has("dgDetails")) dgDetails = old?.dg_details || "";
    }
    return { number_of_packages: n, package_code: code, package_description: desc.slice(0, 100), dg_un_number: un, dg_proper_shipping_name: psn, dg_details: dgDetails };
  };

  // Whose container it is and how a reefer runs (F3/F4, 2026-11-25, mockup 4623b3c4 version 3 approved "for as long as … DCSA
  // standardization 100%"): a shipper-owned container (SOC) and its tare weight (DCSA requires the tare for a SOC; the booking
  // is refused without it, the save isn't), a reefer shipped as a dry box (isNonOperatingReefer: only for a reefer ISO code,
  // type group R) and an operating reefer's settings (lib/reefer-settings.js). Only the fields a save carries change.
  // → the four columns, or { error }.
  const ownershipOf = (body = {}, old = null, iso = "") => {
    const has = k => Object.prototype.hasOwnProperty.call(body, k);
    const reefer = String(iso || "")[2] === "R";
    const soc = has("isShipperOwned") ? body.isShipperOwned === true : !!old?.is_shipper_owned;
    let tare = null;
    if (soc) {
      const raw = has("tareWeightKg") ? body.tareWeightKg : old?.tare_weight_kg;
      if (raw !== null && raw !== undefined && String(raw).trim() !== "") {
        tare = Number(raw);
        if (!Number.isFinite(tare) || tare <= 0 || tare > 20000) return { error: "tareWeightKg: the empty container's weight in kg (more than 0, up to 20,000)" };
      }
    }
    const askedNor = has("isNonOperatingReefer") ? body.isNonOperatingReefer === true : !!old?.is_non_operating_reefer;
    if (askedNor && !reefer && has("isNonOperatingReefer")) return { error: "isNonOperatingReefer: only a reefer (an ISO code of type group R, e.g. 45R1) can go as a dry box" };
    const nor = reefer && askedNor;
    let settings = "";
    if (reefer && !nor) {
      if (has("reeferSettings") && body.reeferSettings !== null) {
        const r = reeferSettings.normalize(body.reeferSettings || {}, old?.reefer_settings || "");
        if (r.error) return { error: r.error };
        settings = reeferSettings.stored(r.settings);
      } else if (!has("reeferSettings")) settings = old?.reefer_settings || "";
    }
    return { is_shipper_owned: soc, tare_weight_kg: tare, is_non_operating_reefer: nor, reefer_settings: settings };
  };
  const saveOwnership = (id, o) => query("UPDATE containers SET is_shipper_owned=$1, tare_weight_kg=$2, is_non_operating_reefer=$3, reefer_settings=$4 WHERE id=$5",
    [o.is_shipper_owned, o.tare_weight_kg, o.is_non_operating_reefer, o.reefer_settings, id]);

  // ─── VGM as DCSA VGM 1.0 (2026-10-27) ─────────────────────────────────────
  // Marking a container's VGM Submitted sends its declaration to the carrier through its DCSA connection
  // (the carrier's integration, or the built-in DCSA carrier where allowed); changing a submitted VGM
  // sends it again (the same declarationReference replaces it); taking it back to Pending retracts it.
  // Nothing is saved unless the carrier took it. Before 2026-10-27 only a home-made note was logged.
  // `ctr` = the container row as it is about to be saved. → { ok } | { ok:false, status, error }
  async function sendVgm(shipment, ctr, user, { retract = false } = {}) {
    // An imported shipment (QA export) sends nothing to the carrier: a VGM change that needs sending is refused.
    if (shipment.imported_from) return { ok: false, status: 409, error: ctx.importedSendError(shipment.id) };
    const integ = await ctx.carrierIntegrationFor(shipment.carrier_code, "vgm");
    if (!integ?.adapter.sendVgmDeclarations)
      return { ok: false, status: 400, error: `No DCSA connection for ${shipment.carrier_code || "this carrier"} to send the VGM to: set one up under Carrier Integrations (or, for a demo, turn on App Settings → Demo carrier)` };
    let declaration;
    if (retract) declaration = vgmRetraction(ctr);
    else {
      const problems = vgmProblems(ctr);
      if (problems.length) return { ok: false, status: 400, error: `The VGM can't be sent yet: add ${problems.join(", ")}` };
      // The responsible party is the shipper on the carrier's B/L: the NVOCC when one handles the shipment, as the booking
      // and the Shipping Instructions name it (send audit, 2026-11-24); else the shipment's shipper.
      const [nvocc] = await query("SELECT customer_id, customer_name FROM shipment_parties WHERE shipment_id=$1 AND role='NVOCC'", [shipment.id]);
      const shipperId = nvocc?.customer_id || shipment.shipper_id;
      const shipper = shipperId ? await ctx.getCustomerRow(shipperId).catch(() => null) : null;
      const [office] = shipment.emo_office_id ? await query(
        "SELECT o.name AS office_name, b.name AS branch_name, b.email, b.phone FROM offices o LEFT JOIN branches b ON b.id = o.branch_id WHERE o.id=$1",
        [shipment.emo_office_id]) : [];
      declaration = buildVgmDeclaration({
        shipment, container: ctr, signatory: user?.name || user?.email || "", route: await seaRouteFor(query, shipment),
        responsible: { name: shipper?.companyName || nvocc?.customer_name || shipment.shipper_name || "",
          address: shipper ? { street: shipper.address1, postCode: shipper.postalCode, city: shipper.city, countryCode: shipper.countryIso2 } : null,
          contact: shipper && (shipper.email || shipper.phone) ? { name: shipper.companyName, email: shipper.email, phone: shipper.phone } : null },
        submitting: office ? { name: office.branch_name || office.office_name,
          contact: office.email || office.phone ? { name: office.office_name || office.branch_name, email: office.email, phone: office.phone } : null } : null,
      });
    }
    const r = await integ.adapter.sendVgmDeclarations(integ.config, [declaration]);
    if (!r.ok && r.invalid) return { ok: false, status: 400, error: `The VGM can't be sent: ${String(r.error).replace(/^Not sent: /, "")}` };
    // Every declaration tells the connection's health; a failure is kept under a reference (story TKT-CDKTEN, decision 7).
    const connVgm = { integ, carrierCode: shipment.carrier_code, operation: "vgm", area: "vgm", shipmentId: shipment.id, user: user?.name || user?.email || "" };
    if (!r.ok) {
      const connectionError = ctx.carrierConnections ? await ctx.carrierConnections.failed({ ...connVgm, result: r, request: "POST /vgm-declarations" }) : null;
      return { ok: false, status: 502, connectionError, error: connectionError ? `${connectionError.title}${connectionError.words ? ` (${connectionError.words})` : ""}. ${connectionError.fix} Reference ${connectionError.ref}.`
        : `${shipment.carrier_code} did not accept the VGM (${r.error}). Nothing was changed — try again.` };
    }
    if (ctx.carrierConnections) await ctx.carrierConnections.worked(connVgm);
    const now = new Date().toISOString();
    // The declaration record (phase 5): what went, the carrier's non-blocking feedback with it. Written by
    // the caller once the container row exists (a new container is saved after its VGM went).
    const feedback = (r.feedback || []).map(f => `${f.severity}: ${f.message}`).filter(Boolean).join("; ");
    const record = () => query(`INSERT INTO vgm_declarations (id, shipment_id, container_id, container_number, declaration_reference, carrier_code, kind,
        weight_kg, method, declared_at, signatory, responsible_party, submitting_party, carrier_feedback, payload, is_mock, sent_by, created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [`VGMD-${uid()}${uid()}`, shipment.id, ctr.id, ctr.container_number || "", declaration.declarationReference, shipment.carrier_code || "",
        retract ? "RETRACTION" : "DECLARATION", retract ? null : Number(ctr.vgm_weight_kg), retract ? "" : declaration.VGM?.method || "",
        declaration.declarationDateTime || now, declaration.authorizedPersonSignatory || "", declaration.responsibleParty?.partyName || "",
        declaration.submittingParty?.partyName || "", feedback, JSON.stringify(declaration), !!integ.row.is_simulator,
        user?.name || user?.email || "", now]);
    await query(`INSERT INTO edi_messages (id, shipment_id, carrier_code, direction, message_type,
      format, raw_payload, parsed_payload, status, correlation_id, is_mock, created_at, processed_at)
      VALUES ($1,$2,$3,'out',$4,'JSON',$5,$6,'sent',$7,$8,$9,$9)`,
      [`EDI-${uid()}`, shipment.id, shipment.carrier_code || "", retract ? "vgm_retraction" : "vgm_declaration",
        JSON.stringify({ VGMDeclarations: [declaration] }),
        JSON.stringify({ containerNumber: ctr.container_number, ...(retract ? { retracted: true } : { vgmWeightKg: Number(ctr.vgm_weight_kg), vgmMethod: ctr.vgm_method }) }),
        ctr.id, !!integ.row.is_simulator, now]);
    return { ok: true, record };
  }

  // A shipment's VGM declarations, newest first (?containerId= narrows to one container), each with the
  // documents filed against it: its evidence (VG02) and its VG01 VGM Declaration. `evidenceMissing` on the
  // container's current declaration (the newest, when it is a declaration CargoDesk sent): the user's
  // decision 2026-10-28 — evidence is optional but flagged until attached; a re-declaration needs its own.
  const mapVgmDeclaration = r => ({
    id: r.id, shipmentId: r.shipment_id, containerId: r.container_id, containerNumber: r.container_number,
    declarationReference: r.declaration_reference, carrierCode: r.carrier_code, kind: r.kind,
    weightKg: r.weight_kg === null || r.weight_kg === undefined ? null : Number(r.weight_kg), method: r.method,
    declaredAt: r.declared_at, signatory: r.signatory, responsibleParty: r.responsible_party, submittingParty: r.submitting_party,
    carrierFeedback: r.carrier_feedback, isMock: !!r.is_mock, isLegacy: !!r.is_legacy, sentBy: r.sent_by, createdAt: r.created_at,
    // The vessel, voyage and port of loading as declared (the first sea-going vessel, send audit 2026-11-24), for VG01.
    ...(() => { let p = null; try { p = r.payload ? JSON.parse(r.payload) : null; } catch { p = null; }
      const v = p?.vesselVoyageDetails || {};
      return { vessel: v.vesselName || "", voyage: v.exportVoyageNumberOrReference?.carrierVoyageNumber || "", portOfLoading: v.portOfLoading?.UNLocationCode || "" }; })(),
  });
  app.get("/api/shipments/:id/vgm-declarations", auth(), async (req, res) => {
    const rows = req.query.containerId
      ? await query("SELECT * FROM vgm_declarations WHERE shipment_id=$1 AND container_id=$2 ORDER BY created_at DESC, id DESC", [req.params.id, req.query.containerId])
      : await query("SELECT * FROM vgm_declarations WHERE shipment_id=$1 ORDER BY created_at DESC, id DESC", [req.params.id]);
    const docs = await query(`SELECT id, filename, doc_type, status, created_at, uploaded_by, vgm_declaration_id FROM shipment_documents
      WHERE shipment_id=$1 AND vgm_declaration_id <> '' AND status <> 'voided' ORDER BY created_at`, [req.params.id]);
    const docsOf = id => docs.filter(d => d.vgm_declaration_id === id).map(d => ({ id: d.id, filename: d.filename, docType: d.doc_type,
      status: d.status, createdAt: d.created_at, uploadedBy: d.uploaded_by || "" }));
    const currentOf = new Map();
    for (const r of rows) if (r.container_id && !currentOf.has(r.container_id)) currentOf.set(r.container_id, r.id);
    ok(res, rows.map(r => {
      const documents = docsOf(r.id);
      const current = currentOf.get(r.container_id) === r.id;
      return { ...mapVgmDeclaration(r), documents, current,
        evidenceMissing: current && r.kind === "DECLARATION" && !r.is_legacy && !documents.some(d => d.docType === "VG02") };
    }));
  });

  app.post("/api/containers", shipmentWrite, async (req, res) => {
    const { shipmentId, containerNumber = "",
            hsCode = "", cargoDescription = "", marksAndNumbers = "", grossWeightKg = null, volumeCbm = null, isDg = false, dgClass = "",
            vgmWeightKg = null, vgmStatus = "Pending", vgmCutoff = "", vgmMethod = "", cyCutoff = "",
            originFreeTimeDays = null, destFreeTimeDays = null,
            originDetentionFreeDays = null, destDetentionFreeDays = null,
            setTemperatureC = null } = req.body;
    const eq = await equipmentOf(req.body, null);
    if (eq.error) return err(res, eq.error);
    const { size, type, sealNumber } = eq;
    if (!shipmentId || !size || !type) return err(res, "shipmentId, size, type (or isoEquipmentCode) required");
    const pkg = packagesOf(req.body, null);
    if (pkg.error) return err(res, pkg.error);
    const own = ownershipOf(req.body, null, eq.iso);
    if (own.error) return err(res, own.error);
    if (!CONTAINER_SIZES.includes(size)) return err(res, `size must be one of: ${CONTAINER_SIZES.join(", ")}`);
    const [shipmentRowForGate] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
    if (!shipmentRowForGate) return ctx.shipmentNotFound(res, shipmentId); // in the body, so the URL guard can't answer it
    if (await blockIfWrongSide(req, res, shipmentRowForGate, 'export')) return;
    // The shipment comes in the body, not the URL, so the status-lock guard can't see it (TKT-SPXTGR).
    const lockedMsg = await lockedShipmentError(shipmentId);
    if (lockedMsg) return res.status(409).json({ error: lockedMsg, code: "SHIPMENT_LOCKED" });
    if (grossWeightKg !== null && grossWeightKg !== undefined && Number(grossWeightKg) < 0) return err(res, "grossWeightKg cannot be negative");
    if (volumeCbm !== null && volumeCbm !== undefined && Number(volumeCbm) < 0) return err(res, "volumeCbm cannot be negative");
    if (!DIRECT_VGM_STATUSES.includes(vgmStatus)) return err(res, "vgmStatus must be Pending or Submitted");
    if (vgmStatus === "Submitted" && !vgmMethod) return err(res, "A VGM method (Method 1 or Method 2) is required before marking VGM as Submitted");
    const dgErr = await checkDgPolicy(shipmentId, isDg, dgClass);
    if (dgErr) return err(res, dgErr, 422);
    const id  = `CTR-${uid()}`;
    const cnU = containerNumber.toUpperCase();
    // Container numbers are unique physical-asset identifiers (B/L, customs, terminal EDI) —
    // a blank one is allowed (quick-entry containers filled in later), but a non-blank one must
    // not collide with another container already on the same shipment.
    if (cnU && (await query("SELECT 1 FROM containers WHERE shipment_id=$1 AND container_number=$2", [shipmentId, cnU]))[0])
      return err(res, `Container number ${cnU} is already used on this shipment`, 409);
    let recordVgm = null;
    if (vgmStatus === "Submitted") {
      const sentVgm = await sendVgm(shipmentRowForGate, { ...own, id, container_number: cnU, seal_number: sealNumber, seals: JSON.stringify(eq.seals), size, type,
        iso_equipment_code: eq.iso, vgm_weight_kg: vgmWeightKg, vgm_method: vgmMethod || "" }, req.user);
      if (!sentVgm.ok) return err(res, sentVgm.error, sentVgm.status);
      recordVgm = sentVgm.record;
    }
    await query(`INSERT INTO containers (id,shipment_id,container_number,seal_number,size,type,hs_code,cargo_description,marks_and_numbers,gross_weight_kg,volume_cbm,is_dg,dg_class,
                vgm_weight_kg,vgm_status,vgm_cutoff,vgm_method,cy_cutoff,origin_free_time_days,dest_free_time_days,origin_detention_free_days,dest_detention_free_days,set_temperature_c,
                number_of_packages,package_code,package_description,dg_un_number,dg_proper_shipping_name,iso_equipment_code,seals,dg_details) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31)`,
      [id, shipmentId, cnU, sealNumber, size, type, hsCode, cargoDescription, marksAndNumbers, grossWeightKg, volumeCbm, !!isDg, dgClass,
           vgmWeightKg, vgmStatus, vgmCutoff || null, vgmMethod || "", cyCutoff || null, originFreeTimeDays, destFreeTimeDays, originDetentionFreeDays, destDetentionFreeDays, setTemperatureC,
           pkg.number_of_packages, pkg.package_code, pkg.package_description, pkg.dg_un_number, pkg.dg_proper_shipping_name, eq.iso, JSON.stringify(eq.seals), pkg.dg_details]);
    await saveOwnership(id, own);
    if (recordVgm) await recordVgm();
    const ctrRow = { ...own, id, shipment_id: shipmentId, container_number: cnU, seal_number: sealNumber, seals: JSON.stringify(eq.seals), iso_equipment_code: eq.iso, size, type, hs_code: hsCode, cargo_description: cargoDescription, marks_and_numbers: marksAndNumbers, gross_weight_kg: grossWeightKg, volume_cbm: volumeCbm, is_dg: !!isDg, dg_class: dgClass,
      number_of_packages: pkg.number_of_packages, package_code: pkg.package_code, package_description: pkg.package_description,
      dg_un_number: pkg.dg_un_number, dg_proper_shipping_name: pkg.dg_proper_shipping_name, dg_details: pkg.dg_details,
      vgm_weight_kg: vgmWeightKg, vgm_status: vgmStatus, vgm_cutoff: vgmCutoff || null, vgm_method: vgmMethod || "", cy_cutoff: cyCutoff || null,
      origin_free_time_days: originFreeTimeDays, dest_free_time_days: destFreeTimeDays,
      origin_detention_free_days: originDetentionFreeDays, dest_detention_free_days: destDetentionFreeDays,
      set_temperature_c: setTemperatureC };
    // Brand-new container has no events yet — skip the query, free-time windows start 'not-started'.
    const addedCtr = { ...mapContainer(ctrRow), ...deriveFreeTime(ctrRow, {}, null) };
    await logEvent(shipmentId, 'CONTAINER_ADDED', null, null, cnU,
      JSON.stringify({ size, type, hsCode, cargoDescription }), req.user?.name || req.user?.email || "");
    await recomputeSpacePool(shipmentId); // its TEU counts against the pool-mates' space too
    ok(res, addedCtr, 201);
  });

  app.put("/api/shipments/:shipmentId/containers/:id", shipmentWrite, async (req, res) => {
    const { containerNumber = "",
            hsCode = "", cargoDescription = "", marksAndNumbers = "", grossWeightKg = null, volumeCbm = null, isDg = false, dgClass = "",
            vgmWeightKg = null, vgmStatus = "Pending", vgmCutoff = "", vgmMethod = "", cyCutoff = "",
            originFreeTimeDays = null, destFreeTimeDays = null,
            originDetentionFreeDays = null, destDetentionFreeDays = null,
            setTemperatureC = null } = req.body;
    const cnU    = containerNumber.toUpperCase();
    const [oldCtr] = await query("SELECT * FROM containers WHERE id=$1 AND shipment_id=$2", [req.params.id, req.params.shipmentId]);
    if (!oldCtr) return err(res, "Not found", 404);
    const [shipmentRowForGate] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.shipmentId]);
    if (await blockIfWrongSide(req, res, shipmentRowForGate, 'export')) return;
    // A full-row save without size/type was refused before; it still is (isoEquipmentCode alone will do).
    if (!(req.body.size && req.body.type) && !req.body.isoEquipmentCode) return err(res, "size, type required");
    const eq = await equipmentOf(req.body, oldCtr);
    if (eq.error) return err(res, eq.error);
    const { size, type, sealNumber } = eq;
    const pkg = packagesOf(req.body, oldCtr);
    if (pkg.error) return err(res, pkg.error);
    const own = ownershipOf(req.body, oldCtr, eq.iso);
    if (own.error) return err(res, own.error);
    if (!CONTAINER_SIZES.includes(size)) return err(res, `size must be one of: ${CONTAINER_SIZES.join(", ")}`);
    if (grossWeightKg !== null && grossWeightKg !== undefined && Number(grossWeightKg) < 0) return err(res, "grossWeightKg cannot be negative");
    if (volumeCbm !== null && volumeCbm !== undefined && Number(volumeCbm) < 0) return err(res, "volumeCbm cannot be negative");
    if (cnU && (await query("SELECT 1 FROM containers WHERE shipment_id=$1 AND container_number=$2 AND id<>$3", [oldCtr.shipment_id, cnU, req.params.id]))[0])
      return err(res, `Container number ${cnU} is already used on this shipment`, 409);
    // Full-row-replace passthrough (ContainerForm's own buildPayload comment: VGM fields ride
    // along unchanged on an unrelated save) means vgmStatus is frequently resent as whatever it
    // already was — only reject an actual attempted TRANSITION into Accepted/Rejected, not an
    // already-Accepted/Rejected container being saved for something else entirely.
    if (vgmStatus !== oldCtr.vgm_status && !DIRECT_VGM_STATUSES.includes(vgmStatus))
      return err(res, "vgmStatus must be Pending or Submitted");
    if (vgmStatus === "Submitted" && !vgmMethod) return err(res, "A VGM method (Method 1 or Method 2) is required before marking VGM as Submitted");
    const dgErr = await checkDgPolicy(oldCtr.shipment_id, isDg, dgClass);
    if (dgErr) return err(res, dgErr, 422);
    const wasDeclared = ["Submitted", "Accepted"].includes(oldCtr.vgm_status);
    const vgmChanged = wasDeclared && vgmStatus === "Submitted"
      && (Number(oldCtr.vgm_weight_kg) !== Number(vgmWeightKg) || (oldCtr.vgm_method || "") !== (vgmMethod || "") || oldCtr.container_number !== cnU);
    const vgmSend = (vgmStatus === "Submitted" && oldCtr.vgm_status !== "Submitted") || vgmChanged;
    const vgmRetract = wasDeclared && vgmStatus === "Pending";
    let recordVgm = null;
    if (vgmSend || vgmRetract) {
      const sentVgm = await sendVgm(shipmentRowForGate, { ...oldCtr, ...own, container_number: cnU, seal_number: sealNumber, seals: JSON.stringify(eq.seals), size, type,
        iso_equipment_code: eq.iso, vgm_weight_kg: vgmWeightKg, vgm_method: vgmMethod || "" }, req.user, { retract: vgmRetract });
      if (!sentVgm.ok) return err(res, sentVgm.error, sentVgm.status);
      recordVgm = sentVgm.record;
    }
    const updated = await query(`UPDATE containers SET container_number=$1, seal_number=$2, size=$3, type=$4, hs_code=$5, cargo_description=$6, marks_and_numbers=$7, gross_weight_kg=$8, volume_cbm=$9, is_dg=$10, dg_class=$11,
                vgm_weight_kg=$12, vgm_status=$13, vgm_cutoff=$14, vgm_method=$15, cy_cutoff=$16, origin_free_time_days=$17, dest_free_time_days=$18, origin_detention_free_days=$19, dest_detention_free_days=$20, set_temperature_c=$21,
                number_of_packages=$23, package_code=$24, package_description=$25, dg_un_number=$26, dg_proper_shipping_name=$27,
                iso_equipment_code=$28, seals=$29, dg_details=$30 WHERE id=$22 RETURNING id`,
      [cnU, sealNumber, size, type, hsCode, cargoDescription, marksAndNumbers, grossWeightKg, volumeCbm, !!isDg, dgClass,
           vgmWeightKg, vgmStatus, vgmCutoff || null, vgmMethod || "", cyCutoff || null, originFreeTimeDays, destFreeTimeDays,
           originDetentionFreeDays, destDetentionFreeDays, setTemperatureC, req.params.id,
           pkg.number_of_packages, pkg.package_code, pkg.package_description, pkg.dg_un_number, pkg.dg_proper_shipping_name,
           eq.iso, JSON.stringify(eq.seals), pkg.dg_details]);
    if (updated.length === 0) return err(res, "Not found", 404);
    await saveOwnership(req.params.id, own);
    if (recordVgm) await recordVgm();
    const newVals = { is_shipper_owned: own.is_shipper_owned, tare_weight_kg: own.tare_weight_kg, is_non_operating_reefer: own.is_non_operating_reefer,
      reefer_settings: reeferSettings.summary(own.reefer_settings), container_number: cnU, size, type, iso_equipment_code: eq.iso, seal_number: sealNumber,
      seals: eq.seals.map(x => `${x.number}${x.source ? ` (${x.source})` : ""}`).join(", "), hs_code: hsCode,
      cargo_description: cargoDescription, marks_and_numbers: marksAndNumbers, gross_weight_kg: grossWeightKg,
      volume_cbm: volumeCbm, is_dg: !!isDg, dg_class: dgClass,
      vgm_weight_kg: vgmWeightKg, vgm_status: vgmStatus, vgm_cutoff: vgmCutoff || null, vgm_method: vgmMethod || "", cy_cutoff: cyCutoff || null,
      origin_free_time_days: originFreeTimeDays, dest_free_time_days: destFreeTimeDays,
      origin_detention_free_days: originDetentionFreeDays, dest_detention_free_days: destDetentionFreeDays,
      set_temperature_c: setTemperatureC, dg_details: dangerousGoods.summary(pkg.dg_details) };
    const meta = JSON.stringify({ containerNumber: cnU });
    const oldVals = { ...oldCtr, iso_equipment_code: oldCtr.iso_equipment_code || eq.iso, dg_details: dangerousGoods.summary(oldCtr.dg_details),
      reefer_settings: reeferSettings.summary(oldCtr.reefer_settings), is_shipper_owned: !!oldCtr.is_shipper_owned,
      is_non_operating_reefer: !!oldCtr.is_non_operating_reefer,
      seals: containerSeals(oldCtr).map(x => `${x.number}${x.source ? ` (${x.source})` : ""}`).join(", ") };
    for (const [col] of Object.entries(TRACKED_CTR_FIELDS)) {
      const o = String(oldVals[col] ?? ''), n = String(newVals[col] ?? '');
      if (o !== n && !(o === '' && n === '')) {
        await logEvent(oldCtr.shipment_id, 'CONTAINER_UPDATED', col, o, n, meta, req.user?.name || req.user?.email || "");
      }
    }
    const [row] = await query("SELECT * FROM containers WHERE id=$1", [req.params.id]);
    const evRows = await query("SELECT container_id, event_type, location, occurred_at FROM container_events WHERE container_id=$1 ORDER BY occurred_at ASC", [req.params.id]);
    const g = groupContainerEvents(evRows)[req.params.id] || { byType: {}, latest: null };
    await recomputeSpacePool(oldCtr.shipment_id);

    // TKT-OZD4V8: VGM is declared alongside Shipping Instructions in real booking
    // workflows — once every container on the shipment has VGM Submitted, treat that
    // as the si_submitted milestone step firing, rather than a separate untracked step.
    if (oldCtr.vgm_status !== 'Submitted' && vgmStatus === 'Submitted') {
      // The declaration itself went to the carrier above (sendVgm, DCSA VGM 1.0) and is in the message log.
      const allCtrs = await query("SELECT vgm_status FROM containers WHERE shipment_id=$1", [oldCtr.shipment_id]);
      if (allCtrs.length > 0 && allCtrs.every(c => c.vgm_status === 'Submitted')) {
        await autoCompleteMilestone(oldCtr.shipment_id, 'si_submitted',
          `Auto-completed — VGM submitted for all ${allCtrs.length} container(s)`);
      }
    }
    ok(res, { ...mapContainer(row), ...deriveFreeTime(row, g.byType, g.latest) });
  });

  app.delete("/api/shipments/:shipmentId/containers/:id", shipmentWrite, async (req, res) => {
    const [ctr] = await query("SELECT * FROM containers WHERE id=$1 AND shipment_id=$2", [req.params.id, req.params.shipmentId]);
    if (!ctr) return err(res, "Not found", 404);
    const [shipmentRowForGate] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.shipmentId]);
    if (await blockIfWrongSide(req, res, shipmentRowForGate, 'export')) return;
    // The carrier holds this container's VGM declaration: taking the VGM back to Pending withdraws it there
    // first (DCSA retraction). The declarations stay on record after the container goes.
    if (["Submitted", "Accepted"].includes(ctr.vgm_status))
      return err(res, `${ctr.container_number || "This container"}'s VGM is declared to ${shipmentRowForGate?.carrier_code || "the carrier"}: set it back to Pending first, which withdraws it, then remove the container`, 409);
    await query("DELETE FROM containers WHERE id=$1", [req.params.id]);
    await logEvent(ctr.shipment_id, 'CONTAINER_REMOVED', null, ctr.container_number, null,
      JSON.stringify({ size: ctr.size, type: ctr.type }), req.user?.name || req.user?.email || "");
    await recomputeSpacePool(ctr.shipment_id);
    ok(res, { deleted: req.params.id });
  });

  // ─── Bulk Container Import (direct request) ────────────────────────────────
  // Download a template, fill it, upload it back — a review-before-commit screen sits between
  // upload and actually creating anything. Columns mirror ContainerForm's own "Cargo Details"
  // section, deliberately excluding VGM/CY-cutoff/free-time fields — those are operational state
  // set later via the existing container UI as the shipment progresses, not bulk-imported cargo
  // data. The review screen's row shape ({rowNumber, data, errors}) is intentionally generic —
  // a later AI document-parsing wizard (extracting cargo data from a B/L) can feed the exact same
  // review step with AI-extracted rows instead of parsed spreadsheet rows, with no rework here.

  // Same duplication precedent as ADDITIONAL_PARTY_ROLES/BOOKABLE_CARRIERS/CONTRACT_PRESETS
  // elsewhere in this codebase — src/tokens.js's IMDG_CLASSES is frontend-only (ES module), so
  // the backend keeps its own copy of just the codes (not the full descriptions) to validate against.
  const IMDG_CLASS_CODES = ["1.1","1.2","1.3","1.4","1.5","1.6","2.1","2.2","2.3","3",
    "4.1","4.2","4.3","5.1","5.2","6.1","6.2","7","8","9"];

  const IMPORT_TEMPLATE_COLUMNS = [
    { header: "Container Number",      key: "containerNumber",  width: 18 },
    { header: "Seal Number",           key: "sealNumber",       width: 16 },
    { header: "Container Type Code*",  key: "typeCode",         width: 20 },
    { header: "HS Code",               key: "hsCode",           width: 14 },
    { header: "Cargo Description",     key: "cargoDescription", width: 32 },
    { header: "Marks & Numbers",       key: "marksAndNumbers",  width: 20 },
    { header: "Gross Weight (kg)",     key: "grossWeightKg",    width: 16 },
    { header: "Volume (CBM)",          key: "volumeCbm",        width: 14 },
    { header: "Is DG? (Y/N)",          key: "isDg",             width: 12 },
    { header: "DG Class",              key: "dgClass",          width: 12 },
    { header: "Reefer Set Temp (°C)",  key: "setTemperatureC",  width: 18 },
  ];

  // Shared between preview (informational) and commit (authoritative, re-run from scratch —
  // never trusts whatever the client hands back from its own already-shown preview pass).
  const parseImportRow = async (raw, shipmentId, typeDefsByCode) => {
    const errors = [];
    const str = v => (v === null || v === undefined ? "" : String(v)).trim();
    const containerNumber  = str(raw.containerNumber).toUpperCase();
    const sealNumber       = str(raw.sealNumber);
    const typeCode         = str(raw.typeCode).toUpperCase();
    const hsCode           = str(raw.hsCode);
    const cargoDescription = str(raw.cargoDescription);
    const marksAndNumbers  = str(raw.marksAndNumbers);
    const isDgRaw          = str(raw.isDg).toUpperCase();
    const isDg             = isDgRaw === "Y" || isDgRaw === "YES" || isDgRaw === "TRUE";
    const dgClass          = str(raw.dgClass);

    const typeDef = typeDefsByCode.get(typeCode);
    if (!typeCode) errors.push("Container Type Code is required");
    else if (!typeDef) errors.push(`"${typeCode}" is not a recognized active container type code`);

    const parseNum = (val, label) => {
      const s = str(val);
      if (!s) return null;
      const n = Number(s);
      if (Number.isNaN(n)) { errors.push(`${label} must be a number`); return null; }
      return n;
    };
    const grossWeightKg   = parseNum(raw.grossWeightKg, "Gross Weight (kg)");
    const volumeCbm       = parseNum(raw.volumeCbm, "Volume (CBM)");
    const setTemperatureC = parseNum(raw.setTemperatureC, "Reefer Set Temp (°C)");
    // Reefer set temp is deliberately not checked here — a frozen container's set point is
    // routinely negative (e.g. -18°C) — only weight/volume have no legitimate negative value.
    if (grossWeightKg !== null && grossWeightKg < 0) errors.push("Gross Weight (kg) cannot be negative");
    if (volumeCbm !== null && volumeCbm < 0) errors.push("Volume (CBM) cannot be negative");

    if (isDg && !dgClass) errors.push("DG Class is required when Is DG is Y");
    else if (isDg && !IMDG_CLASS_CODES.includes(dgClass)) errors.push(`"${dgClass}" is not a recognized IMDG class`);

    if (isDg && dgClass && IMDG_CLASS_CODES.includes(dgClass)) {
      const dgErr = await checkDgPolicy(shipmentId, isDg, dgClass);
      if (dgErr) errors.push(dgErr);
    }

    return {
      data: { containerNumber, sealNumber, typeCode, size: typeDef?.size || "", type: typeDef?.type || "",
        iso: typeDef?.iso_code || isoEquipmentCode(typeCode) || "",
        hsCode, cargoDescription, marksAndNumbers, grossWeightKg, volumeCbm, isDg, dgClass, setTemperatureC },
      errors,
    };
  };

  // parseImportRow only ever sees one row at a time, so a Container Number repeated across
  // several rows of the SAME batch — each individually valid — sailed through undetected and
  // committed as separate containers sharing an identical real-world number. Flags every row
  // whose (non-blank) Container Number appears more than once in this batch; blank numbers are
  // untouched since a real container number is optional on this template.
  // Within the file, and (validation phase 2d, C2) against the containers already on the shipment, as adding one by hand
  // refuses ("already used on this shipment"); compared in capitals, as that check does.
  const flagDuplicateContainerNumbers = async (rows, shipmentId) => {
    const onShipment = new Set((await query("SELECT container_number FROM containers WHERE shipment_id=$1", [shipmentId]))
      .map(r => String(r.container_number || "").toUpperCase()).filter(Boolean));
    const counts = new Map();
    for (const { data } of rows) {
      if (!data.containerNumber) continue;
      counts.set(data.containerNumber, (counts.get(data.containerNumber) || 0) + 1);
    }
    for (const { data, errors } of rows) {
      if (data.containerNumber && counts.get(data.containerNumber) > 1) {
        errors.push(`Container Number "${data.containerNumber}" is used by more than one row in this import batch`);
      }
      if (data.containerNumber && onShipment.has(String(data.containerNumber).toUpperCase())) {
        errors.push(`Container Number "${data.containerNumber}" is already used on this shipment`);
      }
    }
  };

  app.get("/api/containers/import-template", auth(), async (req, res) => {
    const typeRows = await query(
      "SELECT code FROM container_type_definitions WHERE is_active=TRUE ORDER BY sort_order, label"
    );
    if (typeRows.length === 0) return err(res, "No active container type definitions configured — set some up in Master Data first");

    const wb = new ExcelJS.Workbook();
    // very-hidden reference sheet backs the Excel dropdown lists — never meant to be seen or
    // edited, just referenced by the visible sheet's own data-validation formulae.
    const ref = wb.addWorksheet("Reference", { state: "veryHidden" });
    typeRows.forEach((r, i) => { ref.getCell(i + 1, 1).value = r.code; });
    ref.getCell(1, 2).value = "Y"; ref.getCell(2, 2).value = "N";
    IMDG_CLASS_CODES.forEach((c, i) => { ref.getCell(i + 1, 3).value = c; });

    const sheet = wb.addWorksheet("Containers");
    sheet.columns = IMPORT_TEMPLATE_COLUMNS;
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1A2E4A" } };

    sheet.addRow({ containerNumber: "EXAMPLE1234567", sealNumber: "SEAL0001", typeCode: typeRows[0].code,
      hsCode: "8471.30", cargoDescription: "General cargo — EXAMPLE, delete this row before importing",
      marksAndNumbers: "", grossWeightKg: 18000, volumeCbm: 58, isDg: "N", dgClass: "", setTemperatureC: "" });
    sheet.getRow(2).font = { italic: true, color: { argb: "FF888888" } };

    // Data-validation dropdowns on 300 data rows of headroom (rows 3..302) — most bad input is
    // caught in Excel itself, before the file is ever uploaded.
    for (let r = 3; r <= 302; r++) {
      sheet.getCell(`C${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`Reference!$A$1:$A$${typeRows.length}`] };
      sheet.getCell(`I${r}`).dataValidation = { type: "list", allowBlank: true, formulae: ["Reference!$B$1:$B$2"] };
      sheet.getCell(`J${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`Reference!$C$1:$C$${IMDG_CLASS_CODES.length}`] };
    }

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="cargodesk-container-import-template.xlsx"');
    wb.xlsx.write(res).then(() => res.end()).catch(() => res.status(500).end());
  });

  app.post("/api/shipments/:id/containers/import/preview", shipmentWrite, async (req, res) => {
    const { data } = req.body || {};
    if (!data) return err(res, "data (base64 file contents) is required");
    const [shipment] = await query("SELECT id FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);

    const typeDefsByCode = new Map(
      (await query("SELECT * FROM container_type_definitions WHERE is_active=TRUE")).map(t => [t.code.toUpperCase(), t])
    );

    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(Buffer.from(data, "base64")); }
    catch { return err(res, "Could not read the uploaded file — make sure it's a valid .xlsx file"); }
    // Real bug caught live: the generated template's hidden "Reference" sheet (backs the Excel
    // dropdown lists) is added BEFORE "Containers", so it's worksheets[0] — reading data rows
    // from it produced 18 nonsense "rows" out of the IMDG class reference list. Select the real
    // data sheet by name, falling back to the first sheet only for a caller-built file that
    // doesn't use the template's own sheet name at all.
    const sheet = wb.getWorksheet("Containers") || wb.worksheets[0];
    if (!sheet) return err(res, "The uploaded file has no worksheets");

    const rawRows = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber < 3) return; // row 1 = header, row 2 = the generated example row
      const v = col => { const cell = row.getCell(col).value; return (cell && typeof cell === "object" && "result" in cell) ? cell.result : cell; };
      const raw = {
        containerNumber: v(1), sealNumber: v(2), typeCode: v(3), hsCode: v(4), cargoDescription: v(5),
        marksAndNumbers: v(6), grossWeightKg: v(7), volumeCbm: v(8), isDg: v(9), dgClass: v(10), setTemperatureC: v(11),
      };
      if (Object.values(raw).every(x => x === null || x === undefined || String(x).trim() === "")) return;
      rawRows.push({ rowNumber, raw });
    });

    const rows = [];
    for (const { rowNumber, raw } of rawRows) {
      const { data: rowData, errors } = await parseImportRow(raw, req.params.id, typeDefsByCode);
      rows.push({ rowNumber, data: rowData, errors });
    }
    await flagDuplicateContainerNumbers(rows, req.params.id);
    ok(res, { rows });
  });

  app.post("/api/shipments/:id/containers/import/commit", shipmentWrite, async (req, res) => {
    const { rows } = req.body || {};
    if (!Array.isArray(rows) || rows.length === 0) return err(res, "rows array is required");
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, shipment, 'export')) return;

    const typeDefsByCode = new Map(
      (await query("SELECT * FROM container_type_definitions WHERE is_active=TRUE")).map(t => [t.code.toUpperCase(), t])
    );

    const revalidated = [];
    for (const row of rows || []) {
      const raw = { ...(row.data || {}), isDg: row.data?.isDg ? "Y" : "N" };
      const { data, errors } = await parseImportRow(raw, req.params.id, typeDefsByCode);
      revalidated.push({ rowNumber: row.rowNumber, data, errors });
    }
    await flagDuplicateContainerNumbers(revalidated, req.params.id);
    const stillFailing = revalidated.filter(r => r.errors.length > 0);
    if (stillFailing.length > 0) {
      return err(res, `${stillFailing.length} row(s) still have errors — nothing was imported`, 422);
    }

    const created = [];
    const eventsToLog = [];
    try {
      await transaction(async (tx) => {
        for (const { data } of revalidated) {
          const id = `CTR-${uid()}`;
          await tx.query(`INSERT INTO containers (id,shipment_id,container_number,seal_number,size,type,hs_code,cargo_description,marks_and_numbers,gross_weight_kg,volume_cbm,is_dg,dg_class,
                    vgm_weight_kg,vgm_status,vgm_cutoff,cy_cutoff,origin_free_time_days,dest_free_time_days,origin_detention_free_days,dest_detention_free_days,set_temperature_c,
                    iso_equipment_code,seals) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)`,
            [id, req.params.id, data.containerNumber, data.sealNumber, data.size, data.type, data.hsCode, data.cargoDescription, data.marksAndNumbers,
                 data.grossWeightKg, data.volumeCbm, !!data.isDg, data.dgClass,
                 null, "Pending", null, null, null, null, null, null, data.setTemperatureC,
                 data.iso, data.sealNumber ? JSON.stringify([{ number: data.sealNumber, source: "" }]) : ""]);
          const ctrRow = { id, shipment_id: req.params.id, container_number: data.containerNumber, seal_number: data.sealNumber, iso_equipment_code: data.iso,
            size: data.size, type: data.type, hs_code: data.hsCode, cargo_description: data.cargoDescription, marks_and_numbers: data.marksAndNumbers,
            gross_weight_kg: data.grossWeightKg, volume_cbm: data.volumeCbm, is_dg: !!data.isDg, dg_class: data.dgClass,
            vgm_weight_kg: null, vgm_status: "Pending", vgm_cutoff: null, cy_cutoff: null,
            origin_free_time_days: null, dest_free_time_days: null, origin_detention_free_days: null, dest_detention_free_days: null,
            set_temperature_c: data.setTemperatureC };
          created.push({ ...mapContainer(ctrRow), ...deriveFreeTime(ctrRow, {}, null) });
          eventsToLog.push({ size: data.size, type: data.type, hsCode: data.hsCode, cargoDescription: data.cargoDescription, containerNumber: data.containerNumber });
        }
      });
    } catch (e) {
      return err(res, e.message, 500);
    }
    // Audit-log writes deferred until after commit (see mdm.js's insertLocationRow for the same
    // reasoning) — the created containers are already durably committed at this point.
    for (const ev of eventsToLog) {
      await logEvent(req.params.id, 'CONTAINER_ADDED', null, null, ev.containerNumber,
        JSON.stringify({ size: ev.size, type: ev.type, hsCode: ev.hsCode, cargoDescription: ev.cargoDescription, source: 'bulk_import' }), req.user?.name || req.user?.email || "");
    }
    await recomputeSpacePool(req.params.id);
    ok(res, { created }, 201);
  });

  // ─── Container Events (FCL lifecycle: Empty Pickup → Gate In → Loaded → Sailed →
  //     Discharged → Gate Out → Empty Return) ────────────────────────────────

  const CONTAINER_EVENT_TYPES = ["Empty Pickup", "Gate In", "Loaded", "Sailed", "Discharged", "Gate Out", "Empty Return"];

  app.get("/api/shipments/:shipmentId/containers/:id/events", auth(), async (req, res) => {
    const rows = await query("SELECT * FROM container_events WHERE container_id=$1 AND shipment_id=$2 ORDER BY occurred_at ASC, created_at ASC", [req.params.id, req.params.shipmentId]);
    const events = rows.map(mapContainerEvent);
    // Batch-attach any condition/damage photos uploaded against a specific event (EIR,
    // TKT-QSUTQ7) — one query for the whole list, matching the batched-not-N+1 idiom the
    // demurrage/detention free-time computation already established for this same table.
    if (events.length > 0) {
      const eventIds = events.map(e => e.id);
      const ph = eventIds.map((_, i) => `$${i + 1}`).join(',');
      const photos = await query(
        `SELECT id, container_event_id, filename FROM shipment_documents WHERE container_event_id IN (${ph})`, eventIds
      );
      const photosByEvent = {};
      photos.forEach(p => { (photosByEvent[p.container_event_id] ||= []).push({ id: p.id, filename: p.filename }); });
      events.forEach(e => { e.photos = photosByEvent[e.id] || []; });
    }
    ok(res, events);
  });

  app.post("/api/shipments/:shipmentId/containers/:id/events", shipmentWrite, async (req, res) => {
    const { eventType, occurredAt, location = "", notes = "", conditionNotes = "", damageFlag = false, chassisProvider = "" } = req.body || {};
    if (!eventType || !CONTAINER_EVENT_TYPES.includes(eventType))
      return err(res, `eventType must be one of: ${CONTAINER_EVENT_TYPES.join(", ")}`);
    if (!occurredAt) return err(res, "occurredAt required");
    const [ctr] = await query("SELECT * FROM containers WHERE id=$1 AND shipment_id=$2", [req.params.id, req.params.shipmentId]);
    if (!ctr) return err(res, "Container not found", 404);
    const event = await recordContainerEvent(ctr, { eventType, occurredAt, location, notes, conditionNotes, damageFlag, chassisProvider,
      recordedBy: req.user?.name || req.user?.email || "" });
    ok(res, event, 201);
  });

  // One container event: the row, the History entry and the milestone it may complete. Shared by
  // the route above and Track & Trace (routes/carrier-tracking.js, TKT-KG4E49), so a carrier-reported
  // event moves milestones exactly like one typed in. carrierEventId = the carrier's eventID ('' by hand).
  // Each event is kept with its DCSA Track & Trace classification (phase 6, lib/dcsa/codes.js
  // CONTAINER_EVENT_DCSA): from the label for a manual one; the carrier's own for a carrier event
  // (`dcsa`). A typed location counts as a UN/LOCODE only when it is one of the shipment's own ports,
  // written alone or as "CODE · name" — "BUSAN" or "DEPOT 4" stays a free-text place (lib/schema.js
  // reads existing rows the same way).
  async function ownPortIn(shipmentId, location) {
    const code = (String(location || "").match(/^([A-Z]{2}[A-Z2-9]{3})(?=\s*·|\s*$)/) || [])[1];
    if (!code) return "";
    const [own] = await query(`SELECT 1 FROM shipments WHERE id=$1 AND $2 IN (pol, pod)
      UNION ALL SELECT 1 FROM shipment_legs WHERE shipment_id=$1 AND $2 IN (pol, pod) LIMIT 1`, [shipmentId, code]);
    return own ? code : "";
  }
  async function recordContainerEvent(ctr, { eventType, occurredAt, location = "", notes = "", conditionNotes = "", damageFlag = false,
    chassisProvider = "", recordedBy = "", carrierEventId = "", dcsa = null }) {
    const id = `CEV-${uid()}`;
    const now = new Date().toISOString();
    const cls = { ...(CONTAINER_EVENT_DCSA[eventType] || { eventType: "", code: "", emptyIndicator: "" }), ...(dcsa || {}) };
    const unLocationCode = String(dcsa?.unLocationCode || (await ownPortIn(ctr.shipment_id, location)) || "").toUpperCase();
    await query(`INSERT INTO container_events
      (id, container_id, shipment_id, event_type, location, occurred_at, recorded_by, notes, condition_notes, damage_flag, chassis_provider, created_at, carrier_event_id,
       dcsa_event_type, dcsa_event_code, event_classifier, empty_indicator, un_location_code)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [id, ctr.id, ctr.shipment_id, eventType, location, occurredAt, recordedBy, notes,
           conditionNotes, !!damageFlag, chassisProvider, now, carrierEventId,
           cls.eventType || "", cls.code || "", cls.classifier || "ACTUAL", cls.emptyIndicator || "", unLocationCode]);
    const [eventRow] = await query("SELECT * FROM container_events WHERE id=$1", [id]);
    const event = mapContainerEvent(eventRow);
    await logEvent(ctr.shipment_id, 'CONTAINER_EVENT_ADDED', null, null, `${eventType} — ${ctr.container_number}`,
      JSON.stringify({ containerId: ctr.id, eventType, occurredAt, ...(carrierEventId ? { carrierEventId } : {}) }), recordedBy);

    // TKT-OZD4V8, then DCSA-classified (phase 6, lib/milestone-events.js): once every container on the
    // shipment has the event, the milestone it stands for completes — Gate In → Cargo Gated In,
    // Sailed → Vessel Departed, Discharged at the POD → Vessel Arrived, Gate Out → Cargo Released,
    // and whatever else a template wires to a DCSA event. Manual completion and AIS stay as fallbacks.
    // The milestones this event completed come back with it (milestonesCompleted), for the caller to report.
    if (cls.eventType) {
      const n = (await query("SELECT COUNT(*)::int AS n FROM containers WHERE shipment_id=$1", [ctr.shipment_id]))[0]?.n || 0;
      event.milestonesCompleted = await ctx.milestoneEvents.onEvent(ctr.shipment_id, { eventType: cls.eventType, code: cls.code, classifier: cls.classifier || "ACTUAL",
        emptyIndicator: cls.emptyIndicator || "", unLocationCode, scope: "container", strictPlace: !!dcsa },
        `Auto-completed — all ${n} container(s) logged "${eventType}"`);
    }
    return event;
  }
  ctx.recordContainerEvent = recordContainerEvent;

  app.delete("/api/shipments/:shipmentId/container-events/:id", shipmentWrite, async (req, res) => {
    const [ev] = await query("SELECT * FROM container_events WHERE id=$1 AND shipment_id=$2", [req.params.id, req.params.shipmentId]);
    if (!ev) return err(res, "Not found", 404);
    await query("DELETE FROM container_events WHERE id=$1", [req.params.id]);
    ok(res, { deleted: req.params.id });
  });

  // ─── Container cargo manifest: pallet/box sub-level breakdown (TKT-EMFIBR) ─
  // Self-referencing tree, arbitrary depth. Returned as a flat list ordered by
  // position — the client builds the tree from parentId itself (same idiom as
  // Kanban's parent_id ticket nesting).

  app.get("/api/shipments/:shipmentId/containers/:id/packages", auth(), async (req, res) => {
    const [ctr] = await query("SELECT id FROM containers WHERE id=$1 AND shipment_id=$2", [req.params.id, req.params.shipmentId]);
    if (!ctr) return err(res, "Container not found", 404);
    const rows = await query("SELECT * FROM container_packages WHERE container_id=$1 ORDER BY position ASC, created_at ASC", [req.params.id]);
    ok(res, rows.map(mapContainerPackage));
  });

  // Resolves+validates the optional per-item value/currency (Epic TKT-P3ASH1, Story
  // TKT-PV5P5L) and precomputes its USD equivalent at today's FX rate — shared by create
  // and update so both routes stay in sync. Write-time conversion (not live-at-read), same
  // amount_usd-at-write-time idiom as contract_rates/saveRates — keeps the cargo value
  // rollup and generated documents pure sums over already-USD numbers, no FX call at read
  // time. unitValue stays null (not 0) when nothing's entered — "$0" and "not priced yet"
  // must stay distinguishable.
  async function resolvePackageValue({ unitValue, currency }) {
    const uv = (unitValue === "" || unitValue == null) ? null : parseFloat(unitValue);
    if (uv != null && (!Number.isFinite(uv) || uv < 0)) throw new Error("unitValue must be a non-negative number");
    const curr = uv != null ? (currency || "USD") : "";
    const uvUsd = uv != null ? await toUsd(uv, curr) : null;
    return { uv, curr, uvUsd };
  }

  // AES/EEI export-control fields (2026-09 FCL export gap analysis, finding #3) — declared by
  // the user, never derived: NLR (No License Required, the common case for EAR99/non-controlled
  // goods), License Required (a real license number in licenseValue), License Exception (the
  // exception symbol, e.g. TMP/RPL/GOV, in licenseValue). '' means not yet classified.
  const LICENSE_TYPES = ["", "NLR", "License Required", "License Exception"];

  app.post("/api/shipments/:shipmentId/containers/:id/packages", shipmentWrite, async (req, res) => {
    const { parentId = null, description, quantity = 1, packTypeId = null, isDg = false, dgClass = "",
            unitValue = null, currency = "", hsCode = "",
            scheduleBNumber = "", eccn = "", licenseType = "", licenseValue = "" } = req.body || {};
    if (!description || !description.trim()) return err(res, "description required");
    const qty = parseInt(quantity, 10);
    if (!Number.isFinite(qty) || qty < 1) return err(res, "quantity must be a positive integer");
    if (!LICENSE_TYPES.includes(licenseType)) return err(res, `licenseType must be one of: ${LICENSE_TYPES.filter(Boolean).join(", ")}`);
    const [ctr] = await query("SELECT id FROM containers WHERE id=$1 AND shipment_id=$2", [req.params.id, req.params.shipmentId]);
    if (!ctr) return err(res, "Container not found", 404);
    const [shipmentRowForGate] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.shipmentId]);
    if (await blockIfWrongSide(req, res, shipmentRowForGate, 'export')) return;
    if (parentId) {
      const [parent] = await query("SELECT id FROM container_packages WHERE id=$1 AND container_id=$2", [parentId, req.params.id]);
      if (!parent) return err(res, "Parent package not found on this container", 404);
    }
    let uv, curr, uvUsd;
    try { ({ uv, curr, uvUsd } = await resolvePackageValue({ unitValue, currency })); }
    catch (e) { return err(res, e.message); }
    const [{ n: siblingCount }] = await query("SELECT COUNT(*) AS n FROM container_packages WHERE container_id=$1 AND parent_id IS NOT DISTINCT FROM $2", [req.params.id, parentId]);
    const id = `PKG-${uid()}`;
    const now = new Date().toISOString();
    await query(`INSERT INTO container_packages (id, container_id, parent_id, description, quantity, position, pack_type_id, is_dg, dg_class, unit_value, currency, hs_code, unit_value_usd, created_at, schedule_b_number, eccn, license_type, license_value)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [id, req.params.id, parentId, description.trim(), qty, Number(siblingCount), packTypeId || null, !!isDg, dgClass || "",
           uv, curr, (hsCode || "").trim(), uvUsd, now, (scheduleBNumber || "").trim(), (eccn || "").trim().toUpperCase(), licenseType, (licenseValue || "").trim()]);
    const [row] = await query("SELECT * FROM container_packages WHERE id=$1", [id]);
    ok(res, mapContainerPackage(row), 201);
  });

  app.put("/api/shipments/:shipmentId/container-packages/:id", shipmentWrite, async (req, res) => {
    const [existing] = await query(
      `SELECT cp.* FROM container_packages cp JOIN containers c ON c.id = cp.container_id
       WHERE cp.id=$1 AND c.shipment_id=$2`, [req.params.id, req.params.shipmentId]);
    if (!existing) return err(res, "Not found", 404);
    const { description, quantity, packTypeId = null, isDg = false, dgClass = "",
            unitValue = null, currency = "", hsCode = "",
            scheduleBNumber = "", eccn = "", licenseType = "", licenseValue = "" } = req.body || {};
    if (!description || !description.trim()) return err(res, "description required");
    const qty = parseInt(quantity, 10);
    if (!Number.isFinite(qty) || qty < 1) return err(res, "quantity must be a positive integer");
    if (!LICENSE_TYPES.includes(licenseType)) return err(res, `licenseType must be one of: ${LICENSE_TYPES.filter(Boolean).join(", ")}`);
    let uv, curr, uvUsd;
    try { ({ uv, curr, uvUsd } = await resolvePackageValue({ unitValue, currency })); }
    catch (e) { return err(res, e.message); }
    const hs = (hsCode || "").trim();
    const sbNum = (scheduleBNumber || "").trim(), eccnU = (eccn || "").trim().toUpperCase(), licVal = (licenseValue || "").trim();
    await query("UPDATE container_packages SET description=$1, quantity=$2, pack_type_id=$3, is_dg=$4, dg_class=$5, unit_value=$6, currency=$7, hs_code=$8, unit_value_usd=$9, schedule_b_number=$10, eccn=$11, license_type=$12, license_value=$13 WHERE id=$14",
      [description.trim(), qty, packTypeId || null, !!isDg, dgClass || "", uv, curr, hs, uvUsd, sbNum, eccnU, licenseType, licVal, req.params.id]);
    ok(res, mapContainerPackage({ ...existing, description: description.trim(), quantity: qty, pack_type_id: packTypeId || null,
      is_dg: !!isDg, dg_class: dgClass || "", unit_value: uv, currency: curr, hs_code: hs, unit_value_usd: uvUsd,
      schedule_b_number: sbNum, eccn: eccnU, license_type: licenseType, license_value: licVal }));
  });

  // Deletes the package and its entire sub-tree (a package with children removed on
  // its own would otherwise orphan them with a dangling parent_id).
  app.delete("/api/shipments/:shipmentId/container-packages/:id", shipmentWrite, async (req, res) => {
    const [existing] = await query(
      `SELECT cp.* FROM container_packages cp JOIN containers c ON c.id = cp.container_id
       WHERE cp.id=$1 AND c.shipment_id=$2`, [req.params.id, req.params.shipmentId]);
    if (!existing) return err(res, "Not found", 404);
    const toDelete = [req.params.id];
    for (let i = 0; i < toDelete.length; i++) {
      const children = await query("SELECT id FROM container_packages WHERE parent_id=$1", [toDelete[i]]);
      toDelete.push(...children.map(c => c.id));
    }
    const placeholders = toDelete.map((_, i) => `$${i + 1}`).join(',');
    await query(`DELETE FROM container_packages WHERE id IN (${placeholders})`, toDelete);
    ok(res, { deleted: toDelete });
  });

  // ─── Additional Parties (Epic TKT-5XFCAP, Story TKT-HG10IK) ────────────────
  // Generic role-based party assignment, alongside (not replacing) the 4 fixed
  // shipper/consignee/notify/principal columns on shipments. role is validated
  // against ADDITIONAL_PARTY_ROLES server-side too (defense in depth — the
  // frontend picker already filters to unassigned roles from the same list).

  app.get("/api/shipments/:id/parties", auth(), async (req, res) => {
    const rows = await query("SELECT * FROM shipment_parties WHERE shipment_id=$1 ORDER BY created_at ASC", [req.params.id]);
    ok(res, rows.map(mapShipmentParty));
  });

  // The Line Agent candidates and capability gaps moved to GET /api/shipments/:id/carrier-offices
  // (routes/carrier-offices.js): an office with two candidates is shown there for a person to pick.

  app.post("/api/shipments/:id/parties", shipmentWrite, async (req, res) => {
    const { role, customerId, customerName } = req.body || {};
    if (!role || !ADDITIONAL_PARTY_ROLES.includes(role)) return err(res, "Invalid role");
    if (!customerId || !customerName) return err(res, "customerId and customerName required");
    const [sh] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!sh) return err(res, "Shipment not found", 404);
    if (PARTY_ROLE_SIDE[role] && (await blockIfWrongSide(req, res, sh, PARTY_ROLE_SIDE[role]))) return;
    const id = `PTY-${uid()}`;
    const now = new Date().toISOString();
    try {
      await query(`INSERT INTO shipment_parties (id, shipment_id, role, customer_id, customer_name, created_at)
        VALUES ($1,$2,$3,$4,$5,$6)`, [id, req.params.id, role, customerId, customerName, now]);
    } catch (e) {
      return err(res, isUniqueViolation(e) ? "This role is already assigned on this shipment — edit or remove it instead." : e.message);
    }
    // Real gap found live: assigning/reassigning/removing a party never
    // showed up on the shipment's own History tab at all — every fixed shipment field logs
    // through the TRACKED_FIELDS loop above, but this variable-length sibling table never wrote
    // to shipment_events. Mirrors that same mechanism rather than inventing a second one.
    await logEvent(req.params.id, 'PARTY_ASSIGNED', role, null, customerName, '', req.user?.name || req.user?.email || "");
    // A Trucker party is the side's Pickup/Delivery vendor too (§8.56, decision C): the two never disagree.
    if (ctx.haulage) await ctx.haulage.syncVendorFromParty(req.params.id, role, customerId, customerName, req.user?.name || req.user?.email || "");
    await maybeRescreen(req.params.id);
    const [row] = await query("SELECT * FROM shipment_parties WHERE id=$1", [id]);
    ok(res, mapShipmentParty(row), 201);
  });

  // Role is immutable once assigned (it's the row's conceptual identity, backed by the
  // UNIQUE constraint) — PUT only ever reassigns which customer fills that role.
  app.put("/api/shipments/:shipmentId/parties/:id", shipmentWrite, async (req, res) => {
    const [existing] = await query("SELECT * FROM shipment_parties WHERE id=$1 AND shipment_id=$2", [req.params.id, req.params.shipmentId]);
    if (!existing) return err(res, "Not found", 404);
    if (PARTY_ROLE_SIDE[existing.role]) {
      const [sh] = await query("SELECT * FROM shipments WHERE id=$1", [existing.shipment_id]);
      if (await blockIfWrongSide(req, res, sh, PARTY_ROLE_SIDE[existing.role])) return;
    }
    const { customerId, customerName } = req.body || {};
    if (!customerId || !customerName) return err(res, "customerId and customerName required");
    await query("UPDATE shipment_parties SET customer_id=$1, customer_name=$2 WHERE id=$3", [customerId, customerName, req.params.id]);
    await logEvent(existing.shipment_id, 'PARTY_REASSIGNED', existing.role, existing.customer_name, customerName, '', req.user?.name || req.user?.email || "");
    if (ctx.haulage) await ctx.haulage.syncVendorFromParty(existing.shipment_id, existing.role, customerId, customerName, req.user?.name || req.user?.email || "");
    await maybeRescreen(existing.shipment_id);
    ok(res, mapShipmentParty({ ...existing, customer_id: customerId, customer_name: customerName }));
  });

  app.delete("/api/shipments/:shipmentId/parties/:id", shipmentWrite, async (req, res) => {
    const [existing] = await query("SELECT * FROM shipment_parties WHERE id=$1 AND shipment_id=$2", [req.params.id, req.params.shipmentId]);
    if (!existing) return err(res, "Not found", 404);
    if (PARTY_ROLE_SIDE[existing.role]) {
      const [sh] = await query("SELECT * FROM shipments WHERE id=$1", [existing.shipment_id]);
      if (await blockIfWrongSide(req, res, sh, PARTY_ROLE_SIDE[existing.role])) return;
    }
    await query("DELETE FROM shipment_parties WHERE id=$1", [req.params.id]);
    await logEvent(existing.shipment_id, 'PARTY_REMOVED', existing.role, existing.customer_name, null, '', req.user?.name || req.user?.email || "");
    if (ctx.haulage) await ctx.haulage.syncVendorFromParty(existing.shipment_id, existing.role, "", "", req.user?.name || req.user?.email || "");
    await maybeRescreen(existing.shipment_id);
    ok(res, { deleted: req.params.id });
  });

  // ─── Involved Offices: additional (backup) offices + disaster-recovery reassignment ────────
  // Direct follow-up to the Nested Office Groups redesign. Additional offices let more than one
  // office hold Export (or Import) work at once — side-tagged so an added office renders as its
  // own home-style group in that column immediately (see OfficeColumn, ShipmentDetailPage.jsx).
  // Reassignment of the actual EMO/IMO/Controlling column is a SEPARATE, dedicated action (not
  // folded into the generic shipment PUT) so a takeover always carries a required reason and its
  // own distinct audit-log entry — a routine multi-field shipment edit shouldn't need either.
  const SIDE_OFFICE_DEPT = { Export: "SE", Import: "SI" };
  const REASSIGN_FIELD_META = {
    emoOfficeId:         { column: "emo_office_id",         side: "Export",      dept: "SE", label: "Export Managing Office" },
    imoOfficeId:         { column: "imo_office_id",         side: "Import",      dept: "SI", label: "Import Managing Office" },
    controllingOfficeId: { column: "controlling_office_id", side: "Controlling", dept: null, label: "Controlling Office" },
  };

  const officeLabel = office => office ? `${office.code} — ${office.name}` : "(none)";

  app.get("/api/shipments/:id/side-offices", auth(), async (req, res) => {
    const rows = await query(
      `SELECT so.*, o.code AS office_code, o.name AS office_name FROM shipment_side_offices so
       JOIN offices o ON o.id = so.office_id WHERE so.shipment_id=$1 ORDER BY so.added_at ASC`, [req.params.id]
    );
    ok(res, rows.map(mapSideOffice));
  });

  app.post("/api/shipments/:id/side-offices", shipmentWrite, async (req, res) => {
    const { side, officeId } = req.body || {};
    if (!SIDE_OFFICE_DEPT[side]) return err(res, "side must be 'Export' or 'Import'");
    if (!officeId) return err(res, "officeId required");
    if (!(await canEditOfficeSide(req, side))) return err(res, `You don't have permission to add a ${side} office`, 403);
    const [sh] = await query("SELECT id FROM shipments WHERE id=$1", [req.params.id]);
    if (!sh) return err(res, "Shipment not found", 404);
    const [office] = await query("SELECT * FROM offices WHERE id=$1 AND is_active=TRUE", [officeId]);
    if (!office) return err(res, "Office not found or inactive");
    if (office.department !== SIDE_OFFICE_DEPT[side]) return err(res, `Office must be a ${SIDE_OFFICE_DEPT[side]} department office for ${side}`);
    const id = `SOF-${uid()}`;
    const now = new Date().toISOString();
    try {
      await query(`INSERT INTO shipment_side_offices (id, shipment_id, side, office_id, added_at, added_by)
        VALUES ($1,$2,$3,$4,$5,$6)`, [id, req.params.id, side, officeId, now, req.user?.name || req.user?.email || ""]);
    } catch (e) {
      return err(res, isUniqueViolation(e) ? "This office is already added to this side." : e.message);
    }
    const [row] = await query(
      `SELECT so.*, o.code AS office_code, o.name AS office_name FROM shipment_side_offices so
       JOIN offices o ON o.id = so.office_id WHERE so.id=$1`, [id]
    );
    // Same History-tab gap fixed for shipment_parties above — this sibling variable-length table
    // had the identical never-logged-to-shipment_events omission.
    await logEvent(req.params.id, 'SIDE_OFFICE_ADDED', `${side} Office`, null, `${row.office_code} — ${row.office_name}`, '', req.user?.name || req.user?.email || "");
    ok(res, mapSideOffice(row), 201);
  });

  app.delete("/api/shipments/:shipmentId/side-offices/:id", shipmentWrite, async (req, res) => {
    const [existing] = await query(
      `SELECT so.*, o.code AS office_code, o.name AS office_name FROM shipment_side_offices so
       JOIN offices o ON o.id = so.office_id WHERE so.id=$1 AND so.shipment_id=$2`, [req.params.id, req.params.shipmentId]
    );
    if (!existing) return err(res, "Not found", 404);
    if (!(await canEditOfficeSide(req, existing.side))) return err(res, `You don't have permission to remove a ${existing.side} office`, 403);
    await query("DELETE FROM shipment_side_offices WHERE id=$1", [req.params.id]);
    await logEvent(existing.shipment_id, 'SIDE_OFFICE_REMOVED', `${existing.side} Office`, `${existing.office_code} — ${existing.office_name}`, null, '', req.user?.name || req.user?.email || "");
    ok(res, { deleted: req.params.id });
  });

  // Reassigning EMO/IMO/Controlling is a takeover, not a typo fix — always requires a reason and
  // always logs its own OFFICE_REASSIGNED event (the generic shipment PUT's TRACKED_FIELDS diff
  // log doesn't cover these 3 columns at all today), independent of the routine field-diff log.
  app.post("/api/shipments/:id/reassign-office", shipmentWrite, async (req, res) => {
    const { field, officeId, reason } = req.body || {};
    const meta = REASSIGN_FIELD_META[field];
    if (!meta) return err(res, "field must be one of: " + Object.keys(REASSIGN_FIELD_META).join(", "));
    if (!reason || !reason.trim()) return err(res, "A reason for reassignment is required");
    if (!(await canEditOfficeSide(req, meta.side))) return err(res, `You don't have permission to reassign the ${meta.label}`, 403);
    const [shipment] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipment) return err(res, "Shipment not found", 404);
    let newOffice = null;
    if (officeId) {
      [newOffice] = await query("SELECT * FROM offices WHERE id=$1 AND is_active=TRUE", [officeId]);
      if (!newOffice) return err(res, "Office not found or inactive");
      if (meta.dept && newOffice.department !== meta.dept) return err(res, `Office must be a ${meta.dept} department office for ${meta.label}`);
    } else if (meta.dept) {
      return err(res, `${meta.label} is required and cannot be cleared`);
    }
    const [oldOffice] = shipment[meta.column] ? await query("SELECT * FROM offices WHERE id=$1", [shipment[meta.column]]) : [null];
    await query(`UPDATE shipments SET ${meta.column}=$1 WHERE id=$2`, [officeId || null, req.params.id]);
    await logEvent(req.params.id, "OFFICE_REASSIGNED", field, officeLabel(oldOffice), officeLabel(newOffice), reason.trim(), req.user?.name || req.user?.email || "");

    // A replaced office shouldn't keep quietly handling services on THIS shipment just because
    // nothing else pointed them elsewhere — direct bug report: reassigning EMO/IMO/Controlling
    // left any service still individually assigned to the OLD office exactly where it was,
    // so the "replaced" office kept showing up as a live nested group on the Involved Offices
    // tab regardless of whether it was also marked inactive. Every lingering service on this
    // shipment now moves to the NEW office automatically, as part of the same reassignment —
    // gated by the same canEditOfficeSide check already passed above, independent of whatever
    // the caller later decides about the old office's global active/inactive status.
    let migratedServiceCount = 0;
    if (oldOffice && oldOffice.id !== (officeId || null)) {
      const lingering = await query(
        "SELECT id, side, service_type FROM shipment_services WHERE shipment_id=$1 AND office_id=$2",
        [req.params.id, oldOffice.id]
      );
      for (const svc of lingering) {
        await query("UPDATE shipment_services SET office_id=$1 WHERE id=$2", [officeId || '', svc.id]);
        await logEntityEvent('service', svc.id, 'UPDATED', 'office_id', oldOffice.id, officeId || '',
          JSON.stringify({ shipmentId: req.params.id, side: svc.side, serviceType: svc.service_type, reason: 'office_reassignment' }));
      }
      migratedServiceCount = lingering.length;
    }

    // mapShipment reads emoOfficeName/imoOfficeName/controllingOfficeName (and polName/podName)
    // off whatever the row carries — none of those are columns on `shipments` itself, only
    // resolved via a live JOIN (same query the main PUT route already uses). A bare SELECT *
    // here would leave them all blank while the reassigned column itself is correct — and since
    // the frontend merges this response straight over its cached shipment object
    // ({...s, ...updated}), that blank would silently clobber the already-correct pol/pod names
    // everywhere else the shipment is shown, not just misrender the office that was reassigned.
    // Same reasoning extends to SHIPMENT_ENRICHMENT_SELECT/JOINS (bookingStatus/teu/overdueCount/
    // margin) — this route had the identical gap for those fields until this fix.
    const [updated] = await query(`
      SELECT s.*, p1.name AS pol_name, p2.name AS pod_name,
             emo.code AS emo_office_code, emo.name AS emo_office_name,
             imo.code AS imo_office_code, imo.name AS imo_office_name,
             ctrl.code AS controlling_office_code, ctrl.name AS controlling_office_name,
             ${SHIPMENT_ENRICHMENT_SELECT}
      FROM shipments s
      LEFT JOIN port_locations p1 ON p1.unlocode = s.pol
      LEFT JOIN port_locations p2 ON p2.unlocode = s.pod
      LEFT JOIN offices emo  ON emo.id  = s.emo_office_id
      LEFT JOIN offices imo  ON imo.id  = s.imo_office_id
      LEFT JOIN offices ctrl ON ctrl.id = s.controlling_office_id
      ${SHIPMENT_ENRICHMENT_JOINS}
      WHERE s.id = $1
    `, [req.params.id]);
    ok(res, { ...mapShipment(updated), migratedServiceCount, oldOfficeId: oldOffice?.id || null });
  });

  // ─── Shipment Messages ────────────────────────────────────────────────────

  app.get("/api/shipments/:id/messages", async (req, res) => {
    const rows = await query(
      "SELECT * FROM shipment_messages WHERE shipment_id=$1 ORDER BY created_at ASC", [req.params.id]
    );
    ok(res, rows.map(r => ({ id: r.id, shipmentId: r.shipment_id, body: r.body,
      author: r.author, role: r.role, createdAt: r.created_at })));
  });

  // A message is signed by whoever is signed in: their name, and the role they work in (the X-Active-Role they switched
  // to, else their highest), labelled as the app's role switcher labels it. The request's own author/role are ignored:
  // they used to be stored as sent, so any signed-in user could post under someone else's name (found 2026-11-09).
  const MESSAGE_ROLE_LABELS = { admin: "Admin", operator: "Operator", occ_bk: "OCC Booking", occ_ay: "OCC/AY", ccl_co: "CCL/CO",
    trade_ay: "Trade/AY", trade_manager: "Trade Manager", sales: "Sales", viewer: "Viewer" };
  app.post("/api/shipments/:id/messages", async (req, res) => {
    const body = typeof req.body?.body === "string" ? req.body.body : "";
    if (body.trim().length < 15) return err(res, "Message must be at least 15 characters", 400);
    if (body.trim().length > 500) return err(res, "Message must be at most 500 characters", 400);
    const author = String(req.user?.name || req.user?.email || "User").trim();
    const roleId = ctx.deriveEffectiveRole(req.user, req);
    const role = MESSAGE_ROLE_LABELS[roleId] || roleId || "";
    const id = `MSG-${uid()}`;
    const createdAt = new Date().toISOString();
    await query("INSERT INTO shipment_messages (id,shipment_id,body,author,role,created_at) VALUES ($1,$2,$3,$4,$5,$6)",
      [id, req.params.id, body.trim(), author, role, createdAt]);
    const newMsg = { id, shipmentId: req.params.id, body: body.trim(), author, role, createdAt };
    broadcastMessage(req.params.id, newMsg);
    ok(res, newMsg, 201);
  });

  // ─── Shipment Legs ────────────────────────────────────────────────────────

  app.get("/api/shipments/:id/legs", auth(), async (req, res) => {
    const rows = await query("SELECT * FROM shipment_legs WHERE shipment_id=$1 ORDER BY leg_order ASC", [req.params.id]);
    ok(res, rows.map(ctx.mapShipmentLeg));
  });

  // ── The route's rules (the user's, 2026-11-06, "non-negotiable"; lib/route-rules.js) ──────────────────────────────
  // Every write through these routes is checked against the route it would leave behind: PKU (Merchant's Haulage, then
  // at most one Carrier's Haulage), SEA, DEL (at most one Carrier's Haulage, then Merchant's Haulage), and dates that
  // run forward. A route that breaks them is refused with 400 { error, problems }: what is wrong, and the order it
  // should have. Routes already stored out of order are left as they are (the user's call) until one of them is saved.
  // The server's own writers (AIS, DCSA events, booking escalations) don't pass through here.

  // One leg as a request describes it → the values to store, or { error }. `existing` (a shipment_legs row) keeps its
  // date sources when a date is unchanged: a changed date reaching an API route is a manual correction, so it clears an
  // AIS/carrier confirmation; saving other fields doesn't (the AIS listener writes its dates directly, never here).
  const legValues = (body, existing = null) => {
    const { legType='SEA', movementType='SEA', movementBy='',
            mot: rawMot, pol='', pod='', polName='', podName='', etd=null, eta=null, carrierCode='',
            polLocType: sentPolLocType='Terminal', podLocType: sentPodLocType='Terminal',
            polLatitude=null, polLongitude=null, podLatitude=null, podLongitude=null,
            vessel='', vesselImo='', voyage='', contractType='', contractRef='' } = body || {};
    const mot = rawMot || LEG_TO_MOT[legType] || 'SEA';
    const polLocType = seaLegLocType(legType, sentPolLocType), podLocType = seaLegLocType(legType, sentPodLocType);
    const polPoint = resolveLegPoint(legType, polLocType, pol, polLatitude, polLongitude);
    if (polPoint.error) return { error: polPoint.error };
    const podPoint = resolveLegPoint(legType, podLocType, pod, podLatitude, podLongitude);
    if (podPoint.error) return { error: podPoint.error };
    if (!validCoord(polPoint.lat, -90, 90)) return { error: "POL latitude must be between -90 and 90" };
    if (!validCoord(polPoint.lng, -180, 180)) return { error: "POL longitude must be between -180 and 180" };
    if (!validCoord(podPoint.lat, -90, 90)) return { error: "POD latitude must be between -90 and 90" };
    if (!validCoord(podPoint.lng, -180, 180)) return { error: "POD longitude must be between -180 and 180" };
    const etdSource = existing ? (etd !== (existing.etd || null) ? '' : existing.etd_source) : '';
    const etaSource = existing ? (eta !== (existing.eta || null) ? '' : existing.eta_source) : '';
    // Who is at the carrier's door (P2, 2026-11-25): only on a Carrier's Haulage Pick-up leg from a Door ("Pick up at") or a
    // Delivery leg to one ("Deliver at"); anywhere else cleared. A save that doesn't carry the field keeps what is stored.
    const has = k => Object.prototype.hasOwnProperty.call(body || {}, k);
    const doorCustomer = (end, applies) => {
      if (!applies) return { id: '', name: '' };
      const id = has(`${end}CustomerId`) ? String(body[`${end}CustomerId`] || '').trim() : (existing?.[`${end}_customer_id`] || '');
      const name = has(`${end}CustomerName`) ? String(body[`${end}CustomerName`] || '').trim().slice(0, 200) : (existing?.[`${end}_customer_name`] || '');
      return id ? { id, name } : { id: '', name: '' };
    };
    const carriers = movementType === "Carrier's Haulage";
    const polCustomer = doorCustomer("pol", carriers && legType === "Pick-up" && polLocType === "Door");
    const podCustomer = doorCustomer("pod", carriers && legType === "Delivery" && podLocType === "Door");
    return { v: { mot, legType, movementType, movementBy, pol: polPoint.code, pod: podPoint.code,
      polName: polPoint.code ? polName : '', podName: podPoint.code ? podName : '', polLocType, podLocType,
      polLatitude: polPoint.lat, polLongitude: polPoint.lng, podLatitude: podPoint.lat, podLongitude: podPoint.lng,
      etd: etd || null, eta: eta || null, carrierCode, vessel, vesselImo, voyage, contractType, contractRef, etdSource, etaSource,
      polCustomerId: polCustomer.id, polCustomerName: polCustomer.name, podCustomerId: podCustomer.id, podCustomerName: podCustomer.name } };
  };
  const insertLeg = (q, shipmentId, id, order, v) => q(`INSERT INTO shipment_legs (id,shipment_id,leg_order,mot,leg_type,movement_type,pol,pod,pol_name,pod_name,pol_loc_type,pod_loc_type,pol_latitude,pol_longitude,pod_latitude,pod_longitude,etd,eta,carrier_code,vessel,vessel_imo,voyage,movement_by,contract_type,contract_ref,created_at,pol_customer_id,pol_customer_name,pod_customer_id,pod_customer_name)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30)`,
    [id, shipmentId, order, v.mot, v.legType, v.movementType, v.pol, v.pod, v.polName, v.podName, v.polLocType, v.podLocType,
     v.polLatitude, v.polLongitude, v.podLatitude, v.podLongitude, v.etd, v.eta, v.carrierCode, v.vessel, v.vesselImo, v.voyage,
     v.movementBy, v.contractType, v.contractRef, new Date().toISOString(), v.polCustomerId || '', v.polCustomerName || '', v.podCustomerId || '', v.podCustomerName || '']);
  const updateLeg = (q, id, order, v) => q(`UPDATE shipment_legs SET mot=$1,leg_type=$2,movement_type=$3,pol=$4,pod=$5,pol_name=$6,pod_name=$7,pol_loc_type=$8,pod_loc_type=$9,pol_latitude=$10,pol_longitude=$11,pod_latitude=$12,pod_longitude=$13,etd=$14,eta=$15,carrier_code=$16,vessel=$17,vessel_imo=$18,voyage=$19,movement_by=$20,contract_type=$21,contract_ref=$22,leg_order=$23,etd_source=$24,eta_source=$25,
      pol_customer_id=$27,pol_customer_name=$28,pod_customer_id=$29,pod_customer_name=$30 WHERE id=$26`,
    [v.mot, v.legType, v.movementType, v.pol, v.pod, v.polName, v.podName, v.polLocType, v.podLocType,
     v.polLatitude, v.polLongitude, v.podLatitude, v.podLongitude, v.etd, v.eta, v.carrierCode, v.vessel, v.vesselImo, v.voyage,
     v.movementBy, v.contractType, v.contractRef, order, v.etdSource, v.etaSource, id,
     v.polCustomerId || '', v.polCustomerName || '', v.podCustomerId || '', v.podCustomerName || '']);
  const storedRoute = async shipmentId =>
    query("SELECT * FROM shipment_legs WHERE shipment_id=$1 ORDER BY leg_order ASC, created_at ASC", [shipmentId]);
  // [{ id, v | row }] in route order, and the stored rows it replaces → refused (and answered) or not. The save rule (the
  // user, 2026-12-04, validation phase 2c): refused when the save adds a problem, or when the stored route already had
  // problems and the save fixes none of them (a route with two gaps can be mended one leg at a time).
  const refuseRoute = (res, route, stored = []) => {
    const after = routeProblems(route.map(r => r.v || ctx.mapShipmentLeg(r.row)));
    if (!after.length) return false;
    const before = routeProblems(stored.map(row => ctx.mapShipmentLeg(row)));
    const verdict = routeVerdict(before, stored.map(row => row.id), after, route.map(r => r.id));
    if (verdict.ok) return false;
    res.status(400).json(routeRefusal(verdict.added.length ? verdict.added : after, { fixFirst: !verdict.added.length }));
    return true;
  };
  // Positions 0..n-1 for every leg whose stored leg_order differs (one statement per leg that moved).
  const restamp = async (q, route) => {
    for (const [i, r] of route.entries()) if (r.row && r.row.leg_order !== i) await q("UPDATE shipment_legs SET leg_order=$1 WHERE id=$2", [i, r.id]);
  };

  // Adds a leg. `legOrder` (optional) is the position in the route to put it at; without it the leg goes last.
  app.post("/api/shipments/:id/legs", shipmentWrite, async (req, res) => {
    const [shipmentRow] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipmentRow) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, shipmentRow, 'export')) return;
    const r = legValues(req.body);
    if (r.error) return err(res, r.error);
    const id = `LEG-${uid()}`;
    const storedRows = await storedRoute(req.params.id);
    const route = storedRows.map(row => ({ id: row.id, row }));
    const want = Number.isInteger(req.body?.legOrder) ? Math.max(0, Math.min(route.length, req.body.legOrder)) : route.length;
    route.splice(want, 0, { id, v: r.v });
    if (refuseRoute(res, route, storedRows)) return;
    await transaction(async tx => {
      await insertLeg(tx.query, req.params.id, id, want, r.v);
      await restamp(tx.query, route);
    });
    await syncShipmentFromLegs(req.params.id, req.user?.name || req.user?.email || "");
    // A hand-entered SEA leg with a real ETD counts as "has a schedule" for booking
    // auto-creation purposes too — see ensureBookingCreated's comment in server.js.
    await ensureBookingCreated(req.params.id);
    const [row] = await query("SELECT * FROM shipment_legs WHERE id=$1", [id]);
    ok(res, ctx.mapShipmentLeg(row), 201);
  });

  // Saves a whole route at once (2026-11-06): body { legs: [...] } in route order. A leg with the id of one of this
  // shipment's legs updates it, one without an id (or a draft_… id) is added, and a stored leg the list leaves out is
  // removed. Checked once, written in one transaction: all or nothing. Contracts & Schedules' Save, the edit form's
  // route table and the sailing pick go through here, so no half-written route is ever checked on its own.
  app.put("/api/shipments/:id/legs", shipmentWrite, async (req, res) => {
    const [shipmentRow] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipmentRow) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, shipmentRow, 'export')) return;
    if (!Array.isArray(req.body?.legs)) return err(res, "legs must be the route's legs, in order");
    const stored = await storedRoute(req.params.id);
    const byId = new Map(stored.map(row => [row.id, row]));
    const route = [];
    for (const [i, leg] of req.body.legs.entries()) {
      const sentId = leg?.id ? String(leg.id) : "";
      const row = sentId && !sentId.startsWith("draft_") ? byId.get(sentId) : null;
      if (sentId && !sentId.startsWith("draft_") && !row) return err(res, `Leg ${i + 1} (${sentId}) is not one of this shipment's legs`);
      if (row && route.some(x => x.id === row.id)) return err(res, `Leg ${i + 1} (${sentId}) is in the list twice`);
      const r = legValues(leg, row);
      if (r.error) return err(res, `Leg ${i + 1}: ${r.error}`);
      route.push({ id: row ? row.id : `LEG-${uid()}`, row, v: r.v });
    }
    if (refuseRoute(res, route, stored)) return;
    const keep = new Set(route.filter(r => r.row).map(r => r.id));
    await transaction(async tx => {
      for (const row of stored) if (!keep.has(row.id)) await tx.query("DELETE FROM shipment_legs WHERE id=$1", [row.id]);
      for (const [i, r] of route.entries()) {
        if (r.row) await updateLeg(tx.query, r.id, i, r.v);
        else await insertLeg(tx.query, req.params.id, r.id, i, r.v);
      }
    });
    await syncShipmentFromLegs(req.params.id, req.user?.name || req.user?.email || "");
    await ensureBookingCreated(req.params.id);
    ok(res, (await storedRoute(req.params.id)).map(ctx.mapShipmentLeg));
  });

  // Updates one leg. A `legOrder` other than the leg's stored one moves it to that position in the route.
  app.put("/api/shipments/:id/legs/:legId", shipmentWrite, async (req, res) => {
    const [shipmentRow] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipmentRow) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, shipmentRow, 'export')) return;
    const stored = await storedRoute(req.params.id);
    const existing = stored.find(row => row.id === req.params.legId);
    if (!existing) return err(res, "Not found", 404);
    const r = legValues(req.body, existing);
    if (r.error) return err(res, r.error);
    const route = stored.map(row => ({ id: row.id, row }));
    const at = route.findIndex(x => x.id === req.params.legId);
    const legOrder = req.body?.legOrder;
    const moveTo = Number.isInteger(legOrder) && legOrder !== existing.leg_order ? Math.max(0, Math.min(route.length - 1, legOrder)) : at;
    const [self] = route.splice(at, 1);
    route.splice(moveTo, 0, { ...self, v: r.v, row: null, moved: true });
    if (refuseRoute(res, route, stored)) return;
    await transaction(async tx => {
      await updateLeg(tx.query, req.params.legId, route.findIndex(x => x.id === req.params.legId), r.v);
      await restamp(tx.query, route);
    });
    await syncShipmentFromLegs(req.params.id, req.user?.name || req.user?.email || "");
    await ensureBookingCreated(req.params.id);
    const [row] = await query("SELECT * FROM shipment_legs WHERE id=$1", [req.params.legId]);
    ok(res, ctx.mapShipmentLeg(row));
  });

  app.delete("/api/shipments/:id/legs/:legId", shipmentWrite, async (req, res) => {
    const [shipmentRow] = await query("SELECT * FROM shipments WHERE id=$1", [req.params.id]);
    if (!shipmentRow) return err(res, "Shipment not found", 404);
    if (await blockIfWrongSide(req, res, shipmentRow, 'export')) return;
    // The route without it runs the same rules (validation phase 2c): taking out a middle leg opens a gap between its
    // neighbours, which is refused like any other save that adds a problem.
    const storedRows = await storedRoute(req.params.id);
    if (!storedRows.some(row => row.id === req.params.legId)) return err(res, "Not found", 404);
    if (refuseRoute(res, storedRows.filter(row => row.id !== req.params.legId).map(row => ({ id: row.id, row })), storedRows)) return;
    const deleted = await query("DELETE FROM shipment_legs WHERE id=$1 AND shipment_id=$2 RETURNING id", [req.params.legId, req.params.id]);
    if (deleted.length === 0) return err(res, "Not found", 404);
    await syncShipmentFromLegs(req.params.id, req.user?.name || req.user?.email || "");
    ok(res, { deleted: req.params.legId });
  });
};
