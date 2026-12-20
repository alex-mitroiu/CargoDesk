"use strict";

const { resolveManagingOffices } = require("../lib/office-resolution");

module.exports = function officesRoutes(app, ctx) {
  const { query, ok, err, uid, requireRole, mapOffice, isUniqueViolation } = ctx;
  const adminOnly = requireRole(["admin"]);
  // The House B/L number series (TKT-C7EBU3 gap G5, decision D1): its prefix, and the number the next
  // issue would take. A prefix an admin sets is unique across offices; empty = the default.
  const withSeries = async (row, mapped) => ({ ...mapped, hblPrefix: row.hbl_prefix || "", hblDefaultPrefix: ctx.houseBl.seriesPrefix({ ...row, hbl_prefix: "" }),
    hblNextNumber: await ctx.houseBl.nextSeriesNumber(row),
    // The terms its House B/Ls start with (lib/bl-terms.js): 'BRANCH:<lang>', 'ORG:<lang>', or '' = English.
    blTermsDefault: row.bl_terms_default || "" });
  const prefixError = async (prefix, officeId) => {
    if (!prefix) return null;
    if (!ctx.houseBl.PREFIX_RE.test(prefix)) return "hblPrefix: 2 to 10 capital letters or digits";
    const [taken] = await query("SELECT code FROM offices WHERE UPPER(hbl_prefix)=$1 AND id<>$2", [prefix, officeId || ""]);
    return taken ? `The B/L number prefix ${prefix} is already used by office ${taken.code}` : null;
  };

  // ── Managing-office auto-resolution (EMO/IMO, decided 2026-11-06) ────────────
  // The rule itself lives in lib/office-resolution.js; this loads its inputs. Used by the New
  // Shipment form (GET below), POST /api/shipments (a side sent empty) and quote conversion.
  // `prefer` breaks a tie between several fitting offices; by default the caller's own active
  // office (the X-Office-Id header, checked by resolveActiveOffice).
  ctx.resolveShipmentOffices = async (req, { pol, pod, prefer } = {}) => {
    const [offices, countries] = await Promise.all([
      query("SELECT id, code, name, department, unlocode, country_code, is_active FROM offices WHERE is_active=TRUE"),
      query("SELECT iso2, name FROM countries"),
    ]);
    const active = prefer === undefined ? await ctx.resolveActiveOffice(req).catch(() => null) : null;
    const preferIds = prefer === undefined ? [active?.id] : [].concat(prefer);
    const countryNames = Object.fromEntries(countries.map(c => [c.iso2, c.name]));
    return resolveManagingOffices({ offices, pol, pod, prefer: preferIds.filter(Boolean), countryNames });
  };

  app.get("/api/offices/resolve", async (req, res) => {
    const pol = String(req.query.pol || "").trim().toUpperCase();
    const pod = String(req.query.pod || "").trim().toUpperCase();
    ok(res, await ctx.resolveShipmentOffices(req, { pol, pod }));
  });

  // ── Offices CRUD ────────────────────────────────────────────────────────────

  app.get("/api/offices", async (req, res) => {
    const rows = await query(`
      SELECT o.*, u.name AS manager_name, u.email AS manager_email
      FROM offices o LEFT JOIN users u ON u.id = o.manager_user_id
      ORDER BY o.code
    `);
    ok(res, await Promise.all(rows.map(r => withSeries(r, mapOffice({ ...r, manager_name: r.manager_name || r.manager_email || null })))));
  });

  app.post("/api/offices", adminOnly, async (req, res) => {
    const { unlocode = '', department = 'SE', name = '', countryCode = '', branchId = null } = req.body || {};
    if (!unlocode || !department || !name) return err(res, "unlocode, department, and name are required");
    const country = (countryCode || unlocode.slice(0, 2)).toUpperCase();
    const un = unlocode.toUpperCase();
    const dept = department.toUpperCase();
    if (!['SE', 'SI'].includes(dept)) return err(res, "department must be SE or SI");
    const code = `${country}-${un}-${dept}`;
    const id = `OFF-${uid()}`;
    const now = new Date().toISOString();
    const bid = branchId || null;
    try {
      await query(
        "INSERT INTO offices (id,code,country_code,unlocode,department,name,is_active,branch_id,created_at) VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7,$8)",
        [id, code, country, un, dept, name, bid, now]);
      ok(res, mapOffice({ id, code, country_code: country, unlocode: un, department: dept, name, is_active: true, branch_id: bid, created_at: now }), 201);
    } catch (e) {
      if (isUniqueViolation(e)) return err(res, `Office code ${code} already exists`);
      err(res, e.message, 500);
    }
  });

  app.put("/api/offices/:id", adminOnly, async (req, res) => {
    const [existing] = await query("SELECT * FROM offices WHERE id=$1", [req.params.id]);
    if (!existing) return err(res, "Not found", 404);
    const { name = existing.name, isActive, branchId,
            managerUserId, invoiceAlertBusinessDays, invoiceEscalationBusinessDays } = req.body || {};
    const hblPrefix = req.body?.hblPrefix !== undefined ? String(req.body.hblPrefix || "").trim().toUpperCase() : (existing.hbl_prefix || "");
    const badPrefix = await prefixError(hblPrefix, existing.id);
    if (badPrefix) return err(res, badPrefix);
    const active = isActive !== undefined ? !!isActive : existing.is_active;
    const bid = branchId !== undefined ? (branchId || null) : existing.branch_id;
    // The default House B/L terms (2026-11-10): checked against the terms the office's legal entity (after this
    // save) and the organisation have; a key the entity no longer has (a changed entity) is dropped.
    // Only a CHANGED value is refused: the form sends the stored one back with every save, and a stored key the office
    // can no longer carry (its language stopped being offered) is dropped rather than blocking the save (the
    // pre-release audit, C3, 2026-11-12).
    let termsDefault = req.body?.blTermsDefault !== undefined ? String(req.body.blTermsDefault || "").trim() : (existing.bl_terms_default || "");
    if (termsDefault !== (existing.bl_terms_default || "")) {
      const bad = await ctx.blTerms.officeDefaultError(bid, termsDefault);
      if (bad) return err(res, bad);
    } else if (termsDefault && await ctx.blTerms.officeDefaultError(bid, termsDefault)) termsDefault = "";
    // Invoice Collections thresholds (Epic TKT-G11AHW) — an office's own manager_user_id is also
    // the authority allowed to edit these fields (adminOnly already gates the whole route; a
    // future pass could relax this to "admin OR that office's own manager" if that authority
    // split turns out to matter in practice).
    const mgr = managerUserId !== undefined ? (managerUserId || '') : existing.manager_user_id;
    const alertDays = invoiceAlertBusinessDays !== undefined
      ? (invoiceAlertBusinessDays === null || invoiceAlertBusinessDays === '' ? null : parseInt(invoiceAlertBusinessDays, 10))
      : existing.invoice_alert_business_days;
    const escalationDays = invoiceEscalationBusinessDays !== undefined
      ? (invoiceEscalationBusinessDays === null || invoiceEscalationBusinessDays === '' ? null : parseInt(invoiceEscalationBusinessDays, 10))
      : existing.invoice_escalation_business_days;
    if (alertDays != null && alertDays < 1) return err(res, "invoiceAlertBusinessDays must be at least 1");
    if (escalationDays != null && escalationDays < 1) return err(res, "invoiceEscalationBusinessDays must be at least 1");
    if (alertDays != null && escalationDays != null && escalationDays <= alertDays)
      return err(res, "invoiceEscalationBusinessDays must be greater than invoiceAlertBusinessDays");
    // The office that issues this office's invoices (the office split, §8.52); a new shipment of this export office
    // takes it as its billing office. Empty = this office issues its own. Checked only when it changes.
    const billingOfficeId = req.body?.billingOfficeId !== undefined ? (String(req.body.billingOfficeId || "").trim() || null) : (existing.billing_office_id || null);
    if (billingOfficeId !== (existing.billing_office_id || null) && billingOfficeId) {
      if (billingOfficeId === existing.id) return err(res, "An office can't be its own billing office: leave it empty");
      const [b] = await query("SELECT id FROM offices WHERE id=$1 AND is_active=TRUE", [billingOfficeId]);
      if (!b) return err(res, "Billing office not found or inactive");
    }
    await query(`UPDATE offices SET name=$1, is_active=$2, branch_id=$3, manager_user_id=$4,
      invoice_alert_business_days=$5, invoice_escalation_business_days=$6, hbl_prefix=$7, bl_terms_default=$9, billing_office_id=$10 WHERE id=$8`,
      [name, active, bid, mgr, alertDays, escalationDays, hblPrefix, req.params.id, termsDefault, billingOfficeId]);
    // Deactivated or reactivated: the shipments it manages are checked again in the background (validation phase 5, §8.74),
    // so the ones left with an inactive office show in the bell and at the field.
    if (active !== !!existing.is_active)
      ctx.validationIssues?.dependantsChanged("office", existing.id, { key: existing.id, label: name,
        text: `${name} was ${active ? "reactivated" : "deactivated"}`, by: req.user?.name || req.user?.email || "" });
    const [managerName] = mgr ? await query("SELECT name, email FROM users WHERE id=$1", [mgr]) : [null];
    const row = { ...existing, name, is_active: active, branch_id: bid, manager_user_id: mgr, hbl_prefix: hblPrefix, bl_terms_default: termsDefault, billing_office_id: billingOfficeId,
      manager_name: managerName ? (managerName.name || managerName.email) : null,
      invoice_alert_business_days: alertDays, invoice_escalation_business_days: escalationDays };
    ok(res, await withSeries(row, mapOffice(row)));
  });

  app.delete("/api/offices/:id", adminOnly, async (req, res) => {
    const [existing] = await query("SELECT * FROM offices WHERE id=$1", [req.params.id]);
    if (!existing) return err(res, "Not found", 404);
    const [inUse] = await query(
      "SELECT id FROM shipments WHERE emo_office_id=$1 OR imo_office_id=$1 OR controlling_office_id=$1 OR billing_office_id=$1 LIMIT 1", [req.params.id]
    );
    if (inUse) return err(res, "Office is referenced by shipments — deactivate it instead of deleting");
    const [templateInUse] = await query("SELECT id FROM document_templates WHERE office_id=$1 LIMIT 1", [req.params.id]);
    if (templateInUse) return err(res, "Office is referenced by a document template — remove or reassign that template first, or deactivate the office instead of deleting");
    const [sideOfficeInUse] = await query("SELECT id FROM shipment_side_offices WHERE office_id=$1 LIMIT 1", [req.params.id]);
    if (sideOfficeInUse) return err(res, "Office is referenced by shipments — deactivate it instead of deleting");
    // 2026-09-06 audit: shipment_services.office_id and scheduled_reports.office_id both have no
    // FK at all (unlike shipment_side_offices, which was retrofitted with one in 2026-09-03) — a
    // delete here previously succeeded silently either way, verified live: a Dedicated Service's
    // vendor office silently went blank (officeName/officeCode both empty, no error anywhere),
    // and a scheduled report tied to the deleted office would permanently stop sending with zero
    // indication why (runScheduledReportsSweep's own office_mail_settings lookup just no-ops).
    const [serviceInUse] = await query("SELECT id FROM shipment_services WHERE office_id=$1 LIMIT 1", [req.params.id]);
    if (serviceInUse) return err(res, "Office is referenced by a Dedicated Service — reassign or remove it first, or deactivate the office instead of deleting");
    const [scheduledReportInUse] = await query("SELECT id FROM scheduled_reports WHERE office_id=$1 LIMIT 1", [req.params.id]);
    if (scheduledReportInUse) return err(res, "Office is referenced by a scheduled report — reassign or remove it first, or deactivate the office instead of deleting");
    // quotes.office_id/opportunities.office_id (User Management redesign, 2026-09-12) have the
    // exact same no-FK shape as shipment_services/scheduled_reports above — same guard needed for
    // the same reason, or a delete here would silently orphan the reference.
    const [quoteInUse] = await query("SELECT id FROM quotes WHERE office_id=$1 LIMIT 1", [req.params.id]);
    if (quoteInUse) return err(res, "Office is referenced by a quote — reassign or remove it first, or deactivate the office instead of deleting");
    const [oppInUse] = await query("SELECT id FROM opportunities WHERE office_id=$1 LIMIT 1", [req.params.id]);
    if (oppInUse) return err(res, "Office is referenced by an opportunity — reassign or remove it first, or deactivate the office instead of deleting");
    // Offices that named it as their billing office issue their own invoices again (the office split, §8.52).
    await query("UPDATE offices SET billing_office_id=NULL WHERE billing_office_id=$1", [req.params.id]);
    await query("DELETE FROM offices WHERE id=$1", [req.params.id]);
    ok(res, { deleted: req.params.id });
  });

  // ── User-office assignments (admin only) ────────────────────────────────────

  app.get("/api/users/:id/offices", adminOnly, async (req, res) => {
    const rows = await query(`
      SELECT o.*, uo.is_default
      FROM user_offices uo JOIN offices o ON o.id = uo.office_id
      WHERE uo.user_id = $1 ORDER BY uo.is_default DESC, o.code
    `, [req.params.id]);
    ok(res, rows.map(r => ({ ...mapOffice(r), isDefault: !!r.is_default })));
  });

  app.post("/api/users/:id/offices", adminOnly, async (req, res) => {
    const { officeId, isDefault = false } = req.body || {};
    if (!officeId) return err(res, "officeId required");
    if (!(await query("SELECT id FROM offices WHERE id=$1", [officeId]))[0]) return err(res, "Office not found", 404);
    const id = `UO-${uid()}`;
    const now = new Date().toISOString();
    try {
      if (isDefault) await query("UPDATE user_offices SET is_default=FALSE WHERE user_id=$1", [req.params.id]);
      await query(
        "INSERT INTO user_offices (id,user_id,office_id,is_default,created_at) VALUES ($1,$2,$3,$4,$5)",
        [id, req.params.id, officeId, !!isDefault, now]);
      ok(res, { id, userId: req.params.id, officeId, isDefault: !!isDefault }, 201);
    } catch (e) {
      if (isUniqueViolation(e)) return err(res, "Office already assigned to this user");
      err(res, e.message, 500);
    }
  });

  app.patch("/api/users/:id/offices/:officeId/set-default", adminOnly, async (req, res) => {
    await query("UPDATE user_offices SET is_default=FALSE WHERE user_id=$1", [req.params.id]);
    const updated = await query(
      "UPDATE user_offices SET is_default=TRUE WHERE user_id=$1 AND office_id=$2 RETURNING id",
      [req.params.id, req.params.officeId]);
    if (!updated.length) return err(res, "Assignment not found", 404);
    ok(res, { ok: true });
  });

  app.delete("/api/users/:id/offices/:officeId", adminOnly, async (req, res) => {
    await query("DELETE FROM user_offices WHERE user_id=$1 AND office_id=$2",
      [req.params.id, req.params.officeId]);
    ok(res, { deleted: req.params.officeId });
  });
};
