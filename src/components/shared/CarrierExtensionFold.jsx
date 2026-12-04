import { useState, useEffect } from "react";
import { trackSave } from "../../navigationGuard";
import { api } from "../../api";
import { toast } from "../../toast";
import { HZ, HZ_MONO, HZ_BODY } from "../../pages/shipments/shipmentDetailTheme";
import { FoldSection } from "./FoldSection";

// ─── Carrier Booking → Details: what a carrier's own API needs that DCSA can't say (the CarrierBooking API Hub, story H8,
// 2026-12-01, mockup 77800e4c screen 2) ──────────────────────────────────────────────────────────────────────────────
// Only for a carrier booked through a connector with an extension (today CMA CGM's, cmacgm.bookingrequest.v1). CargoDesk still
// builds the DCSA booking; these are the few business values the carrier asks for beside it. The carrier's own codes (ports,
// the shipping company) are looked up by the connector, never typed. The user's decisions of 2026-12-01: the values are edited
// per equipment line, as the booking request groups the containers (one edit writes every container of the line, so they
// can't disagree); the empty pick-up's operator is the Pickup service's trucker unless typed. Saved as you go: a choice on
// click, a typed field when it loses focus (PUT …/carrier-extensions; the server checks each value against the extension).
//
// view: GET …/carrier-extensions (routes/carrier-extensions.js); onSaved(view) after each save.

const lbl = () => ({ fontFamily: HZ_BODY, fontSize: 11, fontWeight: 600, color: HZ.textMuted, marginBottom: 4, display: "block" });
const inp = (req = false) => ({ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text, background: HZ.surface2, borderRadius: 10, padding: "7px 10px", width: "100%", minWidth: 0,
  border: `1px solid ${req ? `color-mix(in srgb, ${HZ.crit} 55%, transparent)` : HZ.border}` });
const hint = () => ({ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textMuted, marginTop: 4, display: "block", lineHeight: 1.4 });
const tag = color => ({ display: "inline-flex", fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".04em", padding: "2px 8px", borderRadius: 5, whiteSpace: "nowrap",
  color, background: `color-mix(in srgb, ${color} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 40%, transparent)` });
const segWrap = { display: "inline-flex", gap: 2, padding: 3, border: `1px solid ${HZ.border}`, borderRadius: 999, background: HZ.tint, alignSelf: "flex-start" };
const segBtn = on => ({ fontFamily: HZ_BODY, fontSize: 11.5, fontWeight: 600, border: 0, borderRadius: 999, padding: "4px 11px", cursor: "pointer",
  color: on ? HZ.chipText : HZ.textMuted, background: on ? HZ.gradCyan : "transparent" });

// Drop empty strings, nulls and empty objects/arrays: what's stored is only what someone stated.
export function compactValue(v) {
  if (Array.isArray(v)) { const a = v.map(compactValue).filter(x => x !== undefined); return a.length ? a : undefined; }
  if (v && typeof v === "object") {
    const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, compactValue(x)]).filter(([, x]) => x !== undefined));
    return Object.keys(o).length ? o : undefined;
  }
  return v === "" || v === null || v === undefined ? undefined : v;
}

// What still has to be stated before the carrier can be sent (the connector refuses the send without it): the partner code,
// an open reefer's vents percentage, a dangerous goods line's IMDG amendment, and a line whose containers disagree.
export function toState(view) {
  if (!view?.extension) return [];
  const out = [];
  const name = view.bookingFor?.name || "the customer";
  if (!view.booking?.behalfOf && !view.behalfOfDefault?.code) out.push(`the CMA CGM partner code of ${name}`);
  for (const l of view.lines || []) {
    const what = `line ${l.index} (${l.count} × ${l.iso})`;
    if (l.disagree) out.push(`${what}: its containers have different details; saving the line makes them one`);
    if (l.isReefer && l.ventsOpen && !(l.value?.reefer?.ventilatedOpenPercentage >= 0)) out.push(`${what}: how far the vents are open (%)`);
    if (l.isDg && !l.value?.imdgAmendment) out.push(`${what}: the IMDG amendment`);
  }
  return out;
}

const Field = ({ id, label, value, onCommit, placeholder, mono, req, inputMode, disabled, maxLength, hintText }) => {
  const [text, setText] = useState(value ?? "");
  useEffect(() => { setText(value ?? ""); }, [value]);
  return (
    <label htmlFor={id} style={{ minWidth: 0, flex: "1 1 150px" }}><span style={lbl()}>{label}</span>
      <input id={id} value={text} disabled={disabled} inputMode={inputMode} maxLength={maxLength} placeholder={placeholder}
        onChange={e => setText(e.target.value)} onBlur={() => { if (text !== (value ?? "")) onCommit(text.trim()); }}
        onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
        style={{ ...inp(req), ...(mono ? { fontFamily: HZ_MONO } : {}) }} />
      {hintText && <span style={hint()}>{hintText}</span>}
    </label>
  );
};

function LineRow({ line, view, canEdit, onSave }) {
  const v = line.value || {};
  const save = next => onSave(line, compactValue(next) || {});
  const ep = v.emptyPickup || {};
  const dflt = view.emptyPickupOperatorDefault?.name || "";
  const dgItems = line.unNumbers.length ? line.unNumbers : [];
  const dgOf = un => (v.dangerousGoods || []).find(d => d.unNumber === un) || { unNumber: un };
  // Only items with something stated are kept (a bare UN number says nothing CMA CGM doesn't already get from DCSA).
  const setDg = (un, patch) => save({ ...v, dangerousGoods: dgItems.map(u => (u === un ? { ...dgOf(u), ...patch } : dgOf(u))).filter(d => d.variation || d.comment) });
  const applies = !view.originCarrierHaulage || line.isReefer || line.isDg || line.outOfGauge;
  const id = k => `ext-l${line.index}-${k}`;
  return (
    <tr data-testid={`carrier-ext-line-${line.index}`}>
      <td style={{ padding: "12px 10px", borderBottom: `1px solid ${HZ.border}`, verticalAlign: "top", width: 230 }}>
        <div style={{ fontFamily: HZ_MONO, fontSize: 13, fontWeight: 700, color: HZ.text }}>{line.count} × {line.iso}{line.isReefer ? ` at ${line.setTemperatureC} °C` : ""}{line.isDg && line.unNumbers.length ? ` · UN ${line.unNumbers.join(", ")}` : ""}</div>
        <div style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.textMuted, overflowWrap: "anywhere" }}>{line.containerNumbers.filter(Boolean).join(", ") || "no container numbers yet"}</div>
        <div style={{ fontSize: 11.5, color: HZ.textMuted }}>{[line.description, line.grossWeightKg ? `${line.grossWeightKg.toLocaleString("en-GB")} kg` : ""].filter(Boolean).join(" · ")}</div>
        {line.disagree && <div style={{ ...tag(HZ.warn), marginTop: 6 }}>CONTAINERS DIFFER</div>}
      </td>
      <td style={{ padding: "12px 10px", borderBottom: `1px solid ${HZ.border}`, verticalAlign: "top" }}>
        <div style={{ display: "grid", gap: 12 }}>
          {!view.originCarrierHaulage && (
            <div style={{ display: "grid", gap: 6 }}>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
                <div><span style={lbl()}>Empty collected by</span>
                  <div role="group" aria-label={`Line ${line.index}: empty collected by`} style={segWrap}>
                    {["Road", "Rail", "Barge"].map(m => (
                      <button key={m} type="button" disabled={!canEdit} aria-pressed={ep.meanOfTransport === m} style={segBtn(ep.meanOfTransport === m)}
                        onClick={() => save({ ...v, emptyPickup: { ...ep, meanOfTransport: ep.meanOfTransport === m ? undefined : m } })}>{m}</button>))}
                  </div></div>
                <Field id={id("operator")} label="Operator" disabled={!canEdit} maxLength={100}
                  value={ep.inlandOperatorName || dflt} placeholder="Who collects the empty"
                  hintText={ep.inlandOperatorName ? (dflt ? `Typed for this line. The Pickup service's trucker is ${dflt}.` : "Typed for this line.")
                    : dflt ? "From the Pickup service's trucker; type another name to change it for this line." : "No Pickup service, so no trucker to fill it from."}
                  onCommit={t => save({ ...v, emptyPickup: { ...ep, inlandOperatorName: t && t !== dflt ? t : undefined } })} />
              </div>
              <span style={hint()}>The merchant hauls at origin, so CMA CGM takes the empty pick-up. With the carrier's haulage it doesn't (EPU_ERR), and these go away.</span>
            </div>
          )}
          {line.isReefer && (
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
              <div><span style={lbl()}>Vents (from the reefer settings)</span>
                <span style={tag(line.ventsOpen ? HZ.warn : HZ.textMuted)}>{line.ventsOpen ? "OPEN" : "CLOSED"}</span></div>
              {line.ventsOpen && <Field id={id("vents")} label="Vents open (%)" mono inputMode="numeric" disabled={!canEdit} req={!(v.reefer?.ventilatedOpenPercentage >= 0)}
                value={v.reefer?.ventilatedOpenPercentage ?? ""} placeholder="0–100"
                onCommit={t => save({ ...v, reefer: { ...(v.reefer || {}), ventilatedOpenPercentage: t === "" ? undefined : Number(t) } })} />}
              <Field id={id("rcomment")} label="Reefer comment" disabled={!canEdit} maxLength={500} value={v.reefer?.comment || ""} placeholder="e.g. Pre-cooled at the packhouse"
                onCommit={t => save({ ...v, reefer: { ...(v.reefer || {}), comment: t || undefined } })} />
              <span style={{ ...hint(), flex: "1 1 100%" }}>{line.ventsOpen ? "Open vents need a percentage: DCSA says only open or closed, and the percentage is never guessed."
                : "Closed vents go to CMA CGM as 0 % open."}</span>
            </div>
          )}
          {line.isDg && (
            <div style={{ display: "grid", gap: 8 }}>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                <Field id={id("imdg")} label="IMDG amendment" mono disabled={!canEdit} req={!v.imdgAmendment} value={v.imdgAmendment || ""} placeholder="e.g. 42" maxLength={5}
                  onCommit={t => save({ ...v, imdgAmendment: t || undefined })} />
              </div>
              {dgItems.map(un => (
                <div key={un} style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                  <Field id={id(`var-${un}`)} label={`UN ${un} · variation`} disabled={!canEdit} maxLength={250} value={dgOf(un).variation || ""} placeholder="As listed with the UN number, if any"
                    onCommit={t => setDg(un, { variation: t || undefined })} />
                  <Field id={id(`dgc-${un}`)} label="Dangerous goods comment" disabled={!canEdit} maxLength={500} value={dgOf(un).comment || ""} placeholder="Optional"
                    onCommit={t => setDg(un, { comment: t || undefined })} />
                </div>
              ))}
              <span style={hint()}>CMA CGM requires the amendment with dangerous goods (HZ3_ERR). It also needs the net weight, which sits with the container's other dangerous goods facts.</span>
            </div>
          )}
          {line.outOfGauge && (
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              {[["height", "Height (m)"], ["length", "Length (m)"], ["width", "Width (m)"]].map(([k, t]) => (
                <Field key={k} id={id(`oog-${k}`)} label={`Out of gauge · ${t}`} mono inputMode="decimal" disabled={!canEdit} value={v.outOfGaugeDetails?.[k] ?? ""}
                  onCommit={x => save({ ...v, outOfGaugeDetails: { ...(v.outOfGaugeDetails || {}), [k]: x === "" ? undefined : Number(String(x).replace(",", ".")) } })} />))}
            </div>
          )}
          {!applies && <span style={{ fontSize: 12.5, color: HZ.textMuted }}>CMA CGM asks nothing more for this line: the carrier hauls at origin, and it has no reefer, dangerous goods or out-of-gauge cargo.</span>}
        </div>
      </td>
    </tr>
  );
}

export function CarrierExtensionFold({ shipment, view, onSaved, open, onToggle }) {
  const [busy, setBusy] = useState(false);
  if (!view?.extension) return null;
  const canEdit = !!view.canEdit;
  const carrier = view.extension.carrierName || view.carrierCode;
  const missing = toState(view);
  const name = view.bookingFor?.name || "the customer";
  const stated = view.booking?.behalfOf || "";
  const dflt = view.behalfOfDefault?.code || "";

  // Saved as you go: a choice at once, a typed field when it's left. Leaving the page takes the focus off the field it
  // still holds, so that one saves too, and waits for the save (validation phase 3, trackSave). → true when saved.
  const saveParts = parts => trackSave((async () => {
    setBusy(true);
    try { onSaved(await api.carrierExtensions.save(shipment.id, { name: view.extension.name, ...parts })); return true; }
    catch (e) { toast.error(e.message || "Not saved"); return false; }
    finally { setBusy(false); }
  })());
  const saveLine = (line, value) => saveParts({ containers: Object.fromEntries(line.containerIds.map(cid => [cid, value])) });
  const saveBehalf = code => saveParts({ booking: compactValue({ ...(view.booking || {}), behalfOf: code || undefined }) || {} });
  const addToCustomer = async () => {
    if (!view.bookingFor?.customerId || !stated) return;
    setBusy(true);
    try {
      await api.customers.identifiers.create(view.bookingFor.customerId, { idType: "CMA CGM partner code", idCode: stated, isPrimary: true });
      toast.success(`${stated} added to ${name} as its CMA CGM partner code`);
      // The booking now follows the customer's code.
      onSaved(await api.carrierExtensions.save(shipment.id, { name: view.extension.name, booking: compactValue({ ...(view.booking || {}), behalfOf: undefined }) || {} }));
    } catch (e) { toast.error(e.message || "Couldn't add it to the customer"); }
    setBusy(false);
  };

  const statusPill = <span data-testid="carrier-ext-status" style={tag(missing.length ? HZ.warn : HZ.good)}>{missing.length ? `${missing.length} TO STATE` : "READY"}</span>;
  return (
    <FoldSection id="shpbooking-carrier-ext-section" testId="carrier-ext" label={`${carrier} booking details`} accent={HZ.violet}
      open={open} onToggle={onToggle}
      status={<>{<span style={tag(HZ.violet)}>{carrier}'s own API</span>}{statusPill}</>}
      actions={<span style={{ fontSize: 12, color: HZ.textMuted }}>{busy ? "Saving…" : "Saved as you go"}</span>}
      summary={<span style={{ fontSize: 12.5, color: missing.length ? HZ.warn : HZ.textMuted }}>{missing.length ? `Before ${carrier} can be sent: ${missing.join("; ")}.` : `Everything ${carrier} asks for beside the DCSA booking is stated.`}</span>}>
      <p style={{ margin: 0, fontSize: 12.5, color: HZ.textMuted, maxWidth: 760 }}>CargoDesk still builds the DCSA booking. These are the few things {carrier} asks for that DCSA has no
        field for; {carrier}'s own codes (ports, the shipping company) are looked up, never typed.</p>

      <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 320px", minWidth: 0 }}>
          <Field id="ext-behalf" label={`Book on behalf of · ${name} (${view.bookingFor?.role || "principal"})`} mono disabled={!canEdit} maxLength={20}
            req={!stated && !dflt} value={stated || dflt} placeholder="CMA CGM partner code, e.g. 0000342391"
            hintText={stated ? `For this booking only.${dflt ? ` ${name}'s own code is ${dflt}.` : ` ${name} has none on file.`}`
              : dflt ? `From ${name}'s identifiers (${view.behalfOfDefault.from}). Type another code to use it for this booking only.`
              : `${name} has no CMA CGM partner code. Type it for this booking, or add it to the customer once.`}
            onCommit={t => saveBehalf(t && t !== dflt ? t : "")} />
        </div>
        {canEdit && stated && !dflt && view.bookingFor?.customerId && (
          <button type="button" data-testid="carrier-ext-add-to-customer" disabled={busy} onClick={addToCustomer}
            style={{ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, borderRadius: 999, padding: "6px 14px", background: HZ.tint, color: HZ.text, border: `1px solid ${HZ.border}`, cursor: "pointer", marginBottom: 22 }}>
            Add it to {name}</button>
        )}
      </div>

      {(view.lines || []).length === 0 ? (
        <span style={{ fontSize: 12.5, color: HZ.textMuted }}>No containers yet: the lines appear as the booking request will group them.</span>
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760, fontFamily: HZ_BODY }}>
            <thead><tr>{["Equipment line", `What ${carrier} asks for`].map(h => (
              <th key={h} style={{ textAlign: "left", fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".07em", textTransform: "uppercase", color: HZ.textMuted,
                padding: "6px 10px", borderBottom: `1px solid ${HZ.border}` }}>{h}</th>))}</tr></thead>
            <tbody>{view.lines.map(l => <LineRow key={l.index} line={l} view={view} canEdit={canEdit} onSave={saveLine} />)}</tbody>
          </table>
        </div>
      )}
      <p style={{ margin: 0, fontSize: 11.5, color: HZ.textMuted }}>Out-of-gauge sizes show only on open-top and flat-rack lines. Value-added services and booking remarks are left out of this first version, by your decision.</p>
      <div data-testid="carrier-ext-readiness" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", borderTop: `1px dashed ${HZ.border}`, paddingTop: 10, fontSize: 12.5 }}>
        <span style={tag(missing.length ? HZ.warn : HZ.good)}>{missing.length ? `${missing.length} TO STATE` : "READY"}</span>
        <span style={{ color: HZ.textMuted }}>{missing.length ? `Before ${carrier} can be sent: ${missing.join("; ")}.` : `Nothing missing for ${carrier}.`}</span>
      </div>
    </FoldSection>
  );
}
