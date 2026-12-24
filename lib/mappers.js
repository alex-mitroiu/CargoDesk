"use strict";
// DB-row -> API-shape mapper functions, extracted from server.js (were previously the "Map
// functions" section). All pure (read only their own row argument) except mapShipment, which
// needs portLanesMap to resolve tradeLane, and mapContainer, which needs CUTOFF_WARNING_DAYS via
// cutoffState — both threaded in via this factory rather than importing server.js's own module
// scope, matching the createAisListener({ db, ... }) factory pattern already used in this codebase.

// Same rule as costLineEffectiveUsd() below, expressed as a raw SQL CASE for any query that
// aggregates shipment_cost_lines across shipments in the database rather than in JS (SQL can't
// call the JS helper directly) — a single shared string so a future report can reference the
// same literal instead of retyping it and risking the two drifting apart. This exact
// amount*exchange_rate-with-no-actual-preference bug turned up independently duplicated in 5
// separate places before this (2026-09-02/03 audit): routes/finance.js, routes/export.js x2,
// routes/reports.js, routes/shipments.js.
const { dcsaEventsOf } = require("./milestone-events");
const { containerIso, containerSeals } = require("./dcsa/codes");
const { detailsOf: dgDetailsOf } = require("./dangerous-goods");
const { settingsOf: reeferSettingsOf } = require("./reefer-settings");
const { partialConfirmation } = require("./carrier-confirmation");

const COST_LINE_EFFECTIVE_USD_SQL = `CASE WHEN actual_amount IS NOT NULL
  THEN actual_amount * COALESCE(actual_exchange_rate, exchange_rate) ELSE amount * exchange_rate END`;

// A billing document (FR01/FR02/CN01) that was genuinely ISSUED, for anything recognizing SELL
// revenue or output VAT by period (lib/gl-export.js, the VAT Liability report). Two ways a doc
// reaches 'voided': a proper reversal (routes/shipment-ops.js's .../reverse — related_doc_id then
// points at the offsetting CN01, which carries the negative lines) or a bare manual void with no
// credit note. The first WAS issued and must still count in its own period, with the CN01
// netting it out in the credit note's period; the second never effectively was. Filtering on
// status='confirmed' alone (the original v0.91.9 GL Export query) dropped the reversed original
// while still counting its CN01 — negative revenue in the ledger for a net-zero transaction.
const ISSUED_BILLING_DOC_SQL = `doc_type IN ('FR01','FR02','CN01') AND confirmed_at IS NOT NULL
  AND (status = 'confirmed' OR (status = 'voided' AND related_doc_id IS NOT NULL))`;

// zoneInfo builds several Intl formatters per call and a port list maps up to 100 rows, so the
// answer is kept per zone for the current hour (an offset can only change on the hour).
const { zoneInfo } = require("./timezones");
const zoneInfoCache = new Map();
function zoneInfoCached(tz) {
  if (!tz) return null;
  const hour = Math.floor(Date.now() / 3600000);
  const hit = zoneInfoCache.get(tz);
  if (hit && hit.hour === hour) return hit.info;
  const info = zoneInfo(tz);
  zoneInfoCache.set(tz, { hour, info });
  return info;
}

// Shipments billed through a CONFIRMED consolidated statement. They have no FR01/FR02 of their own,
// so every "delivered but never invoiced" check (Invoice Deadline overdue, Billing Performance's
// and Invoice Collections' Missing rows) flagged them as missing an invoice (TKT-SQVGJ2 audit).
const STATEMENT_BILLED_SHIPMENTS_SQL = `SELECT DISTINCT csl.shipment_id FROM customer_statement_lines csl
  JOIN customer_statements cs ON cs.id = csl.statement_id WHERE cs.status = 'confirmed'`;

function createMappers({ portLanesMap, CUTOFF_WARNING_DAYS }) {
  const SVC_ABBR = { 'Port-to-Port': 'P2P', 'Door-to-Port': 'D2P', 'Port-to-Door': 'P2D', 'Door-to-Door': 'D2D' };

  function longestLane(un) {
    const s = portLanesMap[un]; if (!s || !s.size) return ''; return [...s].sort((a, b) => b.length - a.length)[0];
  }

  // Rounds to 2 decimal places (cents) correctly — NOT the same as the more common
  // Math.round(x * 100) / 100, which silently gets the wrong answer for some ordinary-looking
  // inputs because the multiplication itself introduces float error before rounding ever runs
  // (e.g. Math.round(1.005 * 100) / 100 === 1, not 1.01, since 1.005 * 100 is actually
  // 100.49999999999999 in IEEE-754 double arithmetic). Shifting the decimal via string-exponent
  // notation (`x + "e2"`) instead of multiplication sidesteps that error entirely — the string
  // literal "1.005e2" parses to exactly 100.5, with no float multiplication step to go wrong.
  function roundCents(n) {
    return Number(Math.round(Number(n + "e2")) + "e-2");
  }

  const mapShipment     = r => { const polLane = longestLane(r.pol), podLane = longestLane(r.pod); return { id: r.id, pol: r.pol, polName: r.pol_name || '', pod: r.pod, podName: r.pod_name || '', carrierCode: r.carrier_code, contractType: r.contract_type, contractNotes: r.contract_notes || '', status: r.status, createdAt: r.created_at, etd: r.etd || '', eta: r.eta || '', bookingRef: r.booking_ref || '', blNumber: r.bl_number || '', masterBlNumber: r.master_bl_number || '', blReleaseType: r.bl_release_type || '', blNumberSource: r.bl_number_source || '', blToOrder: r.bl_to_order || '', masterBlReleaseType: r.master_bl_release_type || '', coloadTariffReference: r.coload_tariff_reference || '', vessel: r.vessel || '', voyage: r.voyage || '', incoterm: r.incoterm || '', vesselImo: r.vessel_imo || '', contractId: r.contract_id || '', contractRef: r.contract_ref || '', commodityCode: r.commodity_code || '', shipperId: r.shipper_id || '', shipperName: r.shipper_name || '', consigneeId: r.consignee_id || '', consigneeName: r.consignee_name || '', principalId: r.principal_id || '', principalName: r.principal_name || '', allocationId: r.allocation_id || '', spaceSkipReason: r.space_skip_reason || '', spaceOverageReason: r.space_overage_reason || '', spaceSelection: r.space_selection || '', spaceBadge: r.space_badge || '', spaceTakenAt: r.space_taken_at || '', spaceHoldOutcome: r.space_hold_outcome || '', spaceHoldEndedAt: r.space_hold_ended_at || '', marginBuyUsd: r.margin_buy_usd ?? null, marginSellUsd: r.margin_sell_usd ?? null, overdueCount: r.overdue_count ?? 0, bookingStatus: r.booking_status || null, bookingSendFailed: r.booking_last_response === 'send_failed', bookingRequestedAt: r.booking_requested_at || null, bookingConfirmedTeu: r.booking_confirmed_teu == null ? null : Number(r.booking_confirmed_teu), bookingChangedSinceSent: (() => { try { return r.booking_drift ? (JSON.parse(r.booking_drift).areas || []).map(a => a.area) : []; } catch { return []; } })(), freightTerms: r.freight_terms || 'Prepaid', movementType: r.movement_type || 'FCL', serviceType: r.service_type || 'Port-to-Port', placeOfReceipt: r.place_of_receipt || '', placeOfDelivery: r.place_of_delivery || '', cargoReadyDate: r.cargo_ready_date || null, notifyId: r.notify_id || '', notifyName: r.notify_name || '', declaredValue: r.declared_value ?? null, declaredValueCurrency: r.declared_value_currency || 'USD', routingTerm: r.routing_term || (SVC_ABBR[r.service_type] || 'P2P'), tradeLane: polLane && podLane ? polLane + ' → ' + podLane : '', emoOfficeId: r.emo_office_id || null, emoOfficeCode: r.emo_office_code || '', emoOfficeName: r.emo_office_name || '', imoOfficeId: r.imo_office_id || null, imoOfficeCode: r.imo_office_code || '', imoOfficeName: r.imo_office_name || '', controllingOfficeId: r.controlling_office_id || null, controllingOfficeCode: r.controlling_office_code || '', controllingOfficeName: r.controlling_office_name || '', contractValidFrom: r.contract_valid_from || '', contractValidTo: r.contract_valid_to || '', contractRoutingId: r.contract_routing_id || '', sourceQuoteId: r.source_quote_id || '', spotOfferId: r.spot_offer_id || '', teu: r.teu != null ? Number(r.teu) : 0,
    steeringVerdict: r.steering_verdict || '', steeringRank: r.steering_rank ?? null, steeringReason: r.steering_reason || '', steeringLineId: r.steering_line_id || '', steeringReasonCode: r.steering_reason_code || '', steeringMode: r.steering_mode || '',
    steeringPick: (() => { try { return r.steering_pick ? JSON.parse(r.steering_pick) : null; } catch { return null; } })(),
    // Imported from another system's QA export (2026-11-13, lib/shipment-transfer.js): its id there, and where it came
    // from, when, and the report it was exported with.
    importedFrom: r.imported_from || '',
    importedMeta: (() => { try { return r.imported_meta ? JSON.parse(r.imported_meta) : null; } catch { return null; } })(),
    // The office split (§8.52): the billing office, and the payment terms set on the Carrier Booking (null = not set).
    billingOfficeId: r.billing_office_id || null,
    paymentTerms: (() => { try { return r.payment_terms ? JSON.parse(r.payment_terms) : null; } catch { return null; } })(),
    // Why its contract came off while it is Pending (validation phase 2b): the Contracts & Schedules banner; null = none.
    contractRemoved: (() => { try { return r.contract_removed ? JSON.parse(r.contract_removed) : null; } catch { return null; } })(),
    // A part of a split order (C1, lib/shipment-split.js): the order's first shipment, this part's number, how many parts.
    splitFrom: r.split_from || '', splitPart: r.split_part ?? null, splitParts: r.split_parts == null ? null : Number(r.split_parts) }; };
  const mapShipmentLeg = r => ({
    id: r.id, shipmentId: r.shipment_id, legOrder: r.leg_order,
    mot: r.mot || 'SEA',
    legType:      r.leg_type      || r.mot || 'SEA',
    movementType: r.movement_type || r.mot || 'SEA',
    pol: r.pol || '', pod: r.pod || '',
    polName: r.pol_name || '', podName: r.pod_name || '',
    polLocType: r.pol_loc_type || 'Terminal', podLocType: r.pod_loc_type || 'Terminal',
    polLatitude: r.pol_latitude ?? null, polLongitude: r.pol_longitude ?? null,
    podLatitude: r.pod_latitude ?? null, podLongitude: r.pod_longitude ?? null,
    etd: r.etd || null, eta: r.eta || null,
    etdSource: r.etd_source || '', etaSource: r.eta_source || '',
    carrierCode: r.carrier_code || '', vessel: r.vessel || '', vesselImo: r.vessel_imo || '',
    voyage: r.voyage || '', movementBy: r.movement_by || '',
    contractType: r.contract_type || '', contractRef: r.contract_ref || '',
    // Who is at the carrier's door (P2, 2026-11-25): '' = the shipper (pick-up) / the consignee (delivery).
    polCustomerId: r.pol_customer_id || '', polCustomerName: r.pol_customer_name || '',
    podCustomerId: r.pod_customer_id || '', podCustomerName: r.pod_customer_name || '',
    createdAt: r.created_at,
  });

  // The one number every GP/margin AGGREGATE should sum for a cost line: the actualized/posted
  // amount once one exists (a verified real figure — from a reconciled carrier invoice, a
  // manual correction, whatever actually happened), falling back to the accrual estimate only
  // while a line is still open. Every server-side aggregate report (Dashboard Margin tab,
  // XLSX export, GP-by-Trade-Area) had independently reimplemented amount*exchange_rate with no
  // actual-preference at all, so an actualized/posted line's real cost was silently never
  // reflected in any company-wide GP figure — only the per-shipment GpBreakdownPanel (frontend,
  // via mapCostLine's own actualAmountUsd below) got this right (2026-09-02 audit). Takes a raw
  // shipment_cost_lines row, not the mapped shape, since every call site here works with raw SQL.
  function costLineEffectiveUsd(r) {
    return r.actual_amount != null
      ? roundCents(r.actual_amount * (r.actual_exchange_rate ?? r.exchange_rate))
      : roundCents(r.amount * r.exchange_rate);
  }

  const mapCostLine     = r => {
    const amountUsd = roundCents(r.amount * r.exchange_rate);
    const actualAmountUsd = r.actual_amount != null
      ? roundCents(r.actual_amount * (r.actual_exchange_rate ?? r.exchange_rate))
      : null;
    return {
      id: r.id, shipmentId: r.shipment_id, type: r.type, chargeCode: r.charge_code, currency: r.currency,
      amount: r.amount, exchangeRate: r.exchange_rate, amountUsd,
      vatRate: r.vat_rate || 0, vatAmountUsd: roundCents(r.amount * r.exchange_rate * (r.vat_rate || 0) / 100),
      vatTreatment: r.vat_treatment || 'standard',
      notes: r.notes || '', containerId: r.container_id || '', source: r.source || 'manual',
      paymentIndicator: r.payment_indicator || 'Prepaid',
      modifiedAt: r.modified_at || null, createdAt: r.created_at, rateSnapshotId: r.rate_snapshot_id || '',
      status: r.status || 'accrued',
      actualAmount: r.actual_amount, actualExchangeRate: r.actual_exchange_rate, actualAmountUsd,
      actualizedAt: r.actualized_at || null, actualizedBy: r.actualized_by || '',
      postedAt: r.posted_at || null, postedBy: r.posted_by || '',
      varianceUsd: actualAmountUsd != null ? roundCents(actualAmountUsd - amountUsd) : null,
      adjustsCostLineId: r.adjusts_cost_line_id || '',
      // The office split (§8.52): the side set for a code that names none, and an office chosen for this line ('' = its
      // category's). GET …/cost-lines adds the resolved `split` (lib/payment-terms.js lineSplit).
      chargeSide: r.charge_side || '', responsibleOffice: r.responsible_office || '',
    };
  };
  const mapService      = r => ({ id: r.id, shipmentId: r.shipment_id, side: r.side, serviceType: r.service_type, status: r.status, vendorId: r.vendor_id || '', vendorName: r.vendor_name || '', officeId: r.office_id || '', officeCode: r.office_code || '', officeName: r.office_name || '', requestedDate: r.requested_date || '', confirmedDate: r.confirmed_date || '', completedDate: r.completed_date || '', notes: r.notes || '', createdAt: r.created_at, createdBy: r.created_by || '' });
  const mapRateSnapshot     = r => ({ id: r.id, shipmentId: r.shipment_id, contractId: r.contract_id, generatedAt: r.generated_at, generatedBy: r.generated_by || '', reason: r.reason });
  const mapRateSnapshotLine = r => ({ id: r.id, snapshotId: r.snapshot_id, serviceCode: r.service_code || '', description: r.description || '', amount: r.amount, currency: r.currency, amountUsd: r.amount_usd, unit: r.unit || 'per_container', containerType: r.container_type || '', notes: r.notes || '' });
  const mapChargeCodeDefinition = r => ({ id: r.id, code: r.code, label: r.label, trigger: r.trigger, amount: r.amount, currency: r.currency, unit: r.unit, isActive: !!r.is_active, createdAt: r.created_at });
  // Fixed-deadline compliance badge (VGM/CY cutoff): 'none' when unset, 'closed-ok'
  // once resolved (e.g. VGM Submitted) regardless of date, else 'ok'/'amber'/'red'
  // against CUTOFF_WARNING_DAYS. Pure function of the date + today — no DB join needed,
  // so it's cheap enough to run inline in mapContainer on every read.
  const cutoffState = (dateStr, resolved) => {
    if (resolved) return 'closed-ok';
    if (!dateStr) return 'none';
    const parsed = new Date(dateStr);
    if (isNaN(parsed)) return 'none';
    const days = Math.round((parsed - new Date(new Date().toISOString().slice(0, 10))) / 86400000);
    return days < 0 ? 'red' : days <= CUTOFF_WARNING_DAYS ? 'amber' : 'ok';
  };
  const mapContainer    = r => ({ id: r.id, shipmentId: r.shipment_id, containerNumber: r.container_number || '', sealNumber: r.seal_number || '',
    seals: containerSeals(r), isoEquipmentCode: containerIso(r) || '', size: r.size, type: r.type, hsCode: r.hs_code || '', cargoDescription: r.cargo_description || '', marksAndNumbers: r.marks_and_numbers || '', numberOfPackages: r.number_of_packages ?? null, packageCode: r.package_code || '', packageDescription: r.package_description || '', grossWeightKg: r.gross_weight_kg ?? null, volumeCbm: r.volume_cbm ?? null, isDg: !!r.is_dg, dgClass: r.dg_class || '', dgUnNumber: r.dg_un_number || '', dgProperShippingName: r.dg_proper_shipping_name || '',
    dgDetails: dgDetailsOf(r.dg_details),
    // F3/F4 (2026-11-25): a shipper-owned container and its tare, a reefer as a dry box, an operating reefer's settings.
    isShipperOwned: !!r.is_shipper_owned, tareWeightKg: r.tare_weight_kg ?? null, isNonOperatingReefer: !!r.is_non_operating_reefer,
    reeferSettings: reeferSettingsOf(r.reefer_settings),
    vgmWeightKg: r.vgm_weight_kg ?? null, vgmStatus: r.vgm_status || 'Pending', vgmCutoff: r.vgm_cutoff || '', vgmMethod: r.vgm_method || '', vgmRejectionReason: r.vgm_rejection_reason || '',
    vgmCutoffState: cutoffState(r.vgm_cutoff, (r.vgm_status || 'Pending') === 'Submitted'),
    cyCutoff: r.cy_cutoff || '', cyCutoffState: cutoffState(r.cy_cutoff, false),
    originFreeTimeDays: r.origin_free_time_days ?? null, destFreeTimeDays: r.dest_free_time_days ?? null,
    originDetentionFreeDays: r.origin_detention_free_days ?? null, destDetentionFreeDays: r.dest_detention_free_days ?? null,
    setTemperatureC: r.set_temperature_c ?? null });
  const mapContainerEvent = r => ({ id: r.id, containerId: r.container_id, shipmentId: r.shipment_id, eventType: r.event_type, location: r.location || '', occurredAt: r.occurred_at, recordedBy: r.recorded_by || '', notes: r.notes || '', conditionNotes: r.condition_notes || '', damageFlag: !!r.damage_flag, chassisProvider: r.chassis_provider || '', createdAt: r.created_at , carrierEventId: r.carrier_event_id || '',
    dcsaEventType: r.dcsa_event_type || '', dcsaEventCode: r.dcsa_event_code || '', eventClassifier: r.event_classifier || 'ACTUAL',
    emptyIndicator: r.empty_indicator || '', unLocationCode: r.un_location_code || '' });
  const mapContainerPackage = r => ({ id: r.id, containerId: r.container_id, parentId: r.parent_id || null, description: r.description, quantity: r.quantity, position: r.position, packTypeId: r.pack_type_id || null, isDg: !!r.is_dg, dgClass: r.dg_class || '', unitValue: r.unit_value ?? null, currency: r.currency || '', hsCode: r.hs_code || '', unitValueUsd: r.unit_value_usd ?? null, createdAt: r.created_at, scheduleBNumber: r.schedule_b_number || '', eccn: r.eccn || '', licenseType: r.license_type || '', licenseValue: r.license_value || '' });
  const mapShipmentParty = r => ({ id: r.id, shipmentId: r.shipment_id, role: r.role, customerId: r.customer_id, customerName: r.customer_name, createdAt: r.created_at });
  const mapSideOffice = r => ({ id: r.id, shipmentId: r.shipment_id, side: r.side, officeId: r.office_id, officeCode: r.office_code || '', officeName: r.office_name || '', addedAt: r.added_at, addedBy: r.added_by || '' });
  const mapPackTypeDefinition = r => ({ id: r.id, code: r.code, label: r.label, icon: r.icon, sortOrder: r.sort_order, isActive: !!r.is_active, createdAt: r.created_at });
  const mapDutyRateChapter = r => ({ hsChapter: r.hs_chapter, label: r.label, ratePct: r.rate_pct, createdAt: r.created_at });
  const mapHsCode = r => ({ code: r.code, description: r.description, hsChapter: r.hs_chapter,
    chapterName: r.chapter_name || '', isActive: !!r.is_active, createdAt: r.created_at, updatedAt: r.updated_at });
  const mapScheduledReport = r => ({ id: r.id, reportType: r.report_type, frequency: r.frequency, recipients: r.recipients || '', officeId: r.office_id, officeName: r.office_name || '', isActive: !!r.is_active, lastRunAt: r.last_run_at || null, createdBy: r.created_by || '', createdAt: r.created_at });
  const mapContainerTypeDefinition = r => ({ id: r.id, code: r.code, isoCode: r.iso_code || '', size: r.size, type: r.type, teu: r.teu, label: r.label, description: r.description || '', sortOrder: r.sort_order, isActive: !!r.is_active, createdAt: r.created_at });
  const mapDocumentTemplate = r => ({ id: r.id, docType: r.doc_type, officeId: r.office_id || null, officeCode: r.office_code || '', officeName: r.office_name || '', carrierCode: r.carrier_code || null, name: r.name || '', pageSize: r.page_size || 'A4', fields: r.fields ? JSON.parse(r.fields) : [], isActive: !!r.is_active, createdAt: r.created_at, updatedAt: r.updated_at, createdBy: r.created_by || '' });
  const mapAllocation   = r => ({ id: r.id, carrierCode: r.carrier_code, allocatedTEU: r.allocated_teu, effectiveDate: r.effective_date || '', endDate: r.end_date || '', tradeLane: r.trade_lane || '', notes: r.notes || '', alertThreshold: r.alert_threshold ?? 80, pol: r.pol || '', pod: r.pod || '', originLane: r.origin_lane || '', destLane: r.dest_lane || '', contractId: r.contract_id || '', contractNumber: r.contract_number || '', minimumTEU: r.minimum_teu ?? null, loopCode: r.loop_code || '', customerId: r.customer_id || '', customerName: r.customer_name || '', commodityCode: r.commodity_code || '', spaceBasis: r.space_basis || 'period', holdOwnRule: !!r.hold_own_rule, holdDays: r.hold_days ?? null, holdCutoffDays: r.hold_cutoff_days ?? null, holdAction: r.hold_action || 'release',
    // TKT-PH7H6Y (lib/space-plan.js): the overbooking and, by ISO week, how the Confirmed TEU is read; the planned weeks and
    // the routings added to this configuration come from routes/allocations.js (plannedWeeks, ownRoutings).
    overbookMode: r.overbook_mode || '', overbookValue: Number(r.overbook_value) || 0, weekReading: r.week_reading === 'week' ? 'week' : 'period' });
  const mapCarrier     = r => ({ code: r.code, name: r.name, shortName: r.short_name || '' });
  const mapVessel       = r => ({ imo: r.imo, name: r.name, assetType: r.asset_type || '', flagIso2: r.flag_iso2 || '', flagName: r.flag_name || '', buildYear: r.build_year, grossTonnage: r.gross_tonnage, mmsi: r.mmsi || '', aisVerifiedAt: r.ais_verified_at || '' });
  // utcOffset / tzAbbreviation / usesDst / inDst are worked out from the zone name at read time
  // (lib/timezones.js zoneInfo) — never stored, so they follow tz-rule changes on their own.
  const mapPortLocation = r => {
    const tz = zoneInfoCached(r.timezone);
    return { unlocode: r.unlocode, name: r.name, latitude: r.latitude, longitude: r.longitude, countryCode: r.country_code, zoneCode: r.zone_code,
      timezone: r.timezone || null, utcOffset: tz?.utcOffset || null, tzAbbreviation: tz?.abbreviation || null,
      usesDst: tz ? tz.usesDst : null, inDst: tz ? tz.inDst : null, lastSyncedAt: r.last_synced_at || null };
  };
  const mapLinkedPort   = r => ({ id: r.id, primaryUnlocode: r.primary_unlocode, primaryName: r.primary_name || '', linkedUnlocode: r.linked_unlocode, linkedName: r.linked_name || '', note: r.note || '' });
  const mapTradeLane    = r => ({ code: r.code, name: r.name, description: r.description || '', countryCount: r.country_count ?? 0, transitDays: r.transit_days ?? 0 });
  const mapScopeItem    = r => ({
    id:        r.id,
    userId:    r.user_id,
    role:      r.role     || '',
    itemType:  r.item_type,
    value:     r.value,
    label:     r.label    || '',
    // Only meaningful for item_type 'branch_office'/'country_office' (User Management redesign,
    // 2026-09-12) — carves an office back out of a broader Branch/Country grant. Always false for
    // trade_lane/pol/country rows.
    excluded:  !!r.excluded,
    createdAt: r.created_at,
  });
  const mapOffice       = r => ({ id: r.id, code: r.code, countryCode: r.country_code, unlocode: r.unlocode, department: r.department, name: r.name, isActive: !!r.is_active, branchId: r.branch_id || null, createdAt: r.created_at, managerUserId: r.manager_user_id || null, managerName: r.manager_name || null, invoiceAlertBusinessDays: r.invoice_alert_business_days ?? null, invoiceEscalationBusinessDays: r.invoice_escalation_business_days ?? null, billingOfficeId: r.billing_office_id || null });
  // smtp_password is deliberately never included here — hasPassword (a boolean, not the secret
  // itself) is the only signal a client ever gets that a password is configured.
  const mapOfficeMailSettings = r => ({ id: r.id, officeId: r.office_id, smtpHost: r.smtp_host, smtpPort: r.smtp_port,
    secureMode: r.secure_mode, smtpUsername: r.smtp_username, hasPassword: !!r.smtp_password,
    fromAddress: r.from_address, fromName: r.from_name, isActive: !!r.is_active,
    createdAt: r.created_at, updatedAt: r.updated_at });
  // Same "never return the actual secret" rule as mapOfficeMailSettings above — used only to
  // send forgot-password emails, org-wide rather than per-office (a reset email isn't tied to
  // any one office's own SMTP identity).
  const mapSystemEmailSettings = r => ({ smtpHost: r.smtp_host, smtpPort: r.smtp_port,
    secureMode: r.secure_mode, smtpUsername: r.smtp_username, hasPassword: !!r.smtp_password,
    fromAddress: r.from_address, fromName: r.from_name, isActive: !!r.is_active,
    createdAt: r.created_at, updatedAt: r.updated_at });
  const mapBranch       = r => ({ id: r.id, code: r.code, name: r.name, countryCode: r.country_code, locode: r.locode || null, city: r.city || null, address: r.address || null, timezone: r.timezone || null, phone: r.phone || null, email: r.email || null, currency: r.currency || null, taxRegistrationNumber: r.tax_registration_number || '', scac: r.scac || '', standardVatRate: r.standard_vat_rate ?? null, isActive: !!r.is_active, createdAt: r.created_at });
  const mapOrgCountry   = r => ({ countryCode: r.country_code, countryName: r.country_name || null, defaultCurrency: r.default_currency || null, timezone: r.timezone || null, branchId: r.branch_id || null, branchCode: r.branch_code || null, branchName: r.branch_name || null, complianceNotes: r.compliance_notes || null, isActive: !!r.is_active, addedAt: r.added_at });
  const mapRegion       = r => ({ code: r.code, name: r.name, description: r.description || '' });
  const mapCountry      = r => ({ iso2: r.iso2, name: r.name, unMember: !!r.un_member, regionCode: r.region_code || '', portCount: r.port_count ?? 0, invoiceAlertBusinessDays: r.invoice_alert_business_days ?? null, invoiceEscalationBusinessDays: r.invoice_escalation_business_days ?? null });
  const mapTicketLink   = r => ({ id: r.id, fromId: r.from_id, toId: r.to_id, linkType: r.link_type, createdAt: r.created_at });
  const mapTicket       = r => ({
    id:              r.id,
    title:           r.title,
    section:         r.section         || '',
    description:     r.description     || '',
    priority:        r.priority        || 'Medium',
    status:          r.status          || 'Ready',
    position:        r.position        ?? 0,
    createdAt:       r.created_at,
    shipmentId:      r.shipment_id     || null,
    type:            r.type            || 'Task',
    version:         r.version         || '',
    // v0.20.0 — nesting + assignee + due date
    parentId:        r.parent_id       || null,
    assigneeId:      r.assignee_id     || null,
    assigneeName:    r.assignee_name   || null,   // joined from users at query time
    assigneeInitial: r.assignee_name   ? r.assignee_name.trim()[0].toUpperCase() : null,
    dueDate:         r.due_date        || null,
    testNotes:       r.test_notes      || null,
    projectId:       r.project_id      || null,
    versionId:       r.version_id      || null,
    // Set only on a ticket the ops-automation sweep created (server.js's ensureOpsTicket) — lets
    // the UI/API distinguish an auto-flagged process issue from one a person opened by hand.
    sourceType:      r.source_type     || null,
    sourceId:        r.source_id       || null,
  });
  const mapTestItem     = r => ({
    id:              r.id,
    type:            r.type,
    title:           r.title,
    description:     r.description     || '',
    priority:        r.priority        || 'Medium',
    status:          r.status          || 'Ready',
    position:        r.position        ?? 0,
    createdAt:       r.created_at,
    shipmentId:      r.shipment_id     || null,
    parentId:        r.parent_id       || null,
    assigneeId:      r.assignee_id     || null,
    assigneeName:    r.assignee_name   || null,
    assigneeInitial: r.assignee_name   ? r.assignee_name.trim()[0].toUpperCase() : null,
    dueDate:         r.due_date        || null,
    testNotes:       r.test_notes      || null,
    projectId:       r.project_id      || null,
    versionId:       r.version_id      || null,
  });
  const mapTestCaseLink = r => ({ id: r.id, caseId: r.case_id, ticketId: r.ticket_id, createdAt: r.created_at });
  const mapEdiMessage = r => ({
    id:            r.id,
    shipmentId:    r.shipment_id,
    carrierCode:   r.carrier_code,
    direction:     r.direction,
    messageType:   r.message_type,
    format:        r.format || 'JSON',
    rawPayload:    r.raw_payload    || '',
    parsedPayload: r.parsed_payload || '',
    // What a carrier with its own API received or answered, in its format (the CarrierBooking API Hub); '' for a DCSA carrier.
    carrierPayload: r.carrier_payload || '',
    carrierFormat:  r.carrier_format  || '',
    status:        r.status || 'pending',
    correlationId: r.correlation_id || '',
    isMock:        !!r.is_mock,
    createdAt:     r.created_at,
    processedAt:   r.processed_at || null,
  });
  const mapCarrierBooking = r => ({
    id:                 r.id,
    shipmentId:         r.shipment_id,
    carrierCode:        r.carrier_code || '',
    status:             r.status || 'Pending',
    lastResponseStatus: r.last_response_status || '',
    bookingRef:         r.booking_ref || '',
    correlationId:      r.correlation_id || '',
    isMock:             !!r.is_mock,
    requestedAt:        r.requested_at || null,
    requestedBy:        r.requested_by || '',
    respondedAt:        r.responded_at || null,
    confirmedAt:        r.confirmed_at || null,
    confirmedBy:        r.confirmed_by || '',
    cancelledAt:        r.cancelled_at || null,
    cancelledBy:        r.cancelled_by || '',
    cancelReason:       r.cancel_reason || '',
    createdAt:          r.created_at,
    updatedAt:          r.updated_at,
    archivedAt:         r.archived_at || null,
    archivedReason:     r.archived_reason || '',
    blDocumentId:       r.bl_document_id || null,
    carrierBookingRequestReference: r.carrier_booking_request_reference || '',
    // Booking by e-mail (§8.77): 'email' when it went by e-mail (no DCSA connection), to whom and the Cc.
    channel: r.channel || '', emailedTo: r.emailed_to || '', emailedCc: r.emailed_cc || '',
    // Sent through a carrier integration (TKT-KG4E49): the carrier's own state and when it was last heard.
    carrierState: (() => { try { return r.carrier_state ? JSON.parse(r.carrier_state) : null; } catch { return null; } })(),
    carrierStateAt: r.carrier_state_at || null,
    // The carrier's first decision on the request (escalations' no-answer clock; cleared when an update it asked for is sent).
    decidedAt: r.decided_at || null,
    // The carrier's confirmation differs from the request (changed_fields), and when someone accepted its version; the open
    // task for the export side (routes/edi.js carrierTasks: its type). For the Booking & Review banners (2026-11-24, L1/L2).
    withChanges: !!(r.changed_fields && r.changed_fields !== '[]'),
    changesAcceptedAt: r.changes_accepted_at || null,
    carrierTask: (() => { try { return r.carrier_task ? JSON.parse(r.carrier_task).type || null : null; } catch { return null; } })(),
    // The carrier confirmed fewer containers than asked (L4, option A, 2026-11-25): { lines: [{ code, asked, confirmed }], asked,
    // confirmed, confirmedTeu } or null. Space counts confirmedTeu (carrier_bookings.confirmed_teu).
    partial: (() => { try { return r.carrier_confirmation ? partialConfirmation(JSON.parse(r.carrier_confirmation)) : null; } catch { return null; } })(),
    // What changed on the shipment since the request the carrier holds (routes/edi.js bookingDrift, L3); null = not checked.
    drift: (() => { try { return r.drift ? JSON.parse(r.drift) : null; } catch { return null; } })(),
    eventsSyncedAt: r.events_synced_at || null,
  });
  // Multi-Carrier Integration Framework (TKT-KG4E49) — same "never return the actual secret"
  // rule as mapOfficeMailSettings above; only hasCredential/hasWebhookSecret booleans cross the wire.
  const mapCarrierIntegration = r => ({
    id: r.id, carrierCode: r.carrier_code, adapterKey: r.adapter_key,
    isActive: !!r.is_active,
    capabilities: (() => { try { return JSON.parse(r.capabilities || '[]'); } catch { return []; } })(),
    baseUrl: r.base_url || '', authHeaderName: r.auth_header_name || '',
    hasCredential: !!r.credential, hasWebhookSecret: !!r.webhook_secret,
    // The sign-in (the CarrierBooking API Hub, H2): never the secrets, only whether they are set.
    authType: r.auth_type === 'oauth2' ? 'oauth2' : 'header', tokenUrl: r.token_url || '', clientId: r.client_id || '',
    hasClientSecret: !!r.client_secret, oauthScopes: r.oauth_scopes || '', oauthClientAuth: r.oauth_client_auth === 'post' ? 'post' : 'basic',
    apiKeyHeader: r.api_key_header || '', hasApiKey: !!r.api_key,
    notes: r.notes || '', createdAt: r.created_at, updatedAt: r.updated_at,
  });
  const mapCustomsFiling = r => ({
    id:                 r.id,
    shipmentId:         r.shipment_id,
    filingType:         r.filing_type,
    status:             r.status || 'Draft',
    filingReference:    r.filing_reference || '',
    confirmationNumber: r.confirmation_number || '',
    rejectionReason:    r.rejection_reason || '',
    filedAt:            r.filed_at || null,
    filedBy:            r.filed_by || '',
    respondedAt:        r.responded_at || null,
    // Snapshot of what was actually declared, captured at Submit time (TKT-6A7J45) — blank/[]
    // for a still-Draft filing, which has nothing to snapshot yet.
    carrierCode:        r.carrier_code || '',
    vesselName:         r.vessel_name || '',
    voyageNumber:       r.voyage_number || '',
    exportDate:         r.export_date || '',
    cargoSnapshot:      JSON.parse(r.cargo_snapshot || '[]'),
    cancelledAt:        r.cancelled_at || null,
    cancelledBy:        r.cancelled_by || '',
    cancelReason:       r.cancel_reason || '',
    createdAt:          r.created_at,
    updatedAt:          r.updated_at,
  });
  const mapShippingInstructions = r => ({
    id:                 r.id,
    shipmentId:         r.shipment_id,
    status:             r.status || 'Draft',
    siCutoff:           r.si_cutoff || '',
    specialInstructions: r.special_instructions || '',
    siReference:        r.si_reference || '',
    // DCSA Shipping Instructions 3.0 (2026-10-27): the carrier's own state and feedback.
    carrierCode:        r.carrier_code || '',
    carrierState:       r.carrier_state || '',
    carrierUpdatedState: r.carrier_updated_state || '',
    carrierFeedback:    r.carrier_feedback || '',
    isMock:             !!r.is_mock,
    submittedAt:        r.submitted_at || null,
    submittedBy:        r.submitted_by || '',
    respondedAt:        r.responded_at || null,
    rejectionReason:    r.rejection_reason || '',
    createdAt:          r.created_at,
    updatedAt:          r.updated_at,
  });
  const mapKbProject = r => ({ id: r.id, name: r.name, key: r.key, color: r.color || '#6366f1', description: r.description || '', createdAt: r.created_at });
  const mapKbVersion = r => ({ id: r.id, projectId: r.project_id, name: r.name, description: r.description || '', status: r.status || 'Planning', releaseDate: r.release_date || null, createdAt: r.created_at });
  const mapKbColumn  = r => ({ id: r.id, projectId: r.project_id, name: r.name, position: r.position ?? 0, color: r.color || '#6366f1', wipLimit: r.wip_limit ?? null, createdAt: r.created_at });
  const mapCustomer            = r => ({ id: r.id, companyName: r.company_name, address1: r.address1 || '', address2: r.address2 || '', city: r.city || '', state: r.state || '', postalCode: r.postal_code || '', countryIso2: r.country_iso2 || '', phone: r.phone || '', fax: r.fax || '', email: r.email || '', website: r.website || '', notes: r.notes || '', createdAt: r.created_at, screeningResult: r.screening_result || null, currency: r.currency || 'USD', creditLimit: r.credit_limit ?? null, creditTermsDays: r.credit_terms_days ?? null, invoiceDeadlineDays: r.invoice_deadline_days ?? null, reminderEnabled: !!r.reminder_enabled, reminderIntervalDays: r.reminder_interval_days ?? null, creditHold: !!r.credit_hold, creditHoldReason: r.credit_hold_reason || '', parentCustomerId: r.parent_customer_id || null, parentCustomerName: r.parent_customer_name || null, classifiedLocation: !!r.classified_location, latitude: r.latitude ?? null, longitude: r.longitude ?? null, isNvocc: !!r.is_nvocc, fmcNumber: r.fmc_number || '', billingByDay: r.billing_by_day ?? null, paymentSettlementDay: r.payment_settlement_day ?? null, holidayUnlocode: r.holiday_unlocode || '',
    dgEmergencyContact: r.dg_emergency_contact ? { contact: r.dg_emergency_contact, phone: r.dg_emergency_phone || '', provider: r.dg_emergency_provider || '', referenceNumber: r.dg_emergency_reference || '' } : null });
  const mapInvoiceReasonCode   = r => ({ id: r.id, code: r.code, label: r.label, isActive: !!r.is_active, createdAt: r.created_at });
  const mapInvoiceStatusOverride = r => ({ id: r.id, documentId: r.document_id, reasonCode: r.reason_code, description: r.description || '', overriddenStatus: r.overridden_status, overriddenBy: r.overridden_by || '', overriddenAt: r.overridden_at });
  const mapCustomerIdentifier  = r => ({ id: r.id, customerId: r.customer_id, idType: r.id_type, idCode: r.id_code, countryIso2: r.country_iso2 || '', label: r.label || '', isPrimary: !!r.is_primary, createdAt: r.created_at });
  const mapCustomerScreening   = r => ({ id: r.id, customerId: r.customer_id, screenedAt: r.screened_at, result: r.result, hits: JSON.parse(r.hits || '[]'), overriddenAt: r.overridden_at || null, overrideReason: r.override_reason || null });
  const mapCustomerDoc         = r => ({ id: r.id, customerId: r.customer_id, filename: r.filename, mimeType: r.mime_type, sizeBytes: r.size_bytes, docType: r.doc_type, uploadedBy: r.uploaded_by, createdAt: r.created_at });
  const mapCustomerContact     = r => ({ id: r.id, customerId: r.customer_id, name: r.name, title: r.title || '', email: r.email || '', phone: r.phone || '', department: r.department || 'Other', isPrimary: !!r.is_primary, createdAt: r.created_at });
  const mapCommodity    = r => ({ code: r.code, description: r.description, gradeCode: r.grade_code, gradeName: r.grade_name });
  const mapLoopCode     = r => ({ id: r.id, code: r.code, name: r.name, carrierCode: r.carrier_code || '',
    frequencyDays: r.frequency_days ?? null, roundTripDays: r.round_trip_days ?? null,
    isActive: !!r.is_active, portCount: r.port_count ?? 0, createdAt: r.created_at, updatedAt: r.updated_at });
  const mapLoopCodePort = r => ({ id: r.id, loopCodeId: r.loop_code_id, portUnlocode: r.port_unlocode,
    portName: r.port_name || '', countryCode: r.country_code || null,
    latitude: r.latitude ?? null, longitude: r.longitude ?? null,
    sequenceOrder: r.sequence_order, transitDayOffset: r.transit_day_offset ?? null,
    direction: r.direction || 'EB' });
  const mapSystemMessage = r => ({
    id: r.id, title: r.title, body: r.body,
    severity: r.severity, activeFrom: r.active_from, activeTo: r.active_to, createdAt: r.created_at,
  });
  const mapMilestone         = r => ({ id: r.id, shipmentId: r.shipment_id, milestoneKey: r.milestone_key, label: r.label, sequenceOrder: r.sequence_order, estimatedDate: r.estimated_date || '', completedAt: r.completed_at || '', completedBy: r.completed_by || '', note: r.note || '', createdAt: r.created_at, dcsaEvents: dcsaEventsOf(r) });
  const mapMilestoneTemplate = r => ({ id: r.id, templateKey: r.template_key, carrierCode: r.carrier_code || '', tradeLane: r.trade_lane || '', milestoneKey: r.milestone_key, label: r.label, sequenceOrder: r.sequence_order, createdAt: r.created_at, dcsaEvents: dcsaEventsOf(r) });

  const mapChargeDefaultLine = r => ({
    id:         r.id,
    setupId:    r.setup_id,
    type:       r.type,
    chargeCode: r.charge_code,
    description: r.description || '',
    currency:   r.currency,
    amount:     r.amount,
    sortOrder:  r.sort_order,
  });
  const mapChargeDefaultSetup = r => ({
    id:             r.id,
    principalId:    r.principal_id   || '',
    principalName:  r.principal_name || '',
    movementType:   r.movement_type  || '',
    locationGlobal: !!r.location_global,
    originRegion:   r.origin_region   || '',
    originCountry:  r.origin_country  || '',
    originLocation: r.origin_location || '',
    destRegion:     r.dest_region     || '',
    destCountry:    r.dest_country    || '',
    destLocation:   r.dest_location   || '',
    isActive:       !!r.is_active,
    createdAt:      r.created_at,
    createdBy:      r.created_by || '',
    updatedAt:      r.updated_at || null,
    updatedBy:      r.updated_by || '',
  });

  const mapGlAccountMapping = r => ({
    id:            r.id,
    chargeCode:    r.charge_code,
    type:          r.type,
    glAccountCode: r.gl_account_code || '',
    glAccountName: r.gl_account_name || '',
    createdAt:     r.created_at,
    updatedAt:     r.updated_at || null,
  });
  const mapGlExportBatch = r => ({
    id:             r.id,
    dateFrom:       r.date_from,
    dateTo:         r.date_to,
    rowCount:       r.row_count,
    totalDebit:     r.total_debit,
    totalCredit:    r.total_credit,
    unmappedCount:  r.unmapped_count,
    createdAt:      r.created_at,
    createdBy:      r.created_by || '',
  });

  const mapCustomerStatementLine = r => ({
    id:          r.id,
    statementId: r.statement_id,
    shipmentId:  r.shipment_id,
    costLineId:  r.cost_line_id,
    chargeCode:  r.charge_code || '',
    description: r.description || '',
    amount:      r.amount,
    currency:    r.currency,
    sortOrder:   r.sort_order,
    vatRate:      r.vat_rate ?? 0,
    vatTreatment: r.vat_treatment || 'standard',
    vatAmount:    r.vat_amount ?? 0,
    grossAmount:  Math.round(((r.amount || 0) + (r.vat_amount || 0)) * 100) / 100,
  });
  // totalAmount is the NET total (unchanged meaning); grossAmount = net + VAT = what the customer owes.
  const mapCustomerStatement = r => ({
    id:           r.id,
    customerId:   r.customer_id,
    customerName: r.customer_name || '',
    entityId:     r.entity_id || '',
    entityName:   r.entity_name || '',
    dateFrom:     r.date_from,
    dateTo:       r.date_to,
    currency:     r.currency,
    status:       r.status,
    totalAmount:  r.total_amount,
    vatAmount:    r.vat_amount ?? 0,
    grossAmount:  r.gross_amount ?? r.total_amount,
    filename:     r.filename || '',
    paidAt:       r.paid_at || null,
    paidAmount:   r.paid_amount ?? null,
    paidAmountOriginal: r.paid_amount_original ?? null,
    paidCurrency:       r.paid_currency || null,
    paidExchangeRate:   r.paid_exchange_rate ?? null,
    ownerId:            r.owner_id || null,
    lastReminderSentAt: r.last_reminder_sent_at || null,
    glExportedAt:       r.gl_exported_at || null,
    glExportBatchId:    r.gl_export_batch_id || null,
    createdAt:    r.created_at,
    createdBy:    r.created_by || '',
    confirmedAt:  r.confirmed_at || null,
    confirmedBy:  r.confirmed_by || '',
    voidedAt:     r.voided_at || null,
    voidedBy:     r.voided_by || '',
  });

  const mapContract = r => ({
    id:              r.id,
    contractNumber:  r.contract_number,
    contractRef:     r.contract_ref     || '',
    carrierCode:     r.carrier_code,
    namedAccountId:  r.named_account_id,
    namedAccount:    r.named_account,
    // Who signed it with the carrier (F1, 2026-11-25): DCSA's serviceContractOwner; '' = the booking agent's legal entity.
    signedByBranchId: r.signed_by_branch_id || '', signedByName: r.signed_by_name || '',
    movementType:    r.movement_type,
    containerTypes:  JSON.parse(r.container_types  || "[]"),
    commodityTypes:  r.commodity_types || '',
    dgAllowed:       !!r.dg_allowed,
    imdgClasses:     JSON.parse(r.imdg_classes      || "[]"),
    validFrom:       r.valid_from,
    validTo:         r.valid_to,
    currency:        r.currency,
    status:          r.status,
    notes:           r.notes,
    createdAt:       r.created_at,
  });
  const mapLeg = r => ({
    id:            r.id,
    contractId:    r.contract_id,
    routingId:     r.routing_id || '',
    legOrder:      r.leg_order,
    pol:           r.pol,
    polName:       r.pol_name,
    pod:           r.pod,
    podName:       r.pod_name,
    transitDays:         r.transit_days,
    vesselService:       r.vessel_service,
    polLinkedAllowed:    !!r.pol_linked_allowed,
    podLinkedAllowed:    !!r.pod_linked_allowed,
    polCarrierHaulage:   !!r.pol_carrier_haulage,
    podCarrierHaulage:   !!r.pod_carrier_haulage,
    polHaulageLocations: r.pol_haulage_locations || '',
    podHaulageLocations: r.pod_haulage_locations || '',
    polLocType: r.pol_loc_type || (r.pol_carrier_haulage ? 'Door' : 'Terminal'),
    podLocType: r.pod_loc_type || (r.pod_carrier_haulage ? 'Door' : 'Terminal'),
    // 'Pick-up' | 'SEA' | 'Delivery'; '' = stored before typed legs (read as SEA, lib/routingLines.js legTypeOf).
    legType:    r.leg_type || '',
    movementBy: r.movement_by || '',
  });
  const mapRate = r => ({
    id:            r.id,
    contractId:    r.contract_id,
    routingId:     r.routing_id || '',
    serviceCode:   r.service_code,
    description:   r.description,
    amount:        r.amount,
    currency:      r.currency,
    amountUsd:     r.amount_usd,
    unit:          r.unit,
    containerType: r.container_type,
    sortOrder:     r.sort_order,
    notes:         r.notes,
    validFrom:     r.valid_from || '',
    validTo:       r.valid_to || '',
    // Where the row applies (S10a, §8.72): '' every container, 'reefer' reefers only, 'dg' dangerous-goods containers only.
    appliesTo:     r.applies_to || '',
  });
  // A named, ordered bundle of contract_legs — one bookable path for a lane on a contract,
  // with its own optional contract_rates rows (see server.js's contract_routings migration).
  const mapContractRouting = r => ({
    id:            r.id,
    contractId:    r.contract_id,
    name:          r.name || '',
    sortOrder:     r.sort_order,
    transitDays:   r.transit_days,
    notes:         r.notes || '',
    createdAt:     r.created_at,
  });

  // Quoting / RFQ pre-booking stage — a quote that precedes and converts into a shipment.
  // See server.js's quotes/quote_lines migration.
  const mapQuote = r => ({
    id: r.id, status: r.status,
    customerId: r.customer_id || '', customerName: r.customer_name || '',
    consigneeId: r.consignee_id || '', consigneeName: r.consignee_name || '',
    principalId: r.principal_id || '', principalName: r.principal_name || '',
    notifyId: r.notify_id || '', notifyName: r.notify_name || '',
    pol: r.pol || '', pod: r.pod || '', carrierCode: r.carrier_code || '',
    contractId: r.contract_id || '', contractRef: r.contract_ref || '',
    commodityCode: r.commodity_code || '', movementType: r.movement_type || 'FCL',
    serviceType: r.service_type || 'Port-to-Port', incoterm: r.incoterm || '',
    cargoReadyDate: r.cargo_ready_date || '', validUntil: r.valid_until || '',
    notes: r.notes || '', currency: r.currency || 'USD', totalAmountUsd: r.total_amount_usd ?? 0,
    declaredValue: r.declared_value ?? null, declaredValueCurrency: r.declared_value_currency || 'USD',
    freightTerms: r.freight_terms || 'Prepaid', sourceOpportunityId: r.source_opportunity_id || '',
    officeId: r.office_id || null, spotOfferId: r.spot_offer_id || '',
    sentAt: r.sent_at || null, acceptedAt: r.accepted_at || null,
    declinedAt: r.declined_at || null, declineReason: r.decline_reason || '',
    expiredAt: r.expired_at || null,
    convertedShipmentId: r.converted_shipment_id || '', convertedAt: r.converted_at || null,
    createdAt: r.created_at, createdBy: r.created_by || '',
  });
  const mapQuoteLine = r => ({
    id: r.id, quoteId: r.quote_id, serviceCode: r.service_code || '', description: r.description || '',
    containerType: r.container_type || '', quantity: r.quantity ?? 1, unit: r.unit || 'per_container',
    rate: r.rate, currency: r.currency || 'USD', amountUsd: r.amount_usd ?? 0, sortOrder: r.sort_order ?? 0,
    setTemperatureC: r.set_temperature_c ?? null,
  });

  // CRM / pre-sales pipeline — an opportunity that precedes and converts into a quote.
  // See server.js's opportunities migration.
  const mapOpportunity = r => ({
    id: r.id, status: r.status, title: r.title || '',
    customerId: r.customer_id || '', customerName: r.customer_name || '',
    pol: r.pol || '', pod: r.pod || '', carrierCode: r.carrier_code || '',
    commodityCode: r.commodity_code || '', movementType: r.movement_type || 'FCL',
    estimatedValue: r.estimated_value ?? 0, currency: r.currency || 'USD',
    estimatedValueUsd: r.estimated_value_usd ?? 0,
    estimatedCloseDate: r.estimated_close_date || '', leadSource: r.lead_source || '',
    assigneeId: r.assignee_id || '', officeId: r.office_id || null, notes: r.notes || '',
    qualifiedAt: r.qualified_at || null, lostAt: r.lost_at || null, lostReason: r.lost_reason || '',
    convertedQuoteId: r.converted_quote_id || '', convertedAt: r.converted_at || null,
    createdAt: r.created_at, createdBy: r.created_by || '',
  });

  // Freight Audit & Payment — a carrier's own submitted invoice, reconciled against what was
  // contracted/accrued. See server.js's carrier_invoices/carrier_invoice_lines migration.
  const mapCarrierInvoice = r => ({
    id: r.id, shipmentId: r.shipment_id, carrierCode: r.carrier_code || '',
    invoiceNumber: r.invoice_number || '', invoiceDate: r.invoice_date || '',
    currency: r.currency || 'USD', status: r.status, notes: r.notes || '',
    createdAt: r.created_at, createdBy: r.created_by || '',
    // The carrier office that issued it (§8.53): its creditor subsidiary; '' = recorded before carrier offices.
    issuingOfficeId: r.issuing_office_id || '', issuingOfficeName: r.issuing_office_name || '',
  });
  const mapCarrierInvoiceLine = r => ({
    id: r.id, invoiceId: r.invoice_id, serviceCode: r.service_code || '', description: r.description || '',
    containerId: r.container_id || '', freeTimeSide: r.free_time_side || '',
    amount: r.amount, currency: r.currency || 'USD', amountUsd: r.amount_usd ?? 0,
    expectedAmount: r.expected_amount ?? null, expectedCurrency: r.expected_currency || 'USD',
    expectedAmountUsd: r.expected_amount_usd ?? null, expectedSource: r.expected_source || '',
    matchedCostLineId: r.matched_cost_line_id || '',
    varianceUsd: r.variance_usd ?? null, variancePct: r.variance_pct ?? null,
    status: r.status, resolvedAt: r.resolved_at || null, resolvedBy: r.resolved_by || '',
    resolutionNotes: r.resolution_notes || '',
  });

  return {
    SVC_ABBR, longestLane, cutoffState, roundCents, costLineEffectiveUsd, COST_LINE_EFFECTIVE_USD_SQL,
    mapShipment, mapShipmentLeg, mapCostLine, mapService, mapRateSnapshot, mapRateSnapshotLine,
    mapChargeCodeDefinition, mapContainer, mapContainerEvent, mapContainerPackage, mapShipmentParty, mapSideOffice,
    mapPackTypeDefinition, mapDutyRateChapter, mapHsCode, mapScheduledReport, mapContainerTypeDefinition, mapDocumentTemplate, mapAllocation, mapCarrier, mapVessel, mapPortLocation, mapLinkedPort,
    mapTradeLane, mapScopeItem, mapOffice, mapOfficeMailSettings,
    mapSystemEmailSettings,
    mapBranch, mapOrgCountry, mapRegion, mapCountry, mapTicketLink, mapTicket, mapTestItem,
    mapTestCaseLink, mapEdiMessage, mapCarrierBooking, mapCarrierIntegration, mapCustomsFiling, mapShippingInstructions, mapKbProject, mapKbVersion,
    mapKbColumn, mapCustomer, mapCustomerIdentifier, mapCustomerScreening, mapCustomerDoc,
    mapCustomerContact, mapCommodity, mapSystemMessage, mapMilestone, mapMilestoneTemplate,
    mapContract, mapLeg, mapRate, mapContractRouting, mapCarrierInvoice, mapCarrierInvoiceLine,
    mapChargeDefaultSetup, mapChargeDefaultLine,
    mapGlAccountMapping, mapGlExportBatch,
    mapCustomerStatement, mapCustomerStatementLine,
    mapQuote, mapQuoteLine, mapOpportunity,
    mapInvoiceReasonCode, mapInvoiceStatusOverride,
    mapLoopCode, mapLoopCodePort,
  };
}

module.exports = { createMappers, ISSUED_BILLING_DOC_SQL, STATEMENT_BILLED_SHIPMENTS_SQL };
