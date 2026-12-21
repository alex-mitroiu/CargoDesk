import { useState, useEffect, useMemo } from "react";
import { useAuth } from "../../AuthContext";
import { api } from "../../api";
import { toast } from "../../toast";
import { Modal } from "../../components/primitives/Modal";
import { HZ, HZ_MONO, HZ_BODY, HZ_DISPLAY, useHorizonFonts } from "../shipments/shipmentDetailTheme";
import { GlowEdge, frameStyle, sectionLabelStyle, ctaStyle, pillBtnStyle } from "../shipments/schedules/SchedulesParts";
import { reloadReasonCodes } from "../../hooks/useReasonCodes";
import { ActiveSwitch, ActiveFilter, byActive } from "../../components/shared/ActiveSwitch";

// ─── Master Data → Reason Codes (TKT-JD3KC8; phase 2 of the space configuration epic TKT-DSWSBQ, ARCHITECTURE.md §8.72) ──────
// The reasons a person gives when a booking doesn't follow the plan, each assigned to the places it can be picked (the user, S2:
// "the reason codes in MDM, and can assign designated functionalities"): booking lower than the steering's pick, booking without
// the steering, skipping a space configuration where no steering covers the lane. Built like Charge Codes (the user's answer,
// 2026-12-13): admins and trade managers edit it; a code a shipment carries is switched off rather than removed (2026-12-21: an Active switch on each row). Not the Invoice
// Reason Codes (credit notes). Rules: lib/reason-codes.js, routes/reason-codes.js. Trade Horizon Next.

const FUNCTION_ORDER = ["steer_against", "steer_without", "space_skip"];
const SHORT = { steer_against: "Against the steering", steer_without: "Without the steering", space_skip: "Skipping a space configuration" };
const inp = () => ({ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text, background: HZ.surface2, border: `1px solid ${HZ.border}`, borderRadius: 10, padding: "7px 10px", width: "100%", minWidth: 0, boxSizing: "border-box" });
const lbl = () => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted, marginBottom: 4, display: "block" });
const tag = color => ({ display: "inline-flex", fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".04em", padding: "2px 8px", borderRadius: 5, whiteSpace: "nowrap",
  color, background: `color-mix(in srgb, ${color} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 40%, transparent)` });
const chip = on => ({ display: "inline-flex", fontFamily: HZ_BODY, fontSize: 11.5, fontWeight: 600, padding: "2px 9px", borderRadius: 999, whiteSpace: "nowrap",
  color: on ? HZ.text : HZ.textFaint, background: on ? HZ.cyanBg : "transparent", border: `1px solid ${on ? `color-mix(in srgb, ${HZ.cyan} 40%, transparent)` : HZ.border}` });

// A code's dialog. initial: the row (edit) or null (new). functions: { key: words } from the server. onSave(body) / onRemove() →
// a promise; a refusal stays in the dialog.
export const ReasonCodeForm = ({ initial, functions, onSave, onRemove, onClose }) => {
  const edit = !!initial;
  const [f, setF] = useState(() => ({ code: initial?.code || "", label: initial?.label || "", functions: initial?.functions || [],
    needsNote: !!initial?.needsNote, active: initial ? initial.active ?? !initial.retiredAt : true }));
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const set = patch => { setF(x => ({ ...x, ...patch })); setProblem(""); };
  const toggleFn = k => set({ functions: f.functions.includes(k) ? f.functions.filter(x => x !== k) : [...f.functions, k] });
  const run = async (what, fn) => { setBusy(what); setProblem(""); try { await fn(); } catch (e) { setProblem(e.message); } finally { setBusy(""); } };
  const body = () => ({ ...(edit ? {} : { code: f.code.trim().toUpperCase() }), label: f.label.trim(), functions: f.functions, needsNote: f.needsNote,
    ...(edit ? { active: f.active } : {}) });
  const codeOk = edit || /^[A-Z][A-Z0-9_]{1,29}$/.test(f.code.trim().toUpperCase());
  const ready = codeOk && f.label.trim() && f.functions.length > 0;
  const inUse = edit && initial.uses > 0;
  const keys = FUNCTION_ORDER.filter(k => functions[k]).concat(Object.keys(functions).filter(k => !FUNCTION_ORDER.includes(k)));
  return (
    <div data-testid="reason-code-form" style={{ display: "grid", gap: 12, fontFamily: HZ_BODY, color: HZ.text }}>
      <div style={{ display: "grid", gridTemplateColumns: "200px minmax(0,1fr)", gap: 10 }}>
        <label><span style={lbl()}>Code</span>
          <input id="reason-code-code" data-testid="reason-code-code" value={f.code} disabled={edit} placeholder="e.g. PORT_CONGESTION"
            onChange={e => set({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "").slice(0, 30) })} style={{ ...inp(), fontFamily: HZ_MONO, opacity: edit ? 0.7 : 1 }} /></label>
        <label><span style={lbl()}>The reason</span>
          <input id="reason-code-label" data-testid="reason-code-label" value={f.label} maxLength={120} placeholder="e.g. Port congestion at the steered carrier's terminal"
            onChange={e => set({ label: e.target.value })} style={inp()} /></label>
      </div>
      {!codeOk && f.code && <div style={{ fontSize: 11.5, color: HZ.warn, marginTop: -6 }}>A code is 2 to 30 capitals, digits or _ and starts with a letter.</div>}
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 6 }}>
        <legend style={lbl()}>Can be given when</legend>
        {keys.map(k => (
          <label key={k} style={{ display: "inline-flex", gap: 8, alignItems: "flex-start", fontSize: 12.5 }}>
            <input type="checkbox" data-testid={`reason-code-fn-${k}`} checked={f.functions.includes(k)} onChange={() => toggleFn(k)} style={{ marginTop: 2 }} />
            <span>{SHORT[k] || k}<span style={{ display: "block", color: HZ.textMuted, fontSize: 11.5 }}>{functions[k]}</span></span>
          </label>
        ))}
      </fieldset>
      <label style={{ display: "inline-flex", gap: 8, alignItems: "flex-start", fontSize: 12.5 }}>
        <input type="checkbox" data-testid="reason-code-needs-note" checked={f.needsNote} onChange={e => set({ needsNote: e.target.checked })} style={{ marginTop: 2 }} />
        <span>Needs a note<span style={{ display: "block", color: HZ.textMuted, fontSize: 11.5 }}>The person picking it also writes what happened (like Other). The note goes into History with it.</span></span>
      </label>
      {edit && (
        <div style={{ display: "grid", gap: 4 }}>
          <span style={lbl()}>Active</span>
          <ActiveSwitch active={f.active} since={initial.retiredAt || ""} testId="reason-code-active" onChange={active => set({ active })} />
          <span style={{ color: HZ.textMuted, fontSize: 11.5 }}>Inactive: no one can pick it; the shipments that carry it keep it. Switch it on again any time.</span>
        </div>
      )}
      {inUse && <div style={{ fontSize: 11.5, color: HZ.textMuted }}>{initial.uses} shipment{initial.uses === 1 ? " carries" : "s carry"} this reason, so it can't be removed: switch it off instead.</div>}
      {problem && <div role="alert" data-testid="reason-code-problem" style={{ fontSize: 12.5, color: HZ.crit, lineHeight: 1.45 }}>{problem}</div>}
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        {edit && onRemove && !inUse && (
          <button type="button" data-testid="reason-code-remove" style={{ ...pillBtnStyle({ disabled: !!busy }), color: HZ.crit }} disabled={!!busy}
            onClick={() => run("remove", onRemove)}>{busy === "remove" ? "Removing…" : "Remove"}</button>
        )}
        <span style={{ marginLeft: "auto", display: "inline-flex", gap: 8 }}>
          <button type="button" style={pillBtnStyle()} onClick={onClose}>Cancel</button>
          <button type="button" data-testid="reason-code-save" style={pillBtnStyle({ accent: true, disabled: !ready || !!busy })} disabled={!ready || !!busy}
            onClick={() => run("save", () => onSave(body()))}>{busy === "save" ? "Saving…" : edit ? "Save" : "Add reason code"}</button>
        </span>
      </div>
    </div>
  );
};

const MdmReasonCodesPage = () => {
  useHorizonFonts();
  const { activeRoles = [] } = useAuth();
  const canEdit = activeRoles.some(r => ["admin", "trade_manager"].includes(r));
  const [rows, setRows] = useState(null);
  const [functions, setFunctions] = useState({});
  const [q, setQ] = useState("");
  const [fn, setFn] = useState("");
  const [editing, setEditing] = useState(null); // null | {} (new) | a row
  const [show, setShow] = useState("all");      // all | active | inactive
  const [guard, setGuard] = useState("");       // why a switch stayed on (the last active reason of a kind)
  const [flipping, setFlipping] = useState("");

  const load = () => api.reasonCodes.all().then(list => setRows((list || []).map(r => ({ ...r, active: r.active ?? !r.retiredAt }))))
    .catch(e => { toast.error(e.message); setRows([]); });
  useEffect(() => { load(); api.reasonCodes.functions().then(setFunctions).catch(() => setFunctions({})); }, []);
  const changed = async () => { await Promise.all([load(), reloadReasonCodes()]); };
  // The switch on a row (2026-12-21): one click, either way; the server keeps the last active reason of a kind on.
  const flip = async (r, active) => {
    setGuard(""); setFlipping(r.code);
    try {
      await api.reasonCodes.update(r.code, { active });
      toast.success(active ? `${r.code} activated: it can be picked again`
        : `${r.code} deactivated: no one can pick it now${r.uses ? `; the ${r.uses} shipment${r.uses === 1 ? " that carries it keeps" : "s that carry it keep"} it` : ""}`);
      await changed();
    } catch (e) { setGuard(e.message); }
    finally { setFlipping(""); }
  };

  const save = async body => {
    if (editing?.code) await api.reasonCodes.update(editing.code, body);
    else await api.reasonCodes.create(body);
    toast.success(editing?.code ? `${editing.code} saved` : `${body.code} added`);
    setEditing(null);
    await changed();
  };
  const remove = async () => {
    await api.reasonCodes.remove(editing.code);
    toast.success(`${editing.code} removed`);
    setEditing(null);
    await changed();
  };

  const shown = useMemo(() => {
    if (!rows) return null;
    const t = q.trim().toLowerCase();
    return byActive(rows, show).filter(r => (!fn || r.functions.includes(fn)) && (!t || [r.code, r.label].some(v => String(v || "").toLowerCase().includes(t))));
  }, [rows, q, fn, show]);
  const live = (rows || []).filter(r => r.active).length;
  const keys = FUNCTION_ORDER.filter(k => functions[k] || SHORT[k]);

  const th = (right = false) => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted,
    textAlign: right ? "right" : "left", padding: "8px 10px", borderBottom: `1px solid ${HZ.border}`, whiteSpace: "nowrap" });
  const td = (extra = {}) => ({ padding: "9px 10px", borderBottom: `1px solid ${HZ.border}`, verticalAlign: "top", fontSize: 12.5, ...extra });
  const segBtn = on => ({ fontFamily: HZ_BODY, fontSize: 12.5, fontWeight: 600, border: 0, borderRadius: 999, padding: "6px 14px", cursor: "pointer",
    color: on ? HZ.text : HZ.textMuted, background: on ? `linear-gradient(180deg, ${HZ.cyanBg}, transparent)` : "none",
    boxShadow: on ? `inset 0 0 0 1px color-mix(in srgb, ${HZ.cyan} 40%, transparent)` : "none" });

  return (
    <div data-testid="reason-codes-page" style={{ maxWidth: 1240, margin: "0 auto", display: "grid", gap: 16, fontFamily: HZ_BODY, color: HZ.text }}>
      <section style={{ ...frameStyle(), overflow: "hidden", padding: "20px 22px" }}>
        <GlowEdge />
        <div style={{ position: "relative", display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 420px", minWidth: 0 }}>
            <span style={sectionLabelStyle()}>Master Data · Booking and space</span>
            <h1 style={{ fontFamily: HZ_DISPLAY, fontSize: 24, margin: "4px 0 6px", letterSpacing: "-.01em", textWrap: "balance" }}>Reason Codes</h1>
            <p style={{ margin: 0, fontSize: 13, color: HZ.textMuted, maxWidth: 700, lineHeight: 1.5 }}>The reasons a booking desk picks when a booking doesn't follow the plan: booking
              lower than the steering's pick (History: "Booked out of order"), booking without the steering ("Booked without steering"), or skipping a space configuration on a
              lane no steering covers. Each code says where it can be picked. Switch off the ones your company doesn't use: no one can pick them, the shipments that carry
              them keep them, and they can be switched on again. Admins and trade managers edit the list; credit-note reasons are under Finance → Invoice Reason Codes.</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
              {rows && <span data-testid="reason-codes-count" style={tag(HZ.cyan)}>{live} ACTIVE{rows.length > live ? ` · ${rows.length - live} INACTIVE` : ""}</span>}
            </div>
          </div>
          {canEdit && (
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <button type="button" data-testid="reason-codes-add" style={ctaStyle()} onClick={() => setEditing({})}>＋ Add reason code</button>
            </div>
          )}
        </div>
      </section>

      <section data-testid="reason-codes-table" style={{ ...frameStyle(), padding: "14px 18px 18px", display: "grid", gap: 12 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <nav aria-label="Where a reason can be given" style={{ display: "inline-flex", gap: 2, padding: 4, border: `1px solid ${HZ.border}`, borderRadius: 999, background: HZ.surfaceSolid }}>
            <button type="button" data-testid="reason-codes-fn-all" aria-pressed={!fn} style={segBtn(!fn)} onClick={() => setFn("")}>All</button>
            {keys.map(k => (
              <button key={k} type="button" data-testid={`reason-codes-fn-${k}`} aria-pressed={fn === k} style={segBtn(fn === k)} onClick={() => setFn(k)}>{SHORT[k]}</button>
            ))}
          </nav>
          <ActiveFilter value={show} onChange={setShow} rows={rows || []} testId="reason-codes-show" />
          <input aria-label="Search" data-testid="reason-codes-search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search a code or reason…"
            style={{ ...inp(), flex: "0 1 300px", marginLeft: "auto" }} />
        </div>
        {guard && (
          <div role="alert" data-testid="reason-codes-guard" style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 14px", borderRadius: 12, fontSize: 12.5,
            border: `1px solid color-mix(in srgb, ${HZ.warn} 45%, transparent)`, background: `color-mix(in srgb, ${HZ.warn} 10%, transparent)` }}>
            <b style={{ color: HZ.warn }}>!</b><span>{guard}</span>
          </div>
        )}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 900 }}>
            <thead><tr>
              <th style={th()}>Code</th><th style={th()}>The reason</th><th style={th()}>Can be given when</th><th style={th()}>Note</th>
              <th style={th(true)}>Shipments</th><th style={th()}>Active</th><th style={{ ...th(true), width: 1 }}><span style={{ position: "absolute", left: -9999 }}>Actions</span></th>
            </tr></thead>
            <tbody>
              {shown === null ? <tr><td colSpan={7} style={td({ color: HZ.textMuted })}>Loading…</td></tr>
                : shown.length === 0 ? <tr><td colSpan={7} style={td({ color: HZ.textMuted })}>{rows.length ? "Nothing matches." : "The list is empty."}</td></tr>
                : shown.map(r => {
                  // An inactive code is greyed, but its switch and Edit stay clear.
                  const dim = r.active ? {} : { opacity: 0.55 };
                  return (
                    <tr key={r.code} data-testid="reason-codes-row" data-code={r.code} data-active={r.active ? "true" : "false"}>
                      <td style={td({ fontFamily: HZ_MONO, fontWeight: 700, whiteSpace: "nowrap", ...dim })}>{r.code}</td>
                      <td style={td(dim)}>{r.label}</td>
                      <td style={td(dim)}>
                        <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
                          {keys.map(k => <span key={k} data-on={r.functions.includes(k) || undefined} style={chip(r.functions.includes(k))}>{SHORT[k]}</span>)}
                        </span>
                      </td>
                      <td style={td({ color: r.needsNote ? HZ.text : HZ.textFaint, whiteSpace: "nowrap", ...dim })}>{r.needsNote ? "Needed" : "—"}</td>
                      <td style={td({ textAlign: "right", fontFamily: HZ_MONO, fontVariantNumeric: "tabular-nums", color: r.uses ? HZ.text : HZ.textFaint, ...dim })}>{r.uses ?? 0}</td>
                      <td style={td({ whiteSpace: "nowrap", verticalAlign: "middle" })}>
                        {canEdit
                          ? <ActiveSwitch active={r.active} since={r.retiredAt || ""} disabled={flipping === r.code} testId={`reason-codes-active-${r.code}`} onChange={active => flip(r, active)} />
                          : <span data-testid={`reason-codes-active-${r.code}`} style={{ fontSize: 12, color: r.active ? HZ.text : HZ.textMuted }}>{r.active ? "Active" : "Inactive"}</span>}
                      </td>
                      <td style={td({ textAlign: "right", whiteSpace: "nowrap" })}>
                        {canEdit && <button type="button" data-testid={`reason-codes-edit-${r.code}`} style={{ ...pillBtnStyle(), padding: "3px 12px" }} onClick={() => { setGuard(""); setEditing(r); }}>Edit</button>}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
        <p style={{ margin: 0, fontSize: 12, color: HZ.textMuted, lineHeight: 1.5, maxWidth: 900 }}>
          Shipments counts the shipments that carry the code as their steering reason or their space-skip reason. An inactive code can't be picked anywhere; the shipments
          that carry it keep it, and History keeps the words as they were when the reason was given. The last active reason of a kind can't be switched off. A code that
          any shipment carries can't be removed: switch it off instead.
        </p>
      </section>

      {editing && (
        <Modal title={editing.code ? `Edit ${editing.code}` : "Add a reason code"} onClose={() => setEditing(null)} width={620}>
          <ReasonCodeForm initial={editing.code ? editing : null} functions={functions} onSave={save} onRemove={editing.code ? remove : undefined} onClose={() => setEditing(null)} />
        </Modal>
      )}
    </div>
  );
};

export default MdmReasonCodesPage;
