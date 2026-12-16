import { HZ, HZ_BODY, HZ_MONO } from "../../pages/shipments/shipmentDetailTheme";

// A space configuration's bar (phase 2 of TKT-DSWSBQ, §8.72; mockup "Space configuration, contract first", the steering view):
// confirmed, pending, this shipment, then the overbooking zone past the space (hatched amber; amber solid where bookings sit in
// it) and anything past the overbooking too (hatched red). The thin line marks the space itself (the Confirmed TEU, or the
// week's planned TEU). Trade Horizon Next; every style worked out in render (HZ is swapped in place on a theme switch).
//   space, overbook: TEU; confirmed, pending: the other bookings; ship: this shipment's TEU (0 = not shown);
//   overbookLabel: "10 % of 140" / "6 TEU on top" (the legend), testId.
export default function SpaceBar({ space = 0, overbook = 0, confirmed = 0, pending = 0, ship = 0, overbookLabel = "", testId = "space-bar" }) {
  const cap = space + overbook, used = confirmed + pending + ship, scale = Math.max(cap, used) || 1;
  const pc = v => `${(Math.max(0, v) / scale) * 100}%`;
  const hatch = (c, solid) => `repeating-linear-gradient(45deg, ${solid ? c : `color-mix(in srgb, ${c} 50%, transparent)`} 0 3px, transparent 3px 6px)`;
  const seg = (key, from, w, background, extra = {}) => (w > 0
    ? <span key={key} data-seg={key} style={{ position: "absolute", top: 0, bottom: 0, left: pc(from), width: pc(w), background, ...extra }} /> : null);
  const free = space - used;
  const dot = (bg, label, k) => (
    <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
      <i aria-hidden style={{ width: 9, height: 9, borderRadius: 3, background: bg, display: "inline-block" }} />{label}
    </span>
  );
  const aria = `${confirmed} confirmed, ${pending} pending${ship ? `, ${ship} this shipment` : ""}, of ${space} TEU${overbook ? `, overbooking up to ${cap}` : ""}`;
  return (
    <div data-testid={testId}>
      <div role="img" aria-label={aria} style={{ position: "relative", height: 12, borderRadius: 999, overflow: "hidden", background: HZ.neutralBg, marginTop: 8 }}>
        {seg("ob", space, overbook, hatch(HZ.warn, false))}
        {seg("conf", 0, confirmed, HZ.good)}
        {seg("pend", confirmed, pending, HZ.warn)}
        {seg("ship", confirmed + pending, ship, HZ.cyan, { boxShadow: `0 0 10px ${HZ.glow}` })}
        {seg("obon", space, Math.min(used, cap) - space, hatch(HZ.warn, true), { opacity: 0.85 })}
        {seg("over", cap, used - cap, hatch(HZ.crit, true))}
        {(overbook > 0 || used > space) && <span aria-hidden style={{ position: "absolute", top: 0, bottom: 0, left: `calc(${pc(space)} - 1px)`, width: 2, background: HZ.text, opacity: 0.75 }} />}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", marginTop: 6, fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted }}>
        {dot(HZ.good, `${confirmed} confirmed`, "c")}
        {dot(HZ.warn, `${pending} pending`, "p")}
        {ship > 0 && dot(HZ.cyan, `${ship} this shipment`, "s")}
        {free >= 0 ? dot(HZ.neutralBg, `${free} free`, "f")
          : used <= cap ? dot(hatch(HZ.warn, true), `${used - space} in the overbooking`, "o")
          : dot(hatch(HZ.crit, true), `${used - cap} over ${overbook ? "the overbooking" : "the space"}`, "x")}
        <span style={{ fontFamily: HZ_MONO, fontSize: 11 }}>
          of {space} TEU · {overbook ? `overbooking +${overbook}${overbookLabel ? ` (${overbookLabel})` : ""}, up to ${cap}` : "overbooking off"}
        </span>
      </div>
    </div>
  );
}
