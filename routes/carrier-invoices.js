"use strict";

const { applyColumnFilters, filterOptions, applySearch, applySort, paginate, blanksLast } = require("../lib/tableQuery");
const { freightTermOf: termOfFreightTerms } = require("../lib/payment-terms");

// Freight Audit & Payment — reconciles a carrier's own submitted invoice against what was
// actually CONTRACTED (contract_rates) and/or already accrued (shipment_cost_lines), instead of
// trusting the carrier's number at face value. Distinct from the existing accrued->actualized->
// posted state machine on shipment_cost_lines: that tracks CargoDesk's OWN cost estimate maturing
// into a real figure over time; this validates an EXTERNAL document against what was agreed.
//
// Line lifecycle: pending (no contract rate/cost line found to compare against) -> matched
// (compared, within tolerance) | variance (compared, outside tolerance) -> approved | disputed.
// Approving a line posts it into the existing cost-line lifecycle exactly like the manual
// "Actualize" action would (routes/shipment-ops.js's PATCH .../cost-lines/:id/actualize), or
// creates a new accrued+actualized cost line in one step if nothing existing matched.
module.exports = function carrierInvoicesRoutes(app, ctx) {
  const { query, ok, err, uid, requireRole, mapCarrierInvoice, mapCarrierInvoiceLine, mapCostLine,
          logEntityEvent, toUsd, SERVICE_CODE_MAP, getSettings, callContractService,
          applyShipmentAccessFilter, mapShipment } = ctx;
  // K1 answer 4 A: a carrier's code is an alias on the Charge Codes list (SERVICE_CODE_MAP is refilled from it); one the list
  // doesn't know lands as Other, and the line says so (codeUnknown) so Freight Audit can warn.
  const withChargeName = l => {
    const m = mapCarrierInvoiceLine(l);
    const known = SERVICE_CODE_MAP[String(l.service_code || "").toUpperCase()];
    return { ...m, chargeName: known || "Other", codeUnknown: !known && !!String(l.service_code || "").trim() };
  };

  const invoiceWrite = requireRole(["admin", "operator", "occ_bk"]);
  // Same tier as routes/shipment-ops.js's postGate — approving a line writes/actualizes a real
  // cost line, the same class of action as posting one.
  const approveGate = requireRole(["admin", "operator"]);

  // 2026-09-06 audit — CRITICAL: every route in this file operates on a shipment by its own
  // CINV-/CINL- id (or a shipmentId in the request body/query), never through a URL
  // :shipmentId param — the systemic 2026-09-03 shipmentScopeParamCheck fix (server.js's
  // app.param guard) only fires on a literal :id/:shipmentId route param, so it never covered
  // this file at all. Verified live before fixing: a scoped occ_bk user (restricted to one POL)
  // could read every carrier invoice company-wide via the list/exceptions/detail routes below,
  // dispute a line, and create a brand-new invoice, all on a shipment entirely outside their
  // scope. This helper is the single choke point every route below now goes through.
  async function loadScopedShipment(shipmentId, req) {
    const [row] = await query("SELECT * FROM shipments WHERE id=$1", [shipmentId]);
    if (!row) return null;
    const [allowed] = await applyShipmentAccessFilter([mapShipment(row)], req.user, req);
    return allowed ? row : null;
  }

  const INVOICE_STATUSES = ["Pending", "Reconciled", "Approved", "Disputed"];
  const LINE_STATUSES = ["pending", "matched", "variance", "approved", "disputed"];

  // ─── Matching engine ────────────────────────────────────────────────────────

  // Resolves the contract's current rates, respecting the contract_source toggle exactly like
  // createRateSnapshot (server.js) does — 'remote' mode fetches from the standalone Contract
  // Management Service instead of the local contract_rates table.
  async function loadContractRates(contractId) {
    if (((await getSettings()).contract_source || "local") === "remote") {
      try { return (await callContractService("GET", `/internal/contracts/${contractId}`)).rates.map(r => ({
        service_code: r.serviceCode || "", amount: r.amount, currency: r.currency || "USD",
        amount_usd: r.amountUsd, unit: r.unit || "per_container", container_type: r.containerType || "",
        routing_id: r.routingId || "",
      })); }
      catch { return []; }
    }
    return await query("SELECT service_code, amount, currency, amount_usd, unit, container_type, routing_id FROM contract_rates WHERE contract_id=$1", [contractId]);
  }

  function pickRate(rates, serviceCode, containerType, routingId, unit) {
    const candidates = rates.filter(r =>
      (r.service_code || "").toUpperCase() === serviceCode.toUpperCase() &&
      (r.routing_id === routingId || !r.routing_id) &&
      (unit ? (r.unit || "per_container") === unit : (r.unit || "per_container") !== "per_day"));
    if (!candidates.length) return null;
    return candidates.find(r => r.container_type && r.container_type.toUpperCase() === containerType.toUpperCase())
      || candidates.find(r => !r.container_type) || candidates[0];
  }

  // freeTimeWindow is duplicated (not imported) from routes/shipments.js — a small, stable, pure
  // date-math function, same "two independent copies" convention already used throughout this
  // codebase for helpers that would otherwise need new ctx plumbing across an encapsulation
  // boundary. Keep in sync manually if the free-time model ever changes.
  function freeTimeWindow(freeDays, startAt, closeAt) {
    if (freeDays == null) return { state: "no-window", daysLate: 0 };
    const startParsed = startAt ? new Date(startAt) : null;
    if (!startParsed || isNaN(startParsed)) return { state: "not-started", daysLate: 0 };
    const expiresAt = new Date(startParsed.getTime() + freeDays * 86400000);
    const closeParsed = closeAt ? new Date(closeAt) : null;
    const endPoint = (closeParsed && !isNaN(closeParsed)) ? closeParsed : new Date();
    const daysLate = Math.round((endPoint - expiresAt) / 86400000);
    return { state: daysLate > 0 ? "late" : "on-time", daysLate: Math.max(0, daysLate) };
  }

  // Returns { expectedAmount, expectedCurrency, expectedAmountUsd, expectedSource, matchedCostLineId }
  // — expectedSource '' means no comparison was possible at all (flows into line status 'pending').
  async function matchLine(shipment, line) {
    const noMatch = { expectedAmount: null, expectedCurrency: "USD", expectedAmountUsd: null, expectedSource: "", matchedCostLineId: "" };
    const serviceCode = (line.serviceCode || "").toUpperCase();

    // Detention/Demurrage pre-audit: independently compute the expected charge from the
    // container's own free-time window instead of trusting the carrier's D&D line at face value.
    // DET (Detention, carrier equipment held outside the terminal) and DEM (Demurrage, terminal
    // dwell time) are two distinct charge types with their own free-time allowance and their own
    // container_events anchor pair — a DET line must be checked against the detention window,
    // never the demurrage one (previously both service codes were silently compared against the
    // same demurrage-only window, since that was the only one this app tracked).
    if (line.containerId && line.freeTimeSide && (serviceCode === "DET" || serviceCode === "DEM")) {
      const [container] = await query("SELECT * FROM containers WHERE id=$1 AND shipment_id=$2", [line.containerId, shipment.id]);
      if (!container) return noMatch;
      const events = await query("SELECT event_type, occurred_at FROM container_events WHERE container_id=$1 ORDER BY occurred_at ASC", [line.containerId]);
      const byType = {};
      for (const e of events) byType[e.event_type] = e.occurred_at;
      const isOrigin = line.freeTimeSide === "origin";
      const isDetention = serviceCode === "DET";
      const freeDays = isDetention
        ? (isOrigin ? container.origin_detention_free_days : container.dest_detention_free_days)
        : (isOrigin ? container.origin_free_time_days : container.dest_free_time_days);
      const startAt = isDetention
        ? (isOrigin ? byType["Empty Pickup"] : byType["Gate Out"])
        : (isOrigin ? byType["Gate In"] : byType["Discharged"]);
      const closeAt = isDetention
        ? (isOrigin ? byType["Gate In"] : byType["Empty Return"])
        : (isOrigin ? byType["Sailed"] : byType["Gate Out"]);
      const w = freeTimeWindow(freeDays, startAt, closeAt);
      if (w.daysLate <= 0) return { ...noMatch, expectedSource: "dnd_calc" }; // computed: nothing owed
      if (!shipment.contract_id) return { ...noMatch, expectedSource: "dnd_calc" };
      const rates = await loadContractRates(shipment.contract_id);
      const containerType = `${container.size || ""}${container.type || ""}`;
      const rate = pickRate(rates, serviceCode, containerType, shipment.contract_routing_id || "", "per_day");
      if (!rate) return { ...noMatch, expectedSource: "dnd_calc" }; // late, but no per-day rate on file to check against
      const expectedAmount = rate.amount * w.daysLate;
      const expectedAmountUsd = (rate.amount_usd || 0) * w.daysLate;
      return { expectedAmount, expectedCurrency: rate.currency || "USD", expectedAmountUsd, expectedSource: "dnd_calc", matchedCostLineId: "" };
    }

    // Regular path — prefer an existing, still-accrued cost line (the shipment's own estimate for
    // this exact charge) over the contract's live rate, since the accrual is what was actually
    // quoted/booked at the time, which can differ from what the current live contract rate says.
    const chargeCode = SERVICE_CODE_MAP[serviceCode] || "Other";
    const [costLine] = await query(`
      SELECT * FROM shipment_cost_lines
      WHERE shipment_id=$1 AND type='BUY' AND status='accrued' AND charge_code=$2 AND (container_id=$3 OR container_id='')
      ORDER BY (container_id=$3) DESC, created_at ASC LIMIT 1
    `, [shipment.id, chargeCode, line.containerId || ""]);
    if (costLine) {
      return {
        expectedAmount: costLine.amount, expectedCurrency: costLine.currency,
        // A spot offer's BUY line (SPOT rates, 2026-10-21) is what was bought from this carrier.
        expectedAmountUsd: costLine.amount * costLine.exchange_rate, expectedSource: costLine.source === "spot_offer" ? "spot_offer" : "cost_line",
        matchedCostLineId: costLine.id,
      };
    }

    if (!shipment.contract_id) return noMatch;
    const rates = await loadContractRates(shipment.contract_id);
    const container = line.containerId ? (await query("SELECT size, type FROM containers WHERE id=$1", [line.containerId]))[0] : null;
    const containerType = container ? `${container.size || ""}${container.type || ""}` : "";
    const rate = pickRate(rates, serviceCode, containerType, shipment.contract_routing_id || "");
    if (!rate) return noMatch;
    return {
      expectedAmount: rate.amount, expectedCurrency: rate.currency || "USD",
      expectedAmountUsd: rate.amount_usd || 0, expectedSource: "contract_rate", matchedCostLineId: "",
    };
  }

  async function computeLine(shipment, line) {
    const amountUsd = await toUsd(line.amount || 0, line.currency || "USD");
    const match = await matchLine(shipment, line);
    let varianceUsd = null, variancePct = null, status = "pending";
    if (match.expectedSource === "dnd_calc" && match.expectedAmount == null) {
      // Independently computed as "nothing owed" or "no per-day rate to check against" — either
      // way there's a real carrier-submitted amount with nothing to compare it to; treat as a
      // variance (not silently 'matched') since a D&D charge with no computed basis is exactly
      // the kind of line a human should look at, not the kind that should auto-clear.
      status = "variance";
    } else if (match.expectedAmountUsd != null) {
      varianceUsd = amountUsd - match.expectedAmountUsd;
      variancePct = match.expectedAmountUsd !== 0 ? (varianceUsd / match.expectedAmountUsd) * 100 : (varianceUsd === 0 ? 0 : null);
      const tolerancePct = Math.abs(Number((await getSettings()).fap_variance_tolerance_pct) || 2);
      status = (variancePct != null && Math.abs(variancePct) <= tolerancePct) ? "matched" : "variance";
    }
    return { ...match, amountUsd, varianceUsd, variancePct, status };
  }

  async function recomputeInvoiceStatus(invoiceId) {
    const lines = await query("SELECT status FROM carrier_invoice_lines WHERE invoice_id=$1", [invoiceId]);
    let status = "Reconciled";
    if (lines.some(l => l.status === "disputed")) status = "Disputed";
    else if (lines.some(l => l.status === "pending" || l.status === "variance")) status = "Pending";
    else if (lines.length > 0 && lines.every(l => l.status === "approved")) status = "Approved";
    await query("UPDATE carrier_invoices SET status=$1 WHERE id=$2", [status, invoiceId]);
    return status;
  }

  async function insertLine(invoiceId, sortIndex, line, computed) {
    const id = `CINL-${uid()}`;
    await query(`INSERT INTO carrier_invoice_lines
      (id, invoice_id, sort_order, service_code, description, container_id, free_time_side, amount, currency, amount_usd,
       expected_amount, expected_currency, expected_amount_usd, expected_source, matched_cost_line_id,
       variance_usd, variance_pct, status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [id, invoiceId, sortIndex, line.serviceCode || "", line.description || "", line.containerId || "", line.freeTimeSide || "",
           line.amount || 0, line.currency || "USD", computed.amountUsd,
           computed.expectedAmount, computed.expectedCurrency, computed.expectedAmountUsd, computed.expectedSource,
           computed.matchedCostLineId, computed.varianceUsd, computed.variancePct, computed.status]);
    return id;
  }

  // ─── Exception queue — MUST be before /:id ─────────────────────────────────
  // Worst-variance-first, capped rather than fully paginated — this is a queue meant to be
  // worked down to zero (Approve/Dispute each line), not browsed page by page, so a plain
  // LIMIT here (previously absent entirely) is a reasonable safety cap without adding full
  // pagination UI to what should rarely have more than a couple hundred open lines at once.
  // The cap applies BEFORE the scope filter (unchanged), so a scoped caller can see fewer than 200.
  // Shared by the bare-array route below (the tab's count badge; tests depend on its exact shape)
  // and the table view.
  async function loadExceptionRows(req) {
    const rows = await query(`
      SELECT l.*, i.shipment_id, i.carrier_code, i.invoice_number, i.invoice_date, i.currency AS invoice_currency
      FROM carrier_invoice_lines l JOIN carrier_invoices i ON i.id = l.invoice_id
      WHERE l.status IN ('pending','variance')
      ORDER BY ABS(COALESCE(l.variance_usd, 0)) DESC
      LIMIT 200
    `);
    if (rows.length === 0) return [];
    const shipmentIds = [...new Set(rows.map(r => r.shipment_id))];
    const ph = shipmentIds.map((_, i) => `$${i + 1}`).join(",");
    const shipmentRows = await query(`SELECT * FROM shipments WHERE id IN (${ph})`, shipmentIds);
    const allowedIds = new Set((await applyShipmentAccessFilter(shipmentRows.map(mapShipment), req.user, req)).map(s => s.id));
    return rows.filter(r => allowedIds.has(r.shipment_id)).map(r => ({
      ...withChargeName(r),
      shipmentId: r.shipment_id, carrierCode: r.carrier_code || "",
      invoiceNumber: r.invoice_number || "", invoiceDate: r.invoice_date || "",
    }));
  }

  app.get("/api/carrier-invoices/exceptions", async (req, res) => {
    ok(res, await loadExceptionRows(req));
  });

  // ─── Table views (Freight Audit page, shared table system — ARCHITECTURE.md §8.23) ──────────────
  // Column → what each table shows and filters on; ONE definition per table feeds both its list
  // filters and its /filter-options, so a header checklist can never offer a value the filter
  // doesn't understand. `invoice` is the same "number, else id" the Invoice # column renders.
  const INVOICE_COLUMNS = {
    invoice:  i => i.invoiceNumber || i.id,
    shipment: i => i.shipmentId,
    carrier:  i => i.carrierCode,
    date:     i => i.invoiceDate,
    status:   i => i.status,
  };
  const invoiceSearchText = i => [i.id, i.invoiceNumber, i.shipmentId, i.carrierCode, i.notes].join(" ");
  // The SQL already returns newest-created-first, which is the default and needs no entry here.
  const INVOICE_SORTERS = {
    oldest:  (a, b) => String(a.createdAt).localeCompare(String(b.createdAt)),
    date:    blanksLast(i => i.invoiceDate, { desc: true }),
    invoice: blanksLast(i => i.invoiceNumber),
  };

  const EXCEPTION_COLUMNS = {
    shipment: e => e.shipmentId,
    invoice:  e => e.invoiceNumber || e.invoiceId,
    service:  e => e.serviceCode,
    status:   e => e.status,
  };
  const exceptionSearchText = e =>
    [e.shipmentId, e.invoiceNumber, e.invoiceId, e.serviceCode, e.description, e.carrierCode].join(" ");
  // Default order is worst-variance-first (the SQL's ORDER BY), which is what the queue exists for.
  const EXCEPTION_SORTERS = {
    amount: (a, b) => (b.amountUsd || 0) - (a.amountUsd || 0),
  };

  // Scope-filter BEFORE anything else (2026-09-06 audit — same finding as /exceptions above) so `total`,
  // the returned page and the checklist options are all correct for a scoped caller, not just safe.
  // Filters the full matching set in JS rather than SQL since applyShipmentAccessFilter's scope rules
  // (pol/trade_lane/country) aren't expressible as a WHERE clause against this table.
  const loadVisibleInvoices = async (req, where = "", params = []) => {
    const allRows = await query(`SELECT * FROM carrier_invoices ${where} ORDER BY created_at DESC`, params);
    if (allRows.length === 0) return [];
    const shipmentIds = [...new Set(allRows.map(r => r.shipment_id))];
    const ph = shipmentIds.map((_, i) => `$${i + 1}`).join(",");
    const shipmentRows = await query(`SELECT * FROM shipments WHERE id IN (${ph})`, shipmentIds);
    const allowedIds = new Set((await applyShipmentAccessFilter(shipmentRows.map(mapShipment), req.user, req)).map(s => s.id));
    return allRows.filter(r => allowedIds.has(r.shipment_id)).map(mapCarrierInvoice);
  };

  // `status` used to be a single SQL equality and now goes through the shared column filter with every
  // other column (so ?status=Pending behaves exactly as before, and ?status=Pending&status=Disputed
  // works too). shipmentId and carrierCode stay exact SQL scopes — they aren't table columns, they're
  // the "invoices for this shipment / carrier" scopes. The Freight Audit page is this route's only
  // UI caller.
  app.get("/api/carrier-invoices", async (req, res) => {
    const { shipmentId = "", carrierCode = "", search = "", sort = "" } = req.query;
    const clauses = [], params = [];
    const p = v => { params.push(v); return `$${params.length}`; };
    if (String(shipmentId).trim()) clauses.push(`shipment_id=${p(String(shipmentId).trim())}`);
    if (String(carrierCode).trim()) clauses.push(`carrier_code=${p(String(carrierCode).trim().toUpperCase())}`);
    const visible = await loadVisibleInvoices(req, clauses.length ? "WHERE " + clauses.join(" AND ") : "", params);
    let rows = applyColumnFilters(visible, req.query, INVOICE_COLUMNS);
    rows = applySearch(rows, search, invoiceSearchText);
    rows = applySort(rows, sort, INVOICE_SORTERS);
    ok(res, paginate(rows, req.query));
  });

  // Checklist source for each column header — MUST be registered before /api/carrier-invoices/:id (Express
  // would otherwise read "filter-options" as an id). Built from the caller's whole visible set, ignoring
  // the list's own filters and paging, so a value just unchecked stays selectable.
  app.get("/api/carrier-invoices/filter-options", async (req, res) => {
    ok(res, filterOptions(await loadVisibleInvoices(req), INVOICE_COLUMNS));
  });

  // The Exceptions tab. A different data set from the invoices (open variance/pending LINES, capped at
  // the 200 worst — see loadExceptionRows), so it gets its own pair of routes; two path segments, so
  // /:id can't swallow them.
  app.get("/api/carrier-invoices/exceptions/table", async (req, res) => {
    const { search = "", sort = "" } = req.query;
    let rows = await loadExceptionRows(req);
    rows = applyColumnFilters(rows, req.query, EXCEPTION_COLUMNS);
    rows = applySearch(rows, search, exceptionSearchText);
    rows = applySort(rows, sort, EXCEPTION_SORTERS);
    ok(res, paginate(rows, req.query));
  });

  app.get("/api/carrier-invoices/exceptions/filter-options", async (req, res) => {
    ok(res, filterOptions(await loadExceptionRows(req), EXCEPTION_COLUMNS));
  });

  // ─── Who issued it (carrier offices, §8.53) ─────────────────────────────────
  // One "Issued by" per invoice, as CargoWise (the AP invoice's creditor), SAP (the invoicing party), Oracle (the
  // supplier site) and Magaya (the bill's vendor) keep it: filled from the shipment's carrier billing office for the side
  // of the invoice's first charge, changeable by the clerk until a line is approved.
  const freightTermOf = shipment => {
    const terms = (() => { try { return shipment.payment_terms ? JSON.parse(shipment.payment_terms) : null; } catch { return null; } })();
    const t = terms?.categories?.freight?.term;
    return t === "COL" || t === "PRE" ? t : termOfFreightTerms(shipment.freight_terms) === "COL" ? "COL" : "PRE";
  };
  async function sideOfInvoiceLine(shipment, line) {
    if (line.freeTimeSide === "origin" || line.freeTimeSide === "destination") return line.freeTimeSide;
    const rules = ctx.officeSplit?.rules;
    let side = null;
    if (line.matchedCostLineId) {
      const [cl] = await query("SELECT charge_code, charge_side, source FROM shipment_cost_lines WHERE id=$1", [line.matchedCostLineId]);
      if (cl && rules) side = rules.sideOfLine({ chargeCode: cl.charge_code, chargeSide: cl.charge_side, source: cl.source });
    }
    if (!side && rules) side = rules.sideOfCode(SERVICE_CODE_MAP?.[line.serviceCode] || line.serviceCode) || rules.sideOfCode(line.description);
    if (side === "Main carriage") return freightTermOf(shipment) === "COL" ? "destination" : "origin";
    return side === "Destination" ? "destination" : "origin";
  }
  async function issuerFor(invoice, shipment, firstLine) {
    if (!ctx.carrierOffices || !firstLine) return null;
    const side = await sideOfInvoiceLine(shipment, firstLine);
    const d = await ctx.carrierOffices.issuerDefault(shipment.id, invoice.carrierCode, side);
    return d ? { ...d, side } : null;
  }
  // The offices of the invoice's carrier and the default for a shipment (the New Carrier Invoice form). Registered
  // before GET /:id, which would take "issuer-options" for an id.
  app.get("/api/carrier-invoices/issuer-options", async (req, res) => {
    const { shipmentId = "", carrierCode = "", serviceCode = "", freeTimeSide = "" } = req.query;
    if (!carrierCode) return err(res, "carrierCode required");
    const offices = ctx.carrierOffices ? await ctx.carrierOffices.officesOf(carrierCode, { activeOnly: true }) : [];
    let def = null;
    if (shipmentId) {
      const shipment = await loadScopedShipment(shipmentId, req);
      if (!shipment) return err(res, "Shipment not found", 404);
      def = await issuerFor({ carrierCode }, shipment, { serviceCode, freeTimeSide });
    }
    ok(res, { offices: offices.map(o => ({ id: o.id, name: o.name, unlocode: o.unlocode, creditorCode: o.creditorCode })),
      defaultOfficeId: def?.officeId || "", why: def?.why || "", side: def?.side || "" });
  });

  app.get("/api/carrier-invoices/:id", async (req, res) => {
    const [inv] = await query("SELECT * FROM carrier_invoices WHERE id=$1", [req.params.id]);
    if (!inv) return err(res, "Not found", 404);
    if (!(await loadScopedShipment(inv.shipment_id, req))) return err(res, "Not found", 404);
    const lines = await query("SELECT * FROM carrier_invoice_lines WHERE invoice_id=$1 ORDER BY sort_order", [req.params.id]);
    const [office] = inv.issuing_office_id ? await query("SELECT creditor_code, unlocode FROM carrier_offices WHERE id=$1", [inv.issuing_office_id]) : [];
    ok(res, { ...mapCarrierInvoice(inv), issuingCreditorCode: office?.creditor_code || "", issuingOfficeUnlocode: office?.unlocode || "",
      lines: lines.map(withChargeName) });
  });

  // Another office of the carrier as the issuer (null = none), until a line is approved: approving posts the line to
  // the shipment's costs with this creditor, so after that it's fixed (as SAP and Oracle fix it once posted).
  app.patch("/api/carrier-invoices/:id/issuer", invoiceWrite, async (req, res) => {
    const [inv] = await query("SELECT * FROM carrier_invoices WHERE id=$1", [req.params.id]);
    if (!inv) return err(res, "Not found", 404);
    if (!(await loadScopedShipment(inv.shipment_id, req))) return err(res, "Not found", 404);
    const [{ n }] = await query("SELECT COUNT(*)::int AS n FROM carrier_invoice_lines WHERE invoice_id=$1 AND status='approved'", [inv.id]);
    if (Number(n) > 0) return err(res, "A line of this invoice is approved, so who issued it is fixed", 409);
    const officeId = req.body?.issuingOfficeId || null;
    let office = null;
    if (officeId) {
      office = ctx.carrierOffices ? await ctx.carrierOffices.officeById(officeId) : null;
      if (!office || office.carrierCode !== String(inv.carrier_code || "").toUpperCase()) return err(res, `Pick an office of ${inv.carrier_code || "the invoice's carrier"}`);
    }
    await query("UPDATE carrier_invoices SET issuing_office_id=$1, issuing_office_name=$2 WHERE id=$3", [office?.id || null, office?.name || "", inv.id]);
    await logEntityEvent("carrier_invoice", inv.id, "ISSUER_CHANGED", "issued_by", inv.issuing_office_name || null, office?.name || null,
      JSON.stringify({ officeId: office?.id || null, by: req.user?.name || req.user?.email || "" }));
    const [row] = await query("SELECT * FROM carrier_invoices WHERE id=$1", [inv.id]);
    ok(res, mapCarrierInvoice(row));
  });

  app.post("/api/carrier-invoices", invoiceWrite, async (req, res) => {
    const { shipmentId, carrierCode = "", invoiceNumber = "", invoiceDate = "", currency = "USD", notes = "", lines = [], issuingOfficeId = null } = req.body;
    if (!shipmentId) return err(res, "shipmentId required");
    const shipment = await loadScopedShipment(shipmentId, req);
    if (!shipment) return err(res, "Shipment not found", 404);
    if (!lines.length) return err(res, "At least one invoice line is required");
    // Who issued it: the office picked (one of the carrier's); null sent = not recorded (audit F5: it took the default);
    // not sent = the shipment's billing office for its first charge.
    let issuer = null;
    const issuerChosen = Object.prototype.hasOwnProperty.call(req.body, "issuingOfficeId");
    if (issuingOfficeId) {
      const o = ctx.carrierOffices ? await ctx.carrierOffices.officeById(issuingOfficeId) : null;
      if (!o || o.carrierCode !== String(carrierCode).trim().toUpperCase()) return err(res, `Pick an office of ${String(carrierCode).toUpperCase() || "the invoice's carrier"} as the issuer`);
      issuer = { officeId: o.id, officeName: o.name };
    }
    const id = `CINV-${uid()}`;
    const now = new Date().toISOString();
    const actor = req.user?.name || req.user?.email || "";
    await query(`INSERT INTO carrier_invoices (id, shipment_id, carrier_code, invoice_number, invoice_date, currency, status, notes, created_at, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,'Pending',$7,$8,$9)`,
      [id, shipmentId, carrierCode.toUpperCase(), invoiceNumber, invoiceDate, currency.toUpperCase(), notes, now, actor]);
    let firstComputed = null;
    for (let i = 0; i < lines.length; i++) {
      const computed = await computeLine(shipment, lines[i]);
      if (i === 0) firstComputed = computed;
      await insertLine(id, i, lines[i], computed);
    }
    if (!issuer && !issuerChosen) issuer = await issuerFor({ carrierCode: carrierCode.toUpperCase() }, shipment,
      { ...lines[0], matchedCostLineId: firstComputed?.matchedCostLineId || firstComputed?.matched_cost_line_id || "" });
    if (issuer) await query("UPDATE carrier_invoices SET issuing_office_id=$1, issuing_office_name=$2 WHERE id=$3", [issuer.officeId, issuer.officeName || "", id]);
    const status = await recomputeInvoiceStatus(id);
    await logEntityEvent("carrier_invoice", id, "CREATED", null, null, null,
      JSON.stringify({ shipmentId, carrierCode, invoiceNumber, lineCount: lines.length, issuedBy: issuer?.officeName || null }));
    const [inv] = await query("SELECT * FROM carrier_invoices WHERE id=$1", [id]);
    const savedLines = await query("SELECT * FROM carrier_invoice_lines WHERE invoice_id=$1 ORDER BY sort_order", [id]);
    ok(res, { ...mapCarrierInvoice({ ...inv, status }), lines: savedLines.map(withChargeName) }, 201);
  });

  app.delete("/api/carrier-invoices/:id", invoiceWrite, async (req, res) => {
    const [inv] = await query("SELECT * FROM carrier_invoices WHERE id=$1", [req.params.id]);
    if (!inv) return err(res, "Not found", 404);
    if (!(await loadScopedShipment(inv.shipment_id, req))) return err(res, "Not found", 404);
    const [{ n: approvedCount }] = await query("SELECT COUNT(*) AS n FROM carrier_invoice_lines WHERE invoice_id=$1 AND status='approved'", [req.params.id]);
    if (Number(approvedCount) > 0) return err(res, "This invoice has approved line(s) already posted to cost lines — dispute or leave it as a record instead of deleting");
    await query("DELETE FROM carrier_invoices WHERE id=$1", [req.params.id]);
    await logEntityEvent("carrier_invoice", req.params.id, "DELETED", null, null, null,
      JSON.stringify({ shipmentId: inv.shipment_id, carrierCode: inv.carrier_code, invoiceNumber: inv.invoice_number }));
    ok(res, { deleted: req.params.id });
  });

  // Re-runs the matching engine on every line without changing what the carrier actually billed —
  // useful after fixing a line's container link, or after a contract rate/cost line changed.
  app.post("/api/carrier-invoices/:id/rematch", invoiceWrite, async (req, res) => {
    const [inv] = await query("SELECT * FROM carrier_invoices WHERE id=$1", [req.params.id]);
    if (!inv) return err(res, "Not found", 404);
    const shipment = await loadScopedShipment(inv.shipment_id, req);
    if (!shipment) return err(res, "Not found", 404);
    const lines = await query("SELECT * FROM carrier_invoice_lines WHERE invoice_id=$1", [req.params.id]);
    for (const l of lines) {
      if (l.status === "approved" || l.status === "disputed") continue; // already resolved — don't silently reopen
      const computed = await computeLine(shipment, {
        serviceCode: l.service_code, containerId: l.container_id, freeTimeSide: l.free_time_side,
        amount: l.amount, currency: l.currency,
      });
      await query(`UPDATE carrier_invoice_lines SET
        expected_amount=$1, expected_currency=$2, expected_amount_usd=$3, expected_source=$4, matched_cost_line_id=$5,
        variance_usd=$6, variance_pct=$7, status=$8 WHERE id=$9`,
        [computed.expectedAmount, computed.expectedCurrency, computed.expectedAmountUsd, computed.expectedSource,
             computed.matchedCostLineId, computed.varianceUsd, computed.variancePct, computed.status, l.id]);
    }
    const status = await recomputeInvoiceStatus(req.params.id);
    const [inv2] = await query("SELECT * FROM carrier_invoices WHERE id=$1", [req.params.id]);
    const savedLines = await query("SELECT * FROM carrier_invoice_lines WHERE invoice_id=$1 ORDER BY sort_order", [req.params.id]);
    ok(res, { ...mapCarrierInvoice({ ...inv2, status }), lines: savedLines.map(withChargeName) });
  });

  // ─── Line resolution ────────────────────────────────────────────────────────

  app.post("/api/carrier-invoice-lines/:id/approve", approveGate, async (req, res) => {
    const [line] = await query("SELECT * FROM carrier_invoice_lines WHERE id=$1", [req.params.id]);
    if (!line) return err(res, "Not found", 404);
    const [inv] = await query("SELECT * FROM carrier_invoices WHERE id=$1", [line.invoice_id]);
    if (!inv || !(await loadScopedShipment(inv.shipment_id, req))) return err(res, "Not found", 404);
    if (line.status === "approved" || line.status === "disputed") return err(res, `Line already ${line.status}`, 409);
    const now = new Date().toISOString();
    const actor = req.user?.name || req.user?.email || "";
    const exchangeRate = line.amount !== 0 ? line.amount_usd / line.amount : 1;

    if (line.matched_cost_line_id) {
      const [costLine] = await query("SELECT * FROM shipment_cost_lines WHERE id=$1", [line.matched_cost_line_id]);
      // The cost line matchLine() found was accrued at match time, but nothing stops it from being
      // independently actualized+posted before this invoice line gets approved — a realistic
      // ordering (the carrier's own invoice routinely arrives after a shipment's costs are already
      // closed out). Silently marking the invoice line "approved" here would drop the carrier's
      // real amount on the floor with no trace, since the posted cost line is correctly never
      // touched. Reject instead, matching this codebase's standing "posted lines are locked — add
      // an adjusting line" convention: the operator adds a new accrued BUY cost line for the
      // difference, hits Rematch (matchLine() only ever matches 'accrued' lines, so it picks up the
      // new one), then approves against that.
      if (costLine && costLine.status === "posted") {
        // Deliberately doesn't prescribe "add a line for the difference" — approving always writes
        // this invoice line's FULL amount as whatever cost line it ends up matched to, not an
        // incremental delta, so a naively-sized adjusting line here would double-count against the
        // already-posted actual. Left as a manual judgment call for whoever reconciles this.
        return err(res, "The matched cost line has already been posted and locked. Resolve this manually — add a new adjusting BUY cost line reflecting the real total owed, use Rematch to point this invoice line at it, then approve — rather than through this action.", 409);
      }
      if (costLine) {
        await query(`UPDATE shipment_cost_lines SET status='actualized', actual_amount=$1, actual_exchange_rate=$2, actualized_at=$3, actualized_by=$4 WHERE id=$5`,
          [line.amount, exchangeRate, now, actor, costLine.id]);
        await logEntityEvent("cost_line", costLine.id, "ACTUALIZED", "status", costLine.status, "actualized",
          JSON.stringify({ shipmentId: costLine.shipment_id, chargeCode: costLine.charge_code, source: "carrier_invoice", carrierInvoiceLineId: line.id }));
      }
    } else {
      const chargeCode = SERVICE_CODE_MAP[(line.service_code || "").toUpperCase()] || "Other";
      const costLineId = `CL-${uid()}`;
      const accrualAmount = line.expected_amount != null ? line.expected_amount : line.amount;
      await query(`INSERT INTO shipment_cost_lines
        (id, shipment_id, type, charge_code, currency, amount, exchange_rate, notes, created_at, container_id, source, status, actual_amount, actual_exchange_rate, actualized_at, actualized_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [costLineId, inv.shipment_id, "BUY", chargeCode, line.currency, accrualAmount, exchangeRate,
             // An unknown carrier code lands as Other with the code in its note (K1 answer 4 A).
             chargeCode === "Other" && line.service_code && !SERVICE_CODE_MAP[(line.service_code || "").toUpperCase()]
               ? [`Carrier code ${line.service_code}`, line.description].filter(Boolean).join(" — ") : (line.description || ""), now, line.container_id || "", "carrier_invoice", "actualized",
             line.amount, exchangeRate, now, actor]);
      await logEntityEvent("cost_line", costLineId, "IMPORTED", null, null, null,
        JSON.stringify({ shipmentId: inv.shipment_id, chargeCode, source: "carrier_invoice", carrierInvoiceLineId: line.id }));
      await query("UPDATE carrier_invoice_lines SET matched_cost_line_id=$1 WHERE id=$2", [costLineId, line.id]);
      if (ctx.officeSplit) await ctx.officeSplit.syncLineMarks(inv.shipment_id); // Prepaid/Collect by category (§8.52)
    }

    await query("UPDATE carrier_invoice_lines SET status='approved', resolved_at=$1, resolved_by=$2 WHERE id=$3", [now, actor, line.id]);
    await logEntityEvent("carrier_invoice_line", line.id, "APPROVED", "status", line.status, "approved",
      JSON.stringify({ invoiceId: line.invoice_id, serviceCode: line.service_code, amount: line.amount, expectedAmount: line.expected_amount }));
    await recomputeInvoiceStatus(line.invoice_id);
    const [fresh] = await query("SELECT * FROM carrier_invoice_lines WHERE id=$1", [line.id]);
    ok(res, mapCarrierInvoiceLine(fresh));
  });

  app.post("/api/carrier-invoice-lines/:id/dispute", invoiceWrite, async (req, res) => {
    const { reason = "" } = req.body || {};
    const [line] = await query("SELECT * FROM carrier_invoice_lines WHERE id=$1", [req.params.id]);
    if (!line) return err(res, "Not found", 404);
    const [inv] = await query("SELECT shipment_id FROM carrier_invoices WHERE id=$1", [line.invoice_id]);
    if (!inv || !(await loadScopedShipment(inv.shipment_id, req))) return err(res, "Not found", 404);
    if (line.status === "approved" || line.status === "disputed") return err(res, `Line already ${line.status}`, 409);
    const now = new Date().toISOString();
    const actor = req.user?.name || req.user?.email || "";
    await query("UPDATE carrier_invoice_lines SET status='disputed', resolved_at=$1, resolved_by=$2, resolution_notes=$3 WHERE id=$4",
      [now, actor, reason, req.params.id]);
    await logEntityEvent("carrier_invoice_line", req.params.id, "DISPUTED", "status", line.status, "disputed",
      JSON.stringify({ invoiceId: line.invoice_id, serviceCode: line.service_code, reason }));
    await recomputeInvoiceStatus(line.invoice_id);
    const [fresh] = await query("SELECT * FROM carrier_invoice_lines WHERE id=$1", [req.params.id]);
    ok(res, mapCarrierInvoiceLine(fresh));
  });

  // ─── The dispute by e-mail (2026-12-23, §8.77) ─────────────────────────────────────────────────────────────────────────
  // To the line agent that issued the invoice ("Issued by"): its Accounts desk, its Equipment desk for a D&D line (General when that
  // desk has no e-mail). GET proposes the e-mail; POST sends what the person kept or changed, from the shipment's export office.
  const agentMail = require("../lib/agent-mail")(ctx);
  async function disputeContext(req, res) {
    const [line] = await query("SELECT * FROM carrier_invoice_lines WHERE id=$1", [req.params.id]);
    if (!line) { err(res, "Not found", 404); return null; }
    const [inv] = await query("SELECT * FROM carrier_invoices WHERE id=$1", [line.invoice_id]);
    const shipment = inv ? await loadScopedShipment(inv.shipment_id, req) : null;
    if (!inv || !shipment) { err(res, "Not found", 404); return null; }
    return { line, inv, shipment };
  }
  const isDnd = l => !!l.free_time_side || l.expected_source === "dnd_calc";
  app.get("/api/carrier-invoice-lines/:id/dispute-email", invoiceWrite, async (req, res) => {
    const c = await disputeContext(req, res);
    if (!c) return;
    const { line, inv } = c;
    const deskKey = isDnd(line) ? "equipment" : "accounts";
    const found = await ctx.carrierOffices.agentDesk(inv.issuing_office_id, deskKey);
    const money = (v, cur) => (v == null ? "—" : `${Number(v).toFixed(2)} ${cur || "USD"}`);
    const what = line.description || SERVICE_CODE_MAP[String(line.service_code || "").toUpperCase()] || line.service_code || "a charge";
    ok(res, {
      to: found?.desk?.email || "", cc: found?.desk?.cc || "", desk: found?.desk ? { key: found.desk.key, label: found.desk.label, fallback: !!found.desk.fallback, wanted: deskKey } : null,
      agent: found?.agent || (inv.issuing_office_name ? { name: inv.issuing_office_name } : null), wanted: deskKey,
      subject: `Dispute: invoice ${inv.invoice_number || inv.id}${line.container_id ? ` · ${line.container_id}` : ""} · shipment ${inv.shipment_id}`,
      message: `Hello,\n\nWe dispute this charge on invoice ${inv.invoice_number || inv.id}${inv.invoice_date ? ` of ${String(inv.invoice_date).slice(0, 10)}` : ""} for shipment ${inv.shipment_id}:\n\n`
        + `${what}${line.container_id ? ` (container ${line.container_id})` : ""}: invoiced ${money(line.amount, line.currency)}, expected ${money(line.expected_amount, line.expected_currency)}.\n`
        + `${line.resolution_notes ? `\nWhy: ${line.resolution_notes}\n` : ""}\nPlease send a corrected invoice or a credit note.\n`,
    });
  });
  app.post("/api/carrier-invoice-lines/:id/dispute-email", invoiceWrite, async (req, res) => {
    const c = await disputeContext(req, res);
    if (!c) return;
    const { line, inv, shipment } = c;
    if (line.status !== "disputed") return err(res, "Dispute the line first, then e-mail it", 409);
    // An imported (QA) shipment sends nothing (§8.50; pre-release audit of 0.91.25, A4): this route isn't under its address.
    if (shipment.imported_from) return err(res, ctx.importedSendError(shipment.id), 409);
    const { to, cc, subject, message } = req.body || {};
    try {
      const sent = await agentMail.send({ officeId: shipment.emoOfficeId || shipment.emo_office_id, officeWord: "export office", to, cc, subject, text: message });
      await logEntityEvent("carrier_invoice_line", line.id, "DISPUTE_EMAILED", null, null, sent.to,
        JSON.stringify({ invoiceId: inv.id, to: sent.to, cc: sent.cc, subject, by: req.user?.name || req.user?.email || "" }));
      ok(res, { sent: true, ...sent });
    } catch (e) { err(res, e.message, e.status || 502); }
  });
};
