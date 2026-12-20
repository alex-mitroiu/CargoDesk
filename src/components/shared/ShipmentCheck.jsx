import { useEffect, useRef, useState } from "react";
import { HZ, HZ_MONO, HZ_BODY, HZ_DISPLAY, useHorizonFonts } from "../../pages/shipments/shipmentDetailTheme";
import { SHIPMENT_SECTIONS } from "../../shipmentSections";

// ─── Re-check on open (validation phase 4, ARCHITECTURE.md §8.64) ─────────────────────────────────────────────────────
// The approved phase 0 mockup, screen 2 ("Fix It Where It's Wrong", 2026-11-06): opening a shipment page shows what no
// longer passes today's rules, at the field that holds it. ShipmentCheckSummary sits under the shipment header (App.jsx)
// and lists the problems this page fixes, each a link to its field; CheckMark puts the problem on the field itself (a red
// outline and the reason under it); FieldProblem says it inside an edit dialog. After a save the rules refused (screen 3),
// the summary also lists the problems on other pages, each a link to the page that fixes it: a save that fixes one goes
// through (the user's rule, 2026-12-04). Drawn in Trade Horizon Next (the user's rule, 2026-11-18).

// The server names the page by its sidebar label (lib/validation/shipment.js PAGE) → the app's page key.
// Cost Entry and Invoice Entry (K1's charges off the list) are Accounting's pages, which aren't in SHIPMENT_SECTIONS.
const OTHER_PAGES = { "Cost Entry": "shipment-accounting-costs", "Invoice Entry": "shipment-accounting-invoices" };
export const pageKeyOf = label => SHIPMENT_SECTIONS.find(s => s.label === label)?.pageKey || OTHER_PAGES[label] || null;

export const problemsFor = (check, fields) => (check?.problems || []).filter(p => fields.includes(p.field));

// A refused PUT /api/shipments/:id → the summary's refused state, or null. Only the "has problems to fix first" refusal turns
// the summary into "fix one of these first": a change refused for a problem it adds (each such problem comes back `added`,
// lib/validation/shipment.js refusal) isn't saved by fixing the others, and the toast already names what it adds (audit
// TKT-T9YOX9, A1).
export const refusalFrom = (e, shipmentId) => (e?.code === "VALIDATION" && !(e.body?.problems || []).some(p => p.added)
  ? { shipmentId, at: Date.now() } : null);

// Scrolls to the element that holds a field (data-check-field lists the fields it holds) and moves the focus there: its
// first control, else the element itself. → true when found.
export const focusCheckField = field => {
  const el = document.querySelector(`[data-check-field~="${field}"]`);
  if (!el) return false;
  el.scrollIntoView?.({ block: "center", behavior: "smooth" });
  const control = el.querySelector?.("input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])");
  (control || el).focus?.({ preventScroll: true });
  el.animate?.([{ boxShadow: `0 0 0 6px ${HZ.critBg}` }, { boxShadow: `0 0 0 2px ${HZ.crit}` }], { duration: 700, easing: "ease-out" });
  return true;
};

// The field's problems, on it. fields: what this element holds ("shipperId", "route"…); check: the shipment's check.
export const CheckMark = ({ fields, check, children, style, radius = 10, testId }) => {
  const mine = problemsFor(check, fields);
  return (
    <div data-check-field={fields.join(" ")} data-testid={testId} tabIndex={-1} data-check-state={mine.length ? "problem" : "ok"}
      style={{ outline: "none", borderRadius: radius, ...(mine.length ? { boxShadow: `0 0 0 2px ${HZ.crit}` } : {}), ...style }}>
      {children}
      {mine.length > 0 && (
        <div role="note" data-testid={testId ? `${testId}-problem` : undefined}
          style={{ display: "flex", flexDirection: "column", gap: 3, padding: "8px 12px 10px", fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.crit, lineHeight: 1.45 }}>
          {mine.map(p => <span key={`${p.field}:${p.rule}:${p.legIndex ?? ""}`}>{p.message}</span>)}
        </div>
      )}
    </div>
  );
};

// The reason under a field in an edit dialog, while the value there still doesn't pass.
export const FieldProblem = ({ problem, show = true, testId }) => (problem && show ? (
  <div role="note" data-testid={testId} style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.crit, marginTop: 5, lineHeight: 1.45 }}>{problem.message}</div>
) : null);

// A field to open once its page is on screen: set by a link to another page (the summary, the header's count, the bell's
// "Needs a fix", validation phase 5 §8.74) and taken by the summary when that page opens. One at a time.
const pendingFocus = { current: null };
export const requestCheckFocus = (pageKey, field) => { pendingFocus.current = pageKey ? { page: pageKey, field } : null; };
// Opens a problem's field: on this page at once, else its page (onNavigate(pageKey)) and then the field.
export const goToCheckProblem = (p, page, onNavigate) => {
  const key = pageKeyOf(p?.page);
  if (!key) return;
  if (key === page) { focusCheckField(p.field); return; }
  requestCheckFocus(key, p.field);
  onNavigate?.(key);
};

// The shipment header's count (the approved phase 0 mockup: "! 1 TO FIX"): only a pointer, it opens the first problem's field.
// Nothing is shown when the shipment passes (the header's compliance chip already reads CLEAR).
export function CheckCountPill({ check, page, onNavigate }) {
  const problems = check && !check.locked ? check.problems : [];
  if (!problems.length) return null;
  const first = problems[0];
  return (
    <button type="button" data-testid="shipment-header-to-fix" onClick={() => goToCheckProblem(first, page, onNavigate)}
      title={`${problems.length === 1 ? "1 thing" : `${problems.length} things`} to fix on this shipment. First: ${first.page} › ${first.message}`}
      style={{ fontFamily: HZ_MONO, fontSize: 10.8, fontWeight: 700, letterSpacing: "0.03em", cursor: "pointer", whiteSpace: "nowrap", borderRadius: 6,
        padding: "3px 9px", border: `1px solid ${HZ.crit}`, background: HZ.critBg, color: HZ.crit }}>
      ! {problems.length} TO FIX
    </button>
  );
}

const linkBtn = () => ({ display: "flex", alignItems: "baseline", gap: 10, width: "100%", textAlign: "left", background: "none", border: 0, padding: "6px 0",
  cursor: "pointer", fontFamily: HZ_BODY, fontSize: 13.5, color: HZ.text, borderTop: `1px solid ${HZ.border}` });
const goTag = () => ({ marginLeft: "auto", flexShrink: 0, fontFamily: HZ_MONO, fontSize: 10.5, fontWeight: 700, letterSpacing: ".04em", color: HZ.crit, whiteSpace: "nowrap" });

// check: the shipment's check; page: the page on screen; refusal: { at } after a save the rules refused (this shipment), else
// null; onNavigate(pageKey): open another page of this shipment.
export default function ShipmentCheckSummary({ check, shipment, page, refusal, onNavigate }) {
  useHorizonFonts();
  const [cleared, setCleared] = useState(false);
  const before = useRef({ id: null, page: null, count: 0 });
  const problems = check && !check.locked ? check.problems : [];
  const here = problems.filter(p => pageKeyOf(p.page) === page);
  const elsewhere = problems.filter(p => pageKeyOf(p.page) !== page);

  // "Passes every check again" once this page's last problem is fixed (the mockup's green line), until the page changes.
  useEffect(() => {
    const was = before.current;
    if (!check) return;
    if (was.id === shipment?.id && was.page === page && was.count > 0 && here.length === 0) setCleared(true);
    else if (was.page !== page || was.id !== shipment?.id) setCleared(false);
    before.current = { id: shipment?.id, page, count: here.length };
  }, [check, page, shipment?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A link to another page: once it's open and its field is drawn, the focus goes to the field.
  useEffect(() => {
    const want = pendingFocus.current;
    if (!want || want.page !== page) return undefined;
    let tries = 0;
    const t = setInterval(() => {
      if (focusCheckField(want.field) || ++tries > 30) { clearInterval(t); pendingFocus.current = null; }
    }, 150);
    return () => clearInterval(t);
  }, [page, check]);

  if (!shipment || !check || check.locked) return null;
  // A refusal with nothing to list (the saved shipment passes) has no "fix these first": the toast says why (audit A1).
  const refused = !!refusal && problems.length > 0;
  if (!here.length && !refused) {
    return cleared ? (
      <div role="status" data-testid="shipment-check-cleared" style={{ marginBottom: 16, padding: "10px 16px", borderRadius: 12, fontFamily: HZ_BODY, fontSize: 13.5,
        color: HZ.text, background: HZ.goodBg, border: `1px solid color-mix(in srgb, ${HZ.good} 45%, transparent)` }}>
        <b style={{ color: HZ.good }}>✓ Saved.</b> {problems.length ? `Nothing left to fix on this page; ${problems.length} on other pages.` : `${shipment.id} passes every check again.`}
      </div>
    ) : null;
  }
  const go = p => goToCheckProblem(p, page, onNavigate);
  const list = refused ? [...here, ...elsewhere] : here;
  const others = [...new Set(elsewhere.map(p => p.page))];
  const plural = n => (n === 1 ? "1 check" : `${n} checks`);
  return (
    <section role="alert" aria-label="What to fix on this shipment" data-testid="shipment-check-summary" data-state={refused ? "refused" : "open"}
      style={{ marginBottom: 16, padding: "14px 18px 10px", borderRadius: 14, background: HZ.critBg, backdropFilter: HZ.cardBlur,
        border: `1px solid color-mix(in srgb, ${HZ.crit} 45%, transparent)`, boxShadow: HZ.cardShadow, fontFamily: HZ_BODY, color: HZ.text }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
        <span aria-hidden style={{ width: 8, height: 8, borderRadius: "50%", background: HZ.crit, boxShadow: `0 0 8px ${HZ.crit}` }} />
        <span style={{ fontFamily: HZ_DISPLAY, fontSize: 14.5, fontWeight: 700 }}>
          {refused ? "This change can't be saved yet" : here.length === 1 ? "This shipment no longer passes 1 check" : `This shipment no longer passes ${here.length} checks`}
        </span>
        <span style={{ fontSize: 12.5, color: HZ.textMuted }}>
          {refused ? "Fix one of these first: a save that fixes one goes through." : "Today's rules, checked when this page opened."}
        </span>
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        {list.map(p => {
          const local = pageKeyOf(p.page) === page;
          return (
            <button key={`${p.field}:${p.rule}:${p.legIndex ?? ""}`} type="button" data-testid={`shipment-check-problem-${p.field}`} onClick={() => go(p)} style={linkBtn()}>
              {!local && <span style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.textMuted, whiteSpace: "nowrap" }}>{p.page} ›</span>}
              <span>{p.message}</span>
              <span style={goTag()}>{local ? "SHOW ›" : "FIX IT THERE ›"}</span>
            </button>
          );
        })}
        {!refused && others.length > 0 && (
          <div data-testid="shipment-check-elsewhere" style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", alignItems: "baseline", padding: "8px 0 4px",
            borderTop: `1px solid ${HZ.border}`, fontSize: 12.5, color: HZ.textMuted }}>
            Also on other pages:
            {others.map(label => {
              const n = elsewhere.filter(p => p.page === label).length;
              return (
                <button key={label} type="button" data-testid={`shipment-check-page-${pageKeyOf(label)}`} onClick={() => go(elsewhere.find(p => p.page === label))}
                  style={{ background: "none", border: 0, padding: 0, cursor: "pointer", fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.text, textDecoration: "underline" }}>
                  {label} ({plural(n)})
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
