import { useCallback, useEffect, useState } from "react";
import SteeringReport from "./SteeringReport";
import UnsteeredBookings from "./UnsteeredBookings";
import CustomerPerformance from "./CustomerPerformance";
import CarrierCount from "./CarrierCount";

// Dashboard → Steering (phase 3 of TKT-DSWSBQ, story TKT-9EH01S, §8.73; mockup https://claude.ai/artifact/5HKaMydVHNEYuwn7ULqEJK):
// four views behind a pill nav, on the Dashboard's dates and carrier filter with one lane picker for all four: the steering
// report (Story 4 TKT-Q2E7WN, each shipment's reason listed, S9), Unsteered bookings (D4), Customer performance (D5, D6) and
// Carrier count (D2). The view picked is remembered for the session.
export const STEERING_VIEWS = [
  { key: "steering", label: "Steering" },
  { key: "unsteered", label: "Unsteered bookings" },
  { key: "customers", label: "Customer performance" },
  { key: "carriers", label: "Carrier count" },
];
const VIEW_KEY = "cd_dashboard_steering_view";
const firstView = () => {
  try { const v = sessionStorage.getItem(VIEW_KEY); return STEERING_VIEWS.some(x => x.key === v) ? v : "steering"; } catch { return "steering"; }
};

export default function SteeringViews({ hz, rangeStart, rangeEnd, carriers = null, canEditThresholds = false }) {
  const [view, setView] = useState(firstView);
  const [lane, setLane] = useState("");
  const [lanes, setLanes] = useState([]);
  const carrierKey = carriers ? [...carriers].sort().join(",") : "";
  // New dates or carriers: the lanes come again from the next answer.
  useEffect(() => { setLanes([]); }, [rangeStart, rangeEnd, carrierKey]);
  const onLanes = useCallback(list => setLanes(prev => [...new Set([...prev, ...list])].sort()), []);
  const pick = key => { setView(key); try { sessionStorage.setItem(VIEW_KEY, key); } catch { /* private mode */ } };
  const common = { hz, rangeStart, rangeEnd, carriers, lane, onLanes };
  const pill = active => ({ fontFamily: hz.fontBody, fontSize: 13, fontWeight: 600, padding: "6px 14px", borderRadius: 999, cursor: "pointer",
    border: `1px solid ${active ? hz.gradCyan[0] : hz.border}`, background: active ? `${hz.gradCyan[0]}22` : "transparent", color: active ? hz.ink : hz.inkMuted });
  const options = [...new Set([...(lane ? [lane] : []), ...lanes])];
  return (
    <div data-testid="steering-views" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <nav aria-label="Steering views" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {STEERING_VIEWS.map(v => (
            <button key={v.key} type="button" data-testid={`steering-view-${v.key}`} aria-current={view === v.key ? "page" : undefined} onClick={() => pick(v.key)} style={pill(view === v.key)}>{v.label}</button>
          ))}
        </nav>
        <label htmlFor="steering-lane" style={{ display: "flex", alignItems: "center", gap: 8, marginLeft: "auto", fontFamily: hz.fontBody, fontSize: 12.5, color: hz.inkMuted }}>
          Trade lane
          <select id="steering-lane" data-testid="steering-lane" value={lane} onChange={e => setLane(e.target.value)}
            style={{ background: hz.surfaceStrong, color: hz.ink, border: `1px solid ${hz.border}`, borderRadius: 7, padding: "6px 10px", fontFamily: hz.fontMono, fontSize: 12 }}>
            <option value="">All lanes</option>
            {options.map(l => <option key={l} value={l}>{l}</option>)}
          </select>
        </label>
      </div>
      {view === "steering" && <SteeringReport {...common} onLane={setLane} />}
      {view === "unsteered" && <UnsteeredBookings {...common} />}
      {view === "customers" && <CustomerPerformance {...common} canEditThresholds={canEditThresholds} />}
      {view === "carriers" && <CarrierCount {...common} />}
    </div>
  );
}
