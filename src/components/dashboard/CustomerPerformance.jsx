import { useRef, useState } from "react";
import { api } from "../../api";
import { styles, num, plural, useSteeringView, Reasons, Legend, KindBar, KIND_LABEL, KIND_COLOR, Tag, ViewState } from "./steeringViewParts";

// Dashboard → Steering → Customer performance (D5, D6; phase 3 of TKT-DSWSBQ, §8.73; mockup 5HKaMydV): per principal, the
// space held for them (their own space configurations) against what they used, their bookings, how they followed the
// steering and the weekly plan; vertical bars of held against used, a 6-week trend, and on hover or focus the contracts their
// TEU went on. Amber: under the low-use threshold, or over the cancelled one (D6, app settings; admins and trade managers
// change them here). Figures from GET /api/reports/steering/customers.
const CHART_MAX = 8; // customers drawn in the charts (the table lists everyone)

function HeldUsedBars({ hz, rows, threshold, onHover, onLeave }) {
  const W = 900, H = 268, x0 = 52, y0 = 40, ph = 196, base = y0 + ph;
  const max = Math.max(10, ...rows.map(r => Math.max(r.held, r.used + r.pending)));
  const step = max > 200 ? 100 : max > 100 ? 50 : max > 40 ? 20 : 10, topV = Math.ceil(max / step) * step, Y = v => base - (v / topV) * ph;
  const gw = (W - x0 - 12) / rows.length, bw = Math.min(76, gw - 24), uw = Math.max(10, Math.round(bw / 3));
  const ticks = []; for (let v = 0; v <= topV; v += step) ticks.push(v);
  const t = (x, y, txt, o = {}) => <text x={x} y={y} textAnchor={o.a || "start"} style={{ font: `${o.w || 400} ${o.s || 11.5}px ${hz.fontBody}`, fill: o.c || hz.inkMuted }}>{txt}</text>;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img"
      aria-label={`Space held and used per customer: ${rows.map(r => `${r.name} ${r.used} of ${r.held} TEU`).join(", ")}`}>
      {ticks.map(v => <g key={v}><line x1={x0} x2={W - 12} y1={Y(v)} y2={Y(v)} style={{ stroke: hz.borderSoft }} />{t(x0 - 8, Y(v) + 4, v, { a: "end" })}</g>)}
      {t(x0 - 8, 22, "TEU", { a: "end" })}
      {rows.map((r, i) => {
        const cx = x0 + gw * i + gw / 2, low = r.usePct != null && r.usePct < threshold, topY = Math.min(Y(r.held), Y(r.used + r.pending));
        const name = r.name.length > 22 ? `${r.name.slice(0, 21)}…` : r.name;
        return (
          <g key={r.key} data-testid={`customer-bar-${r.key}`} tabIndex={0} aria-label={`${r.name}: ${r.used} of ${r.held} TEU used, ${r.usePct} %. Focus for the contracts their TEU went on.`}
            onMouseEnter={e => onHover(r, e)} onMouseMove={e => onHover(r, e)} onMouseLeave={onLeave} onFocus={e => onHover(r, e)} onBlur={onLeave} style={{ outline: "none", cursor: "default" }}>
            <rect x={cx - gw / 2 + 2} y={y0 - 24} width={gw - 4} height={base - y0 + 48} style={{ fill: "transparent" }} />
            <rect x={cx - bw / 2} y={Y(r.held)} width={bw} height={base - Y(r.held)} rx={4} style={{ fill: hz.restFill }} />
            <line x1={cx - bw / 2 - 6} x2={cx + bw / 2 + 6} y1={Y(r.held * threshold / 100)} y2={Y(r.held * threshold / 100)} style={{ stroke: hz.warning, strokeWidth: 1.5, strokeDasharray: "4 3" }} />
            {r.used > 0 && <rect x={cx - uw / 2} y={Y(r.used)} width={uw} height={base - Y(r.used)} rx={3} style={{ fill: hz.gradCyan[0] }} />}
            {r.pending > 0 && <rect x={cx - uw / 2} y={Y(r.used + r.pending)} width={uw} height={Y(r.used) - Y(r.used + r.pending)} style={{ fill: hz.gradCyan[0], fillOpacity: 0.35 }} />}
            {t(cx, topY - 9, `${r.used} of ${r.held} · ${r.usePct} %`, { a: "middle", c: low ? hz.warning : hz.ink, w: 700, s: 12.5 })}
            {t(cx, base + 20, name, { a: "middle", c: hz.ink, s: 12 })}
          </g>
        );
      })}
    </svg>
  );
}

function Trend({ hz, rows, weeks, threshold }) {
  const all = rows.flatMap(r => r.trend.flatMap(w => [w.held, w.used]));
  const topV = Math.max(5, Math.ceil(Math.max(0, ...all) / 5) * 5), W = 430, H = 196, x0 = 30, y0 = 40, ph = 112, base = y0 + ph;
  const Y = v => base - (v / topV) * ph, gw = (W - x0 - 8) / Math.max(1, weeks.length);
  const t = (x, y, txt, o = {}) => <text x={x} y={y} textAnchor={o.a || "start"} style={{ font: `${o.w || 400} ${o.s || 11}px ${hz.fontBody}`, fill: o.c || hz.inkMuted }}>{txt}</text>;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 12 }}>
      {rows.map(r => {
        const held = r.trend.reduce((n, w) => n + w.held, 0), used = r.trend.reduce((n, w) => n + w.used, 0), use = held ? Math.round((used / held) * 100) : null;
        return (
          <div key={r.key} data-testid={`customer-trend-${r.key}`} style={{ border: `1px solid ${hz.borderSoft}`, borderRadius: 12, padding: "6px 8px", background: hz.tint }}>
            <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img"
              aria-label={`${r.name}: TEU used per week against the space held, ${weeks[0]?.week} to ${weeks[weeks.length - 1]?.week}`}>
              {t(4, 18, r.name.length > 30 ? `${r.name.slice(0, 29)}…` : r.name, { c: hz.ink, w: 700, s: 13 })}
              {t(W - 6, 18, held ? `${used} of ${held} TEU · ${use} %` : `${used} TEU used · no space held`, { a: "end", c: use != null && use < threshold ? hz.warning : hz.inkMuted, w: 600, s: 12 })}
              {[0, topV / 2, topV].map(v => <g key={v}><line x1={x0} x2={W - 8} y1={Y(v)} y2={Y(v)} style={{ stroke: hz.borderSoft }} />{t(x0 - 6, Y(v) + 4, Math.round(v), { a: "end", s: 10.5 })}</g>)}
              {weeks.map((w, i) => {
                const cx = x0 + gw * i + gw / 2, h = r.trend[i]?.held || 0, u = r.trend[i]?.used || 0;
                return (
                  <g key={w.monday}>
                    {h > 0 && <><rect x={cx - 17} y={Y(h)} width={34} height={base - Y(h)} rx={3} style={{ fill: hz.restFill }}><title>{`${w.week}: ${h} TEU held`}</title></rect>
                      <line x1={cx - 20} x2={cx + 20} y1={Y(h * threshold / 100)} y2={Y(h * threshold / 100)} style={{ stroke: hz.warning, strokeWidth: 1.25, strokeDasharray: "3 3" }} /></>}
                    {u > 0 && <rect x={cx - 7} y={Y(u)} width={14} height={base - Y(u)} rx={2} style={{ fill: hz.gradCyan[0] }}><title>{`${w.week} (${w.label}): ${u} TEU used${h ? ` of ${h} held` : ""}`}</title></rect>}
                    {t(cx, base + 15, w.week, { a: "middle", c: hz.ink })}
                    {t(cx, base + 28, w.label, { a: "middle", s: 10 })}
                  </g>
                );
              })}
            </svg>
          </div>
        );
      })}
    </div>
  );
}

function SplitCard({ hz, row }) {
  const s = styles(hz);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <b style={{ ...s.text, fontSize: 13 }}>{row.name}</b>
      <span style={s.note}>{row.held ? <>Held {row.held} TEU · used {row.used}{row.pending ? ` · pending ${row.pending}` : ""} · <b style={{ color: row.lowUse ? hz.warning : hz.ink }}>{row.usePct} %</b></> : "No space of their own"} · {row.teu} TEU booked in all, by contract:</span>
      <KindBar hz={hz} height={8} label={row.split.map(p => `${p.contractNumber} ${p.teu} TEU`).join(", ")} parts={row.split.map((p, i) => ({ key: `${p.kind}-${i}`, kind: p.kind, value: p.teu }))} />
      <table style={{ borderCollapse: "collapse" }}><tbody>{row.split.map((p, i) => (
        <tr key={`${p.kind}-${p.carrierCode}-${p.contractNumber}-${i}`}>
          <td style={{ ...s.td, padding: "4px 6px 4px 0" }}><span style={{ color: hz.inkMuted }}>{p.carrierCode}</span> <b>{p.contractNumber}</b>{p.inTheirSpace && <div style={{ ...s.note, fontSize: 11.5 }}>in their space {p.inTheirSpace}</div>}</td>
          <td style={{ ...num(s), padding: "4px 6px" }}>{p.teu} TEU</td>
          <td style={{ ...num(s), padding: "4px 6px" }}><b>{p.pct} %</b></td>
          <td style={{ ...s.td, padding: "4px 0 4px 6px" }}><Tag hz={hz} color={KIND_COLOR[p.kind](hz)}>{KIND_LABEL[p.kind]}</Tag></td>
        </tr>
      ))}</tbody></table>
    </div>
  );
}

function Thresholds({ hz, thresholds, canEdit, onSaved }) {
  const s = styles(hz);
  const [open, setOpen] = useState(false);
  const [low, setLow] = useState(String(thresholds.lowUsePct));
  const [canc, setCanc] = useState(String(thresholds.cancelPct));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const input = { width: 64, background: hz.surfaceStrong, color: hz.ink, border: `1px solid ${hz.border}`, borderRadius: 7, padding: "5px 8px", fontFamily: hz.fontMono, fontSize: 12.5 };
  const btn = primary => ({ fontFamily: hz.fontBody, fontSize: 12.5, fontWeight: 600, borderRadius: 7, padding: "5px 12px", cursor: "pointer",
    border: `1px solid ${primary ? hz.gradCyan[0] : hz.border}`, background: primary ? hz.gradCyan[0] : "transparent", color: primary ? hz.chipText : hz.ink });
  const save = async () => {
    setSaving(true); setError("");
    try { await api.reports.saveSteeringThresholds({ lowUsePct: low, cancelPct: canc }); setOpen(false); onSaved(); }
    catch (e) { setError(e.message || "The thresholds couldn't be saved"); }
    finally { setSaving(false); }
  };
  if (!open) return (
    <span style={{ ...s.note, display: "inline-flex", alignItems: "center", gap: 10 }} data-testid="customer-thresholds">
      Amber: under {thresholds.lowUsePct} % of the space held used, or over {thresholds.cancelPct} % of the shipments cancelled
      {canEdit && <button type="button" data-testid="customer-thresholds-change" onClick={() => { setLow(String(thresholds.lowUsePct)); setCanc(String(thresholds.cancelPct)); setOpen(true); }} style={btn(false)}>Change</button>}
    </span>
  );
  return (
    <span style={{ ...s.note, display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
      <label htmlFor="customer-threshold-low">Amber under</label>
      <input id="customer-threshold-low" data-testid="customer-threshold-low" inputMode="decimal" value={low} onChange={e => setLow(e.target.value)} style={input} /> <span>% used, or over</span>
      <input id="customer-threshold-cancel" aria-label="Cancelled threshold, %" data-testid="customer-threshold-cancel" inputMode="decimal" value={canc} onChange={e => setCanc(e.target.value)} style={input} /> <span>% cancelled</span>
      <button type="button" data-testid="customer-thresholds-save" onClick={save} disabled={saving} style={btn(true)}>{saving ? "Saving…" : "Save"}</button>
      <button type="button" onClick={() => { setOpen(false); setError(""); }} style={btn(false)}>Cancel</button>
      {error && <span role="alert" style={{ color: hz.critical, width: "100%" }}>{error}</span>}
    </span>
  );
}

export default function CustomerPerformance({ hz, rangeStart, rangeEnd, carriers, lane, onLanes, canEditThresholds = false }) {
  const { data, error, reload } = useSteeringView(api.reports.steeringCustomers, { rangeStart, rangeEnd, carriers, lane, onLanes });
  const [hover, setHover] = useState(null);
  const boxRef = useRef(null);
  const s0 = styles(hz);
  // Ten columns: the headings wrap so the table fits the card at a laptop's width.
  const s = { ...s0, th: { ...s0.th, whiteSpace: "normal", verticalAlign: "bottom" } };
  if (error || !data) return <ViewState hz={hz} error={error} loading={!data} />;
  const th = data.thresholds;
  const charted = data.rows.filter(r => r.held > 0).slice(0, CHART_MAX);
  const more = data.rows.filter(r => r.held > 0).length - charted.length;
  const place = (row, e) => {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box) return setHover({ row, x: 16, y: 40 });
    const target = e.currentTarget.getBoundingClientRect();
    const x = e.clientX ? e.clientX - box.left + 16 : target.left - box.left + target.width / 2;
    const y = e.clientY ? e.clientY - box.top + 16 : target.top - box.top + 40;
    setHover({ row, x: Math.max(8, Math.min(x, box.width - 410)), y });
  };
  const weeksText = data.weeks.length ? `${data.weeks[0].week}–${data.weeks[data.weeks.length - 1].week}, the 6 weeks to the first week of these dates` : "";
  return (
    <div data-testid="customer-performance" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {charted.length > 0 && (<>
        <section aria-label="Space held and used, per customer" ref={boxRef} style={{ ...s.card, position: "relative" }}>
          <div style={s.head}><h3 style={s.h3}>Space held and used, per customer</h3>
            <span style={s.note}>Their own space configurations in these dates{more > 0 ? ` · the ${CHART_MAX} with the most space; ${more} more in the table` : ""}</span></div>
          <HeldUsedBars hz={hz} rows={charted} threshold={th.lowUsePct} onHover={place} onLeave={() => setHover(null)} />
          <Legend hz={hz} items={[{ label: "Held for them", color: hz.restFill }, { label: "Used (confirmed)", color: hz.gradCyan[0] },
            { label: "Pending", color: hz.gradCyan[0], opacity: 0.35 }, { label: `${th.lowUsePct} % of the space held`, color: hz.warning, dashed: true, line: true }]} />
          <p style={{ ...s.note, marginTop: 6 }}>Hover or tab to a customer for the contracts their TEU went on.</p>
          {hover && (
            <div data-testid="customer-hover" role="status" style={{ position: "absolute", left: hover.x, top: hover.y, width: 400, zIndex: 5, background: hz.surfaceSolid,
              border: `1px solid ${hz.border}`, borderRadius: 12, padding: "12px 14px", boxShadow: "0 12px 28px -8px rgba(0,0,0,.35)", pointerEvents: "none" }}>
              <SplitCard hz={hz} row={hover.row} />
            </div>
          )}
        </section>
        <section aria-label="6-week trend" style={s.card}>
          <div style={s.head}><h3 style={s.h3}>6-week trend</h3><span style={s.note}>TEU per ISO week, {weeksText}; one scale for all customers</span></div>
          <Trend hz={hz} rows={charted} weeks={data.weeks} threshold={th.lowUsePct} />
        </section>
      </>)}
      <section aria-label="Customer performance" style={{ ...s.card, overflowX: "auto" }}>
        <div style={s.head}><h3 style={s.h3}>Customer performance</h3>
          <Thresholds key={`${th.lowUsePct}-${th.cancelPct}`} hz={hz} thresholds={th} canEdit={canEditThresholds} onSaved={reload} /></div>
        {data.rows.length === 0 ? <p style={s.note}>No principal has shipments or space of their own in these dates{lane ? ` on ${lane}` : ""}.</p> : (
          <table data-testid="customer-table" style={{ width: "100%", minWidth: 940, borderCollapse: "collapse" }}>
            <thead><tr>
              <th style={s.th}>Customer (principal)</th><th style={s.th}>Space held for them</th><th style={{ ...s.th, textAlign: "right" }}>Used</th>
              <th style={{ ...s.th, textAlign: "right" }}>Use</th><th style={{ ...s.th, textAlign: "right" }}>Shipments · TEU</th>
              <th style={{ ...s.th, textAlign: "right" }}>Followed the steering</th><th style={s.th}>Unsteered</th>
              <th style={{ ...s.th, textAlign: "right" }}>Cancelled</th><th style={{ ...s.th, textAlign: "right" }}>Rejected by the carrier</th><th style={s.th}>Weekly plan</th>
            </tr></thead>
            <tbody>{data.rows.map(r => (
              <tr key={r.key} data-testid={`customer-row-${r.key}`}>
                <td style={{ ...s.td, fontFamily: hz.fontBody, fontWeight: 600 }}>{r.name}</td>
                <td style={{ ...s.td, whiteSpace: "nowrap" }}>{r.held ? <>{r.held} TEU <span style={{ fontFamily: hz.fontBody, color: hz.inkMuted }}>{r.configs.length === 1 ? `${r.configs[0].id}, ${r.configs[0].spaceBasis === "week" ? "ISO week" : "period"}` : `${plural(r.configs.length, "configuration")}`}</span></>
                  : <span style={{ fontFamily: hz.fontBody, color: hz.inkMuted }}>none of their own</span>}</td>
                <td style={num(s)}>{r.held ? <>{r.used}{r.pending > 0 && <div style={{ fontFamily: hz.fontBody, fontSize: 11.5, color: hz.inkMuted }}>+{r.pending} pending</div>}</> : "—"}</td>
                <td data-testid={`customer-use-${r.key}`} style={{ ...num(s), color: r.lowUse ? hz.warning : hz.ink, fontWeight: r.lowUse ? 700 : 400 }}>{r.usePct == null ? "—" : `${r.usePct} %`}</td>
                <td style={num(s)}>{r.shipments} · {r.teu}</td>
                <td style={num(s)} title="Of their shipments on a lane with a steering line">{r.inRate ? `${r.followed} of ${r.inRate}` : "—"}</td>
                <td style={{ ...s.td, minWidth: 170 }}>{r.unsteered ? <><div style={{ whiteSpace: "nowrap", marginBottom: 4 }}>{r.unsteered} · {r.unsteeredTeu} TEU</div><Reasons hz={hz} reasons={r.reasons} /></>
                  : <span style={{ fontFamily: hz.fontBody, color: hz.inkMuted }}>none</span>}</td>
                <td data-testid={`customer-cancelled-${r.key}`} style={{ ...num(s), color: r.manyCancelled ? hz.warning : hz.ink, fontWeight: r.manyCancelled ? 700 : 400 }}>{r.cancelled}{r.cancelled ? ` (${r.cancelledPct} %)` : ""}</td>
                <td style={num(s)}>{r.rejected}</td>
                <td style={{ ...s.td, fontFamily: hz.fontBody, minWidth: 110 }}>{r.weeklyPlan ? `${r.weeklyPlan.planned} planned · ${r.weeklyPlan.booked} booked` : <span style={{ color: hz.inkMuted }}>—</span>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
        <p style={{ ...s.note, marginTop: 10 }}>Space held: the customer’s own space configurations in these dates (space held for a period counts whole, by ISO week the weeks in these dates). Followed: of their shipments on a lane with a steering line. Unsteered bookings are counted here but not against the space.</p>
      </section>
    </div>
  );
}
