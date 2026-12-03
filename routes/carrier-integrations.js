"use strict";

// Carrier Integrations — real, per-carrier API connectivity config (Epic TKT-KG4E49, story 1).
// Deliberately NOT the generic app_settings / GET /api/settings pattern — that route already
// returns ai_api_key in full plaintext to any authenticated user, a known, documented gap this
// must not repeat. Mirrors carrier_eadapter_configs' own precedent instead: a write-only store —
// PUT accepts a new secret, GET returns at most a hasCredential/hasWebhookSecret boolean, never
// the real value back.
//
// How CargoDesk signs in (the CarrierBooking API Hub, 2026-11-27, epic TKT-88BNTD story H2; the gap review's R1): authType
// "header" (one fixed header, as before) or "oauth2" (client credentials: tokenUrl, clientId, clientSecret, oauthScopes,
// oauthClientAuth "basic" | "post"), plus an optional API key (apiKeyHeader + apiKey) for a carrier's APIs that take one.
// clientSecret and apiKey are write-only like credential: blank keeps the stored one, JSON null clears it.
// POST /api/carrier-integrations/:id/test-sign-in asks the token service for a token (never shown) and says whether it worked.

const { configOf, authHeaders, forgetTokens, tokenUrlProblem } = require("../lib/carrier-integrations/auth");

// What a carrier's DCSA connection is used for (the generic DCSA adapter speaks all of them).
const CAPABILITIES = ["booking", "shipping-instructions", "vgm", "tracking", "schedules", "vessel-schedules"];
const AUTH_TYPES = ["header", "oauth2"];
const CLIENT_AUTH = ["basic", "post"];

module.exports = function carrierIntegrationsRoutes(app, ctx) {
  const { query, ok, err, uid, requireRole, isUniqueViolation, mapCarrierIntegration,
          listRegisteredAdapterKeys } = ctx;
  const write = requireRole(["admin", "operator"]);

  const parseCapabilities = (input) => {
    const arr = Array.isArray(input) ? input : [];
    return arr.filter(c => CAPABILITIES.includes(c));
  };
  const str = v => (typeof v === "string" ? v : v == null ? "" : String(v));
  // A secret field: undefined or "" keeps the stored value, null clears it, a string replaces it.
  const secretOf = (sent, stored) => (sent === null ? "" : str(sent).trim() ? str(sent) : (stored || ""));

  // The sign-in fields, checked. → { problem } | { values }
  function signInOf(body, existing = {}) {
    const authType = body.authType ?? existing.auth_type ?? "header";
    if (!AUTH_TYPES.includes(authType)) return { problem: `authType must be one of ${AUTH_TYPES.join(", ")}` };
    const clientAuth = body.oauthClientAuth ?? existing.oauth_client_auth ?? "basic";
    if (!CLIENT_AUTH.includes(clientAuth)) return { problem: `oauthClientAuth must be one of ${CLIENT_AUTH.join(", ")}` };
    const values = {
      auth_type: authType,
      token_url: str(body.tokenUrl ?? existing.token_url).trim(),
      client_id: str(body.clientId ?? existing.client_id).trim(),
      client_secret: secretOf(body.clientSecret, existing.client_secret),
      oauth_scopes: str(body.oauthScopes ?? existing.oauth_scopes).trim().replace(/\s+/g, " "),
      oauth_client_auth: clientAuth,
      api_key_header: str(body.apiKeyHeader ?? existing.api_key_header).trim(),
      api_key: secretOf(body.apiKey, existing.api_key),
    };
    if (values.auth_type === "oauth2") {
      const p = tokenUrlProblem(values.token_url);
      if (p) return { problem: `OAuth2 sign-in: ${p}` };
      if (!values.client_id) return { problem: "OAuth2 sign-in: the client ID is missing" };
    }
    if (values.api_key_header && !/^[A-Za-z0-9-]+$/.test(values.api_key_header)) return { problem: "apiKeyHeader must be a header name (letters, digits, hyphens)" };
    return { values };
  }

  app.get("/api/carrier-integrations", write, async (req, res) => {
    const rows = await query("SELECT * FROM carrier_integrations ORDER BY carrier_code");
    ok(res, rows.map(mapCarrierIntegration));
  });

  // Populated from whatever's actually registered in code (lib/carrier-integrations/registry.js)
  // — never a hardcoded list, so a newly-added adapter shows up in the admin UI automatically.
  app.get("/api/carrier-integrations/adapters", write, async (req, res) => {
    ok(res, listRegisteredAdapterKeys());
  });

  // What each registered connector is, for the edit form (H8, 2026-12-01): its carrier (a connector to one carrier's own API) or
  // none (the generic DCSA one), whether it speaks the carrier's own API, what it can be used for, and whether the carrier sends
  // notifications (a webhook secret applies only then).
  app.get("/api/carrier-integrations/adapters/details", write, async (req, res) => {
    ok(res, listRegisteredAdapterKeys().map(key => {
      const a = ctx.getCarrierAdapter(key) || {};
      const caps = Array.isArray(a.capabilities) ? a.capabilities.filter(c => CAPABILITIES.includes(c))
        : a.createBooking ? CAPABILITIES : [];
      return { key, carrierName: a.carrierName || "", ownApi: !!a.prepareBooking, capabilities: caps, notifications: a.hasNotifications !== false && !!a.createBooking };
    }));
  });

  app.post("/api/carrier-integrations", write, async (req, res) => {
    const body = req.body || {};
    const { carrierCode, adapterKey, isActive = false, capabilities = [], baseUrl = "",
            authHeaderName = "", credential = "", webhookSecret = "", notes = "" } = body;
    if (!carrierCode || !carrierCode.trim()) return err(res, "Carrier code is required");
    if (!adapterKey || !listRegisteredAdapterKeys().includes(adapterKey))
      return err(res, "adapterKey must match a registered carrier adapter");
    const signIn = signInOf(body);
    if (signIn.problem) return err(res, signIn.problem);
    const s = signIn.values;

    const id = `CIN-${uid()}`;
    const code = carrierCode.trim().toUpperCase();
    const now = new Date().toISOString();
    try {
      await query(`INSERT INTO carrier_integrations
        (id, carrier_code, adapter_key, is_active, capabilities, base_url, auth_header_name, credential, webhook_secret, notes, created_at, updated_at,
         auth_type, token_url, client_id, client_secret, oauth_scopes, oauth_client_auth, api_key_header, api_key)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [id, code, adapterKey, !!isActive, JSON.stringify(parseCapabilities(capabilities)),
         baseUrl.trim(), authHeaderName.trim(), credential, webhookSecret, notes, now, now,
         s.auth_type, s.token_url, s.client_id, s.client_secret, s.oauth_scopes, s.oauth_client_auth, s.api_key_header, s.api_key]);
      const [row] = await query("SELECT * FROM carrier_integrations WHERE id=$1", [id]);
      ok(res, mapCarrierIntegration(row), 201);
    } catch (e) {
      if (isUniqueViolation(e)) return err(res, `An integration already exists for carrier ${code}`, 409);
      err(res, e.message, 500);
    }
  });

  app.put("/api/carrier-integrations/:id", write, async (req, res) => {
    const [existing] = await query("SELECT * FROM carrier_integrations WHERE id=$1", [req.params.id]);
    if (!existing) return err(res, "Integration not found", 404);

    const body = req.body || {};
    const { adapterKey = existing.adapter_key, isActive = !!existing.is_active,
            capabilities = JSON.parse(existing.capabilities || "[]"), baseUrl = existing.base_url,
            authHeaderName = existing.auth_header_name, credential = "", webhookSecret = "",
            notes = existing.notes } = body;
    if (!listRegisteredAdapterKeys().includes(adapterKey))
      return err(res, "adapterKey must match a registered carrier adapter");
    const signIn = signInOf(body, existing);
    if (signIn.problem) return err(res, signIn.problem);
    const s = signIn.values;

    // Blank/omitted credential or webhookSecret means "keep the existing one" — same UX rule
    // carrier_eadapter_configs.credential and office_mail_settings.smtp_password already follow.
    const cred = str(credential).trim() ? credential : existing.credential;
    const secret = str(webhookSecret).trim() ? webhookSecret : existing.webhook_secret;
    // A stored secret goes only to the address it was saved for (the pre-release audit of 2026-12-03): the secrets are
    // write-only, so a token URL or base URL changed with the secret left blank would hand the stored one to the new address
    // (an operator could read it there). The secret has to be entered again with the new address.
    const sameUrl = (a, b) => str(a).trim().replace(/\/+$/, "") === str(b).trim().replace(/\/+$/, "");
    const leftBlank = sent => sent !== null && !str(sent).trim();
    const mustReenter = [];
    if (existing.client_secret && !sameUrl(s.token_url, existing.token_url) && leftBlank(body.clientSecret))
      mustReenter.push("the client secret (the token URL changed)");
    if (!sameUrl(baseUrl, existing.base_url)) {
      if (existing.credential && !str(body.credential).trim()) mustReenter.push("the credential (the base URL changed)");
      if (existing.api_key && leftBlank(body.apiKey)) mustReenter.push("the API key (the base URL changed)");
    }
    if (mustReenter.length)
      return err(res, `Enter ${mustReenter.join(" and ")} again: a saved secret is only sent to the address it was saved for`, 400);
    const now = new Date().toISOString();
    await query(`UPDATE carrier_integrations SET adapter_key=$1, is_active=$2, capabilities=$3,
      base_url=$4, auth_header_name=$5, credential=$6, webhook_secret=$7, notes=$8, updated_at=$9,
      auth_type=$11, token_url=$12, client_id=$13, client_secret=$14, oauth_scopes=$15, oauth_client_auth=$16, api_key_header=$17, api_key=$18
      WHERE id=$10`,
      [adapterKey, !!isActive, JSON.stringify(parseCapabilities(capabilities)), baseUrl.trim(),
       authHeaderName.trim(), cred, secret, notes, now, req.params.id,
       s.auth_type, s.token_url, s.client_id, s.client_secret, s.oauth_scopes, s.oauth_client_auth, s.api_key_header, s.api_key]);
    forgetTokens(req.params.id);

    const [row] = await query("SELECT * FROM carrier_integrations WHERE id=$1", [req.params.id]);
    ok(res, mapCarrierIntegration(row));
  });

  // Does the sign-in work? OAuth2: a token is asked for (and kept, like any other); never returned. A fixed header or an API
  // key can't be tried without calling one of the carrier's APIs, so they're only checked for being there.
  app.post("/api/carrier-integrations/:id/test-sign-in", write, async (req, res) => {
    const [row] = await query("SELECT * FROM carrier_integrations WHERE id=$1", [req.params.id]);
    if (!row) return err(res, "Integration not found", 404);
    const config = configOf(row);
    if (config.authType !== "oauth2") {
      return ok(res, { ok: !!config.credential, tried: false,
        message: config.credential ? "A fixed header is set; it is checked on the first call to the carrier." : "No credential is set." });
    }
    forgetTokens(row.id);
    const r = await authHeaders(config);
    ok(res, r.ok ? { ok: true, tried: true, message: "Signed in: the carrier's token service issued a token." } : { ok: false, tried: true, message: r.error });
  });

  app.delete("/api/carrier-integrations/:id", write, async (req, res) => {
    await query("DELETE FROM carrier_integrations WHERE id=$1", [req.params.id]);
    forgetTokens(req.params.id);
    ok(res, { ok: true });
  });
};
