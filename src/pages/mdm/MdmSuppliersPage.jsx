import { useEffect, useState } from "react";
import { api } from "../../api";
import { HZ, HZ_MONO, HZ_BODY, HZ_DISPLAY, useHorizonFonts } from "../shipments/shipmentDetailTheme";
import { GlowEdge, frameStyle, sectionLabelStyle } from "../shipments/schedules/SchedulesParts";

// ─── Master Data → Suppliers (hub, 2026-12-23, ARCHITECTURE.md §8.77) ──────────────────────────────────────────────────────
// The companies you buy from, apart from the companies you ship for (Customers): the carriers and their line agents today, more
// suppliers later (the user: "a section called suppliers under which we can see the carriers, line agents and whatever else we will
// add later"). A hub page with a card per list, like Master Data → Finance and Locations; the sidebar lists them under Suppliers too.
// Trade Horizon Next.

const Card = ({ testId, title, count, children, onClick }) => (
  <button type="button" data-testid={testId} onClick={onClick}
    style={{ ...frameStyle(), padding: "16px 18px", display: "grid", gap: 8, textAlign: "left", cursor: "pointer", color: HZ.text, fontFamily: HZ_BODY }}>
    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <b style={{ fontFamily: HZ_DISPLAY, fontSize: 16 }}>{title}</b><span style={{ flex: 1 }} />
      <span style={{ fontFamily: HZ_MONO, fontSize: 20, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{count ?? "…"}</span>
    </span>
    <span style={{ fontSize: 12.5, color: HZ.textMuted, lineHeight: 1.5 }}>{children}</span>
  </button>
);

export default function MdmSuppliersPage({ navigate, carriers = [] }) {
  useHorizonFonts();
  const [agents, setAgents] = useState(null);
  useEffect(() => { api.lineAgents.list().then(r => setAgents((r || []).filter(a => a.isActive).length)).catch(() => setAgents(0)); }, []);
  return (
    <div data-testid="suppliers-page" style={{ maxWidth: 1240, margin: "0 auto", display: "grid", gap: 16, fontFamily: HZ_BODY, color: HZ.text }}>
      <section style={{ ...frameStyle(), overflow: "hidden", padding: "20px 22px" }}>
        <GlowEdge />
        <div style={{ position: "relative" }}>
          <span style={sectionLabelStyle()}>Master Data</span>
          <h1 style={{ fontFamily: HZ_DISPLAY, fontSize: 24, margin: "4px 0 6px", letterSpacing: "-.01em" }}>Suppliers</h1>
          <p style={{ margin: 0, fontSize: 13, color: HZ.textMuted, maxWidth: 740, lineHeight: 1.5 }}>The companies you buy from: the carriers and their line agents, with more
            suppliers to come. Customers holds only the companies you ship for.</p>
        </div>
      </section>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
        <Card testId="suppliers-card-carriers" title="Carriers" count={carriers.length} onClick={() => navigate("mdm-carriers")}>
          Each carrier's codes, our account numbers per legal entity, its connection, and who covers what for it.
        </Card>
        <Card testId="suppliers-card-line-agents" title="Line Agents" count={agents} onClick={() => navigate("mdm-line-agents")}>
          The carriers' local agents: one profile per agency and carrier, with its desks and the ports and countries it covers.
        </Card>
      </div>
    </div>
  );
}
