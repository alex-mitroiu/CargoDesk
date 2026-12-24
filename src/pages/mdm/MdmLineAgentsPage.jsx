import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../AuthContext";
import { api } from "../../api";
import { toast } from "../../toast";
import { Modal } from "../../components/primitives/Modal";
import { HZ, HZ_MONO, HZ_BODY, HZ_DISPLAY, useHorizonFonts } from "../shipments/shipmentDetailTheme";
import { GlowEdge, frameStyle, sectionLabelStyle, ctaStyle } from "../shipments/schedules/SchedulesParts";
import { ActiveSwitch, ActiveFilter, byActive } from "../../components/shared/ActiveSwitch";
import LineAgentForm from "../../components/lineAgents/LineAgentForm";
import LineAgentProfile, { ROLE_WORDS } from "../../components/lineAgents/LineAgentProfile";
import { DESKS } from "../../utils/lineAgentDesks";

// ─── Master Data → Suppliers → Line Agents (2026-12-23, ARCHITECTURE.md §8.77; mockup https://claude.ai/artifact/KaaUFMeFtLp7X5X9E1vZ9Y) ──
// The carriers' local agents and offices, out of the carrier's profile and never in Customers: one profile per agency and carrier
// (forwarders keep separate profiles even when one agency acts for several lines). The list: who, for which carrier, where it's based,
// what it covers, which desks are filled, its creditor code and the Active switch. A row opens the profile as a page in its place.
// Admins and operators edit, as they did the carrier offices. Rules: lib/carrier-offices.js (ctx.carrierOffices), lib/line-agent-desks.js.

const inp = () => ({ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text, background: HZ.surface2, border: `1px solid ${HZ.border}`, borderRadius: 10, padding: "7px 10px", minWidth: 0, boxSizing: "border-box" });
const tag = color => ({ display: "inline-flex", fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".04em", padding: "2px 8px", borderRadius: 5, whiteSpace: "nowrap",
  color, background: `color-mix(in srgb, ${color} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 40%, transparent)` });
const th = () => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted, textAlign: "left",
  padding: "8px 10px", borderBottom: `1px solid ${HZ.border}`, whiteSpace: "nowrap" });
const td = (x = {}) => ({ padding: "9px 10px", borderBottom: `1px solid ${HZ.border}`, verticalAlign: "middle", fontSize: 12.5, ...x });
const covChip = () => ({ display: "inline-flex", fontSize: 11, fontWeight: 600, padding: "2px 8px", borderRadius: 999, whiteSpace: "nowrap", margin: "1px 3px 1px 0", border: `1px solid ${HZ.border}` });
const SHORT_ROLE = { booking: "booking", import: "import", billing: "billing" };

// The desks as letters, lit when filled (General as a neutral fill): what the row shows at a glance.
export const DeskDots = ({ desks, testId }) => (
  <span data-testid={testId} style={{ display: "inline-flex", gap: 3 }}>
    {DESKS.map(d => { const on = !!desks?.[d.key]; return (
      <span key={d.key} title={`${d.label}: ${desks?.[d.key]?.email || (on ? "no e-mail" : "empty")}`} data-on={on || undefined}
        style={{ width: 20, height: 20, borderRadius: 6, display: "inline-grid", placeItems: "center", fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700,
          color: on ? (d.key === "general" ? HZ.text : HZ.chipText) : HZ.textFaint, background: on ? (d.key === "general" ? HZ.surface2 : HZ.gradCyan) : "transparent",
          border: `1px solid ${on ? "transparent" : HZ.border}` }}>{d.short}</span>); })}
  </span>
);

export default function MdmLineAgentsPage({ carriers = [], openId = null, onOpened }) {
  useHorizonFonts();
  const { activeRoles = [] } = useAuth();
  const canEdit = activeRoles.some(r => ["admin", "operator"].includes(r));
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState("");
  const [show, setShow] = useState("all");
  const [carrier, setCarrier] = useState("");
  const [open, setOpen] = useState(openId);
  const [adding, setAdding] = useState(false);
  const [flipping, setFlipping] = useState("");
  const load = () => api.lineAgents.list().then(r => setRows(r || [])).catch(e => { toast.error(e.message); setRows([]); });
  useEffect(() => { load(); }, []);
  // Opened from somewhere else (the carrier's profile): show that profile, once.
  useEffect(() => { if (openId) { setOpen(openId); onOpened?.(); } }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps

  const flip = async (r, active) => {
    setFlipping(r.id);
    try {
      await api.lineAgents.update(r.id, { isActive: active });
      toast.success(active ? `${r.name} (${r.carrierCode}) is active again: shipments pick it by its coverage`
        : `${r.name} (${r.carrierCode}) switched off: shipments that have it keep it; new ones won't pick it`);
      await load();
    } catch (e) { toast.error(e.message); } finally { setFlipping(""); }
  };
  const create = async body => {
    const made = await api.lineAgents.create(body);
    toast.success(`${made.name} added for ${made.carrierCode}: add the ports or countries it covers`);
    setAdding(false); await load(); setOpen(made.id);
  };

  const list = useMemo(() => (rows || []).map(r => ({ ...r, active: r.isActive })), [rows]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return byActive(list, show).filter(r => (!carrier || r.carrierCode === carrier)
      && (!t || [r.name, r.carrierCode, r.carrierName, r.unlocode, r.city, r.taxNumber, r.creditorCode, ...r.coverage.map(c => c.place)].some(v => String(v || "").toLowerCase().includes(t))));
  }, [list, q, show, carrier]);
  const carriersInList = [...new Set(list.map(r => r.carrierCode))].sort();
  const live = list.filter(r => r.active).length;

  if (open) return (
    <div style={{ maxWidth: 1240, margin: "0 auto", fontFamily: HZ_BODY, color: HZ.text }}>
      <LineAgentProfile id={open} canEdit={canEdit} onBack={() => { setOpen(null); load(); }} onOpen={setOpen} onChanged={load} />
    </div>
  );

  return (
    <div data-testid="line-agents-page" style={{ maxWidth: 1240, margin: "0 auto", display: "grid", gap: 16, fontFamily: HZ_BODY, color: HZ.text }}>
      <section style={{ ...frameStyle(), overflow: "hidden", padding: "20px 22px" }}>
        <GlowEdge />
        <div style={{ position: "relative", display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 460px", minWidth: 0 }}>
            <span style={sectionLabelStyle()}>Master Data · Suppliers</span>
            <h1 style={{ fontFamily: HZ_DISPLAY, fontSize: 24, margin: "4px 0 6px", letterSpacing: "-.01em" }}>Line Agents</h1>
            <p style={{ margin: 0, fontSize: 13, color: HZ.textMuted, maxWidth: 740, lineHeight: 1.5 }}>The carriers' local agents and offices: who takes your bookings, who bills you and who
              handles the import, port by port. One profile per agency and carrier: an agency acting for two lines has two profiles. The booking request names the booking agent, so
              the carrier routes it to the local agent and not its head office. Each profile has desks, and the app fills in the right one when it writes to the agent.</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
              {rows && <span data-testid="line-agents-count" style={tag(HZ.cyan)}>{live} ACTIVE{list.length > live ? ` · ${list.length - live} INACTIVE` : ""}</span>}
              {rows && <span style={tag(HZ.textMuted)}>{carriersInList.length} CARRIER{carriersInList.length === 1 ? "" : "S"}</span>}
            </div>
          </div>
          {canEdit && <button type="button" data-testid="line-agents-add" style={ctaStyle()} onClick={() => setAdding(true)}>＋ Add line agent</button>}
        </div>
      </section>

      <section style={{ ...frameStyle(), padding: "14px 18px 18px", display: "grid", gap: 12 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <ActiveFilter value={show} onChange={setShow} rows={list} testId="line-agents-show" />
          <select aria-label="Carrier" data-testid="line-agents-carrier" value={carrier} onChange={e => setCarrier(e.target.value)} style={inp()}>
            <option value="">All carriers</option>
            {carriersInList.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <input aria-label="Search" data-testid="line-agents-search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search a name, place, carrier or tax number…"
            style={{ ...inp(), flex: "0 1 320px", marginLeft: "auto" }} />
        </div>
        <div style={{ overflowX: "auto" }}>
          <table data-testid="line-agents-table" style={{ width: "100%", borderCollapse: "collapse", minWidth: 1000 }}>
            <thead><tr><th style={th()}>Line agent</th><th style={th()}>Carrier</th><th style={th()}>Based at</th><th style={th()}>Covers</th><th style={th()}>Desks</th>
              <th style={th()}>Creditor code</th><th style={th()}>Active</th></tr></thead>
            <tbody>
              {rows === null ? <tr><td colSpan={7} style={td({ color: HZ.textMuted })}>Loading…</td></tr>
                : shown.length === 0 ? <tr><td colSpan={7} style={td({ color: HZ.textMuted })}>{list.length ? "Nothing matches." : "No line agents yet: add the carriers' local agents here."}</td></tr>
                : shown.map(r => {
                  const dim = r.active ? {} : { opacity: 0.55 };
                  return (
                    <tr key={r.id} data-testid="line-agents-row" data-id={r.id} data-active={r.active ? "true" : "false"} onClick={() => setOpen(r.id)} style={{ cursor: "pointer" }}>
                      <td style={td(dim)}>
                        <b>{r.name}</b>
                        {r.sameCompany.length > 0 && <span title={`Same tax number as the profile for ${r.sameCompany.map(t => t.carrierCode).join(", ")}`} style={{ ...tag(HZ.violet), marginLeft: 6 }}>SAME COMPANY</span>}
                        <span style={{ display: "block", fontSize: 11, color: HZ.textMuted }}>{[r.address1, r.city].filter(Boolean).join(", ") || "No address"}{r.shipments ? ` · ${r.shipments} shipment${r.shipments === 1 ? "" : "s"}` : ""}</span>
                      </td>
                      <td style={td(dim)}><span style={{ fontFamily: HZ_MONO, fontWeight: 700 }}>{r.carrierCode}</span><span style={{ display: "block", fontSize: 11, color: HZ.textMuted }}>{r.carrierName}</span></td>
                      <td style={td(dim)}><span style={{ fontFamily: HZ_MONO, fontWeight: 700 }}>{r.unlocode}</span> <span style={{ color: HZ.textMuted }}>{r.city}</span></td>
                      <td style={td(dim)}>{r.coverage.length ? r.coverage.map(c => (
                        <span key={c.id} title={`${c.placeName || c.place}: ${c.direction === "export" ? "export" : "import"} ${ROLE_WORDS[c.role].toLowerCase()}`} style={covChip()}>
                          <b style={{ fontFamily: HZ_MONO, fontSize: 10.5, color: HZ.cyan, marginRight: 4 }}>{c.place}</b>{c.direction === "export" ? "Export" : "Import"} · {SHORT_ROLE[c.role]}</span>))
                        : <span style={{ color: HZ.warn, fontSize: 12 }}>Nothing yet</span>}</td>
                      <td style={td(dim)}><DeskDots desks={r.desks} testId={`line-agents-desks-${r.id}`} /></td>
                      <td style={td({ fontFamily: HZ_MONO, ...dim })}>{r.creditorCode || <span style={{ fontFamily: HZ_BODY, color: HZ.warn, fontSize: 12 }}>None yet</span>}</td>
                      <td style={td({ whiteSpace: "nowrap" })} onClick={e => e.stopPropagation()}>
                        {canEdit ? <ActiveSwitch active={r.active} disabled={flipping === r.id} testId={`line-agents-active-${r.id}`} onChange={active => flip(r, active)} />
                          : <span style={{ fontSize: 12 }}>{r.active ? "Active" : "Inactive"}</span>}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
        <p style={{ margin: 0, fontSize: 12, color: HZ.textMuted, lineHeight: 1.5, maxWidth: 940 }}>
          Desks: {DESKS.map(d => `${d.short} ${d.label}`).join(" · ")}. A grey letter is an empty desk: the General desk is used for it. A row opens its profile. An inactive
          agent isn't picked for new shipments; shipments that have it keep it. Line agents are never customers: the Customers list holds the companies you ship for.
        </p>
      </section>

      {adding && (
        <Modal title="Add a line agent" onClose={() => setAdding(false)} width={820}>
          <LineAgentForm carriers={carriers} onSave={create} onClose={() => setAdding(false)} />
        </Modal>
      )}
    </div>
  );
}
