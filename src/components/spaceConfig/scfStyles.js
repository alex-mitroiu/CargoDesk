// The space configuration form's looks, Trade Horizon Next (TKT-PH7H6Y; mockup 5HKaMydV). Every style is a function: HZ is
// swapped in place on a theme switch (shipmentDetailTheme.js), so a style read at module load would keep the old theme.
import { HZ, HZ_MONO, HZ_BODY, HZ_DISPLAY } from "../../pages/shipments/shipmentDetailTheme";

// A field: its label row (label + tags), then its body. width: px or "full".
export const fieldStyle = width => ({ display: "flex", flexDirection: "column", gap: 5, position: "relative", minWidth: 0,
  ...(width === "full" ? { flex: "1 1 100%" } : { width, maxWidth: "100%" }) });
export const labelRowStyle = () => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".08em",
  color: HZ.textMuted, display: "flex", gap: 6, alignItems: "center", height: 18, whiteSpace: "nowrap" });
export const rowStyle = () => ({ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-start" });
export const inputStyle = ({ mono = false, bad = false, readOnly = false } = {}) => ({
  fontFamily: mono ? HZ_MONO : HZ_BODY, fontSize: 13, color: HZ.text, background: HZ.tint, border: `1px solid ${bad ? HZ.crit : HZ.border}`,
  borderRadius: 10, padding: "0 10px", width: "100%", height: 36, lineHeight: "34px", boxSizing: "border-box", margin: 0,
  opacity: readOnly ? 0.78 : 1, outline: "none" });
export const textareaStyle = () => ({ fontFamily: HZ_BODY, fontSize: 13, lineHeight: 1.5, color: HZ.text, background: HZ.tint,
  border: `1px solid ${HZ.border}`, borderRadius: 10, padding: "8px 10px", width: "100%", minHeight: 72, resize: "vertical", boxSizing: "border-box" });
// The magnifier inside a look-up field (every look-up field in CargoDesk has one; answer 10).
export const lookupBtnStyle = () => ({ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", display: "inline-flex",
  alignItems: "center", justifyContent: "center", width: 26, height: 26, padding: 0, border: 0, borderRadius: 6, background: "none",
  color: HZ.textMuted, cursor: "pointer" });
export const noteStyle = (tone = "") => ({ fontFamily: HZ_BODY, fontSize: 11.5, fontWeight: 500, lineHeight: 1.45,
  color: tone === "bad" ? HZ.crit : tone === "warn" ? HZ.warn : HZ.textMuted });
// A small tag beside a label: "fixed", "enter it", "from the contract", "not the named account".
export const tagStyle = color => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".04em", padding: "1px 7px", borderRadius: 5,
  whiteSpace: "nowrap", textTransform: "uppercase", color, background: `color-mix(in srgb, ${color} 12%, transparent)`,
  border: `1px solid color-mix(in srgb, ${color} 40%, transparent)` });
// A segmented choice (Period | ISO week, Off | On…).
export const segStyle = () => ({ display: "inline-flex", alignItems: "center", height: 36, border: `1px solid ${HZ.border}`, borderRadius: 999,
  padding: 3, gap: 2, background: HZ.tint, boxSizing: "border-box" });
export const segBtnStyle = on => ({ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, color: on ? HZ.cyan : HZ.textMuted,
  background: on ? HZ.cyanBg : "none", border: 0, borderRadius: 999, padding: "0 12px", height: 28, cursor: "pointer", whiteSpace: "nowrap" });
export const dropdownStyle = () => ({ position: "absolute", left: 0, right: 0, top: "100%", marginTop: 4, zIndex: 30, background: HZ.surfaceSolid,
  border: `1px solid ${HZ.border}`, borderRadius: 12, boxShadow: HZ.popoverShadow, padding: 4, maxHeight: 330, overflowY: "auto" });
export const optionStyle = active => ({ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: "2px 10px", padding: "7px 9px", borderRadius: 8,
  cursor: "pointer", fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text, background: active ? HZ.cyanBg : "transparent" });
export const lineRowStyle = (on = false) => ({ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "8px 10px",
  border: `1px solid ${on ? `color-mix(in srgb, ${HZ.cyan} 45%, ${HZ.border})` : HZ.border}`, borderRadius: 10, fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text });
export const cardStyle = () => ({ display: "grid", gridTemplateColumns: "auto minmax(0,1fr) auto", gap: "4px 12px", alignItems: "center",
  border: `1px solid color-mix(in srgb, ${HZ.cyan} 35%, ${HZ.border})`, borderRadius: 12, padding: "10px 12px", background: HZ.tint });
export const carrierChipStyle = () => ({ fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 5, background: HZ.cyanBg, color: HZ.cyan });
export const verdictStyle = tone => {
  const c = tone === "bad" ? HZ.crit : tone === "warn" ? HZ.warn : HZ.good;
  return { borderRadius: 10, padding: "9px 12px", fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text, lineHeight: 1.5,
    border: `1px solid color-mix(in srgb, ${c} 45%, transparent)`, background: `color-mix(in srgb, ${c} 12%, transparent)` };
};
export const tableHeadStyle = () => ({ textAlign: "left", fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".07em", textTransform: "uppercase",
  color: HZ.textMuted, padding: "7px 8px", borderBottom: `1px solid ${HZ.border}`, whiteSpace: "nowrap" });
export const tableCellStyle = (muted = false) => ({ padding: 8, borderBottom: `1px solid ${HZ.border}`, verticalAlign: "top", fontFamily: HZ_BODY, fontSize: 12.5,
  color: muted ? HZ.textMuted : HZ.text, fontVariantNumeric: "tabular-nums" });
export const pageTitleStyle = () => ({ fontFamily: HZ_DISPLAY, fontSize: 22, fontWeight: 700, color: HZ.text, margin: 0 });
export const monoStyle = (size = 12, weight = 600) => ({ fontFamily: HZ_MONO, fontSize: size, fontWeight: weight });
