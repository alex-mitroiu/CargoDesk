"use strict";
// What went wrong when CargoDesk called a carrier (story TKT-CDKTEN, 2026-12-01, mockup da469eb5; the user: "a dedicated error
// status ... details explaining exactly what went wrong - timeouts, connection rejection, invalid credentials etc.", then "an
// error code key that can be traced in the backend logs and the admin can tell what is what"). Pure.
//
//   failureOf({ error, status, raw, ms, stage, invalidAnswer }) → { code, received, httpStatus, words, networkCode, ms, stage }
//       the HTTP layers (dcsa-http.js, cmacgm/client.js, auth.js) attach it to every failed call as `failure`
//   newReference()  → "CE-7K3QXM": one failure, unique, case doesn't matter (the user's decision 1, as recommended)
//   describe(code, { carrier, operation }) → { title, brief, fix, received }: what the user is told
//   CODES: the six cause codes with what each means (Carrier Integrations shows the list)
//   logLine(record) → the server log line, starting with the reference (never a secret)
//
// A connection problem is CargoDesk's own status, never a DCSA state: the booking keeps the state the carrier gave it.

const crypto = require("crypto");

const CODES = {
  "CARRIER-TIMEOUT": { what: "No answer in time", received: "maybe", who: "Nobody yet: wait for the carrier" },
  "CARRIER-UNREACHABLE": { what: "The connection was refused, the address wasn't found, or the certificate was refused", received: "no", who: "Send again; the admin if it repeats" },
  "CARRIER-AUTH": { what: "Sign-in refused: wrong, expired or missing credentials, or a scope not granted", received: "no", who: "The admin, in Carrier Integrations" },
  "CARRIER-REFUSED": { what: "The carrier read the message and refused it", received: "yes", who: "The user corrects what the carrier names" },
  "CARRIER-DOWN": { what: "The carrier's system failed or is busy (5xx, 429)", received: "no", who: "Nobody: try again later" },
  "CARRIER-BAD-ANSWER": { what: "The carrier's answer doesn't follow DCSA (or its own spec)", received: "yes", who: "The admin, with the carrier" },
};

// Node's fetch hides the network cause in e.cause (undici).
const NETWORK_UNREACHABLE = /^(ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|CERT_|UNABLE_TO_|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT|ERR_TLS_|UND_ERR_CONNECT)/;
const NETWORK_BROKEN = /^(ECONNRESET|EPIPE|UND_ERR_SOCKET|UND_ERR_CLOSED)/;

function failureOf({ error = null, status = null, raw = null, ms = null, stage = "api", invalidAnswer = false } = {}) {
  const words = wordsOf(raw, error);
  if (error) {
    const name = error.name || "";
    const networkCode = String(error.cause?.code || error.code || "");
    if (name === "TimeoutError" || name === "AbortError" || /timeout/i.test(error.message || "") && !networkCode)
      return { code: "CARRIER-TIMEOUT", received: stage === "sign-in" ? "no" : "maybe", httpStatus: null, words: "no answer in time", networkCode: "", ms, stage };
    if (NETWORK_BROKEN.test(networkCode))
      return { code: "CARRIER-UNREACHABLE", received: stage === "sign-in" ? "no" : "maybe", httpStatus: null, words: networkCode, networkCode, ms, stage };
    // No code (fetch's own refusals, e.g. a blocked port): the cause's message, never the bare "fetch failed".
    return { code: "CARRIER-UNREACHABLE", received: "no", httpStatus: null, words: networkCode || String(error.cause?.message || error.message || "").slice(0, 200), networkCode, ms, stage };
  }
  if (invalidAnswer) return { code: "CARRIER-BAD-ANSWER", received: "yes", httpStatus: status, words, networkCode: "", ms, stage };
  if (stage === "sign-in") return { code: "CARRIER-AUTH", received: "no", httpStatus: status, words, networkCode: "", ms, stage };
  if (status === 401 || status === 403) return { code: "CARRIER-AUTH", received: "no", httpStatus: status, words, networkCode: "", ms, stage };
  if (status === 429 || (status >= 500 && status <= 599)) return { code: "CARRIER-DOWN", received: "no", httpStatus: status, words, networkCode: "", ms, stage };
  return { code: "CARRIER-REFUSED", received: "yes", httpStatus: status, words, networkCode: "", ms, stage };
}

// The carrier's own words, short: a DCSA error list, CMA's code and description, an OAuth2 error, or the text it sent.
function wordsOf(raw, error) {
  if (raw && typeof raw === "object") {
    const errs = (raw.errors || []).map(e => [e.errorCode || e.errorCodeText, e.errorCodeMessage || e.property].filter(Boolean).join(" ")).filter(Boolean);
    if (errs.length) return errs.join("; ").slice(0, 400);
    if (raw.error) return [raw.error, raw.error_description].filter(Boolean).join(": ").slice(0, 400);
    if (raw.code || raw.description) return [raw.code, raw.description].filter(Boolean).join(" ").slice(0, 400);
    if (raw.statusCodeMessage || raw.statusCodeText) return String(raw.statusCodeMessage || raw.statusCodeText).slice(0, 400);
  }
  if (typeof raw === "string" && raw.trim()) return raw.trim().slice(0, 200);
  return error ? String(error.message || "").slice(0, 200) : "";
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I: read out on the phone
function newReference() {
  const b = crypto.randomBytes(6);
  return `CE-${[...b].map(x => ALPHABET[x % ALPHABET.length]).join("")}`;
}

const OPERATION_TEXT = {
  "booking-request": "the booking request", "booking-update": "the update", "booking-amendment": "the amendment", "booking-cancel": "the cancellation",
  "amendment-withdrawal": "the amendment's withdrawal",
  "status-check": "the status check", "si-submit": "the Shipping Instructions", "si-update": "the Shipping Instructions update", "vgm": "the VGM declaration",
  "health-check": "the connection check",
};

// What the user is told: what didn't work, in a few words, and who can fix it (the user's decision of 2026-12-01: brief details
// for the user; everything for the admin through the reference).
function describe(code, { carrier = "The carrier", operation = "" } = {}) {
  const what = OPERATION_TEXT[operation] || "the call";
  const C = carrier, cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  switch (code) {
    case "CARRIER-TIMEOUT": return { title: `${C} didn't answer in time`, received: "maybe",
      brief: `${cap(what)} went out and ${C} didn't answer in time. ${C} may still have received it.`,
      fix: operation === "booking-request" ? `Nothing to do yet: CargoDesk waits to hear from ${C} before anything goes again.` : "Try again in a few minutes." };
    case "CARRIER-UNREACHABLE": return { title: `${cap(what)} didn't reach ${C}`, received: "no",
      brief: `${C}'s system couldn't be reached, so ${C} doesn't have ${what}.`, fix: "You can send it again. If it keeps failing, your admin checks the connection." };
    case "CARRIER-AUTH": return { title: `CargoDesk can't sign in to ${C}`, received: "no",
      brief: `${C} refused CargoDesk's credentials, so ${what} didn't run. The booking itself is unchanged.`, fix: "Your admin updates the credentials in Carrier Integrations. Nothing to do here." };
    case "CARRIER-REFUSED": return { title: `${C} refused ${what}`, received: "yes",
      brief: `${C} received ${what} and refused it for the reason below.`, fix: `Correct what ${C} names, then send it again.` };
    case "CARRIER-DOWN": return { title: `${C}'s system is having trouble`, received: "no",
      brief: `${C}'s system answered with an error, so ${what} didn't go through.`, fix: "Try again in a few minutes. Nothing to fix on your side." };
    case "CARRIER-BAD-ANSWER": return { title: `${C}'s answer couldn't be used`, received: "yes",
      brief: `${C} answered ${what}, but the answer doesn't follow the standard, so CargoDesk didn't use it. Nothing changed.`, fix: `Your admin may need to raise it with ${C}. CargoDesk kept the answer.` };
    default: return { title: `${cap(what)} failed`, received: "no", brief: "", fix: "" };
  }
}

// One line per failure, the reference first: `grep CE-7K3QXM` finds it. Never a secret: only what is already on the record.
function logLine(r) {
  const q = v => (/[\s"]/.test(String(v)) ? JSON.stringify(String(v)) : String(v));
  return [new Date(r.at || Date.now()).toISOString(), "ERROR carrier-call", `ref=${r.ref}`, `code=${r.code}`, `carrier=${r.carrierCode || "-"}`,
    `connector=${r.adapterKey || "-"}`, `op=${r.operation || "-"}`, `shipment=${r.shipmentId || "-"}`, `http=${r.httpStatus || "-"}`,
    `ms=${r.ms ?? "-"}`, `detail=${q(r.words || "")}`].join(" ");
}

// How long a carrier call may take (15 s; CARRIER_CALL_TIMEOUT_MS to change it, e.g. for the demo carriers' timeout tests).
const callTimeoutMs = () => Math.max(1000, Number(process.env.CARRIER_CALL_TIMEOUT_MS) || 15000);

module.exports = { CODES, failureOf, wordsOf, newReference, describe, logLine, OPERATION_TEXT, callTimeoutMs };
