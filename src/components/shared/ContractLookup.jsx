import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Modal } from "../primitives/Modal";
import Spinner from "../primitives/Spinner";
import { api } from "../../api";
import { HZ, HZ_BODY, HZ_MONO, carrierBadgeColors, useHorizonFonts } from "../../pages/shipments/shipmentDetailTheme";
import { ctaStyle, pillBtnStyle, fmtDate, fmtDay } from "../../pages/shipments/schedules/SchedulesParts";
import useReasonCodes, { reasonReady } from "../../hooks/useReasonCodes";
import { fmtUsd } from "../../utils/steeringBooking";
import { buildLookup, roomElsewhere, ratesOf, defaultOpen, routingText } from "../../utils/contractLookup";
import { RateLines, ReasonPicker, OverageWarning } from "./WhereToBookDialog";

// The contract lookup (2026-12-21; mockup https://claude.ai/artifact/AEzqoSoEjAgKE1q61kfmWp, the user's three changes and all
// seven points decided; ARCHITECTURE.md §8.75). The contract search on a lane without steering, and after "Don't use the
// steering" on a steered one, as one table in Trade Horizon Next: contracts grouped by number, each opening into its references
// and the route lines it can book; the buy price for the shipment's containers, the space left on a space configuration, the
// skip reason only where another row still has room. The rules are src/utils/contractLookup.js (pure, tested); the server checks
// the booking again (lib/steering-booking.js, bookedFrom "search"). Portaled, like WhereToBookDialog.
// Props: matches / allocs (the two searches' answers), loading, containers + containersLabel + teu (the shipment's), principal
// { id, name }, terms ([label, value] pairs: what the search was called with), currentSelection, unsteered ({ code, note, text }
// after "Don't use the steering") with steering (Where to book's answer, for "#2 on the steering"), nextStep ("sailings" where a
// sailing search follows the pick, on Contracts & Schedules), onBack (to the contract type), onChangeReason, onBackToSteering,
// onSelectContract(match, booking), onSelectAllocation(alloc, booking), onClose.

const tagStyle = c => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase", padding: "2px 7px",
  borderRadius: 5, color: c, background: `color-mix(in srgb, ${c} 14%, transparent)`, border: `1px solid color-mix(in srgb, ${c} 40%, transparent)`, whiteSpace: "nowrap" });
const Tag = ({ c, children, testId, title }) => <span data-testid={testId} title={title} style={tagStyle(c)}>{children}</span>;
const CarrierChip = ({ code }) => (
  <span style={{ ...carrierBadgeColors(code), fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, padding: "2px 6px", borderRadius: 4, letterSpacing: ".03em" }}>{code}</span>
);
const Loop = ({ code }) => (
  <span style={{ fontFamily: HZ_MONO, fontSize: 10.5, fontWeight: 700, padding: "2px 7px", borderRadius: 5, border: `1px solid ${HZ.border}`, background: HZ.tint,
    color: HZ.text, whiteSpace: "nowrap", display: "inline-block", margin: "1px 4px 1px 0" }}>{code}</span>
);
const muted = { color: HZ.textMuted, fontSize: 11.5 };
const th = (extra = {}) => ({ textAlign: "left", fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".07em", textTransform: "uppercase",
  color: HZ.textMuted, padding: "9px 10px", borderBottom: `1px solid ${HZ.border}`, background: HZ.tint, whiteSpace: "nowrap", ...extra });
const td = (extra = {}) => ({ padding: 10, borderBottom: `1px solid ${HZ.border}`, verticalAlign: "middle", ...extra });
const rangeText = (a, b) => !a || !b ? "—" : a.slice(0, 4) === b.slice(0, 4) ? `${fmtDay(a)} – ${fmtDate(b)}` : `${fmtDate(a)} – ${fmtDate(b)}`;
// Across two years the dates take two lines, so the table fits a 1,280 px screen.
const RangeCell = ({ a, b }) => !a || !b ? "—" : a.slice(0, 4) === b.slice(0, 4) ? rangeText(a, b)
  : <><span style={{ whiteSpace: "nowrap" }}>{fmtDate(a)} –</span><br /><span style={{ whiteSpace: "nowrap" }}>{fmtDate(b)}</span></>;
const blockMessage = missing => `The contract does not support the following container types: ${missing.join(", ")}.`;

function Stop({ label, code, name, title }) {
  return (
    <span title={title} style={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <i style={{ fontFamily: HZ_MONO, fontSize: 8.5, fontStyle: "normal", fontWeight: 700, color: HZ.textMuted, textTransform: "uppercase", letterSpacing: ".08em" }}>{label}</i>
      <b style={{ fontFamily: HZ_MONO, fontSize: 12, fontWeight: 600, color: HZ.text }}>{code}</b>
      {name ? <small style={{ fontSize: 10.5, color: HZ.textMuted }}>{name}</small> : null}
    </span>
  );
}
const Arrow = () => <span aria-hidden="true" style={{ alignSelf: "center", marginTop: 10, width: 30, height: 2, background: HZ.borderStrong, flexShrink: 0 }} />;

// PKU → POL → Via origin → Via destination → POD → DEL (the September Option A route line; PKU and DEL only with carrier haulage).
function Flow({ l }) {
  const parts = [];
  const push = (k, node) => { if (parts.length) parts.push(<Arrow key={`a-${k}`} />); parts.push(node); };
  if (l.pku) push("pku", <Stop key="pku" label="PKU" code={l.pku.places[0] || "Door"} name={l.pku.places.length > 1 ? `+${l.pku.places.length - 1} more` : l.pku.type} title={`Carrier's haulage from ${l.pku.places.join(", ") || "the door"}`} />);
  push("pol", <Stop key="pol" label="POL" code={l.pol} name={l.polName} />);
  if (l.vias.length) push("via1", <Stop key="via1" label="Via origin" code={l.vias[0].code} name={l.vias[0].name} title={l.vias.length > 1 ? `Transshipment: ${l.vias.map(v => v.code).join(", ")}` : "Transshipment"} />);
  if (l.vias.length > 1) push("via2", <Stop key="via2" label="Via destination" code={l.vias[l.vias.length - 1].code} name={l.vias[l.vias.length - 1].name} title={`Transshipment: ${l.vias.map(v => v.code).join(", ")}`} />);
  push("pod", <Stop key="pod" label="POD" code={l.pod} name={l.podName} />);
  if (l.del) push("del", <Stop key="del" label="DEL" code={l.del.places[0] || "Door"} name={l.del.places.length > 1 ? `+${l.del.places.length - 1} more` : l.del.type} title={`Carrier's haulage to ${l.del.places.join(", ") || "the door"}`} />);
  return <div style={{ display: "flex", alignItems: "flex-start", gap: 8, flexWrap: "wrap" }}>{parts}</div>;
}

function SpaceCell({ r, testId }) {
  const s = r.space, a = r.alloc;
  if (!s) return <span data-testid={testId} data-state="none" style={muted}>No space configuration</span>;
  const when = a.spaceBasis === "week" ? `week ${a.weekNumber}` : `${fmtDay(a.effectiveDate)} – ${fmtDay(a.endDate)}`;
  const sub = txt => <small style={{ fontFamily: HZ_MONO, fontSize: 10.5, color: HZ.textMuted, maxWidth: 170, lineHeight: 1.35 }}>{txt}</small>;
  const tag = s.state === "past" ? <Tag c={HZ.crit}>Full</Tag>
    : s.state === "into" ? <Tag c={HZ.warn}>Into overbooking</Tag>
    : s.free <= 0 ? <Tag c={HZ.crit}>No space left</Tag>
    : <Tag c={HZ.good}>{s.free} TEU left</Tag>;
  const line2 = s.state === "past" ? `${Math.max(0, Math.min(s.overbook, s.room))} TEU left in the overbooking · ${s.pending} pending`
    : s.state === "into" ? `${Math.max(0, s.free)} free + ${s.overbook} overbooking`
    : `of ${s.space}${s.overbook ? ` · +${s.overbook} overbooking` : ""} · ${s.pending} pending`;
  return (
    <span data-testid={testId} data-state={s.state} style={{ display: "flex", flexDirection: "column", gap: 3, alignItems: "flex-start" }}>
      {tag}{sub(line2)}{sub(`${a.id} · ${when}`)}
    </span>
  );
}

function RatesCell({ r, hasContainers, testId }) {
  const rows = ratesOf(r, hasContainers);
  if (!rows.length) return <span data-testid={testId} style={muted}>—</span>;
  const n = v => Math.round(v).toLocaleString("en-US");
  return (
    <span data-testid={testId} style={{ display: "inline-grid", gridTemplateColumns: "auto auto", gap: "1px 8px", fontFamily: HZ_MONO, fontSize: 11.5, whiteSpace: "nowrap" }}>
      {rows.map(x => (
        <span key={x.type} style={{ display: "contents" }}>
          <i style={{ fontStyle: "normal", color: HZ.textMuted }}>{x.type}</i>
          {x.missing ? <span style={{ color: HZ.crit }}>no rate</span> : x.min == null ? <span style={{ color: HZ.textMuted }}>—</span>
            : <span>{x.min === x.max ? n(x.min) : `${n(x.min)}–${n(x.max)}`}{x.priceAs ? <small style={{ fontFamily: HZ_BODY, fontSize: 10.5, color: HZ.textMuted }}> as {x.priceAs}</small> : null}</span>}
        </span>
      ))}
    </span>
  );
}

function BuyCell({ best, unpriced, isBest, testId, onLines, linesOpen }) {
  return (
    <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3 }}>
      {unpriced ? <span data-testid={`${testId}-unpriced`} style={{ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 700, color: HZ.crit, whiteSpace: "nowrap" }}>No {unpriced.join(", ")} rate</span>
        : best ? <b data-testid={testId} style={{ fontFamily: HZ_MONO, fontSize: 15, color: isBest ? HZ.good : HZ.text }}>{fmtUsd(best.total)}</b>
        : <span style={muted}>—</span>}
      {isBest && <Tag c={HZ.good} testId={`${testId}-best`}>Best rate</Tag>}
      {onLines && (
        <button type="button" data-testid={`${testId}-lines-btn`} aria-expanded={!!linesOpen} onClick={e => { e.stopPropagation(); onLines(); }}
          style={{ fontFamily: HZ_BODY, fontSize: 11, fontWeight: 600, borderRadius: 999, padding: "1px 9px", border: `1px solid ${HZ.border}`, background: "none", color: HZ.text, cursor: "pointer" }}>Lines</button>
      )}
    </span>
  );
}

export default function ContractLookup({ pol = "", pod = "", matches = [], allocs = [], loading = false, containers = [], containersLabel = "", teu = 0, principal = {},
  terms = [], currentSelection = null, unsteered = null, steering = null, nextStep = "", title = "Select contract",
  onBack = null, onChangeReason, onBackToSteering, onSelectContract, onSelectAllocation, onClose }) {
  useHorizonFonts();
  const skipCodes = useReasonCodes("space_skip").rows;
  // Callers rebuild the containers and the current selection on every render: the table depends on what they say, not on them.
  const ctrKey = containers.map(c => `${c.size || ""}${c.type || ""}${c.isDg ? "-DG" : ""}${c.isNonOperatingReefer ? "-NOR" : ""}`).join(",");
  const selKey = currentSelection ? `${currentSelection.contractId || ""}|${currentSelection.routingId || ""}|${currentSelection.allocationId || ""}` : "";
  const model = useMemo(() => buildLookup({ matches, allocs, containers, teu, principal, unsteered: !!unsteered, steering, currentSelection }),
    [matches, allocs, ctrKey, teu, principal.id, principal.name, unsteered, steering, selKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState(null);           // the rows open: g:<number>, r:<contract id>; seeded once the answers are in
  const [lines, setLines] = useState(() => new Set());
  const [staged, setStaged] = useState("");          // the route line picked (its key), waiting for Confirm
  const [skip, setSkip] = useState({ code: "", note: "" });
  const [warn, setWarn] = useState(false);
  const [names, setNames] = useState({});            // commodity code → its name (FAK is 9999)

  useEffect(() => { if (!loading && open === null) setOpen(defaultOpen(model)); }, [loading, model, open]);
  // A new answer that no longer has the routing picked drops the pick; otherwise it stays.
  useEffect(() => { if (staged && !model.lineByKey[staged]) { setStaged(""); setWarn(false); } }, [model, staged]);
  const codesKey = [...new Set(model.groups.flatMap(g => g.records.flatMap(r => String(r.commodity || "").split(/[\s,]+/))))].filter(c => c && c !== "9999").sort().join(",");
  useEffect(() => {
    const todo = codesKey ? codesKey.split(",").filter(c => !(c in names)) : [];
    if (!todo.length) return undefined;
    let live = true;
    Promise.all(todo.map(c => api.commodities.get(c).then(r => [c, r?.description || ""]).catch(() => [c, ""])))
      .then(pairs => { if (live) setNames(m => ({ ...m, ...Object.fromEntries(pairs) })); });
    return () => { live = false; };
  }, [codesKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const commodityText = codes => String(codes || "").split(/[\s,]+/).filter(Boolean).map(c => (c === "9999" ? "FAK" : names[c] || c)).join(", ") || "FAK";

  const isOpen = k => !!open && open.has(k);
  const toggle = k => setOpen(s => { const n = new Set(s || []); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const toggleLines = (k, groupKey) => {
    setLines(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
    if (groupKey && !isOpen(groupKey)) toggle(groupKey);
  };
  const cols = model.spaceColumn ? 10 : 9;
  const stagedLine = staged ? model.lineByKey[staged] : null;
  const stagedRec = stagedLine ? model.groups.flatMap(g => g.records).find(r => r.lines.includes(stagedLine)) : null;
  const elsewhere = stagedLine ? roomElsewhere(model, staged) : [];
  const ready = !!stagedLine && !stagedLine.missing && (!elsewhere.length || reasonReady(skipCodes, skip.code, skip.note));
  const stage = l => { setStaged(l.key); setSkip({ code: "", note: "" }); };

  const commit = (acknowledged = false) => {
    const l = stagedLine;
    if (!l) return;
    const booking = {
      bookedFrom: "search",
      spaceSkipReason: !l.alloc && elsewhere.length ? skip.code : "",
      spaceSkipNote: !l.alloc && elsewhere.length ? skip.note.trim() : "",
      spaceSelection: l.alloc ? (acknowledged ? "overbooked" : stagedRec?.suggested ? "suggested" : "direct") : "",
      spaceOverageReason: "",
      steeringReasonCode: unsteered?.code || "", steeringReasonNote: unsteered?.note || "", steeringReason: unsteered?.text || "",
      overageAcknowledged: !!acknowledged,
    };
    // A configuration can cover several routings of its reference: the one picked travels with it.
    if (l.alloc) onSelectAllocation({ ...l.alloc, matchedRoutingId: l.routingId || l.alloc.matchedRoutingId || "" }, booking);
    else onSelectContract(l.match, booking);
  };
  const confirm = () => {
    if (!ready) return;
    if (stagedLine.space && stagedLine.space.state === "past") { setWarn(true); return; }
    commit(false);
  };

  // One route line: its service, the route, the buy for the shipment's containers, what follows, and Use this routing.
  const lineRow = (r, l, i) => {
    const id = `contract-lookup-line-${r.id}-${i}`;
    const isBest = model.bestKey === l.key;
    const blocked = !!l.missing;
    const on = staged === l.key;
    const grid = nextStep === "sailings" ? "60px minmax(0,1fr) 130px 180px 140px" : "60px minmax(0,1fr) 140px 140px";
    const meta = [l.name, l.days ? `${l.days} days` : "", l.linked ? `via a linked port${l.linkedVia.length ? ` (${l.linkedVia.join(", ")})` : ""}` : "exact match", l.orphan ? "space configuration only" : ""].filter(Boolean).join(" · ");
    return [
      <tr key={l.key} data-testid={id} data-key={l.key}>
        <td colSpan={cols} style={{ padding: 0, borderBottom: `1px solid ${HZ.border}`, background: on ? HZ.cyanBg : `color-mix(in srgb, ${HZ.bg} 55%, transparent)` }}>
          <div style={{ display: "grid", gridTemplateColumns: grid, gap: 14, alignItems: "center", padding: `10px 14px 10px ${r._inGroup ? 62 : 44}px` }}>
            <div>{l.loops.length ? l.loops.map(c => <Loop key={c} code={c} />) : <span style={muted}>—</span>}</div>
            <div><Flow l={l} /><div style={{ fontSize: 11, color: HZ.textMuted, marginTop: 4 }}>{meta}</div></div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3 }}>
              {blocked ? <span data-testid={`${id}-unpriced`} style={{ fontFamily: HZ_BODY, fontSize: 11.5, fontWeight: 700, color: HZ.crit, textAlign: "right" }}>No {l.missing.join(", ")} rate</span>
                : l.total != null ? <b data-testid={`${id}-buy`} style={{ fontFamily: HZ_MONO, fontSize: 14, color: isBest ? HZ.good : HZ.text }}>{fmtUsd(l.total)}</b>
                : <span style={muted}>{model.hasContainers ? "No price" : "No containers yet"}</span>}
              {isBest && <Tag c={HZ.good} testId={`${id}-best`}>Best rate</Tag>}
              {l.price && (
                <button type="button" data-testid={`${id}-lines-btn`} aria-expanded={lines.has(l.key)} onClick={() => toggleLines(l.key)}
                  style={{ fontFamily: HZ_BODY, fontSize: 11, fontWeight: 600, borderRadius: 999, padding: "1px 9px", border: `1px solid ${HZ.border}`, background: "none", color: HZ.text, cursor: "pointer" }}>Lines</button>
              )}
            </div>
            {nextStep === "sailings" && (
              <div style={{ fontSize: 11, color: HZ.textMuted }}>Then: the sailing search
                <b style={{ display: "block", fontFamily: HZ_MONO, fontSize: 11.5, fontWeight: 600, color: HZ.text }}>{l.pol} → {l.pod}{l.vias.length ? ` via ${l.vias[0].code}` : ""}</b></div>
            )}
            <div style={{ justifySelf: "end", textAlign: "right" }}>
              {l.current ? <Tag c={HZ.cyan} testId={`${id}-current`}>Currently selected</Tag>
                : on ? <Tag c={HZ.good} testId={`${id}-staged`}>Selected · confirm below</Tag>
                : (
                  <button type="button" data-testid={`${id}-use`} disabled={blocked} title={blocked ? blockMessage(l.missing) : undefined}
                    onClick={() => !blocked && stage(l)}
                    style={{ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 700, borderRadius: 999, padding: "7px 14px", whiteSpace: "nowrap",
                      border: `1px solid color-mix(in srgb, ${HZ.cyan} 50%, ${HZ.border})`, background: HZ.cyanBg, color: HZ.cyan,
                      cursor: blocked ? "not-allowed" : "pointer", opacity: blocked ? 0.4 : 1 }}>Use this routing</button>
                )}
            </div>
          </div>
        </td>
      </tr>,
      lines.has(l.key) && l.price ? (
        <tr key={`${l.key}-lines`}><td colSpan={cols} style={{ padding: `0 14px 10px ${r._inGroup ? 140 : 122}px`, borderBottom: `1px solid ${HZ.border}` }}>
          <div style={{ maxWidth: 640 }}><RateLines price={l.price} containersLabel={containersLabel} testId={`${id}-lines`} /></div>
        </td></tr>
      ) : null,
    ];
  };
  const extraRows = r => [
    r.suggestion ? (
      <tr key={`${r.id}-sug`} data-testid={`contract-lookup-record-${r.id}-suggestion`}>
        <td colSpan={cols} style={td({ padding: `9px 14px 9px ${r._inGroup ? 62 : 44}px`, fontSize: 12.5, background: `color-mix(in srgb, ${HZ.warn} 9%, transparent)` })}>
          {r.space.state === "past" ? `No room for ${teu} TEU here (${Math.max(0, Math.min(r.space.overbook, r.space.room))} TEU left in its overbooking).` : `${teu} TEU fit here only with the overbooking.`}{" "}
          <b style={{ color: HZ.warn }}>{r.suggestion.record.ref || r.suggestion.record.number}</b> under the same contract number has {r.suggestion.record.space.free} TEU and fits this shipment
          {r.suggestion.diff != null ? `: ${r.suggestion.diff >= 0 ? "+" : "−"}${fmtUsd(Math.abs(r.suggestion.diff))} on this shipment` : ""}.
        </td>
      </tr>
    ) : null,
    r.unfit.length ? (
      <tr key={`${r.id}-unfit`} data-testid={`contract-lookup-record-${r.id}-unfit`}>
        <td colSpan={cols} style={td({ padding: `8px 14px 8px ${r._inGroup ? 62 : 44}px`, fontSize: 12, color: HZ.textMuted })}>
          {r.unfit.length} more routing{r.unfit.length > 1 ? "s" : ""} on this contract {r.unfit.length > 1 ? "don't" : "doesn't"} fit the shipment: {r.unfit.map(u => `${u.pol} → ${u.pod}`).join(", ")}
        </td>
      </tr>
    ) : null,
  ];

  const accountCell = r => !r.namedAccount && !r.namedAccountId ? <span style={muted}>All accounts</span> : (
    <span style={{ display: "flex", flexDirection: "column", maxWidth: 190 }}>
      <span>{r.namedAccount || "Named account"}</span>
      {r.notPrincipal && <span data-testid={`contract-lookup-record-${r.id}-not-principal`} style={{ fontSize: 11, fontWeight: 600, color: HZ.warn }}>Not this shipment's principal</span>}
    </span>
  );
  const toggleBtn = (k, label, testId, color, ref = false) => (
    <button type="button" data-testid={testId} aria-expanded={isOpen(k)} onClick={e => { e.stopPropagation(); toggle(k); }}
      style={{ background: "none", border: 0, padding: 0, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 4, color }}>
      <span aria-hidden="true" style={{ display: "inline-block", width: 12, color: HZ.textMuted, transform: isOpen(k) ? "rotate(90deg)" : "none", transition: "transform .15s" }}>▸</span>
      <span style={{ fontFamily: HZ_MONO, fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", color: ref ? HZ.text : HZ.cyan }}>{label}</span>
    </button>
  );

  const body = [];
  for (const g of model.groups) {
    const gk = `g:${g.number}`, one = g.records.length === 1 ? g.records[0] : null;
    const gid = `contract-lookup-group-${g.number}`;
    const isBest = !!model.bestKey && g.records.some(r => r.lines.some(l => l.key === model.bestKey));
    const single = one && one.lines.length === 1 ? one.lines[0] : null;
    const validity = new Set(g.records.map(r => `${r.validFrom}|${r.validTo}`)).size === 1 ? rangeText(g.records[0].validFrom, g.records[0].validTo) : null;
    const commodities = new Set(g.records.map(r => commodityText(r.commodity))).size === 1 ? commodityText(g.records[0].commodity) : null;
    const countText = (g.records.length > 1 ? `${g.records.length} references · ` : "") + routingText(g.fitCount, g.routingCount);
    body.push(
      <tr key={gk} data-testid={gid} onClick={() => toggle(gk)} style={{ cursor: "pointer", background: g.current ? `color-mix(in srgb, ${HZ.cyan} 6%, transparent)` : undefined }}>
        <td style={td({ minWidth: 190 })}>
          {toggleBtn(gk, g.number, `${gid}-toggle`)}
          {g.rank && <> <Tag c={HZ.cyan} testId={`${gid}-steering`}>#{g.rank} on the steering</Tag></>}
          <div data-testid={`${gid}-routings`} style={{ fontSize: 11.5, color: HZ.textMuted, margin: "3px 0 0 16px" }}>{countText}</div>
        </td>
        <td style={td({ whiteSpace: "nowrap" })}><CarrierChip code={g.carrierCode} /></td>
        <td style={td()}>{one ? accountCell(one) : <span style={muted}>per reference</span>}</td>
        <td style={td()}>{commodities || <span style={muted}>per reference</span>}</td>
        <td style={td()}>{g.loops.length ? g.loops.map(c => <Loop key={c} code={c} />) : <span style={muted}>—</span>}</td>
        <td style={td({ fontFamily: HZ_MONO, fontSize: 11.5 })}>{validity ? <RangeCell a={g.records[0].validFrom} b={g.records[0].validTo} /> : <span style={muted}>per reference</span>}</td>
        <td style={td()}>{one ? <RatesCell r={one} hasContainers={model.hasContainers} testId={`contract-lookup-record-${one.id}-rates`} /> : <span style={muted}>per reference</span>}</td>
        <td style={td()}>{one ? (one.ref ? <span style={{ fontFamily: HZ_MONO }}>{one.ref}</span> : <span style={muted}>No reference</span>) : <span style={muted}>{g.records.length} references</span>}</td>
        <td style={td({ textAlign: "right" })}>
          <BuyCell best={g.best} unpriced={g.unpriced} isBest={isBest} testId={`${gid}-buy`}
            onLines={single?.price ? () => toggleLines(single.key, gk) : null} linesOpen={single && lines.has(single.key)} />
        </td>
        {model.spaceColumn && <td style={td()}>{one ? <SpaceCell r={one} testId={`contract-lookup-record-${one.id}-space`} /> : <span style={muted}>per reference</span>}</td>}
      </tr>
    );
    if (!isOpen(gk)) continue;
    if (one) {
      body.push(...extraRows({ ...one, _inGroup: false }).filter(Boolean));
      one.lines.forEach((l, i) => body.push(...lineRow({ ...one, _inGroup: false }, l, i).filter(Boolean)));
      continue;
    }
    for (const r of g.records) {
      const rk = `r:${r.id}`, rid = `contract-lookup-record-${r.id}`;
      const rBest = !!model.bestKey && r.lines.some(l => l.key === model.bestKey);
      body.push(
        <tr key={rk} data-testid={rid} onClick={() => toggle(rk)} style={{ cursor: "pointer", background: `color-mix(in srgb, ${HZ.tint} 60%, transparent)` }}>
          <td style={td({ paddingLeft: 30, minWidth: 190 })}>
            {toggleBtn(rk, r.ref || "No reference", `${rid}-toggle`, HZ.text, true)}
            {r.suggested && <> <Tag c={HZ.good} testId={`${rid}-suggested`}>Suggested</Tag></>}
            <div data-testid={`${rid}-routings`} style={{ fontSize: 11.5, color: HZ.textMuted, margin: "3px 0 0 16px" }}>{routingText(r.fitCount, r.routingCount)}</div>
          </td>
          <td style={td({ whiteSpace: "nowrap" })}><CarrierChip code={r.carrierCode} /></td>
          <td style={td()}>{accountCell(r)}</td>
          <td style={td()}>{commodityText(r.commodity)}</td>
          <td style={td()}>{r.loops.length ? r.loops.map(c => <Loop key={c} code={c} />) : <span style={muted}>—</span>}</td>
          <td style={td({ fontFamily: HZ_MONO, fontSize: 11.5 })}><RangeCell a={r.validFrom} b={r.validTo} /></td>
          <td style={td()}><RatesCell r={r} hasContainers={model.hasContainers} testId={`${rid}-rates`} /></td>
          <td style={td()}>{r.ref ? <span style={{ fontFamily: HZ_MONO }}>{r.ref}</span> : <span style={muted}>No reference</span>}</td>
          <td style={td({ textAlign: "right" })}><BuyCell best={r.best} unpriced={r.unpriced} isBest={rBest} testId={`${rid}-buy`} /></td>
          {model.spaceColumn && <td style={td()}><SpaceCell r={r} testId={`${rid}-space`} /></td>}
        </tr>
      );
      body.push(...extraRows({ ...r, _inGroup: true }).filter(Boolean));
      if (isOpen(rk)) r.lines.forEach((l, i) => body.push(...lineRow({ ...r, _inGroup: true }, l, i).filter(Boolean)));
    }
  }

  // What Confirm will do, for the routing picked.
  let what = null;
  if (stagedLine) {
    const s = stagedLine.space, a = stagedLine.alloc;
    if (unsteered) what = <span>Booked unsteered: no space configuration counts it, and History logs "Booked without steering" with the reason.</span>;
    else if (a && s.state === "past") what = <span style={{ color: HZ.warn, fontWeight: 600 }}>Past {a.id}'s space{s.overbook ? " and its overbooking" : ""}: Confirm shows the warning first.</span>;
    else if (a && s.state === "into") what = <span>{s.into} of the {teu} TEU go into {a.id}'s overbooking (+{s.overbook}). Allowed: History says so.</span>;
    else if (a) what = <span>Books into space configuration {a.id}{teu ? `: ${teu} of the ${s.free} TEU left` : ""}.</span>;
    else if (elsewhere.length) {
      const list = elsewhere.map(l => { const rec = model.groups.flatMap(g => g.records).find(x => x.lines.includes(l)); return `${rec?.number || ""}${rec?.ref ? ` ${rec.ref}` : ""} (${l.alloc.id}, ${l.space.free} TEU)`; }).join(", ");
      what = (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "8px 10px", borderRadius: 10, border: `1px solid color-mix(in srgb, ${HZ.warn} 45%, transparent)`, background: `color-mix(in srgb, ${HZ.warn} 9%, transparent)` }}>
          <span>{elsewhere.length === 1 ? "A space configuration still has" : `${elsewhere.length} space configurations still have`} room for this shipment: <b>{list}</b>. Booking this contract instead needs a reason; History logs it.</span>
          <ReasonPicker fn="space_skip" label="Why not the space configuration? (required)" code={skip.code} note={skip.note} onChange={setSkip} testId="contract-lookup-skip-reason" />
        </div>
      );
    } else what = <span>No space configuration{model.spaceColumn ? " with room for this shipment" : ""}: a plain contract booking.</span>;
  }

  const shell = createPortal(
    <Modal title={`${title} — ${pol} → ${pod}`} onClose={onClose} width={1240} data-testid="contract-lookup">
      <div style={{ display: "flex", flexDirection: "column", gap: 10, fontFamily: HZ_BODY, color: HZ.text, colorScheme: HZ.scheme }}>
        {onBack && !unsteered && (
          <button type="button" data-testid="contract-lookup-back-type" onClick={onBack} style={{ ...pillBtnStyle(), fontSize: 11.5, alignSelf: "flex-start" }}>← Contract type (SPOT / Pending / Customer Own)</button>
        )}
        {unsteered && (
          <div data-testid="contract-lookup-unsteered" style={{ display: "flex", flexWrap: "wrap", gap: "8px 14px", alignItems: "center", padding: "10px 14px", borderRadius: 12, fontSize: 12.5, lineHeight: 1.5,
            border: `1px solid color-mix(in srgb, ${HZ.warn} 45%, transparent)`, background: `color-mix(in srgb, ${HZ.warn} 10%, transparent)` }}>
            <span style={{ flex: "1 1 520px" }}>Without the steering · reason: <b data-testid="contract-lookup-unsteered-reason">{unsteered.text}</b>. A contract taken from here is booked
              unsteered: no space configuration counts it, even on a contract the steering uses, and History logs "Booked without steering".</span>
            <button type="button" data-testid="contract-lookup-unsteered-change" onClick={onChangeReason} style={{ ...pillBtnStyle(), fontSize: 11.5 }}>Change the reason</button>
            <button type="button" data-testid="contract-lookup-unsteered-back" onClick={onBackToSteering} style={{ ...pillBtnStyle(), fontSize: 11.5 }}>Back to the steering</button>
          </div>
        )}
        {terms.length > 0 && (
          <div data-testid="contract-lookup-terms" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
            {terms.map(([k, v]) => (
              <span key={k} style={{ display: "inline-flex", gap: 6, alignItems: "center", fontFamily: HZ_MONO, fontSize: 11.5, fontWeight: 600, padding: "3px 10px", border: `1px solid ${HZ.border}`, borderRadius: 999, background: HZ.tint }}>
                <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: ".07em", textTransform: "uppercase", color: HZ.textMuted }}>{k}</span>{v}
              </span>
            ))}
          </div>
        )}
        {!containers.length && <span data-testid="contract-lookup-no-containers" style={muted}>Add the containers to see each contract's buy price for them.</span>}
        {loading ? <div style={{ padding: 40, display: "flex", justifyContent: "center" }}><Spinner /></div>
          : !model.groups.length ? (
            <div data-testid="contract-lookup-empty" style={{ padding: "32px 0", textAlign: "center", fontSize: 13, color: HZ.textMuted }}>
              No active contracts found for {pol} → {pod} within the ETD validity window.
            </div>
          ) : (
            <>
              <div style={{ overflowX: "auto", border: `1px solid ${HZ.border}`, borderRadius: 12 }}>
                <table data-testid="contract-lookup-table" style={{ borderCollapse: "collapse", width: "100%", minWidth: 1120, fontSize: 12.5, fontVariantNumeric: "tabular-nums" }}>
                  <thead><tr>
                    <th style={th()}>Contract number</th><th style={th()}>Carrier</th><th style={th()}>Named account</th><th style={th()}>Commodity</th>
                    <th style={th()}>Service code</th><th style={th()}>Validity</th><th style={th()}>Rates USD</th><th style={th()}>Reference</th>
                    <th style={th({ textAlign: "right" })}>Best buy rate</th>{model.spaceColumn && <th style={th()}>Remaining</th>}
                  </tr></thead>
                  <tbody>{body}</tbody>
                </table>
              </div>
              <span style={muted}>Cheapest first. Best buy rate: the price for this shipment's containers, in USD.{" "}
                {model.spaceColumn ? "Remaining: the space configuration's TEU left after pending bookings, as on the ETD."
                  : unsteered ? "No Remaining column: an unsteered booking never counts against a space configuration." : ""}</span>
            </>
          )}
        <div data-testid="contract-lookup-confirm" style={{ position: "sticky", bottom: 0, margin: "4px -24px -22px", padding: "12px 24px", borderTop: `1px solid ${HZ.border}`,
          background: HZ.surfaceSolid, display: "flex", flexWrap: "wrap", gap: "10px 14px", alignItems: "center", zIndex: 1 }}>
          {stagedLine ? (
            <>
              <div style={{ flex: "1 1 520px", display: "flex", flexDirection: "column", gap: 6, fontSize: 12.5 }}>
                <span data-testid="contract-lookup-confirm-summary"><b style={{ fontFamily: HZ_MONO }}>{stagedRec?.number}</b>{stagedRec?.ref ? <> · <b style={{ fontFamily: HZ_MONO }}>{stagedRec.ref}</b></> : null}
                  {" · "}{stagedLine.name || `${stagedLine.pol} → ${stagedLine.pod}`}{stagedLine.loops.length ? ` · ${stagedLine.loops.join(", ")}` : ""}
                  {" · "}{stagedLine.total != null ? `${fmtUsd(stagedLine.total)}${containersLabel ? ` for ${containersLabel}` : ""}` : model.hasContainers ? "no price" : "no containers yet"}
                  {unsteered ? <span style={{ color: HZ.warn }}> · unsteered</span> : null}</span>
                <div data-testid="contract-lookup-confirm-what" style={{ color: HZ.textMuted }}>{what}</div>
              </div>
              <button type="button" data-testid="contract-lookup-cancel-btn" onClick={() => { setStaged(""); setSkip({ code: "", note: "" }); }} style={pillBtnStyle()}>Cancel</button>
              <button type="button" data-testid="contract-lookup-confirm-btn" disabled={!ready} onClick={confirm} style={ctaStyle({ disabled: !ready })}>Confirm selection</button>
            </>
          ) : <span style={muted}>Open a contract and pick a routing with Use this routing, then confirm.</span>}
        </div>
      </div>
    </Modal>, document.body);

  return (
    <>
      {shell}
      {warn && stagedLine?.alloc && (
        <OverageWarning carrierCode={stagedRec?.carrierCode} allocationId={stagedLine.alloc.id} facts={stagedLine.space} teu={teu}
          weekNumber={stagedLine.alloc.spaceBasis === "week" ? stagedLine.alloc.weekNumber : null} bookLabel="Book anyway"
          onBack={() => setWarn(false)} onBook={() => { setWarn(false); commit(true); }} />
      )}
    </>
  );
}

