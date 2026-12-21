import { useState, useEffect, useMemo, Fragment } from "react";
import { useAuth } from "../../AuthContext";
import { api } from "../../api";
import { toast } from "../../toast";
import { Modal } from "../../components/primitives/Modal";
import { HZ, HZ_MONO, HZ_BODY, HZ_DISPLAY, useHorizonFonts } from "../shipments/shipmentDetailTheme";
import { GlowEdge, frameStyle, sectionLabelStyle, ctaStyle, pillBtnStyle } from "../shipments/schedules/SchedulesParts";
import { reloadChargeCodes } from "../../hooks/useChargeCodes";
import { sidesText } from "../../utils/chargeCodes";
import { ActiveSwitch, ActiveFilter, byActive } from "../../components/shared/ActiveSwitch";

// ─── Master Data → Finance → Charge Codes (K1, 2026-12-09; mockup XV6vQpWD "K1 · Charge Codes", second edition) ─────────
// The list every cost line, Charge Default, GL mapping, contract rate and carrier charge names its charge from
// (lib/charge-codes.js, routes/charge-code-list.js). Codes: the list, Edit in its own column (the user: the first drawing had
// it between the columns); admins and trade managers edit it (answer 3 A). Names to correct: the names on cost lines that
// aren't on it, each row expanding in place to its shipments (the user's choice, 2026-12-09), every line corrected on its
// shipment (answer 14 B), nothing renamed from here. Not the automated charge definitions (Automated Charges, MdmChargeCodesPage).
// Trade Horizon Next (the user's rule); App.jsx puts T on its Trade Horizon flavour for this page.

const n = v => Number(v || 0).toLocaleString("en-GB");
const inp = () => ({ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text, background: HZ.surface2, border: `1px solid ${HZ.border}`, borderRadius: 10, padding: "7px 10px", width: "100%", minWidth: 0, boxSizing: "border-box" });
const lbl = () => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted, marginBottom: 4, display: "block" });
const tag = color => ({ display: "inline-flex", fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".04em", padding: "2px 8px", borderRadius: 5, whiteSpace: "nowrap",
  color, background: `color-mix(in srgb, ${color} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 40%, transparent)` });
const chip = () => ({ display: "inline-flex", fontFamily: HZ_MONO, fontSize: 10.5, fontWeight: 600, padding: "1px 7px", borderRadius: 999, whiteSpace: "nowrap",
  color: HZ.textMuted, background: HZ.tint, border: `1px solid ${HZ.border}` });
const SIDE_CHOICES = [["both", "Buy and sell lines"], ["BUY", "Buy lines only"], ["SELL", "Sell lines only"]];
// Other stays on (decided 2026-12-21): a carrier's charge the list doesn't know lands on it, and a line named off the list is told to
// pick it (lib/charge-codes.js refuses switching it off or removing it too).
const isOther = r => r?.code === "OTH" || (r?.name || "").toLowerCase() === "other";
const OTHER_TEXT = "Always on";

// A code's dialog. initial: the row (edit) or null (new). onSave(body) / onRemove() → a promise; a refusal stays in the dialog.
export const ChargeCodeForm = ({ initial, onSave, onRemove, onClose }) => {
  const edit = !!initial;
  const [f, setF] = useState(() => ({ code: initial?.code || "", name: initial?.name || "", sides: initial?.sides || "both", group: initial?.group || "",
    aliases: (initial?.aliases || []).join(", "), active: initial ? initial.active ?? !initial.retired : true }));
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const set = patch => { setF(x => ({ ...x, ...patch })); setProblem(""); };
  const run = async (what, fn) => { setBusy(what); setProblem(""); try { await fn(); } catch (e) { setProblem(e.message); } finally { setBusy(""); } };
  const body = () => ({ ...(edit ? {} : { code: f.code.trim().toUpperCase() }), name: f.name.trim(), sides: f.sides, group: f.group.trim(),
    aliases: f.aliases.split(",").map(a => a.trim()).filter(Boolean), ...(edit ? { active: f.active } : {}) });
  const ready = (edit || /^[A-Z0-9][A-Z0-9-]{0,11}$/.test(f.code.trim().toUpperCase())) && f.name.trim();
  const inUse = edit && initial.lines > 0;
  const other = edit && isOther(initial);
  return (
    <div data-testid="charge-code-form" style={{ display: "grid", gap: 12, fontFamily: HZ_BODY, color: HZ.text }}>
      <div style={{ display: "grid", gridTemplateColumns: "140px minmax(0,1fr)", gap: 10 }}>
        <label><span style={lbl()}>Code</span>
          <input id="charge-code-code" data-testid="charge-code-code" value={f.code} disabled={edit} placeholder="e.g. FUM"
            onChange={e => set({ code: e.target.value.toUpperCase().slice(0, 12) })} style={{ ...inp(), fontFamily: HZ_MONO, opacity: edit ? 0.7 : 1 }} /></label>
        <label><span style={lbl()}>Name</span>
          <input id="charge-code-name" data-testid="charge-code-name" value={f.name} disabled={inUse} maxLength={60} placeholder="e.g. Fumigation"
            onChange={e => set({ name: e.target.value })} style={{ ...inp(), opacity: inUse ? 0.7 : 1 }} /></label>
      </div>
      {inUse && <div style={{ fontSize: 11.5, color: HZ.textMuted, marginTop: -6 }}>{n(initial.lines)} cost line{initial.lines === 1 ? " uses" : "s use"} this name, so it stays: switch the code off and add another to change it.</div>}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 10 }}>
        <label><span style={lbl()}>Used on</span>
          <select id="charge-code-sides" data-testid="charge-code-sides" value={f.sides} onChange={e => set({ sides: e.target.value })} style={inp()}>
            {SIDE_CHOICES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        <label><span style={lbl()}>Group</span>
          <input id="charge-code-group" data-testid="charge-code-group" value={f.group} maxLength={40} placeholder="e.g. Origin, Surcharge"
            onChange={e => set({ group: e.target.value })} style={inp()} /></label>
      </div>
      <label><span style={lbl()}>Also known as</span>
        <input id="charge-code-aliases" data-testid="charge-code-aliases" value={f.aliases} placeholder="Carriers' codes and other names, separated by commas"
          onChange={e => set({ aliases: e.target.value })} style={{ ...inp(), fontFamily: HZ_MONO }} />
        <span style={{ display: "block", fontSize: 11.5, color: HZ.textMuted, marginTop: 4, lineHeight: 1.45 }}>
          A carrier's charge with one of these codes (a spot offer, an invoice, a contract rate) lands under this name. A person typing one is told to pick the name.
        </span></label>
      {edit && (
        <div style={{ display: "grid", gap: 4 }}>
          <span style={lbl()}>Active</span>
          <ActiveSwitch active={f.active} since={initial.retiredAt || ""} locked={other} lockedText={OTHER_TEXT} testId="charge-code-active" onChange={active => set({ active })} />
          <span style={{ color: HZ.textMuted, fontSize: 11.5 }}>{other ? "Other stays on: a carrier's charge the list doesn't know lands here."
            : "Inactive: no new cost line can take it; the lines that have it keep it and stay valid. Switch it on again any time."}</span>
        </div>
      )}
      {problem && <div role="alert" data-testid="charge-code-problem" style={{ fontSize: 12.5, color: HZ.crit, lineHeight: 1.45 }}>{problem}</div>}
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        {edit && onRemove && !inUse && !other && (
          <button type="button" data-testid="charge-code-remove" style={{ ...pillBtnStyle({ disabled: !!busy }), color: HZ.crit }} disabled={!!busy}
            onClick={() => run("remove", onRemove)}>{busy === "remove" ? "Removing…" : "Remove"}</button>
        )}
        <span style={{ marginLeft: "auto", display: "inline-flex", gap: 8 }}>
          <button type="button" style={pillBtnStyle()} onClick={onClose}>Cancel</button>
          <button type="button" data-testid="charge-code-save" style={pillBtnStyle({ accent: true, disabled: !ready || !!busy })} disabled={!ready || !!busy}
            onClick={() => run("save", () => onSave(body()))}>{busy === "save" ? "Saving…" : edit ? "Save" : "Add charge code"}</button>
        </span>
      </div>
    </div>
  );
};

// One name's shipments, under its row (the expanded row). → links to the page each line is on.
const NameShipments = ({ name, navigate }) => {
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState("");
  useEffect(() => { api.chargeCodeList.shipmentsForName(name).then(setRows).catch(e => { setFailed(e.message); setRows([]); }); }, [name]);
  if (rows === null) return <div style={{ padding: "10px 4px", fontSize: 12.5, color: HZ.textMuted }}>Loading the shipments…</div>;
  if (failed || !rows.length) return <div style={{ padding: "10px 4px", fontSize: 12.5, color: HZ.textMuted }}>{failed || "None you can see."}</div>;
  const link = (page, id, text, testId) => (
    <button type="button" data-testid={testId} onClick={() => navigate?.(page, id)}
      style={{ ...pillBtnStyle(), padding: "3px 10px", fontSize: 11.5 }}>{text} →</button>
  );
  return (
    <div data-testid={`names-to-correct-shipments-${name}`} style={{ display: "grid", gap: 4, padding: "6px 0 4px" }}>
      {rows.map(s => (
        <div key={s.id} data-testid="names-to-correct-shipment" style={{ display: "grid", gridTemplateColumns: "120px 150px 70px 90px minmax(0,1fr)", gap: 10, alignItems: "center",
          padding: "5px 8px", borderRadius: 8, background: HZ.tint }}>
          <b style={{ fontFamily: HZ_MONO, fontSize: 12 }}>{s.id}</b>
          <span style={{ fontFamily: HZ_MONO, fontSize: 11.5, color: HZ.textMuted }}>{s.pol || "—"} → {s.pod || "—"}</span>
          <span style={{ fontFamily: HZ_MONO, fontSize: 11.5, color: HZ.textMuted }}>{s.carrierCode || "—"}</span>
          <span style={{ fontSize: 12, color: HZ.textMuted }}>{s.status}</span>
          <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
            {s.buyLines > 0 && link("shipment-accounting-costs", s.id, `Cost Entry · ${s.buyLines}`, `names-to-correct-open-costs-${s.id}`)}
            {s.sellLines > 0 && link("shipment-accounting-invoices", s.id, `Invoice Entry · ${s.sellLines}`, `names-to-correct-open-invoices-${s.id}`)}
          </span>
        </div>
      ))}
    </div>
  );
};

const MdmChargeCodeListPage = ({ navigate }) => {
  useHorizonFonts();
  const { activeRoles = [] } = useAuth();
  const canEdit = activeRoles.some(r => ["admin", "trade_manager"].includes(r));
  const canReport = activeRoles.some(r => ["admin", "trade_manager", "operator"].includes(r));
  const [view, setView] = useState("codes");
  const [codes, setCodes] = useState(null);
  const [report, setReport] = useState(null);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState(null); // null | {} (new) | a row
  const [open, setOpen] = useState(() => new Set());
  const [show, setShow] = useState("all");      // all | active | inactive
  const [guard, setGuard] = useState("");       // why a switch stayed on (Other)
  const [flipping, setFlipping] = useState("");

  const loadCodes = () => api.chargeCodeList.list().then(list => setCodes((list || []).map(r => ({ ...r, active: r.active ?? !r.retired }))))
    .catch(e => { toast.error(e.message); setCodes([]); });
  const loadReport = () => (canReport ? api.chargeCodeList.namesToCorrect().then(setReport).catch(() => setReport(null)) : Promise.resolve());
  useEffect(() => { loadCodes(); loadReport(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = async () => { await Promise.all([loadCodes(), loadReport(), reloadChargeCodes()]); };
  // The switch on a row (2026-12-21): one click, either way; Other stays on.
  const flip = async (r, active) => {
    setGuard(""); setFlipping(r.code);
    try {
      await api.chargeCodeList.update(r.code, { active });
      toast.success(active ? `${r.name} activated: new cost lines can take it again`
        : `${r.name} deactivated: no new cost line can take it${r.lines ? `; the ${n(r.lines)} line${r.lines === 1 ? " that has it keeps" : "s that have it keep"} it` : ""}`);
      await changed();
    } catch (e) { setGuard(e.message); }
    finally { setFlipping(""); }
  };

  const save = async body => {
    if (editing?.code) await api.chargeCodeList.update(editing.code, body);
    else await api.chargeCodeList.create(body);
    toast.success(editing?.code ? `${body.name || editing.name} saved` : `${body.code} · ${body.name} added`);
    setEditing(null);
    await changed();
  };
  const remove = async () => {
    await api.chargeCodeList.remove(editing.code);
    toast.success(`${editing.code} removed`);
    setEditing(null);
    await changed();
  };

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!codes) return null;
    const rows = byActive(codes, show);
    if (!t) return rows;
    return rows.filter(r => [r.code, r.name, r.group, ...(r.aliases || [])].some(v => String(v || "").toLowerCase().includes(t)));
  }, [codes, q, show]);
  const toggle = name => setOpen(s => { const x = new Set(s); if (x.has(name)) x.delete(name); else x.add(name); return x; });
  const live = (codes || []).filter(r => r.active).length;

  const th = (right = false) => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted,
    textAlign: right ? "right" : "left", padding: "8px 10px", borderBottom: `1px solid ${HZ.border}`, whiteSpace: "nowrap" });
  const td = (extra = {}) => ({ padding: "9px 10px", borderBottom: `1px solid ${HZ.border}`, verticalAlign: "top", fontSize: 12.5, ...extra });
  const num = { textAlign: "right", fontFamily: HZ_MONO, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  const segBtn = on => ({ fontFamily: HZ_BODY, fontSize: 12.5, fontWeight: 600, border: 0, borderRadius: 999, padding: "6px 16px", cursor: "pointer",
    color: on ? HZ.text : HZ.textMuted, background: on ? `linear-gradient(180deg, ${HZ.cyanBg}, transparent)` : "none",
    boxShadow: on ? `inset 0 0 0 1px color-mix(in srgb, ${HZ.cyan} 40%, transparent)` : "none" });

  return (
    <div data-testid="charge-code-list-page" style={{ maxWidth: 1240, margin: "0 auto", display: "grid", gap: 16, fontFamily: HZ_BODY, color: HZ.text }}>
      <section style={{ ...frameStyle(), overflow: "hidden", padding: "20px 22px" }}>
        <GlowEdge />
        <div style={{ position: "relative", display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 420px", minWidth: 0 }}>
            <span style={sectionLabelStyle()}>Master Data · Finance</span>
            <h1 style={{ fontFamily: HZ_DISPLAY, fontSize: 24, margin: "4px 0 6px", letterSpacing: "-.01em", textWrap: "balance" }}>Charge Codes</h1>
            <p style={{ margin: 0, fontSize: 13, color: HZ.textMuted, maxWidth: 680, lineHeight: 1.5 }}>The list every cost line, Charge Default, GL mapping, contract rate and carrier
              charge names its charge from. A line whose name isn't on it can't be posted, invoiced, adjusted, put on a statement or sent to the GL until someone picks a name on
              the line. Switch off the charges your company doesn't use: no new line can take them, the lines that have them keep them, and they can be switched on
              again; Other stays on. Admins and trade managers edit the list.</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
              {codes && <span data-testid="charge-codes-count" style={tag(HZ.cyan)}>{live} ACTIVE{codes.length > live ? ` · ${codes.length - live} INACTIVE` : ""}</span>}
              {report && report.lines > 0 && <span data-testid="charge-codes-to-correct" style={tag(HZ.warn)}>{n(report.lines)} LINES TO CORRECT ON {n(report.shipments)} SHIPMENTS</span>}
              {report && report.lines === 0 && <span style={tag(HZ.good)}>EVERY LINE NAMED FROM THE LIST</span>}
            </div>
          </div>
          {canEdit && (
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <button type="button" data-testid="charge-codes-add" style={ctaStyle()} onClick={() => setEditing({})}>＋ Add charge code</button>
            </div>
          )}
        </div>
      </section>

      {canReport && (
        <nav aria-label="Views" style={{ display: "inline-flex", justifySelf: "start", gap: 2, padding: 4, border: `1px solid ${HZ.border}`, borderRadius: 999,
          background: HZ.surfaceSolid, boxShadow: HZ.cardShadow }}>
          <button type="button" data-testid="charge-codes-view-codes" aria-pressed={view === "codes"} style={segBtn(view === "codes")} onClick={() => setView("codes")}>Codes</button>
          <button type="button" data-testid="charge-codes-view-names" aria-pressed={view === "names"} style={segBtn(view === "names")} onClick={() => setView("names")}>
            Names to correct{report ? <span style={{ fontFamily: HZ_MONO, fontSize: 11, marginLeft: 6, color: report.lines ? HZ.warn : HZ.textMuted }}>{n(report.lines)}</span> : null}
          </button>
        </nav>
      )}

      {view === "codes" && (
        <section data-testid="charge-codes-table" style={{ ...frameStyle(), padding: "14px 18px 18px", display: "grid", gap: 12 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <span style={sectionLabelStyle()}>The list</span>
            <ActiveFilter value={show} onChange={setShow} rows={codes || []} testId="charge-codes-show" />
            <input aria-label="Search" data-testid="charge-codes-search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search a code, name, group or carrier's code…"
              style={{ ...inp(), flex: "0 1 340px", marginLeft: "auto" }} />
          </div>
          {guard && (
            <div role="alert" data-testid="charge-codes-guard" style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 14px", borderRadius: 12, fontSize: 12.5,
              border: `1px solid color-mix(in srgb, ${HZ.warn} 45%, transparent)`, background: `color-mix(in srgb, ${HZ.warn} 10%, transparent)` }}>
              <b style={{ color: HZ.warn }}>!</b><span>{guard}</span>
            </div>
          )}
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 900 }}>
              <thead><tr>
                <th style={th()}>Code</th><th style={th()}>Name</th><th style={th()}>Used on</th><th style={th()}>Group</th><th style={th()}>Also known as</th>
                <th style={th(true)}>Cost lines</th><th style={th()}>Active</th><th style={{ ...th(true), width: 1 }}><span style={{ position: "absolute", left: -9999 }}>Actions</span></th>
              </tr></thead>
              <tbody>
                {shown === null ? <tr><td colSpan={8} style={td({ color: HZ.textMuted })}>Loading…</td></tr>
                  : shown.length === 0 ? <tr><td colSpan={8} style={td({ color: HZ.textMuted })}>{codes.length ? "Nothing matches." : "The list is empty."}</td></tr>
                  : shown.map(r => { const dim = r.active ? {} : { opacity: 0.55 }; return (
                    <tr key={r.code} data-testid="charge-codes-row" data-code={r.code} data-active={r.active ? "true" : "false"}>
                      <td style={td({ fontFamily: HZ_MONO, fontWeight: 700, whiteSpace: "nowrap", ...dim })}>{r.code}</td>
                      <td style={td(dim)}>{r.name}</td>
                      <td style={td({ color: HZ.textMuted, whiteSpace: "nowrap", ...dim })}>{sidesText(r.sides)}</td>
                      <td style={td({ color: HZ.textMuted, ...dim })}>{r.group || "—"}</td>
                      <td style={td(dim)}>
                        {(r.aliases || []).length
                          ? <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>{r.aliases.map(a => <span key={a} style={chip()}>{a}</span>)}</span>
                          : <span style={{ color: HZ.textFaint }}>—</span>}
                      </td>
                      <td style={td({ ...num, color: r.lines ? HZ.text : HZ.textFaint, ...dim })}>{n(r.lines)}</td>
                      <td style={td({ whiteSpace: "nowrap" })}>
                        {canEdit
                          ? <ActiveSwitch active={r.active} since={r.retiredAt || ""} locked={isOther(r)} lockedText={OTHER_TEXT} disabled={flipping === r.code}
                              testId={`charge-codes-active-${r.code}`} onChange={active => flip(r, active)} />
                          : <span data-testid={`charge-codes-active-${r.code}`} style={{ fontSize: 12, color: r.active ? HZ.text : HZ.textMuted }}>{r.active ? "Active" : "Inactive"}</span>}
                      </td>
                      <td style={td({ textAlign: "right", whiteSpace: "nowrap" })}>
                        {canEdit && <button type="button" data-testid={`charge-codes-edit-${r.code}`} style={{ ...pillBtnStyle(), padding: "3px 12px" }} onClick={() => { setGuard(""); setEditing(r); }}>Edit</button>}
                      </td>
                    </tr>
                  ); })}
              </tbody>
            </table>
          </div>
          <p style={{ margin: 0, fontSize: 12, color: HZ.textMuted, lineHeight: 1.5, maxWidth: 900 }}>
            "Also known as" holds the carriers' codes: a carrier's OF or THC-O on a spot offer or an invoice lands under the name here; an unknown one lands as Other with the
            carrier's code in the note, and Freight Audit warns. An inactive code takes no new lines; the lines that have it keep it and stay valid. Other stays on. A code can't
            be removed while anything uses it: switch it off instead.
          </p>
        </section>
      )}

      {view === "names" && canReport && (
        <section data-testid="names-to-correct" style={{ ...frameStyle(), padding: "14px 18px 18px", display: "grid", gap: 12 }}>
          <span style={sectionLabelStyle()}>Names to correct</span>
          <div style={{ display: "flex", gap: 10, padding: "10px 14px", borderRadius: 10, border: `1px solid color-mix(in srgb, ${HZ.warn} 45%, ${HZ.border})`,
            background: HZ.warnBg, fontSize: 12.5, color: HZ.textMuted, lineHeight: 1.5 }}>
            <span><b style={{ color: HZ.text }}>Flagged on the line, corrected on its shipment.</b> Until someone picks a name from the list, the line can't be posted, invoiced,
              adjusted, put on a statement or sent to the GL; the rest of the shipment works as usual. A posted or invoiced line is corrected too: only its name changes, its
              History keeps the old name, and the invoice stays as it was issued. Nothing is renamed from here; adding a name to the list settles its lines at once.</span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 860 }}>
              <thead><tr>
                <th style={th()}>Name on the lines</th><th style={th()}>What the list says</th><th style={th(true)}>Lines</th><th style={th(true)}>Shipments</th>
                <th style={th(true)}>On an invoice</th><th style={th(true)}>Posted</th><th style={{ ...th(true), width: 1 }}><span style={{ position: "absolute", left: -9999 }}>Actions</span></th>
              </tr></thead>
              <tbody>
                {report === null ? <tr><td colSpan={7} style={td({ color: HZ.textMuted })}>Loading…</td></tr>
                  : report.names.length === 0 ? <tr><td colSpan={7} style={td({ color: HZ.textMuted })}>Every cost line names its charge from the list.</td></tr>
                  : report.names.map(r => {
                    const isOpen = open.has(r.name);
                    return (
                      <Fragment key={r.name}>
                        <tr data-testid="names-to-correct-row" data-name={r.name}>
                          <td style={td({ fontFamily: HZ_MONO, fontWeight: 700 })}>{r.name}</td>
                          <td style={td({ color: r.kind === "test" ? HZ.textMuted : HZ.text })}>{r.text}</td>
                          <td style={td(num)}>{n(r.lines)}</td>
                          <td style={td(num)}>{n(r.shipments)}</td>
                          <td style={td({ ...num, color: r.onInvoice ? HZ.text : HZ.textFaint })}>{n(r.onInvoice)}</td>
                          <td style={td({ ...num, color: r.posted ? HZ.text : HZ.textFaint })}>{n(r.posted)}</td>
                          <td style={td({ textAlign: "right", whiteSpace: "nowrap" })}>
                            <button type="button" data-testid={`names-to-correct-toggle-${r.name}`} aria-expanded={isOpen} onClick={() => toggle(r.name)}
                              style={{ ...pillBtnStyle(), padding: "3px 12px" }}>Shipments {isOpen ? "▴" : "▾"}</button>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr><td colSpan={7} style={td({ paddingTop: 0 })}><NameShipments name={r.name} navigate={navigate} /></td></tr>
                        )}
                      </Fragment>
                    );
                  })}
              </tbody>
            </table>
          </div>
          <p style={{ margin: 0, fontSize: 12, color: HZ.textMuted, lineHeight: 1.5 }}>
            Each shipment opens on the page its lines are on (buy lines on Cost Entry, sell lines on Invoice Entry). Test data is flagged like the rest; it can be deleted instead.
          </p>
        </section>
      )}

      {editing && (
        <Modal title={editing.code ? `Edit ${editing.code} · ${editing.name}` : "Add a charge code"} onClose={() => setEditing(null)} width={600}>
          <ChargeCodeForm initial={editing.code ? editing : null} onSave={save} onRemove={editing.code ? remove : undefined} onClose={() => setEditing(null)} />
        </Modal>
      )}
    </div>
  );
};

export default MdmChargeCodeListPage;
