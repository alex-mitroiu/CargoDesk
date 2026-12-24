// A line agent's desks in the browser (2026-12-23, ARCHITECTURE.md §8.77): the profile page and every e-mail that fills in a desk.
// An identical copy of lib/line-agent-desks.js; src/utils/lineAgentDesks.parity.test.js keeps the two equal. General is used
// whenever the desk needed has no e-mail.

export const DESKS = [
  { key: "bookings", label: "Bookings", short: "B" },
  { key: "documentation", label: "Documentation & B/L", short: "D" },
  { key: "import", label: "Import & release", short: "I" },
  { key: "equipment", label: "Equipment & D&D", short: "E" },
  { key: "accounts", label: "Accounts", short: "A" },
  { key: "general", label: "General", short: "G" },
];
export const DESK_KEYS = DESKS.map(d => d.key);
export const DESK_LABEL = Object.fromEntries(DESKS.map(d => [d.key, d.label]));
const FIELDS = { email: 100, cc: 300, phone: 30, person: 35, hours: 60 };
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

// What each e-mail from a shipment goes to: the shipment's carrier office role and the desk (point 3 of the mockup).
export const SEND_DESK = {
  BR01: { role: "booking", desk: "bookings" },
  MB01: { role: "booking", desk: "documentation" },
  DG01: { role: "booking", desk: "documentation" },
  booking_request: { role: "booking", desk: "bookings" },
  release_request: { role: "import", desk: "import" },
  invoice_dispute: { role: "issuer", desk: "accounts" },
  dnd_dispute: { role: "issuer", desk: "equipment" },
};

const txt = (v, max) => String(v ?? "").trim().slice(0, max);
export const splitList = v => String(v ?? "").split(/[,;]/).map(s => s.trim()).filter(Boolean);
const filled = d => !!d && Object.keys(FIELDS).some(k => d[k]);

// The stored or sent desks, cleaned: { desks } or { error }. A desk with nothing in it is left out.
export function cleanDesks(input) {
  if (input == null) return { desks: {} };
  if (typeof input !== "object" || Array.isArray(input)) return { error: "desks must be an object" };
  const desks = {};
  for (const [key, raw] of Object.entries(input)) {
    if (!DESK_KEYS.includes(key)) return { error: `Unknown desk: ${key}` };
    if (raw == null) continue;
    if (typeof raw !== "object" || Array.isArray(raw)) return { error: `The ${DESK_LABEL[key]} desk must be an object` };
    const d = {};
    for (const [f, max] of Object.entries(FIELDS)) d[f] = txt(raw[f], max);
    if (d.email && !EMAIL.test(d.email)) return { error: `The ${DESK_LABEL[key]} desk's e-mail isn't valid: ${d.email}` };
    const badCc = splitList(d.cc).find(e => !EMAIL.test(e));
    if (badCc) return { error: `The ${DESK_LABEL[key]} desk's Cc isn't valid: ${badCc}` };
    d.cc = splitList(d.cc).join(", ");
    if (filled(d)) desks[key] = d;
  }
  return { desks };
}

// Parsed from the column (a JSON object), cleaned; anything unreadable counts as no desks.
export function parseDesks(stored) {
  let v = stored;
  if (typeof v === "string") { try { v = v ? JSON.parse(v) : {}; } catch { v = {}; } }
  const r = cleanDesks(v);
  return r.error ? {} : r.desks;
}

// The desk to write to for a kind of message: the desk itself when it has an e-mail, else General when it has one, else null.
// { key, label, email, cc, phone, person, hours, fallback }.
export function deskFor(desks, key) {
  const d = desks || {};
  if (d[key]?.email) return { key, label: DESK_LABEL[key] || key, ...d[key], fallback: false };
  if (key !== "general" && d.general?.email) return { key: "general", label: DESK_LABEL.general, ...d.general, fallback: true, wanted: key };
  return null;
}

// The desks with anything in them, in the list's order.
export const filledKeys = desks => DESK_KEYS.filter(k => filled((desks || {})[k]));

// The person the DCSA booking names as the booking office's contact: the Bookings desk, else General. DCSA partyContactDetails
// needs a name and an e-mail or phone; a desk without a person is named after the desk.
export function bookingContact(desks) {
  for (const key of ["bookings", "general"]) {
    const d = (desks || {})[key];
    if (d && (d.email || d.phone)) return { name: d.person || `${DESK_LABEL[key]} desk`, email: d.email || "", phone: d.phone || "" };
  }
  return null;
}

// The same company behind two profiles: their tax numbers match once spaces, dots and dashes are left out (any case).
export const taxKey = v => String(v ?? "").toUpperCase().replace(/[\s.\-/]/g, "");
