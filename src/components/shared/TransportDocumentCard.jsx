import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../api";
import useUnsavedChanges, { revealElement } from "../../hooks/useUnsavedChanges";
import { trackSave } from "../../navigationGuard";
import { toast } from "../../toast";
import { HZ, HZ_MONO, HZ_BODY } from "../../pages/shipments/shipmentDetailTheme";
import { pillBtnStyle, sectionLabelStyle } from "../../pages/shipments/schedules/SchedulesParts";
import { FoldSection, FactsPills } from "./FoldSection";

// ─── Carrier Booking → Details → Transport document and loading ───────────────────────────────────────────────────
// TKT-JV1SF2 point 5 (2026-11-23, mockup dffb8ab2 approved "as drawn"; ARCHITECTURE.md §8.58): the five DCSA Booking 2.0
// fields the request never sent. Each optional; nothing stated, nothing sent (the user's decision). Kept on the shipment
// (GET/PUT /api/shipments/:id/booking-request-options, lib/booking-request-options.js); a choice saves at once, a typed
// field when it's left. What the request carries comes back from the server and shows under the fields.

const DOC_TYPES = [["", "Not stated"], ["BOL", "Bill of lading"], ["SWB", "Sea waybill"]];
const PARTIAL = [[null, "Not stated"], [true, "Allowed"], [false, "Not allowed"]];

const label = () => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted });
const hint = () => ({ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted, lineHeight: 1.45 });
const input = disabled => ({ fontFamily: HZ_MONO, fontSize: 13, color: HZ.text, background: HZ.surface2, border: `1px solid ${HZ.border}`, borderRadius: 10,
  padding: "8px 12px", width: "100%", boxSizing: "border-box", opacity: disabled ? 0.6 : 1 });
const inset = () => ({ background: HZ.tint, border: `1px solid ${HZ.border}`, borderRadius: 12, padding: "14px 16px", display: "grid", gap: 10, alignContent: "start", minWidth: 0 });

function Choice({ id, options, value, onChange, disabled }) {
  return (
    <span role="group" aria-label={id} style={{ display: "inline-flex", flexWrap: "wrap", gap: 2, padding: 3, border: `1px solid ${HZ.border}`, borderRadius: 999,
      background: HZ.surface2, width: "fit-content" }}>
      {options.map(([v, text]) => {
        const on = value === v;
        return (
          <button key={String(v)} type="button" data-testid={`${id}-${v === null || v === "" ? "none" : String(v)}`} aria-pressed={on} disabled={disabled} onClick={() => !on && onChange(v)}
            style={{ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, border: 0, borderRadius: 999, padding: "4px 12px", cursor: disabled ? "default" : "pointer",
              background: on ? HZ.cyanBg : "transparent", color: on ? HZ.cyan : HZ.textMuted,
              boxShadow: on ? `inset 0 0 0 1px color-mix(in srgb, ${HZ.cyan} 40%, transparent)` : "none" }}>{text}</button>
        );
      })}
    </span>
  );
}

// Folded: what's stated, one pill each.
const summaryOf = o => {
  const items = [];
  if (o.transportDocumentType) items.push({ label: "Document", value: o.transportDocumentType === "BOL" ? "Bill of lading" : "Sea waybill" });
  if (o.numberOfDocuments != null) items.push({ label: "B/Ls", value: String(o.numberOfDocuments) });
  if (o.placeOfIssue) items.push({ label: "Issued at", value: o.placeOfIssue });
  if (o.partialLoad != null) items.push({ label: "Partial loading", value: o.partialLoad ? "allowed" : "not allowed" });
  if (o.customsReferences.length) items.push({ label: "Customs references", value: String(o.customsReferences.length) });
  if (o.equipmentSubstitution === true) items.push({ label: "Other equipment", value: "fine" });
  if (o.arrivalFrom) items.push({ label: "Arrive", value: `${o.arrivalFrom} – ${o.arrivalTo}` });
  if (o.purchaseOrders.shipper.length + o.purchaseOrders.consignee.length) items.push({ label: "Purchase orders", value: String(o.purchaseOrders.shipper.length + o.purchaseOrders.consignee.length) });
  if (o.eblPlatform) items.push({ label: "eBL", value: o.eblPlatform });
  return items.length ? items : [{ label: "Nothing stated", value: "none of these is sent" }];
};
const statedCount = (dcsa, o) => Object.keys(dcsa || {}).length + (o ? (o.purchaseOrders.shipper.length ? 1 : 0) + (o.purchaseOrders.consignee.length ? 1 : 0) + (o.eblPlatform ? 1 : 0) : 0);
const SUBSTITUTION = [[false, "No"], [true, "Yes, e.g. a 40' HC for a 40'"]];
const posText = list => (list || []).join(", ");
const posOf = text => String(text || "").split(/[,;\n]/).map(v => v.trim()).filter(Boolean);

// sentToCarrier: the booking already went (awaiting the answer or confirmed): a change goes with the next update, sent from
// Booking & Review (audit E, 2026-11-24, TKT-EYDOU0).
// Every field present, also from a server (or a test) that predates F1–F3.
const optsOf = options => ({ equipmentSubstitution: null, arrivalFrom: "", arrivalTo: "", eblPlatform: "", eblPlatformId: "", ...options,
  purchaseOrders: { shipper: options.purchaseOrders?.shipper || [], consignee: options.purchaseOrders?.consignee || [] } });
const draftOf = options => ({ numberOfDocuments: options.numberOfDocuments == null ? "" : String(options.numberOfDocuments), placeOfIssue: options.placeOfIssue,
  customsReferences: options.customsReferences.map(r => ({ type: r.type, countryCode: r.countryCode, value: r.values.join(", ") })),
  arrivalFrom: options.arrivalFrom || "", arrivalTo: options.arrivalTo || "",
  poShipper: posText(options.purchaseOrders?.shipper), poConsignee: posText(options.purchaseOrders?.consignee),
  eblPlatform: options.eblPlatform || "", eblPlatformId: options.eblPlatformId || "" });
const refsBody = rows => ({ customsReferences: rows.map(r => ({ type: r.type, countryCode: r.countryCode, values: String(r.value || "").split(",").map(v => v.trim()).filter(Boolean) })) });
const refsChanged = (rows, o) => JSON.stringify(refsBody(rows).customsReferences.filter(r => r.type || r.countryCode || r.values.length))
  !== JSON.stringify(o.customsReferences);

// What leaving the page saves (validation phase 3): every field that differs from the server's, as its own blur or click
// would send it; `half` lists a pair that can't be saved half filled (the arrival window, the eBL platform and our ID).
export const pendingOf = (draft, o) => {
  const body = {};
  const count = draft.numberOfDocuments === "" ? null : Number(draft.numberOfDocuments);
  if (count !== o.numberOfDocuments) body.numberOfDocuments = count;
  if (draft.placeOfIssue.trim() !== o.placeOfIssue) body.placeOfIssue = draft.placeOfIssue.trim();
  if (refsChanged(draft.customsReferences, o)) Object.assign(body, refsBody(draft.customsReferences));
  const pos = {};
  if (JSON.stringify(posOf(draft.poShipper)) !== JSON.stringify(o.purchaseOrders.shipper)) pos.shipper = posOf(draft.poShipper);
  if (JSON.stringify(posOf(draft.poConsignee)) !== JSON.stringify(o.purchaseOrders.consignee)) pos.consignee = posOf(draft.poConsignee);
  if (Object.keys(pos).length) body.purchaseOrders = pos;
  const half = [];
  if (draft.arrivalFrom !== o.arrivalFrom || draft.arrivalTo !== o.arrivalTo) {
    if (!!draft.arrivalFrom !== !!draft.arrivalTo) half.push(`"Must arrive between" needs both days, or neither`);
    else Object.assign(body, { arrivalFrom: draft.arrivalFrom, arrivalTo: draft.arrivalTo });
  }
  if (!draft.eblPlatform) { if (o.eblPlatform) body.eblPlatform = ""; }
  else if (draft.eblPlatform !== o.eblPlatform || draft.eblPlatformId.trim() !== o.eblPlatformId) {
    if (!draft.eblPlatformId.trim()) half.push(`the eBL platform needs our ID on it, or "None: a paper B/L"`);
    else Object.assign(body, { eblPlatform: draft.eblPlatform, eblPlatformId: draft.eblPlatformId.trim() });
  }
  return { body, half };
};

export function TransportDocumentCard({ shipment, open, onToggle, sentToCarrier = false }) {
  const [data, setData] = useState(null);       // { options, dcsa, canEdit, portOfLoading } as the server has them
  const [draft, setDraft] = useState(null);     // the typed fields and customs rows while being edited
  const [busy, setBusy] = useState(false);
  // The server's latest answer and the typed draft as they change, not as last drawn: leaving the page reads these after
  // a blur's save has landed, so it never sends that save again.
  const latest = useRef({ o: null, draft: null, canEdit: false });
  const fromServer = d => {
    if (!d?.options) return;
    const fresh = draftOf(d.options);
    latest.current = { o: optsOf(d.options), draft: fresh, canEdit: !!d.canEdit };
    setData(d);
    setDraft(fresh);
  };
  useEffect(() => { if (draft) latest.current.draft = draft; }, [draft]);
  const load = useCallback(() => api.bookingRequestOptions.get(shipment.id).then(fromServer).catch(e => toast.error(e.message)), [shipment.id]);
  useEffect(() => { load(); }, [load]);
  // → true when saved; a refusal is toasted here. Tracked (src/navigationGuard.js trackSave): leaving waits for it.
  const save = body => trackSave((async () => {
    setBusy(true);
    try {
      fromServer(await api.bookingRequestOptions.save(shipment.id, body));
      toast.success(sentToCarrier ? "Saved. The carrier gets it with the next update: Booking & Review → Send update to carrier" : "Saved for the booking request");
      return true;
    }
    catch (e) { toast.error(e.message); await load(); return false; }
    finally { setBusy(false); }
  })());
  // Leaving the page (validation phase 3): the field still in focus saves itself (the registry takes the focus off it);
  // anything else unsaved is sent in one go; a half-filled pair keeps the page.
  const pendingNow = () => (latest.current.o && latest.current.canEdit ? pendingOf(latest.current.draft, latest.current.o) : { body: {}, half: [] });
  useUnsavedChanges({
    id: "transport-document", label: "Transport document and loading",
    isDirty: () => { const p = pendingNow(); return Object.keys(p.body).length > 0 || p.half.length > 0; },
    save: async () => {
      const p = pendingNow();
      if (p.half.length) return { ok: false, error: p.half.join("; ") };
      if (!Object.keys(p.body).length) return { ok: true };
      return (await save(p.body)) ? { ok: true } : { ok: false, shown: true, error: "it wasn't saved" };
    },
    reveal: () => {
      if (!open) onToggle?.();
      setTimeout(() => revealElement(document.querySelector('[data-testid="transport-document-section"]')), 0);
    },
  });
  if (!data || !draft) return null;
  const o = optsOf(data.options);
  const canEdit = !!data.canEdit && !busy;
  const n = statedCount(data.dcsa, o);
  // The arrival window saves when both days are there, or both are cleared.
  const saveArrival = d => {
    if ((d.arrivalFrom && d.arrivalTo) || (!d.arrivalFrom && !d.arrivalTo)) {
      if (d.arrivalFrom !== o.arrivalFrom || d.arrivalTo !== o.arrivalTo) save({ arrivalFrom: d.arrivalFrom, arrivalTo: d.arrivalTo });
    }
  };
  // The eBL platform saves with our id on it (DCSA's issueTo needs both), or cleared.
  const saveEbl = d => {
    if (!d.eblPlatform) { if (o.eblPlatform) save({ eblPlatform: "" }); return; }
    if (d.eblPlatformId.trim() && (d.eblPlatform !== o.eblPlatform || d.eblPlatformId.trim() !== o.eblPlatformId)) save({ eblPlatform: d.eblPlatform, eblPlatformId: d.eblPlatformId.trim() });
  };
  const partiesJson = data.parties && Object.keys(data.parties).length ? data.parties : null;
  const status = (
    <span data-testid="transport-document-status" style={{ fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".04em", padding: "2px 8px", borderRadius: 5,
      background: n ? HZ.cyanBg : HZ.neutralBg, color: n ? HZ.cyan : HZ.textMuted, border: `1px solid ${n ? `color-mix(in srgb, ${HZ.cyan} 40%, transparent)` : HZ.border}` }}>
      {n ? `${n} STATED · ${sentToCarrier ? "GOES WITH THE NEXT UPDATE" : "SENT WITH THE BOOKING"}` : "NOTHING STATED · NOT SENT"}
    </span>
  );

  return (
    <FoldSection id="shpbooking-transport-section" testId="transport-document-section" label="Transport document and loading" status={status}
      open={open} onToggle={onToggle} accent={HZ.cyan} summary={<FactsPills testId="transport-document-summary" items={summaryOf(o)} />}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))", gap: "14px 18px" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <span style={label()}>The carrier's transport document</span>
          <Choice id="td-type" options={DOC_TYPES} value={o.transportDocumentType} disabled={!canEdit} onChange={v => save({ transportDocumentType: v })} />
          <span style={hint()}>What the carrier issues to us (the Master B/L). DCSA transportDocumentTypeCode.</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <label style={label()} htmlFor="td-count">How many B/Ls</label>
          <input id="td-count" data-testid="td-count" type="number" min="1" max="99" placeholder="Not stated" value={draft.numberOfDocuments} disabled={!canEdit}
            onChange={e => setDraft(d => ({ ...d, numberOfDocuments: e.target.value }))}
            onBlur={() => { const v = draft.numberOfDocuments === "" ? null : Number(draft.numberOfDocuments); if (v !== o.numberOfDocuments) save({ numberOfDocuments: v }); }}
            style={input(!canEdit)} />
          <span style={hint()}>The booking split into this many transport documents (not the number of originals). requestedNumberOfTransportDocuments.</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <label style={label()} htmlFor="td-place">Place of B/L issue</label>
          <input id="td-place" data-testid="td-place" placeholder="UN/LOCODE, or a country code" value={draft.placeOfIssue} disabled={!canEdit}
            onChange={e => setDraft(d => ({ ...d, placeOfIssue: e.target.value.toUpperCase() }))}
            onBlur={() => { if (draft.placeOfIssue.trim() !== o.placeOfIssue) save({ placeOfIssue: draft.placeOfIssue.trim() }); }}
            style={input(!canEdit)} />
          {canEdit && data.portOfLoading && o.placeOfIssue !== data.portOfLoading && (
            <button type="button" data-testid="td-place-pol" onClick={() => save({ placeOfIssue: data.portOfLoading })}
              style={{ fontFamily: HZ_BODY, fontSize: 11, fontWeight: 600, color: HZ.cyan, background: "none", border: 0, padding: 0, cursor: "pointer", width: "fit-content" }}>
              Use the port of loading ({data.portOfLoading})</button>
          )}
          <span style={hint()}>Where the original is issued; a UN/LOCODE or a country, not both. placeOfBLIssue.</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <span style={label()}>Partial loading</span>
          <Choice id="td-partial" options={PARTIAL} value={o.partialLoad} disabled={!canEdit} onChange={v => save({ partialLoad: v })} />
          <span style={hint()}>May the carrier load what arrived before the cut-off and leave the rest? Left out, carriers read it their own way. isPartialLoadAllowed.</span>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span style={label()}>Customs references</span>
        {draft.customsReferences.map((r, i) => {
          const set = (k, v) => setDraft(d => ({ ...d, customsReferences: d.customsReferences.map((x, j) => (j === i ? { ...x, [k]: v } : x)) }));
          const blur = () => { if (refsChanged(draft.customsReferences, o)) save(refsBody(draft.customsReferences)); };
          return (
            <div key={i} data-testid={`td-ref-${i}`} style={{ display: "grid", gridTemplateColumns: "minmax(0,.9fr) minmax(0,.6fr) minmax(0,1.4fr) auto", gap: 8, alignItems: "center" }}>
              <input aria-label={`Customs reference ${i + 1} type`} placeholder="Type, e.g. ACID" value={r.type} disabled={!canEdit} onChange={e => set("type", e.target.value)} onBlur={blur} style={input(!canEdit)} />
              <input aria-label={`Customs reference ${i + 1} country`} placeholder="Country" value={r.countryCode} maxLength={2} disabled={!canEdit}
                onChange={e => set("countryCode", e.target.value.toUpperCase())} onBlur={blur} style={input(!canEdit)} />
              <input aria-label={`Customs reference ${i + 1} value`} placeholder="Value" value={r.value} disabled={!canEdit} onChange={e => set("value", e.target.value)} onBlur={blur} style={input(!canEdit)} />
              <button type="button" aria-label={`Remove customs reference ${i + 1}`} disabled={!canEdit}
                onClick={() => { const rows = draft.customsReferences.filter((_, j) => j !== i); setDraft(d => ({ ...d, customsReferences: rows })); if (refsChanged(rows, o)) save(refsBody(rows)); }}
                style={{ fontFamily: HZ_MONO, fontSize: 12, fontWeight: 700, color: HZ.textMuted, background: "none", border: `1px solid ${HZ.border}`, borderRadius: 999,
                  width: 28, height: 28, cursor: canEdit ? "pointer" : "default" }}>×</button>
            </div>
          );
        })}
        {canEdit && draft.customsReferences.length < 10 && (
          <button type="button" data-testid="td-ref-add" onClick={() => setDraft(d => ({ ...d, customsReferences: [...d.customsReferences, { type: "", countryCode: "", value: "" }] }))}
            style={{ ...pillBtnStyle(), width: "fit-content" }}>＋ Add a customs reference</button>
        )}
        <span style={hint()}>Asked by some customs at booking time, e.g. Egypt's ACID number. Each: the type as that customs calls it, its country, the value. customsReferences.</span>
      </div>

      {/* F1–F3 (2026-11-25, mockup 4623b3c4 version 3, question 13, approved): what the carrier should know beyond the cargo. */}
      <div data-testid="td-beyond" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))", gap: "14px 18px" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <span style={label()}>Another equipment type is fine</span>
          <Choice id="td-substitution" options={SUBSTITUTION} value={o.equipmentSubstitution === true} disabled={!canEdit} onChange={v => save({ equipmentSubstitution: v })} />
          <span style={hint()}>May the carrier give another type than asked? isEquipmentSubstitutionAllowed (sent as no until it's yes).</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <span style={label()}>Must arrive between</span>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            <input type="date" aria-label="Arrive from" data-testid="td-arrival-from" value={draft.arrivalFrom} disabled={!canEdit} style={input(!canEdit)}
              onChange={e => { const d = { ...draft, arrivalFrom: e.target.value }; setDraft(d); saveArrival(d); }} />
            <input type="date" aria-label="Arrive by" data-testid="td-arrival-to" value={draft.arrivalTo} disabled={!canEdit} style={input(!canEdit)}
              onChange={e => { const d = { ...draft, arrivalTo: e.target.value }; setDraft(d); saveArrival(d); }} />
          </div>
          <span style={hint()}>At the place of delivery: the first and the last day. Not sent with a sailing from the carrier's own schedules (DCSA: not with a routing reference).</span>
          {data.arrivalDropped && <span data-testid="td-arrival-dropped" style={{ ...hint(), color: HZ.warn }}>Not sent now: the sailing has the carrier's routing reference.</span>}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <span style={label()}>Issue the B/L to</span>
          <div data-testid="td-issue-to" style={{ ...input(true), opacity: 1 }}>{data.ourEntity ? `${data.ourEntity} (us)` : "No legal entity behind the export office"}</div>
          <span style={hint()}>Who receives the original: us, the booking agent. Sent with a bill of lading only. issueTo.</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <label style={label()} htmlFor="td-ebl-platform">Electronic B/L platform</label>
          <select id="td-ebl-platform" data-testid="td-ebl-platform" value={draft.eblPlatform} disabled={!canEdit} style={input(!canEdit)}
            onChange={e => { const d = { ...draft, eblPlatform: e.target.value }; setDraft(d); saveEbl(d); }}>
            <option value="">None: a paper B/L</option>
            {(data.platforms || []).map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}
          </select>
          {draft.eblPlatform && (
            <input aria-label="Our ID on the platform" data-testid="td-ebl-id" placeholder="Our ID on that platform" value={draft.eblPlatformId} disabled={!canEdit}
              onChange={e => setDraft(d => ({ ...d, eblPlatformId: e.target.value }))} onBlur={() => saveEbl(draft)} style={input(!canEdit)} />
          )}
          <span style={hint()}>Goes in the Shipping Instructions (isElectronic, issueTo with sendToPlatform and our ID): the booking can't say a B/L is electronic.</span>
          {data.eblProblem && <span data-testid="td-ebl-problem" style={{ ...hint(), color: HZ.warn }}>Shipping Instructions refused: {data.eblProblem}.</span>}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", gap: "14px 18px" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <label style={label()} htmlFor="td-po-shipper">Shipper's purchase orders</label>
          <input id="td-po-shipper" data-testid="td-po-shipper" placeholder="e.g. DI-PO-88412, DI-PO-88413" value={draft.poShipper} disabled={!canEdit} style={input(!canEdit)}
            onChange={e => setDraft(d => ({ ...d, poShipper: e.target.value }))}
            onBlur={() => { if (JSON.stringify(posOf(draft.poShipper)) !== JSON.stringify(o.purchaseOrders.shipper)) save({ purchaseOrders: { shipper: posOf(draft.poShipper) } }); }} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <label style={label()} htmlFor="td-po-consignee">Consignee's purchase orders</label>
          <input id="td-po-consignee" data-testid="td-po-consignee" placeholder="e.g. BHG-45120" value={draft.poConsignee} disabled={!canEdit} style={input(!canEdit)}
            onChange={e => setDraft(d => ({ ...d, poConsignee: e.target.value }))}
            onBlur={() => { if (JSON.stringify(posOf(draft.poConsignee)) !== JSON.stringify(o.purchaseOrders.consignee)) save({ purchaseOrders: { consignee: posOf(draft.poConsignee) } }); }} />
        </div>
        <span style={{ ...hint(), gridColumn: "1 / -1" }}>Separated by commas, each up to 35 characters. purchaseOrderReferences on the shipper and the consignee.</span>
      </div>

      <div data-testid="td-empty-pickup" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontFamily: HZ_BODY, fontSize: 12, color: HZ.textMuted }}>
        <span style={{ ...label(), padding: "2px 8px", borderRadius: 5, background: HZ.neutralBg, border: `1px solid ${HZ.border}` }}>Empty pick-up</span>
        {data.emptyPickups?.length
          ? data.emptyPickups.map(e => <span key={e.line}>{e.place}{e.facility ? ` (${e.facility})` : ""}{e.dateTime ? `, ${e.dateTime.slice(0, 16).replace("T", " ")}` : ""}</span>)
          : <span>From the Pickup service's empty-pick-up stop, when it has one with a depot: none now, so the carrier names the depot.</span>}
      </div>

      <div style={inset()}>
        <div style={sectionLabelStyle()}>In the booking request · DCSA Booking 2.0</div>
        <pre data-testid="transport-document-dcsa" style={{ margin: 0, fontFamily: HZ_MONO, fontSize: 11.5, lineHeight: 1.55, color: HZ.text, background: HZ.surface2,
          border: `1px solid ${HZ.border}`, borderRadius: 10, padding: "10px 12px", overflowX: "auto" }}>
          {Object.keys(data.dcsa || {}).length || partiesJson ? JSON.stringify({ ...data.dcsa, ...(partiesJson ? { documentParties: partiesJson } : {}) }, null, 2)
            : "// nothing stated: none of these fields is sent"}
        </pre>
        {data.shippingInstructions && (
          <>
            <div style={sectionLabelStyle()}>In the Shipping Instructions · DCSA eBL 3.0</div>
            <pre data-testid="transport-document-si" style={{ margin: 0, fontFamily: HZ_MONO, fontSize: 11.5, lineHeight: 1.55, color: HZ.text, background: HZ.surface2,
              border: `1px solid ${HZ.border}`, borderRadius: 10, padding: "10px 12px", overflowX: "auto" }}>{JSON.stringify(data.shippingInstructions, null, 2)}</pre>
          </>
        )}
        <div style={{ fontFamily: HZ_BODY, fontSize: 11.5, color: HZ.textMuted }}>
          Only what's stated goes. Kept on the shipment, set before sending; changed after sending, it goes with the next update or amendment.
          {!data.canEdit && " Only the shipment's OCC/BK (export side), an admin or an operator can change it."}
        </div>
      </div>
    </FoldSection>
  );
}
