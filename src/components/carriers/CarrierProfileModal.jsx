import { useState, useEffect, useCallback } from "react";
import { T } from "../../tokens";
import { api } from "../../api";
import { toast } from "../../toast";
import Btn from "../primitives/Btn";
import { Inp, Sel } from "../primitives/Form";
import { Modal } from "../primitives/Modal";
import PortField from "../shared/PortField";

// ─── Carrier profile (carrier offices, 2026-11-16, ARCHITECTURE.md §8.53; line agents 2026-12-23, §8.77) ─────────────────────
// Master Data → Suppliers → Carriers → a carrier: who covers what for it (its line agents, read-only here: each agent's profile and
// coverage are kept in Master Data → Suppliers → Line Agents since 2026-12-23, the user's point 4), a route check, our customer number
// at the carrier per legal entity of ours, and its connection.

export const ROLE_LABEL = { booking: "Booking", import: "Import office", billing: "Billing" };
const TABS = [["agents", "Line agents"], ["accounts", "Our account numbers"], ["connection", "Connection"]];
// Older callers asked for the tabs that moved to Line Agents: they land on the read-only view.
const TAB_OF = { offices: "agents", coverage: "agents" };

const muted = () => ({ fontFamily: T.body, fontSize: 12.5, color: T.textMuted, lineHeight: 1.55 });
const th = () => ({ textAlign: "left", padding: "8px 10px", fontFamily: T.body, fontSize: 10.5, fontWeight: 600, color: T.textMuted,
  textTransform: "uppercase", letterSpacing: ".08em", borderBottom: `1px solid ${T.border}` });
const td = () => ({ padding: "9px 10px", fontFamily: T.body, fontSize: 13, color: T.text, borderBottom: `1px solid ${T.border}22`, verticalAlign: "top" });
const sub = () => ({ display: "block", fontSize: 11.5, color: T.textMuted, marginTop: 2 });
const tag = () => ({ fontFamily: T.mono, fontSize: 12, fontWeight: 700, color: T.accent });
const roleColor = role => (role === "booking" ? T.accent : role === "billing" ? (T.warning || T.accent) : (T.info || T.textMuted));
const linkBtn = () => ({ background: "none", border: "none", padding: 0, cursor: "pointer", color: T.accent, fontFamily: T.body, fontSize: 13, fontWeight: 600, textAlign: "left" });

const CheckBox = ({ label, r }) => (
  <div style={{ border: `1px solid ${T.border}`, borderRadius: 8, padding: "8px 10px", display: "grid", gap: 3, background: T.bg }}>
    <span style={{ fontFamily: T.body, fontSize: 10.5, fontWeight: 600, color: T.textMuted, textTransform: "uppercase", letterSpacing: ".07em" }}>{label}</span>
    {r?.officeName ? (
      <>
        <b style={{ fontFamily: T.body, fontSize: 13, color: T.text }}>{r.officeName}</b>
        <span style={{ fontFamily: T.body, fontSize: 11.5, color: r.fallback ? (T.warning || T.textMuted) : T.textMuted }}>{r.officeUnlocode} · {r.why}</span>
      </>
    ) : r?.candidates?.length ? (
      <span style={{ fontFamily: T.body, fontSize: 12, color: T.warning || T.textMuted }}>{r.candidates.length} offices via linked ports: picked on the shipment</span>
    ) : <span style={{ fontFamily: T.body, fontSize: 12.5, color: T.textMuted }}>None</span>}
  </div>
);

// Who covers what for the carrier, read-only: each row names the line agent and opens its profile; the agents that cover nothing yet are
// listed under it; then the route check (the four agents a shipment from one port to another would get).
const AgentsTab = ({ carrierCode, profile, onOpenLineAgent }) => {
  const [pol, setPol] = useState(null);
  const [pod, setPod] = useState(null);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!pol?.unlocode && !pod?.unlocode) { setResult(null); return; }
    let live = true;
    api.carrierProfile.check(carrierCode, { pol: pol?.unlocode || "", pod: pod?.unlocode || "" }).then(r => { if (live) setResult(r); }).catch(() => {});
    return () => { live = false; };
  }, [carrierCode, pol?.unlocode, pod?.unlocode, profile]);
  const idle = profile.offices.filter(o => !profile.coverage.some(c => c.officeId === o.id));
  const open = id => onOpenLineAgent?.(id);
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <p style={muted()}>{carrierCode}'s line agents and who covers what. A port beats its country, for each role; with no billing row the booking agent bills
        the export side and the import agent the import side. The agents, their desks and their coverage are kept in Master Data → Suppliers → Line Agents.</p>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }} data-testid="carrier-coverage-table">
          <thead><tr>{["Port or country", "Side", "Acts as", "Line agent"].map(h => <th key={h} style={th()}>{h}</th>)}</tr></thead>
          <tbody>
            {profile.coverage.length === 0 && (
              <tr><td colSpan={4} style={{ ...td(), color: T.textMuted, textAlign: "center", padding: 20 }}>No coverage yet: no shipment gets a line agent of {carrierCode}.</td></tr>
            )}
            {profile.coverage.map(c => {
              const o = profile.offices.find(x => x.id === c.officeId);
              return (
                <tr key={c.id} data-testid={`carrier-coverage-row-${c.id}`}>
                  <td style={td()}><span style={tag()}>{c.place}</span><span style={sub()}>{c.placeType === "country" ? `${c.placeName || ""} (country)` : c.placeName}</span></td>
                  <td style={td()}>{c.direction === "export" ? "Export" : "Import"}</td>
                  <td style={td()}><span style={{ fontWeight: 600, color: roleColor(c.role) }}>{ROLE_LABEL[c.role]}</span></td>
                  <td style={td()}>
                    <button type="button" style={linkBtn()} data-testid={`carrier-agent-open-${c.officeId}`} onClick={() => open(c.officeId)}>{c.officeName}</button>
                    {o && !o.isActive && <span style={{ ...sub(), color: T.warning || T.textMuted }}>Inactive: shipments here get no agent</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {idle.length > 0 && (
        <div style={muted()} data-testid="carrier-agents-idle">Covering nothing yet:{" "}
          {idle.map((o, i) => <span key={o.id}>{i ? ", " : ""}<button type="button" style={linkBtn()} onClick={() => open(o.id)}>{o.name}</button></span>)}
        </div>
      )}
      <div><Btn variant="secondary" onClick={() => open(null)} data-testid="carrier-agents-open-list">Open Line Agents</Btn></div>
      <div style={{ display: "grid", gap: 10 }} data-testid="carrier-coverage-check">
        <div style={{ fontFamily: T.body, fontSize: 12, fontWeight: 700, color: T.text }}>Check a route</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <PortField label="Port of loading" value={pol} onChange={setPol} placeholder="ESBCN…" />
          <PortField label="Port of discharge" value={pod} onChange={setPod} placeholder="USNYC…" />
        </div>
        {result && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
            <CheckBox label="Booking agent" r={result.booking} />
            <CheckBox label="Billing · origin" r={result.billing_origin} />
            <CheckBox label="Import agent" r={result.import} />
            <CheckBox label="Billing · destination" r={result.billing_destination} />
          </div>
        )}
      </div>
    </div>
  );
};

const AccountsTab = ({ carrierCode, profile, canEdit, reload }) => {
  const [listName, setListName] = useState(profile.codeListName || "");
  const [numbers, setNumbers] = useState(() => profile.accountNumbers.filter(a => a.accountNumber).map(a => ({ branchId: a.branchId, accountNumber: a.accountNumber })));
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState(false);
  const byId = Object.fromEntries(profile.accountNumbers.map(a => [a.branchId, a]));
  const unused = profile.accountNumbers.filter(a => !numbers.some(n => n.branchId === a.branchId));
  const save = async () => {
    setBusy(true);
    try {
      await api.carrierProfile.saveAccountNumbers(carrierCode, { codeListName: listName, numbers });
      toast.success("Account numbers saved");
      await reload();
    } catch (e) { toast.error(e.message || "Couldn't save"); }
    finally { setBusy(false); }
  };
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <p style={muted()}>Our customer number at {carrierCode}, per legal entity of ours. A booking carries the number of the legal entity behind the
        shipment's export office, on the booking agent (DCSA identifyingCodes, provider ZZZ: Maersk checks it since its Booking v2). Only the entities
        that book with this carrier need one.</p>
      <Inp id="acc-list-name" label="Code list name, as the carrier names it (optional)" value={listName} onChange={setListName} maxLength={100}
        placeholder="e.g. maerskCustomerCode" disabled={!canEdit} />
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 520 }} data-testid="carrier-accounts-table">
          <thead><tr>{["Our legal entity", "Country", `Our customer number at ${carrierCode}`, ""].map(h => <th key={h} style={th()}>{h}</th>)}</tr></thead>
          <tbody>
            {numbers.length === 0 && <tr><td colSpan={4} style={{ ...td(), color: T.textMuted, textAlign: "center", padding: 18 }}>No numbers yet: bookings go without one.</td></tr>}
            {numbers.map((n, i) => (
              <tr key={n.branchId} data-testid={`carrier-account-row-${n.branchId}`}>
                <td style={td()}>{byId[n.branchId]?.branchName || n.branchId}<span style={sub()}>{byId[n.branchId]?.branchCode}</span></td>
                <td style={td()}>{byId[n.branchId]?.countryCode || ""}</td>
                <td style={td()}>
                  <input value={n.accountNumber} disabled={!canEdit} aria-label={`Customer number for ${byId[n.branchId]?.branchName || n.branchId}`}
                    onChange={e => setNumbers(numbers.map((x, j) => (j === i ? { ...x, accountNumber: e.target.value } : x)))} maxLength={150}
                    style={{ width: "100%", fontFamily: T.mono, fontSize: 13, padding: "5px 8px", background: T.bg, color: T.text, border: `1px solid ${T.border}`, borderRadius: 6 }} />
                </td>
                <td style={{ ...td(), textAlign: "right" }}>
                  {canEdit && <button type="button" onClick={() => setNumbers(numbers.filter((_, j) => j !== i))} aria-label="Remove this number"
                    style={{ background: "none", border: "none", cursor: "pointer", color: T.textMuted, fontSize: 16 }}>×</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canEdit && (
        <div style={{ display: "flex", gap: 8, alignItems: "end", flexWrap: "wrap" }}>
          <div style={{ minWidth: 280, flex: 1 }}>
            <Sel id="acc-add-entity" label="Add a legal entity" value={adding} onChange={setAdding}
              options={[{ value: "", label: "Pick one of our legal entities…" }, ...unused.map(a => ({ value: a.branchId, label: `${a.branchName} (${a.countryCode})` }))]} />
          </div>
          <Btn variant="secondary" disabled={!adding} onClick={() => { setNumbers([...numbers, { branchId: adding, accountNumber: "" }]); setAdding(""); }}
            data-testid="carrier-account-add">＋ Add Legal Entity</Btn>
          <span style={{ flex: 1 }} />
          <Btn onClick={save} disabled={busy} data-testid="carrier-accounts-save">{busy ? "Saving…" : "Save Account Numbers"}</Btn>
        </div>
      )}
    </div>
  );
};

// "Book by e-mail" (§8.77): the demo carrier doesn't answer for this carrier, so without a connection of its own its bookings go by e-mail
// to the booking agent's Bookings desk (outside production the demo carrier otherwise answers every carrier with no connection).
const BookByEmail = ({ carrierCode, profile, canEdit, reload }) => {
  const [busy, setBusy] = useState(false);
  const flip = async () => {
    setBusy(true);
    try { await api.carrierProfile.setBookByEmail(carrierCode, !profile.bookByEmail); toast.success(profile.bookByEmail ? `${carrierCode}: the demo carrier answers again where there's no connection` : `${carrierCode} is booked by e-mail where there's no connection`); await reload(); }
    catch (e) { toast.error(e.message || "Couldn't change it"); } finally { setBusy(false); }
  };
  return (
    <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontFamily: T.body, fontSize: 13, color: T.text, border: `1px solid ${T.border}`, borderRadius: 8, padding: 12 }}>
      <input type="checkbox" data-testid="carrier-book-by-email" checked={!!profile.bookByEmail} disabled={!canEdit || busy} onChange={flip} style={{ marginTop: 3 }} />
      <span>Book by e-mail when there's no connection
        <span style={sub()}>The booking request goes as a PDF (BR01) to the booking agent's Bookings desk, and the carrier's answer is recorded by hand on Booking &amp; Review.
          With this off, outside production the built-in demo carrier answers instead.</span></span>
    </label>
  );
};

const ConnectionTab = ({ carrierCode, profile, canEdit, reload }) => (
  <div style={{ display: "grid", gap: 12 }}>
    <BookByEmail carrierCode={carrierCode} profile={profile} canEdit={canEdit} reload={reload} />
    <p style={muted()}>One connection per carrier (Master Data → Carrier Integrations). DCSA leaves authentication to each carrier and asks for one
      address per standard; what differs by country or legal entity is the account number, not the connection.</p>
    {profile.connection.length === 0 ? (
      <div style={{ ...muted(), border: `1px solid ${T.border}`, borderRadius: 8, padding: 12 }} data-testid="carrier-connection-none">
        {carrierCode} has no connection of its own: {profile.bookByEmail ? "its bookings go by e-mail." : "outside production the built-in DCSA demo carrier stands in; in production its bookings go by e-mail."}
      </div>
    ) : (
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr>{["Adapter", "Active", "Can do"].map(h => <th key={h} style={th()}>{h}</th>)}</tr></thead>
        <tbody>{profile.connection.map(c => (
          <tr key={c.adapterKey}><td style={{ ...td(), fontFamily: T.mono }}>{c.adapterKey}</td><td style={td()}>{c.isActive ? "Yes" : "No"}</td>
            <td style={td()}>{(c.capabilities || []).join(", ") || "—"}</td></tr>
        ))}</tbody>
      </table>
    )}
  </div>
);

// ─── The profile ─────────────────────────────────────────────────────────────────────────
// onOpenLineAgent(id): opens Master Data → Suppliers → Line Agents on that profile (null: the list).
const CarrierProfileModal = ({ carrier, canEdit, initialTab = "agents", onClose, onOpenLineAgent }) => {
  const [tab, setTab] = useState(TAB_OF[initialTab] || initialTab);
  const [profile, setProfile] = useState(null);
  const reload = useCallback(async () => {
    try { setProfile(await api.carrierProfile.get(carrier.code)); }
    catch (e) { toast.error(e.message || "Couldn't load the carrier's profile"); }
  }, [carrier.code]);
  useEffect(() => { reload(); }, [reload]);
  return (
    <Modal title={carrier.name} onClose={onClose} width={900} data-testid="carrier-profile-modal">
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: -8, marginBottom: 6 }}>
        <span style={{ fontFamily: T.body, fontSize: 12.5, color: T.textMuted }}>Carrier code</span><span style={tag()}>{carrier.code}</span>
      </div>
      <div role="tablist" aria-label="Carrier profile" style={{ display: "flex", borderBottom: `1px solid ${T.border}`, marginBottom: 16, flexWrap: "wrap" }}>
        {TABS.map(([key, label]) => (
          <button key={key} role="tab" type="button" aria-selected={tab === key} onClick={() => setTab(key)} data-testid={`carrier-profile-tab-${key}`}
            style={{ padding: "8px 16px", fontFamily: T.body, fontSize: 13, fontWeight: tab === key ? 700 : 400, color: tab === key ? T.accent : T.textMuted,
              background: "transparent", border: "none", borderBottom: `2px solid ${tab === key ? T.accent : "transparent"}`, cursor: "pointer" }}>
            {label}{key === "agents" && profile ? ` (${profile.offices.length})` : ""}
          </button>
        ))}
      </div>
      {!profile ? <div style={muted()}>Loading…</div> : (
        <>
          {tab === "agents" && <AgentsTab carrierCode={carrier.code} profile={profile} onOpenLineAgent={id => { onClose(); onOpenLineAgent?.(id); }} />}
          {tab === "accounts" && <AccountsTab key={profile.accountNumbers.map(a => a.accountNumber).join("|") + profile.codeListName}
            carrierCode={carrier.code} profile={profile} canEdit={canEdit} reload={reload} />}
          {tab === "connection" && <ConnectionTab carrierCode={carrier.code} profile={profile} canEdit={canEdit} reload={reload} />}
        </>
      )}
    </Modal>
  );
};

export default CarrierProfileModal;
