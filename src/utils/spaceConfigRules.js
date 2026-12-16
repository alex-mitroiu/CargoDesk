// Space configuration rules, client side (contract first, TKT-PH7H6Y, 2026-12-12; mockup
// https://claude.ai/artifact/5HKaMydVHNEYuwn7ULqEJK, answers 1–11). The server enforces the same rules in
// routes/allocations.js resolveConfig; these let the form show them while you fill it in.
//
// A configuration belongs to one contract record. Its scope is the contract's routing lines it ticks (they share its TEU)
// and/or routings added to it only (a POL/POD pair); a contract with no lines and none added names its own POL and POD. Its
// service is one of the contract's codes or All ('' when the contract has several); All overlaps every code. Two
// configurations clash when they share scope, their services overlap, and they have the same customer and commodity in
// overlapping periods.

import { lineChain, chainLabel } from "./routingLines";

export const FAK_CODE = "9999";
// No length limit on a configuration's period (the user dropped the old 90-day cap on 2026-10-09,
// TKT-3WX973); only the contract's validity bounds it, the same rule the server enforces.

const up = s => String(s || "").trim().toUpperCase();
export const UNLOCODE = /^[A-Z]{2}[A-Z0-9]{3}$/;

export function contractLines(contract) {
  if (!contract) return [];
  const legs = contract.legs || [];
  return (contract.routings || []).map(r => {
    const own = legs.filter(l => l.routingId === r.id).sort((a, b) => (a.legOrder ?? 0) - (b.legOrder ?? 0));
    const chain = lineChain(own);
    return {
      id: r.id, name: r.name || "", legs: own, chain,
      label: chainLabel(chain) || r.name || r.id,
      pol: chain?.pol || "", pod: chain?.pod || "",
      loops: [...new Set(own.map(l => up(l.vesselService)).filter(Boolean))],
    };
  });
}

export const loopsOf = lines => [...new Set(lines.flatMap(l => l.loops))];
export const lineOnLoop = (line, loop) => !loop || !line.loops.length || line.loops.includes(up(loop));

export function commodityCodesOf(contract) {
  const codes = String(contract?.commodityTypes || "").split(/[\s,]+/).filter(Boolean);
  return codes.length ? codes : [FAK_CODE];
}

// The ports the ticked lines fix (answer 7): every ticked line's POL (POD) when each has one, else null (entered on the form).
export function fixedPorts(lines, tickedIds) {
  const sel = lines.filter(l => tickedIds.includes(l.id));
  const of = k => (sel.length && sel.every(l => l[k]) ? [...new Set(sel.map(l => l[k]))] : null);
  return { pol: of("pol"), pod: of("pod") };
}

// The contract's named account as the form uses it (answer 5): the customer defaults only from its customer ID.
export function accountOf(contract) {
  if (!contract?.namedAccount && !contract?.namedAccountId) return { kind: "none" };
  if (contract.namedAccountId) return { kind: "id", id: contract.namedAccountId, name: contract.namedAccount || "" };
  return { kind: "noid", name: contract.namedAccount };
}
// A customer other than the contract's named account (answer 4: allowed, with a note). Mirrors the server's rule.
export function notNamedAccount(customer, contract) {
  const a = accountOf(contract);
  if (a.kind === "none" || !customer || (!customer.id && !customer.name)) return false;
  if (a.kind === "id") return customer.id !== a.id;
  return String(customer.name || "").trim().toLowerCase() !== a.name.trim().toLowerCase();
}

export const periodsOverlap = (aFrom, aTo, bFrom, bTo) => !!(aFrom && aTo && bFrom && bTo && aFrom <= bTo && bFrom <= aTo);

// Every other configuration of this contract whose period overlaps [from, to].
export const overlappingConfigs = (configs, { contractId, from, to, excludeId }) =>
  configs.filter(c => c.contractId === contractId && c.id !== excludeId && periodsOverlap(c.effectiveDate, c.endDate, from, to));

// A configuration's scope as keys: its ticked lines, its added pairs, or (neither) its own POL/POD.
export function scopeKeys({ routingIds = [], ownRoutings = [], pol = "", pod = "" }) {
  const keys = [...routingIds.map(id => `line:${id}`), ...ownRoutings.map(o => `pair:${up(o.pol)}>${up(o.pod)}`)];
  return keys.length ? keys : (pol && pod ? [`pair:${up(pol)}>${up(pod)}`] : []);
}
const servicesOverlap = (a, b) => !a || !b || up(a) === up(b);

// The configurations this one would duplicate: same scope, overlapping services (All overlaps every code), same customer and
// commodity, overlapping periods. [{ config, key }] — key says what they share ("line:<id>" or "pair:POL>POD").
export function findClashes(configs, { contractId, routingIds = [], ownRoutings = [], pol = "", pod = "", loopCode = "", customerId = "",
  commodityCode = "", from, to, excludeId }) {
  const mine = new Set(scopeKeys({ routingIds, ownRoutings, pol, pod }));
  const out = [];
  for (const c of overlappingConfigs(configs, { contractId, from, to, excludeId })) {
    if (!servicesOverlap(c.loopCode, loopCode) || (c.customerId || "") !== (customerId || "") || (c.commodityCode || "") !== (commodityCode || "")) continue;
    const key = scopeKeys(c).find(k => mine.has(k));
    if (key) out.push({ config: c, key, routingId: key.startsWith("line:") ? key.slice(5) : "" });
  }
  return out;
}
// "CNSHA → AEJEA" for a clash key, the line's label for a ticked line.
export const clashLabel = (key, lines = []) => key.startsWith("line:") ? (lines.find(l => `line:${l.id}` === key)?.label || key.slice(5))
  : key.slice(5).replace(">", " → ");

const DAY = 86400000;
const t = s => new Date(`${s}T00:00:00Z`).getTime();
const iso = ms => new Date(ms).toISOString().slice(0, 10);
export const periodDays = (from, to) => (from && to ? Math.round((t(to) - t(from)) / DAY) + 1 : 0);

export function periodProblems({ from, to, validFrom, validTo }) {
  const out = [];
  if (!from || !to) return out;
  if (to < from) out.push("The end date is before the start date.");
  if ((validFrom && from < validFrom) || (validTo && to > validTo)) out.push(`The period must sit inside the contract's validity (${validFrom || "…"} – ${validTo || "…"}).`);
  return out;
}

// The calendar month after the last configuration it would clash with, clipped to the contract's validity — "use the next
// free period".
export function nextFreePeriod(configs, key) {
  const { contractId, excludeId, validFrom, validTo } = key;
  const same = configs.filter(c => c.contractId === contractId && c.id !== excludeId
    && findClashes([c], { ...key, from: c.effectiveDate, to: c.endDate, excludeId: undefined }).length);
  const lastEnd = same.map(c => c.endDate).sort().pop();
  const start = new Date(lastEnd ? t(lastEnd) + DAY : (validFrom ? t(validFrom) : Date.now()));
  const monthEnd = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  const from = iso(start.getTime()), to = validTo && iso(monthEnd.getTime()) > validTo ? validTo : iso(monthEnd.getTime());
  return from <= to ? { from, to } : null;
}

// What a picked contract starts the form with (the mockup's pickContract): from the day after the last configuration on it
// ends (else the contract's start, or today when that has passed) to the end of that month, inside the validity; the last
// configuration's Confirmed TEU.
export function defaultsFor(contract, configs = [], today = new Date().toISOString().slice(0, 10)) {
  if (!contract) return { from: "", to: "", teu: "" };
  const last = [...configs].sort((a, b) => String(b.endDate).localeCompare(String(a.endDate)))[0];
  let from = last ? iso(t(last.endDate) + DAY) : (contract.validFrom && contract.validFrom > today ? contract.validFrom : today);
  if (contract.validFrom && from < contract.validFrom) from = contract.validFrom;
  const d = new Date(t(from)), monthEnd = iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  const to = contract.validTo && contract.validTo < monthEnd ? contract.validTo : monthEnd;
  return { from: from <= to ? from : "", to: from <= to ? to : "", teu: last ? String(last.allocatedTEU ?? "") : "" };
}

// A routing typed into "Add a routing" (answer 9), checked as it is typed: { pol, pod } problems by field, and warnings.
// knownPort(code) → true / false / undefined (not looked up yet); linked(code) → its linked ports.
export function routingProblems({ pol, pod }, { lines = [], own = [], editing = -1, knownPort = () => undefined, linked = () => [] }) {
  const P = up(pol), D = up(pod), out = { pol: "", pod: "", pair: "", warning: "" };
  const port = (code, k) => {
    if (!code) return "";
    if (!UNLOCODE.test(code)) return `${k} is five letters or digits, e.g. NLRTM`;
    return knownPort(code) === false ? `${code} isn't in Master Data → Port Locations` : "";
  };
  out.pol = port(P, "A UN/LOCODE"); out.pod = port(D, "A UN/LOCODE");
  if (P && D && P === D) out.pair = "POL and POD are the same port";
  else if (P && D && lines.some(l => l.pol === P && l.pod === D)) out.pair = `${P} → ${D} is already a routing line on this contract: tick it instead`;
  else if (P && D && own.some((o, i) => i !== editing && up(o.pol) === P && up(o.pod) === D)) out.pair = `${P} → ${D} is already added`;
  if (P && D && !out.pair) {
    const pl = [P, ...linked(P)], dl = [D, ...linked(D)];
    const twin = lines.find(l => pl.includes(l.pol) && dl.includes(l.pod));
    if (twin) out.warning = `Reaches the same ports as ${twin.label} through linked ports`;
  }
  return out;
}
