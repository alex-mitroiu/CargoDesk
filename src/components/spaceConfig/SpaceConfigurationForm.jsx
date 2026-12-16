import { useEffect, useMemo, useRef, useState } from "react";
import useSaving from "../../hooks/useSaving";
import useUnsavedChanges, { revealElement } from "../../hooks/useUnsavedChanges";
import { api } from "../../api";
import Spinner from "../primitives/Spinner";
import { HZ, HZ_MONO, useHorizonFonts } from "../../pages/shipments/shipmentDetailTheme";
import { pillBtnStyle, ctaStyle, DotPill } from "../../pages/shipments/schedules/SchedulesParts";
import { NextFrame, GroundWash } from "../shared/NextFacts";
import { FoldSection, FactsPills } from "../shared/FoldSection";
import { HOLD_DAYS, CUTOFF_DAYS } from "../../utils/spaceHolds";
import { contractLines, loopsOf, commodityCodesOf, findClashes, clashLabel, periodProblems, accountOf, notNamedAccount, defaultsFor,
  UNLOCODE, FAK_CODE } from "../../utils/spaceConfigRules";
import { weekPlan, overbookTeu } from "../../utils/spacePlan";
import ContractField from "./ContractField";
import ContractFinder from "./ContractFinder";
import CustomerField from "./CustomerField";
import AddRoutingModal from "./AddRoutingModal";
import WeekPlanner from "./WeekPlanner";
import { fieldStyle, labelRowStyle, rowStyle, inputStyle, textareaStyle, noteStyle, tagStyle, segStyle, segBtnStyle, lineRowStyle, cardStyle, carrierChipStyle,
  verdictStyle, pageTitleStyle, monoStyle } from "./scfStyles";

// The space configuration form, contract first (TKT-PH7H6Y, 2026-12-12; mockup "Space configuration, contract first",
// https://claude.ai/artifact/5HKaMydVHNEYuwn7ULqEJK, answers 1–11, the user's own arrangement). A page inside Space
// Configurations (the arrangement's rows need about 2,000 px):
//   Contract box  Contract · Carrier · Reference · POL · POD · Service code · Customer / Valid from · Valid to · Confirmed TEU /
//                 the contract's summary
//   Customer and lines  the reference's routing lines, ticked (they share the TEU), and routings added here only
//   Space on this contract  Allocation by · Overbooking / the ISO-week planner / the contract's configurations and the verdict
//   Alerts, minimum and holds  folded (the user's answer to ed. 3i question 12, 2026-12-12: "fold the holds"), a one-line
//                 summary while folded: the utilisation alert, the minimum commitment, the holds rule, the notes
// The rules are src/utils/spaceConfigRules.js and src/utils/spacePlan.js; the server applies the same ones
// (routes/allocations.js resolveConfig).

const fmtDay = s => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "…");
const fmtDayY = s => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
const up = s => String(s || "").trim().toUpperCase();
const Tag = ({ color, children, testId }) => <span data-testid={testId} style={tagStyle(color)}>{children}</span>;
const Field = ({ label, tags, width, children, testId }) => (
  <div data-testid={testId} style={fieldStyle(width)}>
    <span style={labelRowStyle()}>{label}{tags}</span>
    {children}
  </div>
);

// The contract's other configurations as bars over its validity, the one being made on the bottom row (red on a clash).
function SpaceTimeline({ contract, others, current, bad }) {
  const lo = contract.validFrom || [...others.map(x => x.effectiveDate), current?.from].filter(Boolean).sort()[0];
  const hi = contract.validTo || [...others.map(x => x.endDate), current?.to].filter(Boolean).sort().pop();
  if (!lo || !hi) return null;
  const span = (Date.parse(hi) - Date.parse(lo)) || 1;
  const pos = s => Math.max(0, Math.min(100, ((Date.parse(s) - Date.parse(lo)) / span) * 100));
  const bar = (key, f, t, text, tone) => {
    const l = pos(f), w = Math.max(3, pos(t) - l), c = tone === "bad" ? HZ.crit : tone === "new" ? HZ.cyan : null;
    return (
      <div key={key} style={{ position: "relative", height: 18, margin: "4px 0" }}>
        <span title={text} style={{ position: "absolute", top: 0, bottom: 0, ...(l > 50 ? { right: `${Math.max(0, 100 - l - w)}%` } : { left: `${l}%` }), width: `${w}%`,
          minWidth: "fit-content", borderRadius: 4, fontFamily: HZ_MONO, fontSize: 10, fontWeight: 600, lineHeight: "18px", padding: "0 5px", whiteSpace: "nowrap",
          overflow: "hidden", textOverflow: "ellipsis", color: c || HZ.text, background: c ? `color-mix(in srgb, ${c} 16%, transparent)` : HZ.neutralBg,
          outline: c ? `1px solid ${c}` : "none" }}>{text}</span>
      </div>
    );
  };
  return (
    <div data-testid="scf-timeline" role="img" aria-label={`The contract's space configurations from ${fmtDayY(lo)} to ${fmtDayY(hi)}`}
      style={{ position: "relative", border: `1px solid ${HZ.border}`, borderRadius: 10, background: HZ.tint, padding: "8px 10px 22px" }}>
      {others.map(x => bar(x.id, x.effectiveDate, x.endDate, `${x.allocatedTEU} TEU · ${fmtDay(x.effectiveDate)}–${fmtDay(x.endDate)}${x.customerName ? ` · ${x.customerName}` : ""}`, x.clash ? "bad" : ""))}
      {!others.length && <div style={noteStyle()}>No space on this contract yet.</div>}
      {current && bar("new", current.from, current.to, current.label, bad ? "bad" : "new")}
      <div style={{ position: "absolute", left: 10, right: 10, bottom: 4, display: "flex", justifyContent: "space-between", fontFamily: HZ_MONO, fontSize: 10, color: HZ.textMuted }}>
        <span>{fmtDayY(lo)}</span><span>{fmtDayY(hi)}</span>
      </div>
    </div>
  );
}

export default function SpaceConfigurationForm({ init = {}, carriers = [], mode = init.id ? "edit" : "new", onSave, onCancel }) {
  useHorizonFonts();
  const isEdit = !!init.id;
  const [contract, setContract] = useState(null);
  const [loadingContract, setLoadingContract] = useState(!!init.contractId);
  const [contractText, setContractText] = useState(init.contractNumber || "");
  const [carrier, setCarrier] = useState(init.carrierCode || "");
  const [carrierFrom, setCarrierFrom] = useState(init.contractId ? "contract" : "");
  const [cleared, setCleared] = useState("");
  const [routingIds, setRoutingIds] = useState(init.routingIds || []);
  const [own, setOwn] = useState((init.ownRoutings || []).map(o => ({ id: o.id, pol: o.pol, pod: o.pod })));
  const [polText, setPolText] = useState(init.pol || "");
  const [podText, setPodText] = useState(init.pod || "");
  const [loopCode, setLoopCode] = useState(init.loopCode || "");
  const [customer, setCustomer] = useState(init.customerId ? { id: init.customerId, name: init.customerName || "" } : null);
  const [customerText, setCustomerText] = useState(init.customerName || "");
  const [custFrom, setCustFrom] = useState("");
  const [commodity, setCommodity] = useState(init.commodityCode || "");
  const [from, setFrom] = useState(init.effectiveDate || "");
  const [to, setTo] = useState(init.endDate || "");
  const [teuStr, setTeuStr] = useState(init.allocatedTEU ? String(init.allocatedTEU) : "");
  const [spaceBasis, setSpaceBasis] = useState(init.spaceBasis === "week" ? "week" : "period");
  const [weekReading, setWeekReading] = useState(init.weekReading === "week" ? "week" : "period");
  const [weeks, setWeeks] = useState(() => Object.fromEntries(Object.entries(init.plannedWeeks || {}).map(([k, v]) => [k, String(v)])));
  const [obOn, setObOn] = useState(!!init.overbookMode);
  const [obMode, setObMode] = useState(init.overbookMode || "pct");
  const [obPct, setObPct] = useState(init.overbookMode === "pct" ? String(init.overbookValue) : "10");
  const [obTeu, setObTeu] = useState(init.overbookMode === "teu" ? String(init.overbookValue) : "6");
  // Alerts, minimum and holds (folded, closed to start with).
  const [extrasOpen, setExtrasOpen] = useState(false);
  const [alertThreshold, setAlertThreshold] = useState(String(init.alertThreshold ?? 80));
  const [minTeuStr, setMinTeuStr] = useState(init.minimumTEU != null ? String(init.minimumTEU) : "");
  const [holdOwn, setHoldOwn] = useState(!!init.holdOwnRule);
  const [holdDaysStr, setHoldDaysStr] = useState(String(init.holdDays ?? HOLD_DAYS));
  const [holdCutStr, setHoldCutStr] = useState(String(init.holdCutoffDays ?? CUTOFF_DAYS));
  const [holdAction, setHoldAction] = useState(init.holdAction === "flag" ? "flag" : "release");
  const [notes, setNotes] = useState(init.notes || "");
  const [finder, setFinder] = useState(false);
  const [routingDlg, setRoutingDlg] = useState(null); // { index } (-1 = new)
  const [lanes, setLanes] = useState({});
  const [serverErr, setServerErr] = useState("");
  const [isSaving, withSaving] = useSaving();
  const rootRef = useRef(null);
  const startRef = useRef(null);

  // An edited (or renewed) configuration's contract, with its lines and the configurations already on it.
  useEffect(() => {
    if (!init.contractId) return;
    api.allocations.contracts({ include: init.contractId, q: "~~", limit: "1" })
      .then(r => setContract((r.results || []).find(c => c.id === init.contractId) || null))
      .catch(() => setContract(null)).finally(() => setLoadingContract(false));
  }, [init.contractId]);

  const lines = useMemo(() => contractLines(contract), [contract]);
  const services = loopsOf(lines);
  const effLoop = services.length === 1 ? services[0] : loopCode;
  const commodities = contract ? commodityCodesOf(contract) : [];
  const effCommodity = commodities.length === 1 ? commodities[0] : commodity;
  const account = accountOf(contract);
  const ticked = lines.filter(l => routingIds.includes(l.id));
  const scopeLines = [...ticked, ...own.map(o => ({ pol: up(o.pol), pod: up(o.pod) }))];
  const fixedOf = k => (scopeLines.length && scopeLines.every(l => l[k]) ? [...new Set(scopeLines.map(l => l[k]))] : null);
  const polFix = fixedOf("pol"), podFix = fixedOf("pod");
  const pol = polFix ? polFix[0] : up(polText), pod = podFix ? podFix[0] : up(podText);
  const teu = Math.max(0, parseInt(teuStr, 10) || 0);
  const obValueStr = obMode === "pct" ? obPct : obTeu;
  const obValue = parseInt(obValueStr, 10);
  const obBad = obOn && !(Number.isInteger(obValue) && obValue > 0);
  const okDates = !!from && !!to && from <= to;
  const plan = weekPlan({ from, to, teu, reading: weekReading, overbookMode: obOn ? obMode : "", overbookValue: obOn ? obValue || 0 : 0, weeks: spaceBasis === "week" ? weeks : {} });
  const obRoom = spaceBasis === "week" ? plan.overbook : overbookTeu({ mode: obOn ? obMode : "", value: obValue || 0, confirmed: teu });
  const outsideMsg = contract && okDates ? periodProblems({ from, to, validFrom: contract.validFrom, validTo: contract.validTo })[0] : "";
  const configs = useMemo(() => (contract?.configs || []).map(a => ({ ...a, contractId: contract.id })), [contract]);
  const others = configs.filter(a => a.id !== init.id);
  const clashes = contract && okDates ? findClashes(others, { contractId: contract.id, routingIds: ticked.map(l => l.id), ownRoutings: own,
    pol: !ticked.length && !own.length ? pol : "", pod: !ticked.length && !own.length ? pod : "", loopCode: effLoop,
    customerId: customer?.id || "", commodityCode: effCommodity, from, to }) : [];
  const otherCust = notNamedAccount(customer, contract);
  const portBad = code => code && !UNLOCODE.test(code);
  const needPorts = !!contract && (!pol || !pod);
  const minimumTEU = minTeuStr.trim() === "" ? null : Math.max(0, parseInt(minTeuStr, 10) || 0);
  const periodTeu = spaceBasis === "week" ? plan.confirmed : teu;
  const thresh = Math.min(100, Math.max(10, parseInt(alertThreshold, 10) || 80));
  const dayCount = v => (/^\d+$/.test(String(v).trim()) && Number(v) <= 90 ? Number(v) : null);
  const holdBad = holdOwn && (dayCount(holdDaysStr) === null || dayCount(holdCutStr) === null);
  const minBad = minimumTEU != null && minimumTEU > periodTeu;
  const extrasBad = minBad || holdBad;

  const why = !contract ? "Pick the contract"
    : lines.length && !ticked.length && !own.length ? "Tick a routing line, or add a routing"
    : needPorts ? "Enter the POL and POD"
    : portBad(pol) || portBad(pod) ? `${portBad(pol) ? pol : pod} isn't a UN/LOCODE`
    : pol === pod ? "POL and POD are the same port"
    : !effCommodity ? "Pick the commodity"
    : !okDates ? "Set Valid from and Valid to"
    : outsideMsg ? outsideMsg
    : teu <= 0 ? "Enter the Confirmed TEU"
    : obBad ? "Enter the overbooking, a whole number above 0"
    : spaceBasis === "week" && plan.over ? `The weeks add up to ${plan.total - plan.cap} TEU too many`
    : clashes.length ? `Overlaps ${clashes[0].config.id}`
    : minBad ? `The minimum commitment (${minimumTEU} TEU) is above the ${periodTeu} confirmed TEU`
    : holdBad ? "Hold days are whole days from 0 to 90"
    : "";

  // Trade lanes from the POL/POD (stored for the list's Origin / Destination Trade); a configuration keeps the lanes it was
  // saved with while its ports stay the same.
  useEffect(() => {
    for (const p of [pol, pod]) if (UNLOCODE.test(p) && !(p in lanes))
      api.portLanes(p).then(d => setLanes(x => ({ ...x, [p]: d.primary || "" }))).catch(() => setLanes(x => ({ ...x, [p]: "" })));
  }, [pol, pod]); // eslint-disable-line react-hooks/exhaustive-deps
  const keepLanes = isEdit && pol === up(init.pol) && pod === up(init.pod);
  const originLane = keepLanes ? init.originLane || "" : lanes[pol] || "";
  const destLane = keepLanes ? init.destLane || "" : lanes[pod] || "";

  const dropContract = msg => {
    setCleared(msg || ""); setContract(null); setRoutingIds([]); setOwn([]); setPolText(""); setPodText(""); setLoopCode("");
    if (custFrom === "id" || custFrom === "noid" || custFrom === "none") { setCustomer(null); setCustomerText(""); setCustFrom(""); }
    if (carrierFrom === "contract") { setCarrier(""); setCarrierFrom(""); }
  };
  const pickContract = (c, lineId = null) => {
    setContract(c); setContractText(c.contractNumber); setCarrier(c.carrierCode); setCarrierFrom("contract"); setCleared(""); setServerErr("");
    const ls = contractLines(c);
    setRoutingIds(lineId ? [lineId] : ls.map(l => l.id)); setOwn([]); setPolText(""); setPodText(""); setLoopCode("");
    const a = accountOf(c);
    if (a.kind === "id") { setCustomer({ id: a.id, name: a.name }); setCustomerText(a.name); } else { setCustomer(null); setCustomerText(""); }
    setCustFrom(a.kind);
    const cc = commodityCodesOf(c); setCommodity(cc.length === 1 ? cc[0] : "");
    if (!isEdit) { const d = defaultsFor(c, c.configs || []); setFrom(d.from); setTo(d.to); setTeuStr(d.teu); }
    setWeeks({});
  };

  const save = async () => {
    if (why) return { ok: false, error: why };
    try {
      await onSave({
        contractId: contract.id, contractNumber: contract.contractNumber, carrierCode: contract.carrierCode,
        routingIds: ticked.map(l => l.id), ownRoutings: own.map(o => ({ ...(o.id ? { id: o.id } : {}), pol: up(o.pol), pod: up(o.pod) })),
        pol, pod, loopCode: effLoop, customerId: customer?.id || "", customerName: customer?.name || "", commodityCode: effCommodity,
        allocatedTEU: teu, effectiveDate: from, endDate: to, spaceBasis, weekReading,
        plannedWeeks: spaceBasis === "week" ? plan.planned : undefined,
        overbookMode: obOn ? obMode : "", overbookValue: obOn ? obValue : 0,
        alertThreshold: thresh, minimumTEU, notes,
        holdOwnRule: holdOwn, ...(holdOwn && { holdDays: dayCount(holdDaysStr), holdCutoffDays: dayCount(holdCutStr), holdAction }),
        originLane, destLane, tradeLane: `${originLane}_${destLane}`,
      });
      startRef.current = null;
      return { ok: true };
    } catch (e) {
      const msg = e.message || "Could not save the space configuration";
      setServerErr(msg);
      return { ok: false, error: msg };
    }
  };
  const handleSave = () => { if (!why) withSaving(save); };

  // Unsaved changes are known to every way out of the page (src/navigationGuard.js, validation phase 3).
  const snapshot = JSON.stringify({ c: contract?.id || "", routingIds, own, polText, podText, loopCode, customer, commodity, from, to, teuStr, spaceBasis, weekReading, weeks, obOn, obMode, obPct, obTeu,
    alertThreshold, minTeuStr, holdOwn, holdDaysStr, holdCutStr, holdAction, notes });
  if (startRef.current === null && !loadingContract) startRef.current = snapshot;
  useUnsavedChanges({ id: "space-configuration", label: "the space configuration", isDirty: () => startRef.current !== null && startRef.current !== snapshot,
    save, reveal: () => revealElement(rootRef.current) });

  if (loadingContract) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Spinner /></div>;

  const title = mode === "renew" ? "Renew space configuration" : isEdit ? `Edit space configuration ${init.id}` : "New space configuration";
  const custNote = !contract ? "Defaults to the contract's named account."
    : !customer && customerText ? "Pick a customer from the list, or clear the field for any customer."
    : !customer && account.kind === "noid" ? `The contract names "${account.name}" but keeps no customer ID: pick a customer, or leave it empty for any customer.`
    : !customer ? "Any customer."
    : otherCust ? `The contract is named for ${account.name}.`
    : account.kind === "none" ? "The contract is open to any customer." : "The contract's named account.";
  const svcNote = !contract ? "" : services.length > 1 ? `All: schedules on every one of the contract's services (${services.join(", ")}); one service narrows it and ticks its lines`
    : services.length === 1 ? "The contract's only service" : "None on the contract: any, or type one";
  const validToday = c => { const d = new Date().toISOString().slice(0, 10); return !c.validFrom || !c.validTo || (c.validFrom <= d && c.validTo >= d); };

  return (
    <div ref={rootRef} data-testid="space-config-form" style={{ position: "relative", display: "flex", flexDirection: "column", gap: 14 }}>
      <GroundWash />
      <div style={{ position: "relative", display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <h1 style={pageTitleStyle()}>{title}</h1>
        <span style={noteStyle()}>Space Configurations → {mode === "renew" ? "Renew" : isEdit ? "Edit" : "New"}</span>
        <button type="button" onClick={onCancel} style={{ ...pillBtnStyle(), marginLeft: "auto" }}>Back to the list</button>
      </div>

      <NextFrame testId="scf-box-contract" label="Contract" glow>
        <div style={rowStyle()}>
          <Field label="Contract" width={410} tags={contract && <Tag color={HZ.good}>picked</Tag>}>
            <ContractField text={contractText} carrier={carrier} picked={!!contract} onOpenFinder={() => setFinder(true)}
              onText={v => { setContractText(v); if (contract) dropContract(""); }} onPick={c => pickContract(c)} />
            {cleared && <span style={noteStyle("warn")}>{cleared}</span>}
          </Field>
          <Field label="Carrier" width={210} tags={carrierFrom === "contract" && contract && <Tag color={HZ.cyan}>from the contract</Tag>}>
            <input data-testid="scf-carrier" list="scf-carriers" value={carrier} placeholder="Any" autoComplete="off" aria-label="Carrier"
              onChange={e => {
                const v = up(e.target.value); setCarrier(v); setCarrierFrom(v ? "typed" : "");
                if (contract && v && contract.carrierCode !== v) { const n = contract.contractNumber, cr = contract.carrierCode; dropContract(`${n} is a ${cr} contract: cleared`); setContractText(""); setCarrier(v); setCarrierFrom("typed"); }
              }} style={inputStyle({ mono: true })} />
            <datalist id="scf-carriers">{carriers.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</datalist>
          </Field>
          <Field label="Reference" width={300} tags={contract && <Tag color={HZ.cyan}>{contract.contractRef ? "only reference, selected" : "none"}</Tag>}>
            <input readOnly data-testid="scf-reference" value={contract ? contract.contractRef || "(no reference)" : ""} placeholder="Pick the contract first" style={inputStyle({ mono: true, readOnly: true })} />
          </Field>
          <Field label="POL" width={160} tags={contract && (polFix ? <Tag color={HZ.cyan}>fixed</Tag> : <Tag color={HZ.warn}>enter it</Tag>)}>
            <input data-testid="scf-pol" value={polFix ? polFix.join(", ") : polText} readOnly={!contract || !!polFix} disabled={!contract} maxLength={5}
              placeholder={contract ? "The port it loads at" : "Pick the contract first"} onChange={e => setPolText(up(e.target.value))}
              style={inputStyle({ mono: true, readOnly: !!polFix, bad: !polFix && portBad(up(polText)) })} />
          </Field>
          <Field label="POD" width={160} tags={contract && (podFix ? <Tag color={HZ.cyan}>fixed</Tag> : <Tag color={HZ.warn}>enter it</Tag>)}>
            <input data-testid="scf-pod" value={podFix ? podFix.join(", ") : podText} readOnly={!contract || !!podFix} disabled={!contract} maxLength={5}
              placeholder={contract ? "The port it discharges at" : "Pick the contract first"} onChange={e => setPodText(up(e.target.value))}
              style={inputStyle({ mono: true, readOnly: !!podFix, bad: !podFix && portBad(up(podText)) })} />
          </Field>
          <Field label="Service code" width={300} tags={services.length === 1 && <Tag color={HZ.cyan}>fixed</Tag>}>
            {services.length > 1 ? (
              <select data-testid="scf-service" value={loopCode} aria-label="Service code"
                onChange={e => { const v = e.target.value; setLoopCode(v); setRoutingIds(lines.filter(l => !v || l.loops.includes(v)).map(l => l.id)); }} style={inputStyle({ mono: true })}>
                <option value="">All ({services.join(", ")})</option>
                {services.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            ) : (
              <input data-testid="scf-service" value={effLoop} readOnly={!contract || services.length === 1} disabled={!contract} aria-label="Service code"
                placeholder={contract ? "Any service" : "Pick the contract first"} onChange={e => setLoopCode(up(e.target.value))} style={inputStyle({ mono: true, readOnly: services.length === 1 })} />
            )}
            {svcNote && <span style={noteStyle()}>{svcNote}</span>}
          </Field>
          <Field label="Customer (principal)" width={470} tags={<>
            {customer && custFrom === "id" && !otherCust && <Tag color={HZ.cyan}>from the contract</Tag>}
            {otherCust && <Tag color={HZ.warn} testId="scf-not-named">not the named account</Tag>}</>}>
            <CustomerField text={customerText} disabled={!contract} accountId={account.kind === "id" ? account.id : ""}
              onText={v => { setCustomerText(v); setCustomer(null); setCustFrom("typed"); }}
              onPick={c => { setCustomer(c); setCustomerText(c.name); setCustFrom(account.kind === "id" && c.id === account.id ? "id" : "typed"); }} />
            <span style={{ ...noteStyle(otherCust ? "warn" : ""), display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>{custNote}
              {otherCust && account.kind === "id" && <button type="button" data-testid="scf-use-named" onClick={() => { setCustomer({ id: account.id, name: account.name }); setCustomerText(account.name); setCustFrom("id"); }}
                style={{ ...pillBtnStyle(), padding: "2px 9px", fontSize: 11 }}>Use the contract's</button>}</span>
          </Field>
        </div>
        <div style={rowStyle()}>
          <Field label="Valid from" width={160}>
            <input type="date" data-testid="scf-from" value={from} disabled={!contract} onChange={e => { setFrom(e.target.value); setWeeks({}); setServerErr(""); }} style={inputStyle()} />
            <span style={noteStyle(outsideMsg ? "bad" : "")}>{!contract ? "Pick the contract first" : outsideMsg ? "Outside the contract's validity" : contract.validFrom ? "Within the contract's validity" : "The contract has no validity dates"}</span>
          </Field>
          <Field label="Valid to" width={160}>
            <input type="date" data-testid="scf-to" value={to} disabled={!contract} onChange={e => { setTo(e.target.value); setWeeks({}); setServerErr(""); }} style={inputStyle()} />
            {contract?.validFrom && <span style={noteStyle()}>Contract: {fmtDayY(contract.validFrom)} – {fmtDayY(contract.validTo)}</span>}
          </Field>
          <Field label="Confirmed TEU" width={300}>
            <input type="number" min={1} data-testid="scf-teu" value={teuStr} disabled={!contract} onChange={e => { setTeuStr(e.target.value); setWeeks({}); }} style={inputStyle({ mono: true })} />
            <span style={noteStyle()}>What the carrier confirmed to you{spaceBasis === "week" && weekReading === "week" ? ", each week" : ""}</span>
          </Field>
        </div>
        {contract ? (
          <div data-testid="scf-summary" style={cardStyle()}>
            <span style={carrierChipStyle()}>{contract.carrierCode}</span>
            <span><b style={monoStyle(13, 700)}>{contract.contractNumber}</b>{contract.contractRef && <span style={{ ...monoStyle(11, 500), color: HZ.textMuted }}> {contract.contractRef}</span>}
              <span style={{ ...noteStyle(), fontSize: 12 }}> · {contract.validFrom ? `${fmtDayY(contract.validFrom)} – ${fmtDayY(contract.validTo)}` : "no validity"} · {lines.length ? `${lines.length} routing line${lines.length === 1 ? "" : "s"}` : "no routing lines, POL and POD open"}
                {contract.namedAccount ? ` · named for ${contract.namedAccount}` : " · open to any customer"}</span></span>
            <DotPill color={validToday(contract) ? HZ.good : HZ.warn}>{validToday(contract) ? "Valid today" : "Not valid today"}</DotPill>
          </div>
        ) : <span style={noteStyle()}>Type a contract, or open the magnifier's lookup. The carrier, reference, customer and lines fill in from it.</span>}
      </NextFrame>

      <NextFrame testId="scf-box-lines" label="Customer and lines">
        {contract ? (<>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {!lines.length && <div style={{ ...lineRowStyle(), color: HZ.textMuted }}>No routing lines on this contract yet</div>}
            {lines.map(l => (
              <label key={l.id} data-testid={`scf-line-${l.id}`} style={{ ...lineRowStyle(routingIds.includes(l.id)), cursor: lines.length === 1 ? "default" : "pointer" }}>
                <input type="checkbox" checked={routingIds.includes(l.id)} disabled={lines.length === 1} style={{ margin: 0, accentColor: HZ.cyan }}
                  onChange={e => setRoutingIds(ids => (e.target.checked ? [...ids, l.id] : ids.filter(x => x !== l.id)))} />
                <span style={monoStyle(12, 600)}>{l.label}</span>
                {l.loops.map(x => <Tag key={x} color={HZ.cyan}>{x}</Tag>)}
              </label>
            ))}
            {own.map((o, i) => (
              <div key={o.id || `new-${i}`} data-testid={`scf-own-${i}`} style={lineRowStyle(true)}>
                <input type="checkbox" checked disabled style={{ margin: 0, accentColor: HZ.cyan }} aria-label="Added routing, part of this configuration" />
                <span style={monoStyle(12, 600)}>{up(o.pol)} → {up(o.pod)}</span>
                <Tag color={HZ.violet}>this configuration only</Tag>
                <span style={{ marginLeft: "auto", display: "inline-flex", gap: 4 }}>
                  <button type="button" onClick={() => setRoutingDlg({ index: i })} style={{ ...pillBtnStyle(), padding: "2px 9px", fontSize: 11 }}>Edit</button>
                  <button type="button" aria-label="Take this routing off" title="Take this routing off" onClick={() => setOwn(list => list.filter((_, j) => j !== i))}
                    style={{ ...pillBtnStyle(), padding: "2px 9px", fontSize: 11 }}>×</button>
                </span>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" data-testid="scf-add-routing-open" onClick={() => setRoutingDlg({ index: -1 })} style={{ ...pillBtnStyle(), padding: "4px 11px", fontSize: 11.5 }}>＋ Add a routing</button>
            {commodities.length > 1 && (
              <label style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                <span style={labelRowStyle()}>Commodity</span>
                <select data-testid="scf-commodity" value={commodity} onChange={e => setCommodity(e.target.value)} style={{ ...inputStyle(), width: 220 }}>
                  <option value="">Pick a commodity type…</option>
                  {commodities.map(c => <option key={c} value={c}>{c === FAK_CODE ? "9999 · FAK, all commodities" : c}</option>)}
                </select>
              </label>
            )}
          </div>
          <span style={noteStyle()}>
            {!lines.length && !own.length ? "Add a routing, or enter the POL and POD above." : lines.length === 1 && !own.length ? "The only line, ticked for you." : "Ticked lines share the TEU; untick one to leave it out."}
            {commodities.length === 1 ? ` Commodity ${effCommodity === FAK_CODE ? "FAK 9999" : effCommodity}.` : ""}
          </span>
        </>) : <span style={noteStyle()}>The contract's routing lines show here once it is picked.</span>}
      </NextFrame>

      <NextFrame testId="scf-box-space" label="Space on this contract">
        {contract ? (<>
          <div style={rowStyle()}>
            <Field label="Allocation by" width={250}>
              <div role="group" aria-label="Allocation by" style={segStyle()}>
                <button type="button" aria-pressed={spaceBasis === "period"} data-testid="scf-basis-period" onClick={() => setSpaceBasis("period")} style={segBtnStyle(spaceBasis === "period")}>Period</button>
                <button type="button" aria-pressed={spaceBasis === "week"} data-testid="scf-basis-week" onClick={() => setSpaceBasis("week")} style={segBtnStyle(spaceBasis === "week")}>ISO week</button>
              </div>
              <span style={noteStyle()}>{spaceBasis !== "week" ? "The TEU are for the whole period" : weekReading === "period" ? "The Confirmed TEU spread over the ISO weeks below" : "The Confirmed TEU every ISO week: the weeks below"}</span>
            </Field>
            <Field label="Overbooking" width={640} tags={obOn && <Tag color={HZ.warn}>on</Tag>}>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <div role="group" aria-label="Overbooking" style={segStyle()}>
                  <button type="button" aria-pressed={!obOn} data-testid="scf-ob-off" onClick={() => setObOn(false)} style={segBtnStyle(!obOn)}>Off</button>
                  <button type="button" aria-pressed={obOn} data-testid="scf-ob-on" onClick={() => setObOn(true)} style={segBtnStyle(obOn)}>On</button>
                </div>
                {obOn && (<>
                  <div role="group" aria-label="Overbooking as" style={segStyle()}>
                    <button type="button" aria-pressed={obMode === "pct"} data-testid="scf-ob-pct" onClick={() => setObMode("pct")} style={segBtnStyle(obMode === "pct")}>% of Confirmed TEU</button>
                    <button type="button" aria-pressed={obMode === "teu"} data-testid="scf-ob-teu" onClick={() => setObMode("teu")} style={segBtnStyle(obMode === "teu")}>TEU on top</button>
                  </div>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, ...noteStyle() }}>
                    <input type="number" min={1} step={1} data-testid="scf-ob-value" value={obValueStr} aria-label={obMode === "pct" ? "Overbooking, percent of the Confirmed TEU" : "Overbooking, TEU on top of the Confirmed TEU"}
                      onChange={e => (obMode === "pct" ? setObPct : setObTeu)(e.target.value)} style={{ ...inputStyle({ mono: true, bad: obBad }), width: 84 }} />
                    <span>{obMode === "pct" ? "%" : "TEU"}</span>
                  </span>
                </>)}
              </div>
              <span data-testid="scf-ob-note" style={noteStyle(obBad ? "bad" : "")}>{!obOn ? "Off: a booking past the space is still taken; whoever books it is warned that the carrier may reject it."
                : obBad ? "Enter a whole number above 0."
                : !teu ? "Enter the Confirmed TEU first."
                : spaceBasis === "week" ? `The weeks below may add up to ${plan.cap} TEU: ${plan.confirmed} confirmed + ${plan.overbook} overbooking. Plan them as you need; a booking past its week's TEU only gets the warning.`
                : `Up to ${obRoom} TEU more: ${teu} + ${obRoom} = ${teu + obRoom} TEU may be booked, the last ${obRoom} marked as overbooking; past that, a warning only.`}</span>
            </Field>
          </div>
          {spaceBasis === "week" && (okDates
            ? <WeekPlanner from={from} to={to} reading={weekReading} onReading={r => { setWeekReading(r); setWeeks({}); }} plan={plan} weeks={weeks} onWeeks={setWeeks} />
            : <span style={noteStyle()}>Set Valid from and Valid to first.</span>)}
          <SpaceTimeline contract={contract} others={others.map(x => ({ ...x, clash: clashes.some(c => c.config.id === x.id) }))}
            current={okDates ? { from, to, label: `${isEdit ? "This one" : "New"} · ${spaceBasis === "week" ? plan.confirmed : teu || "?"} confirmed TEU${obRoom ? ` + ${obRoom} overbooking` : ""}${spaceBasis === "week" ? ", planned by ISO week" : ""}` } : null}
            bad={!!clashes.length || !!outsideMsg} />
          {!outsideMsg && okDates && (clashes.length ? (
            <div data-testid="scf-verdict" style={verdictStyle("bad")}>
              Overlaps {clashes.map(c => `${c.config.id} (${fmtDay(c.config.effectiveDate)}–${fmtDayY(c.config.endDate)}, ${c.config.allocatedTEU} TEU)`).join(", ")}: same {[...new Set(clashes.map(c => clashLabel(c.key, lines)))].join(", ")}, service and customer.
            </div>
          ) : (ticked.length || own.length || (pol && pod)) ? (
            <div data-testid="scf-verdict" style={verdictStyle("good")}>
              Nothing else holds {ticked.length + own.length > 1 ? "these lines" : ticked.length || own.length ? "this line" : `${pol} → ${pod}`} for {customer?.name || "any customer"}
              {effLoop ? `, service ${effLoop}` : services.length > 1 ? ", every service" : ""}, from {fmtDay(from)} to {fmtDayY(to)}.
            </div>
          ) : null)}
        </>) : <span style={noteStyle()}>The space shows here once the contract is picked.</span>}
      </NextFrame>

      {contract && (
        <FoldSection id="scf-extras" testId="scf-holds" label="Alerts, minimum and holds" open={extrasOpen} onToggle={() => setExtrasOpen(o => !o)}
          status={extrasBad ? <Tag color={HZ.crit}>check</Tag> : holdOwn ? <Tag color={HZ.warn}>own hold rule</Tag> : null}
          summary={<FactsPills testId="scf-holds-facts" items={[
            { label: "Alert at", value: `${thresh} %` },
            { label: "Minimum", value: minimumTEU == null ? "none" : `${minimumTEU} TEU`, warn: minBad },
            { label: "Holds", value: holdOwn ? `own: ${holdDaysStr} days, ${holdCutStr} before ETD, ${holdAction === "flag" ? "flag" : "release"}` : `CargoDesk's: ${HOLD_DAYS} days, ${CUTOFF_DAYS} before ETD`, warn: holdBad },
            { label: "Notes", value: notes.trim() ? "yes" : "none" },
          ]} />}>
          <div style={rowStyle()}>
            <Field label="Utilisation alert" width={300}>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <input type="range" min={10} max={100} step={5} value={thresh} aria-label="Utilisation alert threshold" data-testid="scf-alert"
                  onChange={e => setAlertThreshold(e.target.value)} style={{ flex: 1, accentColor: HZ.cyan }} />
                <b style={{ ...monoStyle(13, 700), minWidth: 48, textAlign: "right", color: HZ.text }}>{thresh} %</b>
              </div>
              <span style={noteStyle()}>An alert when the confirmed TEU reach this share of the space</span>
            </Field>
            <Field label="Minimum commitment" width={300}>
              <input type="number" min={0} data-testid="scf-minimum" value={minTeuStr} placeholder="No minimum set" aria-label="Minimum quantity commitment"
                onChange={e => setMinTeuStr(e.target.value)} style={inputStyle({ mono: true, bad: minBad })} />
              <span style={noteStyle(minBad ? "bad" : "")}>{minBad ? `Can't be above the ${periodTeu} TEU of the period` : "TEU you promised the carrier by the end of the period (optional)"}</span>
            </Field>
          </div>
          <Field label="Holds" width={760} tags={holdOwn && <Tag color={HZ.warn}>own rule</Tag>}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <div role="group" aria-label="Hold rule" style={segStyle()}>
                <button type="button" aria-pressed={!holdOwn} data-testid="scf-hold-cargodesk" onClick={() => setHoldOwn(false)} style={segBtnStyle(!holdOwn)}>CargoDesk's</button>
                <button type="button" aria-pressed={holdOwn} data-testid="scf-hold-own" onClick={() => setHoldOwn(true)} style={segBtnStyle(holdOwn)}>Own rule</button>
              </div>
              {holdOwn && (<>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, ...noteStyle() }}>
                  <input type="number" min={0} max={90} data-testid="scf-hold-days" value={holdDaysStr} aria-label="Hold for, days" onChange={e => setHoldDaysStr(e.target.value)}
                    style={{ ...inputStyle({ mono: true, bad: dayCount(holdDaysStr) === null }), width: 84 }} /><span>days held</span></span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, ...noteStyle() }}>
                  <input type="number" min={0} max={90} data-testid="scf-hold-cutoff" value={holdCutStr} aria-label="End before departure, days" onChange={e => setHoldCutStr(e.target.value)}
                    style={{ ...inputStyle({ mono: true, bad: dayCount(holdCutStr) === null }), width: 84 }} /><span>days before ETD at the latest</span></span>
                <div role="group" aria-label="When a hold ends" style={segStyle()}>
                  <button type="button" aria-pressed={holdAction === "release"} data-testid="scf-hold-action-release" onClick={() => setHoldAction("release")} style={segBtnStyle(holdAction === "release")}>Release the space</button>
                  <button type="button" aria-pressed={holdAction === "flag"} data-testid="scf-hold-action-flag" onClick={() => setHoldAction("flag")} style={segBtnStyle(holdAction === "flag")}>Flag only</button>
                </div>
              </>)}
            </div>
            <span style={noteStyle(holdBad ? "bad" : "")}>{holdBad ? "Hold days are whole days from 0 to 90"
              : holdOwn ? `A shipment holds its space for ${holdDaysStr} days after taking it and never later than ${holdCutStr} days before its departure, unless its booking request reaches the carrier first; then ${holdAction === "flag" ? "the space keeps counting and the shipment is flagged" : "the space goes back to the pool"}.`
              : `CargoDesk's rule: a shipment holds its space for ${HOLD_DAYS} days after taking it, never later than ${CUTOFF_DAYS} days before its departure, unless its booking request reaches the carrier first.`}</span>
          </Field>
          <Field label="Notes" width="full">
            <textarea data-testid="scf-notes" rows={3} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Contract caveats, rollover terms, special conditions…" style={textareaStyle()} />
          </Field>
        </FoldSection>
      )}

      {serverErr && <div data-testid="scf-server-error" style={verdictStyle("bad")}>{serverErr}</div>}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" data-testid="scf-save" disabled={!!why || isSaving} onClick={handleSave} style={ctaStyle({ disabled: !!why || isSaving })}>
          {isSaving && <Spinner size="sm" color="currentColor" />}
          {isSaving ? "Saving…" : isEdit ? "Save changes" : "Create space configuration"}
        </button>
        <button type="button" onClick={onCancel} style={pillBtnStyle()}>Cancel</button>
        {why && <span data-testid="scf-why" style={noteStyle()}>{why}</span>}
      </div>

      {finder && <ContractFinder carrier={carrierFrom === "typed" ? carrier : ""} onClose={() => setFinder(false)} onUse={(c, lineId) => { setFinder(false); pickContract(c, lineId); }} />}
      {routingDlg && (
        <AddRoutingModal initial={routingDlg.index >= 0 ? own[routingDlg.index] : null} lines={lines} own={own} editing={routingDlg.index}
          onClose={() => setRoutingDlg(null)}
          onSave={r => { setOwn(list => (routingDlg.index >= 0 ? list.map((o, i) => (i === routingDlg.index ? { ...o, ...r } : o)) : [...list, r])); setRoutingDlg(null); }} />
      )}
    </div>
  );
}
