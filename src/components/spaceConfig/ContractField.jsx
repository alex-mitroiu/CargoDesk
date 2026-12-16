import { useEffect, useRef, useState } from "react";
import { api } from "../../api";
import { HZ } from "../../pages/shipments/shipmentDetailTheme";
import { IconSearch } from "../primitives/Icon";
import { inputStyle, lookupBtnStyle, dropdownStyle, optionStyle, carrierChipStyle, monoStyle, noteStyle } from "./scfStyles";
import { contractLines } from "../../utils/spaceConfigRules";

// The form's Contract field (TKT-PH7H6Y, answers 1 and 2): type the contract number or reference and pick it from the list
// (a click, or Enter on the highlighted one); a whole number typed in doesn't pick it. The carrier typed first narrows the
// search. The magnifier opens the finder (answer 10).
const fmtDay = s => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
const validOn = (c, d) => !c.validFrom || !c.validTo || (c.validFrom <= d && c.validTo >= d);

export default function ContractField({ text, carrier, onText, onPick, onOpenFinder, picked }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState([]);
  const [active, setActive] = useState(0);
  const seq = useRef(0);
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    if (!open) return undefined;
    const my = ++seq.current;
    const h = setTimeout(() => {
      api.allocations.contracts({ q: text, ...(carrier ? { carriers: carrier } : {}), limit: "8" })
        .then(r => { if (my === seq.current) { setList(r.results || []); setActive(0); } })
        .catch(() => { if (my === seq.current) setList([]); });
    }, 180);
    return () => clearTimeout(h);
  }, [text, carrier, open]);

  const pick = c => { setOpen(false); onPick(c); };
  const onKey = e => {
    if (e.key === "Escape" && open) { e.preventDefault(); setOpen(false); return; }
    if (!open || !list.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(a => Math.min(a + 1, list.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); pick(list[active]); }
  };

  return (
    <div style={{ position: "relative" }}>
      <input id="scf-contract" data-testid="scf-contract" value={text} placeholder="Contract number or reference" autoComplete="off"
        role="combobox" aria-expanded={open} aria-controls="scf-contract-list" aria-label="Contract"
        onChange={e => { onText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        style={{ ...inputStyle({ mono: true }), paddingRight: 34, borderColor: picked ? `color-mix(in srgb, ${HZ.cyan} 55%, ${HZ.border})` : HZ.border }} />
      <button type="button" data-testid="scf-contract-lookup" title="Look up a contract" aria-label="Look up a contract" onClick={onOpenFinder} style={lookupBtnStyle()}>
        <IconSearch size={14} />
      </button>
      {open && (
        <div id="scf-contract-list" role="listbox" style={dropdownStyle()}>
          {list.length ? list.map((c, i) => {
            const n = contractLines(c).length;
            return (
              <div key={c.id} role="option" aria-selected={i === active} data-testid={`scf-contract-option-${c.id}`}
                onMouseDown={e => { e.preventDefault(); pick(c); }} onMouseEnter={() => setActive(i)} style={optionStyle(i === active)}>
                <span style={{ display: "flex", gap: 8, alignItems: "baseline", minWidth: 0, flexWrap: "wrap" }}>
                  <span style={carrierChipStyle()}>{c.carrierCode}</span>
                  <b style={monoStyle(12.5, 700)}>{c.contractNumber}</b>
                  {c.contractRef && <span style={{ ...monoStyle(11, 500), color: HZ.textMuted }}>{c.contractRef}</span>}
                </span>
                <span style={{ ...noteStyle(validOn(c, today) ? "" : "warn"), whiteSpace: "nowrap" }}>{c.validTo ? `to ${fmtDay(c.validTo)}` : "no validity"}</span>
                <span style={{ ...noteStyle(), gridColumn: "1 / 3" }}>
                  {c.namedAccount ? `Named for ${c.namedAccount}` : "Open to any customer"} · {n ? `${n} routing line${n === 1 ? "" : "s"}` : "no routing lines, POL and POD open"}
                  {c.configs?.length ? ` · ${c.configs.length} space configuration${c.configs.length === 1 ? "" : "s"}` : ""}
                </span>
              </div>
            );
          }) : (
            <div style={{ ...noteStyle(), padding: "10px 9px" }}>
              {text.trim() ? `No active contract has "${text.trim()}" in its number or reference${carrier ? ` for ${carrier}` : ""}. The magnifier finds contracts by port, customer or carrier.` : "Type a contract number or reference."}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
