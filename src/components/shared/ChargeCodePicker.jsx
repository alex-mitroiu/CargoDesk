import { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { HZ, HZ_MONO, HZ_BODY } from "../../pages/shipments/shipmentDetailTheme";
import useChargeCodes from "../../hooks/useChargeCodes";
import { indexOf, checkTyped, pickable, searchCodes } from "../../utils/chargeCodes";

// ─── The charge picker (K1, 2026-12-08; mockup XV6vQpWD "K1 · Cost Entry") ─────────────────────────────────────────────
// A cost line's charge comes from the Charge Codes list: type a name, a code or a carrier's alias to search, pick one. A typed
// text that isn't a name on the list is never taken (answer 2 B): an alias says which name to use ("OFR is Ocean Freight's
// code: pick Ocean Freight", with that name one click away), anything else says it isn't on the list. onChange gets a listed
// name, or "" while the text names none. keep: the line's own name, pickable even if its code was retired since. Without the
// list (it didn't load) the text typed is handed over as it is and the server judges it.
// The list is portaled (the form sits in a Modal; a glass card would misplace a position:fixed list, CLAUDE.md).
export default function ChargeCodePicker({ id, testId = "charge-code-picker", value = "", onChange, type = "", keep = "", inputStyle, autoFocus = false }) {
  const { rows, loaded } = useChargeCodes();
  const idx = useMemo(() => indexOf(rows), [rows]);
  const options = useMemo(() => pickable(rows, type, keep), [rows, type, keep]);
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [touched, setTouched] = useState(false);
  const inputRef = useRef(null), listRef = useRef(null);
  const [rect, setRect] = useState(null);

  // The text follows the value when someone else changes it (a reset, another line), not when this field cleared it.
  const emitted = useRef(value);
  const emit = v => { emitted.current = v; onChange?.(v); };
  useEffect(() => { if (value !== emitted.current) { emitted.current = value; setText(value); } }, [value]);
  const matches = useMemo(() => searchCodes(options, open && touched ? text : ""), [options, text, open, touched]);

  // What the text says, once the list is in (the line's own kept name is valid as it is).
  const verdict = !loaded || !text.trim() ? null
    : keep && text.trim().toLowerCase() === keep.toLowerCase() && idx.byName.has(keep.toLowerCase()) ? { ok: true, name: idx.byName.get(keep.toLowerCase()).name }
    : checkTyped(idx, text, { type });

  const place = () => { const r = inputRef.current?.getBoundingClientRect(); if (r) setRect({ left: r.left, top: r.bottom + 4, width: r.width }); };
  const openList = () => { place(); setOpen(true); setActive(0); };
  useEffect(() => {
    if (!open) return undefined;
    const move = () => place();
    window.addEventListener("resize", move); window.addEventListener("scroll", move, true);
    return () => { window.removeEventListener("resize", move); window.removeEventListener("scroll", move, true); };
  }, [open]);

  const pick = row => { setText(row.name); setTouched(false); setOpen(false); emit(row.name); };
  const typed = v => { setText(v); setTouched(true); if (!open) openList(); setActive(0); if (!loaded) emit(v.trim()); else if (value) emit(""); };
  // Leaving the field: an exact name (any case) is taken; anything else stays as typed, with its message, and no value.
  const close = () => {
    setOpen(false);
    if (!loaded) return;
    if (verdict?.ok) { if (verdict.name !== value) emit(verdict.name); setText(verdict.name); }
    else if (text.trim() && value) emit("");
  };
  const onKey = e => {
    if (e.key === "ArrowDown") { e.preventDefault(); if (!open) openList(); else setActive(a => Math.min(a + 1, matches.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === "Enter" && open && matches[active]) { e.preventDefault(); pick(matches[active]); }
    else if (e.key === "Escape" && open) { e.stopPropagation(); close(); }
  };

  const showProblem = !open && verdict && !verdict.ok;
  const base = { fontFamily: HZ_BODY, fontSize: 14, color: HZ.text, background: HZ.bg, border: `1px solid ${HZ.border}`, borderRadius: 8,
    padding: "7px 12px", outline: "none", width: "100%", boxSizing: "border-box" };
  return (
    <div data-testid={testId} style={{ position: "relative" }}>
      <input ref={inputRef} id={id} data-testid={`${testId}-input`} value={text} autoFocus={autoFocus} autoComplete="off"
        role="combobox" aria-expanded={open} aria-autocomplete="list" aria-invalid={showProblem || undefined}
        placeholder="Name or code, e.g. Ocean Freight or OF"
        onFocus={openList} onClick={() => !open && openList()} onBlur={close}
        onChange={e => typed(e.target.value)}
        onKeyDown={onKey}
        style={{ ...base, ...inputStyle, ...(showProblem ? { borderColor: HZ.crit } : {}) }} />
      {showProblem && (
        <div data-testid={`${testId}-problem`} role="alert" style={{ fontFamily: HZ_BODY, fontSize: 12, color: HZ.crit, marginTop: 5, lineHeight: 1.45,
          display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span>{verdict.error}.</span>
          {verdict.suggest && options.some(o => o.name === verdict.suggest) && (
            <button type="button" data-testid={`${testId}-use-suggest`} onClick={() => pick(idx.byName.get(verdict.suggest.toLowerCase()))}
              style={{ fontFamily: HZ_BODY, fontSize: 11.5, fontWeight: 600, borderRadius: 999, padding: "2px 10px", cursor: "pointer",
                background: HZ.tint, color: HZ.cyan, border: `1px solid color-mix(in srgb, ${HZ.cyan} 45%, transparent)` }}>
              Use {verdict.suggest}
            </button>
          )}
        </div>
      )}
      {open && rect && createPortal(
        <ul ref={listRef} role="listbox" data-testid={`${testId}-list`}
          style={{ position: "fixed", left: rect.left, top: rect.top, width: Math.max(rect.width, 300), maxHeight: 280, overflowY: "auto",
            margin: 0, padding: 4, listStyle: "none", zIndex: 4000, background: HZ.surfaceSolid, border: `1px solid ${HZ.border}`, borderRadius: 10,
            boxShadow: "0 12px 32px -8px rgba(0,0,0,.45)" }}>
          {matches.length === 0 ? (
            <li style={{ padding: "8px 10px", fontFamily: HZ_BODY, fontSize: 12.5, color: HZ.textMuted }}>
              {loaded ? "Nothing on the Charge Codes list matches." : "The Charge Codes list isn't loaded: type the charge's name."}
            </li>
          ) : matches.map((r, i) => (
            <li key={r.code} role="option" aria-selected={i === active} data-testid={`${testId}-option-${r.code}`}
              onMouseDown={e => { e.preventDefault(); pick(r); }} onMouseEnter={() => setActive(i)}
              style={{ display: "grid", gridTemplateColumns: "56px 1fr auto", gap: 8, alignItems: "baseline", padding: "6px 10px", borderRadius: 7,
                cursor: "pointer", background: i === active ? HZ.cyanBg : "transparent" }}>
              <span style={{ fontFamily: HZ_MONO, fontSize: 11, fontWeight: 700, color: HZ.cyan }}>{r.code}</span>
              <span style={{ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text }}>{r.name}{r.retired ? " (retired)" : ""}</span>
              <span style={{ fontFamily: HZ_MONO, fontSize: 10, color: HZ.textFaint, whiteSpace: "nowrap" }}>
                {(r.aliases || []).length ? `also ${r.aliases.join(", ")}` : r.group}
              </span>
            </li>
          ))}
        </ul>, document.body)}
    </div>
  );
}
