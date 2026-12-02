"use strict";
// Calls to CMA CGM's APIs and the look-ups the connector makes before a booking (the CarrierBooking API Hub, epic TKT-88BNTD
// stories H3–H5). The connection's base URL is CMA CGM's API gateway (https://apis.cma-cgm.net; the demo CMA CGM: this server's
// /cma-sim); each API sits under its own path there, as CMA's OpenAPI files list them.
//
// Sign-in per API, from those files (read 2026-11-25/27): the booking and shipment APIs and the partner referential take an
// OAuth2 token for their own scope; the location referential a token (location:be) or the API key; the shipping company
// referential only the API key ("KeyId"). lib/carrier-integrations/auth.js keeps a token per scope until it expires.
//
// Look-ups are kept 24 hours per connection (a CMA code changes rarely, and a person never types one). Every function returns
// { ok, … } / { ok:false, error } and never throws past its own boundary.

const { authHeaders } = require("../auth");
const { failureOf, callTimeoutMs } = require("../call-errors");

const API = {
  booking: { path: "/shipping/bookingrequest/v1", scope: "shipmentrequest:write:be" },
  shipment: { path: "/shipping/shipment/v3", scope: "shipment:read:be" },
  shipmentList: { path: "/shipping/shipment/v3", scope: "shipmentlist:read:be" },
  location: { path: "/referential/location/v3", scope: "location:be", keyAlso: true },
  company: { path: "/referential/shipping/company/v1", apiKey: true },
  partner: { path: "/commercial/customer/partner/v1", scope: "thirdpartyreferential:read:be" },
};
const DAY_MS = 24 * 3600 * 1000;
const cache = new Map(); // `${connection}|${what}|${key}` → { at, value }

const faultText = (status, raw) => {
  if (raw && typeof raw === "object" && (raw.code || raw.description || raw.reason))
    return `CMA CGM answered ${status}${raw.code ? ` ${raw.code}` : ""}: ${raw.description || raw.reason}`;
  return `CMA CGM answered ${status}`;
};

// → { ok, status, raw, headers } | { ok:false, status?, code?, error, raw? }
async function cmaCall(config, api, method, path, { body, query, expect = [200], range } = {}) {
  const a = API[api];
  // The location referential takes a token or the API key: the key when the connection has no OAuth2 sign-in.
  const useKey = a.apiKey || (a.keyAlso && config.authType !== "oauth2" && !!config.apiKey);
  const auth = await authHeaders(config, useKey ? { apiKey: true } : { scope: a.scope });
  if (!auth.ok) return { ok: false, error: auth.error, failure: auth.failure };
  const t0 = Date.now();
  try {
    const base = String(config.baseUrl || "").replace(/\/$/, "");
    const qs = query && Object.keys(query).length ? `?${new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== ""))}` : "";
    const res = await fetch(`${base}${a.path}${path}${qs}`, {
      method,
      headers: { Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(range ? { Range: range } : {}), ...auth.headers },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(callTimeoutMs()),
    });
    const text = await res.text();
    let raw = null;
    try { raw = text ? JSON.parse(text) : null; } catch { raw = text; }
    if (!expect.includes(res.status)) return { ok: false, status: res.status, code: raw?.code || "", error: faultText(res.status, raw), raw, failure: failureOf({ status: res.status, raw, ms: Date.now() - t0 }) };
    return { ok: true, status: res.status, raw, headers: res.headers };
  } catch (e) {
    const failure = failureOf({ error: e, ms: Date.now() - t0 });
    return { ok: false, error: failure.code === "CARRIER-TIMEOUT" ? "CMA CGM didn't answer in time" : `CMA CGM couldn't be reached (${failure.words || e.message})`, failure };
  }
}

async function cached(config, what, key, load) {
  const k = `${config.id}|${config.baseUrl}|${what}|${key}`;
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < DAY_MS) return hit.value;
  const value = await load();
  if (value.ok) cache.set(k, { at: Date.now(), value });
  return value;
}
const forgetLookups = () => cache.clear();

// SCAC (CMDU, APLU, ANNU, CHNL…) → CMA CGM's shipping company code ("0001" is CMA CGM itself).
function shippingCompany(config, scac) {
  return cached(config, "company", scac, async () => {
    const r = await cmaCall(config, "company", "GET", "/shippingcompanies");
    if (!r.ok) return { ok: false, error: `CMA CGM's shipping company list couldn't be read (${r.error})` };
    const hit = (Array.isArray(r.raw) ? r.raw : []).find(c => String(c.scac || "").toUpperCase() === String(scac || "").toUpperCase());
    return hit ? { ok: true, code: hit.code, name: hit.name || "" } : { ok: false, error: `CMA CGM's shipping company list has no company with SCAC ${scac}` };
  });
}

// UN/LOCODE → CMA CGM's point code. More than one point for it refuses the booking (the user's decision, 2026-11-27): which
// one is meant would be a guess.
function point(config, unlocode) {
  return cached(config, "point", unlocode, async () => {
    const r = await cmaCall(config, "location", "GET", "/points", { query: { unLoCode: unlocode }, expect: [200, 206] });
    if (!r.ok) return { ok: false, error: `CMA CGM's location list couldn't be read for ${unlocode} (${r.error})` };
    const points = (Array.isArray(r.raw) ? r.raw : []).filter(p => p?.point?.code);
    if (!points.length) return { ok: false, error: `CMA CGM has no location for the UN/LOCODE ${unlocode}` };
    const codes = [...new Set(points.map(p => p.point.code))];
    if (codes.length > 1) return { ok: false, error: `CMA CGM has ${codes.length} locations for the UN/LOCODE ${unlocode} (${codes.join(", ")}): which one is meant can't be told` };
    return { ok: true, internalCode: codes[0], name: points[0].point.name || "" };
  });
}

// Is the partner code among the customers we may book for at CMA CGM? (commercial.customer.partner.v1, paged 100 at a time.)
function mayBookFor(config, code, shippingCompanyCode) {
  return cached(config, "behalfOf", `${shippingCompanyCode}|${code}`, async () => {
    for (let from = 0; from < 1000; from += 100) {
      const r = await cmaCall(config, "partner", "GET", "/thirdParty/booking/customers", { query: { shippingCompany: shippingCompanyCode }, expect: [200, 206], range: `${from}-${from + 99}` });
      if (!r.ok) return { ok: false, error: `CMA CGM's list of the customers you may book for couldn't be read (${r.error})` };
      const list = Array.isArray(r.raw) ? r.raw : [];
      if (list.some(c => c.code === code)) return { ok: true };
      if (list.length < 100 || r.status === 200) break;
    }
    return { ok: false, error: `CMA CGM doesn't list ${code} among the customers you may book for` };
  });
}

// Everything the mapper needs: { ok, refs: { shippingCompany, locations }, problems }.
async function lookUp(config, { scac, unlocodes = [] }, { behalfOf = "" } = {}) {
  const problems = [];
  const company = await shippingCompany(config, scac);
  if (!company.ok) problems.push(company.error);
  const locations = {};
  for (const code of unlocodes) {
    const p = await point(config, code);
    locations[code] = p.ok ? { internalCode: p.internalCode, name: p.name } : { problem: p.error };
  }
  if (behalfOf && company.ok) {
    const m = await mayBookFor(config, behalfOf, company.code);
    if (!m.ok) problems.push(m.error);
  }
  return { refs: { shippingCompany: company.ok ? company.code : "", locations }, problems };
}

module.exports = { API, cmaCall, shippingCompany, point, mayBookFor, lookUp, forgetLookups, faultText };
