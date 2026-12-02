"use strict";
// How CargoDesk signs in to a carrier's API (the CarrierBooking API Hub, 2026-11-27, epic TKT-88BNTD story H2; the gap review's
// R1, TKT-439KZO). Before this a connection had one fixed header (a name and a value), so a carrier that issues short-lived
// OAuth2 tokens (CMA CGM, Hapag-Lloyd) couldn't be set up.
//
//   configOf(row)                        → the config every adapter call takes, from a carrier_integrations row
//   authHeaders(config, { scope, apiKey }) → { ok, headers } | { ok:false, error }
//
// auth_type 'header': the fixed header as before. 'oauth2': the client-credentials grant (RFC 6749 §4.4) at token_url, the
// client authenticated by HTTP Basic (oauth_client_auth 'basic', the RFC's default) or in the form body ('post'); the token
// is kept until a minute before it expires, per connection and scope, and a call that is already fetching one is shared.
// apiKey: true adds the connection's API key header (CMA's reference APIs take a "KeyId" header instead of a token).
// Never throws past its own boundary; the secrets never appear in an error or a log line.

const tokens = new Map(); // `${id}|${tokenUrl}|${clientId}|${scope}` → { token, expiresAt } or { pending: Promise }
const MARGIN_MS = 60_000;

function configOf(row) {
  if (!row) return null;
  return {
    id: row.id || "",
    baseUrl: row.base_url || "",
    authType: row.auth_type === "oauth2" ? "oauth2" : "header",
    authHeaderName: row.auth_header_name || "",
    credential: row.credential || "",
    tokenUrl: row.token_url || "",
    clientId: row.client_id || "",
    clientSecret: row.client_secret || "",
    scopes: row.oauth_scopes || "",
    clientAuth: row.oauth_client_auth === "post" ? "post" : "basic",
    apiKeyHeader: row.api_key_header || "",
    apiKey: row.api_key || "",
    webhookSecret: row.webhook_secret || "",
  };
}

// A token URL must be https; plain http only to this machine (the demo carriers and tests).
function tokenUrlProblem(url) {
  if (!url) return "the token URL is missing";
  let u;
  try { u = new URL(url); } catch { return "the token URL isn't a URL"; }
  if (u.protocol === "https:") return null;
  if (u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) return null;
  return "the token URL must start with https://";
}

// A sign-in that failed carries `failure` like any other call (story TKT-CDKTEN): CARRIER-AUTH when the token service refused,
// CARRIER-UNREACHABLE or CARRIER-TIMEOUT when it couldn't be reached; a setting missing here is CARRIER-AUTH too.
const { failureOf, callTimeoutMs } = require("./call-errors");
const setupFailure = words => ({ code: "CARRIER-AUTH", received: "no", httpStatus: null, words, networkCode: "", ms: 0, stage: "sign-in" });

async function fetchToken(config, scope) {
  const problem = tokenUrlProblem(config.tokenUrl);
  if (problem) return { ok: false, error: `Can't sign in to the carrier: ${problem}`, failure: setupFailure(problem) };
  if (!config.clientId || !config.clientSecret) return { ok: false, error: "Can't sign in to the carrier: the client ID or secret is missing", failure: setupFailure("the client ID or secret is missing") };
  const form = new URLSearchParams({ grant_type: "client_credentials", ...(scope ? { scope } : {}) });
  const headers = { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" };
  if (config.clientAuth === "post") { form.set("client_id", config.clientId); form.set("client_secret", config.clientSecret); }
  else headers.Authorization = `Basic ${Buffer.from(`${encodeURIComponent(config.clientId)}:${encodeURIComponent(config.clientSecret)}`).toString("base64")}`;
  const t0 = Date.now();
  try {
    const res = await fetch(config.tokenUrl, { method: "POST", headers, body: form.toString(), signal: AbortSignal.timeout(callTimeoutMs()) });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (!res.ok || !body?.access_token) {
      const why = body?.error_description || body?.error || `answered ${res.status}`;
      return { ok: false, error: `Can't sign in to the carrier: its token service ${String(why).slice(0, 200)}`,
        failure: failureOf({ status: res.status, raw: body || text, ms: Date.now() - t0, stage: "sign-in" }) };
    }
    const seconds = Number(body.expires_in);
    const expiresAt = Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 300_000) - MARGIN_MS;
    return { ok: true, token: body.access_token, type: body.token_type || "Bearer", expiresAt };
  } catch (e) {
    const failure = failureOf({ error: e, ms: Date.now() - t0, stage: "sign-in" });
    return { ok: false, error: `Can't sign in to the carrier: its token service ${failure.code === "CARRIER-TIMEOUT" ? "didn't answer in time" : `couldn't be reached (${failure.words || e.message})`}`, failure };
  }
}

async function accessToken(config, scope = "") {
  const sc = String(scope || config.scopes || "").trim();
  const key = `${config.id}|${config.tokenUrl}|${config.clientId}|${sc}`;
  const held = tokens.get(key);
  if (held?.token && held.expiresAt > Date.now()) return { ok: true, token: held.token, type: held.type };
  if (held?.pending) return held.pending;
  const pending = fetchToken(config, sc).then(r => {
    if (r.ok) tokens.set(key, { token: r.token, type: r.type, expiresAt: r.expiresAt });
    else tokens.delete(key);
    return r;
  });
  tokens.set(key, { pending });
  return pending;
}

// → { ok, headers } | { ok:false, error }. scope: the OAuth2 scope this call needs (else the connection's default).
async function authHeaders(config, { scope = "", apiKey = false } = {}) {
  if (!config) return { ok: false, error: "No carrier connection" };
  const headers = {};
  if (apiKey) {
    if (!config.apiKey) return { ok: false, error: "The carrier connection has no API key", failure: setupFailure("the connection has no API key") };
    headers[config.apiKeyHeader || "KeyId"] = config.apiKey;
    return { ok: true, headers };
  }
  if (config.authType === "oauth2") {
    const t = await accessToken(config, scope);
    if (!t.ok) return t;
    headers.Authorization = `${/^bearer$/i.test(t.type) ? "Bearer" : t.type} ${t.token}`;
    return { ok: true, headers };
  }
  headers[config.authHeaderName || "Authorization"] = config.credential || "";
  return { ok: true, headers };
}

// A connection's sign-in changed (saved or deleted): its tokens are forgotten.
function forgetTokens(integrationId) {
  for (const k of [...tokens.keys()]) if (k.startsWith(`${integrationId}|`)) tokens.delete(k);
}

module.exports = { configOf, authHeaders, accessToken, forgetTokens, tokenUrlProblem };
