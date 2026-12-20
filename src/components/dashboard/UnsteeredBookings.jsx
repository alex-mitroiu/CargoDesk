import { api } from "../../api";
import { styles, num, signedUsd, plural, useSteeringView, Reasons, Kpi, ViewState } from "./steeringViewParts";

// Dashboard → Steering → Unsteered bookings (D4, phase 3 of TKT-DSWSBQ, §8.73; mockup 5HKaMydV): the shipments booked from the
// contract search after "Don't use the steering", by contract. They count against no space configuration (D1): the
// configuration's steered use shows beside the unsteered TEU. Figures from GET /api/reports/steering/unsteered.
export default function UnsteeredBookings({ hz, rangeStart, rangeEnd, carriers, lane, onLanes }) {
  const { data, error } = useSteeringView(api.reports.steeringUnsteered, { rangeStart, rangeEnd, carriers, lane, onLanes });
  const s = styles(hz);
  if (error || !data) return <ViewState hz={hz} error={error} loading={!data} />;
  const where = lane ? ` on ${lane}` : "";
  if (!data.shipments) {
    return <div data-testid="unsteered-empty" style={{ ...s.card, ...s.note }}>No shipment sailing in these dates{where} was booked without the steering.</div>;
  }
  const vsColor = v => (v > 0 ? hz.warning : v < 0 ? hz.good : hz.inkMuted);
  return (
    <div data-testid="unsteered-bookings" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <section aria-label="Unsteered bookings" style={s.card}>
        <div style={s.head}><h3 style={s.h3}>Unsteered bookings</h3>
          <span style={s.note}>Shipments sailing in these dates{where}, booked from the contract search after “Don’t use the steering”</span></div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 20, marginBottom: 12 }}>
          <Kpi hz={hz} testId="unsteered-kpi-shipments" value={data.shipments} label={data.shipments === 1 ? "shipment" : "shipments"} />
          <Kpi hz={hz} testId="unsteered-kpi-teu" value={data.teu} label={`TEU, ${data.teuPct ?? 0} % of the ${data.allTeu} TEU sailing${lane ? " on the lane" : ""}`} />
          <Kpi hz={hz} testId="unsteered-kpi-vs" value={data.priced ? signedUsd(data.vsUsd) : "—"} color={data.priced ? vsColor(data.vsUsd) : hz.inkMuted}
            label={`buy against the steering’s pick, same containers${data.unpriced ? ` (${plural(data.unpriced, "shipment")} not priced)` : ""}`} />
        </div>
        <p style={s.note}>Counted against no space configuration, even on a contract the steering uses: a configuration’s figures hold its steered bookings only, and the unsteered TEU on the same contract show here, beside them.</p>
      </section>
      <section aria-label="By contract" style={{ ...s.card, overflowX: "auto" }}>
        <div style={s.head}><h3 style={s.h3}>By contract</h3></div>
        <table data-testid="unsteered-table" style={{ width: "100%", minWidth: 940, borderCollapse: "collapse" }}>
          <thead><tr>
            <th style={s.th}>Carrier</th><th style={s.th}>Contract</th><th style={s.th}>On the steering</th><th style={s.th}>Its space configuration (steered only)</th>
            <th style={{ ...s.th, textAlign: "right" }}>Shipments</th><th style={{ ...s.th, textAlign: "right" }}>TEU</th><th style={s.th}>Reasons</th>
            <th style={{ ...s.th, textAlign: "right" }}>Buy vs the pick</th>
          </tr></thead>
          <tbody>{data.rows.map(r => (
            <tr key={r.key} data-testid={`unsteered-row-${r.contractNumber}`}>
              <td style={s.td}>{r.carrierCode || "—"}</td>
              <td style={{ ...s.td, whiteSpace: "nowrap" }}>{r.contractNumber}</td>
              <td style={s.td}>{r.rank != null ? `#${r.rank}` : <span style={{ fontFamily: hz.fontBody, color: hz.inkMuted }}>not on it</span>}</td>
              <td style={{ ...s.td, fontFamily: hz.fontBody }}>
                {r.configs.length ? r.configs.map(c => (
                  <div key={c.id}><span style={{ fontFamily: hz.fontMono }}>{c.id}</span>: {c.confirmedTEU + c.pendingTEU} of {c.space} TEU used · <b>+{r.teu} unsteered beside it</b></div>
                )) : <span style={{ color: hz.inkMuted }}>none</span>}
              </td>
              <td style={num(s)}>{r.shipments}</td>
              <td style={num(s)}>{r.teu}</td>
              <td style={{ ...s.td, minWidth: 200 }}><Reasons hz={hz} reasons={r.reasons} /></td>
              <td style={{ ...num(s), color: r.priced ? vsColor(r.vsUsd) : hz.inkMuted }} title={r.unpriced ? `${plural(r.unpriced, "shipment")} couldn't be priced on both contracts` : undefined}>
                {r.priced ? signedUsd(r.vsUsd) : "—"}
              </td>
            </tr>
          ))}</tbody>
        </table>
        <p style={{ ...s.note, marginTop: 10 }}>The reasons are listed as given, not counted. Buy vs the pick: what the booked contract charges for the shipments’ own containers against the steering’s pick when they were booked, in USD; green is cheaper.</p>
      </section>
    </div>
  );
}
