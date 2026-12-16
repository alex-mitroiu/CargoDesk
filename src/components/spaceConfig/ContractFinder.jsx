import { useEffect, useMemo, useState } from "react";
import { api } from "../../api";
import { Modal } from "../primitives/Modal";
import { HZ } from "../../pages/shipments/shipmentDetailTheme";
import { pillBtnStyle } from "../../pages/shipments/schedules/SchedulesParts";
import { contractLines } from "../../utils/spaceConfigRules";
import { fieldStyle, labelRowStyle, inputStyle, noteStyle, carrierChipStyle, monoStyle, tableHeadStyle, tableCellStyle, tagStyle } from "./scfStyles";

// The magnifier's contract finder (TKT-PH7H6Y, answer 10): POL, POD, customer, carriers and valid on, linked ports matching
// (Rotterdam finds Amsterdam), limited to the carrier already typed. One row per routing line that fits; Use takes the
// contract with only that line ticked. A contract with no routing lines fits any port.
const fmtDay = s => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
const fmtShort = s => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "");

export default function ContractFinder({ carrier, onUse, onClose }) {
  const today = new Date().toISOString().slice(0, 10);
  const [pol, setPol] = useState("");
  const [pod, setPod] = useState("");
  const [account, setAccount] = useState("");
  const [validOnDate, setValidOnDate] = useState(today);
  const [drafts, setDrafts] = useState(false);
  const [carriers, setCarriers] = useState(carrier ? [carrier] : []);
  const [data, setData] = useState(null);

  useEffect(() => {
    const h = setTimeout(() => {
      api.allocations.contracts({ pol, pod, account, validOn: validOnDate, ...(drafts ? { drafts: "1" } : {}), ...(carriers.length ? { carriers: carriers.join(",") } : {}), limit: "500" })
        .then(setData).catch(() => setData({ results: [], accounts: [], carriers: [] }));
    }, 200);
    return () => clearTimeout(h);
  }, [pol, pod, account, validOnDate, drafts, carriers]);

  // Every carrier the search can offer, kept once seen, so ticking one doesn't make the others disappear.
  const [allCarriers, setAllCarriers] = useState([]);
  useEffect(() => { if (data?.carriers) setAllCarriers(prev => [...new Set([...prev, ...data.carriers, ...(carrier ? [carrier] : [])])].sort()); }, [data, carrier]);
  const [allAccounts, setAllAccounts] = useState([]);
  useEffect(() => { if (data?.accounts) setAllAccounts(prev => [...new Set([...prev, ...data.accounts])].sort((a, b) => a.localeCompare(b))); }, [data]);

  const rows = useMemo(() => (data?.results || []).flatMap(c => {
    const lines = contractLines(c);
    if (!lines.length) return [{ c, l: null }];
    return lines.filter(l => (c.fits || []).includes(l.id)).map(l => ({ c, l }));
  }), [data]);

  const spaceOn = (c, l) => (c.configs || []).filter(a => (l ? (a.routingIds || []).includes(l.id) : true));
  const toggleCarrier = cr => setCarriers(cs => (cs.includes(cr) ? cs.filter(x => x !== cr) : [...cs, cr]));

  return (
    <Modal title="Look up a contract" onClose={onClose} width={1040}>
      <div data-testid="scf-finder" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr)) 140px", gap: "10px 12px", alignItems: "start" }}>
          <label style={fieldStyle("full")}><span style={labelRowStyle()}>Port of loading</span>
            <input data-testid="scf-finder-pol" value={pol} onChange={e => setPol(e.target.value.trim().toUpperCase())} placeholder="Any, e.g. CNSHA" style={inputStyle({ mono: true })} /></label>
          <label style={fieldStyle("full")}><span style={labelRowStyle()}>Port of discharge</span>
            <input data-testid="scf-finder-pod" value={pod} onChange={e => setPod(e.target.value.trim().toUpperCase())} placeholder="Any, e.g. AEJEA" style={inputStyle({ mono: true })} /></label>
          <label style={fieldStyle("full")}><span style={labelRowStyle()}>Customer</span>
            <select data-testid="scf-finder-account" value={account} onChange={e => setAccount(e.target.value)} style={inputStyle()}>
              <option value="">Any customer</option>
              {allAccounts.map(a => <option key={a} value={a}>{a}</option>)}
            </select></label>
          <label style={fieldStyle("full")}><span style={labelRowStyle()}>Valid on</span>
            <input type="date" data-testid="scf-finder-date" value={validOnDate} onChange={e => setValidOnDate(e.target.value || today)} style={inputStyle()} /></label>
          <label style={fieldStyle("full")}><span style={labelRowStyle()}>Drafts</span>
            <select data-testid="scf-finder-drafts" value={drafts ? "1" : "0"} onChange={e => setDrafts(e.target.value === "1")} style={inputStyle()}>
              <option value="0">Left out</option><option value="1">Included</option>
            </select></label>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          <span style={noteStyle()}>Carriers</span>
          {allCarriers.map(cr => (
            <button key={cr} type="button" aria-pressed={carriers.includes(cr)} data-testid={`scf-finder-carrier-${cr}`} onClick={() => toggleCarrier(cr)}
              style={{ ...pillBtnStyle({ accent: carriers.includes(cr) }), padding: "4px 11px", fontSize: 11.5, background: carriers.includes(cr) ? HZ.cyanBg : HZ.tint }}>{cr}</button>
          ))}
          <span style={noteStyle()}>none ticked = every carrier</span>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>{["Carrier", "Contract · reference", "Line", "Customer", "Valid to", "Space on it", ""].map(h => <th key={h} style={tableHeadStyle()}>{h}</th>)}</tr></thead>
            <tbody>
              {data === null ? <tr><td colSpan={7} style={tableCellStyle(true)}>Searching…</td></tr>
                : rows.length ? rows.map(({ c, l }) => (
                  <tr key={`${c.id}|${l?.id || "open"}`} data-testid={`scf-finder-row-${c.id}`}>
                    <td style={tableCellStyle()}><span style={carrierChipStyle()}>{c.carrierCode}</span></td>
                    <td style={{ ...tableCellStyle(), whiteSpace: "nowrap" }}><b style={monoStyle(12, 600)}>{c.contractNumber}</b>
                      {c.contractRef && <div style={{ ...monoStyle(11, 500), color: HZ.textMuted }}>{c.contractRef}</div>}
                      {c.status === "Draft" && <span style={{ ...tagStyle(HZ.warn), marginTop: 3, display: "inline-block" }}>draft</span>}</td>
                    <td style={tableCellStyle()}>{l ? (<>
                      <span style={monoStyle(12, 600)}>{l.label}</span>
                      {l.loops.map(x => <span key={x} style={{ ...tagStyle(HZ.cyan), marginLeft: 6 }}>{x}</span>)}
                    </>) : <span style={noteStyle()}>No routing lines: POL and POD open</span>}</td>
                    <td style={tableCellStyle(!c.namedAccount)}>{c.namedAccount || "Open to any"}</td>
                    <td style={{ ...tableCellStyle(true), whiteSpace: "nowrap" }}>{fmtDay(c.validTo) || "open"}</td>
                    <td style={tableCellStyle(true)}>{spaceOn(c, l).map(a => <div key={a.id}>{a.allocatedTEU} TEU · {fmtShort(a.effectiveDate)}–{fmtShort(a.endDate)}</div>)}
                      {!spaceOn(c, l).length && "None yet"}</td>
                    <td style={{ ...tableCellStyle(), whiteSpace: "nowrap" }}>
                      <button type="button" data-testid={`scf-finder-use-${c.id}${l ? `-${l.id}` : ""}`} onClick={() => onUse(c, l?.id || null)} style={{ ...pillBtnStyle(), padding: "4px 11px", fontSize: 11.5 }}>Use</button></td>
                  </tr>
                )) : <tr><td colSpan={7} style={{ ...tableCellStyle(true), padding: "16px 8px" }}>No contract line matches. Clear a filter, or change the date.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
