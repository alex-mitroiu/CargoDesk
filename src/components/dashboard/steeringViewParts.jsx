import { useEffect, useState } from "react";

// Parts shared by Dashboard → Steering's views (phase 3 of TKT-DSWSBQ, §8.73; approved mockup
// https://claude.ai/artifact/5HKaMydVHNEYuwn7ULqEJK): the Dashboard's Trade Horizon tokens (hz) made into the same card, table
// and label styles SteeringReport.jsx uses, the data hook, tags and the reason chips. Nothing here works figures out: the
// server does (lib/steering-dashboard.js).

export const styles = hz => ({
  card: { background: hz.surface, border: `1px solid ${hz.border}`, boxShadow: hz.cardShadow, borderRadius: 16, padding: "18px 20px", minWidth: 0 },
  h3: { fontFamily: hz.fontDisplay, fontSize: 15, fontWeight: 600, color: hz.ink, margin: 0 },
  head: { display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: "4px 16px", marginBottom: 12 },
  note: { fontFamily: hz.fontBody, fontSize: 12.5, color: hz.inkMuted, margin: 0, lineHeight: 1.5 },
  th: { textAlign: "left", fontFamily: hz.fontBody, fontSize: 10.5, fontWeight: 600, color: hz.inkMuted, textTransform: "uppercase", letterSpacing: ".07em",
    padding: "7px 8px", borderBottom: `1px solid ${hz.border}`, whiteSpace: "nowrap" },
  td: { padding: "8px", borderBottom: `1px solid ${hz.borderSoft}`, fontFamily: hz.fontMono, fontSize: 12, color: hz.ink, fontVariantNumeric: "tabular-nums", verticalAlign: "top" },
  text: { fontFamily: hz.fontBody, fontSize: 12.5, color: hz.ink },
});
export const num = s => ({ ...s.td, textAlign: "right", whiteSpace: "nowrap" });

// The kinds of booking on a carrier's contracts (D2) and their colours, the same in Carrier count and the customer hover card.
export const KIND_COLOR = { steered: hz => hz.good, unsteered: hz => hz.chartCategorical?.[1] || "#d95926", spot: hz => hz.available, own: hz => hz.chartCategorical?.[0] || "#3987e5" };
export const KIND_LABEL = { steered: "Steered", unsteered: "Unsteered", spot: "Spot", own: "Customer own" };

export const fmtUsd = v => `$${Math.abs(Math.round(v)).toLocaleString("en-US")}`;
export const signedUsd = v => (v > 0 ? `+${fmtUsd(v)}` : v < 0 ? `−${fmtUsd(v)}` : "$0");
export const fmtDay = d => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "—");
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Fetches one view for the Dashboard's dates, carriers and the tab's lane; tells the tab the lanes the dates hold.
export function useSteeringView(fetcher, { rangeStart, rangeEnd, carriers, lane, onLanes }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [nonce, setNonce] = useState(0);
  const carrierKey = carriers ? [...carriers].sort().join(",") : "";
  useEffect(() => {
    let live = true;
    setData(null); setError("");
    fetcher({ from: rangeStart, to: rangeEnd, ...(carrierKey && { carrier: carrierKey }), ...(lane && { lane }) })
      .then(d => { if (live) { setData(d); onLanes?.(d.lanes || []); } })
      .catch(e => { if (live) setError(e.message || "The view couldn't be loaded"); });
    return () => { live = false; };
    // onLanes is the tab's setter, fetcher a module function: neither changes the answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeStart, rangeEnd, carrierKey, lane, nonce]);
  return { data, error, reload: () => setNonce(n => n + 1) };
}

export function Tag({ hz, color, children, testId }) {
  return <span data-testid={testId} style={{ fontFamily: hz.fontMono, fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 4, whiteSpace: "nowrap",
    color, background: `${color}22`, letterSpacing: ".03em" }}>{children}</span>;
}

// The reasons given, listed (never counted, S9).
export function Reasons({ hz, reasons }) {
  if (!reasons?.length) return <span style={{ fontFamily: hz.fontBody, fontSize: 12, color: hz.inkMuted }}>No reason given</span>;
  return (
    <span style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
      {reasons.map(r => (
        <span key={r} style={{ fontFamily: hz.fontBody, fontSize: 11.5, color: hz.ink, background: hz.tint, border: `1px solid ${hz.border}`, borderRadius: 999, padding: "1px 8px" }}>{r}</span>
      ))}
    </span>
  );
}

export function Kpi({ hz, value, label, color, testId }) {
  return (
    <div data-testid={testId} style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 150, flex: "1 1 170px" }}>
      <span style={{ fontFamily: hz.fontMono, fontSize: 28, fontWeight: 700, lineHeight: 1.1, color: color || hz.ink }}>{value}</span>
      <span style={{ fontFamily: hz.fontBody, fontSize: 12.5, color: hz.inkMuted }}>{label}</span>
    </div>
  );
}

// A stacked bar of the four kinds (Carrier count, the customer hover card).
export function KindBar({ hz, parts, height = 12, label }) {
  const shown = parts.filter(p => p.value > 0);
  if (!shown.length) return <span style={{ fontFamily: hz.fontBody, fontSize: 12, color: hz.inkMuted }}>—</span>;
  return (
    <div role="img" aria-label={label} style={{ display: "flex", gap: 2, height, minWidth: 120 }}>
      {shown.map((p, i) => (
        <span key={p.key} title={`${KIND_LABEL[p.kind] || p.kind}: ${p.value} TEU`} style={{ flex: `${p.value} 1 0`, background: KIND_COLOR[p.kind](hz),
          borderRadius: `${i === 0 ? 3 : 0}px ${i === shown.length - 1 ? 3 : 0}px ${i === shown.length - 1 ? 3 : 0}px ${i === 0 ? 3 : 0}px` }} />
      ))}
    </div>
  );
}

export function Legend({ hz, items }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px", marginTop: 10 }}>
      {items.map(it => (
        <span key={it.label} style={{ fontFamily: hz.fontBody, fontSize: 12, color: hz.inkMuted, display: "flex", alignItems: "center", gap: 6 }}>
          <span aria-hidden="true" style={{ width: 10, height: it.line ? 2 : 10, borderRadius: 2, background: it.color, ...(it.dashed && { background: "none", borderTop: `2px dashed ${it.color}` }), opacity: it.opacity ?? 1 }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}

export function ViewState({ hz, error, loading }) {
  const s = styles(hz);
  if (error) return <div data-testid="steering-view-error" role="alert" style={{ ...s.card, ...s.text, color: hz.critical }}>{error}</div>;
  if (loading) return <div style={{ ...s.card, ...s.note }}>Loading…</div>;
  return null;
}
