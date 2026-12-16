import { useEffect, useRef, useState } from "react";
import { api } from "../../api";
import { HZ } from "../../pages/shipments/shipmentDetailTheme";
import { IconSearch } from "../primitives/Icon";
import { PortPickerModal } from "../shared/PortCombobox";
import { inputStyle, lookupBtnStyle, dropdownStyle, optionStyle, noteStyle, monoStyle } from "./scfStyles";

// A port field of "＋ Add a routing" (mockup edition 3l, 2026-12-16, the user's "add a autoresolution and lookup option as per
// our design defaults"). Type a UN/LOCODE or a place name: the matching ports are listed under the field (Master Data → Port
// Locations, code or name). Auto-resolution, as every look-up field: an exact UN/LOCODE is taken as typed (the dialog checks
// it); a name only one port matches, or exactly one port's name, is taken on Enter, Tab or leaving the field; with several,
// nothing is taken until one is picked. The magnifier opens the port lookup on what was typed.
const LIST = 8, RESOLVE = 50;
const resultsOf = r => (Array.isArray(r) ? r : r?.results || []);
const totalOf = r => (Array.isArray(r) ? r.length : Number(r?.total ?? resultsOf(r).length));

// The one port a typed name stands for, or null: one match, or exactly one port with that name (pure, for tests).
export function onePortFor(text, results, total) {
  const t = String(text || "").trim().toLowerCase();
  if (!t || !results?.length) return null;
  if (total === 1) return results[0];
  if (total > results.length) return null;
  const exact = results.filter(p => String(p.name || "").trim().toLowerCase() === t);
  return exact.length === 1 ? exact[0] : null;
}

// The note under the field (pure, for tests). code: { state: "known" | "pending" | "none", name } for the typed text read as
// a UN/LOCODE; found: { results, total } of the name search for that text, or null while it runs.
export function portNoteOf(text, code, found) {
  if (!String(text || "").trim()) return { tone: "", text: "A UN/LOCODE or a place name; the magnifier looks it up" };
  if (code.state === "known") return { tone: "", text: `✓ ${code.name || "In Port Locations"}` };
  if (code.state === "pending" || !found) return { tone: "", text: "Looking it up…" };
  if (found.total === 1) { const p = found.results[0]; return { tone: "", text: `One port matches, ${p.unlocode} ${p.name}: Enter, Tab or leaving the field takes it` }; }
  if (found.total > 1) return { tone: "warn", text: `${found.total} ports match: pick one from the list, or look it up` };
  return { tone: "bad", text: "No port matches: try the magnifier" };
}

export default function PortLookupField({ testId, label, value, onChange, code, placeholder, autoFocus, bad }) {
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState(null);   // { text, results, total } of the last search
  const [active, setActive] = useState(0);
  const [lookup, setLookup] = useState(false);
  const seq = useRef(0);
  const latest = useRef(value);
  latest.current = value;
  const isCode = code.state === "known";
  const text = value.trim();

  // The ports matching what is typed, for the list and the note; none while it is a known code.
  useEffect(() => {
    if (!text || isCode) { setFound(null); return undefined; }
    const my = ++seq.current;
    const h = setTimeout(() => {
      api.ports.search({ search: text, limit: String(LIST) })
        .then(r => { if (my === seq.current) { setFound({ text, results: resultsOf(r).slice(0, LIST), total: totalOf(r) }); setActive(0); } })
        .catch(() => { if (my === seq.current) setFound({ text, results: [], total: 0 }); });
    }, 180);
    return () => clearTimeout(h);
  }, [text, isCode]);
  const current = found && found.text === text ? found : null;
  const list = current && !isCode ? current.results : [];

  const take = p => { setOpen(false); onChange(p.unlocode); };
  // Enter, Tab or leaving the field: the one port the name stands for (looked up over more rows than the list shows).
  const resolve = async () => {
    const typed = latest.current.trim();
    if (!typed || isCode || code.state === "pending") return;
    let results = current?.results || [], total = current?.total ?? -1;
    if (!current || total > results.length) {
      try { const r = await api.ports.search({ search: typed, limit: String(RESOLVE) }); results = resultsOf(r); total = totalOf(r); } catch { return; }
    }
    const one = onePortFor(typed, results, total);
    if (one && latest.current.trim() === typed) onChange(one.unlocode);
  };
  const onKey = e => {
    if (e.key === "Escape" && open && list.length) { e.preventDefault(); setOpen(false); return; }
    if (e.key === "ArrowDown" && list.length) { e.preventDefault(); setOpen(true); setActive(a => Math.min(a + 1, list.length - 1)); }
    else if (e.key === "ArrowUp" && list.length) { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (open && list.length > 1 && list[active]) take(list[active]);
      else { setOpen(false); resolve(); }
    }
  };
  const note = portNoteOf(value, code, current);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ position: "relative" }}>
        <input autoFocus={autoFocus} data-testid={testId} value={value} autoComplete="off" role="combobox" aria-expanded={open && list.length > 0}
          aria-label={label} placeholder={placeholder}
          onChange={e => { onChange(e.target.value); setOpen(true); }} onKeyDown={onKey}
          onBlur={() => { setTimeout(() => setOpen(false), 150); resolve(); }}
          style={{ ...inputStyle({ mono: true, bad }), paddingRight: 34 }} />
        <button type="button" data-testid={`${testId}-look`} title="Look up a port" aria-label={`Look up the ${label}`}
          onMouseDown={e => e.preventDefault()} onClick={() => { setOpen(false); setLookup(true); }} style={lookupBtnStyle()}>
          <IconSearch size={14} />
        </button>
        {open && list.length > 0 && (
          <div role="listbox" style={dropdownStyle()}>
            <div style={{ ...monoStyle(9.5, 700), letterSpacing: ".07em", textTransform: "uppercase", color: HZ.textMuted, padding: "6px 9px 3px" }}>
              {current.total > list.length ? `The first ${list.length} of ${current.total}` : `${list.length} port${list.length === 1 ? "" : "s"}`}</div>
            {list.map((p, i) => (
              <div key={p.unlocode} role="option" aria-selected={i === active} data-testid={`${testId}-opt-${p.unlocode}`}
                onMouseDown={e => { e.preventDefault(); take(p); }} onMouseEnter={() => setActive(i)}
                style={{ ...optionStyle(i === active), gridTemplateColumns: "52px minmax(0,1fr) auto" }}>
                <span style={monoStyle(12, 600)}>{p.unlocode}</span>
                <span>{p.name}</span>
                <span style={{ ...monoStyle(11, 500), color: HZ.textMuted }}>{p.countryCode || String(p.unlocode).slice(0, 2)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <span data-testid={`${testId}-note`} style={noteStyle(note.tone)}>{note.text}</span>
      {lookup && <PortPickerModal initialSearch={isCode ? "" : text} onClose={() => setLookup(false)} onSelect={p => { setLookup(false); onChange(p.unlocode); }} />}
    </div>
  );
}
