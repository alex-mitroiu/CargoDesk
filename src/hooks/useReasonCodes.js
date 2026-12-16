import { useState, useEffect } from "react";
import { api } from "../api";

// The reason codes for one function (TKT-JD3KC8, §8.72): steer_against (booking lower than the steering's pick), steer_without
// (booking without the steering) or space_skip (skipping a space configuration where no steering covers the lane). Fetched once
// per function and shared by every picker; Master Data → Reason codes calls reloadReasonCodes() after a change.
// → { rows ([] until loaded), loaded }. A row: { code, label, functions, needsNote, sort }.
const cache = new Map();     // fn → rows
const inflight = new Map();  // fn → promise
const subs = new Map();      // fn → Set of setters
const publish = (fn, rows) => { cache.set(fn, rows); (subs.get(fn) || []).forEach(set => set(rows)); return rows; };
const load = fn => {
  const p = api.reasonCodes.list(fn).then(rows => publish(fn, rows || [])).catch(() => publish(fn, cache.get(fn) || []))
    .finally(() => inflight.delete(fn));
  inflight.set(fn, p);
  return p;
};
export const reloadReasonCodes = () => Promise.all([...new Set([...cache.keys(), ...subs.keys()])].map(load));

export default function useReasonCodes(fn) {
  const [rows, setRows] = useState(cache.get(fn) || null);
  useEffect(() => {
    if (!subs.has(fn)) subs.set(fn, new Set());
    subs.get(fn).add(setRows);
    if (cache.has(fn)) setRows(cache.get(fn));
    if (!cache.get(fn)?.length && !inflight.has(fn)) load(fn);
    return () => { subs.get(fn)?.delete(setRows); };
  }, [fn]);
  return { rows: rows || [], loaded: rows !== null };
}

// A reason picked in a form: ready when a code is picked, and a code that needs a note has one of at least 3 characters (the
// server's rule, lib/reason-codes.js check). → the reason's words as History shows them, or "" when not ready.
export const reasonReady = (rows, code, note = "") => {
  const r = rows.find(x => x.code === code);
  if (!r) return false;
  return !r.needsNote || String(note || "").trim().length >= 3;
};
export const reasonText = (rows, code, note = "") => {
  const r = rows.find(x => x.code === code);
  if (!r) return "";
  return r.needsNote ? `${r.label}: ${String(note || "").trim()}` : r.label;
};

// Tests only.
export const __resetReasonCodes = () => { cache.clear(); inflight.clear(); };
