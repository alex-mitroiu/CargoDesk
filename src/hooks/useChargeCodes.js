import { useState, useEffect } from "react";
import { api } from "../api";

// The Charge Codes list (K1), fetched once and shared by every charge picker on the page; the Charge Codes page calls
// reloadChargeCodes() after a change so the pickers follow. → the rows ([] until loaded) and loaded: the list is in (an empty
// answer or a failure counts as not in: the forms then leave the check to the server).
let cache = null;
let inflight = null;
const subs = new Set();
const publish = rows => { cache = rows; subs.forEach(fn => fn(rows)); return rows; };

export const reloadChargeCodes = () => {
  inflight = api.chargeCodeList.list().then(publish).catch(() => publish(cache || [])).finally(() => { inflight = null; });
  return inflight;
};
const ensure = () => (cache?.length ? Promise.resolve(cache) : inflight || reloadChargeCodes());

export default function useChargeCodes() {
  const [rows, setRows] = useState(cache);
  useEffect(() => {
    subs.add(setRows);
    ensure();
    return () => { subs.delete(setRows); };
  }, []);
  return { rows: rows || [], loaded: !!rows?.length };
}

// Tests only: forget the shared list.
export const __resetChargeCodes = () => { cache = null; inflight = null; };
