"use strict";
// Carrier extensions: a carrier's own booking fields, kept BESIDE the canonical DCSA booking, never inside it (the
// CarrierBooking API Hub, 2026-11-27, epic TKT-88BNTD story H1; the design in the research document "CMA CGM vs DCSA
// Booking Request", https://claude.ai/artifact/HAv1rXfpxuTUpDXwSeEzhq, section 5).
//
// An extension is registered by the connector that needs it:
//   registerExtension({ name: "cmacgm.bookingrequest.v1", title, carrierName, booking: <JSON Schema>, container: <JSON Schema>,
//                       labels: { "<json pointer>": "<what a person reads>" } })
// Its two stored parts: `booking` on the shipment (shipments.carrier_extensions[name]) and `container` on each container
// (containers.carrier_extensions[name]). The wire form (CMA's `equipment[].line` etc.) is the connector's business, built at
// send time from the parts. The rules from the research document:
//   - named and versioned after the carrier's API; a v2 is a new extension;
//   - checked like a DCSA message: its own JSON Schema, and a field it doesn't define is refused (additionalProperties false
//     is required of every object in a registered schema, checked at registration);
//   - business values only: codes the connector can look up never go in it;
//   - optional: a booking without it still goes, and the connector says what's missing when the carrier needs it.

const Ajv = require("ajv");
const addFormats = require("ajv-formats");

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const registry = new Map(); // name → { name, title, carrierName, parts: { booking, container }, validators, labels }

// Every object in the schema must close itself (additionalProperties: false), or a misspelt field would pass.
function openObjects(schema, at = "") {
  const out = [];
  if (!schema || typeof schema !== "object") return out;
  if (schema.type === "object" && schema.additionalProperties !== false) out.push(at || "/");
  for (const [k, v] of Object.entries(schema.properties || {})) out.push(...openObjects(v, `${at}/${k}`));
  if (schema.items) out.push(...openObjects(schema.items, `${at}/[]`));
  return out;
}

function registerExtension(def) {
  if (!/^[a-z0-9]+(\.[a-z0-9]+)+\.v\d+$/.test(def?.name || "")) throw new Error(`extension name "${def?.name}" must be <carrier>.<api>.v<N>`);
  const parts = {}, validators = {};
  for (const part of ["booking", "container"]) {
    const schema = def[part] || { type: "object", additionalProperties: false, properties: {} };
    const open = openObjects(schema);
    if (open.length) throw new Error(`extension ${def.name} ${part}: objects must set additionalProperties false (${open.join(", ")})`);
    parts[part] = schema;
    validators[part] = ajv.compile(schema);
  }
  registry.set(def.name, { name: def.name, title: def.title || def.name, carrierName: def.carrierName || "", parts, validators, labels: def.labels || {} });
}

const getExtension = name => registry.get(name) || null;
const listExtensions = () => [...registry.values()].map(e => ({ name: e.name, title: e.title, carrierName: e.carrierName }));

// One readable line per problem, named by the extension's labels where it has them.
function problemsOf(ext, part, errors) {
  return (errors || []).map(e => {
    const where = e.instancePath || "";
    const field = e.keyword === "additionalProperties" ? `${where}/${e.params.additionalProperty}` : where;
    const label = ext.labels[field.replace(/\/\d+(?=\/|$)/g, "/[]")] || field.replace(/^\//, "").replace(/\//g, " › ") || ext.title;
    if (e.keyword === "additionalProperties") return `${label}: not a ${ext.title} field`;
    return `${label}: ${e.message}`;
  });
}

// → { ok, problems } for one stored part. An empty object is always fine (the extension is optional).
function validatePart(name, part, value) {
  const ext = registry.get(name);
  if (!ext) return { ok: false, problems: [`${name}: no such carrier extension`] };
  if (!["booking", "container"].includes(part)) return { ok: false, problems: [`${part}: not an extension part`] };
  if (value == null || (typeof value === "object" && !Array.isArray(value) && !Object.keys(value).length)) return { ok: true, problems: [] };
  const v = ext.validators[part];
  return v(value) ? { ok: true, problems: [] } : { ok: false, problems: problemsOf(ext, part, v.errors) };
}

// A stored column → { [name]: part } ('' or junk → {}).
function parseStored(text) {
  if (!text) return {};
  try { const o = JSON.parse(text); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch { return {}; }
}

// Drops empty strings, empty objects and empty arrays, so "cleared" fields aren't stored or sent.
function compact(v) {
  if (Array.isArray(v)) { const a = v.map(compact).filter(x => x !== undefined); return a.length ? a : undefined; }
  if (v && typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v)) { const c = compact(x); if (c !== undefined) o[k] = c; }
    return Object.keys(o).length ? o : undefined;
  }
  if (v === "" || v === null || v === undefined) return undefined;
  return v;
}

// A stored column with one extension's part replaced (undefined/empty → removed). → the text to store ('' when nothing).
function withPart(text, name, value) {
  const all = parseStored(text);
  const c = compact(value);
  if (c === undefined) delete all[name]; else all[name] = c;
  return Object.keys(all).length ? JSON.stringify(all) : "";
}

module.exports = { registerExtension, getExtension, listExtensions, validatePart, parseStored, withPart, compact };
