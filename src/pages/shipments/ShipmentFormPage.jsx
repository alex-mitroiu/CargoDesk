import { useState, useEffect, useRef, useMemo } from "react";
import { toast } from "../../toast";
import useSaving from "../../hooks/useSaving";
import useUnsavedChanges, { revealElement } from "../../hooks/useUnsavedChanges";
import { T, STATUSES, INCOTERMS_2020, IMDG_CLASSES, BL_RELEASE_TYPES, teuOf, buildTeuLookup } from "../../tokens";
import { withFollowedPrincipal, principalHintText } from "../../utils/incotermPrincipal";
import { incotermFreightTerms, followFreightTerms } from "../../utils/paymentTerms";
import { api } from "../../api";
import { useAuth } from "../../AuthContext";
import Btn from "../../components/primitives/Btn";
import { Modal } from "../../components/primitives/Modal";
import DatePicker from "../../components/primitives/DatePicker";
import PortCombobox from "../../components/shared/PortCombobox";
import CarrierCombobox from "../../components/shared/CarrierCombobox";
import { inputBase, FIELD_CLASS, Inp, Sel, Textarea, Field, ContractTypeInput } from "../../components/primitives/Form";
import { useResizableColumns, ColResizer } from "../../components/primitives/useResizableColumns";
import { CommodityCombobox } from "../../components/shared/CommodityCombobox";
import CustomerCombobox from "../../components/shared/CustomerCombobox";
import OfficeCombobox from "../../components/shared/OfficeCombobox";
import Spinner from "../../components/primitives/Spinner";
import Pagination from "../../components/primitives/Pagination";
import InfoHint from "../../components/primitives/InfoHint";
import { ContainerTypeField } from "../../components/shared/ContainerTypePickerModal";
import SailingPickerModal from "../../components/shared/SailingPickerModal";
import { IconClose, IconWarning, IconPackage, IconPencil, IconCheck, IconRefresh, IconLock, IconAnchor, IconShip } from "../../components/primitives/Icon";
import { GPS_LOC_TYPE, formatLegPoint, isGpsLeg, legLocType, LOC_TYPE_OPTIONS } from "../../utils/legLocation";
import { legChainProblems, journeyOrder, ORDER_HELP } from "../../utils/legChain";
import useContractLineHubs from "../../hooks/useContractLineHubs";
import { countryCodeOf } from "../../utils/countryTag";
import useResolvedPortName from "../../hooks/useResolvedPortName";
import ConsumptionBar from "../../components/shared/ConsumptionBar";
import WhereToBookDialog, { OverageWarning } from "../../components/shared/WhereToBookDialog";
import useReasonCodes, { reasonReady, reasonText } from "../../hooks/useReasonCodes";
import { containersText, containersParam, fmtUsd } from "../../utils/steeringBooking";
import { suggestAlternatives, isFull, availableTEU } from "../../utils/spaceSuggestions";
import { applySailingToLegs as applySailingToLegsShared } from "../../utils/applySailingToLegs";
import { mainLegIndex } from "../../utils/mainLeg";
import { LegRoleChip } from "../../components/shared/LegRoles";

// ─── Draft Container Manager ──────────────────────────────────────────────────

const BLANK_DRAFT_CTR = () => ({
  _key: Date.now() + Math.random(),
  size: '', type: '',
  grossWeightKg: null, volumeCbm: null,
  hsCode: '', cargoDescription: '',
  isDg: false, dgClass: '',
  containerNumber: '', sealNumber: '',
});

const DraftCtrRow = ({ idx, ctr, onChange, onRemove }) => (
  <div data-testid={`shipment-form-draft-container-row-${ctr._key}`}
    style={{ background: T.bg, border: `1px solid ${T.border}`, borderRadius: 8, padding: "10px 12px" }}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
      <span style={{ fontFamily: T.mono, fontSize: 11, fontWeight: 700, color: T.textMuted }}>Container #{idx + 1}</span>
      <button type="button" onClick={onRemove} data-testid={`shipment-form-draft-container-remove-btn-${ctr._key}`}
        style={{ background: "none", border: "none", cursor: "pointer", color: T.textMuted, fontSize: 14, padding: "0 2px", lineHeight: 1,
          display: "inline-flex", alignItems: "center" }}><IconClose size={12} /></button>
    </div>
    <div style={{ display: "grid", gridTemplateColumns: "163px 1fr 1fr 1fr", gap: 10, marginBottom: 8 }}>
      <div data-testid={`shipment-form-draft-container-type-${ctr._key}`}>
        <div style={{ fontFamily: T.body, fontSize: 10.5, color: T.textMuted, fontWeight: 600,
          textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 5 }}>Container Type</div>
        <ContainerTypeField size={ctr.size} type={ctr.type} label={null}
          onChange={opt => { onChange('size', opt?.size || ''); onChange('type', opt?.type || ''); }} />
      </div>
      <div data-testid={`shipment-form-draft-container-weight-${ctr._key}`}>
        <Inp label="Weight (kg)" value={ctr.grossWeightKg != null ? String(ctr.grossWeightKg) : ''} mono
          onChange={v => onChange('grossWeightKg', v === '' ? null : parseFloat(v) || null)} placeholder="18000" />
      </div>
      <div data-testid={`shipment-form-draft-container-volume-${ctr._key}`}>
        <Inp label="Volume (CBM)" value={ctr.volumeCbm != null ? String(ctr.volumeCbm) : ''} mono
          onChange={v => onChange('volumeCbm', v === '' ? null : parseFloat(v) || null)} placeholder="28" />
      </div>
      <div data-testid={`shipment-form-draft-container-hscode-${ctr._key}`}>
        <Inp label="HS Code" value={ctr.hsCode} mono
          onChange={v => onChange('hsCode', v)} placeholder="e.g. 8471.30" />
      </div>
    </div>
    <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
      <div data-testid={`shipment-form-draft-container-description-${ctr._key}`} style={{ flex: 1 }}>
        <Inp label="Cargo Description" value={ctr.cargoDescription}
          onChange={v => onChange('cargoDescription', v)} placeholder="e.g. Electronics components" />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, paddingTop: 20 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer",
          fontFamily: T.body, fontSize: 13, color: T.text, userSelect: "none", whiteSpace: "nowrap" }}>
          <input type="checkbox" checked={ctr.isDg} data-testid={`shipment-form-draft-container-dg-checkbox-${ctr._key}`}
            onChange={e => { onChange('isDg', e.target.checked); if (!e.target.checked) onChange('dgClass', ''); }}
            style={{ accentColor: T.accent }} />
          DG Cargo
        </label>
        {ctr.isDg && (
          <select value={ctr.dgClass} data-testid={`shipment-form-draft-container-dgclass-select-${ctr._key}`}
            onChange={e => onChange('dgClass', e.target.value)}
            style={{ ...inputBase, fontFamily: T.body, fontSize: 13, cursor: "pointer" }}>
            <option value="">Select class…</option>
            {IMDG_CLASSES.map(c => <option key={c.code} value={c.code}>{c.label} — {c.name}</option>)}
          </select>
        )}
      </div>
    </div>
  </div>
);

const DraftContainerManagerModal = ({ containers, onSave, onClose }) => {
  const [items, setItems] = useState(() =>
    containers.length > 0
      ? containers.map(c => ({ ...c, _key: Math.random() }))
      : [BLANK_DRAFT_CTR()]
  );
  const add    = () => setItems(p => [...p, BLANK_DRAFT_CTR()]);
  const remove = key => setItems(p => p.filter(c => c._key !== key));
  const update = (key, field, value) =>
    setItems(p => p.map(c => c._key === key ? { ...c, [field]: value } : c));

  return (
    <Modal title="Manage Containers" onClose={onClose} width={700}>
      <div data-testid="shipment-form-draft-container-manager" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {items.map((ctr, idx) => (
          <DraftCtrRow key={ctr._key} idx={idx} ctr={ctr}
            onChange={(f, v) => update(ctr._key, f, v)}
            onRemove={() => remove(ctr._key)} />
        ))}
        <div>
          <Btn variant="secondary" onClick={add} data-testid="shipment-form-draft-container-add-btn">+ Add Container</Btn>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8,
          borderTop: `1px solid ${T.border}`, paddingTop: 12, marginTop: 4 }}>
          <Btn variant="secondary" onClick={onClose} data-testid="shipment-form-draft-container-cancel-btn">Cancel</Btn>
          <Btn onClick={() => onSave(items.map(({ _key, ...rest }) => rest))} data-testid="shipment-form-draft-container-done-btn">Done</Btn>
        </div>
      </div>
    </Modal>
  );
};

// ─── Contract Picker Modal ────────────────────────────────────────────────────
// The contract search (Central): the space configurations and contracts that fit the route, the date and the cargo, each
// contract priced for the shipment's own containers (S10: GET /api/contracts/match with the shipment or its typed containers
// gives `price`, lib/contract-price.js; phase 2 of TKT-DSWSBQ, §8.72). A contract that can't price a container type can't be
// taken from here (S10c). Where a Lane Steering line covers the lane it opens as Where to book (WhereToBookDialog); "Don't use
// the steering: search contracts…" comes back here with its reason, unsteered: no space configuration is offered or counted (D1).
// A space configuration past its space and overbooking only warns ("<carrier> may reject this booking", S4/S7); no overage
// reason is asked any more. Everything booked here carries bookedFrom "search" (lib/steering-booking.js checks it again).
// onSelectContract(c, booking) / onSelectAllocation(alloc, booking) / onBookSteered(choice): booking = the save's fields
// { bookedFrom, spaceSkipReason, spaceSkipNote, spaceSelection, steeringReasonCode, steeringReasonNote, steeringReason,
// overageAcknowledged }; choice = WhereToBookDialog's.

// One labeled pill per search criterion actually sent to GET /api/contracts/match — see
// ContractPickerModal's own "Search Terms" section below for why this exists.
const SearchTermChip = ({ label, value }) => !value ? null : (
  <div style={{ display: "flex", alignItems: "center", gap: 5, background: T.bg,
    border: `1px solid ${T.border}`, borderRadius: 5, padding: "3px 9px" }}>
    <span style={{ fontFamily: T.body, fontSize: 9.5, color: T.textMuted, fontWeight: 700,
      textTransform: "uppercase", letterSpacing: ".04em" }}>{label}</span>
    <span style={{ fontFamily: T.mono, fontSize: 11.5, color: T.text, fontWeight: 700 }}>{value}</span>
  </div>
);

// A configuration's figures for the overage warning and the "into the overbooking" note (the server's rule: free = space −
// confirmed − pending; room = free + the overbooking).
const allocFacts = (a, teu) => {
  const space = Number(a.spaceTEU ?? a.allocatedTEU) || 0, overbook = Number(a.overbookTEU) || 0;
  const confirmed = Number(a.confirmedTEU) || 0, pending = Number(a.pendingTEU) || 0;
  const free = space - confirmed - pending, room = free + overbook;
  return { space, overbook, confirmed, pending, others: confirmed + pending, free, room,
    into: overbook > 0 && teu > Math.max(0, free) ? Math.min(teu, room) - Math.max(0, free) : 0, over: Math.max(0, teu - Math.max(0, room)) };
};

// whereToBook: the steering answer (GET /api/where-to-book); undefined while it is being asked, null when there is none.
export const ContractPickerModal = ({ pol, pod, matches, allocs, shipmentTEU = 0, cargo = {}, searchCriteria = null, currentSelection = null, onSelectContract, onSelectAllocation, onBookSteered, onClose, onBack,
  whereToBook, shipmentLabel = "" }) => {
  const [expandedGroups, setExpandedGroups] = useState(new Set());
  const [skipMode,       setSkipMode]       = useState(false);
  const [skip,           setSkip]           = useState({ code: "", note: "" });   // the space_skip reason code (+ its note)
  const [skipDone,       setSkipDone]       = useState(false);
  const [warn,           setWarn]           = useState(null); // { alloc, facts } while the overage warning is open
  // Clicking a card no longer commits immediately — it stages a pick, shown highlighted with a
  // Confirm Selection / Cancel bar, so a single click can't fire the real onSelectContract/
  // onSelectAllocation side effects (which, from the Schedules page, chain straight into a
  // sailing search) by accident.
  const [stagedPick, setStagedPick] = useState(null); // { type: "contract", c } | { type: "alloc", alloc, selection, overageAcknowledged }
  const [unsteered,  setUnsteered]  = useState(null); // { code, note, text } after "Don't use the steering"
  const [lastReason, setLastReason] = useState(null); // the reason given last, kept when it is changed
  const [whyAgain,   setWhyAgain]   = useState(false);
  const [openLines,  setOpenLines]  = useState(() => new Set());
  const skipCodes = useReasonCodes("space_skip").rows;

  const steered        = !!whereToBook?.line;
  const isLoading      = matches === null || allocs === null || whereToBook === undefined;
  const hasAllocs      = !unsteered && allocs && allocs.length > 0;
  const contractsLocked = hasAllocs && !skipDone;
  const containers     = cargo.containers || [];
  const ctrLabel       = containersText(containers);
  const teu            = shipmentTEU || whereToBook?.teu || 0;

  // currentSelection identifies what's already assigned to the shipment (contractId+routingId,
  // or allocationId when linked to a space config) so the matching card can be shown as already
  // picked instead of a plain, still-clickable option — re-clicking it would otherwise re-run
  // the whole "contract just picked" flow (including the Schedules page's chained sailing
  // search) for a selection that hasn't actually changed.
  const isCurrentContract = c => !!currentSelection && !currentSelection.allocationId &&
    currentSelection.contractId === c.id && (currentSelection.routingId || "") === (c.routingId || "");
  const isCurrentAlloc = alloc => !!currentSelection && !!currentSelection.allocationId &&
    currentSelection.allocationId === alloc.id;

  // Auto-expand the grouped-routing card containing the current selection once real data
  // arrives, so it's visible without an extra click — seeds expandedGroups once rather than
  // forcing it open forever, so the user's own collapse/expand toggle still works afterward.
  useEffect(() => {
    if (!currentSelection?.contractId || !matches) return;
    const num = matches.find(c => c.id === currentSelection.contractId)?.contractNumber;
    if (num) setExpandedGroups(prev => prev.has(num) ? prev : new Set(prev).add(num));
  }, [matches, currentSelection?.contractId]);

  // Where a steering line covers the lane: Where to book first; the list below only after "Don't use the steering".
  if (steered && !unsteered && !isLoading) {
    return (
      <WhereToBookDialog answer={whereToBook} shipmentLabel={shipmentLabel} containersLabel={ctrLabel} teu={teu}
        currentContractId={currentSelection?.contractId || ""} currentAllocationId={currentSelection?.allocationId || ""}
        startMode={whyAgain ? "why" : "steer"} reason={lastReason}
        onBook={choice => onBookSteered?.(choice)}
        onSearch={r => { setUnsteered(r); setLastReason(r); setWhyAgain(false); setStagedPick(null); }} onBack={onBack || null} onClose={onClose} />
    );
  }

  const kindBadge = kind => kind === "exact"
    ? { label: "Exact match",     bg: T.success + "22", color: T.success }
    : { label: "Via linked port", bg: T.info    + "22", color: T.info    };

  // The server's price for the shipment's containers (S10); complete only when every type is priced and converted.
  const priceOf   = c => c?.price || null;
  const totalOf   = c => (priceOf(c)?.complete ? priceOf(c).totalUsd : null);
  const unpriced  = c => !!priceOf(c)?.missing?.length;
  // A space configuration is priced as its contract (on its matched routing line when the search found it).
  const allocPrice = a => priceOf((matches || []).find(m => m.id === a.contractId && (m.routingId || "") === (a.matchedRoutingId || ""))
    || (matches || []).find(m => m.id === a.contractId));
  const toggleLines = key => setOpenLines(s => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });

  const skipReady = reasonReady(skipCodes, skip.code, skip.note);
  const bookingFor = p => ({
    bookedFrom: "search",
    spaceSkipReason: p.type === "contract" && hasAllocs && skipDone ? skip.code : "",
    spaceSkipNote: p.type === "contract" && hasAllocs && skipDone ? skip.note.trim() : "",
    spaceSelection: p.type === "alloc" ? p.selection || "direct" : "",
    spaceOverageReason: "",
    steeringReasonCode: unsteered?.code || "", steeringReasonNote: unsteered?.note || "", steeringReason: unsteered?.text || "",
    overageAcknowledged: !!p.overageAcknowledged,
  });
  const commit = p => p.type === "contract" ? onSelectContract(p.c, bookingFor(p)) : onSelectAllocation(p.alloc, bookingFor(p));

  const allocLabel = a => a.contract?.contractRef || `${a.pol} → ${a.pod}`;
  const accountLabel = a => !a.contract ? "" : a.contract.namedAccountId ? (a.contract.namedAccount || "named account") : "all accounts";
  const chip = (ok, label, key) => (
    <span key={key} style={{ fontFamily: T.body, fontSize: 11, fontWeight: 600, borderRadius: 999, padding: "2px 9px",
      color: ok ? T.success : T.danger, border: `1px solid ${ok ? T.success : T.danger}66` }}>{ok ? "✓" : "✗"} {label}</span>
  );
  const priceTag = (p, size = 20) => !p
    ? <span style={{ fontFamily: T.mono, fontSize: 13, color: T.textMuted }}>—</span>
    : p.complete ? null
    : <span style={{ fontFamily: T.mono, fontSize: size - 6, fontWeight: 700, color: T.danger }}>Incomplete</span>;
  const linesPanel = (p, key) => openLines.has(key) && p && (
    <div data-testid={`shipment-form-contract-picker-lines-${key}`} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto auto", gap: "3px 12px",
      padding: "8px 12px", borderRadius: 8, background: T.surface, border: `1px solid ${T.border}`, fontFamily: T.body, fontSize: 12, color: T.text }}>
      {p.lines.map((l, i) => (
        <span key={i} style={{ display: "contents" }}>
          <span>{l.label}</span><span style={{ fontFamily: T.mono, color: T.textMuted }}>{l.detail}</span>
          <b style={{ fontFamily: T.mono, textAlign: "right", color: l.usd == null ? T.danger : T.text }}>{l.usd == null ? l.note : fmtUsd(l.usd)}</b>
        </span>
      ))}
      {p.missing.map(t => (
        <span key={`m-${t}`} style={{ display: "contents" }}><span style={{ color: T.danger }}>No {t} rate</span><span /><b style={{ fontFamily: T.mono, textAlign: "right", color: T.danger }}>—</b></span>
      ))}
      <span style={{ fontWeight: 700 }}>Buy{ctrLabel ? ` for ${ctrLabel}` : ""}</span><span />
      <b style={{ fontFamily: T.mono, textAlign: "right" }}>{p.complete ? fmtUsd(p.totalUsd) : "incomplete"}</b>
    </div>
  );
  const linesBtn = (p, key) => p && (
    <button type="button" aria-expanded={openLines.has(key)} onClick={() => toggleLines(key)} data-testid={`shipment-form-contract-picker-lines-btn-${key}`}
      style={{ alignSelf: "flex-start", background: "none", border: `1px solid ${T.border}`, borderRadius: 999, cursor: "pointer", color: T.text,
        fontFamily: T.body, fontSize: 11, padding: "2px 10px" }}>{openLines.has(key) ? "Hide lines" : "Lines"}</button>
  );

  // Another reference under the same contract number that could take this shipment instead.
  const renderSuggestion = s => {
    const a = s.alloc;
    const delta = s.rateDelta;
    return (
      <div key={a.id} data-testid={`shipment-form-contract-picker-suggestion-${a.id}`}
        style={{ border: `1px solid ${s.fits ? T.success : T.border}`, background: s.fits ? T.success + "10" : "transparent",
          borderRadius: 8, padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8, opacity: s.fits ? 1 : 0.75 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontFamily: T.mono, fontSize: 12.5, fontWeight: 700, color: T.text }}>{allocLabel(a)}</span>
          <span style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted }}>· {accountLabel(a)}</span>
          <span style={{ background: (s.fits ? T.success : T.textMuted) + "22", color: s.fits ? T.success : T.textMuted,
            padding: "2px 8px", borderRadius: 4, fontSize: 10, fontWeight: 700 }}>{s.fits ? "Suggested" : "Not suitable"}</span>
          <span style={{ flex: 1 }} />
          {s.fits && !unpriced({ price: allocPrice(a) }) && (
            <Btn size="sm" onClick={() => setStagedPick({ type: "alloc", alloc: a, selection: "suggested" })}
              data-testid={`shipment-form-contract-picker-suggestion-${a.id}-use-btn`}>Use {allocLabel(a)}</Btn>
          )}
        </div>
        <div style={{ fontFamily: T.body, fontSize: 11.5, color: T.textMuted }}>
          {a.pol} → {a.pod} · Valid {a.effectiveDate} → {a.endDate} · {a.spaceBasis === "week" ? `Week ${a.weekNumber}: ${a.spaceTEU ?? a.allocatedTEU} TEU` : `${a.allocatedTEU} TEU`} · {a.confirmedTEU} confirmed{a.pendingTEU ? ` · ${a.pendingTEU} pending` : ""}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {(s.fits ? s.checks : s.checks.filter(c => !c.ok)).map((c, i) => chip(c.ok, c.label, i))}
          {s.fits && delta && (
            <span style={{ fontFamily: T.body, fontSize: 11, fontWeight: 600, borderRadius: 999, padding: "2px 9px",
              color: T.warning, border: `1px solid ${T.warning}66` }}>
              {Object.entries(delta.perType).map(([t, d]) => `${d > 0 ? "+" : "−"}${Math.abs(d).toLocaleString("en-US")} ${delta.currency} per ${t}`).join(", ")}
              {` (${delta.total > 0 ? "+" : "−"}${Math.abs(delta.total).toLocaleString("en-US")} on this shipment)`}
            </span>
          )}
        </div>
      </div>
    );
  };

  const renderAllocCard = alloc => {
    const f = allocFacts(alloc, teu);
    const short = isFull(alloc, teu);
    const past = teu > 0 && f.over > 0;
    const isCurrent = isCurrentAlloc(alloc);
    const isStaged = stagedPick?.type === "alloc" && stagedPick.alloc.id === alloc.id;
    const k       = kindBadge(alloc.matchKind);
    const alts    = short && !isCurrent ? suggestAlternatives(allocs, alloc, { ...cargo, shipmentTEU: teu }) : [];
    const fitting = alts.filter(s => s.fits);
    const p = allocPrice(alloc);
    const blocked = unpriced({ price: p });
    return (
      <div key={alloc.id} data-testid={`shipment-form-contract-picker-alloc-${alloc.id}`}
        style={{ background: T.bg, border: `1px solid ${isCurrent || isStaged ? T.accent : T.border}`, borderRadius: 8, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontFamily: T.mono, fontSize: 13, color: T.accent, fontWeight: 700 }}>{alloc.carrierCode}</span>
          <span style={{ fontFamily: T.mono, fontSize: 12, color: T.text }}>{alloc.pol} → {alloc.pod}</span>
          <span style={{ background: k.bg, color: k.color, padding: "2px 8px", borderRadius: 4, fontSize: 10, fontWeight: 700 }}>{k.label}</span>
          {isCurrent && (
            <span style={{ background: T.accent + "22", color: T.accent, padding: "2px 8px", borderRadius: 4, fontSize: 10, fontWeight: 700,
              display: "inline-flex", alignItems: "center", gap: 3 }}><IconCheck size={10} />Currently selected</span>
          )}
          {isStaged && (
            <span style={{ background: T.success + "22", color: T.success, padding: "2px 8px", borderRadius: 4, fontSize: 10, fontWeight: 700,
              display: "inline-flex", alignItems: "center", gap: 3 }}><IconCheck size={10} />Selected — confirm below</span>
          )}
          <span style={{ flex: 1 }} />
          {p?.complete && <span data-testid={`shipment-form-contract-picker-alloc-${alloc.id}-buy`} style={{ fontFamily: T.mono, fontSize: 16, fontWeight: 700, color: T.text }}>{fmtUsd(p.totalUsd)}</span>}
          {p && !p.complete && priceTag(p, 20)}
        </div>
        <div style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted }}>
          {alloc.contractNumber ? <>Contract <span style={{ fontFamily: T.mono, color: T.text }}>{alloc.contractNumber}</span>{" · "}</> : null}
          {alloc.contract?.contractRef ? <>Ref <span style={{ fontFamily: T.mono, color: T.text }}>{alloc.contract.contractRef}</span>{" · "}</> : null}
          {alloc.contract ? <>{accountLabel(alloc)}{" · "}</> : null}
          Valid {alloc.effectiveDate} → {alloc.endDate}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
          <div style={{ display: "flex", gap: 14, fontFamily: T.mono, fontSize: 11, flexWrap: "wrap" }}>
            {alloc.spaceBasis === "week" && <span data-testid={`shipment-form-contract-picker-alloc-${alloc.id}-week`} style={{ color: T.accent, fontWeight: 700 }}>Week {alloc.weekNumber}</span>}
            <span style={{ color: T.text, fontWeight: 600 }}>{alloc.spaceTEU ?? alloc.allocatedTEU} TEU{alloc.spaceBasis === "week" ? " that week" : ""} allocated</span>
            <span style={{ color: T.textMuted }}>{alloc.confirmedTEU} confirmed</span>
            {alloc.pendingTEU > 0 && <span style={{ color: T.warning }}>{alloc.pendingTEU} pending</span>}
            {alloc.rejectedTEU > 0 && <span style={{ color: T.danger }}>{alloc.rejectedTEU} rejected</span>}
            <span style={{ color: availableTEU(alloc) > 0 ? T.success : T.danger, fontWeight: 700 }}
              title="Allocated − confirmed − pending">{availableTEU(alloc)} available</span>
            {f.overbook > 0 && <span data-testid={`shipment-form-contract-picker-alloc-${alloc.id}-overbook`} style={{ color: T.warning }}>+{f.overbook} overbooking</span>}
          </div>
          <ConsumptionBar allocated={alloc.spaceTEU ?? alloc.allocatedTEU} confirmed={alloc.confirmedTEU}
            pending={alloc.pendingTEU} rejected={alloc.rejectedTEU} height={6} width="100%" />
        </div>
        {blocked && (
          <div data-testid={`shipment-form-contract-picker-alloc-${alloc.id}-unpriced`} style={{ fontFamily: T.body, fontSize: 12, color: T.danger }}>
            {`The contract does not support the following container types: ${p.missing.join(", ")}.`}
          </div>
        )}
        {linesBtn(p, alloc.id)}{linesPanel(p, alloc.id)}
        {short && !isCurrent && !past && f.into > 0 && (
          <div data-testid={`shipment-form-contract-picker-alloc-${alloc.id}-into-overbooking`}
            style={{ background: T.warning + "12", border: `1px solid ${T.warning}44`, borderRadius: 6, padding: "8px 12px", fontFamily: T.body, fontSize: 12, color: T.text }}>
            {f.into} of the {teu} TEU go into this configuration's overbooking (+{f.overbook}). Allowed: it is booked with no warning, and History says so.
          </div>
        )}
        {past && !isCurrent && (
          <>
            <div data-testid={`shipment-form-contract-picker-alloc-${alloc.id}-full-banner`}
              style={{ background: T.warning + "15", border: `1px solid ${T.warning}55`, borderRadius: 6, padding: "10px 12px",
                fontFamily: T.body, fontSize: 12, color: T.text, display: "flex", alignItems: "center", gap: 6 }}>
              <IconWarning size={12} style={{ color: T.warning }} />
              <span>
                {availableTEU(alloc) > 0 ? `Only ${availableTEU(alloc)} TEU available` : "No space available"}{alloc.pendingTEU > 0 ? ` (${alloc.pendingTEU} pending counted)` : ""}{f.overbook ? `, ${Math.max(0, Math.min(f.overbook, f.room))} left in the overbooking` : ""} — this shipment is {teu} TEU.
                {fitting.length > 0 && <> <strong>{fitting.length} other reference{fitting.length !== 1 ? "s" : ""}</strong> under the same contract number fit{fitting.length === 1 ? "s" : ""} this shipment.</>}
              </span>
            </div>
            {alts.map(renderSuggestion)}
          </>
        )}
        {past && !isCurrent ? (
          <Btn variant="secondary" disabled={blocked} onClick={() => !blocked && setWarn({ alloc, facts: f })}
            data-testid={`shipment-form-contract-picker-alloc-${alloc.id}-overbook-btn`}
            style={{ alignSelf: "flex-start" }}>Book here anyway</Btn>
        ) : (
          <Btn disabled={isCurrent || blocked} onClick={() => !isCurrent && !blocked && setStagedPick({ type: "alloc", alloc, selection: "direct" })}
            data-testid={`shipment-form-contract-picker-alloc-${alloc.id}-select-btn`}
            style={{ alignSelf: "flex-start" }}>
            {isCurrent ? "Currently selected" : isStaged ? "Selected — confirm below" : "Select this configuration"}
          </Btn>
        )}
      </div>
    );
  };

  const sorted = matches ? [...matches].sort((a, b) => (totalOf(a) ?? Infinity) - (totalOf(b) ?? Infinity)) : null;
  const pricedTotals = sorted ? sorted.map(totalOf).filter(v => v != null) : [];
  const lowestTotal = pricedTotals.length ? Math.min(...pricedTotals) : null;

  const groups = sorted ? (() => {
    const map = new Map();
    for (const c of sorted) {
      if (!map.has(c.contractNumber)) map.set(c.contractNumber, []);
      map.get(c.contractNumber).push(c);
    }
    return [...map.values()];
  })() : null;

  const toggleGroup = num =>
    setExpandedGroups(prev => { const next = new Set(prev); next.has(num) ? next.delete(num) : next.add(num); return next; });

  const renderCard = (c, { indented = false } = {}) => {
    const k     = kindBadge(c.matchKind);
    const p     = priceOf(c);
    const total = totalOf(c);
    const blocked = unpriced(c);
    const isBest = !contractsLocked && lowestTotal !== null && total === lowestTotal && pricedTotals.length > 1;
    const isCurrent = isCurrentContract(c);
    const isStaged = stagedPick?.type === "contract" && stagedPick.c.id === c.id && (stagedPick.c.routingId || "") === (c.routingId || "");
    const disabled = contractsLocked || isCurrent || blocked;
    const borderColor = isStaged ? T.success : isCurrent ? T.accent : (isBest ? T.success + "88" : T.border);
    const key = `${c.id}-${c.routingId || ""}`;
    return (
      <div key={key} style={{ display: "flex", flexDirection: "column", gap: 6, ...(indented && { marginLeft: 16, width: "calc(100% - 16px)" }) }}>
        <button type="button" data-testid={`shipment-form-contract-picker-contract-${c.id}`} data-unpriced={blocked || undefined}
          onClick={() => !disabled && setStagedPick({ type: "contract", c })}
          disabled={disabled} title={blocked ? `The contract does not support the following container types: ${p.missing.join(", ")}.` : undefined}
          style={{
            display: "flex", alignItems: "center", gap: 14, width: "100%",
            padding: "12px 14px", background: T.bg, textAlign: "left",
            border: `1px solid ${borderColor}`,
            borderRadius: 8, cursor: disabled ? "not-allowed" : "pointer",
            opacity: contractsLocked ? 0.45 : 1,
            ...(indented && { borderLeft: `3px solid ${T.accent}22` }),
          }}
          onMouseEnter={e => { if (!disabled) e.currentTarget.style.borderColor = T.accent; }}
          onMouseLeave={e => { e.currentTarget.style.borderColor = borderColor; }}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {!indented && <span style={{ fontFamily: T.mono, fontSize: 14, color: T.accent, fontWeight: 700 }}>{c.contractNumber}</span>}
              {c.contractRef
                ? <span style={{ fontFamily: T.mono, fontSize: indented ? 13 : 12, fontWeight: indented ? 700 : 400, color: indented ? T.accent : T.text }}>{c.contractRef}</span>
                : indented && !c.routing && <span style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted, fontStyle: "italic" }}>No reference</span>}
              {/* A named routing (e.g. "Via Rotterdam" vs "Via Hamburg") is what actually
                  distinguishes two priced options on the SAME contract — surfaced prominently
                  since contractRef alone would show identically for both. */}
              {c.routing?.name && (
                <span style={{ fontFamily: T.body, fontSize: 13, fontWeight: 600, color: T.accent }}>
                  {c.routing.name}
                </span>
              )}
              {c.namedAccount && <span style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted }}>{c.namedAccount}</span>}
              <span style={{ background: k.bg, color: k.color, padding: "2px 8px", borderRadius: 4, fontSize: 10, fontWeight: 700 }}>{k.label}</span>
              {unsteered && whereToBook?.options?.some(o => o.contractId === c.id) && (
                <span style={{ background: T.textMuted + "22", color: T.textMuted, padding: "2px 8px", borderRadius: 4, fontSize: 10, fontWeight: 700 }}>
                  #{whereToBook.options.find(o => o.contractId === c.id).rank} on the steering</span>
              )}
              {isCurrent && (
                <span style={{ background: T.accent + "22", color: T.accent, padding: "2px 8px", borderRadius: 4, fontSize: 10, fontWeight: 700,
                  display: "inline-flex", alignItems: "center", gap: 3 }}><IconCheck size={10} />Currently selected</span>
              )}
              {isStaged && (
                <span style={{ background: T.success + "22", color: T.success, padding: "2px 8px", borderRadius: 4, fontSize: 10, fontWeight: 700,
                  display: "inline-flex", alignItems: "center", gap: 3 }}><IconCheck size={10} />Selected — confirm below</span>
              )}
              {isBest && <span style={{ background: T.success + "22", color: T.success, padding: "2px 8px", borderRadius: 4, fontSize: 10, fontWeight: 700 }}>Best rate</span>}
            </div>
            <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
              <span style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted }}>Valid {c.validFrom} → {c.validTo}</span>
              {c.routing?.transitDays > 0 && (
                <span style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted }}>{c.routing.transitDays}d transit</span>
              )}
            </div>
            {blocked && (
              <span data-testid={`shipment-form-contract-picker-contract-${c.id}-unpriced`} style={{ fontFamily: T.body, fontSize: 12, color: T.danger }}>
                {`The contract does not support the following container types: ${p.missing.join(", ")}.`}
              </span>
            )}
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, flexShrink: 0, minWidth: 80 }}>
            {total !== null
              ? <span data-testid={`shipment-form-contract-picker-contract-${c.id}-buy`} style={{ fontFamily: T.mono, fontSize: 20, fontWeight: 700, color: isBest ? T.success : T.text }}>{fmtUsd(total)}</span>
              : priceTag(p, 20)}
            <span style={{ fontFamily: T.mono, fontSize: 11, color: T.textMuted }}>{p ? `${c.carrierCode} · buy ${ctrLabel}` : c.carrierCode}</span>
          </div>
        </button>
        {linesBtn(p, key)}{linesPanel(p, key)}
      </div>
    );
  };

  const reasonLabel = skipCodes.find(r => r.code === skip.code)?.label || skip.code;
  const changeReason = () => { setWhyAgain(true); setUnsteered(null); setStagedPick(null); };

  return (
    <Modal title={`${unsteered ? "Search contracts" : "Select Contract"} — ${pol} → ${pod}`} onClose={onClose} width={680} data-testid="shipment-form-contract-picker-modal">
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {onBack && !unsteered && (
          <button type="button" onClick={onBack} data-testid="shipment-form-contract-picker-back-btn"
            style={{ alignSelf: "flex-start", background: T.bg, border: `1px solid ${T.border}`,
              borderRadius: 7, cursor: "pointer", color: T.text, fontFamily: T.body, fontSize: 12,
              fontWeight: 600, padding: "6px 12px", marginBottom: 2 }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = T.accent; e.currentTarget.style.color = T.accent; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = T.border; e.currentTarget.style.color = T.text; }}>
            ← Change contract type (SPOT / Pending / Customer Own)
          </button>
        )}
        {/* Without the steering (S8, D1): the reason given, and how to change it or go back to Where to book. */}
        {unsteered && (
          <div data-testid="shipment-form-contract-picker-unsteered" style={{ display: "flex", flexDirection: "column", gap: 8, padding: "10px 14px", borderRadius: 8,
            background: T.warning + "14", border: `1px solid ${T.warning}55`, fontFamily: T.body, fontSize: 12.5, color: T.text, lineHeight: 1.5 }}>
            <span>Without the steering · reason: <strong data-testid="shipment-form-contract-picker-unsteered-reason">{unsteered.text}</strong>. A contract taken from here is booked
              unsteered: no space configuration counts it, even on a contract the steering uses, and History logs "Booked without steering".</span>
            <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Btn size="sm" variant="secondary" onClick={changeReason} data-testid="shipment-form-contract-picker-unsteered-change">Change the reason</Btn>
              <Btn size="sm" variant="secondary" onClick={() => { setUnsteered(null); setStagedPick(null); }} data-testid="shipment-form-contract-picker-unsteered-back">Back to the steering</Btn>
            </span>
          </div>
        )}
        {/* Search Terms — direct request: show exactly what GET /api/contracts/match was called
            with, both so the operator can see why a given contract is (or isn't) showing up, and
            so a real mismatch is easy to diagnose later without re-deriving these from scratch.
            Shown even while isLoading — the criteria are already known before the response is. */}
        {searchCriteria && (
          <div style={{ background: T.surface, border: `1px solid ${T.border}`, borderRadius: 8,
            padding: "10px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontFamily: T.body, fontSize: 10.5, color: T.textMuted, fontWeight: 700,
              textTransform: "uppercase", letterSpacing: ".08em" }}>Search Terms</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              <SearchTermChip label="POL" value={searchCriteria.pol} />
              <SearchTermChip label="POD" value={searchCriteria.pod} />
              <SearchTermChip label="Cargo Ready" value={searchCriteria.crd} />
              <SearchTermChip label="Carrier" value={searchCriteria.carrierCode} />
              <SearchTermChip label="Containers" value={ctrLabel} />
              <SearchTermChip label="POL Haulage" value={searchCriteria.needsPolHaulage ? haulageChip(searchCriteria.pkuLocation, searchCriteria.pkuLocType, searchCriteria.pkuMode) : null} />
              <SearchTermChip label="POD Haulage" value={searchCriteria.needsPodHaulage ? haulageChip(searchCriteria.delLocation, searchCriteria.delLocType, searchCriteria.delMode) : null} />
            </div>
            {!containers.length && (
              <span data-testid="shipment-form-contract-picker-no-containers" style={{ fontFamily: T.body, fontSize: 11.5, color: T.textMuted }}>
                Add the containers to see each contract's buy price for them.
              </span>
            )}
          </div>
        )}
        {isLoading && <div style={{ padding: 40, display: "flex", justifyContent: "center" }}><Spinner /></div>}
        {!isLoading && (
          <>
            {hasAllocs && (
              <>
                <div style={{ fontFamily: T.body, fontSize: 12, fontWeight: 600, color: T.text,
                  display: "flex", alignItems: "center", gap: 5 }}><IconPackage size={13} />Space Configurations</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{allocs.map(renderAllocCard)}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "2px 0" }}>
                  <div style={{ flex: 1, height: 1, background: T.border }} />
                  <span style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted }}>or</span>
                  <div style={{ flex: 1, height: 1, background: T.border }} />
                </div>
                {/* Skipping the space configurations needs a reason code for space_skip (Master Data → Reason codes; D3: only
                    where no steering covers the lane). */}
                {!skipMode ? (
                  <button type="button" onClick={() => setSkipMode(true)} data-testid="shipment-form-contract-picker-skip-start-btn"
                    style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 14px",
                      background: T.surface, border: `1px solid ${T.border}`, borderRadius: 8,
                      cursor: "pointer", color: T.textMuted, fontFamily: T.body, fontSize: 13, textAlign: "left" }}
                    onMouseEnter={e => { e.currentTarget.style.borderColor = T.accent; e.currentTarget.style.color = T.text; }}
                    onMouseLeave={e => { e.currentTarget.style.borderColor = T.border; e.currentTarget.style.color = T.textMuted; }}>
                    <span style={{ fontSize: 14 }}>↷</span>
                    <span>Skip space configurations — choose a contract directly</span>
                  </button>
                ) : !skipDone ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "12px 14px", background: T.surface, border: `1px solid ${T.border}`, borderRadius: 8 }}>
                    <div style={{ fontFamily: T.body, fontSize: 12, fontWeight: 600, color: T.text }}>Reason for skipping</div>
                    <select value={skip.code} onChange={e => {
                        const code = e.target.value, r = skipCodes.find(x => x.code === code);
                        setSkip({ code, note: "" });
                        if (r && !r.needsNote) setSkipDone(true);
                      }}
                      data-testid="shipment-form-contract-picker-skip-reason-select"
                      style={{ ...inputBase, fontFamily: T.body, fontSize: 13 }}>
                      <option value="">Select reason…</option>
                      {skipCodes.map(r => <option key={r.code} value={r.code}>{r.label}</option>)}
                    </select>
                    {skipCodes.find(r => r.code === skip.code)?.needsNote && (
                      <>
                        <input value={skip.note} onChange={e => setSkip(s => ({ ...s, note: e.target.value }))} maxLength={400} autoComplete="off"
                          placeholder="What happened? (needed with this reason)" aria-label="What happened?"
                          data-testid="shipment-form-contract-picker-skip-reason-note" style={{ ...inputBase, fontFamily: T.body, fontSize: 13 }} />
                        <Btn size="sm" disabled={!skipReady} onClick={() => skipReady && setSkipDone(true)} style={{ alignSelf: "flex-start" }}
                          data-testid="shipment-form-contract-picker-skip-reason-use">Use this reason</Btn>
                      </>
                    )}
                    <button type="button" onClick={() => { setSkipMode(false); setSkip({ code: "", note: "" }); }} data-testid="shipment-form-contract-picker-skip-cancel-btn"
                      style={{ background: "none", border: "none", cursor: "pointer", color: T.textMuted, fontFamily: T.body, fontSize: 11, alignSelf: "flex-start", padding: 0, textDecoration: "underline" }}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", background: T.success + "18", border: `1px solid ${T.success}44`, borderRadius: 8 }}>
                    <IconCheck size={13} color={T.success} />
                    <span style={{ fontFamily: T.body, fontSize: 13, color: T.text, flex: 1 }}>
                      Skipping: <strong>{reasonText(skipCodes, skip.code, skip.note) || reasonLabel}</strong>
                    </span>
                    <button type="button" onClick={() => { setSkipDone(false); setSkip({ code: "", note: "" }); }}
                      style={{ background: "none", border: "none", cursor: "pointer", color: T.textMuted, fontFamily: T.body, fontSize: 11, padding: 0, textDecoration: "underline" }}>
                      Change
                    </button>
                  </div>
                )}
              </>
            )}
            {matches !== null && (
              <>
                {hasAllocs && (
                  <div style={{ fontFamily: T.body, fontSize: 12, fontWeight: 600, color: T.text, marginTop: 4 }}>
                    📄 Contracts{contractsLocked && <span style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, fontWeight: 400 }}> — skip configurations above to unlock</span>}
                  </div>
                )}
                {sorted.length === 0 && (
                  <div style={{ padding: "32px 0", textAlign: "center", fontFamily: T.body, fontSize: 13, color: T.textMuted }}>
                    No active contracts found for {pol} → {pod} within the ETD validity window.
                  </div>
                )}
                {groups !== null && groups.map(members => {
                  if (members.length === 1) return renderCard(members[0]);
                  const num = members[0].contractNumber;
                  const isOpen = expandedGroups.has(num);
                  // Distinguishes "one contract with several named routings" (e.g. HLCU/K+N
                  // priced independently via three different transshipment hubs) from "two
                  // different contract rows that happen to share a number" (contractRef's own
                  // reason for existing) — same grouping mechanism serves both, worth labeling
                  // accurately since they mean different things to the person picking one.
                  const allSameContract = members.every(c => c.id === members[0].id);
                  return (
                    <div key={num} style={{ display: "flex", flexDirection: "column", gap: 6, opacity: contractsLocked ? 0.45 : 1 }}>
                      <button type="button" onClick={() => !contractsLocked && toggleGroup(num)} disabled={contractsLocked}
                        data-testid={`shipment-form-contract-picker-group-${num}`}
                        style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "11px 14px",
                          background: T.surface, border: `1px solid ${isOpen ? T.accent + "66" : T.border}`,
                          borderRadius: 8, cursor: contractsLocked ? "not-allowed" : "pointer", textAlign: "left" }}>
                        <span style={{ fontFamily: T.mono, fontSize: 11, color: T.textMuted, flexShrink: 0, width: 12 }}>{isOpen ? "▾" : "▸"}</span>
                        <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span style={{ fontFamily: T.mono, fontSize: 14, color: T.accent, fontWeight: 700 }}>{num}</span>
                          <span style={{ fontFamily: T.mono, fontSize: 10, fontWeight: 700, background: T.accent + "18", color: T.accent, border: `1px solid ${T.accent}44`, borderRadius: 4, padding: "1px 7px" }}>
                            {members.length} {allSameContract ? "routing" : "variant"}{members.length !== 1 ? "s" : ""}
                          </span>
                        </div>
                      </button>
                      {/* Visibility is gated on isOpen alone, matching how a single-member group
                          (rendered directly via renderCard, no group wrapper at all) already
                          behaves — contractsLocked only dims/disables a card via renderCard's own
                          logic, it never hides one. Real bug found live: gating visibility on
                          !contractsLocked too meant the auto-expand effect above could force a
                          group open (arrow showing ▾) while contractsLocked was true, rendering
                          NO cards at all underneath — including the shipment's own already-
                          assigned contract, if that assignment had gone through the "skip space
                          configurations" path (the skip reason is fresh per-mount state, so contracts
                          are locked again by default on every reopen regardless of what was
                          picked last time). */}
                      {isOpen && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          {members.map(c => renderCard(c, { indented: true }))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </>
        )}
        {/* Confirm bar — a card click only stages a pick; it commits (running onSelectContract/
            onSelectAllocation, which the Schedules page chains straight into a sailing search)
            only on an explicit Confirm, so one misclick can't fire that whole chain by accident.
            Cancel discards the staged pick and returns to plain browsing, without closing the
            modal itself — onClose above remains the only way to exit without picking anything. */}
        {stagedPick && (
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px",
            background: T.success + "12", border: `1px solid ${T.success}44`, borderRadius: 8 }}>
            <div style={{ flex: 1, fontFamily: T.body, fontSize: 13, color: T.text }}>
              Selected: <strong>
                {stagedPick.type === "contract"
                  ? `${stagedPick.c.contractNumber}${stagedPick.c.contractRef ? ` (${stagedPick.c.contractRef})` : ""} — ${stagedPick.c.carrierCode}`
                  : `${stagedPick.alloc.carrierCode} ${stagedPick.alloc.pol} → ${stagedPick.alloc.pod} space configuration`}
              </strong>
              {stagedPick.overageAcknowledged && <span style={{ color: T.danger }}> · over its space, after the warning</span>}
              {unsteered && <span style={{ color: T.warning }}> · unsteered</span>}
            </div>
            <Btn variant="secondary" onClick={() => setStagedPick(null)} data-testid="shipment-form-contract-picker-cancel-btn">Cancel</Btn>
            <Btn onClick={() => commit(stagedPick)} data-testid="shipment-form-contract-picker-confirm-btn">Confirm Selection</Btn>
          </div>
        )}
        {warn && (
          <OverageWarning carrierCode={warn.alloc.carrierCode} allocationId={warn.alloc.id} facts={warn.facts} teu={teu}
            weekNumber={warn.alloc.spaceBasis === "week" ? warn.alloc.weekNumber : null} bookLabel="Book anyway"
            onBack={() => setWarn(null)}
            onBook={() => { setStagedPick({ type: "alloc", alloc: warn.alloc, selection: "overbooked", overageAcknowledged: true }); setWarn(null); }} />
        )}
      </div>
    </Modal>
  );
};

// ─── ContractField ────────────────────────────────────────────────────────────

// Derives contract-matching haulage facts straight from a shipment's own legs — a Pick-up
// leg that's Carrier's Haulage means the contract needs to cover POL haulage, a Delivery leg
// that's Carrier's Haulage means it needs POD haulage. Shared so every call site (shipment
// form, Schedules page, header mismatch badge) agrees on what "needs haulage" means, instead
// of each recomputing it — or worse, passing shipment.routingTerm (the door-to-door bookend
// term) straight through unexamined.
// The side's Carrier's Haulage leg, wherever it sits in the route (the user, 2026-11-07): Merchant's Haulage comes
// before it on a pick-up and after it on a delivery (legChain.js journeyOrder), so it isn't always the first or last
// leg. Each side has at most one (lib/route-rules.js). The server's copy is lib/where-to-book.js forShipment.
export const carrierPickUpLeg = legs => legs.find(l => l.legType === "Pick-up" && l.movementType === "Carrier's Haulage") || null;
export const carrierDeliveryLeg = legs => legs.find(l => l.legType === "Delivery" && l.movementType === "Carrier's Haulage") || null;
export const deriveHaulageNeeds = (legs) => {
  const pkuLeg = carrierPickUpLeg(legs), delLeg = carrierDeliveryLeg(legs);
  return {
    needsPolHaulage: !!pkuLeg,
    needsPodHaulage: !!delLeg,
    pkuLocation: pkuLeg?.pol || "",
    delLocation: delLeg?.pod || "",
    // Each carrier-haulage end's location type: the contract line must offer haulage of that same type
    // there, since the routing term comes from the first and last location (agreed 2026-11-05).
    pkuLocType: pkuLeg ? haulageEndType(pkuLeg, "pol") : "",
    delLocType: delLeg ? haulageEndType(delLeg, "pod") : "",
    // The mode (Barge, Rail, Truck, Vessel): a contract Pick-up / Delivery leg that names one needs the same
    // (2026-11-07, decision 3 of mockup ff9c67cb); blank = don't judge.
    pkuMode: pkuLeg?.movementBy || "",
    delMode: delLeg?.movementBy || "",
  };
};
// A classified site given by GPS coordinates is a door (same rule server-side, lib/where-to-book.js).
const haulageEndType = (leg, side) => { const t = legLocType(leg, side); return t === GPS_LOC_TYPE ? "Door" : t; };
// The haulage part of a contract, space or Where-to-book search, as query params (only what's set).
export const haulageMatchParams = h => ({
  ...(h.needsPolHaulage && { needsPolHaulage: "1" }), ...(h.needsPodHaulage && { needsPodHaulage: "1" }),
  ...(h.pkuLocation && { pkuLocation: h.pkuLocation }), ...(h.delLocation && { delLocation: h.delLocation }),
  ...(h.needsPolHaulage && h.pkuLocType && { pkuLocType: h.pkuLocType }),
  ...(h.needsPodHaulage && h.delLocType && { delLocType: h.delLocType }),
  ...(h.needsPolHaulage && h.pkuMode && { pkuMode: h.pkuMode }),
  ...(h.needsPodHaulage && h.delMode && { delMode: h.delMode }),
});
// "CNTAG · Door · Truck" for the Search Terms chips; "Required" when the location isn't filled in yet.
export const haulageChip = (location, type, mode = "") => [location || "Required", type, mode].filter(Boolean).join(" · ");

// shipmentId (a saved shipment, e.g. the contract-mismatch pop-up): Where to book and the prices read the saved shipment (its
// legs, week, TEU and containers) instead of the typed values. onChange also gets `booking`: the fields a booking through Where
// to book or the contract search carries to the save (bookedFrom, the reason codes, overageAcknowledged; §8.72).
export const ContractField = ({ value, onChange, pol, pod, etd, crd, haulage = {}, contractType, carrierCode, shipmentTEU = 0, cargo = {}, shipmentId = "" }) => {
  const isCentral = contractType === "Central";
  const [matches,    setMatches]    = useState(null);
  const [allocs,     setAllocs]     = useState(null);
  // undefined while asked (the picker waits for it), null when there is none.
  const [whereToBook, setWhereToBook] = useState(undefined);
  const [matching,   setMatching]   = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const matchTimer   = useRef(null);
  const autoSelected = useRef(false);

  const dateRef = crd || etd;
  // The shipment's containers, for each contract's price (S10) and Where to book's.
  const ctrParam = containersParam(cargo.containers || []);

  useEffect(() => {
    clearTimeout(matchTimer.current);
    if (!isCentral) { setMatches(null); setAllocs(null); autoSelected.current = false; return; }
    if (!pol || !pod) { setMatches(null); setAllocs(null); return; }
    setMatching(true);
    matchTimer.current = setTimeout(async () => {
      try {
        // `haulage` is deriveHaulageNeeds' answer for the shipment's own Pick-up/Delivery legs, not a
        // routingTerm string to re-parse — a contract and its own space-config allocations are judged
        // by the identical rule.
        const haulageParams = haulageMatchParams(haulage);
        const matchParams = { pol, pod, ...(dateRef && { crd: dateRef }), ...(etd && { etd }), ...haulageParams,
          ...(shipmentId ? { shipmentId } : ctrParam ? { containers: ctrParam } : {}) };
        // Where to book: the Lane Steering answer for these values (Epic TKT-KFGL81), or for the saved shipment.
        setWhereToBook(undefined);
        (shipmentId ? api.whereToBook({ shipmentId })
          : api.whereToBook({ pol, pod, ...(etd || crd ? { etd: etd || crd } : {}), ...haulageParams, teu: String(shipmentTEU || 0),
            ...(cargo.principalId && { customerId: cargo.principalId }),
            ...(cargo.commodityCode && { commodityCode: cargo.commodityCode }),
            ...(cargo.loopCode && { loopCode: cargo.loopCode }),
            ...(ctrParam && { containers: ctrParam }) })).then(setWhereToBook).catch(() => setWhereToBook(null));
        const [contractRes, allocRes] = await Promise.all([
          api.contracts.match(matchParams),
          // Principal, commodity and (once the shipment has a sailing) loop narrow the space
          // configurations to the ones this shipment may use; customer-specific space comes first.
          // ETD, else the cargo-ready date: weekly space counts a shipment in that date's week.
          api.allocations.match({ pol, pod, etd: etd || crd || "", ...haulageParams,
            ...(cargo.principalId && { principalId: cargo.principalId }),
            ...(cargo.commodityCode && { commodityCode: cargo.commodityCode }),
            ...(cargo.loopCode && { loopCode: cargo.loopCode }) }),
        ]);
        const filteredContracts = carrierCode ? contractRes.filter(c => c.carrierCode === carrierCode) : contractRes;
        const filteredAllocs    = carrierCode ? allocRes.filter(a => a.carrierCode === carrierCode)    : allocRes;
        setMatches(filteredContracts);
        setAllocs(filteredAllocs);
        if (filteredAllocs.length === 0 && filteredContracts.length === 1 && !value.id && !autoSelected.current) {
          autoSelected.current = true;
          onChange({ id: filteredContracts[0].id, ref: filteredContracts[0].contractNumber, carrierCode: filteredContracts[0].carrierCode, routingId: filteredContracts[0].routingId || "", allocationId: "", spaceSkipReason: "", spaceOverageReason: "", spaceSelection: "" });
        }
      } catch {
        setMatches([]); setAllocs([]);
      } finally { setMatching(false); }
    }, 400);
  }, [isCentral, pol, pod, dateRef, haulage.needsPolHaulage, haulage.needsPodHaulage, haulage.pkuLocation, haulage.delLocation, haulage.pkuLocType, haulage.delLocType, haulage.pkuMode, haulage.delMode, carrierCode, cargo.principalId, cargo.commodityCode, cargo.loopCode, ctrParam, shipmentId, shipmentTEU]); // eslint-disable-line react-hooks/exhaustive-deps

  const clearContract = () => { onChange({ id: "", ref: "", carrierCode: null, routingId: "", allocationId: "", spaceSkipReason: "", spaceOverageReason: "", spaceSelection: "", booking: {} }); autoSelected.current = false; };
  // c.routingId is '' for a contract with no named routings, or the specific routing (e.g.
  // "Via Rotterdam") the operator picked among — GET /api/contracts/match returns one match
  // entry per (contract, routing) pair, so the card c is already that specific choice.
  const pickContract  = (c, booking = {}) => { onChange({ id: c.id, ref: c.contractNumber, carrierCode: c.carrierCode, routingId: c.routingId || "", allocationId: "", spaceSkipReason: booking.spaceSkipReason || "", spaceOverageReason: "", spaceSelection: "", steeringReason: booking.steeringReason || "", booking }); setPickerOpen(false); };
  // A space configuration's match names the ticked routing line that covered this shipment
  // (matchedRoutingId) — record it, like pickContract records the card's routing.
  const pickAllocation = (alloc, booking = {}) => { onChange({ id: alloc.contractId, ref: alloc.contractNumber, carrierCode: alloc.carrierCode, routingId: alloc.matchedRoutingId || "", allocationId: alloc.id, spaceSkipReason: "", spaceOverageReason: "", spaceSelection: booking.spaceSelection || "direct", steeringReason: booking.steeringReason || "", booking }); setPickerOpen(false); };
  // Booked from Where to book (WhereToBookDialog): the option's contract, its routing line and space configuration.
  const bookSteered = ch => { onChange({ id: ch.contractId, ref: ch.contractNumber, carrierCode: ch.carrierCode, routingId: ch.routingId || "", allocationId: ch.allocationId || "",
    spaceSkipReason: "", spaceOverageReason: "", spaceSelection: ch.allocationId ? (ch.overageAcknowledged ? "overbooked" : "direct") : "", steeringReason: ch.steeringReason || "",
    booking: { bookedFrom: "where-to-book", steeringReasonCode: ch.steeringReasonCode || "", steeringReasonNote: ch.steeringReasonNote || "", overageAcknowledged: !!ch.overageAcknowledged } }); setPickerOpen(false); };

  if (!isCentral) return null;

  const hasAllocs = allocs && allocs.length > 0;
  const missing   = !pol ? "POL" : !pod ? "POD" : null;
  const browseDisabled = !!missing || (!hasAllocs && matches !== null && matches.length === 0);
  const browseLabel = missing
    ? `Set ${missing} first to search for contracts`
    : matching ? "Searching…"
    : matches === null ? "Browse matching contracts…"
    : hasAllocs ? `${allocs.length} space config${allocs.length !== 1 ? "s" : ""} + ${matches.length} contract${matches.length !== 1 ? "s" : ""} — click to review`
    : matches.length === 0 ? "No contracts found for this route"
    : `${matches.length} contract${matches.length !== 1 ? "s" : ""} found — click to select`;

  return (
    <Field label="Contract Ref" required={isCentral}>
      {value.id ? (
        <div data-testid="shipment-form-contract-selected" style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px",
          background: T.bg, border: `1px solid ${T.accent}55`, borderRadius: 6 }}>
          <span style={{ fontFamily: T.mono, fontSize: 13, color: T.accent, fontWeight: 700, flex: 1 }}>{value.ref}</span>
          {value.allocationId && (
            <span style={{ fontFamily: T.mono, fontSize: 10, fontWeight: 700, background: T.success + "22", color: T.success,
              border: `1px solid ${T.success}44`, borderRadius: 4, padding: "2px 8px",
              display: "inline-flex", alignItems: "center", gap: 3 }}><IconPackage size={10} />Space config</span>
          )}
          <button type="button" onClick={() => setPickerOpen(true)} data-testid="shipment-form-contract-change-btn"
            style={{ background: "none", border: `1px solid ${T.border}`, borderRadius: 4, cursor: "pointer",
              color: T.text, fontFamily: T.body, fontSize: 11, padding: "2px 8px" }}>Change</button>
          <button type="button" onClick={clearContract} data-testid="shipment-form-contract-clear-btn"
            style={{ background: "none", border: "none", cursor: "pointer", color: T.textMuted, fontSize: 13, padding: "0 2px", lineHeight: 1,
              display: "inline-flex", alignItems: "center" }}><IconClose size={11} /></button>
        </div>
      ) : (
        <button type="button" onClick={() => !browseDisabled && setPickerOpen(true)} data-testid="shipment-form-contract-browse-btn"
          style={{ ...inputBase, width: "100%", cursor: browseDisabled ? "not-allowed" : "pointer",
            textAlign: "left", fontFamily: T.body, fontSize: 13,
            color: !missing && !hasAllocs && matches !== null && matches.length === 0 ? T.danger : T.textMuted,
            background: T.bg, borderStyle: missing ? "solid" : "dashed", opacity: browseDisabled ? 0.55 : 1 }}>
          {browseLabel}
        </button>
      )}
      {pickerOpen && (
        <ContractPickerModal pol={pol} pod={pod} matches={matches} allocs={allocs} shipmentTEU={shipmentTEU} cargo={cargo}
          searchCriteria={{ pol, pod, crd: dateRef || null, carrierCode: carrierCode || null, ...haulage }}
          onSelectContract={pickContract} onSelectAllocation={pickAllocation} onBookSteered={bookSteered}
          currentSelection={value.id ? { contractId: value.id, routingId: value.routingId || "", allocationId: value.allocationId || "" } : null}
          whereToBook={whereToBook} shipmentLabel={shipmentId}
          onClose={() => setPickerOpen(false)} />
      )}
    </Field>
  );
};

// ─── Legs table ───────────────────────────────────────────────────────────────

const LEG_TYPE_OPTIONS      = ["Pick-up", "SEA", "Delivery"];
const MOVEMENT_TYPE_OPTIONS = ["Carrier's Haulage", "Merchant's Haulage", "Customer Arranged"];
// Pick-up/Delivery legs only: a SEA leg's ends are always Terminal (legLocType) and show no choice.
const LEG_END_LOC_OPTIONS   = [...LOC_TYPE_OPTIONS, GPS_LOC_TYPE];
const SeaLegTerminal = () => (
  <span title="A SEA leg always runs terminal to terminal. Add a Pick-up or Delivery leg to reach a container yard, CFS or door."
    style={{ display: "inline-flex", alignItems: "center", gap: 5, fontFamily: T.body, fontSize: 12, color: T.textMuted }}>
    Terminal <IconLock size={10} />
  </span>
);
// Pick-up/Delivery-only (SEA legs always show "—" here) — inland/short-haul movement modes.
// "Air" removed: a loaded FCL container can't realistically move by air for a door leg.
const MOVEMENT_BY_OPTIONS   = ["", "Barge", "Rail", "Truck", "Vessel"];
// A function, not a plain object literal — T's colors are mutated in place on theme toggle
// (tokens.js's applyTheme), so a module-level object built from T.accent/T.info/T.textMuted
// would freeze whatever the theme happened to be at first import (always dark, since T starts
// as {...DARK_THEME} before App's own useEffect ever calls applyTheme) and never update again.
// This was the source of "Delivery" rendering in the dark theme's blue-gray textMuted even in
// light mode — a real, permanently-stuck-gray bug, not a deliberate muted-text choice.
const legTypeColor = type => ({ "Pick-up": T.accent, "SEA": T.info, "Delivery": T.textMuted }[type]);
const LEG_LOC_ABBR_C        = { "Door": "DR", "Terminal": "PT", "Container Yard": "CY", "CFS": "CFS", [GPS_LOC_TYPE]: "GPS" };
const LEG_TYPE_DEFAULT_MT   = { "Pick-up": "Carrier's Haulage", "SEA": "SEA", "Delivery": "Carrier's Haulage" };

// Widths sized to fit the longest actual option text plus the native <select> arrow
// (e.g. movementType must fit "Merchant's Haulage", polLocType/podLocType must fit
// "Container Yard") — too narrow and the browser clips the text against its own arrow.
// Every LegRow reserves this much leading space before its first real column — a locked row's
// own 🔒✎ icons, an editable row's blank placeholder for the same slot, and the header's own
// blank placeholder below all share this one width, so every column lands at the same x
// regardless of which of those three a given row happens to be.
const LEG_LEAD_COL_W = 40;

const LEG_COLS = [
  { key: "legType",      label: "Leg Type",      w: 122 }, // room for SEA + the MAIN/FEEDER chip
  { key: "movementType", label: "Movement Type", w: 168 },
  { key: "pol",          label: "From",          w: 185 },
  { key: "polLocType",   label: "Loc. Type",     w: 116 },
  { key: "etd",          label: "Date",          w: 108 },
  { key: "pod",          label: "To",            w: 185 },
  { key: "podLocType",   label: "Loc. Type",     w: 116 },
  { key: "eta",          label: "Date",          w: 108 },
  { key: "carrierCode",  label: "Carrier",       w: 100 },
  { key: "movementBy",   label: "Movement by",   w: 90  },
  { key: "vessel",       label: "Vessel",        w: 100 },
  { key: "voyage",       label: "Voyage",        w: 72  },
  { key: "loopCode",     label: "Loop",          w: 80  },
  { key: "contractType", label: "Ctr. Type",     w: 72  },
  { key: "contractRef",  label: "Contract No.",  w: 88  },
];

// A function, not a plain object — T.mono/T.text are read live on every call. A frozen object
// literal here would capture whatever T held at module-import time (dark theme's own light
// text color) and never update again on a later theme switch, since Object.assign(T, ...)
// mutates the shared T object in place rather than replacing it — the exact same bug already
// found and fixed for LEG_TYPE_COLOR in v0.55.1 (reported live: Route Legs' editable selects/
// inputs render in a barely-readable light color on a white background in light theme).
const cellInput = () => ({
  background: "transparent", border: "none", outline: "none",
  fontFamily: T.mono, fontSize: 12, color: T.text, width: "100%",
  padding: 0,
});

// The carrier's door on a leg (the user's P2 option A, 2026-11-25): a Carrier's Haulage Pick-up from a Door names who is
// there ("Pick up at"), a Delivery to one likewise ("Deliver at"). Empty = the shipper / the consignee, as before. The
// customer's address goes to the carrier as the place of receipt / delivery (routes/edi.js dcsaBookingExtras); the server
// keeps it only on such a leg (routes/shipments.js legValues). → "pol" | "pod" | null.
const CH_MOVEMENT = "Carrier's Haulage";
const doorEndOf = leg => {
  if (leg?.movementType !== CH_MOVEMENT) return null;
  if (leg.legType === "Pick-up" && leg.polLocType === "Door") return "pol";
  if (leg.legType === "Delivery" && leg.podLocType === "Door") return "pod";
  return null;
};
const DoorCustomerLine = ({ leg, end, editable, onPick, indent, T }) => {
  const label = end === "pol" ? "Pick up at" : "Deliver at";
  const who = end === "pol" ? "shipper" : "consignee";
  const id = leg[`${end}CustomerId`] || "", name = leg[`${end}CustomerName`] || "";
  // What's typed stays here until a customer is picked: only a customer profile has an address to send.
  const [typed, setTyped] = useState({ id, name });
  useEffect(() => setTyped({ id, name }), [id, name]);
  return (
    // Stacked: the note sits under the field, inside the From column's reach (beside it, it ran off into the table's
    // horizontal scroll and was cut).
    <div data-testid={`shipment-form-leg-${leg.id}-door`} style={{ display: "flex", flexDirection: "column", gap: 4,
      padding: `2px 10px 10px ${indent}px`, fontFamily: T.body, fontSize: 12, color: T.textMuted }}>
      {editable ? (
        <div style={{ width: 340, maxWidth: "100%" }}>
          <CustomerCombobox label={label} value={typed} testId={`shipment-form-leg-${leg.id}-door-customer`}
            placeholder={`The ${who} (default)`}
            onChange={v => {
              setTyped(v);
              if (v.id) onPick({ id: v.id, name: v.name });
              else if (!v.name && id) onPick({ id: "", name: "" });
            }} />
        </div>
      ) : (
        <span><span style={{ fontWeight: 600, color: T.text }}>{label}:</span> {name || `the ${who}`}</span>
      )}
      <span style={{ maxWidth: 340, lineHeight: 1.4 }}>
        {id ? `The carrier gets this customer's address for the ${end === "pol" ? "pick-up" : "delivery"}.`
          : `Empty: the ${who}'s address. Name another customer when the goods are ${end === "pol" ? "collected" : "delivered"} elsewhere.`}
      </span>
    </div>
  );
};

// seaRole: "MAIN" or "FEEDER" on a SEA leg of a transshipment (lib/mainLeg.js rule, 2026-10-21), else null.
const LegRow = ({ leg, onSave, canEdit, widths, inheritedContractType, inheritedContractRef, loopCode = "", showContractCols = true, locked = false, onUpdateSchedule = null, theme = T, seaRole = null, variant = "classic" }) => {
  // Local shadows of the module-level T/cellInput/legTypeColor — every existing T.xxx,
  // cellInput(), and legTypeColor() reference below (all of them; confirmed via grep that
  // nothing outside LegRow calls either helper) resolves to these instead whenever a caller
  // passes a `theme` prop, with zero other changes to this component's body. Used by the
  // Schedules page to render this shared table in Trade Horizon while the New/Edit Shipment
  // form (LegsTable's other consumer, out of that redesign's scope) keeps passing nothing and
  // getting the app's normal theme exactly as before.
  const T = theme;
  // variant "pill" (Contracts & Schedules, Trade Horizon next, 2026-11-06): every field is an outlined pill on
  // a faint tint, rows are hairlines with no column rules; the New/Edit Shipment form keeps the classic cells.
  const pill = variant === "pill";
  const colSep = pill ? "none" : `1px solid ${T.border}33`;
  const fc = pill ? FIELD_CLASS : undefined;
  const cellInput = () => pill
    ? { background: T.tint, border: `1px solid ${T.border}`, borderRadius: 999, outline: "none", boxSizing: "border-box",
        fontFamily: T.mono, fontSize: 12, color: T.text, width: "calc(100% - 8px)", padding: "5px 10px", minHeight: 28 }
    : { background: "transparent", border: "none", outline: "none",
        fontFamily: T.mono, fontSize: 12, color: T.text, width: "100%", padding: 0 };
  const pillField = pill ? { borderRadius: 999, background: T.tint, padding: "5px 10px", minHeight: 30, boxSizing: "border-box" } : undefined;
  // A select's open list takes the select's text colour, but the browser paints it on its own (white) ground when
  // the select's background is see-through, as the pill's tint is: white on white in dark mode (reported
  // 2026-11-06 on Loc. Type). Each option gets the theme's solid surface and text.
  const optStyle = pill ? { background: T.surfaceSolid, color: T.text } : undefined;
  const legTypeColor = type => ({ "Pick-up": T.accent, "SEA": T.info, "Delivery": T.textMuted }[type]);

  const [d, setD] = useState(leg);
  useEffect(() => setD(leg), [leg]);
  const set   = k => v => setD(p => ({ ...p, [k]: v }));
  const flush = () => onSave(d);

  const [suggEta, setSuggEta] = useState(null);
  const suggRef = useRef(null);
  useEffect(() => {
    const isSeaLeg = (d.legType || "SEA") === "SEA";
    if (!isSeaLeg || !d.etd || !d.pol || !d.pod) { setSuggEta(null); return; }
    clearTimeout(suggRef.current);
    suggRef.current = setTimeout(async () => {
      try {
        const r = await api.tradeLanes.transitSuggestion(d.pol, d.pod);
        if (!r.days) { setSuggEta(null); return; }
        const base = new Date(d.etd + "T00:00:00Z");
        base.setUTCDate(base.getUTCDate() + r.days);
        const date = base.toISOString().slice(0, 10);
        // Only show if different from current ETA (either unset or would change)
        if (d.eta && d.eta === date) { setSuggEta(null); return; }
        setSuggEta({ date, days: r.days, lane: r.lane, isRecalc: !!d.eta });
      } catch { setSuggEta(null); }
    }, 400);
    return () => clearTimeout(suggRef.current);
  }, [d.etd, d.pol, d.pod, d.legType, d.eta]);

  // Locked (schedule-linked SEA) rows render read-only below, straight off the leg's own
  // polName/podName — but a SEA leg written via Apply Sailing never carried a name at all (the
  // sailing/schedule data itself has none to give), so it showed the bare code while an
  // editable Pick-up/Delivery row right next to it looked correct — PortCombobox resolves a
  // missing name live via api.ports.get() on its own. Mirror that same fallback here so a
  // locked row is never worse than an editable one purely because of how its leg was created.
  const resolvedPolName = useResolvedPortName(locked, d.pol, d.polName, d.polLocType);
  const resolvedPodName = useResolvedPortName(locked, d.pod, d.podName, d.podLocType);

  const MONO_KEYS = new Set(["pol", "pod", "voyage", "carrierCode"]);

  const visibleCols = showContractCols ? LEG_COLS : LEG_COLS.slice(0, -2);
  const doorEnd = doorEndOf(d);
  const doorIndent = LEG_LEAD_COL_W + (widths[0] || 0) + (widths[1] || 0);

  if (!canEdit || locked) {
    return (
      <div style={{ borderBottom: `1px solid ${T.border}` }}>
      <div style={{ display: "flex" }}
        title={locked && canEdit ? "Locked — linked to an assigned schedule. Remove this leg to unlink and edit again." : undefined}>
        {/* Always LEG_LEAD_COL_W wide, lock icon or not — a variable-width leading column here
            (0/18/40px depending on locked+onUpdateSchedule) was shifting every column after it
            out of alignment with the header, which has no matching leading cell of its own. */}
        <div style={{ width: LEG_LEAD_COL_W, minWidth: LEG_LEAD_COL_W,
          display: "flex", alignItems: "center", justifyContent: "center", gap: 4,
          borderRight: colSep, color: T.textMuted, fontSize: 11 }}>
          {locked && canEdit && (<>
            <IconLock size={11} />
            {onUpdateSchedule && d.legType === "SEA" && (
              <button type="button" onClick={e => { e.stopPropagation(); onUpdateSchedule(d); }}
                title="Update schedule — correct vessel/voyage/dates without unlinking"
                style={{ background: "none", border: "none", cursor: "pointer", padding: 0,
                  fontSize: 12, lineHeight: 1, color: T.accent,
                  display: "inline-flex", alignItems: "center" }}><IconPencil size={11} /></button>
            )}
          </>)}
        </div>
        {visibleCols.map((c, i) => {
          const isPort = c.key === "pol" || c.key === "pod";
          const portSide = c.key === "pol" ? "pol" : c.key === "pod" ? "pod" : null;
          const portPoint = isPort ? formatLegPoint(d, portSide) : null;
          const portDisplayName = portSide === "pol" ? (portPoint?.name || resolvedPolName)
            : portSide === "pod" ? (portPoint?.name || resolvedPodName) : null;
          const legIsTrucking = (d.legType === "Pick-up" || d.legType === "Delivery") && d.movementBy !== "Barge";
          const value = c.key === "contractType" ? (inheritedContractType || "—")
            : c.key === "contractRef" ? (inheritedContractRef || "—")
            : c.key === "loopCode" ? (legIsTrucking ? "—" : (loopCode || "—"))
            : c.key === "carrierCode" && (d.legType === "Pick-up" || d.legType === "Delivery") ? "—"
            : isPort ? (portPoint.code || "—")
            : c.key === "polLocType" || c.key === "podLocType" ? legLocType(d, c.key.slice(0, 3))
            : (d[c.key] || "—");
          return (
            <div key={c.key} id={`leg-${d.id}-${c.key}`} data-testid={`shipment-form-leg-${d.id}-${c.key}`}
              style={{ width: widths[i], minWidth: widths[i], padding: "8px 8px 8px 10px",
              display: "flex", alignItems: "center", borderRight: colSep }}>
              {/* Ports get the same bordered chip weight as the editable PortCombobox, so a
                  locked row doesn't look visually "cheaper" than an editable one beside it. */}
              {isPort && portPoint.code ? (
                <div style={{ display: "flex", alignItems: "center", gap: 6, width: "100%", boxSizing: "border-box",
                  border: `1px solid ${T.border}`, borderRadius: 6, padding: "5px 9px", overflow: "hidden" }}>
                  <span style={{ fontFamily: T.mono, fontSize: 12, fontWeight: 700, color: T.text, flexShrink: 0 }}>
                    {value}
                  </span>
                  {portDisplayName && (
                    <span style={{ fontFamily: T.body, fontSize: 11.5, color: T.textMuted, flex: 1,
                      overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {portDisplayName}
                    </span>
                  )}
                  {/* Same country tag PortCombobox's own selected chip shows next to an editable
                      Pick-up/Delivery leg's port — aligns a locked SEA row to match instead of
                      looking like a lesser, code-only display. Skipped for a GPS-coordinates leg
                      (portPoint.code is "GPS" or a lat/lng string there, not a UN/LOCODE — slicing
                      it would render a nonsense 2-character tag next to "Classified location"). */}
                  {!isGpsLeg(d, portSide) && (
                    <span style={{ fontFamily: T.mono, fontSize: 11, color: T.textMuted, flexShrink: 0 }}>
                      {countryCodeOf(portPoint.code)}
                    </span>
                  )}
                </div>
              ) : (
                <span style={{ fontFamily: MONO_KEYS.has(c.key) ? T.mono : T.body, fontSize: 12,
                  color: c.key === "legType" ? (legTypeColor(d[c.key]) || T.textMuted) : T.text,
                  fontWeight: c.key === "legType" ? 700 : 400,
                  overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {value}
                </span>
              )}
              {c.key === "legType" && seaRole && (
                <span style={{ marginLeft: 6 }}><LegRoleChip role={seaRole} /></span>
              )}
            </div>
          );
        })}
      </div>
      {doorEnd && d[`${doorEnd}CustomerId`] && <DoorCustomerLine leg={d} end={doorEnd} editable={false} indent={doorIndent} T={T} />}
      </div>
    );
  }

  return (
    <div style={{ borderBottom: `1px solid ${T.border}` }}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) flush(); }}>
    <div style={{ display: "flex", padding: pill ? "6px 0" : 0 }}>

      {/* Blank — same LEG_LEAD_COL_W the locked/read-only row's own lock-icon column reserves,
          so an editable row's columns land at the exact same x-position as a locked row's (and
          the header's) regardless of which of the two this leg happens to render as right now. */}
      <div style={{ width: LEG_LEAD_COL_W, minWidth: LEG_LEAD_COL_W, borderRight: colSep }} />

      {/* Leg Type */}
      <div id={`leg-${d.id}-legType`} data-testid={`shipment-form-leg-${d.id}-legType`} style={{ width: widths[0], minWidth: widths[0], padding: "0 0 0 10px",
        display: "flex", alignItems: "center", borderRight: colSep }}>
        <select className={fc} value={d.legType || "SEA"} onChange={e => {
          const lt = e.target.value;
          const newD = { ...d, legType: lt, movementType: LEG_TYPE_DEFAULT_MT[lt] || d.movementType,
            // Becoming a SEA leg: both ends are terminals from now on (legLocType).
            ...(lt === "SEA" && { polLocType: "Terminal", podLocType: "Terminal",
              polLatitude: null, polLongitude: null, podLatitude: null, podLongitude: null }) };
          setD(newD); onSave(newD);
        }} style={{ ...cellInput(), cursor: "pointer", color: legTypeColor(d.legType) || T.textMuted, fontWeight: 700 }}>
          {LEG_TYPE_OPTIONS.map(m => <option key={m} value={m} style={optStyle}>{m}</option>)}
        </select>
        {seaRole && <span style={{ margin: "0 6px" }}><LegRoleChip role={seaRole} /></span>}
      </div>

      {/* Movement Type */}
      <div id={`leg-${d.id}-movementType`} data-testid={`shipment-form-leg-${d.id}-movementType`} style={{ width: widths[1], minWidth: widths[1], padding: "0 0 0 10px",
        display: "flex", alignItems: "center", borderRight: colSep }}>
        {(d.legType || "SEA") === "SEA"
          ? <span style={{ fontFamily: T.body, fontSize: 12, color: T.border }}>—</span>
          : <select className={fc} value={d.movementType || "Carrier's Haulage"} onChange={e => set("movementType")(e.target.value)} onBlur={flush}
              style={{ ...cellInput(), cursor: "pointer" }}>
              {MOVEMENT_TYPE_OPTIONS.map(m => <option key={m} value={m} style={optStyle}>{m}</option>)}
            </select>
        }
      </div>

      {/* From (POL) — a classified-location Pick-up/Delivery leg swaps the port picker for two
          plain number inputs (Lat/Lng) once its Loc. Type is set to GPS Coordinates. */}
      <div id={`leg-${d.id}-pol`} data-testid={`shipment-form-leg-${d.id}-pol`} style={{ width: widths[2], minWidth: widths[2], borderRight: colSep, overflow: "visible", paddingRight: pill ? 8 : 0, boxSizing: "border-box" }}>
        {d.polLocType === GPS_LOC_TYPE ? (
          <div style={{ display: "flex", gap: 4, padding: "0 8px 0 0" }}>
            <input type="number" step="any" min={-90} max={90} placeholder="Lat" value={d.polLatitude ?? ""}
              onChange={e => setD(p => ({ ...p, polLatitude: e.target.value === "" ? null : e.target.value }))}
              onBlur={flush} style={{ ...cellInput(), fontFamily: T.mono, width: "50%" }} />
            <input type="number" step="any" min={-180} max={180} placeholder="Lng" value={d.polLongitude ?? ""}
              onChange={e => setD(p => ({ ...p, polLongitude: e.target.value === "" ? null : e.target.value }))}
              onBlur={flush} style={{ ...cellInput(), fontFamily: T.mono, width: "50%" }} />
          </div>
        ) : (
          <PortCombobox
            value={d.pol ? { unlocode: d.pol, name: d.polName || "" } : null}
            onChange={v => {
              const newD = { ...d, pol: v?.unlocode || "", polName: v?.name || "" };
              setD(newD); if (v?.unlocode) onSave(newD);
            }}
            placeholder="Search From…" fieldStyle={pillField}
          />
        )}
      </div>

      {/* Loc. Type (From) */}
      <div id={`leg-${d.id}-polLocType`} data-testid={`shipment-form-leg-${d.id}-polLocType`} style={{ width: widths[3], minWidth: widths[3], padding: "0 0 0 10px",
        display: "flex", alignItems: "center", borderRight: colSep }}>
        {(d.legType || "SEA") === "SEA" ? <SeaLegTerminal /> : (
        <select className={fc} value={d.polLocType || "Terminal"} onChange={e => {
            const lt = e.target.value;
            // Switching away from GPS clears the coordinates client-side too (belt-and-suspenders
            // with the server-side clear in routes/shipments.js) so stale values never linger.
            const newD = lt === GPS_LOC_TYPE ? { ...d, polLocType: lt }
              : { ...d, polLocType: lt, polLatitude: null, polLongitude: null };
            setD(newD); onSave(newD);
          }}
          style={{ ...cellInput(), cursor: "pointer" }}>
          {LEG_END_LOC_OPTIONS.map(t => <option key={t} value={t} style={optStyle}>{t}</option>)}
        </select>
        )}
      </div>

      {/* Date (ETD) — once AIS confirms the vessel has actually departed, this field is updated
          in place to the real date rather than sitting alongside a separate ATD column (TKT-
          ZFO2OM); the ship icon marks it as confirmed rather than still just an estimate. A
          human can always type over it — editing clears the confirmed flag on the next save. */}
      <div id={`leg-${d.id}-etd`} data-testid={`shipment-form-leg-${d.id}-etd`} style={{ width: widths[4], minWidth: widths[4], padding: "0 0 0 10px",
        display: "flex", alignItems: "center", gap: 4, borderRight: colSep }}>
        {d.etdSource === "ais" && (
          <span title={`Confirmed departure — detected via AIS`} style={{ color: T.accent, flexShrink: 0, display: "inline-flex" }}>
            <IconShip size={11} />
          </span>
        )}
        <input className={fc} type="date" value={d.etd || ""} max={d.eta || undefined}
          onChange={e => setD(p => ({ ...p, etd: e.target.value || null, etdSource: "" }))}
          onBlur={flush} style={cellInput()} />
      </div>

      {/* To (POD) — same GPS-mode swap as From (POL) above */}
      <div id={`leg-${d.id}-pod`} data-testid={`shipment-form-leg-${d.id}-pod`} style={{ width: widths[5], minWidth: widths[5], borderRight: colSep, overflow: "visible", paddingRight: pill ? 8 : 0, boxSizing: "border-box" }}>
        {d.podLocType === GPS_LOC_TYPE ? (
          <div style={{ display: "flex", gap: 4, padding: "0 8px 0 0" }}>
            <input type="number" step="any" min={-90} max={90} placeholder="Lat" value={d.podLatitude ?? ""}
              onChange={e => setD(p => ({ ...p, podLatitude: e.target.value === "" ? null : e.target.value }))}
              onBlur={flush} style={{ ...cellInput(), fontFamily: T.mono, width: "50%" }} />
            <input type="number" step="any" min={-180} max={180} placeholder="Lng" value={d.podLongitude ?? ""}
              onChange={e => setD(p => ({ ...p, podLongitude: e.target.value === "" ? null : e.target.value }))}
              onBlur={flush} style={{ ...cellInput(), fontFamily: T.mono, width: "50%" }} />
          </div>
        ) : (
          <PortCombobox
            value={d.pod ? { unlocode: d.pod, name: d.podName || "" } : null}
            onChange={v => {
              const newD = { ...d, pod: v?.unlocode || "", podName: v?.name || "" };
              setD(newD); if (v?.unlocode) onSave(newD);
            }}
            placeholder="Search To…" fieldStyle={pillField}
          />
        )}
      </div>

      {/* Loc. Type (To) */}
      <div id={`leg-${d.id}-podLocType`} data-testid={`shipment-form-leg-${d.id}-podLocType`} style={{ width: widths[6], minWidth: widths[6], padding: "0 0 0 10px",
        display: "flex", alignItems: "center", borderRight: colSep }}>
        {(d.legType || "SEA") === "SEA" ? <SeaLegTerminal /> : (
        <select className={fc} value={d.podLocType || "Terminal"} onChange={e => {
            const lt = e.target.value;
            const newD = lt === GPS_LOC_TYPE ? { ...d, podLocType: lt }
              : { ...d, podLocType: lt, podLatitude: null, podLongitude: null };
            setD(newD); onSave(newD);
          }}
          style={{ ...cellInput(), cursor: "pointer" }}>
          {LEG_END_LOC_OPTIONS.map(t => <option key={t} value={t} style={optStyle}>{t}</option>)}
        </select>
        )}
      </div>

      {/* Date (ETA) — same confirmed-in-place behavior as ETD above */}
      <div id={`leg-${d.id}-eta`} data-testid={`shipment-form-leg-${d.id}-eta`} style={{ width: widths[7], minWidth: widths[7], padding: "0 0 0 10px", borderRight: colSep,
        display: "flex", flexDirection: "column", justifyContent: "center", gap: 3 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          {d.etaSource === "ais" && (
            <span title={`Confirmed arrival — detected via AIS`} style={{ color: T.accent, flexShrink: 0, display: "inline-flex" }}>
              <IconShip size={11} />
            </span>
          )}
          <input className={fc} type="date" value={d.eta || ""} min={d.etd || undefined}
            onChange={e => setD(p => ({ ...p, eta: e.target.value || null, etaSource: "" }))}
            onBlur={flush} style={cellInput()} />
        </div>
        {suggEta && (
          <button type="button" title={`Based on ${suggEta.lane} average transit (${suggEta.days}d)`}
            onClick={() => { const next = { ...d, eta: suggEta.date }; setD(next); onSave(next); setSuggEta(null); }}
            style={{ background: "none", border: "none", padding: 0, cursor: "pointer",
              fontFamily: T.mono, fontSize: 10,
              color: suggEta.isRecalc ? T.warning : T.accent,
              textAlign: "left",
              whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {suggEta.isRecalc ? <><IconRefresh size={9} style={{ marginRight: 2 }} />recalc:</> : "→"} {suggEta.date} ({suggEta.days}d)
          </button>
        )}
      </div>

      {/* Carrier — only relevant for SEA legs. overflow:hidden (not "visible" — CarrierCombobox's
          own dropdown already escapes via position:fixed, so this doesn't need to allow it) is
          what makes the selected chip's name actually truncate/ellipsis at the column's real
          width instead of visibly overflowing into Movement By next to it. */}
      <div id={`leg-${d.id}-carrierCode`} data-testid={`shipment-form-leg-${d.id}-carrierCode`} style={{ width: widths[8], minWidth: widths[8], borderRight: colSep, overflow: "hidden", paddingRight: pill ? 8 : 0, boxSizing: "border-box",
        display: "flex", alignItems: "center" }}>
        {d.legType === "Pick-up" || d.legType === "Delivery"
          ? <span style={{ display: "block", padding: "0 8px 0 10px", fontFamily: T.mono, fontSize: 12, color: T.textMuted }}>—</span>
          : <CarrierCombobox
              value={d.carrierCode || ""}
              onChange={v => { const newD = { ...d, carrierCode: v }; setD(newD); onSave(newD); }}
              fieldStyle={pillField}
            />
        }
      </div>

      {/* Movement by */}
      <div id={`leg-${d.id}-movementBy`} data-testid={`shipment-form-leg-${d.id}-movementBy`} style={{ width: widths[9], minWidth: widths[9], padding: "0 0 0 10px",
        display: "flex", alignItems: "center", borderRight: colSep }}>
        {(d.legType || "SEA") === "SEA"
          ? <span style={{ fontFamily: T.body, fontSize: 12, color: T.border }}>—</span>
          : <select className={fc} value={d.movementBy || ""} onChange={e => set("movementBy")(e.target.value)} onBlur={flush}
              style={{ ...cellInput(), cursor: "pointer" }}>
              {MOVEMENT_BY_OPTIONS.map(b => <option key={b} value={b} style={optStyle}>{b || "—"}</option>)}
            </select>
        }
      </div>

      {/* Vessel */}
      {(() => {
        const vesselDisabled = (d.legType === "Pick-up" || d.legType === "Delivery") && d.movementBy !== "Barge";
        return (
          <div id={`leg-${d.id}-vessel`} data-testid={`shipment-form-leg-${d.id}-vessel`} style={{ width: widths[10], minWidth: widths[10], padding: "0 0 0 10px",
            display: "flex", alignItems: "center", borderRight: colSep }}>
            {vesselDisabled
              ? <span style={{ fontFamily: T.body, fontSize: 12, color: T.border }}>—</span>
              : <input className={fc} value={d.vessel} onChange={e => set("vessel")(e.target.value)}
                  onBlur={flush} placeholder="Name…" style={{ ...cellInput(), fontFamily: T.body }} />}
          </div>
        );
      })()}

      {/* Voyage */}
      {(() => {
        const voyageDisabled = (d.legType === "Pick-up" || d.legType === "Delivery") && d.movementBy !== "Barge";
        return (
          <div id={`leg-${d.id}-voyage`} data-testid={`shipment-form-leg-${d.id}-voyage`} style={{ width: widths[11], minWidth: widths[11], padding: "0 0 0 10px",
            display: "flex", alignItems: "center", borderRight: colSep }}>
            {voyageDisabled
              ? <span style={{ fontFamily: T.body, fontSize: 12, color: T.border }}>—</span>
              : <input className={fc} value={d.voyage} onChange={e => set("voyage")(e.target.value)}
                  onBlur={flush} placeholder="423E" style={cellInput()} />}
          </div>
        );
      })()}

      {/* Loop — always read-only, no leg-level input: derived from the shipment's own assigned
          schedule (shipment_schedules.service), not something typed per-leg. Blank for a
          trucking leg (Pick-up/Delivery not on a barge), same gating as Vessel/Voyage above,
          since a loop/service rotation is a vessel-sailing concept a truck leg doesn't have. */}
      {(() => {
        const legIsTrucking = (d.legType === "Pick-up" || d.legType === "Delivery") && d.movementBy !== "Barge";
        return (
          <div id={`leg-${d.id}-loopCode`} style={{ width: widths[12], minWidth: widths[12], padding: "0 0 0 10px",
            display: "flex", alignItems: "center", borderRight: colSep,
            fontFamily: T.mono, fontSize: 12, color: T.textMuted }}>
            {legIsTrucking ? "—" : (loopCode || "—")}
          </div>
        );
      })()}

      {showContractCols && (
        <>
          {/* Contract Type — read-only, inherited */}
          <div id={`leg-${d.id}-contractType`} style={{ width: widths[13], minWidth: widths[13], padding: "0 0 0 10px",
            display: "flex", alignItems: "center", borderRight: colSep,
            fontFamily: T.body, fontSize: 12, color: T.textMuted }}>
            {inheritedContractType || "—"}
          </div>

          {/* Contract No. — read-only, inherited */}
          <div id={`leg-${d.id}-contractRef`} style={{ width: widths[14], minWidth: widths[14], padding: "0 0 0 10px",
            display: "flex", alignItems: "center", borderRight: colSep,
            fontFamily: T.mono, fontSize: 12, color: T.textMuted }}>
            {inheritedContractRef || "—"}
          </div>
        </>
      )}

    </div>
    {doorEnd && (
      <DoorCustomerLine leg={d} end={doorEnd} editable indent={doorIndent} T={T}
        onPick={c => { const newD = { ...d, [`${doorEnd}CustomerId`]: c.id, [`${doorEnd}CustomerName`]: c.name }; setD(newD); onSave(newD); }} />
    )}
    </div>
  );
};

// Journey order is Pick-up leg(s) → SEA/other leg(s) → Delivery leg(s) — several places
// already assume this (e.g. ShipmentForm's pkuLeg/delLeg derivation reads legs[0]/legs[-1]
// directly). Array.prototype.sort is stable, so this only moves Pick-up/Delivery legs to
// their group's edge and leaves every other relative ordering untouched.
// The rule itself lives in legChain.js (journeyOrder), shared with Contracts & Schedules' draft and Save.
const orderLegs = journeyOrder;

// The pill look's wider columns (dates, lookups, vessel), by LEG_COLS key.
const LEG_PILL_W = { legType: 150, pol: 200, pod: 200, etd: 140, eta: 140, carrierCode: 150, vessel: 150, voyage: 96 };

// The Save checks of Contracts & Schedules (validateDraft), shown live under the pill-look table: every sea leg
// has its From and To, the legs meet end to end and their dates run in order (legChain.js), and a leg with a
// vessel or voyage has a carrier. Same rules, so a green row here means Save will not refuse the route for them.
const LegChecks = ({ legs, T }) => {
  if (!legs.length) return null; // the table's empty row already says what to do first
  const sea = legs.filter(l => (l.legType || "SEA") === "SEA");
  const probs = legChainProblems(legs);
  const checks = [
    ["ports", sea.every(l => l.pol && l.pod), "From and To on every sea leg"],
    ["meet", !probs.some(p => p.kind === "handover" || p.kind === "order"), "legs meet end to end"],
    ["dates", !probs.some(p => p.kind === "dates"), "dates in order"],
    ["carrier", sea.every(l => l.carrierCode || !(l.vessel || l.voyage)), "a carrier wherever there is a vessel"],
  ];
  return (
    <div data-testid="shipment-form-leg-checks" style={{ display: "flex", gap: "4px 14px", flexWrap: "wrap", flex: "1 1 260px",
      fontFamily: T.mono, fontSize: 11.5, fontWeight: 500 }}>
      {checks.map(([key, ok, text]) => (
        <span key={key} data-testid={`shipment-form-leg-check-${key}`} data-ok={ok ? "true" : "false"} style={{ color: ok ? T.good : T.warning, whiteSpace: "nowrap" }}>
          {ok ? "✓" : "!"} {text}
        </span>
      ))}
    </div>
  );
};

export const LegsTable = ({ shipmentId, draftLegs, onDraftLegsChange, onLegsChange, inheritedCarrier, inheritedContractType, inheritedContractRef, loopCode = "", canEdit, showContractCols = true, extraAction = null, lockedSeaLegs = false, onUpdateSchedule = null,
  draftBannerText = "Draft — legs will be saved when you create the shipment.", hideDraftBanner = false, theme = T, variant = "classic",
  onRefuse = null }) => {
  // Same local shadow as LegRow above, plus threaded down to it — see that component's own
  // comment for why this is safe (nothing outside these two components reads T here).
  const T = theme;
  const pill = variant === "pill";
  const colSep = pill ? "none" : `1px solid ${T.border}33`;
  const [legs,          setLegs]          = useState([]);
  const [saving,        setSaving]        = useState(null);
  const [selectedLegId, setSelectedLegId] = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(null); // leg pending removal confirmation
  const [addLegMenuOpen, setAddLegMenuOpen] = useState(false);
  const addLegMenuRef = useRef(null);
  useEffect(() => {
    if (!addLegMenuOpen) return;
    const onDocClick = e => { if (addLegMenuRef.current && !addLegMenuRef.current.contains(e.target)) setAddLegMenuOpen(false); };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [addLegMenuOpen]);
  const isDraft = !shipmentId;
  // Draft legs are already in hand synchronously (from props) — only the non-draft path
  // has a real fetch to wait on, so only it should ever show a loading state.
  const [loading, setLoading] = useState(!isDraft);
  // Contract Type/No. are the trailing two LEG_COLS entries — dropping them from the end
  // keeps every other column's index (and LegRow's index-based widths[i] lookups) intact.
  const visibleCols = showContractCols ? LEG_COLS : LEG_COLS.slice(0, -2);
  // v2: widened defaults to fit real option text (e.g. "Merchant's Haulage", "Container
  // Yard") without clipping against the native <select> arrow — new key so anyone with
  // previously-persisted (narrower) widths picks up the fix instead of loading stale ones.
  // The pill look needs a little more room for the date and lookup pills, under its own saved-widths key.
  const { widths, startResize } = useResizableColumns(pill ? "legs-pill-v1" : showContractCols ? "legs-v2" : "legs-compact-v2",
    visibleCols.map(c => (pill && LEG_PILL_W[c.key]) || c.w));

  useEffect(() => {
    if (isDraft) {
      const l = draftLegs || [];
      setLegs(l);
      onLegsChange?.(l);
    } else {
      setLoading(true);
      api.legs.list(shipmentId).then(result => { setLegs(result); onLegsChange?.(result); })
        .catch(() => {}).finally(() => setLoading(false));
    }
    // draftLegs is intentionally in the deps (isDraft path only): edits made outside this
    // table — Apply Sailing, the bulk carrier-code update, etc. — replace the draftLegs
    // array with a new reference in the parent, and this table has no other way to notice.
    // Safe from feedback loops: this table's own edits (propagate()) pass the very same
    // array reference to both setLegs and onDraftLegsChange, so the reference that flows
    // back down here afterward is unchanged and this effect does not re-fire for them.
  }, [shipmentId, draftLegs]); // eslint-disable-line react-hooks/exhaustive-deps

  const propagate = newLegs => {
    setLegs(newLegs);
    onDraftLegsChange?.(newLegs);
    onLegsChange?.(newLegs);
  };

  // The route's rules on screen (the user, 2026-11-06): the table puts legs in journey order on its own (PKU, SEA, DEL;
  // Merchant's Haulage before Carrier's Haulage on a pick-up, after it on a delivery). A change ordering can't put
  // right, a second Carrier's Haulage leg on one side, is refused here with what's wrong and the order it should have;
  // the row goes back to what it was. The server refuses the same (lib/route-rules.js).
  // A refused change goes to the page's own problems dialog when it has one (onRefuse: Contracts & Schedules, the
  // user 2026-11-06: "shown in a toaster, instead of the error pop-up"): what's wrong, then what to do. Else a toast.
  const refuse = items => { if (onRefuse) onRefuse(items); else toast.error(items.join(" ")); };
  // The server refused the route (lib/route-rules.js): its problems and the order, through the same path.
  const refuseServer = e => e.body?.code === "ROUTE_RULES"
    ? refuse([...(e.body.problems?.length ? e.body.problems : [e.message]), ...(e.body.help ? [e.body.help] : [])])
    : toast.error(e.message);
  const secondCarrierSide = list => ["Pick-up", "Delivery"].find(t =>
    list.filter(l => l.legType === t && l.movementType === "Carrier's Haulage").length > 1);
  const refuseSecondCarrier = side => {
    const word = side === "Pick-up" ? "pick-up" : "delivery";
    refuse([`A ${word} has at most one Carrier's Haulage leg, and this change would make a second one. Make one of them Merchant's Haulage, or remove it.`, ORDER_HELP]);
    setLegs(prev => prev.map(l => ({ ...l }))); // new objects: each LegRow resets to its stored leg
  };

  const addLeg = async (legType = "SEA") => {
    // A leg with no POL/POD/carrier yet is already "blank" — adding another on top of it
    // (e.g. the one New Shipment pre-seeds) silently doubles the empty-leg count and turns
    // "Missing required fields: Leg POL/POD" into a mystery, since the toast doesn't say
    // which of two legs is incomplete. Finish the existing blank leg first instead.
    const blankLeg = legs.find(l => !l.pol && !l.pod && !l.carrierCode);
    if (blankLeg) {
      toast.error("Finish entering the current empty leg before adding another.");
      return;
    }
    const newLeg = {
      // mot is the legacy pre-leg_type column (see CLAUDE.md) — always "SEA" here regardless of
      // the chosen legType, matching how a row's own Leg Type dropdown already leaves it alone
      // on a type change (only legType/movementType update there); every existing Pick-up/
      // Delivery leg already carries this same "stale mot: SEA, real type in legType" shape.
      legType, mot: "SEA", pol: "", pod: "", etd: null, eta: null,
      // A side that already has its Carrier's Haulage leg gets the customer's own leg (one CH per side).
      movementType: (legType === "Pick-up" || legType === "Delivery") && legs.some(l => l.legType === legType && l.movementType === "Carrier's Haulage")
        ? "Merchant's Haulage" : (LEG_TYPE_DEFAULT_MT[legType] || "Carrier's Haulage"),
      carrierCode: inheritedCarrier || "",
      vessel: "", vesselImo: "", voyage: "",
      contractType: inheritedContractType || "SPOT",
      contractRef:  inheritedContractRef  || "",
    };
    if (isDraft) {
      const draftLeg = { ...newLeg, id: `draft_${Date.now()}` };
      propagate(orderLegs([...legs, draftLeg]));
    } else {
      // Created straight into its place in the journey (the server puts it at legOrder and checks the route).
      const at = orderLegs([...legs, { ...newLeg, id: "new" }]).findIndex(l => l.id === "new");
      try {
        await api.legs.create(shipmentId, { ...newLeg, legOrder: at });
        const next = await api.legs.list(shipmentId);
        setLegs(next);
        onLegsChange?.(next);
      } catch (e) { refuseServer(e); }
    }
  };

  const saveLeg = async leg => {
    // Chronological order hard block (TKT-YGIAXG) — the top-level ShipmentFormPage `valid`
    // check catches this at Create/Save time for a new shipment, but an EXISTING shipment's
    // legs are edited (and auto-saved on blur) straight from the Schedules page, which never
    // goes through that top-level gate at all — this is the only choke point for that path.
    if (leg.etd && leg.eta && leg.etd > leg.eta) {
      refuse([`ETA (${leg.eta}) is before ETD (${leg.etd}) on this leg. Fix the dates: a leg arrives after it departs.`]);
      return;
    }
    const toSave = { ...leg, contractType: inheritedContractType || leg.contractType, contractRef: inheritedContractRef || leg.contractRef };
    const merged = legs.map(l => l.id === toSave.id ? toSave : l);
    const twice = secondCarrierSide(merged);
    if (twice && twice !== secondCarrierSide(legs)) { refuseSecondCarrier(twice); return; }
    if (isDraft) {
      propagate(orderLegs(merged));
    } else {
      setSaving(toSave.id);
      try {
        // The whole route in journey order, in one call (a leg type change, the common way a leg becomes a
        // Pick-up/Delivery, moves it), checked once by the server; a refusal leaves everything as it was.
        const next = await api.legs.saveRoute(shipmentId, orderLegs(merged));
        setLegs(next);
        onLegsChange?.(next);
      } catch (e) {
        refuseServer(e);
        setLegs(prev => prev.map(l => ({ ...l })));
      } finally { setSaving(null); }
    }
  };

  const removeLeg = async legId => {
    setSelectedLegId(null);
    if (isDraft) {
      propagate(legs.filter(l => l.id !== legId));
    } else {
      await api.legs.remove(shipmentId, legId);
      const next = legs.filter(l => l.id !== legId);
      setLegs(next);
      onLegsChange?.(next);
    }
  };

  const totalCols = widths.reduce((s, w) => s + w, 0);

  return (
    <div data-testid="shipment-form-legs-table" data-variant={pill ? "pill" : undefined}
      style={pill ? {} : { border: `1px solid ${T.border}`, borderRadius: 8, overflow: "hidden" }}>
      {isDraft && !hideDraftBanner && (
        <div style={{ padding: "6px 14px", background: T.info + "12", borderBottom: `1px solid ${T.info}33`,
          fontFamily: T.body, fontSize: 11, color: T.info }}>
          ℹ {draftBannerText}
        </div>
      )}
      {/* colorScheme: the browser draws this box's scrollbar dark in dark mode (it was white, 2026-11-06). */}
      <div style={{ overflowX: "auto", colorScheme: T.scheme }}>
        <div style={{ minWidth: totalCols }}>
          <div style={{ display: "flex", padding: pill ? "8px 0" : "10px 0", borderBottom: `1px solid ${T.border}`, background: pill ? "transparent" : T.surface }}>
            <div style={{ width: LEG_LEAD_COL_W, minWidth: LEG_LEAD_COL_W }} />
            {visibleCols.map((c, i) => (
              <div key={c.key} style={{ position: "relative", width: widths[i], minWidth: widths[i], paddingLeft: 10,
                fontFamily: pill ? T.mono : T.body, fontSize: pill ? 9.5 : 10.5, fontWeight: pill ? 700 : 600,
                color: T.textMuted, textTransform: "uppercase", letterSpacing: ".08em",
                borderRight: colSep }}>
                {c.label}
                {i < visibleCols.length - 1 && <ColResizer onStart={e => startResize(i, e)} />}
              </div>
            ))}
          </div>
          {loading ? (
            <div style={{ padding: "22px 16px", display: "flex", justifyContent: "center" }}>
              <Spinner size="sm" label="Loading legs…" />
            </div>
          ) : legs.length === 0 ? (
            <div data-testid="shipment-form-legs-empty" style={{ padding: "14px 16px", fontFamily: T.body, fontSize: 12, color: T.textMuted, fontStyle: "italic" }}>
              {pill ? "No legs yet. + Add leg, then fill in From and To: the contract match and the sailing search start from these two ports."
                : "No legs yet — add one below."}
            </div>
          ) : legs.map(leg => {
            // The main vessel's leg on a transshipment (the SEA leg with the longest transit) and its feeders.
            const seaLegs = legs.filter(l => l.legType === "SEA");
            const seaRole = seaLegs.length > 1 && leg.legType === "SEA" ? (seaLegs[mainLegIndex(seaLegs)] === leg ? "MAIN" : "FEEDER") : null;
            const isSelected = selectedLegId === leg.id;
            return (
              <div key={leg.id} id={`leg-row-${leg.id}`} data-testid={`shipment-form-leg-row-${leg.id}`}
                onClick={() => canEdit && setSelectedLegId(id => id === leg.id ? null : leg.id)}
                style={{ position: "relative", cursor: canEdit ? "pointer" : "default",
                  borderLeft: isSelected ? `3px solid ${T.accent}` : "3px solid transparent",
                  transition: "border-color .12s" }}>
                {saving === leg.id && (
                  <div style={{ position: "absolute", inset: 0, background: T.accent + "08", zIndex: 1, pointerEvents: "none" }} />
                )}
                {isSelected && (
                  <div style={{ position: "absolute", inset: 0, background: T.accent + "06", pointerEvents: "none" }} />
                )}
                {/* A SEA leg is only "the schedule's leg" (and thus locked) once a real sailing has
                    been applied to it (vessel/voyage populated by applySailingToLegs) — a brand new
                    leg from "+ Add leg" also defaults to legType SEA but starts blank, and must stay
                    editable so its type can still be changed to Pick-up/Delivery. Previously this
                    locked on legType alone, trapping a fresh leg as uneditable the instant it was
                    created whenever any schedule already existed on the shipment. */}
                <LegRow leg={leg} onSave={saveLeg} canEdit={canEdit} widths={widths} inheritedContractType={inheritedContractType} inheritedContractRef={inheritedContractRef} loopCode={loopCode} showContractCols={showContractCols} locked={lockedSeaLegs && leg.legType === "SEA" && !!(leg.vessel || leg.voyage)} onUpdateSchedule={onUpdateSchedule} theme={theme} seaRole={seaRole} variant={variant} />
              </div>
            );
          })}
        </div>
      </div>
      {/* Where the legs don't meet, or their dates run backwards (legChainProblems) — shown as
          the route is edited; the pages that save a whole route at once also refuse to save it. */}
      {!loading && (() => {
        const problems = legChainProblems(legs);
        if (!problems.length) return null;
        return (
          <div data-testid="shipment-form-leg-chain-problems" style={{ padding: pill ? "8px 4px" : "8px 14px", background: pill ? "transparent" : T.warning + "14",
            borderTop: `1px solid ${pill ? T.border : T.warning + "44"}`, fontFamily: T.body, fontSize: 12, color: T.warning }}>
            {problems.map((p, i) => (
              <div key={i} style={{ display: "flex", gap: 6, alignItems: "baseline", padding: "2px 0" }}>
                <IconWarning size={11} style={{ flexShrink: 0, position: "relative", top: 1 }} />
                <span>{p.message}</span>
              </div>
            ))}
            {problems.some(p => p.kind === "order") && (
              <div data-testid="shipment-form-leg-order-help" style={{ padding: "4px 0 2px 17px", color: T.text }}>{ORDER_HELP}</div>
            )}
          </div>
        );
      })()}
      {(() => {
        const cLegs = legs.filter(l => !["Merchant's Haulage", "Customer Arranged"].includes(l.movementType));
        const routingChip = cLegs.length > 0
          ? (LEG_LOC_ABBR_C[legLocType(cLegs[0], "pol")] || "PT") + "-" +
            (LEG_LOC_ABBR_C[legLocType(cLegs[cLegs.length-1], "pod")] || "PT")
          : null;
        return (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: pill ? "wrap" : "nowrap",
            padding: pill ? "10px 4px 2px" : "8px 12px", borderTop: legs.length ? `1px solid ${T.border}` : "none", background: pill ? "transparent" : T.surface }}>
            <span style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, display: "flex", alignItems: "center", gap: 8 }}>
              {legs.length} leg{legs.length !== 1 ? "s" : ""}
              {legs.length > 1 && (
                <span style={{ fontFamily: T.mono }}>
                  {(cLegs[0]?.pol || legs[0]?.pol) || "?"} → {(cLegs[cLegs.length - 1]?.pod || legs[legs.length - 1]?.pod) || "?"}
                </span>
              )}
              {routingChip && (
                <span style={{ fontFamily: T.mono, fontSize: 11, fontWeight: 700, color: T.accent,
                  background: T.accentBg, borderRadius: 4, padding: "1px 7px", border: `1px solid ${T.accent}33` }}>
                  {routingChip}
                </span>
              )}
            </span>
            {pill && !loading && <LegChecks legs={legs} T={T} />}
            {canEdit && (
              <div style={{ display: "flex", gap: 6, order: pill ? -1 : 0 }}>
                <div ref={addLegMenuRef} style={{ position: "relative" }}>
                  <button onClick={() => setAddLegMenuOpen(o => !o)} data-testid="shipment-form-add-leg-btn"
                    style={{ background: "none", border: pill ? `1px dashed color-mix(in srgb, ${T.accent} 55%, transparent)` : `1px solid ${T.border}`,
                      borderRadius: pill ? 999 : 6, fontWeight: pill ? 600 : 400,
                      padding: "4px 12px", fontFamily: T.body, fontSize: 12, color: T.accent, cursor: "pointer",
                      display: "flex", alignItems: "center", gap: 5 }}
                    onMouseEnter={e => e.currentTarget.style.borderColor = T.accent}
                    onMouseLeave={e => e.currentTarget.style.borderColor = pill ? `color-mix(in srgb, ${T.accent} 55%, transparent)` : T.border}>
                    + Add leg <span style={{ fontSize: 8 }}>{addLegMenuOpen ? "▴" : "▾"}</span>
                  </button>
                  {addLegMenuOpen && (
                    <div style={{ position: "absolute", bottom: "calc(100% + 4px)", left: 0, zIndex: 20,
                      background: T.surface, border: `1px solid ${T.border}`, borderRadius: 8,
                      boxShadow: "0 8px 24px rgba(0,0,0,.35)", minWidth: 130, overflow: "hidden" }}>
                      {LEG_TYPE_OPTIONS.map(lt => (
                        <button key={lt} type="button"
                          onClick={() => { setAddLegMenuOpen(false); addLeg(lt); }}
                          data-testid={`shipment-form-add-leg-option-${lt.toLowerCase().replace(/[^a-z]/g, "")}`}
                          style={{ display: "block", width: "100%", textAlign: "left", padding: "7px 12px",
                            background: "none", border: "none", cursor: "pointer",
                            fontFamily: T.body, fontSize: 12.5, color: T.text }}
                          onMouseEnter={e => e.currentTarget.style.background = T.accentBg}
                          onMouseLeave={e => e.currentTarget.style.background = "none"}>
                          {lt}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {extraAction}
                <button
                  disabled={!selectedLegId}
                  data-testid="shipment-form-remove-leg-btn"
                  onClick={() => selectedLegId && setConfirmRemove(legs.find(l => l.id === selectedLegId) || null)}
                  style={{ background: "none", borderRadius: pill ? 999 : 6, padding: "4px 12px",
                    fontFamily: T.body, fontSize: 12, cursor: selectedLegId ? "pointer" : "default",
                    border: `1px solid ${selectedLegId ? T.danger + "88" : T.border}`,
                    color: selectedLegId ? T.danger : T.textMuted,
                    opacity: selectedLegId ? 1 : 0.45, transition: "opacity .15s, border-color .15s, color .15s" }}>
                  Remove leg
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {confirmRemove && (() => {
        // Matches the same "is this actually the schedule's own leg" check the lock above
        // uses (vessel/voyage populated) — a brand new, still-blank SEA leg being removed is
        // not a cascade, it's just deleting an unconfigured row.
        const isCascade = lockedSeaLegs && confirmRemove.legType === "SEA" && !!(confirmRemove.vessel || confirmRemove.voyage);
        return (
          <Modal title="Remove leg?" onClose={() => setConfirmRemove(null)} width={440} data-testid="shipment-form-leg-remove-modal">
            <p style={{ fontFamily: T.body, fontSize: 14, color: T.text, margin: "0 0 6px", lineHeight: 1.6 }}>
              Remove the <strong>{confirmRemove.legType}</strong> leg
              {confirmRemove.pol || confirmRemove.pod
                ? <> (<span style={{ fontFamily: T.mono }}>{confirmRemove.pol || "—"} → {confirmRemove.pod || "—"}</span>)</>
                : null}?
            </p>
            {isCascade && (
              <p style={{ fontFamily: T.body, fontSize: 13, color: T.warning, margin: "0 0 14px", lineHeight: 1.6 }}>
                This is linked to an assigned schedule — removing it will also remove every other SEA leg from
                that schedule and unlink it. You'll need to add a new sailing afterward.
              </p>
            )}
            <p style={{ fontFamily: T.body, fontSize: 13, color: T.textMuted, margin: "0 0 20px" }}>
              This can't be undone.
            </p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Btn variant="secondary" onClick={() => setConfirmRemove(null)} data-testid="shipment-form-leg-remove-cancel-btn">Cancel</Btn>
              <Btn variant="danger" onClick={() => { removeLeg(confirmRemove.id); setConfirmRemove(null); }} data-testid="shipment-form-leg-remove-confirm-btn">Remove</Btn>
            </div>
          </Modal>
        );
      })()}
    </div>
  );
};

// ─── Form helpers ─────────────────────────────────────────────────────────────

const CommodityHint = () => (
  <InfoHint>Maersk freight type — determines handling, documentation, and service eligibility.</InfoHint>
);

// Under the Principal field while the principal is the party the incoterm implies (2026-11-13).
const PrincipalHint = ({ f }) => {
  const text = principalHintText(f);
  return text ? <div data-testid="principal-from-incoterm" style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted, marginTop: 4 }}>{text}</div> : null;
};

const SectionDivider = ({ label, id }) => (
  <div id={id} data-testid={id ? `shipment-form-section-${id.replace(/^shpform-/, "")}` : undefined}
    style={{ display: "flex", alignItems: "center", gap: 10, margin: "4px 0 0" }}>
    <span style={{ fontFamily: T.body, fontSize: 10, fontWeight: 700, letterSpacing: "0.08em",
      color: T.textMuted, textTransform: "uppercase", whiteSpace: "nowrap" }}>{label}</span>
    <div style={{ flex: 1, height: 1, background: T.border }} />
  </div>
);

const FieldError = ({ show, msg }) =>
  show ? <div style={{ fontFamily: T.body, fontSize: 11, color: T.danger, marginTop: 2 }}>{msg}</div> : null;

const errRing = show => show
  ? { borderRadius: 8, boxShadow: `0 0 0 2px ${T.danger}55`, transition: "box-shadow .15s" }
  : { transition: "box-shadow .15s" };

// ─── ShipmentForm ─────────────────────────────────────────────────────────────

// The fields a booking through Where to book or the contract search carries to the save (ContractField's `booking`, §8.72).
export const bookingFields = (b = {}) => ({
  bookedFrom: b?.bookedFrom || "", steeringReasonCode: b?.steeringReasonCode || "", steeringReasonNote: b?.steeringReasonNote || "",
  overageAcknowledged: !!b?.overageAcknowledged, spaceSkipNote: b?.spaceSkipNote || "",
});

const ShipmentForm = ({ init = {}, onSave, onBack, draftLegs, onDraftLegsChange, ctrManagerTrigger = 0, containers = [], containerTypeDefs = [] }) => {
  const { canEdit, activeOffice, userOffices, allOffices } = useAuth();
  const [legs,    setLegs]   = useState([]);
  const [touched, setTouch]  = useState({});
  const touch = k => setTouch(p => ({ ...p, [k]: true }));
  const [sameNotify, setSameNotify] = useState(
    !init.notifyId || init.notifyId === init.consigneeId
  );

  const [f, setF] = useState({
    carrierCode:        init.carrierCode        || "",
    contractType:       init.contractType       || "SPOT",
    contractNotes:      init.contractNotes      || "",
    status:             init.status             || "Active",
    etd:                init.etd                || "",
    eta:                init.eta                || "",
    bookingRef:         init.bookingRef         || "",
    blNumber:           init.blNumber           || "",
    blReleaseType:      init.blReleaseType      || "",
    masterBlNumber:     init.masterBlNumber     || "",
    masterBlReleaseType: init.masterBlReleaseType || "",
    coloadTariffReference: init.coloadTariffReference || "",
    vessel:             init.vessel             || "",
    vesselImo:          init.vesselImo          || "",
    voyage:             init.voyage             || "",
    incoterm:           init.incoterm           || "",
    contractId:         init.contractId         || "",
    contractRef:        init.contractRef        || "",
    contractRoutingId:  init.contractRoutingId  || "",
    commodityCode:      init.commodityCode      || "",
    shipperId:          init.shipperId          || "",
    shipperName:        init.shipperName        || "",
    consigneeId:        init.consigneeId        || "",
    consigneeName:      init.consigneeName      || "",
    principalId:        init.principalId        || "",
    principalName:      init.principalName      || "",
    notifyId:           init.notifyId           || "",
    notifyName:         init.notifyName         || "",
    allocationId:       init.allocationId       || "",
    spaceSkipReason:    init.spaceSkipReason    || "",
    spaceOverageReason: init.spaceOverageReason || "",
    spaceSelection:     init.spaceSelection     || "",
    // A new shipment's Freight Terms is what its incoterm implies (audit A, the user 2026-11-24: "Follow the Incoterm").
    freightTerms:       init.freightTerms       || incotermFreightTerms(init.incoterm),
    movementType:       init.movementType       || "FCL",
    serviceType:        init.serviceType        || "Port-to-Port",
    placeOfReceipt:     init.placeOfReceipt     || "",
    placeOfDelivery:    init.placeOfDelivery    || "",
    cargoReadyDate:         init.cargoReadyDate         || "",
    declaredValue:          init.declaredValue           != null ? String(init.declaredValue) : "",
    declaredValueCurrency:  init.declaredValueCurrency  || "USD",
    emoOfficeId:            init.emoOfficeId            || "",
    imoOfficeId:            init.imoOfficeId            || "",
    controllingOfficeId:    init.controllingOfficeId    || "",
  });
  const [offices, setOffices] = useState([]);
  useEffect(() => { api.offices.list().then(setOffices).catch(() => {}); }, []);

  // EMO/IMO auto-resolution (decided 2026-11-06, mockup f7b10beb). On a new shipment each managing
  // office fills itself from the ports by the server's rule (GET /api/offices/resolve, the rule in
  // lib/office-resolution.js: port, then country, your own office only breaks a tie). An office you
  // pick yourself sticks until "Use automatic"; an office the form opened with counts as picked. On an
  // existing shipment nothing switches on its own: the field only says what the rule would pick now.
  // (Replaces the old defaults: EMO = your own office if it was an export office, and an IMO "Use" chip.)
  const [officeRes, setOfficeRes] = useState(null);
  const [officePicked, setOfficePicked] = useState({ emo: !!init.emoOfficeId, imo: !!init.imoOfficeId });

  const [carrierUpdated, setCarrierUpdated] = useState("");
  const [isSaving, withSaving] = useSaving();
  const set = k => v => setF(p => ({ ...p, [k]: v }));

  const [quickCargo, setQuickCargo] = useState({
    count: '', size: '', type: '', weight: '', volume: '',
    distribution: 'all', cargoDescription: '', isDg: false, dgClass: '',
  });
  const [draftContainers,       setDraftContainers]       = useState([]);
  const [containerManagerOpen,  setContainerManagerOpen]  = useState(false);
  const [useContainerManager,   setUseContainerManager]   = useState(false);
  const [contractDgPolicy, setContractDgPolicy] = useState(null); // { dgAllowed, imdgClasses }
  const [selectedSailing,  setSelectedSailing]  = useState(null); // { carrier, vesselName, … }
  const [sailingPickerOpen, setSailingPickerOpen] = useState(false);
  const [savedSchedules,    setSavedSchedules]    = useState([]); // edit mode: persisted sailings
  const [schedLoading,      setSchedLoading]      = useState(false);
  const [confirmSailing,    setConfirmSailing]    = useState(null); // pending sailing awaiting confirmation

  // Open the container manager modal when the sidebar button fires the trigger.
  const prevTriggerRef = useRef(0);
  useEffect(() => {
    if (ctrManagerTrigger > prevTriggerRef.current) {
      setContainerManagerOpen(true);
      prevTriggerRef.current = ctrManagerTrigger;
    }
  }, [ctrManagerTrigger]);

  // Auto-compute preview chips whenever quickCargo changes (no Generate button needed).
  useEffect(() => {
    if (useContainerManager) return;
    const n = parseInt(quickCargo.count, 10);
    if (!n || n < 1 || n > 200 || !quickCargo.size || !quickCargo.type) {
      setDraftContainers([]);
      return;
    }
    const totalWeight = parseFloat(quickCargo.weight) || 0;
    const totalVolume = parseFloat(quickCargo.volume) || 0;
    const perWeight = quickCargo.distribution === 'all'
      ? (totalWeight ? +((totalWeight / n).toFixed(2)) : null)
      : (totalWeight || null);
    const perVolume = quickCargo.distribution === 'all'
      ? (totalVolume ? +((totalVolume / n).toFixed(2)) : null)
      : (totalVolume || null);
    setDraftContainers(Array.from({ length: n }, () => ({
      size: quickCargo.size, type: quickCargo.type,
      grossWeightKg: perWeight, volumeCbm: perVolume,
      cargoDescription: quickCargo.cargoDescription,
      isDg: quickCargo.isDg, dgClass: quickCargo.isDg ? quickCargo.dgClass : '',
      containerNumber: '', sealNumber: '', hsCode: '',
    })));
  }, [quickCargo.count, quickCargo.size, quickCargo.type, quickCargo.weight, quickCargo.volume, quickCargo.distribution, quickCargo.cargoDescription, quickCargo.isDg, quickCargo.dgClass, useContainerManager]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!f.contractId) { setContractDgPolicy(null); return; }
    api.contracts.get(f.contractId)
      .then(c => setContractDgPolicy({ dgAllowed: c.dgAllowed, imdgClasses: c.imdgClasses || [] }))
      .catch(() => setContractDgPolicy(null));
  }, [f.contractId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load persisted schedules for edit mode
  useEffect(() => {
    if (!init.id) return;
    setSchedLoading(true);
    api.schedules.list(init.id)
      .then(setSavedSchedules)
      .catch(() => {})
      .finally(() => setSchedLoading(false));
  }, [init.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync notify party to consignee when "same as consignee" is active
  useEffect(() => {
    if (!sameNotify) return;
    setF(p => {
      if (p.notifyId === p.consigneeId && p.notifyName === p.consigneeName) return p;
      return { ...p, notifyId: p.consigneeId, notifyName: p.consigneeName };
    });
  }, [sameNotify, f.consigneeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const firstLeg    = legs[0] || null;
  const lastLeg     = legs[legs.length - 1] || null;
  // Merchant's Haulage and Customer Arranged legs are the customer's own responsibility —
  // we're not the carrier and don't arrange that haulage, so an incomplete one shouldn't
  // block saving the shipment or count as a missing POL/POD. Derive the shipment's own
  // door-to-door bookend from the first/last leg we're actually responsible for instead —
  // same filter already used for contractMatchRoutingTerm below, just computed earlier so
  // derivedPol/derivedPod can use it too.
  const cLegsForMatch = legs.filter(l => !["Merchant's Haulage", "Customer Arranged"].includes(l.movementType));
  const derivedPol  = cLegsForMatch[0]?.pol || firstLeg?.pol || "";
  const derivedPod  = cLegsForMatch[cLegsForMatch.length - 1]?.pod || lastLeg?.pod || "";

  // EMO/IMO auto-resolution (see officeRes above): ask the server whenever the ports or your own office change...
  useEffect(() => {
    let live = true;
    api.offices.resolve({ pol: derivedPol, pod: derivedPod })
      .then(r => { if (live) setOfficeRes(r); })
      .catch(() => { if (live) setOfficeRes(null); });
    return () => { live = false; };
  }, [derivedPol, derivedPod, activeOffice?.id]);
  // ...and, on a new shipment only, put its answer in every side you haven't picked yourself.
  useEffect(() => {
    if (init.id || !officeRes) return;
    setF(p => ({
      ...p,
      emoOfficeId: officePicked.emo ? p.emoOfficeId : (officeRes.emo?.officeId || ""),
      imoOfficeId: officePicked.imo ? p.imoOfficeId : (officeRes.imo?.officeId || ""),
    }));
  }, [officeRes, officePicked.emo, officePicked.imo, init.id]);
  const pickOffice = (side, key) => id => {
    setF(p => ({ ...p, [key]: id || "" }));
    // Picking the office the rule would pick anyway isn't a pick of your own: ports changing later still move it.
    if (side && !init.id) setOfficePicked(p => ({ ...p, [side]: !!id && id !== officeRes?.[side]?.officeId }));
  };
  const derivedEtd  = firstLeg?.etd || "";
  const derivedEta  = lastLeg?.eta  || "";

  // A journey can have more than one SEA leg (TSP/transshipment routing, e.g. from a
  // Central contract's own multi-leg contract_legs) — legs.find() would silently grab
  // only the FIRST one, giving the wrong Port of Discharge and sailing-search target for
  // anything past a single-hop route. Mirrors RouteSummaryBar's seaLegs/firstSeaLeg
  // pattern in ShipmentDetailPage.jsx.
  const seaLegs     = legs.filter(l => l.legType === "SEA");
  const firstSeaLeg = seaLegs[0] || null;
  const lastSeaLeg  = seaLegs[seaLegs.length - 1] || null;

  // Contract match routing context — excludes Merchant's Haulage and Customer Arranged
  const LEG_LOC_ABBR_C = { Door: "DR", Terminal: "PT", "Container Yard": "CY", CFS: "CFS", [GPS_LOC_TYPE]: "GPS" };
  const contractMatchRoutingTerm = cLegsForMatch.length > 0
    ? (LEG_LOC_ABBR_C[legLocType(cLegsForMatch[0], "pol")] || "PT") + "-" + (LEG_LOC_ABBR_C[legLocType(cLegsForMatch[cLegsForMatch.length - 1], "pod")] || "PT")
    : "";
  const pkuLeg = carrierPickUpLeg(legs), delLeg = carrierDeliveryLeg(legs);
  const contractHaulage = deriveHaulageNeeds(legs);
  // The sailing search follows the picked contract's routing line (agreed 2026-11-05).
  const contractLineHubs = useContractLineHubs(f.contractType === "Central" ? f.contractId : "", f.contractRoutingId);
  // Contract match uses the seaport POL/POD, not the door pickup/delivery location —
  // POL from the first SEA leg, POD from the last, so a multi-leg TSP journey resolves
  // to its true end-to-end sea route instead of just the first hop.
  const contractMatchPol = firstSeaLeg?.pol || derivedPol;
  const contractMatchPod = lastSeaLeg?.pod  || derivedPod;

  const transitDays = (() => {
    if (!derivedEtd || !derivedEta) return null;
    const d1 = new Date(derivedEtd), d2 = new Date(derivedEta);
    if (isNaN(d1) || isNaN(d2)) return null;
    return Math.round((d2 - d1) / 864e5);
  })();
  const tsps = legs.length > 1
    ? legs.slice(0, -1).map(l => ({ code: l.pod, name: l.podName })).filter(t => t.code)
    : [];

  const isCentral = f.contractType === "Central";
  // Feeds ContractField's shipmentTEU (the space-config overage-warning gate in
  // ContractPickerModal) — previously never passed by this caller either, so that gate was
  // dead code app-wide. Edit mode reads the shipment's real containers (nothing here tracks
  // cargo locally once a shipment already exists — that's ShipmentContainersPage's job); create
  // mode reads whichever of the two local cargo-entry paths is active.
  const teuDefsMap = useMemo(() => buildTeuLookup(containerTypeDefs), [containerTypeDefs]);
  const formShipmentTEU = init.id
    ? containers.filter(c => c.shipmentId === init.id).reduce((sum, c) => sum + teuOf(c.size, c.type, teuDefsMap), 0)
    : useContainerManager
      ? draftContainers.reduce((sum, c) => sum + teuOf(c.size, c.type, teuDefsMap), 0)
      : (parseInt(quickCargo.count, 10) || 0) * teuOf(quickCargo.size, quickCargo.type, teuDefsMap);
  // Same three sources, as containers — the contract picker checks container types / DG against a
  // suggested alternative space configuration and prices the rate difference per container.
  const formCargoContainers = init.id
    ? containers.filter(c => c.shipmentId === init.id)
    : useContainerManager
      ? draftContainers
      : Array.from({ length: parseInt(quickCargo.count, 10) || 0 }, () => ({ size: quickCargo.size, type: quickCargo.type, isDg: quickCargo.isDg }));
  const effectiveCarrierCode = firstSeaLeg?.carrierCode || firstLeg?.carrierCode || f.carrierCode || "";
  // Chronological order hard block (TKT-YGIAXG), widened to the whole route (2026-11-03,
  // src/utils/legChain.js): no leg arrives before it departs, and each leg starts where and after
  // the previous one ended. Only dates/ends actually filled in are judged — a leg mid-entry isn't
  // a violation yet, just incomplete.
  const legProblems = legChainProblems(legs);
  const valid = f.incoterm !== ""
    && f.commodityCode.trim().length > 0
    && !!f.shipperId && !!f.consigneeId && !!f.principalId
    && !!f.emoOfficeId && !!f.imoOfficeId
    && legProblems.length === 0
    && (!isCentral || f.contractId.trim().length > 0)
    && (!init.id ? (legs.length > 0 && !!derivedPol && !!derivedPod && !!effectiveCarrierCode) : true);

  // → { ok } or { ok: false, error, shown }. leaving: called by the editor registry on the way out (validation phase 3):
  // the reason is returned for the registry to show, not toasted, and the page doesn't open the new shipment.
  const handleSave = async ({ leaving = false } = {}) => {
    if (!valid) {
      setTouch({ incoterm: true, commodityCode: true, legs: true, parties: true, offices: true });
      const missing = [];
      if (!f.shipperId || !f.consigneeId || !f.principalId) missing.push("Parties");
      if (!f.incoterm) missing.push("Incoterm");
      if (!f.commodityCode.trim()) missing.push("Commodity");
      if (!f.emoOfficeId || !f.imoOfficeId) missing.push("EMO/IMO offices");
      if (!init.id) {
        if (legs.length === 0) missing.push("at least one Leg");
        else if (!derivedPol || !derivedPod) missing.push("Leg POL/POD");
        else if (!effectiveCarrierCode) missing.push("Carrier on leg");
      }
      if (isCentral && !f.contractId.trim()) missing.push("Contract (required for Central)");
      const why = [missing.length ? `missing required fields: ${missing.join(", ")}` : "",
        legProblems.length ? `route legs: ${legProblems[0].message}` + (legProblems.length > 1 ? ` (${legProblems.length - 1} more listed under the legs)` : "") : ""]
        .filter(Boolean);
      if (!leaving) {
        if (missing.length) toast.error(`Missing required fields: ${missing.join(", ")}.`);
        if (legProblems.length) toast.error(`Route legs: ${legProblems[0].message}` +
          (legProblems.length > 1 ? ` (${legProblems.length - 1} more listed under the legs)` : ""));
      }
      return { ok: false, error: why.join("; ") || "it can't be saved yet" };
    }
    // Containers managed via modal take priority; otherwise rebuild from quickCargo.
    let containersToSave = draftContainers;
    const qn = parseInt(quickCargo.count, 10);
    if (!useContainerManager && !init.id && qn > 0 && quickCargo.size && quickCargo.type) {
      const totalWeight = parseFloat(quickCargo.weight) || 0;
      const totalVolume = parseFloat(quickCargo.volume) || 0;
      const perWeight = quickCargo.distribution === 'all'
        ? (totalWeight ? +((totalWeight / qn).toFixed(2)) : null)
        : (totalWeight || null);
      const perVolume = quickCargo.distribution === 'all'
        ? (totalVolume ? +((totalVolume / qn).toFixed(2)) : null)
        : (totalVolume || null);
      containersToSave = Array.from({ length: qn }, () => ({
        size: quickCargo.size, type: quickCargo.type,
        grossWeightKg: perWeight, volumeCbm: perVolume,
        cargoDescription: quickCargo.cargoDescription,
        isDg: quickCargo.isDg, dgClass: quickCargo.isDg ? quickCargo.dgClass : '',
        containerNumber: '', sealNumber: '', hsCode: '',
      }));
    }
    if (contractDgPolicy && containersToSave.some(c => c.isDg)) {
      const dgContainers = containersToSave.filter(c => c.isDg);
      if (!contractDgPolicy.dgAllowed) {
        const error = "the selected contract does not permit DG cargo: remove the DG containers or change the contract";
        if (!leaving) toast.error("Cannot save: the selected contract does not permit DG cargo. Remove DG containers or change the contract.");
        return { ok: false, error };
      }
      if (contractDgPolicy.imdgClasses.length > 0) {
        const blocked = dgContainers.find(c => c.dgClass && !contractDgPolicy.imdgClasses.includes(c.dgClass));
        if (blocked) {
          const error = `IMDG class ${blocked.dgClass} is not permitted by the selected contract (allowed: ${contractDgPolicy.imdgClasses.join(", ")})`;
          if (!leaving) toast.error(`Cannot save: ${error}.`);
          return { ok: false, error };
        }
      }
    }
    // Saved from here on (the page may move on while it saves: opening the new shipment); back to unsaved if it fails.
    const before = pristine.current;
    pristine.current = userView();
    // Editing an existing shipment with no (or no longer any) legs must never clobber its
    // already-saved pol/pod with an empty derived value — a real gap: create mode's own `valid`
    // gate already requires derivedPol/derivedPod to be non-empty before Save is reachable at
    // all, but edit mode's gate deliberately doesn't (a shipment with zero legs, e.g. created
    // via direct API import, must still be editable for unrelated fields like Booking
    // Reference) — this payload was still unconditionally sending the derived (here, blank)
    // value regardless, which the server correctly rejects as "pol and pod are required".
    try {
      await withSaving(() => onSave({
        ...f,
        pol: derivedPol || (init.id ? init.pol : ""),
        pod: derivedPod || (init.id ? init.pod : ""),
        etd: derivedEtd,
        eta: derivedEta,
        carrierCode: effectiveCarrierCode,
        declaredValue: (f.declaredValue !== "" && Number(f.declaredValue) >= 0) ? Number(f.declaredValue) : null,
        // A new shipment booked through Where to book or the contract search: its containers go along so the server can check
        // the price and the space before creating it (they are saved after it, as always; lib/steering-booking.js).
        ...(f.bookedFrom && !init.id ? { containers: (containersToSave || []).map(c => ({ size: c.size, type: c.type, isDg: !!c.isDg,
          isNonOperatingReefer: !!c.isNonOperatingReefer, grossWeightKg: c.grossWeightKg ?? null, volumeCbm: c.volumeCbm ?? null })) } : {}),
      }, draftLegs || [], containersToSave, selectedSailing, { leaving }));
      return { ok: true };
    } catch {
      // onSave has already told the user (toast, or the can't-be-cancelled pop-up) and rethrows only so the form stays
      // open; left uncaught it surfaced as an unhandled rejection on every failed save.
      pristine.current = before;
      return { ok: false, shown: true, error: "the shipment wasn't saved" };
    }
  };

  // Leaving the page (validation phase 3; replaces the form's own "Leave and discard them?" confirm): a complete form is
  // saved as Create Shipment / Save Changes saves it, then the page moves on; an incomplete one keeps the page with its
  // fields marked. Cancel is the way to drop it. Only what you changed counts: the offices the rule fills in, and the
  // notify party copying the consignee, don't.
  const userView = () => JSON.stringify({
    f: { ...f, emoOfficeId: init.id || officePicked.emo ? f.emoOfficeId : "", imoOfficeId: init.id || officePicked.imo ? f.imoOfficeId : "",
      ...(sameNotify ? { notifyId: "", notifyName: "" } : {}) },
    sameNotify, legs: draftLegs || [], quickCargo, managed: useContainerManager ? draftContainers : null,
    sailing: selectedSailing ? [selectedSailing.scheduleId || "", selectedSailing.vesselName || "", selectedSailing.voyageNumber || ""] : null,
  });
  const pristine = useRef(null);
  if (pristine.current === null) pristine.current = userView();
  const discardAndBack = () => { pristine.current = userView(); onBack?.(); };
  useUnsavedChanges({
    id: "shipment-form", label: init.id ? `Edit ${init.id}` : "New shipment",
    enabled: !!canEdit,
    isDirty: () => userView() !== pristine.current,
    save: () => handleSave({ leaving: true }),
    reveal: () => revealElement(document.querySelector('[data-testid="shipment-form-card"]')),
  });

  const statusColor = { Active: T.success, Completed: T.info, Cancelled: T.danger, "On Hold": T.warning }[f.status] || T.textMuted;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

      {/* ── Parties ───────────────────────────────────────────────────────────── */}
      <SectionDivider label="Parties" id="shpform-parties" />
      <div data-testid="shipment-form-parties-section" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
        <div data-testid="shipment-form-shipper-field">
          <CustomerCombobox label="Shipper" required
            value={{ id: f.shipperId, name: f.shipperName }}
            onChange={v => setF(p => withFollowedPrincipal(p, { ...p, shipperId: v.id, shipperName: v.name }))} />
        </div>
        <div data-testid="shipment-form-consignee-field">
          <CustomerCombobox label="Consignee" required
            value={{ id: f.consigneeId, name: f.consigneeName }}
            onChange={v => setF(p => withFollowedPrincipal(p, { ...p, consigneeId: v.id, consigneeName: v.name }))} />
        </div>
        <div data-testid="shipment-form-principal-field">
          <CustomerCombobox label="Principal" required
            value={{ id: f.principalId, name: f.principalName }}
            onChange={v => setF(p => ({ ...p, principalId: v.id, principalName: v.name }))} />
          <PrincipalHint f={f} />
        </div>
      </div>
      {touched.parties && (!f.shipperId || !f.consigneeId || !f.principalId) && (
        <FieldError show msg="Shipper, Consignee and Principal are required" />
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 7, cursor: "pointer",
          fontFamily: T.body, fontSize: 12, color: T.textMuted, userSelect: "none", width: "fit-content" }}>
          <input type="checkbox" checked={!sameNotify} data-testid="shipment-form-different-notify-checkbox"
            onChange={e => {
              const diff = e.target.checked;
              setSameNotify(!diff);
              if (!diff) setF(p => ({ ...p, notifyId: p.consigneeId, notifyName: p.consigneeName }));
            }}
            style={{ accentColor: T.accent, width: 13, height: 13 }} />
          Different notify party
        </label>
        {sameNotify
          ? <div style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted, fontStyle: "italic", paddingLeft: 2 }}>
              {f.consigneeName
                ? <>Notify → <span style={{ color: T.text, fontStyle: "normal" }}>{f.consigneeName}</span></>
                : "Same as Consignee (select a Consignee above)"}
            </div>
          : <div data-testid="shipment-form-notify-field">
              <CustomerCombobox label="Notify Party"
                value={{ id: f.notifyId, name: f.notifyName }}
                onChange={v => setF(p => ({ ...p, notifyId: v.id, notifyName: v.name }))} />
            </div>
        }
      </div>

      {/* ── Cargo ─────────────────────────────────────────────────────────────── */}
      <SectionDivider label="Cargo" id="shpform-cargo" />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div data-testid="shipment-form-incoterm-field">
          <Sel label="Incoterm" value={f.incoterm}
            onChange={v => {
              touch("incoterm");
              // C/D terms → the seller pays → the shipper is the principal; E/F terms → the buyer arranges → the consignee
              // (src/utils/incotermPrincipal.js, the server's rule too). A principal someone chose isn't moved.
              setF(p => withFollowedPrincipal(p, { ...p, incoterm: v,
                // Freight Terms nobody picked follows the incoterm too (E/F terms Collect, C/D Prepaid), while the payment
                // terms aren't saved: saved ones keep Freight Terms in step on the server (lib/payment-terms.js).
                ...(init.paymentTerms ? {} : { freightTerms: followFreightTerms(p.freightTerms, p.incoterm, v) }) }));
            }} required
            error={touched.incoterm && !f.incoterm}
            options={[
              { value: "", label: "Select incoterm…" },
              ...INCOTERMS_2020.map(t => ({ value: t.code, label: `${t.code} – ${t.name}` })),
            ]}
          />
          <FieldError show={touched.incoterm && !f.incoterm} msg="Incoterm is required" />
        </div>
        <div data-testid="shipment-form-freight-terms-field">
          <Sel label="Freight Terms" value={f.freightTerms} onChange={set("freightTerms")}
            options={[
              { value: "Prepaid",                label: "Prepaid" },
              { value: "Collect",                label: "Collect" },
              { value: "Payable at Destination", label: "Payable at Destination" },
            ]}
          />
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div data-testid="shipment-form-movement-type-field">
          <Sel label="Movement Type" value={f.movementType} onChange={set("movementType")}
            options={[
              { value: "FCL", label: "FCL — Full Container Load" },
              { value: "LCL", label: "LCL — Less than Container Load" },
              { value: "BCO", label: "BCO — Beneficial Cargo Owner" },
            ]}
          />
        </div>
        <div data-testid="shipment-form-service-type-field">
          <Sel label="Service Type" value={f.serviceType} onChange={set("serviceType")}
            options={[
              { value: "Port-to-Port",     label: "Port-to-Port (P2P)" },
              { value: "Door-to-Port",     label: "Door-to-Port (D2P)" },
              { value: "Port-to-Door",     label: "Port-to-Door (P2D)" },
              { value: "Door-to-Door",     label: "Door-to-Door (D2D)" },
            ]}
          />
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div data-testid="shipment-form-commodity-field">
          <div style={errRing(touched.commodityCode && !f.commodityCode)}>
            <Field label={
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                Commodity <CommodityHint />
              </span>
            } required>
              <CommodityCombobox value={f.commodityCode}
                onChange={v => { set("commodityCode")(v); touch("commodityCode"); }} />
            </Field>
          </div>
          <FieldError show={touched.commodityCode && !f.commodityCode} msg="Commodity is required" />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <div data-testid="shipment-form-declared-value-field">
            <Inp label="Declared Value" value={f.declaredValue}
              onChange={v => {
                // Strip any leading minus outright rather than silently no-op'ing the whole
                // keystroke — a plain reject-if-negative left a stray "-" or "00" artifact
                // behind when typing "-500" character by character (each partial value like
                // "-" or "-5" bounced differently against a type="number" input's own DOM
                // value coercion). Stripping is deterministic regardless of typing order.
                const cleaned = v.replace(/-/g, "");
                if (cleaned !== "" && Number(cleaned) < 0) return;
                setF(p => ({ ...p, declaredValue: cleaned }));
              }}
              placeholder="0.00" type="number" min="0" step="0.01"
              hint="Customs / insured value of the goods" />
          </div>
          <div data-testid="shipment-form-declared-value-currency-field">
            <Sel label="Currency" value={f.declaredValueCurrency}
              onChange={v => setF(p => ({ ...p, declaredValueCurrency: v }))}
              options={["USD","EUR","GBP","CNY","JPY","AUD","CAD","CHF","SGD","HKD"].map(c => ({ value: c, label: c }))}
              hint="Currency the declared value is expressed in" />
          </div>
        </div>
      </div>

      {/* ── Offices ───────────────────────────────────────────────────────────── */}
      <SectionDivider label="Offices" id="shpform-offices" />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
        {[
          { key: "emoOfficeId", side: "emo", label: "Export Managing Office (EMO)", required: true,  dept: "SE", portWord: "port of loading" },
          { key: "imoOfficeId", side: "imo", label: "Import Managing Office (IMO)", required: true,  dept: "SI", portWord: "port of discharge" },
          { key: "controllingOfficeId", side: null, label: "Controlling Office",   required: false, dept: null },
        ].map(({ key, side, label, required, dept, portWord }) => {
          const candidates = dept ? offices.filter(o => o.department === dept && o.isActive) : offices.filter(o => o.isActive);
          const res = side ? officeRes?.[side] : null;
          const picked = side ? officePicked[side] : false;
          const missing = required && touched.offices && !f[key];
          const officeWord = dept === "SE" ? "export" : "import";
          const nameOf = id => offices.find(o => o.id === id)?.name || "";
          const linkBtn = (text, onClick, testid) => (
            <button type="button" onClick={onClick} data-testid={testid}
              style={{ background: "none", border: "none", padding: 0, cursor: "pointer", color: T.accent,
                fontFamily: T.body, fontSize: 11.5, fontWeight: 600, textDecoration: "underline", textUnderlineOffset: 2 }}>{text}</button>
          );
          // The line under the lookup says where the office came from, or why there's none yet.
          let source = null;
          if (side && !init.id) {
            if (f[key] && picked) source = <>Chosen by you{res && (res.status === "auto" || res.status === "several") && linkBtn(
              res.status === "auto" && res.officeId !== f[key] ? `Use automatic: ${nameOf(res.officeId)}` : "Use automatic",
              () => setOfficePicked(p => ({ ...p, [side]: false })), `shipment-form-office-use-auto-${key}`)}</>;
            else if (f[key] && res?.status === "auto" && res.officeId === f[key]) source = res.reason;
            else if (!f[key] && (res?.status === "several" || res?.status === "none")) source = `${res.reason}.`;
          } else if (side && init.id && res?.status === "auto" && res.officeId && res.officeId !== f[key]) {
            source = <>For these ports the rule would pick {nameOf(res.officeId)}{linkBtn("Use it",
              () => setF(p => ({ ...p, [key]: res.officeId })), `shipment-form-office-use-rule-${key}`)}</>;
          }
          const tag = side && !init.id && f[key] ? (
            <span data-testid={`shipment-form-office-tag-${key}`}
              style={{ fontFamily: T.mono, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em", padding: "2px 6px", borderRadius: 4, flexShrink: 0,
                ...(picked ? { background: T.info + "1a", color: T.info } : { background: T.accent + "1f", color: T.accent }) }}>
              {picked ? "YOUR PICK" : "AUTO"}
            </span>
          ) : null;
          const placeholder = !side ? "None (optional) · search to add…"
            : (!res || res.status === "wait") && !init.id ? `Search ${officeWord} offices… (fills in from the ${portWord})`
            : `Search ${officeWord} office by name, code or country…`;
          return (
            <div key={key} data-testid={`shipment-form-office-field-${key}`}>
              <div style={{ fontFamily: T.body, fontSize: 10.5, color: T.textMuted, fontWeight: 600,
                textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 5 }}>
                {label}{required && <span style={{ color: T.danger, marginLeft: 2 }}>*</span>}
              </div>
              <OfficeCombobox offices={candidates} value={f[key] || ""} onChange={pickOffice(side, key)}
                placeholder={placeholder} allowClear={!required}
                fitIds={res?.fitIds || null} fitWhy={res?.reason || ""} chipTag={tag} invalid={missing}
                testId={`shipment-form-office-${key}`} />
              {source && (
                <div data-testid={`shipment-form-office-source-${key}`}
                  style={{ fontFamily: T.body, fontSize: 11.5, color: T.textMuted, marginTop: 5, display: "flex", flexWrap: "wrap", gap: "4px 10px", alignItems: "baseline" }}>
                  {source}
                </div>
              )}
              {missing && (
                <div data-testid={`shipment-form-office-error-${key}`} style={{ fontFamily: T.body, fontSize: 11.5, color: T.danger, fontWeight: 600, marginTop: 5 }}>
                  {(!res || res.status === "wait") ? `Choose the ${portWord}, or search for an office.` : `${dept === "SE" ? "An export" : "An import"} managing office is required.`}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* ── Transport & References ─────────────────────────────────────────────── */}
      <SectionDivider label="Transport & References" id="shpform-transport" />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <div data-testid="shipment-form-place-of-receipt-field">
          <Inp label="Place of Receipt" value={f.placeOfReceipt} onChange={set("placeOfReceipt")}
            placeholder="e.g. Inland depot, city" hint="Where cargo is received from shipper" />
        </div>
        <div data-testid="shipment-form-place-of-delivery-field">
          <Inp label="Place of Delivery" value={f.placeOfDelivery} onChange={set("placeOfDelivery")}
            placeholder="e.g. Inland destination, city" hint="Where cargo is delivered to consignee" />
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
        <div data-testid="shipment-form-cargo-ready-date-field">
          <DatePicker label="Cargo Ready Date" value={f.cargoReadyDate} onChange={set("cargoReadyDate")} />
        </div>
        <div data-testid="shipment-form-booking-ref-field">
          <Inp label="Booking Reference" value={f.bookingRef} onChange={set("bookingRef")} placeholder="BK-2025-00123" mono />
        </div>
        {init.id
          ? <div data-testid="shipment-form-bl-number-field">
              <Inp label="B/L Number" value={f.blNumber} onChange={set("blNumber")} placeholder="MAEU123456789" mono />
            </div>
          : <div />}
      </div>
      {init.id && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
          <div data-testid="shipment-form-bl-release-type-field">
            <Sel label="B/L Release Type" value={f.blReleaseType} onChange={set("blReleaseType")}
              hint="What actually releases cargo at destination"
              options={[{ value: "", label: "— Not yet decided —" },
                ...BL_RELEASE_TYPES.map(t => ({ value: t, label: t }))]} />
          </div>
          <div data-testid="shipment-form-master-bl-number-field">
            <Inp label="Master B/L Number" value={f.masterBlNumber} onChange={set("masterBlNumber")}
              placeholder="MAEU987654321" mono
              hint="Carrier's own B/L, when booked through an NVOCC/forwarder — B/L Number above is the House B/L" />
          </div>
          <div data-testid="shipment-form-master-bl-release-type-field">
            <Sel label="Master B/L Release Type" value={f.masterBlReleaseType} onChange={set("masterBlReleaseType")}
              hint="A separate release event: the vessel operator to the NVOCC's own agent — distinct from B/L Release Type above, which governs the NVOCC's release to the actual consignee"
              options={[{ value: "", label: "— Not yet decided —" },
                ...BL_RELEASE_TYPES.map(t => ({ value: t, label: t }))]} />
          </div>
        </div>
      )}
      {init.id && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 12 }}>
          <div data-testid="shipment-form-coload-tariff-ref-field">
            <Inp label="Co-Load Tariff Reference" value={f.coloadTariffReference} onChange={set("coloadTariffReference")}
              placeholder="e.g. the co-loading NVOCC's own tariff/contract number"
              hint="Only when this shipment's own NVOCC has no direct contract with the vessel operator and tenders cargo through another NVOCC's own tariff — assign that NVOCC as a 'Co-Loading NVOCC' party on Parties & Offices; leave blank for the direct NVOCC-to-vessel-operator case" />
          </div>
        </div>
      )}
      <LegsTable
        shipmentId={init.id}
        draftLegs={draftLegs}
        onDraftLegsChange={legs => onDraftLegsChange?.(legs)}
        onLegsChange={setLegs}
        inheritedCarrier={f.carrierCode}
        inheritedContractType={f.contractType}
        inheritedContractRef={f.contractRef}
        loopCode={savedSchedules[0]?.service || ""}
        canEdit={canEdit}
      />

      {/* ── Route summary (derived from legs) ─────────────────────────────────── */}
      {(() => {
        const seaPolCode = firstSeaLeg?.pol || derivedPol;
        const seaPodCode = lastSeaLeg?.pod  || derivedPod;
        const seaPolName = firstSeaLeg?.polName || (firstSeaLeg ? null : firstLeg?.polName);
        const seaPodName = lastSeaLeg?.podName  || (lastSeaLeg  ? null : lastLeg?.podName);
        const gridCols = `${pkuLeg ? "auto " : ""}1fr auto 1fr${delLeg ? " auto" : ""}`;
        const doorCell = { padding: "12px 14px", display: "flex", flexDirection: "column", gap: 3, background: T.surface };
        const labelStyle = { fontFamily: T.body, fontSize: 9, fontWeight: 700, textTransform: "uppercase",
          letterSpacing: "0.09em", color: T.textMuted };
        return (
          <div id="shpform-route" data-testid="shipment-form-route-summary" style={{ display: "grid", gridTemplateColumns: gridCols,
            background: T.bg, border: `1px solid ${T.border}`, borderRadius: 8, overflow: "hidden" }}>

            {/* PKU flanking cell */}
            {pkuLeg && (
              <div id="shpform-route-pku" style={{ ...doorCell, borderRight: `1px dashed ${T.border}` }}>
                <span style={{ ...labelStyle, color: T.accent }}>Pick-up</span>
                <span style={{ fontFamily: T.mono, fontSize: 15, fontWeight: 700, color: T.text }}>{formatLegPoint(pkuLeg, "pol").code || "—"}</span>
                {formatLegPoint(pkuLeg, "pol").name && <span style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted }}>{formatLegPoint(pkuLeg, "pol").name}</span>}
                <span style={{ fontFamily: T.body, fontSize: 10, color: T.textMuted }}>Carrier's Haulage →</span>
              </div>
            )}

            {/* POL */}
            <div id="shpform-route-pol" style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 3 }}>
              <span style={labelStyle}>Port of Loading</span>
              <span style={{ fontFamily: T.mono, fontSize: 15, fontWeight: 700,
                color: seaPolCode ? T.text : T.border }}>{seaPolCode || "—"}</span>
              {seaPolName
                ? <span style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted }}>{seaPolName}</span>
                : <span style={{ fontFamily: T.body, fontSize: 11, color: T.border, fontStyle: "italic" }}>Add a leg to set</span>}
            </div>

            {/* Centre: ETD → transit → ETA */}
            <div id="shpform-route-transit" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
              gap: 6, padding: "12px 24px",
              borderLeft: `1px solid ${T.border}`, borderRight: `1px solid ${T.border}`,
              background: T.surface }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}>
                  <span style={labelStyle}>ETD</span>
                  <span style={{ fontFamily: T.mono, fontSize: 12, color: derivedEtd ? T.text : T.border }}>
                    {derivedEtd || "—"}</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                  {transitDays !== null && transitDays >= 0
                    ? <span style={{ fontFamily: T.mono, fontSize: 11, fontWeight: 700, color: T.accent,
                        background: T.accentBg, border: `1px solid ${T.accent}33`,
                        borderRadius: 10, padding: "2px 10px", whiteSpace: "nowrap" }}>
                        {transitDays}d transit
                      </span>
                    : transitDays !== null && transitDays < 0
                      ? <span title="ETA is before ETD — fix leg dates before saving" style={{ fontFamily: T.mono, fontSize: 11,
                          fontWeight: 700, color: T.danger, background: T.danger + "18",
                          border: `1px solid ${T.danger}44`, borderRadius: 10,
                          padding: "2px 10px", whiteSpace: "nowrap", cursor: "default",
                          display: "inline-flex", alignItems: "center", gap: 3 }}>
                          <IconWarning size={10} />dates
                        </span>
                      : <span style={{ color: T.border, fontSize: 16 }}>→</span>}
                </div>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}>
                  <span style={labelStyle}>ETA</span>
                  <span style={{ fontFamily: T.mono, fontSize: 12, color: derivedEta ? T.text : T.border }}>
                    {derivedEta || "—"}</span>
                </div>
              </div>
              {tsps.length > 0 && (
                <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap", justifyContent: "center" }}>
                  {tsps.map((tsp, i) => (
                    <span key={`${tsp.code}-${i}`} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      {i > 0 && <span style={{ color: T.textMuted, fontSize: 10 }}>›</span>}
                      <span title={tsp.name || tsp.code}
                        style={{ fontFamily: T.mono, fontSize: 15, fontWeight: 700, color: T.text,
                          background: T.bg, border: `1px solid ${T.border}`, borderRadius: 4,
                          padding: "1px 7px" }}>
                        {tsp.code}
                      </span>
                    </span>
                  ))}
                </div>
              )}
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                {(() => {
                  const code = firstSeaLeg?.carrierCode || firstLeg?.carrierCode || f.carrierCode;
                  return (
                    <span style={{ fontFamily: T.mono, fontSize: 12, fontWeight: 700,
                      color: code ? T.accent : T.border }}>
                      {code || "—"}
                    </span>
                  );
                })()}
                {legs.length > 1 && (
                  <span style={{ fontFamily: T.body, fontSize: 10, color: T.textMuted }}>
                    · {legs.length} legs
                  </span>
                )}
              </div>
            </div>

            {/* POD */}
            <div id="shpform-route-pod" style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 3, textAlign: "right" }}>
              <span style={{ ...labelStyle, textAlign: "right" }}>Port of Discharge</span>
              <span style={{ fontFamily: T.mono, fontSize: 15, fontWeight: 700,
                color: seaPodCode ? T.text : T.border }}>{seaPodCode || "—"}</span>
              {seaPodName
                ? <span style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted }}>{seaPodName}</span>
                : <span style={{ fontFamily: T.body, fontSize: 11, color: T.border, fontStyle: "italic" }}>Add a leg to set</span>}
            </div>

            {/* DEL flanking cell */}
            {delLeg && (
              <div id="shpform-route-del" style={{ ...doorCell, borderLeft: `1px dashed ${T.border}`, textAlign: "right" }}>
                <span style={{ ...labelStyle, color: T.accent }}>Delivery</span>
                <span style={{ fontFamily: T.mono, fontSize: 15, fontWeight: 700, color: T.text }}>{formatLegPoint(delLeg, "pod").code || "—"}</span>
                {formatLegPoint(delLeg, "pod").name && <span style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted }}>{formatLegPoint(delLeg, "pod").name}</span>}
                <span style={{ fontFamily: T.body, fontSize: 10, color: T.textMuted }}>→ Carrier's Haulage</span>
              </div>
            )}
          </div>
        );
      })()}

      <FieldError show={touched.legs && !init.id && legs.length === 0}
        msg="At least one leg is required — add a leg to set Port of Loading, Port of Discharge, and ETD" />

      {/* ── Containers (new shipment only; hidden when manager has ≥1 container) ─ */}
      {!init.id && useContainerManager && draftContainers.length >= 1 && (
        <>
          <SectionDivider label="Containers" id="shpform-containers" />
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px",
            background: T.bg, border: `1px solid ${T.accent}33`, borderRadius: 8 }}>
            <span style={{ fontFamily: T.mono, fontSize: 12, color: T.accent, fontWeight: 700 }}>
              {draftContainers.length} container{draftContainers.length !== 1 ? 's' : ''} configured
            </span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, flex: 1 }}>
              {draftContainers.map((c, i) => (
                <span key={i} style={{ fontFamily: T.mono, fontSize: 11, fontWeight: 600,
                  background: T.accentBg, color: T.accent, border: `1px solid ${T.accent}44`,
                  borderRadius: 6, padding: "2px 8px", whiteSpace: "nowrap" }}>
                  #{i + 1} · {c.size}{c.type}{c.grossWeightKg ? ` · ${c.grossWeightKg} kg` : ''}{c.isDg ? ` · DG ${c.dgClass}` : ''}
                </span>
              ))}
            </div>
            <button type="button" onClick={() => setContainerManagerOpen(true)}
              data-testid="shipment-form-containers-edit-btn"
              style={{ background: "none", border: `1px solid ${T.border}`, borderRadius: 5,
                cursor: "pointer", color: T.text, fontFamily: T.body, fontSize: 11,
                padding: "4px 10px", whiteSpace: "nowrap" }}>
              Edit
            </button>
          </div>
        </>
      )}
      {!init.id && !(useContainerManager && draftContainers.length >= 1) && (
        <>
          <SectionDivider label="Containers" id="shpform-containers" />

          <div data-testid="shipment-form-quick-cargo-section" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, alignItems: "start" }}>
            {/* Left: cargo fields stacked */}
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {/* Row 1: Count · Type · Weight · Volume */}
              <div style={{ display: "grid", gridTemplateColumns: "72px 163px 130px 120px", gap: 10, alignItems: "end" }}>
                <div data-testid="shipment-form-quick-cargo-count-field">
                  <Inp label="Count" value={quickCargo.count}
                    onChange={v => setQuickCargo(q => ({ ...q, count: v.replace(/\D/g, '') }))}
                    placeholder="1" mono />
                </div>
                <div data-testid="shipment-form-quick-cargo-type-field">
                  <div style={{ fontFamily: T.body, fontSize: 10.5, color: T.textMuted, fontWeight: 600,
                    textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 5 }}>
                    Container Type
                  </div>
                  <ContainerTypeField
                    size={quickCargo.size} type={quickCargo.type}
                    onChange={opt => setQuickCargo(q => ({ ...q, size: opt?.size || '20', type: opt?.type || 'DC' }))} />
                </div>
                <div data-testid="shipment-form-quick-cargo-weight-field">
                  <Inp label="Weight (kg)" value={quickCargo.weight}
                    onChange={v => setQuickCargo(q => ({ ...q, weight: v }))}
                    placeholder="e.g. 18000" mono />
                </div>
                <div data-testid="shipment-form-quick-cargo-volume-field">
                  <Inp label="Volume (CBM)" value={quickCargo.volume}
                    onChange={v => setQuickCargo(q => ({ ...q, volume: v }))}
                    placeholder="e.g. 28" mono />
                </div>
              </div>

              {/* Row 2: Distribution + DG flag inline */}
              <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <div>
                  <div style={{ fontFamily: T.body, fontSize: 10.5, color: T.textMuted, fontWeight: 600,
                    textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 5 }}>
                    Distribution
                  </div>
                  <select value={quickCargo.distribution}
                    onChange={e => setQuickCargo(q => ({ ...q, distribution: e.target.value }))}
                    data-testid="shipment-form-quick-cargo-distribution-select"
                    style={{ ...inputBase, fontFamily: T.body, fontSize: 13, cursor: "pointer", width: "fit-content" }}>
                    <option value="all">Total ÷ N</option>
                    <option value="per">Per container</option>
                  </select>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, paddingTop: 20 }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer",
                    fontFamily: T.body, fontSize: 13, color: T.text, userSelect: "none", whiteSpace: "nowrap" }}>
                    <input type="checkbox" checked={quickCargo.isDg} data-testid="shipment-form-quick-cargo-dg-checkbox"
                      onChange={e => setQuickCargo(q => ({ ...q, isDg: e.target.checked, dgClass: '' }))} />
                    DG Cargo
                  </label>
                  {quickCargo.isDg && (
                    <>
                      <select value={quickCargo.dgClass}
                        onChange={e => setQuickCargo(q => ({ ...q, dgClass: e.target.value }))}
                        data-testid="shipment-form-quick-cargo-dgclass-select"
                        style={{ ...inputBase, fontFamily: T.body, fontSize: 13, cursor: "pointer" }}>
                        <option value="">Select IMDG class…</option>
                        {IMDG_CLASSES.map(c => <option key={c.code} value={c.code}>{c.label} — {c.name}</option>)}
                      </select>
                      {(() => {
                        if (!contractDgPolicy) return null;
                        if (!contractDgPolicy.dgAllowed)
                          return <span style={{ fontFamily: T.body, fontSize: 11, color: T.danger, whiteSpace: "nowrap" }}>Contract blocks DG</span>;
                        if (contractDgPolicy.imdgClasses.length > 0 && quickCargo.dgClass && !contractDgPolicy.imdgClasses.includes(quickCargo.dgClass))
                          return <span style={{ fontFamily: T.body, fontSize: 11, color: T.danger, whiteSpace: "nowrap" }}>Class not permitted</span>;
                        if (contractDgPolicy.dgAllowed)
                          return <span style={{ fontFamily: T.body, fontSize: 11, color: T.success, whiteSpace: "nowrap",
                            display: "inline-flex", alignItems: "center", gap: 3 }}><IconCheck size={10} />Permitted</span>;
                        return null;
                      })()}
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Right: Cargo Description (tall textarea) */}
            <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
              <div style={{ fontFamily: T.body, fontSize: 10.5, color: T.textMuted, fontWeight: 600,
                textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 5 }}>
                Cargo Description
              </div>
              <textarea
                data-testid="shipment-form-quick-cargo-description-textarea"
                value={quickCargo.cargoDescription}
                onChange={e => setQuickCargo(q => ({ ...q, cargoDescription: e.target.value }))}
                placeholder="e.g. Electronics components in cartons"
                rows={5}
                style={{ ...inputBase, fontFamily: T.body, fontSize: 13, resize: "vertical",
                  flex: 1, minHeight: 110, padding: "8px 10px", lineHeight: 1.5 }} />
            </div>
          </div>

          {/* Preview chips — auto-updated as fields change */}
          {draftContainers.length > 0 && (() => {
            const c0 = draftContainers[0];
            const typeLabel = `${c0.size}${c0.type}`;
            const wt  = c0.grossWeightKg != null ? `${c0.grossWeightKg.toLocaleString()} kg` : null;
            const vol = c0.volumeCbm     != null ? `${c0.volumeCbm} CBM` : null;
            const dg  = c0.isDg ? (c0.dgClass ? `DG ${c0.dgClass}` : 'DG') : null;
            const parts = [typeLabel, wt, vol, dg].filter(Boolean);
            return (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {draftContainers.map((_, i) => (
                  <span key={i} style={{
                    fontFamily: T.mono, fontSize: 11, fontWeight: 600,
                    background: T.accentBg, color: T.accent,
                    border: `1px solid ${T.accent}44`, borderRadius: 6,
                    padding: "2px 8px", whiteSpace: "nowrap",
                  }}>
                    #{i + 1} · {parts.join(' · ')}
                  </span>
                ))}
              </div>
            );
          })()}
        </>
      )}

      {/* ── Contract ──────────────────────────────────────────────────────────── */}
      <SectionDivider label="Contract" id="shpform-contract" />
      <div data-testid="shipment-form-contract-type-field">
      <ContractTypeInput value={f.contractType} onChange={v => {
        if (v !== "Central") {
          setF(p => ({ ...p, contractType: v, contractId: "", contractRef: "", contractRoutingId: "", allocationId: "" }));
          return;
        }
        if (!init.id) {
          // Central contract matching needs BOTH a route (contractMatchPol/Pod, fed into
          // ContractField below) and cargo details — the old check only ever looked at
          // containers, so clicking Central with neither set silently blamed only the cargo
          // side and never mentioned the missing POL/POD.
          const hasContainers = (useContainerManager && draftContainers.length >= 1)
            || (parseInt(quickCargo.count, 10) > 0 && quickCargo.size && quickCargo.type);
          const missing = [];
          if (!derivedPol || !derivedPod) missing.push("POL/POD");
          if (!hasContainers) missing.push("containers");
          if (missing.length > 0) {
            toast.warning(`Add ${missing.join(" and ")} first — Central Contract eligibility is verified against your route and cargo details.`);
            return;
          }
        }
        set("contractType")(v);
      }} />
      </div>
      {isCentral && (
        <ContractField
          shipmentTEU={formShipmentTEU}
          cargo={{ principalId: f.principalId, principalName: f.principalName, commodityCode: f.commodityCode, containers: formCargoContainers }}
          value={{ id: f.contractId, ref: f.contractRef, allocationId: f.allocationId, routingId: f.contractRoutingId }}
          onChange={({ id, ref, carrierCode, routingId, allocationId, spaceSkipReason, spaceOverageReason, spaceSelection, steeringReason, booking }) => {
            setF(p => {
              const next = {
                ...p,
                contractId:         id,
                contractRef:        ref,
                contractRoutingId:  routingId          !== undefined ? routingId          : p.contractRoutingId,
                allocationId:       allocationId       !== undefined ? allocationId       : p.allocationId,
                spaceSkipReason:    spaceSkipReason    !== undefined ? spaceSkipReason    : p.spaceSkipReason,
                spaceOverageReason: spaceOverageReason !== undefined ? spaceOverageReason : p.spaceOverageReason,
                spaceSelection:     spaceSelection     !== undefined ? spaceSelection     : p.spaceSelection,
                // Why it was booked against the steering (Story 3); sent with the save only once set.
                steeringReason:     steeringReason     !== undefined ? steeringReason     : p.steeringReason,
                // How it was booked (§8.72): Where to book or the contract search, with the reason codes and the overage
                // warning seen; the server checks them again on create (lib/steering-booking.js). Any other pick clears them.
                ...bookingFields(booking),
              };
              if (carrierCode && carrierCode !== p.carrierCode) { setCarrierUpdated(carrierCode); next.carrierCode = carrierCode; }
              else if (!id) { setCarrierUpdated(""); }
              return next;
            });
            if (carrierCode) onDraftLegsChange(draftLegs.map(leg => ({ ...leg, carrierCode })));
          }}
          pol={contractMatchPol}
          pod={contractMatchPod}
          etd={derivedEtd}
          crd={f.cargoReadyDate || ""}
          haulage={contractHaulage}
          contractType={f.contractType}
          carrierCode={effectiveCarrierCode || undefined}
        />
      )}
      {isCentral && carrierUpdated && (
        <div style={{ fontFamily: T.body, fontSize: 12, color: T.info,
          background: T.info + "18", border: `1px solid ${T.info}44`, borderRadius: 6, padding: "6px 10px" }}>
          Carrier updated to <strong style={{ fontFamily: T.mono }}>{carrierUpdated}</strong> to match the selected contract.
        </div>
      )}
      {!isCentral && (
        <div data-testid="shipment-form-contract-reference-field">
          <Inp label="Contract Reference" value={f.contractRef}
            onChange={v => setF(p => ({ ...p, contractRef: v }))}
            placeholder="e.g. SPOT-2025-001" mono hint="Free-text reference for this contract arrangement" />
        </div>
      )}
      <div data-testid="shipment-form-contract-notes-field">
        <Textarea label="Contract Notes" value={f.contractNotes} onChange={set("contractNotes")}
          placeholder="Optional reference, contract IDs, remarks…" rows={2} />
      </div>

      {/* ── Sailing ───────────────────────────────────────────────────────────── */}
      <SectionDivider label="Sailing" id="shpform-sailing" />
      {(() => {
        const pol = contractMatchPol || derivedPol;
        const pod = contractMatchPod || derivedPod;
        const carrier = effectiveCarrierCode;
        const canSearch = !!(pol && pod && carrier);

        const applySailingToLegs = (sailing) => {
          const list = draftLegs || [];
          const firstSeaIdx = list.findIndex(l => l.legType === "SEA");
          const isTSPForCreate = sailing.legs && sailing.legs.length > 1;

          // No SEA leg staged yet — create it/them from the sailing instead of silently
          // doing nothing (mirrors ShipmentSchedulesPage.jsx's equivalent fix for the same
          // gap post-creation — nothing seeds an initial leg automatically, so a shipment
          // that goes straight to Add Sailing used to leave Route Legs empty with no error).
          if (firstSeaIdx === -1) {
            const segments = isTSPForCreate ? sailing.legs : [{
              pol: sailing.pol, pod: sailing.pod, etd: sailing.etd, eta: sailing.eta,
              vesselName: sailing.vesselName, voyageNumber: sailing.voyageNumber,
            }];
            const newLegs = segments.map((leg, i) => ({
              id:           `draft_${Date.now() + i}`,
              legType:      "SEA",
              movementType: "SEA",
              movementBy:   "",
              polLocType:   "Terminal",
              podLocType:   "Terminal",
              pol:          leg.pol,      polName: "",
              pod:          leg.pod,      podName: "",
              etd:          leg.etd,
              eta:          leg.eta,
              carrierCode:  sailing.carrier || "",
              vessel:       leg.vesselName   || "",
              vesselImo:    "",
              voyage:       leg.voyageNumber || "",
              contractType: "SPOT",
              contractRef:  "",
            }));
            onDraftLegsChange([...list, ...newLegs]);
            toast.success(isTSPForCreate
              ? `TSP sailing applied — ${newLegs.length} sea legs created`
              : "Sailing applied — SEA leg created");
            return;
          }
          const firstSeaLeg = list[firstSeaIdx];
          // Drop every SEA leg AFTER the first one — they belong to whatever routing was
          // there before (including a contract's own pre-populated multi-leg legs), and
          // would otherwise sit stale alongside whatever this sailing applies next. Mirrors
          // ShipmentSchedulesPage.jsx's applySailingToLegs, which already gets this right
          // for existing shipments.
          const base = list.filter((l, i) => i === firstSeaIdx || l.legType !== "SEA");
          const baseFirstIdx = base.indexOf(firstSeaLeg);
          const isTSP = sailing.legs && sailing.legs.length > 1;
          if (isTSP) {
            const updatedFirst = {
              ...firstSeaLeg,
              vessel:      sailing.legs[0].vesselName   || firstSeaLeg.vessel,
              voyage:      sailing.legs[0].voyageNumber || firstSeaLeg.voyage,
              etd:         sailing.legs[0].etd          || firstSeaLeg.etd,
              eta:         sailing.legs[0].eta          || firstSeaLeg.eta,
              pol:         sailing.legs[0].pol          || firstSeaLeg.pol,
              polName:     sailing.legs[0].pol !== firstSeaLeg.pol ? "" : firstSeaLeg.polName,
              pod:         sailing.legs[0].pod          || firstSeaLeg.pod,
              podName:     sailing.legs[0].pod !== firstSeaLeg.pod ? "" : firstSeaLeg.podName,
              carrierCode: sailing.carrier              || firstSeaLeg.carrierCode,
            };
            const extraLegs = sailing.legs.slice(1).map((leg, i) => ({
              id:           `draft_${Date.now() + i + 1}`,
              legType:      "SEA",
              movementType: "SEA",
              movementBy:   "",
              polLocType:   "Terminal",
              podLocType:   "Terminal",
              pol:          leg.pol,      polName: "",
              pod:          leg.pod,      podName: "",
              etd:          leg.etd,
              eta:          leg.eta,
              carrierCode:  sailing.carrier || "",
              vessel:       leg.vesselName   || "",
              vesselImo:    "",
              voyage:       leg.voyageNumber || "",
              contractType: firstSeaLeg.contractType || "SPOT",
              contractRef:  firstSeaLeg.contractRef  || "",
            }));
            const newLegs = [...base];
            newLegs[baseFirstIdx] = updatedFirst;
            newLegs.splice(baseFirstIdx + 1, 0, ...extraLegs);
            onDraftLegsChange(newLegs);
            toast.success(`TSP sailing applied — ${sailing.legs.length} sea legs updated`);
          } else {
            // A direct sailing's own pol/pod are always the true door-to-door endpoints —
            // reset both in case this leg currently holds a TSP hub from a previously
            // applied sailing (or a contract's own multi-leg routing being collapsed).
            const updatedFirst = {
              ...firstSeaLeg,
              vessel:      sailing.vesselName   || firstSeaLeg.vessel,
              voyage:      sailing.voyageNumber || firstSeaLeg.voyage,
              etd:         sailing.etd          || firstSeaLeg.etd,
              eta:         sailing.eta          || firstSeaLeg.eta,
              carrierCode: sailing.carrier      || firstSeaLeg.carrierCode,
              pol:         sailing.pol          || firstSeaLeg.pol,
              pod:         sailing.pod          || firstSeaLeg.pod,
              polName:     sailing.pol !== firstSeaLeg.pol ? "" : firstSeaLeg.polName,
              podName:     sailing.pod !== firstSeaLeg.pod ? "" : firstSeaLeg.podName,
            };
            const updated = base.map((l, i) => i === baseFirstIdx ? updatedFirst : l);
            onDraftLegsChange(updated);
            toast.success("Sailing applied to SEA leg");
          }
        };

        const commitSailing = async (sailing) => {
          if (init.id) {
            try {
              await Promise.all(savedSchedules.map(s => api.schedules.remove(init.id, s.id)));
              const saved = await api.schedules.save(init.id, { ...sailing, templateId: sailing.scheduleId ?? null });
              setSavedSchedules([saved]);
              // The local applySailingToLegs just above only ever stages draftLegs — LegsTable
              // ignores that state once shipmentId is set (edit mode uses live api.legs.* CRUD
              // instead), so calling it here never actually reached the real shipment_legs rows.
              // Found live on SHP-WKX04E: the schedule saved correctly but vessel/ETA never
              // showed up in Route Legs. Use the same live-API helper ShipmentSchedulesPage.jsx's
              // own "Add Sailing" flow already uses, then bump draftLegs' reference to make
              // LegsTable's fetch effect re-pull the now-actually-updated legs from the server.
              await applySailingToLegsShared(init.id, sailing, { contractType: f.contractType, contractRef: f.contractRef, silent: true });
              onDraftLegsChange([...(draftLegs || [])]);
              toast.success("Sailing applied");
            } catch (e) { toast.error(e.message); }
          } else {
            // The create-mode counterpart of the SHP-WKX04E bug just above: picking a sailing
            // used to only stage it as a chip (setSelectedSailing) — the actual SEA leg was left
            // completely untouched until the user separately clicked "↳ Apply sailing to SEA
            // leg" below. Since Create Shipment builds shipment_legs straight from draftLegs
            // (App.jsx's onSave), a shipment created without that extra click got a real
            // shipment_schedules row (schedules.save always ran regardless) but a SEA leg that
            // never reflected it — found live on SHP-8C7JZW: Schedule History showed the correct
            // sailing, Route Legs showed stale/default dates with no vessel at all. Apply
            // immediately, matching how edit mode's own "Add Sailing" already needs no separate
            // step. The button stays as an explicit re-apply/reset affordance, now redundant for
            // the normal path rather than the only way to make picking a sailing actually count.
            setSelectedSailing(sailing);
            applySailingToLegs(sailing);
          }
        };

        const handleSelectSailing = (sailing) => {
          setSailingPickerOpen(false);
          const existingVoy = savedSchedules[0]?.voyageNumber || selectedSailing?.voyageNumber;
          const isReplacing = !!(init.id ? savedSchedules.length > 0 : selectedSailing);
          const isSameVoy   = existingVoy === sailing.voyageNumber;
          if (isReplacing && !isSameVoy) {
            setConfirmSailing(sailing); // show inline confirmation strip
          } else {
            commitSailing(sailing);
          }
        };

        const removeSchedule = async (scheduleId) => {
          try {
            await api.schedules.remove(init.id, scheduleId);
            setSavedSchedules(p => p.filter(s => s.id !== scheduleId));
            toast.success("Sailing removed");
          } catch (e) { toast.error(e.message); }
        };

        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>

            {/* Edit mode: show persisted sailings */}
            {init.id && (
              schedLoading
                ? <div style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted }}>Loading…</div>
                : savedSchedules.length > 0 ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {savedSchedules.map(s => (
                      <div key={s.id} data-testid={`shipment-form-sailing-row-${s.id}`} style={{ display: "flex", alignItems: "center", gap: 10,
                        padding: "10px 14px", background: T.bg,
                        border: `1px solid ${T.border}`, borderRadius: 8 }}>
                        <div style={{ flex: 1, display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
                          <span style={{ fontFamily: T.mono, fontSize: 13, fontWeight: 700, color: T.text }}>
                            {s.vesselName || "—"}
                          </span>
                          <span style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted }}>
                            Voy {s.voyageNumber}
                          </span>
                          <span style={{ fontFamily: T.mono, fontSize: 11, color: T.text }}>
                            {s.etd} → {s.eta}
                          </span>
                          <span style={{ fontFamily: T.mono, fontSize: 11, color: T.accent,
                            background: T.accentBg, borderRadius: 4, padding: "1px 7px",
                            border: `1px solid ${T.accent}33` }}>
                            {s.transitDays}d
                          </span>
                          {s.isMock && (
                            <span style={{ fontFamily: T.mono, fontSize: 9, fontWeight: 700,
                              background: T.warning + "22", color: T.warning,
                              border: `1px solid ${T.warning}44`, borderRadius: 4,
                              padding: "1px 6px", textTransform: "uppercase" }}>Demo</span>
                          )}
                        </div>
                        {canEdit && (draftLegs || []).some(l => l.legType === "SEA") && (
                          <button type="button"
                            data-testid={`shipment-form-sailing-${s.id}-apply-btn`}
                            onClick={() => applySailingToLegs({
                              carrier:      s.carrier,
                              vesselName:   s.vesselName,
                              voyageNumber: s.voyageNumber,
                              etd:          s.etd,
                              eta:          s.eta,
                              legs:         null,
                            })}
                            style={{ background: "none", border: `1px solid ${T.border}`,
                              borderRadius: 4, cursor: "pointer", fontFamily: T.body,
                              fontSize: 11, color: T.textMuted, padding: "2px 8px", flexShrink: 0 }}
                            onMouseEnter={e => { e.currentTarget.style.borderColor = T.accent; e.currentTarget.style.color = T.accent; }}
                            onMouseLeave={e => { e.currentTarget.style.borderColor = T.border; e.currentTarget.style.color = T.textMuted; }}
                            title="Apply vessel &amp; dates to SEA leg">↳ Apply</button>
                        )}
                        {canEdit && (
                          <button type="button" onClick={() => removeSchedule(s.id)}
                            data-testid={`shipment-form-sailing-${s.id}-remove-btn`}
                            style={{ background: "none", border: "none", cursor: "pointer",
                              color: T.textMuted, fontSize: 14, padding: "0 2px", lineHeight: 1,
                              display: "inline-flex", alignItems: "center" }}
                            title="Remove sailing"><IconClose size={12} /></button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted, fontStyle: "italic" }}>
                    No sailings saved — add one below.
                  </div>
                )
            )}

            {/* New mode: show selected sailing chip */}
            {!init.id && selectedSailing && (
              <div data-testid="shipment-form-selected-sailing-chip" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px",
                  background: T.accentBg, border: `1px solid ${T.accent}44`, borderRadius: 8 }}>
                  <div style={{ flex: 1, display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ fontFamily: T.mono, fontSize: 13, fontWeight: 700, color: T.accent }}>
                      {selectedSailing.vesselName}
                    </span>
                    <span style={{ fontFamily: T.body, fontSize: 12, color: T.textMuted }}>
                      Voy {selectedSailing.voyageNumber}
                    </span>
                    <span style={{ fontFamily: T.mono, fontSize: 11, color: T.text }}>
                      {selectedSailing.etd} → {selectedSailing.eta}
                    </span>
                    <span style={{ fontFamily: T.mono, fontSize: 11, color: T.accent,
                      background: T.accentBg, borderRadius: 4, padding: "1px 7px",
                      border: `1px solid ${T.accent}33` }}>
                      {selectedSailing.transitDays}d
                    </span>
                    {selectedSailing.isMock && (
                      <span style={{ fontFamily: T.mono, fontSize: 9, fontWeight: 700,
                        background: T.warning + "22", color: T.warning,
                        border: `1px solid ${T.warning}44`, borderRadius: 4,
                        padding: "1px 6px", textTransform: "uppercase" }}>Demo</span>
                    )}
                  </div>
                  <button type="button" onClick={() => setSelectedSailing(null)} data-testid="shipment-form-selected-sailing-clear-btn"
                    style={{ background: "none", border: "none", cursor: "pointer",
                      color: T.textMuted, fontSize: 14, padding: "0 2px", lineHeight: 1,
                      display: "inline-flex", alignItems: "center" }}><IconClose size={12} /></button>
                </div>
                {/* Real bug found live (SHP-NLWJFQ): this button used to only render when a SEA
                    leg already existed in draftLegs — but applySailingToLegs itself has always
                    correctly handled the "no SEA leg staged yet" case too (creating it/them from
                    the sailing). Gating the button on the very condition its own target function
                    already supports meant a shipment created by going straight to Add Sailing,
                    with no leg added first, left the picked sailing permanently stuck in the
                    chip above with no way to actually apply it — the schedule itself still saved
                    correctly at creation (a separate step, untouched by this bug), but Route Legs
                    stayed on whatever default blank leg the form started with. */}
                <button type="button"
                  onClick={() => applySailingToLegs(selectedSailing)}
                  data-testid="shipment-form-selected-sailing-apply-btn"
                  style={{ alignSelf: "flex-start", background: "none",
                    border: `1px solid ${T.border}`, borderRadius: 5,
                    padding: "4px 12px", cursor: "pointer",
                    fontFamily: T.body, fontSize: 12, color: T.textMuted }}
                  onMouseEnter={e => { e.currentTarget.style.borderColor = T.accent; e.currentTarget.style.color = T.accent; }}
                  onMouseLeave={e => { e.currentTarget.style.borderColor = T.border; e.currentTarget.style.color = T.textMuted; }}>
                  ↳ Apply sailing to SEA leg{selectedSailing?.legs?.length > 1 ? `s (TSP · ${selectedSailing.legs.length} legs)` : ""}
                </button>
              </div>
            )}

            {confirmSailing && (
              <Modal title="Replace sailing?" onClose={() => setConfirmSailing(null)} width={420} data-testid="shipment-form-confirm-sailing-modal">
                <p style={{ fontFamily: T.body, fontSize: 14, color: T.text, margin: "0 0 6px", lineHeight: 1.6 }}>
                  This will replace{" "}
                  <strong style={{ fontFamily: T.mono }}>
                    {savedSchedules[0]?.vesselName || selectedSailing?.vesselName || "the current sailing"}
                  </strong>{" "}
                  with{" "}
                  <strong style={{ fontFamily: T.mono }}>{confirmSailing.vesselName}</strong>
                  {" "}· Voy {confirmSailing.voyageNumber}.
                </p>
                <p style={{ fontFamily: T.body, fontSize: 13, color: T.textMuted, margin: "0 0 20px" }}>
                  The sea leg dates will be updated automatically.
                </p>
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                  <Btn variant="secondary" onClick={() => setConfirmSailing(null)} data-testid="shipment-form-confirm-sailing-cancel-btn">Cancel</Btn>
                  <Btn onClick={() => { commitSailing(confirmSailing); setConfirmSailing(null); }} data-testid="shipment-form-confirm-sailing-replace-btn">Replace</Btn>
                </div>
              </Modal>
            )}

            {/* Search button */}
            {canEdit && (
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <button type="button"
                  disabled={!canSearch}
                  onClick={() => canSearch && setSailingPickerOpen(true)}
                  data-testid="shipment-form-search-sailings-btn"
                  style={{ background: canSearch ? T.surface : T.bg,
                    border: `1px solid ${canSearch ? T.border : T.border}`,
                    borderRadius: 6, padding: "7px 14px", cursor: canSearch ? "pointer" : "not-allowed",
                    fontFamily: T.body, fontSize: 13, color: canSearch ? T.text : T.textMuted,
                    opacity: canSearch ? 1 : 0.5, display: "flex", alignItems: "center", gap: 6 }}
                  onMouseEnter={e => { if (canSearch) { e.currentTarget.style.borderColor = T.accent; e.currentTarget.style.color = T.accent; }}}
                  onMouseLeave={e => { e.currentTarget.style.borderColor = T.border; e.currentTarget.style.color = canSearch ? T.text : T.textMuted; }}>
                  <IconAnchor size={13} />{init.id ? (savedSchedules.length > 0 ? "Change Sailing" : "Add Sailing") : (selectedSailing ? "Change Sailing" : "Search Sailings")}
                </button>
                {!canSearch && (
                  <span style={{ fontFamily: T.body, fontSize: 11, color: T.textMuted }}>
                    Set POL, POD and carrier via legs first
                  </span>
                )}
              </div>
            )}

            {sailingPickerOpen && canSearch && (
              <SailingPickerModal
                pol={pol} pod={pod} carrierCode={carrier}
                routingTerm={contractMatchRoutingTerm}
                routingHubs={contractLineHubs}
                activeSailing={savedSchedules[0] || selectedSailing || null}
                onSelect={handleSelectSailing}
                onClose={() => setSailingPickerOpen(false)} />
            )}
          </div>
        );
      })()}

      {/* ── Status ────────────────────────────────────────────────────────────── */}
      <SectionDivider label="Status" id="shpform-status" />
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: statusColor,
          flexShrink: 0, boxShadow: `0 0 6px ${statusColor}88` }} />
        <div data-testid="shipment-form-status-field" style={{ flex: 1 }}>
          <Sel label="" value={f.status} onChange={set("status")}
            options={STATUSES.map(s => ({ value: s, label: s }))} />
        </div>
      </div>

      {/* ── Actions ───────────────────────────────────────────────────────────── */}
      <div id="shpform-actions" style={{ display: "flex", gap: 8, justifyContent: "flex-end", paddingTop: 8,
        borderTop: `1px solid ${T.border}`, marginTop: 8 }}>
        <Btn variant="secondary" data-testid="shipment-form-cancel-btn"
          onClick={() => (userView() === pristine.current || window.confirm("Discard your changes to this shipment?")) && discardAndBack()}>Cancel</Btn>
        <Btn onClick={() => handleSave()} data-testid="shipment-form-save-btn">
          <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
            {isSaving && <Spinner size="sm" color="currentColor" />}
            {isSaving ? "Saving…" : (init.id ? "Save Changes" : "Create Shipment")}
          </span>
        </Btn>
      </div>

      {containerManagerOpen && (
        <DraftContainerManagerModal
          containers={draftContainers}
          onSave={containers => {
            setDraftContainers(containers);
            setUseContainerManager(containers.length >= 1);
            setContainerManagerOpen(false);
          }}
          onClose={() => setContainerManagerOpen(false)}
        />
      )}
    </div>
  );
};

// ─── ShipmentFormPage ─────────────────────────────────────────────────────────

const BLANK_LEG = () => ({
  id: `draft_${Date.now()}`,
  legType: "SEA", movementType: "SEA", movementBy: "",
  polLocType: "Terminal", podLocType: "Terminal",
  pol: "", polName: "", pod: "", podName: "",
  etd: null, eta: null, carrierCode: "",
  vessel: "", vesselImo: "", voyage: "",
  contractType: "SPOT", contractRef: "",
});

const ShipmentFormPage = ({ mode, init = {}, onSave, onBack, ctrManagerTrigger = 0, containers = [], containerTypeDefs = [] }) => {
  const [draftLegs, setDraftLegs] = useState(() => mode === "new" ? [BLANK_LEG()] : []);

  const isEdit = mode === "edit" && !!init.id;
  const title  = isEdit ? `Edit — ${init.id}` : "New Shipment";

  return (
    <div data-testid="shipment-form-page" style={{ maxWidth: 1600, margin: "0 auto" }}>
      {/* Page header */}
      <div style={{ marginBottom: 28 }}>
        <h1 data-testid="shipment-form-title" style={{ fontFamily: T.head, fontSize: 24, fontWeight: 800, color: T.text, margin: 0 }}>
          {title}
        </h1>
        {isEdit && (
          <p style={{ fontFamily: T.mono, fontSize: 12, color: T.textMuted, margin: "4px 0 0" }}>
            {init.pol} → {init.pod}{init.carrierCode ? ` · ${init.carrierCode}` : ""}
          </p>
        )}
      </div>

      {/* Form card */}
      <div data-testid="shipment-form-card" style={{ background: T.surface, borderRadius: 12, border: `1px solid ${T.border}`,
        padding: "28px 28px" }}>
        <ShipmentForm
          init={init}
          onSave={onSave}
          onBack={onBack}
          draftLegs={draftLegs}
          onDraftLegsChange={setDraftLegs}
          ctrManagerTrigger={ctrManagerTrigger}
          containers={containers}
          containerTypeDefs={containerTypeDefs}
        />
      </div>
    </div>
  );
};

export default ShipmentFormPage;
