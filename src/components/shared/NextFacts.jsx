import { HZ, HZ_MONO, HZ_BODY } from "../../pages/shipments/shipmentDetailTheme";
import { frameStyle, sectionLabelStyle, GlowEdge } from "../../pages/shipments/schedules/SchedulesParts";

// ─── Trade Horizon Next: frames and facts (2026-12-04, mockup 2DgaCBJh "Parties and Conditions in Next") ──────────────
// The pieces Parties & Offices and Conditions are drawn with, on top of Contracts & Schedules' (SchedulesParts.jsx): a glass
// frame with a mono section label and its actions on the right, a fact (a small mono label over its value) and a role tag.
// Every style is computed in render: HZ is swapped in place on a theme switch (shipmentDetailTheme.js).

// A section of the page. glow: the page's hero frame (one per page). right: the frame's own actions (pills).
export const NextFrame = ({ id, testId, label, right, glow = false, children, style }) => (
  <section id={id} data-testid={testId} style={{ ...frameStyle(), padding: "16px 18px", display: "flex", flexDirection: "column", gap: 12,
    scrollMarginTop: 90, ...style }}>
    {glow && <GlowEdge />}
    <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", minHeight: 26 }}>
      <span style={sectionLabelStyle()}>{label}</span>
      {right && <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>{right}</span>}
    </div>
    <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: 12 }}>{children}</div>
  </section>
);

export const factLabelStyle = () => ({ display: "block", fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em",
  textTransform: "uppercase", color: HZ.textMuted, marginBottom: 4 });

// One fact: its label, its value (children; "—" when there is none) and a line under it. Padded so a CheckMark's ring
// around it doesn't touch the text.
export const Fact = ({ id, testId, label, children, sub, mono = false, style }) => {
  const empty = children == null || children === "" || children === false;
  return (
    <div id={id} data-testid={testId} style={{ padding: "8px 10px", minWidth: 0, scrollMarginTop: 90, ...style }}>
      <span style={factLabelStyle()}>{label}</span>
      <div style={{ fontFamily: mono && !empty ? HZ_MONO : HZ_BODY, fontSize: 13.5, fontWeight: empty ? 500 : 600, color: empty ? HZ.textFaint : HZ.text,
        overflowWrap: "anywhere", lineHeight: 1.4 }}>{empty ? "—" : children}</div>
      {sub && <div style={{ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted, marginTop: 3, lineHeight: 1.45 }}>{sub}</div>}
    </div>
  );
};

// A category in a small rectangle (EMO, IMO, CENTRAL…); states keep the round DotPill.
export const RoleTag = ({ color, children, testId }) => (
  <span data-testid={testId} style={{ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase",
    padding: "1px 7px", borderRadius: 5, whiteSpace: "nowrap", color, background: `color-mix(in srgb, ${color} 12%, transparent)`,
    border: `1px solid color-mix(in srgb, ${color} 40%, transparent)` }}>{children}</span>
);

// The light source at the top of a Next page, for the hero frame to glow against.
export const GroundWash = () => (
  <div aria-hidden style={{ position: "absolute", left: -36, right: -36, top: -22, height: 380, background: HZ.ground, pointerEvents: "none", zIndex: 0 }} />
);

// A grid of facts in cols equal columns.
export const factGridStyle = (cols = 3) => ({ display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: "4px 14px" });
