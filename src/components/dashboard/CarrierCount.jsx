import { api } from "../../api";
import { styles, num, useSteeringView, Legend, KindBar, KIND_COLOR, Tag, ViewState } from "./steeringViewParts";

// Dashboard → Steering → Carrier count (D2; phase 3 of TKT-DSWSBQ, §8.73; mockup 5HKaMydV): every booking on the carrier's
// contracts, all types, split steered / unsteered / spot / customer own; and per contract what the carrier counts against
// the allocation (steered + unsteered) beside the configuration's Confirmed TEU. The configuration's own free space still
// counts steered bookings only (D1). Figures from GET /api/reports/steering/carriers.
export default function CarrierCount({ hz, rangeStart, rangeEnd, carriers, lane, onLanes }) {
  const { data, error } = useSteeringView(api.reports.steeringCarriers, { rangeStart, rangeEnd, carriers, lane, onLanes });
  const s = styles(hz);
  if (error || !data) return <ViewState hz={hz} error={error} loading={!data} />;
  const where = lane ? ` on ${lane}` : "";
  const stateOf = r => {
    if (r.state === "none") return <span style={{ fontFamily: hz.fontBody, color: hz.inkMuted }}>no space configuration to compare</span>;
    if (r.state === "room") return <span style={{ fontFamily: hz.fontBody, color: hz.inkMuted }}>{r.usedPct ?? 0} % used, {r.left} TEU left</span>;
    if (r.state === "overbooking") return <Tag hz={hz} color={hz.warning} testId={`carrier-state-${r.configId}`}>{r.intoOverbooking} TEU into the overbooking</Tag>;
    return <Tag hz={hz} color={hz.critical} testId={`carrier-state-${r.configId}`}>{r.pastBy} TEU past {r.overbookTEU ? "the overbooking" : "the space"}: the carrier may reject</Tag>;
  };
  return (
    <div data-testid="carrier-count" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <section aria-label="By carrier" style={{ ...s.card, overflowX: "auto" }}>
        <div style={s.head}><h3 style={s.h3}>By carrier</h3><span style={s.note}>Every booking on the carrier’s contracts, all types · TEU sailing in these dates{where}</span></div>
        {data.byCarrier.length === 0 ? <p style={s.note}>No booking sails in these dates{where}.</p> : (<>
          <table data-testid="carrier-table" style={{ width: "100%", minWidth: 760, borderCollapse: "collapse" }}>
            <thead><tr><th style={s.th}>Carrier</th><th style={{ ...s.th, textAlign: "right" }}>TEU booked</th><th style={{ ...s.th, minWidth: 220 }}>Split</th>
              {data.kinds.map(k => <th key={k.key} style={{ ...s.th, textAlign: "right" }}>{k.label}</th>)}</tr></thead>
            <tbody>{data.byCarrier.map(c => (
              <tr key={c.carrierCode} data-testid={`carrier-row-${c.carrierCode}`}>
                <td style={s.td}>{c.carrierCode || "—"}</td>
                <td style={num(s)}>{c.total}</td>
                <td style={s.td}><KindBar hz={hz} label={data.kinds.map(k => `${k.label} ${c[k.key]} TEU`).join(", ")} parts={data.kinds.map(k => ({ key: k.key, kind: k.key, value: c[k.key] }))} /></td>
                {data.kinds.map(k => <td key={k.key} style={num(s)} title={`${c[k.key]} TEU`}>{c.pct[k.key]} %</td>)}
              </tr>
            ))}</tbody>
          </table>
          <Legend hz={hz} items={data.kinds.map(k => ({ label: k.label, color: KIND_COLOR[k.key](hz) }))} />
          <p style={{ ...s.note, marginTop: 6 }}>Steered: a Central contract booked the usual way. Unsteered: from the contract search after “Don’t use the steering”. Cancelled bookings, bookings the carrier rejected and holds that went back unsent are left out.</p>
        </>)}
      </section>
      <section aria-label="By contract" style={{ ...s.card, overflowX: "auto" }}>
        <div style={s.head}><h3 style={s.h3}>By contract: what the carrier counts against your allocation</h3>
          <span style={s.note}>steered + unsteered; spot has its own space, a customer’s own contract counts on the customer’s</span></div>
        {data.byContract.length === 0 ? <p style={s.note}>No space configuration or Central booking in these dates{where}.</p> : (
          <table data-testid="carrier-contract-table" style={{ width: "100%", minWidth: 980, borderCollapse: "collapse" }}>
            <thead><tr><th style={s.th}>Contract</th><th style={s.th}>Space configuration</th><th style={{ ...s.th, textAlign: "right" }}>Confirmed TEU</th>
              <th style={{ ...s.th, textAlign: "right" }}>Steered (in your space)</th><th style={{ ...s.th, textAlign: "right" }}>Unsteered (not counted)</th>
              <th style={{ ...s.th, textAlign: "right" }}>The carrier counts</th><th style={s.th}>Against Confirmed TEU</th></tr></thead>
            <tbody>{data.byContract.map(r => (
              <tr key={`${r.configId || "none"}-${r.contractId || r.contractNumber}`} data-testid={`carrier-contract-row-${r.configId || r.contractNumber}`}>
                <td style={{ ...s.td, whiteSpace: "nowrap" }}><span style={{ color: hz.inkMuted }}>{r.carrierCode}</span> {r.contractNumber || "—"}</td>
                <td style={s.td}>{r.configIds?.length ? r.configIds.join(", ") : <span style={{ fontFamily: hz.fontBody, color: hz.inkMuted }}>none</span>}{r.configId && r.spaceBasis === "week" && <span style={{ fontFamily: hz.fontBody, color: hz.inkMuted }}> · ISO week</span>}</td>
                <td style={num(s)}>{r.space == null ? "—" : <>{r.space}{r.overbookTEU > 0 && <span style={{ fontFamily: hz.fontBody, color: hz.inkMuted }}> +{r.overbookTEU} overbooking</span>}</>}</td>
                <td style={num(s)}>{r.steered}{r.outside > 0 && <div data-testid={`carrier-outside-${r.configId || r.contractNumber}`} style={{ fontFamily: hz.fontBody, fontSize: 11.5, color: hz.inkMuted }}
                  title="Central bookings on this contract on none of its space configurations (a skipped space): the carrier counts them too">+{r.outside} outside your space</div>}</td>
                <td style={num(s)}>{r.unsteered}</td>
                <td style={{ ...num(s), fontWeight: 700 }}>{r.counts}</td>
                <td style={s.td}>{stateOf(r)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
        <p style={{ ...s.note, marginTop: 10 }}>One row per contract: its space configurations in these dates added up. When the carrier’s count passes the Confirmed TEU, a booking may be rejected although your space still shows room. Space held for a period counts its whole period, by ISO week the weeks in these dates; the steered figures are the configuration’s own (confirmed and pending).</p>
      </section>
    </div>
  );
}
