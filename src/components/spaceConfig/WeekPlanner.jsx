import { HZ, HZ_MONO } from "../../pages/shipments/shipmentDetailTheme";
import { pillBtnStyle } from "../../pages/shipments/schedules/SchedulesParts";
import { isoWeekNumber } from "../../utils/isoWeek";
import { segStyle, segBtnStyle, noteStyle, inputStyle } from "./scfStyles";

// The ISO-week planner (TKT-PH7H6Y, answers 8 and 11): the Confirmed TEU read for the whole period, spread evenly over its
// ISO weeks to start with (whole TEU, the remainder to the first weeks), or as the same figure every week; any week can then
// be changed, as long as the weeks add up to no more than the confirmed TEU plus the overbooking. A week only partly in the
// period gets a full share. plan = lib/space-plan.js weekPlan (src/utils/spacePlan.js).
const DAY = 864e5;
const fmt = ms => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const at = s => Date.parse(`${s}T00:00:00Z`);

export default function WeekPlanner({ from, to, reading, onReading, plan, weeks, onWeeks }) {
  const p = plan, scale = Math.max(p.cap, p.total, 1), pc = v => `${(Math.max(0, v) / scale) * 100}%`;
  const year = from ? Number(from.slice(0, 4)) : null;
  const part = p.mondays.filter(m => at(m) < at(from) || at(m) + 6 * DAY > at(to));
  const msg = p.over ? `${p.total - p.cap} TEU too many: take them off a week to create the configuration`
    : p.total < p.confirmed ? `${p.confirmed - p.total} of the confirmed TEU in no week yet`
    : p.total > p.confirmed ? `${p.total - p.confirmed} of them in the overbooking` : "";
  return (
    <div data-testid="scf-weeks" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={noteStyle()}>Confirmed TEU is</span>
        <div role="group" aria-label="Confirmed TEU is" style={segStyle()}>
          <button type="button" aria-pressed={reading === "period"} data-testid="scf-reading-period" onClick={() => onReading("period")} style={segBtnStyle(reading === "period")}>For the whole period</button>
          <button type="button" aria-pressed={reading === "week"} data-testid="scf-reading-week" onClick={() => onReading("week")} style={segBtnStyle(reading === "week")}>For each week</button>
        </div>
        <span style={noteStyle()}>{reading === "period" ? `spread evenly over the ${p.mondays.length} weeks to start with` : `${p.shares[0] ?? 0} in every week to start with`}; change any week below</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(118px, 1fr))", gap: 8 }}>
        {p.mondays.map((m, i) => {
          const isPart = part.includes(m), typed = weeks[m] != null && String(weeks[m]).trim() !== "";
          const moved = typed && Number(weeks[m]) !== p.shares[i];
          const lo = Math.max(at(m), at(from)), hi = Math.min(at(m) + 6 * DAY, at(to)), y = new Date(at(m) + 3 * DAY).getUTCFullYear();
          return (
            <label key={m} data-testid={`scf-week-${m}`} style={{ display: "flex", flexDirection: "column", gap: 4, padding: "8px 9px", borderRadius: 10,
              border: `1px ${isPart ? "dashed" : "solid"} ${moved ? `color-mix(in srgb, ${HZ.cyan} 55%, ${HZ.border})` : HZ.border}`, background: HZ.tint }}>
              <span style={{ fontFamily: HZ_MONO, fontSize: 11, fontWeight: 700, color: HZ.text }}>W{isoWeekNumber(m)}{y !== year ? ` ${y}` : ""}</span>
              <span style={noteStyle()}>{fmt(lo)}–{fmt(hi)}{isPart ? " · part" : ""}</span>
              <input type="number" min={0} step={1} aria-label={`TEU in week ${isoWeekNumber(m)}`} value={typed ? weeks[m] : p.planned[m] ?? 0}
                onChange={e => onWeeks({ ...weeks, [m]: e.target.value })} style={{ ...inputStyle({ mono: true }), height: 32 }} />
              <span style={noteStyle(moved ? "warn" : "")}>{moved ? `was ${p.shares[i]}` : "even share"}</span>
            </label>
          );
        })}
      </div>
      <div role="img" aria-label={`Planned ${p.total} of ${p.cap} TEU: ${p.confirmed} confirmed${p.overbook ? ` and ${p.overbook} overbooking` : ""}`}
        style={{ position: "relative", height: 10, borderRadius: 999, background: HZ.tint, border: `1px solid ${HZ.border}`, overflow: "hidden" }}>
        {p.overbook > 0 && <span style={{ position: "absolute", top: 0, bottom: 0, left: pc(p.confirmed), width: pc(p.overbook), background: `repeating-linear-gradient(45deg, ${HZ.warnBg}, ${HZ.warnBg} 4px, transparent 4px, transparent 8px)` }} />}
        <span style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: pc(Math.min(p.total, p.confirmed)), background: HZ.cyan }} />
        <span style={{ position: "absolute", top: 0, bottom: 0, left: pc(p.confirmed), width: pc(Math.max(0, Math.min(p.total, p.cap) - p.confirmed)), background: HZ.warn }} />
        <span style={{ position: "absolute", top: 0, bottom: 0, left: pc(p.cap), width: pc(Math.max(0, p.total - p.cap)), background: HZ.crit }} />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span data-testid="scf-weeks-total" style={noteStyle(p.over ? "bad" : p.total < p.confirmed ? "warn" : "")}>
          Planned <b>{p.total}</b> of {p.cap} TEU ({p.confirmed} confirmed{p.overbook ? ` + ${p.overbook} overbooking` : ""}) over {p.mondays.length} ISO week{p.mondays.length === 1 ? "" : "s"}
          {msg ? ` · ${msg}` : ""}{part.length ? ` · ${part.map(m => `W${isoWeekNumber(m)}`).join(" and ")} only partly in the period, a full share` : ""}. A new Confirmed TEU or new dates spread it again.
        </span>
        {p.edited && <button type="button" data-testid="scf-respread" onClick={() => onWeeks({})} style={{ ...pillBtnStyle(), padding: "4px 11px", fontSize: 11.5 }}>
          {reading === "period" ? "Spread evenly again" : "Same every week again"}</button>}
      </div>
    </div>
  );
}
