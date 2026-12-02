/**
 * CMA CGM's Booking Request API against CargoDesk's schema of what it sends (lib/carrier-integrations/cmacgm/schema.js; the
 * CarrierBooking API Hub, 2026-11-27, epic TKT-88BNTD). CMA's OpenAPI file isn't kept in this public repository (no licence is
 * stated on it), so this test downloads the current one from CMA's API portal and fails when:
 *   - a field CargoDesk sends is no longer in it, or its type changed;
 *   - CMA now requires a field CargoDesk never sends.
 * A newer version than 1.12.0 is reported, not failed: the fields decide. Without the network the test says it was skipped.
 * The DCSA counterpart is tests/dcsa-standards.test.js.
 *
 * Usage:
 *   node tests/cmacgm-spec-drift.test.js
 */

import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { bookingRequest, VERSION } = require("../lib/carrier-integrations/cmacgm/schema.js");

const URL_ = "https://api-portal.cma-cgm.com/api/v1/apis/shipping.bookingrequest.v1/swagger";
let passed = 0, failed = 0;
const problems = [];

(async () => {
  let spec;
  try {
    const res = await fetch(URL_, { headers: { Accept: "application/json", "User-Agent": "CargoDesk-spec-check" }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`the portal answered ${res.status}`);
    const wrapped = await res.json();
    spec = typeof wrapped.swagger === "string" ? JSON.parse(wrapped.swagger) : wrapped.swagger || wrapped;
    if (!spec?.components?.schemas?.BookingRequest) throw new Error("the answer has no BookingRequest schema");
  } catch (e) {
    console.log(`  - skipped: CMA CGM's OpenAPI file couldn't be read (${e.message})`);
    console.log("\n0 passed, 0 failed (skipped)");
    process.exit(0);
  }
  const S = spec.components.schemas;
  const version = spec.info?.version || "?";
  console.log(`\nCMA CGM Booking Request ${version} (CargoDesk built against ${VERSION})`);
  if (version !== VERSION) console.log(`  ! a newer version is published: the fields below decide whether CargoDesk still fits`);

  // CMA's schema with $ref and allOf resolved into { type, properties, required, items }.
  const resolve = (s, depth = 0) => {
    if (!s || depth > 20) return {};
    if (s.$ref) return resolve(S[s.$ref.split("/").pop()], depth + 1);
    if (s.allOf) {
      const parts = s.allOf.map(p => resolve(p, depth + 1));
      return { type: "object", properties: Object.assign({}, ...parts.map(p => p.properties || {}), s.properties || {}),
        required: [...new Set([...parts.flatMap(p => p.required || []), ...(s.required || [])])] };
    }
    return s;
  };
  const typeOk = (ours, theirs) => !ours || !theirs || ours === theirs || (ours === "integer" && theirs === "number");

  const walk = (ours, theirs, at) => {
    const t = resolve(theirs);
    if (ours.type === "array") {
      if (t.type && t.type !== "array") problems.push(`${at}: CMA now has ${t.type}, CargoDesk sends an array`);
      if (ours.items?.type === "object" || ours.items?.properties) walk(ours.items, t.items || {}, `${at}[]`);
      return;
    }
    if (ours.type !== "object") return;
    const theirProps = t.properties || {};
    for (const [k, v] of Object.entries(ours.properties || {})) {
      if (!(k in theirProps)) { problems.push(`${at}.${k}: no longer in CMA's schema`); continue; }
      const tp = resolve(theirProps[k]);
      if (!typeOk(v.type, tp.type)) problems.push(`${at}.${k}: CMA's type is ${tp.type}, CargoDesk sends ${v.type}`);
      if (v.type === "object" || v.type === "array") walk(v, theirProps[k], `${at}.${k}`);
    }
    for (const r of t.required || []) if (!(r in (ours.properties || {}))) problems.push(`${at}.${r}: CMA requires it and CargoDesk never sends it`);
  };
  walk(bookingRequest, S.BookingRequest, "BookingRequest");

  const label = "every field CargoDesk sends is in CMA's current schema with the same type, and nothing new is required";
  if (!problems.length) { console.log(`  ✓ ${label}`); passed++; }
  else { console.error(`  ✗ ${label}\n${problems.map(p => `      ${p}`).join("\n")}`); failed++; }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
