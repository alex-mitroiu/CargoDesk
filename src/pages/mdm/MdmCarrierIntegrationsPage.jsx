import { useState, useCallback, useEffect } from "react";
import { api } from "../../api";
import { toast } from "../../toast";
import { useAuth } from "../../AuthContext";
import { Modal, ConfirmModal } from "../../components/primitives/Modal";
import CarrierCombobox from "../../components/shared/CarrierCombobox";
import { HZ, HZ_MONO, HZ_BODY, HZ_DISPLAY, useHorizonFonts } from "../shipments/shipmentDetailTheme";
import { GlowEdge, frameStyle, sectionLabelStyle, ctaStyle, pillBtnStyle } from "../shipments/schedules/SchedulesParts";
import ConnectionErrorsPanel from "../../components/shared/ConnectionErrorsPanel";

// ─── Master Data → Carrier Integrations (Epic TKT-KG4E49; Trade Horizon Next since 2026-12-01, mockup 77800e4c screen 1) ──
// How CargoDesk reaches a carrier's API: the connector that speaks to it (the generic DCSA one, or a carrier's own API such as
// CMA CGM's), where, how CargoDesk signs in (one fixed header, or OAuth2 client credentials; plus an API key some APIs take
// instead of a token), and what the connection is used for. The connectors come from code (GET …/adapters/details), never a
// hardcoded list. Secrets are write-only: a saved one shows as "● Set" and is never sent back (routes/carrier-integrations.js).
// A carrier with no connection here is booked through the built-in DCSA demo carrier outside production.

const CAPABILITY_OPTIONS = [
  { code: "booking", label: "Booking" },
  { code: "shipping-instructions", label: "Shipping Instructions" },
  { code: "vgm", label: "VGM" },
  { code: "tracking", label: "Tracking" },
  { code: "schedules", label: "Schedules" },
  { code: "vessel-schedules", label: "Vessel schedules" },
];

const inp = () => ({ fontFamily: HZ_BODY, fontSize: 13, color: HZ.text, background: HZ.surface2, border: `1px solid ${HZ.border}`, borderRadius: 10, padding: "7px 10px", width: "100%", minWidth: 0 });
const lbl = () => ({ fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted, marginBottom: 4, display: "block" });
const hint = () => ({ fontFamily: HZ_BODY, fontSize: 11, color: HZ.textFaint || HZ.textMuted, marginTop: 4, display: "block" });
const tag = color => ({ display: "inline-flex", fontFamily: HZ_MONO, fontSize: 10, fontWeight: 700, letterSpacing: ".04em", padding: "2px 8px", borderRadius: 5, whiteSpace: "nowrap",
  color, background: `color-mix(in srgb, ${color} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 40%, transparent)` });
const segWrap = { display: "inline-flex", gap: 2, padding: 3, border: `1px solid ${HZ.border}`, borderRadius: 999, background: HZ.tint, alignSelf: "flex-start", flexWrap: "wrap" };
const segBtn = on => ({ fontFamily: HZ_BODY, fontSize: 12, fontWeight: 600, border: 0, borderRadius: 999, padding: "5px 12px", cursor: "pointer",
  color: on ? HZ.chipText : HZ.textMuted, background: on ? HZ.gradCyan : "transparent" });
const sub = () => ({ border: `1px solid ${HZ.border}`, borderRadius: 12, padding: "12px 14px", display: "grid", gap: 10, background: HZ.tint });

// The list's Sign-in column: "OAuth2 · key set", "Fixed header", or "Not set".
export const signInSummary = r => {
  const key = r.hasApiKey ? " · key set" : "";
  if (r.authType === "oauth2") return { text: `OAuth2${r.hasClientSecret ? "" : " · no secret"}${key}`, ok: !!r.hasClientSecret };
  if (r.hasCredential) return { text: `Fixed header${key}`, ok: true };
  return r.hasApiKey ? { text: "API key only", ok: true } : { text: "Not set", ok: false };
};

// A write-only secret: blank keeps the saved one — unless the address it goes to changed (reenter): a saved secret is only
// sent where it was saved for (the pre-release audit of 2026-12-03), so the server asks for it again.
const Secret = ({ id, label, value, onChange, isSet, placeholder, reenter = false }) => {
  const [show, setShow] = useState(false);
  const again = isSet && reenter && !value.trim();
  return (
    <label htmlFor={id} style={{ minWidth: 0 }}><span style={lbl()}>{label}</span>
      <div style={{ display: "flex", gap: 6 }}>
        <input id={id} type={show ? "text" : "password"} value={value} onChange={e => onChange(e.target.value)} autoComplete="new-password"
          placeholder={again ? "Enter it again" : isSet ? "Leave blank to keep it" : placeholder} style={{ ...inp(), fontFamily: HZ_MONO }} />
        <button type="button" onClick={() => setShow(x => !x)} style={pillBtnStyle()}>{show ? "Hide" : "Show"}</button>
      </div>
      {again ? <span style={{ ...hint(), color: HZ.warn }}>The address changed: enter it again</span>
        : <span style={{ ...hint(), fontFamily: HZ_MONO, color: isSet ? HZ.good : HZ.textMuted }}>{isSet ? "● Set" : "Not set"}</span>}
    </label>
  );
};

const IntegrationForm = ({ init, adapters, onSave, onCancel }) => {
  const isEdit = !!init;
  const [form, setForm] = useState(() => ({
    carrierCode: init?.carrierCode || "", adapterKey: init?.adapterKey || "", isActive: init ? !!init.isActive : false,
    capabilities: init?.capabilities || [], baseUrl: init?.baseUrl || "",
    authType: init?.authType || "header", authHeaderName: init?.authHeaderName || "", credential: "",
    tokenUrl: init?.tokenUrl || "", clientId: init?.clientId || "", clientSecret: "", oauthScopes: init?.oauthScopes || "",
    oauthClientAuth: init?.oauthClientAuth || "basic", apiKeyHeader: init?.apiKeyHeader || "", apiKey: "", webhookSecret: "",
    notes: init?.notes || "",
  }));
  const [saving, setSaving] = useState(false);
  const [signIn, setSignIn] = useState(null); // { busy } | { ok, message }
  const set = patch => setForm(f => ({ ...f, ...patch }));
  const adapter = (adapters || []).find(a => a.key === form.adapterKey) || null;
  const allowed = adapter ? adapter.capabilities : CAPABILITY_OPTIONS.map(o => o.code);
  const toggleCapability = code => set({ capabilities: form.capabilities.includes(code) ? form.capabilities.filter(c => c !== code) : [...form.capabilities, code] });
  const valid = form.carrierCode && form.adapterKey && (form.authType !== "oauth2" || (form.tokenUrl.trim() && form.clientId.trim()));
  // Same comparison as the server (routes/carrier-integrations.js): trimmed, without a trailing slash.
  const moved = (now, was) => isEdit && String(now || "").trim().replace(/\/+$/, "") !== String(was || "").trim().replace(/\/+$/, "");
  const tokenMoved = moved(form.tokenUrl, init?.tokenUrl), baseMoved = moved(form.baseUrl, init?.baseUrl);

  const save = async () => {
    setSaving(true);
    // Only what the connector can be used for is kept.
    try { await onSave({ ...form, capabilities: form.capabilities.filter(c => allowed.includes(c)) }); } finally { setSaving(false); }
  };
  const testSignIn = async () => {
    setSignIn({ busy: true });
    try { setSignIn(await api.carrierIntegrations.testSignIn(init.id)); }
    catch (e) { setSignIn({ ok: false, message: e.message }); }
  };

  return (
    <div data-testid="carrier-integration-form" style={{ display: "grid", gap: 14, fontFamily: HZ_BODY, color: HZ.text }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        {isEdit
          ? <span style={{ fontFamily: HZ_MONO, fontSize: 15, fontWeight: 700, color: HZ.cyan }}>{init.carrierCode}</span>
          : <div style={{ flex: "1 1 220px" }}><CarrierCombobox value={form.carrierCode} onChange={v => set({ carrierCode: v })} required /></div>}
        {adapter?.ownApi && <span style={tag(HZ.violet)}>Own API · {adapter.carrierName || adapter.key}</span>}
        {adapter && !adapter.ownApi && adapter.capabilities.length > 0 && <span style={tag(HZ.cyan)}>DCSA</span>}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: 12 }}>
        <label htmlFor="ci-adapter" style={{ minWidth: 0 }}><span style={lbl()}>Connector</span>
          <select id="ci-adapter" value={form.adapterKey} onChange={e => set({ adapterKey: e.target.value })} style={inp()}>
            <option value="">{adapters === null ? "Loading…" : "Choose a connector…"}</option>
            {(adapters || []).map(a => <option key={a.key} value={a.key}>{a.carrierName ? `${a.carrierName}'s own API` : "DCSA (any carrier)"} · {a.key}</option>)}
          </select>
          <span style={hint()}>From the connectors in the code, never a typed list.</span>
        </label>
        <label htmlFor="ci-base" style={{ minWidth: 0 }}><span style={lbl()}>Address</span>
          <input id="ci-base" value={form.baseUrl} onChange={e => set({ baseUrl: e.target.value })} placeholder="https://api.example-carrier.com" style={{ ...inp(), fontFamily: HZ_MONO }} />
          <span style={hint()}>{adapter?.ownApi ? `${adapter.carrierName}'s API gateway. The connector adds each API's own path.` : "Sandbox and production differ: set per connection."}</span>
        </label>
      </div>

      <div style={{ display: "grid", gap: 8 }}>
        <span style={lbl()}>How CargoDesk signs in</span>
        <div role="group" aria-label="How CargoDesk signs in" style={segWrap}>
          {[["header", "One fixed header"], ["oauth2", "OAuth2 client credentials"]].map(([k, t]) => (
            <button key={k} type="button" aria-pressed={form.authType === k} data-testid={`ci-auth-${k}`} style={segBtn(form.authType === k)} onClick={() => set({ authType: k })}>{t}</button>))}
        </div>
        {form.authType === "oauth2" ? (
          <div style={sub()}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))", gap: 12 }}>
              <label htmlFor="ci-token" style={{ minWidth: 0 }}><span style={lbl()}>Token address</span>
                <input id="ci-token" value={form.tokenUrl} onChange={e => set({ tokenUrl: e.target.value })} placeholder="https://auth.example.com/oauth2/token" style={{ ...inp(), fontFamily: HZ_MONO }} /></label>
              <label htmlFor="ci-client" style={{ minWidth: 0 }}><span style={lbl()}>Client ID</span>
                <input id="ci-client" value={form.clientId} onChange={e => set({ clientId: e.target.value })} style={{ ...inp(), fontFamily: HZ_MONO }} /></label>
              <Secret id="ci-secret" label="Client secret" value={form.clientSecret} onChange={v => set({ clientSecret: v })} isSet={!!init?.hasClientSecret} placeholder="The client secret" reenter={tokenMoved} />
              <label htmlFor="ci-scope" style={{ minWidth: 0 }}><span style={lbl()}>Default scope</span>
                <input id="ci-scope" value={form.oauthScopes} onChange={e => set({ oauthScopes: e.target.value })} placeholder="Optional" style={{ ...inp(), fontFamily: HZ_MONO }} />
                <span style={hint()}>{adapter?.ownApi ? "Each of the carrier's APIs asks for its own scope; the connector asks for it." : "Sent when the token is asked for."}</span></label>
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <span style={lbl()}>The client signs in with</span>
              <div role="group" aria-label="The client signs in with" style={segWrap}>
                {[["basic", "HTTP Basic (standard)"], ["post", "The form body"]].map(([k, t]) => (
                  <button key={k} type="button" aria-pressed={form.oauthClientAuth === k} style={segBtn(form.oauthClientAuth === k)} onClick={() => set({ oauthClientAuth: k })}>{t}</button>))}
              </div>
            </div>
          </div>
        ) : (
          <div style={sub()}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))", gap: 12 }}>
              <label htmlFor="ci-hname" style={{ minWidth: 0 }}><span style={lbl()}>Header</span>
                <input id="ci-hname" value={form.authHeaderName} onChange={e => set({ authHeaderName: e.target.value })} placeholder="Authorization" style={{ ...inp(), fontFamily: HZ_MONO }} /></label>
              <Secret id="ci-hval" label="Value" value={form.credential} onChange={v => set({ credential: v })} isSet={!!init?.hasCredential} placeholder="The key or token" reenter={baseMoved} />
            </div>
          </div>
        )}
        <div style={sub()}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))", gap: 12 }}>
            <label htmlFor="ci-keyh" style={{ minWidth: 0 }}><span style={lbl()}>API key header</span>
              <input id="ci-keyh" value={form.apiKeyHeader} onChange={e => set({ apiKeyHeader: e.target.value })} placeholder="Optional, e.g. KeyId" style={{ ...inp(), fontFamily: HZ_MONO }} /></label>
            <Secret id="ci-key" label="API key" value={form.apiKey} onChange={v => set({ apiKey: v })} isSet={!!init?.hasApiKey} placeholder="Optional" reenter={baseMoved} />
          </div>
          <span style={hint()}>For a carrier's APIs that take a key instead of a token{adapter?.ownApi ? ` (${adapter.carrierName}'s reference lists)` : ""}.</span>
        </div>
      </div>

      <div style={{ display: "grid", gap: 6 }}>
        <span style={lbl()}>Used for</span>
        <div style={{ display: "flex", gap: "6px 16px", flexWrap: "wrap" }}>
          {CAPABILITY_OPTIONS.map(opt => {
            const can = allowed.includes(opt.code);
            return (
              <label key={opt.code} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: can ? HZ.text : HZ.textMuted, cursor: can ? "pointer" : "not-allowed" }}>
                <input type="checkbox" disabled={!can} checked={can && form.capabilities.includes(opt.code)} onChange={() => toggleCapability(opt.code)} />
                {opt.label}{!can && adapter ? " (not this connector)" : ""}
              </label>
            );
          })}
        </div>
      </div>

      {adapter && adapter.notifications === false ? (
        <p style={{ margin: 0, fontSize: 12.5, color: HZ.textMuted, maxWidth: 640 }}>
          {adapter.carrierName || "This carrier"} sends no notifications through this API, so there's no webhook secret to set: CargoDesk asks for each
          booking's status every 15 minutes, and <b style={{ color: HZ.text }}>Check status</b> asks at once.</p>
      ) : (
        <Secret id="ci-webhook" label="Webhook secret" value={form.webhookSecret} onChange={v => set({ webhookSecret: v })} isSet={!!init?.hasWebhookSecret}
          placeholder="Checks that a notification really came from this carrier" />
      )}

      <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}>
        <input type="checkbox" checked={form.isActive} onChange={e => set({ isActive: e.target.checked })} />
        Active: this carrier is booked through this connection
      </label>

      <div style={{ display: "flex", gap: 10, justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", paddingTop: 12, borderTop: `1px solid ${HZ.border}` }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", minWidth: 0 }}>
          {isEdit ? <>
            <button type="button" data-testid="ci-test-signin" style={pillBtnStyle({ disabled: !!signIn?.busy })} disabled={!!signIn?.busy} onClick={testSignIn}>
              {signIn?.busy ? "Signing in…" : "Test sign-in"}</button>
            {signIn && !signIn.busy && (
              <span data-testid="ci-signin-result" style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 12.5 }}>
                <span style={tag(signIn.ok ? HZ.good : HZ.crit)}>{signIn.ok ? (signIn.tried ? "SIGNED IN" : "SET") : "FAILED"}</span>{signIn.message}</span>
            )}
          </> : <span style={{ fontSize: 12, color: HZ.textMuted }}>Save first, then test the sign-in.</span>}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" style={pillBtnStyle()} onClick={onCancel}>Cancel</button>
          <button type="button" data-testid="ci-save" style={ctaStyle({ disabled: !valid || saving })} disabled={!valid || saving} onClick={save}>
            {saving ? "Saving…" : isEdit ? "Save" : "Add connection"}</button>
        </div>
      </div>
    </div>
  );
};

const MdmCarrierIntegrationsPage = () => {
  useHorizonFonts();
  const { canManageMdm, isAdmin } = useAuth();
  const [rows, setRows] = useState([]);
  const [adapters, setAdapters] = useState(null);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null); // null | "add" | row (edit)
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setRows(await api.carrierIntegrations.list()); } catch (e) { toast.error(e.message); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.carrierIntegrations.adapterDetails().then(setAdapters).catch(() => setAdapters([])); }, []);

  const handleSave = async form => {
    try {
      if (modal === "add") toast.success(`${(await api.carrierIntegrations.create(form)).carrierCode} connection added`);
      else toast.success(`${(await api.carrierIntegrations.update(modal.id, form)).carrierCode} connection saved`);
      setModal(null); load();
    } catch (e) { toast.error(e.message || "Couldn't save"); }
  };
  const adapterOf = key => (adapters || []).find(a => a.key === key);
  const th = { fontFamily: HZ_MONO, fontSize: 9.5, fontWeight: 600, letterSpacing: ".08em", textTransform: "uppercase", color: HZ.textMuted, textAlign: "left", padding: "7px 8px", borderBottom: `1px solid ${HZ.border}` };
  const td = { padding: "10px 8px", borderBottom: `1px solid ${HZ.border}`, verticalAlign: "middle", fontSize: 12.5 };

  return (
    <div data-testid="carrier-integrations-page" style={{ maxWidth: 1240, margin: "0 auto", display: "grid", gap: 16, fontFamily: HZ_BODY, color: HZ.text }}>
      <section style={{ ...frameStyle(), overflow: "hidden", padding: "20px 22px" }}>
        <GlowEdge />
        <div style={{ position: "relative", display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 420px", minWidth: 0 }}>
            <span style={sectionLabelStyle()}>Master Data</span>
            <h1 style={{ fontFamily: HZ_DISPLAY, fontSize: 24, margin: "4px 0 6px", letterSpacing: "-.01em" }}>Carrier Integrations</h1>
            <p style={{ margin: 0, fontSize: 13, color: HZ.textMuted, maxWidth: 700 }}>How CargoDesk reaches each carrier's API: the connector, where, and how it signs in.
              A carrier with no connection here is booked through the built-in DCSA demo carrier outside production, and can't be booked from CargoDesk in production.</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
              <span style={tag(HZ.cyan)}>{rows.length} CONNECTION{rows.length === 1 ? "" : "S"}</span>
              {rows.some(r => adapterOf(r.adapterKey)?.ownApi) && <span style={tag(HZ.violet)}>{rows.filter(r => adapterOf(r.adapterKey)?.ownApi).length} TO A CARRIER'S OWN API</span>}
            </div>
          </div>
          {canManageMdm && <button type="button" data-testid="ci-add" style={pillBtnStyle({ accent: true })} onClick={() => setModal("add")}>＋ Add connection</button>}
        </div>
      </section>

      <section style={{ ...frameStyle(), padding: "14px 18px 18px" }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
            <thead><tr>{["Carrier", "Connector", "Status", "Used for", "Sign-in", ""].map((h, i) => <th key={i} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {loading ? <tr><td colSpan={6} style={{ ...td, color: HZ.textMuted }}>Loading…</td></tr>
                : rows.length === 0 ? <tr><td colSpan={6} style={{ ...td, color: HZ.textMuted, padding: 28, textAlign: "center" }}>
                    No connections yet: every carrier is booked through the built-in DCSA demo carrier outside production.</td></tr>
                : rows.map(r => {
                  const a = adapterOf(r.adapterKey), s = signInSummary(r);
                  return (
                    <tr key={r.id} data-testid={`ci-row-${r.carrierCode}`}>
                      <td style={{ ...td, fontFamily: HZ_MONO, fontWeight: 700, color: HZ.cyan }}>{r.carrierCode}</td>
                      <td style={td}><div>{a?.carrierName ? `${a.carrierName}'s own API` : "DCSA"}</div>
                        <div style={{ fontFamily: HZ_MONO, fontSize: 11, color: HZ.textMuted }}>{r.adapterKey}</div></td>
                      <td style={td}><span style={tag(r.isActive ? HZ.good : HZ.textMuted)}>{r.isActive ? "ACTIVE" : "OFF"}</span></td>
                      <td style={td}>{r.capabilities.length ? r.capabilities.map(c => CAPABILITY_OPTIONS.find(o => o.code === c)?.label || c).join(", ")
                        : <span style={{ color: HZ.textMuted, fontStyle: "italic" }}>Nothing</span>}</td>
                      <td style={{ ...td, fontFamily: HZ_MONO, fontSize: 11.5, color: s.ok ? HZ.text : HZ.warn }} data-testid={`ci-signin-${r.carrierCode}`}>{s.text}</td>
                      <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                        {canManageMdm && <>
                          <button type="button" style={pillBtnStyle()} onClick={() => setModal(r)}>Edit</button>{" "}
                          <button type="button" style={{ ...pillBtnStyle(), color: HZ.crit }} onClick={() => setConfirm(r)}>Remove</button>
                        </>}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </section>

      {/* The admin's reference lookup (story TKT-CDKTEN, mockup da469eb5 screen 4). */}
      {isAdmin && <ConnectionErrorsPanel />}

      {modal && (
        <Modal title={modal === "add" ? "Add a carrier connection" : `Edit ${modal.carrierCode}'s connection`} onClose={() => setModal(null)} width={720}>
          <IntegrationForm init={modal === "add" ? null : modal} adapters={adapters} onSave={handleSave} onCancel={() => setModal(null)} />
        </Modal>
      )}
      {confirm && (
        <ConfirmModal confirmLabel="Remove"
          message={`Remove ${confirm.carrierCode}'s connection? Outside production ${confirm.carrierCode} is then booked through the built-in demo carrier; in production it can't be booked from CargoDesk until a connection is set up again. No shipment changes.`}
          onConfirm={async () => { try { await api.carrierIntegrations.remove(confirm.id); toast.success(`${confirm.carrierCode}'s connection removed`); } catch (e) { toast.error(e.message); } setConfirm(null); load(); }}
          onCancel={() => setConfirm(null)} />
      )}
    </div>
  );
};

export default MdmCarrierIntegrationsPage;
