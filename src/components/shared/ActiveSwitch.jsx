import { HZ, HZ_BODY, HZ_MONO } from "../../pages/shipments/shipmentDetailTheme";
import { fmtDate } from "../../pages/shipments/schedules/SchedulesParts";

// Master Data codes switched on and off instead of deleted (2026-12-21; mockup https://claude.ai/artifact/4G5XHgZjz6m9hqnaP4c5tS,
// the five points decided): the Active switch on each row and in a code's dialog, and the All · Active · Inactive filter. Used by
// Reason Codes and Charge Codes (Trade Horizon Next).

// The switch. since: when it was switched off (retiredAt); locked: can't be switched off (Other on Charge Codes), with lockedText.
export function ActiveSwitch({ active, since = "", locked = false, lockedText = "Always on", disabled = false, onChange, testId, label = "Active" }) {
  const off = !active, still = locked || disabled;
  return (
    <button type="button" role="switch" aria-checked={!!active} aria-label={label} data-testid={testId} aria-disabled={still || undefined}
      title={locked ? lockedText : undefined} onClick={() => { if (!still) onChange?.(!active); }}
      style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "none", border: 0, padding: "2px 0", margin: 0, textAlign: "left",
        cursor: still ? "not-allowed" : "pointer", color: HZ.text, fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600 }}>
      <span aria-hidden="true" style={{ position: "relative", width: 36, height: 20, borderRadius: 999, flexShrink: 0, opacity: locked ? 0.7 : 1,
        background: active ? HZ.gradCyan : HZ.borderStrong, boxShadow: active ? `0 0 10px -2px ${HZ.glow}` : "none", transition: "background .15s" }}>
        <span style={{ position: "absolute", top: 2, left: active ? 18 : 2, width: 16, height: 16, borderRadius: "50%", transition: "left .15s",
          background: active ? "#fff" : HZ.surfaceSolid, boxShadow: "0 1px 3px rgba(0,0,0,.35)" }} />
      </span>
      <span>
        {active ? "Active" : "Inactive"}
        {off && since ? <small style={{ display: "block", fontFamily: HZ_MONO, fontSize: 10.5, fontWeight: 500, color: HZ.textMuted }}>since {fmtDate(since)}</small> : null}
        {locked ? <small style={{ display: "block", fontFamily: HZ_MONO, fontSize: 10.5, fontWeight: 500, color: HZ.textMuted }}>{lockedText}</small> : null}
      </span>
    </button>
  );
}

// All · Active · Inactive, with the counts. value: "all" | "active" | "inactive".
export function ActiveFilter({ value, onChange, rows = [], testId = "active-filter" }) {
  const on = rows.filter(r => r.active !== false).length;
  const items = [["all", "All", rows.length], ["active", "Active", on], ["inactive", "Inactive", rows.length - on]];
  const btn = sel => ({ fontFamily: HZ_BODY, fontSize: 12.5, fontWeight: 600, border: 0, borderRadius: 999, padding: "6px 14px", cursor: "pointer",
    color: sel ? HZ.text : HZ.textMuted, background: sel ? `linear-gradient(180deg, ${HZ.cyanBg}, transparent)` : "none",
    boxShadow: sel ? `inset 0 0 0 1px color-mix(in srgb, ${HZ.cyan} 40%, transparent)` : "none" });
  return (
    <nav aria-label="Show" data-testid={testId} style={{ display: "inline-flex", gap: 2, padding: 4, border: `1px solid ${HZ.border}`, borderRadius: 999, background: HZ.surfaceSolid }}>
      {items.map(([k, l, n]) => (
        <button key={k} type="button" data-testid={`${testId}-${k}`} aria-pressed={value === k} style={btn(value === k)} onClick={() => onChange(k)}>
          {l}<span style={{ fontFamily: HZ_MONO, fontSize: 11, fontWeight: 600, color: HZ.textMuted, marginLeft: 5 }}>{n}</span>
        </button>
      ))}
    </nav>
  );
}

// The rows the filter shows.
export const byActive = (rows, value) => rows.filter(r => value === "all" || (value === "active" ? r.active !== false : r.active === false));
