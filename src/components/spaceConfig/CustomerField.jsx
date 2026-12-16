import { useEffect, useRef, useState } from "react";
import { api } from "../../api";
import { Modal } from "../primitives/Modal";
import { HZ } from "../../pages/shipments/shipmentDetailTheme";
import { pillBtnStyle } from "../../pages/shipments/schedules/SchedulesParts";
import { IconSearch } from "../primitives/Icon";
import { inputStyle, lookupBtnStyle, dropdownStyle, optionStyle, noteStyle, monoStyle, tableHeadStyle, tableCellStyle } from "./scfStyles";

// The customer of a space configuration (TKT-PH7H6Y, answers 4–6): type a name and pick it, or open the lookup with the
// magnifier. Both list every customer with the contract's named account and its group first, then by name; the lookup shows
// the name and the customer ID with Copy, no shipment counts. Clearing the field = any customer.
const sortWithGroup = (list, group) => [...list].sort((x, y) => ((group.has(y.id) ? 1 : 0) - (group.has(x.id) ? 1 : 0))
  || String(x.companyName).localeCompare(String(y.companyName)) || String(x.id).localeCompare(String(y.id)));

function useGroup(accountId) {
  const [group, setGroup] = useState(new Set());
  useEffect(() => {
    if (!accountId) { setGroup(new Set()); return; }
    api.allocations.customerGroup(accountId).then(r => setGroup(new Set(r.ids || [accountId]))).catch(() => setGroup(new Set([accountId])));
  }, [accountId]);
  return group;
}

function CustomerLookup({ accountId, onPick, onClose }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState(null);
  const [copied, setCopied] = useState("");
  const group = useGroup(accountId);
  useEffect(() => {
    const h = setTimeout(() => {
      api.customers.list({ search: q.trim(), limit: "200" }).then(r => setList(r.results || r || [])).catch(() => setList([]));
    }, 200);
    return () => clearTimeout(h);
  }, [q]);
  const copy = id => (navigator.clipboard?.writeText(id) || Promise.reject()).then(() => setCopied(id), () => setCopied(`blocked:${id}`));
  const rows = list ? sortWithGroup(list, group) : null;
  return (
    <Modal title="Look up a customer" onClose={onClose} width={640}>
      <div data-testid="scf-customer-lookup" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Name or ID" aria-label="Name or ID" style={inputStyle()} />
        <div style={{ overflowX: "auto", maxHeight: 460, overflowY: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>{["Name", "Customer ID", ""].map(h => <th key={h} style={tableHeadStyle()}>{h}</th>)}</tr></thead>
            <tbody>
              {rows === null ? <tr><td colSpan={3} style={tableCellStyle(true)}>Searching…</td></tr>
                : rows.length ? rows.map(c => (
                  <tr key={c.id}>
                    <td style={tableCellStyle()}>{c.companyName}{group.has(c.id) && <span style={{ ...noteStyle(), marginLeft: 8 }}>{c.id === accountId ? "the contract's named account" : "its group"}</span>}</td>
                    <td style={{ ...tableCellStyle(), whiteSpace: "nowrap" }}><span style={monoStyle(12, 500)}>{c.id}</span>
                      <button type="button" onClick={() => copy(c.id)} style={{ ...pillBtnStyle(), padding: "2px 9px", fontSize: 11, marginLeft: 8 }}>
                        {copied === c.id ? "Copied" : copied === `blocked:${c.id}` ? "Copy blocked" : "Copy"}</button></td>
                    <td style={{ ...tableCellStyle(), whiteSpace: "nowrap" }}>
                      <button type="button" data-testid={`scf-customer-pick-${c.id}`} onClick={() => onPick({ id: c.id, name: c.companyName })} style={{ ...pillBtnStyle(), padding: "4px 11px", fontSize: 11.5 }}>Pick</button></td>
                  </tr>
                )) : <tr><td colSpan={3} style={{ ...tableCellStyle(true), padding: "16px 8px" }}>No customer matches.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}

export default function CustomerField({ text, onText, onPick, accountId, disabled }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState([]);
  const [active, setActive] = useState(0);
  const [lookup, setLookup] = useState(false);
  const group = useGroup(accountId);
  const seq = useRef(0);
  useEffect(() => {
    if (!open) return undefined;
    const my = ++seq.current;
    const h = setTimeout(() => {
      api.customers.list({ search: text.trim(), limit: "30" }).then(r => { if (my === seq.current) { setList(sortWithGroup(r.results || r || [], group).slice(0, 8)); setActive(0); } })
        .catch(() => { if (my === seq.current) setList([]); });
    }, 180);
    return () => clearTimeout(h);
  }, [text, open, group]);
  const pick = c => { setOpen(false); onPick({ id: c.id, name: c.companyName }); };
  const onKey = e => {
    if (e.key === "Escape" && open) { e.preventDefault(); setOpen(false); return; }
    if (!open || !list.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(a => Math.min(a + 1, list.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); pick(list[active]); }
  };
  return (
    <div style={{ position: "relative" }}>
      <input id="scf-customer" data-testid="scf-customer" value={text} disabled={disabled} autoComplete="off" role="combobox" aria-expanded={open}
        aria-label="Customer (principal)" placeholder={disabled ? "Pick the contract first" : "Any customer, or type a name"}
        onChange={e => { onText(e.target.value); setOpen(true); }} onFocus={() => !disabled && setOpen(true)} onKeyDown={onKey}
        onBlur={() => setTimeout(() => setOpen(false), 150)} style={{ ...inputStyle(), paddingRight: 34 }} />
      {!disabled && (
        <button type="button" data-testid="scf-customer-lookup-open" title="Look up a customer" aria-label="Look up a customer" onClick={() => setLookup(true)} style={lookupBtnStyle()}>
          <IconSearch size={14} />
        </button>
      )}
      {open && !disabled && (
        <div role="listbox" style={dropdownStyle()}>
          {list.length ? list.map((c, i) => (
            <div key={c.id} role="option" aria-selected={i === active} onMouseDown={e => { e.preventDefault(); pick(c); }} onMouseEnter={() => setActive(i)}
              style={{ ...optionStyle(i === active), gridTemplateColumns: "minmax(0,1fr) auto" }}>
              <span>{c.companyName}</span>
              <span style={{ ...monoStyle(11, 500), color: HZ.textMuted }}>{c.id}</span>
            </div>
          )) : <div style={{ ...noteStyle(), padding: "10px 9px" }}>No customer matches.</div>}
        </div>
      )}
      {lookup && <CustomerLookup accountId={accountId} onClose={() => setLookup(false)} onPick={c => { setLookup(false); onPick(c); }} />}
    </div>
  );
}
